"""Tool 2: Search public travel guides, browser-render deep articles, or ingest pasted notes."""

from __future__ import annotations

import time

from backend.agent.tools.base import timed_trace
from backend.research.browser_research import research_travel_via_browser
from backend.research.web_search import research_travel_via_web
from backend.schemas import ResearchMode, SourceItem, ToolTrace, TravelIntent


async def search_travel_knowledge(
    query: str,
    intent: TravelIntent,
    research_mode: ResearchMode,
    pasted_notes: str = "",
    use_cache: bool = True,
) -> tuple[str, list[SourceItem], str, list[str], ToolTrace]:
    """Execute research according to selected mode and return raw text + sources."""
    start_ts = time.monotonic()
    warnings: list[str] = []

    if research_mode == "paste_notes":
        if not pasted_notes.strip():
            raise ValueError("已选择「贴笔记」模式，请先粘贴小红书笔记原文。")
        text = pasted_notes.strip()
        trace = timed_trace(
            tool_name="search_travel_knowledge",
            title="全网/小红书攻略检索",
            phase="research",
            status="ok",
            start_ts=start_ts,
            summary=f"已载入用户粘贴的小红书笔记全文（{len(text)} 字）",
        )
        return text, [], "用户粘贴小红书笔记解析", warnings, trace

    if research_mode == "llm_fast":
        trace = timed_trace(
            tool_name="search_travel_knowledge",
            title="全网/小红书攻略检索",
            phase="research",
            status="skipped",
            start_ts=start_ts,
            summary="当前为「极速规划」模式，跳过联网搜索直接梳理候选点位",
        )
        return "", [], "AI 极速知识规划", warnings, trace

    if research_mode == "deep_browser":
        deep_res = await research_travel_via_browser(
            query=query,
            city=intent.city,
            area_focus=intent.area_focus,
            use_cache=use_cache,
            custom_queries=intent.search_queries,
        )
        warnings.extend(str(w) for w in (deep_res.get("warnings") or []) if w)
        if deep_res.get("ok") and deep_res.get("text"):
            raw_text = str(deep_res["text"])
            source_label = (
                "Browser 深度调研（命中缓存）"
                if deep_res.get("from_cache")
                else "Browser 深度调研（长文精读+二次避雷）"
            )
            sources = [
                SourceItem(**src)
                for src in (deep_res.get("sources") or [])
                if isinstance(src, dict) and src.get("url")
            ]
            pages_read = int(deep_res.get("browser_pages_read") or 0)
            followups = int(deep_res.get("followup_count") or 0)
            total_chars = int(deep_res.get("total_chars") or len(raw_text))
            trace = timed_trace(
                tool_name="search_travel_knowledge",
                title="Browser Agent 深度调研",
                phase="research",
                status="ok",
                start_ts=start_ts,
                summary=(
                    f"{source_label}：精读 {pages_read} 篇公开长文"
                    f" + {followups} 条二次避雷补充（共 {total_chars} 字）"
                ),
            )
            return raw_text, sources, source_label, warnings, trace

        err = str(
            deep_res.get("error")
            or "Browser 深度调研暂未获取到有效结果，已自动切换为 AI 极速规划。"
        )
        warnings.append(err)
        trace = timed_trace(
            tool_name="search_travel_knowledge",
            title="Browser Agent 深度调研",
            phase="research",
            status="fallback",
            start_ts=start_ts,
            summary=err,
        )
        return "", [], "AI 极速规划（深度调研回退）", warnings, trace

    # web_search mode (filtered + public article HTTP enrichment)
    web_res = await research_travel_via_web(
        query=query,
        city=intent.city,
        use_cache=use_cache,
        custom_queries=intent.search_queries,
        enrich_articles=True,
        max_enrich=3,
    )
    if web_res.get("ok") and web_res.get("text"):
        raw_text = str(web_res["text"])
        provider_label = str(web_res.get("provider_label") or "全网攻略检索")
        source_label = (
            f"{provider_label}（命中缓存）"
            if web_res.get("from_cache")
            else f"{provider_label}（搜+正文精读）"
        )
        sources = [
            SourceItem(**src)
            for src in (web_res.get("sources") or [])
            if isinstance(src, dict) and src.get("url")
        ]
        xhs_count = sum(1 for s in sources if "xiaohongshu.com" in s.domain)
        enriched_count = int(web_res.get("enriched_count") or 0)
        total_chars = int(web_res.get("total_chars") or len(raw_text))
        trace = timed_trace(
            tool_name="search_travel_knowledge",
            title="全网/小红书攻略检索",
            phase="research",
            status="ok",
            start_ts=start_ts,
            summary=(
                f"{source_label}：获取 {len(sources)} 条来源（含 {xhs_count} 条小红书），"
                f"精读 {enriched_count} 篇公开正文（共 {total_chars} 字）"
            ),
        )
        return raw_text, sources, source_label, warnings, trace

    err = str(web_res.get("error") or "联网检索暂未获取到有效攻略结果，已自动切换为 AI 极速规划。")
    warnings.append(err)
    trace = timed_trace(
        tool_name="search_travel_knowledge",
        title="全网/小红书攻略检索",
        phase="research",
        status="fallback",
        start_ts=start_ts,
        summary=err,
    )
    return "", [], "AI 极速规划（检索回退）", warnings, trace
