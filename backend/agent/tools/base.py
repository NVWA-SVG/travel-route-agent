"""Base metadata and trace helpers for Agent tools."""

from __future__ import annotations

import time

from pydantic import BaseModel

from backend.schemas import ToolPhase, ToolStatus, ToolTrace


class ToolSpec(BaseModel):
    """Descriptor exposed by GET /api/tools."""

    name: str
    title: str
    phase: ToolPhase
    description: str


TOOL_REGISTRY: list[ToolSpec] = [
    ToolSpec(
        name="parse_travel_intent",
        title="意图解析与检索词生成",
        phase="research",
        description="解析城市、片区、时长、偏好，并拆解出面向路线/美食/酒店的 3 组精准小红书检索词。",
    ),
    ToolSpec(
        name="search_travel_knowledge",
        title="全网/小红书攻略检索",
        phase="research",
        description="按意图检索词并发检索公开小红书攻略与高分评价（去噪+二级精读公开长文，支持 Browser 深度调研或粘贴笔记），去重并缓存。",
    ),
    ToolSpec(
        name="synthesize_poi_knowledge",
        title="知识梳理与候选 POI 池构建",
        phase="knowledge",
        description="将原始攻略提炼为去重、结构化的候选地点池（含景点、高分美食、酒店、人均与避雷贴士）。",
    ),
    ToolSpec(
        name="verify_pois_and_hours",
        title="营业状态与真实坐标核验",
        phase="knowledge",
        description="调用高德 Web 服务 API v5 获取真实坐标、营业时间与电话，并结合出行星期自动排查公休/停业门店。",
    ),
    ToolSpec(
        name="generate_route_options",
        title="多路线动态规划",
        phase="planning",
        description="基于候选 POI 知识池，动态组合生成 3 条不同风格与动线的可执行路线供用户选择。",
    ),
    ToolSpec(
        name="replan_selected_route",
        title="多点自选动态重排",
        phase="planning",
        description="根据用户在地图或抽屉中勾选的任意多点坐标，自动优化顺路访问顺序并生成分步游玩指引。",
    ),
    ToolSpec(
        name="refine_travel_plan",
        title="对话式路线微调",
        phase="planning",
        description="基于已有候选 POI 池与营业状态响应自然语言微调指令（降预算/避公休/雨天室内/拆多天），无需重新全网搜索。",
    ),
]


def timed_trace(
    tool_name: str,
    title: str,
    phase: ToolPhase,
    status: ToolStatus,
    start_ts: float,
    summary: str,
) -> ToolTrace:
    """Create a ToolTrace entry with elapsed milliseconds."""
    elapsed_ms = max(1, int((time.monotonic() - start_ts) * 1000))
    return ToolTrace(
        tool_name=tool_name,
        title=title,
        phase=phase,
        status=status,
        duration_ms=elapsed_ms,
        summary=summary,
    )
