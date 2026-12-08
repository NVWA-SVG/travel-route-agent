"""Multi-provider web search research module for travel guides and Xiaohongshu snippets."""

from __future__ import annotations

import asyncio
import importlib.util
import json
import re
from datetime import datetime
from typing import Any
from urllib.parse import parse_qs, unquote, urlparse

import httpx
from bs4 import BeautifulSoup

from backend import config

_BROWSER_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
    ),
    "Accept-Language": "zh-CN,zh;q=0.9",
}

LOW_QUALITY_DOMAINS = {
    "wenku.baidu.com",
    "doc88.com",
    "docin.com",
    "book118.com",
    "max.book118.com",
    "renrendoc.com",
    "mbalib.com",
    "360doc.com",
}

HIGH_SIGNAL_DOMAINS = {
    "mafengwo.cn",
    "ctrip.com",
    "you.ctrip.com",
    "zhihu.com",
    "zhuanlan.zhihu.com",
    "douban.com",
    "qyer.com",
    "toutiao.com",
    "news.qq.com",
    "mp.weixin.qq.com",
    "163.com",
    "sohu.com",
}

NON_FETCHABLE_DOMAINS = {
    "xiaohongshu.com",
    "douyin.com",
    "dianping.com",
    "meituan.com",
    "instagram.com",
    "weibo.com",
    "x.com",
    "twitter.com",
}

_GATED_PATTERNS = (
    "请登录",
    "登录后查看",
    "安全验证",
    "验证码",
    "访问受限",
    "请到小红书官网体验",
    "验证您是真人",
    "verify you are human",
    "enable javascript and cookies",
    "滑动验证",
    "人机验证",
)


def _domain_matches(domain: str, domain_set: set[str]) -> bool:
    d = (domain or "").strip().lower().removeprefix("www.")
    if not d:
        return False
    return any(d == target or d.endswith(f".{target}") for target in domain_set)


def is_gated_page(text: str) -> bool:
    """Detect login walls, CAPTCHAs, or anti-bot interstitials; return True to skip."""
    cleaned = re.sub(r"\s+", " ", (text or "")).strip()
    if len(cleaned) < 120:
        return True
    lowered = cleaned.lower()
    return any(marker.lower() in lowered for marker in _GATED_PATTERNS)


def extract_readable_text(html: str, max_chars: int = 1200) -> str:
    """Extract clean article prose from public HTML, removing nav/chrome/scripts."""
    if not html or not html.strip():
        return ""
    soup = BeautifulSoup(html, "lxml")
    for tag in soup(["script", "style", "nav", "header", "footer", "aside", "form", "iframe", "noscript"]):
        tag.decompose()

    container = soup.find("article") or soup.find("main") or soup.body or soup
    paragraphs: list[str] = []
    seen: set[str] = set()
    for p in container.find_all(["p", "h1", "h2", "h3", "li"]):
        txt = re.sub(r"\s+", " ", p.get_text(" ", strip=True)).strip()
        min_len = 5 if p.name in ("h1", "h2", "h3") else 12
        if len(txt) < min_len or txt in seen:
            continue
        seen.add(txt)
        paragraphs.append(txt)

    if paragraphs:
        joined = "\n".join(paragraphs)
    else:
        joined = re.sub(r"\s+", " ", container.get_text(" ", strip=True)).strip()

    if len(joined) > max_chars:
        joined = joined[: max_chars - 1].rstrip() + "…"
    return joined


def filter_and_rank_results(
    items: list[dict[str, str]], limit: int = 12
) -> list[dict[str, str]]:
    """Deduplicate, filter low-quality document farms, and rank high-signal sources first."""
    seen_keys: set[str] = set()
    deduped: list[dict[str, str]] = []
    for item in items:
        url = str(item.get("url") or "").strip()
        title = str(item.get("title") or "").strip()
        domain = str(item.get("domain") or _extract_domain(url)).strip().lower()
        norm_url = url.split("?", 1)[0].rstrip("/").lower()
        norm_title = title.lower()
        dedup_key = norm_url or norm_title
        if not dedup_key or dedup_key in seen_keys:
            continue
        seen_keys.add(dedup_key)
        deduped.append({**item, "domain": domain})

    filtered = [
        item for item in deduped if not _domain_matches(item.get("domain", ""), LOW_QUALITY_DOMAINS)
    ]
    pool = filtered if filtered else deduped

    def _rank_key(item: dict[str, str]) -> int:
        domain = item.get("domain", "")
        if _domain_matches(domain, {"xiaohongshu.com"}):
            return 0
        if _domain_matches(domain, HIGH_SIGNAL_DOMAINS):
            return 1
        return 2

    pool.sort(key=_rank_key)
    return pool[:limit]


def get_search_status() -> dict[str, Any]:
    """Return active web search provider status."""
    browser_ready = bool(importlib.util.find_spec("playwright"))
    if config.BOCHA_API_KEY:
        return {
            "ready": True,
            "provider": "bocha",
            "provider_label": "博查联网搜索",
            "browser_ready": browser_ready,
        }
    if config.TAVILY_API_KEY:
        return {
            "ready": True,
            "provider": "tavily",
            "provider_label": "Tavily 联网搜索",
            "browser_ready": browser_ready,
        }
    return {
        "ready": True,
        "provider": "duckduckgo_builtin",
        "provider_label": "内置全网/小红书检索",
        "browser_ready": browser_ready,
    }


def _normalize_cache_key(query: str, city: str, prefix: str = "web_v2") -> str:
    raw = f"{prefix}::{city.strip()}::{query.strip()}".lower()
    return re.sub(r"\s+", " ", raw)


def _read_cache() -> dict[str, dict[str, Any]]:
    if not config.CACHE_FILE.is_file():
        return {}
    try:
        data = json.loads(config.CACHE_FILE.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _write_cache(cache: dict[str, dict[str, Any]]) -> None:
    config.CACHE_FILE.parent.mkdir(parents=True, exist_ok=True)
    tmp = config.CACHE_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(cache, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(config.CACHE_FILE)


def _extract_domain(url: str) -> str:
    try:
        host = urlparse(url).netloc.lower()
        return host.removeprefix("www.")
    except Exception:
        return ""


def _decode_ddg_url(href: str, fallback_display: str = "") -> str:
    href = (href or "").strip()
    if href.startswith("//"):
        href = "https:" + href
    if "duckduckgo.com/l/" in href or href.startswith("/l/?"):
        parsed = urlparse(href if href.startswith("http") else f"https://duckduckgo.com{href}")
        uddg = parse_qs(parsed.query).get("uddg")
        if uddg and uddg[0]:
            return unquote(uddg[0])
    if href.startswith("http"):
        return href
    if fallback_display:
        clean = fallback_display.split(" ", 1)[0].strip()
        if clean and not clean.startswith("http"):
            return f"https://{clean}"
        return clean
    return ""


async def _search_bocha(
    client: httpx.AsyncClient, query: str, count: int = 6
) -> list[dict[str, str]]:
    resp = await client.post(
        "https://api.bochaai.com/v1/web-search",
        headers={
            "Authorization": f"Bearer {config.BOCHA_API_KEY}",
            "Content-Type": "application/json",
        },
        json={"query": query, "summary": True, "freshness": "oneYear", "count": count},
    )
    resp.raise_for_status()
    data = resp.json()
    pages = data.get("data", {}).get("webPages", {}).get("value", []) or []
    results: list[dict[str, str]] = []
    for item in pages[:count]:
        url = str(item.get("url") or "").strip()
        title = str(item.get("name") or "").strip()
        snippet = str(item.get("summary") or item.get("snippet") or "").strip()
        if url and (title or snippet):
            results.append(
                {
                    "title": title or url,
                    "url": url,
                    "snippet": snippet,
                    "domain": _extract_domain(url),
                }
            )
    return results


async def _search_tavily(
    client: httpx.AsyncClient, query: str, count: int = 6
) -> list[dict[str, str]]:
    resp = await client.post(
        "https://api.tavily.com/search",
        json={
            "api_key": config.TAVILY_API_KEY,
            "query": query,
            "max_results": count,
            "search_depth": "basic",
        },
    )
    resp.raise_for_status()
    data = resp.json()
    items = data.get("results", []) or []
    results: list[dict[str, str]] = []
    for item in items[:count]:
        url = str(item.get("url") or "").strip()
        title = str(item.get("title") or "").strip()
        snippet = str(item.get("content") or "").strip()
        if url and (title or snippet):
            results.append(
                {
                    "title": title or url,
                    "url": url,
                    "snippet": snippet,
                    "domain": _extract_domain(url),
                }
            )
    return results


async def _search_duckduckgo(
    client: httpx.AsyncClient, query: str, count: int = 6
) -> list[dict[str, str]]:
    resp = await client.post(
        "https://html.duckduckgo.com/html/",
        data={"q": query},
        headers=_BROWSER_HEADERS,
    )
    resp.raise_for_status()
    soup = BeautifulSoup(resp.text, "lxml")
    results: list[dict[str, str]] = []
    for node in soup.select(".result"):
        a_el = node.select_one(".result__a")
        snip_el = node.select_one(".result__snippet")
        url_el = node.select_one(".result__url")
        if not a_el:
            continue
        title = a_el.get_text(" ", strip=True)
        raw_href = str(a_el.get("href") or "")
        display_url = url_el.get_text(" ", strip=True) if url_el else ""
        url = _decode_ddg_url(raw_href, display_url)
        snippet = snip_el.get_text(" ", strip=True) if snip_el else ""
        if url and (title or snippet):
            results.append(
                {
                    "title": title or url,
                    "url": url,
                    "snippet": snippet,
                    "domain": _extract_domain(url),
                }
            )
        if len(results) >= count:
            break
    return results


async def _search_bing_cn(
    client: httpx.AsyncClient, query: str, count: int = 6
) -> list[dict[str, str]]:
    resp = await client.get(
        "https://cn.bing.com/search",
        params={"q": query},
        headers=_BROWSER_HEADERS,
    )
    resp.raise_for_status()
    soup = BeautifulSoup(resp.text, "lxml")
    results: list[dict[str, str]] = []
    for node in soup.select("li.b_algo"):
        a_el = node.select_one("h2 a")
        snip_el = node.select_one(".b_caption p")
        if not a_el:
            continue
        url = str(a_el.get("href") or "").strip()
        title = a_el.get_text(" ", strip=True)
        snippet = snip_el.get_text(" ", strip=True) if snip_el else ""
        if url.startswith("http") and (title or snippet):
            results.append(
                {
                    "title": title or url,
                    "url": url,
                    "snippet": snippet,
                    "domain": _extract_domain(url),
                }
            )
        if len(results) >= count:
            break
    return results


async def _run_single_query(client: httpx.AsyncClient, query: str) -> list[dict[str, str]]:
    if config.BOCHA_API_KEY:
        try:
            items = await _search_bocha(client, query, count=6)
            if items:
                return items
        except Exception:
            pass
    if config.TAVILY_API_KEY:
        try:
            items = await _search_tavily(client, query, count=6)
            if items:
                return items
        except Exception:
            pass

    try:
        items = await _search_duckduckgo(client, query, count=6)
        if items:
            return items
    except Exception:
        pass

    try:
        return await _search_bing_cn(client, query, count=6)
    except Exception:
        return []


async def _fetch_public_article_http(
    client: httpx.AsyncClient, url: str, max_chars: int = 1200
) -> str:
    """Fetch and extract readable prose from an open public article (skips gated sites)."""
    domain = _extract_domain(url)
    if not url.startswith("http") or _domain_matches(domain, NON_FETCHABLE_DOMAINS):
        return ""
    try:
        resp = await client.get(url, headers=_BROWSER_HEADERS, timeout=6.0)
        if resp.status_code >= 400:
            return ""
        content_type = (resp.headers.get("content-type") or "").lower()
        if content_type and "html" not in content_type and "text" not in content_type:
            return ""
        text = extract_readable_text(resp.text, max_chars=max_chars)
        if is_gated_page(text):
            return ""
        return text
    except Exception:
        return ""


async def research_travel_via_web(
    query: str,
    city: str = "",
    use_cache: bool = True,
    custom_queries: list[str] | None = None,
    enrich_articles: bool = True,
    max_enrich: int = 3,
) -> dict[str, Any]:
    """Run parallel public web & Xiaohongshu searches, filter noise, and enrich public guides."""
    status = get_search_status()
    cleaned_custom = [q.strip() for q in (custom_queries or []) if q and q.strip()][:3]
    cache_seed = " | ".join(cleaned_custom) if cleaned_custom else query
    cache_prefix = "web_v2" if enrich_articles else "web_raw_v2"
    cache_key = _normalize_cache_key(cache_seed, city, prefix=cache_prefix)
    if use_cache:
        cache = _read_cache()
        cached = cache.get(cache_key)
        if cached and cached.get("text"):
            return {
                "ok": True,
                "from_cache": True,
                "provider_label": cached.get("provider_label") or status["provider_label"],
                "text": cached["text"],
                "sources": cached.get("sources") or [],
                "enriched_count": int(cached.get("enriched_count") or 0),
                "total_chars": int(cached.get("total_chars") or len(cached["text"])),
            }

    prefix = f"{city.strip()} {query.strip()}".strip()
    queries = cleaned_custom or [
        f"{prefix} 路线 景点 攻略 小红书",
        f"{prefix} 美食 必吃 人均 避雷 小红书",
        f"{prefix} 酒店 推荐 高分 小红书",
    ]

    async with httpx.AsyncClient(timeout=10.0, follow_redirects=True) as client:
        batches = await asyncio.gather(*(_run_single_query(client, q) for q in queries))

        raw_items = [item for batch in batches for item in batch]
        top_items = filter_and_rank_results(raw_items, limit=12)

        if not top_items:
            return {
                "ok": False,
                "from_cache": False,
                "provider_label": status["provider_label"],
                "error": "联网检索暂未获取到有效攻略结果，已自动切换为 AI 极速规划。",
                "sources": [],
                "enriched_count": 0,
                "total_chars": 0,
            }

        enriched_map: dict[str, str] = {}
        if enrich_articles and max_enrich > 0:
            fetch_candidates = [
                item
                for item in top_items
                if not _domain_matches(item.get("domain", ""), NON_FETCHABLE_DOMAINS)
            ][:max_enrich]
            if fetch_candidates:
                bodies = await asyncio.gather(
                    *(_fetch_public_article_http(client, item["url"]) for item in fetch_candidates)
                )
                for item, body in zip(fetch_candidates, bodies):
                    if body:
                        enriched_map[item["url"]] = body

    lines: list[str] = []
    sources: list[dict[str, str]] = []
    for idx, item in enumerate(top_items, 1):
        domain = item.get("domain", "")
        tag = "小红书" if _domain_matches(domain, {"xiaohongshu.com"}) else (domain or "公开攻略")
        snippet = item.get("snippet", "")
        entry = f"{idx}. [{tag}] {item['title']}\n   {snippet}"
        body = enriched_map.get(item["url"])
        if body:
            entry += f"\n   【公开攻略正文节选】\n   {body}"
        lines.append(entry)
        sources.append(
            {
                "title": item["title"],
                "url": item["url"],
                "domain": domain,
            }
        )

    summary_text = "\n\n".join(lines)
    enriched_count = len(enriched_map)
    total_chars = len(summary_text)
    if use_cache:
        cache = _read_cache()
        cache[cache_key] = {
            "query": query,
            "city": city,
            "provider_label": status["provider_label"],
            "text": summary_text,
            "sources": sources,
            "enriched_count": enriched_count,
            "total_chars": total_chars,
            "updated_at": datetime.now().isoformat(timespec="seconds"),
        }
        _write_cache(cache)

    return {
        "ok": True,
        "from_cache": False,
        "provider_label": status["provider_label"],
        "text": summary_text,
        "sources": sources,
        "enriched_count": enriched_count,
        "total_chars": total_chars,
    }
