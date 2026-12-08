"""Browser-rendered deep travel research for public JS-rendered travel guides."""

from __future__ import annotations

import asyncio
import importlib.util
import re
from collections import Counter
from datetime import datetime
from typing import Any

import httpx

from backend.research.web_search import (
    NON_FETCHABLE_DOMAINS,
    _domain_matches,
    _extract_domain,
    _fetch_public_article_http,
    _normalize_cache_key,
    _read_cache,
    _run_single_query,
    _write_cache,
    filter_and_rank_results,
    is_gated_page,
    research_travel_via_web,
)

_STOP_PHRASES = {
    "小红书",
    "攻略",
    "旅游攻略",
    "一日游",
    "半日游",
    "美食推荐",
    "景点推荐",
    "本地人推荐",
    "必吃榜",
    "自由行",
    "步行街",
    "地铁站",
    "营业时间",
    "避雷指南",
}

_CN_CANDIDATE_RE = re.compile(r"[\u4e00-\u9fffA-Za-z0-9]{2,10}(?:店|馆|楼|轩|园|寺|塔|桥|街|巷|山|湖|茶|粥|面|鹅|牛腩|咖啡|公园|博物馆|餐厅|夜市)")


def is_browser_agent_available() -> bool:
    """Return True if Playwright is installed in the current Python environment."""
    return bool(importlib.util.find_spec("playwright"))


def _extract_followup_queries(
    city: str, area_focus: str, base_text: str
) -> list[str]:
    """Generate 1-2 targeted follow-up queries for queue/pitfall/hours verification."""
    city_clean = (city or "").strip()
    area_clean = (area_focus or "").strip()
    counts: Counter[str] = Counter()

    for m in _CN_CANDIDATE_RE.finditer(base_text or ""):
        token = m.group(0).strip()
        if len(token) < 2 or token in _STOP_PHRASES or token == city_clean:
            continue
        counts[token] += 1

    top_tokens = [tok for tok, _ in counts.most_common(3)]
    queries: list[str] = []
    if top_tokens:
        queries.append(
            f"{city_clean} {' '.join(top_tokens[:2])} 避雷 排队 真实评价".strip()
        )
    if area_clean:
        queries.append(f"{city_clean} {area_clean} 踩雷 关闭 排队 小红书".strip())
    elif len(top_tokens) >= 3:
        queries.append(f"{city_clean} {top_tokens[2]} 避雷 最新营业".strip())

    # Deduplicate while keeping order
    unique: list[str] = []
    for q in queries:
        if q and q not in unique:
            unique.append(q)
    return unique[:2]


def _read_pages_with_playwright_sync(
    urls: list[str], max_chars_per_page: int = 2000
) -> dict[str, str]:
    """Render public JS pages via headless Edge/Chrome/Chromium in a worker thread.

    Strictly visits open pages only; login/captcha/gated pages are skipped untouched.
    """
    from playwright.sync_api import sync_playwright

    extracted: dict[str, str] = {}
    if not urls:
        return extracted

    with sync_playwright() as p:
        browser = None
        last_err: Exception | None = None
        for launch_kwargs in (
            {"channel": "msedge", "headless": True},
            {"channel": "chrome", "headless": True},
            {"headless": True},
        ):
            try:
                browser = p.chromium.launch(**launch_kwargs)
                break
            except Exception as exc:
                last_err = exc
                continue

        if browser is None:
            raise RuntimeError(f"无法启动无头浏览器: {last_err}")

        try:
            context = browser.new_context(
                locale="zh-CN",
                viewport={"width": 1280, "height": 800},
                user_agent=(
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
                ),
            )
            context.route(
                "**/*",
                lambda route: (
                    route.abort()
                    if route.request.resource_type in {"image", "media", "font"}
                    else route.continue_()
                ),
            )

            page = context.new_page()
            for url in urls:
                try:
                    page.goto(url, wait_until="domcontentloaded", timeout=9000)
                    page.wait_for_timeout(700)
                    page.evaluate("window.scrollTo(0, Math.min(1200, document.body.scrollHeight * 0.45))")
                    page.wait_for_timeout(350)

                    raw_text = page.evaluate(
                        """() => {
                            const target = document.querySelector('article')
                                || document.querySelector('main')
                                || document.body;
                            return target ? (target.innerText || '') : '';
                        }"""
                    )
                    lines = [
                        re.sub(r"\s+", " ", line).strip()
                        for line in str(raw_text or "").splitlines()
                    ]
                    cleaned = "\n".join(line for line in lines if len(line) >= 8)
                    if not cleaned or is_gated_page(cleaned):
                        continue
                    if len(cleaned) > max_chars_per_page:
                        cleaned = cleaned[: max_chars_per_page - 1].rstrip() + "…"
                    extracted[url] = cleaned
                except Exception:
                    continue
        finally:
            browser.close()

    return extracted


async def research_travel_via_browser(
    query: str,
    city: str = "",
    area_focus: str = "",
    use_cache: bool = True,
    custom_queries: list[str] | None = None,
) -> dict[str, Any]:
    """Deep research: search -> headless browser read of public articles -> follow-up pitfall search."""
    cleaned_custom = [q.strip() for q in (custom_queries or []) if q and q.strip()][:3]
    cache_seed = " | ".join(cleaned_custom) if cleaned_custom else query
    cache_key = _normalize_cache_key(cache_seed, city, prefix="deep_browser_v1")

    if use_cache:
        cache = _read_cache()
        cached = cache.get(cache_key)
        if cached and cached.get("text"):
            return {
                "ok": True,
                "from_cache": True,
                "provider_label": cached.get("provider_label") or "Browser 深度调研",
                "text": cached["text"],
                "sources": cached.get("sources") or [],
                "browser_pages_read": int(cached.get("browser_pages_read") or 0),
                "followup_count": int(cached.get("followup_count") or 0),
                "total_chars": int(cached.get("total_chars") or len(cached["text"])),
                "warnings": cached.get("warnings") or [],
            }

    # Phase A: Discover candidate sources via search (without HTTP enrich first)
    base_res = await research_travel_via_web(
        query=query,
        city=city,
        use_cache=use_cache,
        custom_queries=custom_queries,
        enrich_articles=False,
    )
    if not base_res.get("ok"):
        return {
            "ok": False,
            "from_cache": False,
            "provider_label": "Browser 深度调研",
            "error": base_res.get("error") or "深度调研检索阶段未获取到公开结果。",
            "sources": [],
            "browser_pages_read": 0,
            "followup_count": 0,
            "total_chars": 0,
            "warnings": [],
        }

    sources: list[dict[str, str]] = list(base_res.get("sources") or [])
    warnings: list[str] = []
    candidate_urls = [
        src["url"]
        for src in sources
        if src.get("url")
        and not _domain_matches(src.get("domain", ""), NON_FETCHABLE_DOMAINS)
    ][:4]

    # Phase B: Browser-render top open public articles (fallback cleanly to HTTP if Playwright fails)
    page_bodies: dict[str, str] = {}
    if candidate_urls:
        if is_browser_agent_available():
            try:
                page_bodies = await asyncio.to_thread(
                    _read_pages_with_playwright_sync, candidate_urls, 2000
                )
            except Exception as exc:
                warnings.append(
                    f"无头浏览器启动受限（{type(exc).__name__}），已自动回退为 HTTP 公开正文精读。"
                )
        else:
            warnings.append("未检测到 Playwright 环境，已自动回退为 HTTP 公开正文精读。")

        # Fill any unread candidates with lightweight HTTP extraction
        missing_urls = [u for u in candidate_urls if u not in page_bodies][:3]
        if missing_urls:
            async with httpx.AsyncClient(timeout=8.0, follow_redirects=True) as client:
                http_bodies = await asyncio.gather(
                    *(_fetch_public_article_http(client, u, max_chars=1600) for u in missing_urls)
                )
            for u, body in zip(missing_urls, http_bodies):
                if body:
                    page_bodies[u] = body

    # Phase C: Multi-hop follow-up search for pitfalls, queues & closures
    seed_text = str(base_res.get("text") or "") + "\n" + "\n".join(page_bodies.values())
    followup_queries = _extract_followup_queries(city, area_focus, seed_text)
    followup_items: list[dict[str, str]] = []
    if followup_queries:
        async with httpx.AsyncClient(timeout=9.0, follow_redirects=True) as client:
            batches = await asyncio.gather(
                *(_run_single_query(client, fq) for fq in followup_queries)
            )
        existing_urls = {s.get("url", "").split("?", 1)[0].rstrip("/").lower() for s in sources}
        raw_followups = [item for batch in batches for item in batch]
        for item in filter_and_rank_results(raw_followups, limit=6):
            norm = item["url"].split("?", 1)[0].rstrip("/").lower()
            if norm not in existing_urls:
                followup_items.append(item)
                existing_urls.add(norm)

    # Assemble rich deep-research dossier
    sections: list[str] = [str(base_res.get("text") or "").strip()]

    if page_bodies:
        title_by_url = {s["url"]: s["title"] for s in sources}
        article_blocks = ["【Browser Agent 精读公开攻略长文】"]
        for idx, (url, body) in enumerate(page_bodies.items(), 1):
            domain = _extract_domain(url)
            title = title_by_url.get(url, url)
            article_blocks.append(f"({idx}) [{domain}] {title}\n{body}")
        sections.append("\n\n".join(article_blocks))

    if followup_items:
        followup_blocks = ["【二次深挖 · 避雷 / 排队 / 最新评价补充】"]
        for idx, item in enumerate(followup_items[:4], 1):
            domain = item.get("domain", "") or "公开评价"
            followup_blocks.append(
                f"({idx}) [{domain}] {item['title']}\n   {item.get('snippet', '')}"
            )
            sources.append(
                {
                    "title": item["title"],
                    "url": item["url"],
                    "domain": item.get("domain", ""),
                }
            )
        sections.append("\n\n".join(followup_blocks))

    full_text = "\n\n".join(s for s in sections if s)
    total_chars = len(full_text)
    browser_pages_read = len(page_bodies)
    followup_count = len(followup_items[:4])

    if use_cache:
        cache = _read_cache()
        cache[cache_key] = {
            "query": query,
            "city": city,
            "provider_label": "Browser 深度调研",
            "text": full_text,
            "sources": sources,
            "browser_pages_read": browser_pages_read,
            "followup_count": followup_count,
            "total_chars": total_chars,
            "warnings": warnings,
            "updated_at": datetime.now().isoformat(timespec="seconds"),
        }
        _write_cache(cache)

    return {
        "ok": True,
        "from_cache": False,
        "provider_label": "Browser 深度调研",
        "text": full_text,
        "sources": sources,
        "browser_pages_read": browser_pages_read,
        "followup_count": followup_count,
        "total_chars": total_chars,
        "warnings": warnings,
    }
