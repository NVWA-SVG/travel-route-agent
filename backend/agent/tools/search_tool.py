"""Tool 2: Search public travel guides or ingest pasted Xiaohongshu notes."""

from __future__ import annotations

import time

from backend.agent.tools.base import timed_trace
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

    # web_search mode
    web_res = await research_travel_via_web(
        query=query,
        city=intent.city,
        use_cache=use_cache,
        custom_queries=intent.search_queries,
    )
    if web_res.get("ok") and web_res.get("text"):
        raw_text = str(web_res["text"])
        provider_label = str(web_res.get("provider_label") or "全网攻略检索")
        source_label = (
            f"{provider_label}（命中缓存）"
            if web_res.get("from_cache")
            else f"{provider_label}（实时检索）"
        )
        sources = [
            SourceItem(**src)
            for src in (web_res.get("sources") or [])
            if isinstance(src, dict) and src.get("url")
        ]
        xhs_count = sum(1 for s in sources if "xiaohongshu.com" in s.domain)
        trace = timed_trace(
            tool_name="search_travel_knowledge",
            title="全网/小红书攻略检索",
            phase="research",
            status="ok",
            start_ts=start_ts,
            summary=f"{source_label}：获取 {len(sources)} 条公开来源（含 {xhs_count} 条小红书攻略）",
        )
        return raw_text, sources, source_label, warnings, trace

    err = str(web_res.get("error") or "联网检索暂未返回有效结果，已自动切换为 AI 极速规划。")
    warnings.append(err)
    trace = timed_trace(
        tool_name="search_travel_knowledge",
        title="全网/小红书攻略检索",
        phase="research",
        status="fallback",
        start_ts=start_ts,
        summary="联网检索未命中有效结果，已降级为模型内置知识梳理",
    )
    return "", [], "AI 智能规划（联网检索无结果自动切换）", warnings, trace
