"""Multi-tool travel route planning orchestrator with SSE streaming support."""

from __future__ import annotations

import uuid
from collections.abc import AsyncIterator
from datetime import datetime
from typing import Any

from backend.agent.rules import TRAVEL_MODE_RULES, resolve_travel_modes
from backend.agent.tools import (
    generate_route_options,
    parse_travel_intent,
    refine_travel_plan,
    replan_selected_route,
    search_travel_knowledge,
    synthesize_poi_knowledge,
    verify_pois_and_hours,
)
from backend.schemas import (
    PlanRequest,
    RefineRequest,
    RefineResponse,
    ReplanRequest,
    ReplanResponse,
    TravelPlanResponse,
)
from backend.storage.db import save_plan_history


def _resolve_weekday(requested: int | None) -> int:
    if requested is not None and 0 <= requested <= 6:
        return requested
    return datetime.now().weekday()


async def generate_plan_stream(req: PlanRequest) -> AsyncIterator[dict[str, Any]]:
    """Run the 5-stage multi-tool Agent pipeline, yielding progress events per stage."""
    query = req.query.strip()
    if not query and req.pasted_notes.strip():
        query = "根据用户粘贴的小红书笔记自动提取路线与沿线高分美食酒店"
    if not query:
        raise ValueError("请输入出行需求或路线关键词。")

    weekday = _resolve_weekday(req.travel_weekday)
    allowed_modes = resolve_travel_modes(req.travel_mode, req.travel_modes)
    modes_label = "/".join(TRAVEL_MODE_RULES[m].label for m in allowed_modes)
    total_steps = 5

    # Stage 1: Parse intent & search queries
    intent, trace_intent = await parse_travel_intent(
        query=query, city=req.city, travel_mode=modes_label
    )
    yield {
        "type": "stage",
        "step": 1,
        "total": total_steps,
        "trace": trace_intent.model_dump(),
    }

    # Stage 2: Search public Xiaohongshu / web travel guides (or ingest pasted notes)
    raw_research, sources, research_source, warnings, trace_search = (
        await search_travel_knowledge(
            query=query,
            intent=intent,
            research_mode=req.research_mode,
            pasted_notes=req.pasted_notes,
            use_cache=req.use_cache,
        )
    )
    yield {
        "type": "stage",
        "step": 2,
        "total": total_steps,
        "trace": trace_search.model_dump(),
    }

    # Stage 3: Distill raw research into a structured candidate POI knowledge pool
    city, center, zoom, knowledge_summary, pois, trace_knowledge = (
        await synthesize_poi_knowledge(
            query=query,
            intent=intent,
            travel_mode=modes_label,
            raw_research=raw_research,
            days=req.days,
        )
    )
    yield {
        "type": "stage",
        "step": 3,
        "total": total_steps,
        "trace": trace_knowledge.model_dump(),
    }

    # Stage 4: Verify POI coordinates, business hours & weekday closed-day conflicts
    pois, amap_verified, trace_verify = await verify_pois_and_hours(
        city=city,
        pois=pois,
        weekday=weekday,
    )
    yield {
        "type": "stage",
        "step": 4,
        "total": total_steps,
        "trace": trace_verify.model_dump(),
    }

    # Stage 5: Dynamically synthesize 3 distinct selectable route options (with TSP ordering)
    title, routes, trace_routes = await generate_route_options(
        city=city,
        intent=intent,
        travel_mode=allowed_modes[0],
        knowledge_summary=knowledge_summary,
        pois=pois,
        travel_modes=allowed_modes,
        days=req.days,
    )
    yield {
        "type": "stage",
        "step": 5,
        "total": total_steps,
        "trace": trace_routes.model_dump(),
    }

    default_route = routes[0]
    effective_mode = req.research_mode
    if req.research_mode in {"web_search", "deep_browser"} and trace_search.status == "fallback":
        effective_mode = "llm_fast"

    plan = TravelPlanResponse(
        id=f"plan-{uuid.uuid4().hex[:8]}",
        title=title,
        city=city,
        travel_mode=default_route.recommended_mode or allowed_modes[0],
        travel_modes=allowed_modes,
        travel_weekday=weekday,
        days=req.days,
        amap_verified=amap_verified,
        research_mode=effective_mode,
        research_source=research_source,
        center=center,
        zoom=zoom,
        intent=intent,
        knowledge_summary=knowledge_summary,
        routes=routes,
        active_route_id=default_route.id,
        guide_summary=default_route.guide_summary,
        steps=default_route.steps,
        pois=pois,
        raw_research=raw_research,
        sources=sources,
        tool_traces=[
            trace_intent,
            trace_search,
            trace_knowledge,
            trace_verify,
            trace_routes,
        ],
        warnings=warnings,
    )

    try:
        save_plan_history(plan)
    except Exception:
        pass

    yield {"type": "complete", "plan": plan.model_dump()}


async def generate_plan(req: PlanRequest) -> TravelPlanResponse:
    """Execute the 5-stage multi-tool Agent pipeline and return the final plan."""
    final_plan: dict[str, Any] | None = None
    async for event in generate_plan_stream(req):
        if event.get("type") == "complete":
            final_plan = event.get("plan")
    if not final_plan:
        raise RuntimeError("规划管线未产生结果")
    return TravelPlanResponse.model_validate(final_plan)


async def replan_route(req: ReplanRequest) -> ReplanResponse:
    """Execute replan_selected_route for user-selected multi-point stops."""
    route, trace = await replan_selected_route(req)
    return ReplanResponse(route=route, tool_trace=trace)


async def refine_plan(req: RefineRequest) -> RefineResponse:
    """Execute conversational refine_travel_plan and persist updated history."""
    updated_plan, reply, trace = await refine_travel_plan(req)
    try:
        save_plan_history(updated_plan)
    except Exception:
        pass
    return RefineResponse(plan=updated_plan, reply=reply, tool_trace=trace)
