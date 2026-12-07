"""Tool 7: Conversational itinerary refinement against an existing POI pool."""

from __future__ import annotations

import copy
import time
from typing import Any

from backend.agent.llm_client import call_llm_json
from backend.agent.tools.amap_verify_tool import (
    assign_and_validate_route_schedule,
    verify_pois_and_hours,
)
from backend.agent.tools.base import timed_trace
from backend.agent.tools.knowledge_tool import _coerce_poi
from backend.agent.tools.route_planner_tool import (
    _coerce_mode,
    _coerce_steps,
    split_ids_by_days,
)
from backend.schemas import (
    POIItem,
    RefineRequest,
    RouteOption,
    ToolTrace,
    TravelPlanResponse,
)

REFINE_SYSTEM_PROMPT = """你是一位专业出行路线微调助手（refine_travel_plan）。
用户已经拥有一份候选 POI 知识池和当前正在查看的路线，现在向你提出一条自然语言微调指令（例如“压低预算到150”、“下雨了换成室内”、“避开周日公休/排队久的店”、“拆成2天”、“加一顿夜宵”）。

请你优先基于「已有候选 POI 池」做增删替换与排序调整；仅当候选池确实缺少满足需求的类型时，才允许补充不超过 2 个 `new_pois` 真实地点（id 请用 `poi-refine-1`, `poi-refine-2`）。

严格输出合法 JSON（不要输出多余文字）：
{
  "reply": "1-2句人话，清晰告诉用户具体改了哪些点位、预算/天气/公休或天数如何调整",
  "days": 1,
  "recommended_mode": "walking | transit | driving | riding | hybrid",
  "name": "调整后的路线短名称",
  "description": "1句话路线特点",
  "estimated_budget": "约 ¥xxx/人",
  "poi_ids": ["调整后顺序的 poi id 列表"],
  "day_poi_ids": {"1": ["poi-1", "poi-2"]},
  "guide_summary": "更新后的整体游玩指引摘要",
  "steps": [
    {
      "step": 1,
      "day": 1,
      "time_slot": "09:30-10:45",
      "title": "第1站标题",
      "detail": "衔接与避雷建议",
      "poi_id": "对应 poi id"
    }
  ],
  "new_pois": []
}"""


def _heuristic_refine(
    plan: TravelPlanResponse,
    target_route: RouteOption,
    instruction: str,
    travel_mode: str,
) -> tuple[RouteOption, int, str]:
    """Deterministic fallback refinement when LLM is unavailable or fails."""
    poi_map = {p.id: p for p in plan.pois}
    current_ids = list(target_route.poi_ids)
    text = instruction.strip()
    days = plan.days
    notes: list[str] = []

    if any(k in text for k in ["避开公休", "公休", "休息", "营业"]):
        open_ids = [
            pid
            for pid in current_ids
            if pid in poi_map and poi_map[pid].business_status != "closed_on_day"
        ]
        removed = [poi_map[pid].name for pid in current_ids if pid not in open_ids and pid in poi_map]
        if len(open_ids) < 2:
            for p in plan.pois:
                if p.category != "hotel" and p.business_status != "closed_on_day" and p.id not in open_ids:
                    open_ids.append(p.id)
                if len(open_ids) >= 4:
                    break
        if open_ids:
            current_ids = open_ids
            if removed:
                notes.append(f"已剔除公休门店（{'、'.join(removed)}）")

    if any(k in text for k in ["预算", "便宜", "平价", "省钱", "穷游"]):
        candidates = [p for p in plan.pois if p.category != "hotel"]
        candidates.sort(key=lambda p: p.avg_price if p.avg_price is not None else 9999)
        pick = [p.id for p in candidates[: max(4, min(6, len(candidates)))]]
        if len(pick) >= 2:
            current_ids = pick
            notes.append("已优先筛选人均更亲民的点位")

    if "2天" in text or "两天" in text:
        days = 2
        if len(current_ids) < 4:
            for p in plan.pois:
                if p.category != "hotel" and p.id not in current_ids:
                    current_ids.append(p.id)
                if len(current_ids) >= 6:
                    break
        notes.append("已拆分为 2 天行程")
    elif "3天" in text or "三天" in text:
        days = 3
        notes.append("已拆分为 3 天行程")

    ordered_ids, day_poi_ids = split_ids_by_days(current_ids, days, poi_map)
    steps = _coerce_steps([], set(poi_map), ordered_ids, poi_map, day_poi_ids)
    updated_route = RouteOption(
        id=target_route.id,
        name=target_route.name,
        style_tag=target_route.style_tag,
        description=target_route.description,
        color=target_route.color,
        estimated_budget=target_route.estimated_budget,
        poi_ids=ordered_ids,
        day_poi_ids=day_poi_ids,
        recommended_mode=target_route.recommended_mode or _coerce_mode(travel_mode, "walking"),
        mode_suitability_note=target_route.mode_suitability_note,
        guide_summary=f"微调后游览顺序：{' → '.join(poi_map[i].name for i in ordered_ids if i in poi_map)}。",
        steps=steps,
    )
    assign_and_validate_route_schedule([updated_route], poi_map)
    reply = "；".join(notes) if notes else "已按你的指令尝试保留现有站点并重新优化顺路顺序。"
    return updated_route, days, reply


async def refine_travel_plan(
    req: RefineRequest,
) -> tuple[TravelPlanResponse, str, ToolTrace]:
    """Tool 7: Refine the active route conversationally without re-searching the web."""
    start_ts = time.monotonic()
    instruction = req.instruction.strip()
    if not instruction:
        raise ValueError("请输入想调整的路线要求，例如“压低预算”或“改成雨天室内”。")

    plan = copy.deepcopy(req.plan)
    target_id = req.active_route_id or plan.active_route_id or (plan.routes[0].id if plan.routes else "route-1")
    route_idx = next((i for i, r in enumerate(plan.routes) if r.id == target_id), 0)
    if not plan.routes:
        raise ValueError("当前方案没有可微调的路线。")
    target_route = plan.routes[route_idx]

    pool_lines = []
    for p in plan.pois:
        biz = f" | 状态:{p.business_status}"
        hours = f" | 营业:{p.business_hours}" if p.business_hours else ""
        pool_lines.append(
            f"- {p.id} | {p.name} | {p.category} | {p.price_text or '待定'}{hours}{biz} | {p.highlight_tag} | {p.tips}"
        )

    user_prompt = (
        f"城市：{plan.city}；当前行程天数：{plan.days}天；出行方式：{req.travel_mode}\n"
        f"当前路线（{target_route.id} · {target_route.name}）已选站点：{target_route.poi_ids}\n"
        f"当前路线分天：{target_route.day_poi_ids or '单日'}\n"
        f"用户微调指令：{instruction}\n\n"
        "已有候选 POI 池：\n" + "\n".join(pool_lines)
    )

    try:
        raw = await call_llm_json(
            REFINE_SYSTEM_PROMPT, user_prompt, temperature=0.3, timeout=45.0
        )
        new_pois_raw = raw.get("new_pois") or []
        added_pois: list[POIItem] = []
        existing_names = {p.name.lower() for p in plan.pois}
        if isinstance(new_pois_raw, list):
            for idx, item in enumerate(new_pois_raw[:2], 1):
                if not isinstance(item, dict):
                    continue
                coerced = _coerce_poi(item, len(plan.pois) + len(added_pois) + 1, plan.city)
                coerced.id = str(item.get("id") or f"poi-refine-{idx}").strip()
                if coerced.name.lower() not in existing_names:
                    added_pois.append(coerced)
                    existing_names.add(coerced.name.lower())

        if added_pois:
            verified_new, _, _ = await verify_pois_and_hours(
                city=plan.city, pois=added_pois, weekday=plan.travel_weekday
            )
            plan.pois.extend(verified_new)

        poi_map = {p.id: p for p in plan.pois}
        valid_ids = set(poi_map.keys())
        raw_days = raw.get("days")
        try:
            new_days = max(1, min(5, int(raw_days))) if raw_days is not None else plan.days
        except (TypeError, ValueError):
            new_days = plan.days

        filtered_ids: list[str] = []
        for pid in raw.get("poi_ids") or []:
            pid_s = str(pid).strip()
            if pid_s in valid_ids and pid_s not in filtered_ids:
                filtered_ids.append(pid_s)
        if len(filtered_ids) < 2:
            filtered_ids = list(target_route.poi_ids)

        ordered_ids, day_poi_ids = split_ids_by_days(
            filtered_ids, new_days, poi_map, raw.get("day_poi_ids")
        )
        steps = _coerce_steps(raw.get("steps"), valid_ids, ordered_ids, poi_map, day_poi_ids)

        updated_route = RouteOption(
            id=target_route.id,
            name=str(raw.get("name") or target_route.name).strip(),
            style_tag=target_route.style_tag,
            description=str(raw.get("description") or target_route.description).strip(),
            color=target_route.color,
            estimated_budget=str(raw.get("estimated_budget") or target_route.estimated_budget).strip(),
            poi_ids=ordered_ids,
            day_poi_ids=day_poi_ids,
            recommended_mode=_coerce_mode(raw.get("recommended_mode"), req.travel_mode),
            mode_suitability_note=target_route.mode_suitability_note,
            guide_summary=str(raw.get("guide_summary") or "").strip()
            or f"微调后顺路顺序：{' → '.join(poi_map[i].name for i in ordered_ids)}。",
            steps=steps,
        )
        assign_and_validate_route_schedule([updated_route], poi_map)
        plan.routes[route_idx] = updated_route
        plan.days = max(plan.days, new_days)
        if target_route.id == plan.active_route_id or route_idx == 0:
            plan.active_route_id = updated_route.id
            plan.guide_summary = updated_route.guide_summary
            plan.steps = updated_route.steps

        reply = str(raw.get("reply") or "已根据你的要求完成路线微调。").strip()
        trace = timed_trace(
            tool_name="refine_travel_plan",
            title="对话式路线微调",
            phase="planning",
            status="ok",
            start_ts=start_ts,
            summary=f"指令「{instruction[:18]}」→ {reply[:45]}",
        )
        plan.tool_traces.append(trace)
        return plan, reply, trace
    except Exception as exc:
        updated_route, new_days, reply = _heuristic_refine(
            plan, target_route, instruction, req.travel_mode
        )
        plan.routes[route_idx] = updated_route
        plan.days = max(plan.days, new_days)
        if route_idx == 0:
            plan.guide_summary = updated_route.guide_summary
            plan.steps = updated_route.steps
        trace = timed_trace(
            tool_name="refine_travel_plan",
            title="对话式路线微调",
            phase="planning",
            status="fallback",
            start_ts=start_ts,
            summary=f"微调回退至规则调整（{type(exc).__name__}）：{reply[:36]}",
        )
        plan.tool_traces.append(trace)
        return plan, reply, trace
