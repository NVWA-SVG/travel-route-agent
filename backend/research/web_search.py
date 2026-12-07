"""Multi-provider web search research module for travel guides and Xiaohongshu snippets."""

from __future__ import annotations

import asyncio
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


def get_search_status() -> dict[str, Any]:
    """Return active web search provider status."""
    if config.BOCHA_API_KEY:
        return {
            "ready": True,
            "provider": "bocha",
            "provider_label": "博查联网搜索",
        }
    if config.TAVILY_API_KEY:
        return {
            "ready": True,
            "provider": "tavily",
            "provider_label": "Tavily 联网搜索",
        }
    return {
        "ready": True,
        "provider": "duckduckgo_builtin",
        "provider_label": "内置全网/小红书检索",
    }


def _normalize_cache_key(query: str, city: str) -> str:
    raw = f"web::{city.strip()}::{query.strip()}".lower()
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


async def research_travel_via_web(
    query: str,
    city: str = "",
    use_cache: bool = True,
    custom_queries: list[str] | None = None,
) -> dict[str, Any]:
    """Run parallel public web & Xiaohongshu searches for route, food, and hotels."""
    status = get_search_status()
    cleaned_custom = [q.strip() for q in (custom_queries or []) if q and q.strip()][:3]
    cache_seed = " | ".join(cleaned_custom) if cleaned_custom else query
    cache_key = _normalize_cache_key(cache_seed, city)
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
            }

    prefix = f"{city.strip()} {query.strip()}".strip()
    queries = cleaned_custom or [
        f"{prefix} 路线 景点 攻略 小红书",
        f"{prefix} 美食 必吃 人均 避雷 小红书",
        f"{prefix} 酒店 推荐 高分 小红书",
    ]

    async with httpx.AsyncClient(timeout=10.0, follow_redirects=True) as client:
        batches = await asyncio.gather(*(_run_single_query(client, q) for q in queries))

    seen_keys: set[str] = set()
    merged: list[dict[str, str]] = []
    for batch in batches:
        for item in batch:
            norm_url = item["url"].split("?", 1)[0].rstrip("/").lower()
            norm_title = item["title"].strip().lower()
            dedup_key = norm_url or norm_title
            if not dedup_key or dedup_key in seen_keys:
                continue
            seen_keys.add(dedup_key)
            merged.append(item)

    if not merged:
        return {
            "ok": False,
            "from_cache": False,
            "provider_label": status["provider_label"],
            "error": "联网检索暂未获取到有效攻略结果，已自动切换为 AI 极速规划。",
            "sources": [],
        }

    # Prioritize Xiaohongshu public results, then keep top 12
    merged.sort(key=lambda item: 0 if "xiaohongshu.com" in item.get("domain", "") else 1)
    top_items = merged[:12]

    lines: list[str] = []
    sources: list[dict[str, str]] = []
    for idx, item in enumerate(top_items, 1):
        domain = item.get("domain", "")
        tag = "小红书" if "xiaohongshu.com" in domain else (domain or "公开攻略")
        snippet = item.get("snippet", "")
        lines.append(f"{idx}. [{tag}] {item['title']}\n   {snippet}")
        sources.append(
            {
                "title": item["title"],
                "url": item["url"],
                "domain": domain,
            }
        )

    summary_text = "\n\n".join(lines)
    if use_cache:
        cache = _read_cache()
        cache[cache_key] = {
            "query": query,
            "city": city,
            "provider_label": status["provider_label"],
            "text": summary_text,
            "sources": sources,
            "updated_at": datetime.now().isoformat(timespec="seconds"),
        }
        _write_cache(cache)

    return {
        "ok": True,
        "from_cache": False,
        "provider_label": status["provider_label"],
        "text": summary_text,
        "sources": sources,
    }
