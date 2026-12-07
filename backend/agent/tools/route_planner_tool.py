"""Tools 4 & 5: Dynamic multi-route planning and custom multi-point replanning."""

from __future__ import annotations

import math
import time
from typing import Any

from backend.agent.llm_client import call_llm_json
from backend.agent.rules import (
    TRAVEL_MODE_RULES,
    get_mode_prompt_block,
    get_multi_mode_prompt_block,
    resolve_travel_modes,
)
from backend.agent.tools.amap_verify_tool import assign_and_validate_route_schedule
from backend.agent.tools.base import timed_trace
from backend.schemas import (
    GuideStep,
    POIItem,
    ReplanRequest,
    RouteOption,
    ToolTrace,
    TravelIntent,
    TravelMode,
)

ROUTE_OPTIONS_SYSTEM_PROMPT = """你是一位专业出行路线规划师（generate_route_options）。
你已经获得了梳理好的「候选 POI 知识池」。现在请从中灵活组合，生成 **3 条各有侧重、动线顺路、不走回头路** 的备选路线供用户选择。

严格输出合法 JSON：
{
  "title": "本次出行总标题（如：广州越秀老城美食与古迹多方案漫步）",
  "routes": [
    {
      "id": "route-1",
      "name": "经典必吃打卡线",
      "style_tag": "经典人气",
      "description": "1句话说明这条线的亮点与适合人群",
      "estimated_budget": "约 ¥160/人",
      "recommended_mode": "walking | transit | driving | riding | hybrid",
      "mode_suitability_note": "1句说明为何推荐该出行方式（或为何当前方式不适合进窄巷/太远）",
      "poi_ids": ["poi-1", "poi-3", "poi-4", "poi-6"],
      "day_poi_ids": {"1": ["poi-1", "poi-3"], "2": ["poi-4", "poi-6"]},
      "guide_summary": "切记！到达[城市]后打开GPS跟随路线游玩：第1步点击右下角【当前位置】；第2步...",
      "steps": [
        {
          "step": 1,
          "day": 1,
          "time_slot": "09:30-10:45",
          "title": "简短步骤标题（不超过16字）",
          "detail": "串联动线说明、交通衔接与错峰建议",
          "poi_id": "poi-1"
        }
      ]
    }
  ]
}

要求：
1. 必须生成 **3 条差异化路线**：
   - `route-1`（style_tag: 经典人气）：串联最核心景点 + 1~2家必吃招牌老店（4~6个点/日）
   - `route-2`（style_tag: 深度吃货）：以小吃/老字号/甜品/咖啡串联为主，吃喝密度高（5~7个点/日）
   - `route-3`（style_tag: 松弛漫步）：人少好逛、拍照氛围感强 + 顺路咖啡/小馆（4~5个点/日）
2. `poi_ids` 只能使用候选池里实际存在的 `id`，按合理游览先后顺序排列（一般不把酒店放进步行游玩主线，除非该线路主打入住周边）。
3. 每条线路必须有对应的 `steps`（数量与主要站点一致，带合理的 `day` 和早午晚 `time_slot`，切勿把早茶店排到深夜或把夜市排在上午）和 `guide_summary`。若行程天数 > 1，必须同时填写 `day_poi_ids`（按 `"1"`, `"2"`... 分天列出站点）。"""

REPLAN_SYSTEM_PROMPT = """你是一位出行动态动线优化师（replan_selected_route）。
用户刚刚在地图上自主勾选了一组想去的多点集合（可能包含景点、美食、酒店，甚至包含刚搜索出来的附近门店）。
请你**完整保留用户选中的所有点位（一个都不能少）**，根据它们的地理经纬度与品类特性（如正餐、甜品咖啡、酒店入住），重新编排最顺路、少折返的游览顺序，并生成新的分步游玩指引。

严格输出合法 JSON：
{
  "name": "自选定制路线（或更有概括性的短名称）",
  "description": "1句话概括这条自选组合的动线特点",
  "estimated_budget": "约 ¥xxx/人",
  "poi_ids": ["按最优游览顺序排列的全部选中 poi id"],
  "guide_summary": "切记！打开GPS跟随你的自选路线游玩：第1步...",
  "steps": [
    {
      "step": 1,
      "title": "第1站标题",
      "detail": "衔接方式、亮点或排队提醒",
      "poi_id": "对应 poi id"
    }
  ]
}"""

ROUTE_COLORS = ["#0ea5e9", "#f43f5e", "#10b981"]


def _coerce_steps(
    raw_steps: Any,
    valid_ids: set[str],
    fallback_ids: list[str],
    poi_map: dict[str, POIItem],
    day_poi_ids: dict[str, list[str]] | None = None,
) -> list[GuideStep]:
    pid_to_day: dict[str, int] = {}
    for d_key, id_list in (day_poi_ids or {}).items():
        try:
            d_num = max(1, int(d_key))
        except (TypeError, ValueError):
            continue
        for pid in id_list:
            pid_to_day[pid] = d_num

    steps: list[GuideStep] = []
    if isinstance(raw_steps, list):
        for idx, item in enumerate(raw_steps, 1):
            if not isinstance(item, dict):
                continue
            pid = str(item.get("poi_id") or "").strip() or None
            if pid and pid not in valid_ids:
                pid = None
            raw_day = item.get("day")
            try:
                day_num = max(1, int(raw_day)) if raw_day is not None else pid_to_day.get(pid or "", 1)
            except (TypeError, ValueError):
                day_num = pid_to_day.get(pid or "", 1)
            steps.append(
                GuideStep(
                    step=idx,
                    day=day_num,
                    time_slot=str(item.get("time_slot") or "").strip(),
                    time_warning="",
                    title=str(item.get("title") or f"第{idx}站").strip(),
                    detail=str(item.get("detail") or "").strip(),
                    poi_id=pid,
                )
            )
    if not steps:
        for idx, pid in enumerate(fallback_ids, 1):
            p = poi_map[pid]
            steps.append(
                GuideStep(
                    step=idx,
                    day=pid_to_day.get(pid, 1),
                    time_slot="",
                    time_warning="",
                    title=f"前往 {p.name}",
                    detail=p.reason or p.highlight_tag or "顺路打卡该站点。",
                    poi_id=pid,
                )
            )
    return steps


def split_ids_by_days(
    poi_ids: list[str], days: int, poi_map: dict[str, POIItem], raw_day_map: Any = None
) -> tuple[list[str], dict[str, list[str]]]:
    """Build day_poi_ids for multi-day trips and optimize each day independently."""
    if days <= 1:
        return optimize_poi_order(poi_ids, poi_map), {}

    day_map: dict[str, list[str]] = {str(d): [] for d in range(1, days + 1)}
    used: set[str] = set()
    valid_set = set(poi_ids)

    if isinstance(raw_day_map, dict):
        for d in range(1, days + 1):
            key = str(d)
            for raw_pid in raw_day_map.get(key) or []:
                pid = str(raw_pid).strip()
                if pid in valid_set and pid not in used:
                    day_map[key].append(pid)
                    used.add(pid)

    remaining = [pid for pid in poi_ids if pid not in used]
    if remaining:
        # Fill empty days first, then distribute evenly
        empty_days = [str(d) for d in range(1, days + 1) if not day_map[str(d)]]
        for pid in remaining:
            target_day = empty_days.pop(0) if empty_days else min(
                (str(d) for d in range(1, days + 1)), key=lambda k: len(day_map[k])
            )
            day_map[target_day].append(pid)

    merged_ids: list[str] = []
    optimized_day_map: dict[str, list[str]] = {}
    for d in range(1, days + 1):
        key = str(d)
        if day_map[key]:
            opt = optimize_poi_order(day_map[key], poi_map)
            optimized_day_map[key] = opt
            merged_ids.extend(opt)

    return merged_ids, optimized_day_map


def _haversine_km(a: tuple[float, float], b: tuple[float, float]) -> float:
    lat1, lat2 = math.radians(a[1]), math.radians(b[1])
    dlat = lat2 - lat1
    dlng = math.radians(b[0] - a[0])
    h = (
        math.sin(dlat / 2) ** 2
        + math.cos(lat1) * math.cos(lat2) * math.sin(dlng / 2) ** 2
    )
    return 6371.0 * 2 * math.atan2(math.sqrt(h), math.sqrt(1 - h))


def optimize_poi_order(poi_ids: list[str], poi_map: dict[str, POIItem]) -> list[str]:
    """Optimize stop order using Nearest-Neighbor + 2-opt when real coordinates exist."""
    if len(poi_ids) < 3:
        return list(poi_ids)

    with_coords: list[str] = []
    without_coords: list[str] = []
    for pid in poi_ids:
        p = poi_map.get(pid)
        if p and p.lng is not None and p.lat is not None:
            with_coords.append(pid)
        else:
            without_coords.append(pid)

    if len(with_coords) < 3:
        return list(poi_ids)

    coord = {pid: (float(poi_map[pid].lng), float(poi_map[pid].lat)) for pid in with_coords}  # type: ignore[arg-type]

    # Nearest-neighbor starting from first stop
    ordered = [with_coords[0]]
    remaining = list(with_coords[1:])
    while remaining:
        last = coord[ordered[-1]]
        nearest = min(remaining, key=lambda pid: _haversine_km(last, coord[pid]))
        ordered.append(nearest)
        remaining.remove(nearest)

    # 2-opt swap refinement (open path, keeping index 0 start fixed)
    def path_dist(seq: list[str]) -> float:
        return sum(_haversine_km(coord[seq[i]], coord[seq[i + 1]]) for i in range(len(seq) - 1))

    improved = True
    while improved:
        improved = False
        best_dist = path_dist(ordered)
        for i in range(1, len(ordered) - 1):
            for j in range(i + 1, len(ordered)):
                candidate = ordered[:i] + ordered[i : j + 1][::-1] + ordered[j + 1 :]
                cand_dist = path_dist(candidate)
                if cand_dist + 1e-6 < best_dist:
                    ordered = candidate
                    best_dist = cand_dist
                    improved = True

    return ordered + without_coords


def _coerce_mode(raw_mode: Any, fallback: str) -> TravelMode:
    val = str(raw_mode or "").strip().lower()
    if val in {"walking", "transit", "driving", "riding", "hybrid"}:
        return val  # type: ignore[return-value]
    if fallback in {"walking", "transit", "driving", "riding", "hybrid"}:
        return fallback  # type: ignore[return-value]
    return "walking"


def _fallback_routes(
    city: str,
    pois: list[POIItem],
    travel_mode: str = "walking",
    allowed_modes: list[TravelMode] | None = None,
    days: int = 1,
) -> list[RouteOption]:
    poi_map = {p.id: p for p in pois}
    non_hotels = [p for p in pois if p.category != "hotel"] or pois
    foods = [p for p in pois if p.category == "food"] or non_hotels
    attrs = [p for p in pois if p.category == "attraction"]
    modes = resolve_travel_modes(_coerce_mode(travel_mode, "walking"), allowed_modes)

    stop_cap = min(len(non_hotels), max(5, days * 4))
    ids_1 = [p.id for p in non_hotels[:stop_cap]]
    ids_2 = [p.id for p in foods[: min(len(foods), max(6, days * 4))]]
    if len(ids_2) < 3:
        for p in non_hotels:
            if p.id not in ids_2:
                ids_2.append(p.id)
            if len(ids_2) >= min(len(non_hotels), max(4, days * 3)):
                break
    ids_3 = [p.id for p in ((attrs[: max(2, days)] + foods[-max(3, days * 2) :]) if attrs else non_hotels[-max(4, days * 3) :])]
    ids_3 = list(dict.fromkeys(ids_3))

    specs = [
        ("route-1", "经典必吃打卡线", "经典人气", ROUTE_COLORS[0], ids_1),
        ("route-2", "深度吃货扫街线", "深度吃货", ROUTE_COLORS[1], ids_2),
        ("route-3", "松弛人文漫步线", "松弛漫步", ROUTE_COLORS[2], ids_3),
    ]
    routes: list[RouteOption] = []
    for idx, (rid, name, tag, color, ids) in enumerate(specs):
        if len(ids) < 2:
            ids = [p.id for p in pois[: min(4, len(pois))]]
        ordered_ids, day_poi_ids = split_ids_by_days(ids, days, poi_map)
        ped_count = sum(1 for i in ordered_ids if poi_map[i].vehicle_access == "pedestrian_only")
        if ped_count > 0:
            if "hybrid" in modes:
                rec_mode: TravelMode = "hybrid"
                note = "包含步行街及多站点，推荐智能混合（短距步行+长段公交）"
            elif "walking" in modes:
                rec_mode = "walking"
                note = "包含步行街或密集小店，推荐步行串联"
            elif "transit" in modes:
                rec_mode = "transit"
                note = "核心点位位于步行区，建议公共交通外围抵达后步行"
            else:
                rec_mode = modes[0]
                note = f"按用户勾选偏好匹配「{TRAVEL_MODE_RULES[rec_mode].label}」"
        else:
            rec_mode = modes[idx % len(modes)] if len(modes) > 1 else modes[0]
            note = f"按用户勾选偏好智能匹配「{TRAVEL_MODE_RULES[rec_mode].label}」"
        routes.append(
            RouteOption(
                id=rid,
                name=name,
                style_tag=tag,
                description=f"围绕{city}精选高分站点串联。",
                color=color,
                estimated_budget="",
                poi_ids=ordered_ids,
                day_poi_ids=day_poi_ids,
                recommended_mode=rec_mode,
                mode_suitability_note=note,
                guide_summary=f"切记！到达{city}后点击右下角【当前位置】，按顺序打卡：{' → '.join(poi_map[i].name for i in ordered_ids)}。",
                steps=_coerce_steps([], set(poi_map), ordered_ids, poi_map, day_poi_ids),
            )
        )
    assign_and_validate_route_schedule(routes, poi_map)
    return routes


async def generate_route_options(
    city: str,
    intent: TravelIntent,
    travel_mode: str,
    knowledge_summary: str,
    pois: list[POIItem],
    travel_modes: list[TravelMode] | None = None,
    days: int = 1,
) -> tuple[str, list[RouteOption], ToolTrace]:
    """Tool 4: Synthesize 3 distinct route options from the candidate POI pool."""
    start_ts = time.monotonic()
    poi_map = {p.id: p for p in pois}
    valid_ids = set(poi_map.keys())
    allowed_modes = resolve_travel_modes(_coerce_mode(travel_mode, "walking"), travel_modes)
    modes_label = "/".join(TRAVEL_MODE_RULES[m].label for m in allowed_modes)
    access_label = {
        "direct": "车辆直达",
        "nearby_parking": "外围停车",
        "pedestrian_only": "仅限步行",
    }

    catalog_lines = []
    for p in pois:
        biz_tag = ""
        if p.business_status == "closed_on_day":
            biz_tag = " | ⚠️当日可能公休(尽量避开)"
        elif p.business_status == "unverified":
            biz_tag = " | ⚠️待核实"
        hours_tag = f" | 营业:{p.business_hours}" if p.business_hours else ""
        coord_tag = f" | ({p.lng:.4f},{p.lat:.4f})" if p.lng is not None and p.lat is not None else ""
        catalog_lines.append(
            f"- {p.id} | {p.name} | {p.category} | 片区:{p.area_tag or '核心区'} | {access_label.get(p.vehicle_access, '车辆直达')}{hours_tag}{coord_tag}{biz_tag} | {p.price_text or '免费/待定'} | {p.highlight_tag}"
        )
    mode_rules_block = get_multi_mode_prompt_block(allowed_modes)
    day_hint = (
        f"请规划为 {days} 天分日行程（务必返回 day_poi_ids 与每步 day=1..{days} 及合理的 time_slot）。"
        if days > 1
        else "本次为单日行程（day=1），请为每步分配合理的早/午/晚 time_slot（避开打烊时段）。"
    )
    user_prompt = (
        f"城市：{city}（片区：{intent.area_focus or '核心区'}），用户允许的出行方式：{' / '.join(TRAVEL_MODE_RULES[m].label for m in allowed_modes)}，行程天数：{days}天，时长：{intent.duration}\n"
        f"{day_hint}\n"
        f"{mode_rules_block}\n\n"
        f"知识梳理摘要：{knowledge_summary}\n\n"
        "候选 POI 知识池：\n" + "\n".join(catalog_lines)
    )

    try:
        raw = await call_llm_json(ROUTE_OPTIONS_SYSTEM_PROMPT, user_prompt, temperature=0.4)
        title = str(raw.get("title") or f"{city}{intent.area_focus or ''}精选多路线攻略").strip()
        routes: list[RouteOption] = []

        for idx, item in enumerate((raw.get("routes") or [])[:3]):
            if not isinstance(item, dict):
                continue
            raw_ids = [str(pid).strip() for pid in (item.get("poi_ids") or [])]
            filtered_ids: list[str] = []
            for pid in raw_ids:
                if pid in valid_ids and pid not in filtered_ids:
                    filtered_ids.append(pid)
            if len(filtered_ids) < 2:
                for p in pois:
                    if p.category != "hotel" and p.id not in filtered_ids:
                        filtered_ids.append(p.id)
                    if len(filtered_ids) >= min(len(pois), max(4, days * 3)):
                        break

            ordered_ids, day_poi_ids = split_ids_by_days(
                filtered_ids, days, poi_map, item.get("day_poi_ids")
            )
            steps = _coerce_steps(
                item.get("steps"), valid_ids, ordered_ids, poi_map, day_poi_ids
            )
            rid = f"route-{idx + 1}"
            routes.append(
                RouteOption(
                    id=rid,
                    name=str(item.get("name") or f"备选路线 {idx + 1}").strip(),
                    style_tag=str(item.get("style_tag") or "推荐路线").strip(),
                    description=str(item.get("description") or "").strip(),
                    color=ROUTE_COLORS[idx % len(ROUTE_COLORS)],
                    estimated_budget=str(item.get("estimated_budget") or "").strip(),
                    poi_ids=ordered_ids,
                    day_poi_ids=day_poi_ids,
                    recommended_mode=_coerce_mode(item.get("recommended_mode"), allowed_modes[0]),
                    mode_suitability_note=str(item.get("mode_suitability_note") or "").strip(),
                    guide_summary=str(item.get("guide_summary") or "").strip()
                    or f"按顺序游览：{' → '.join(poi_map[i].name for i in ordered_ids)}。",
                    steps=steps,
                )
            )

        if not routes:
            routes = _fallback_routes(city, pois, allowed_modes[0], allowed_modes, days=days)
        else:
            assign_and_validate_route_schedule(routes, poi_map)

        trace = timed_trace(
            tool_name="generate_route_options",
            title="多路线动态规划",
            phase="planning",
            status="ok",
            start_ts=start_ts,
            summary=f"按「{modes_label}」{days}日规范生成 {len(routes)} 条风格路线（{' / '.join(r.name for r in routes)}）",
        )
        return title, routes, trace
    except Exception as exc:
        routes = _fallback_routes(city, pois, allowed_modes[0], allowed_modes, days=days)
        trace = timed_trace(
            tool_name="generate_route_options",
            title="多路线动态规划",
            phase="planning",
            status="fallback",
            start_ts=start_ts,
            summary=f"多路线规划回退为预设组合（{type(exc).__name__}），已生成 {len(routes)} 条路线",
        )
        return f"{city}{intent.area_focus or ''}精选路线", routes, trace


async def replan_selected_route(req: ReplanRequest) -> tuple[RouteOption, ToolTrace]:
    """Tool 5: Optimize visiting order and steps for user-selected multi-point stops."""
    start_ts = time.monotonic()
    selected = req.selected_pois
    if len(selected) < 2:
        raise ValueError("请至少选择 2 个点位后再进行自选路线规划。")

    poi_map = {p.id: p for p in selected}
    valid_ids = set(poi_map.keys())
    original_ids = [p.id for p in selected]

    lines = []
    for p in selected:
        coord = f"({p.lng:.5f},{p.lat:.5f})" if p.lng is not None and p.lat is not None else "坐标待定"
        lines.append(
            f"- id:{p.id} | {p.name} | {p.category} | {coord} | {p.price_text or '待定'} | {p.highlight_tag} | {p.tips}"
        )

    mode_rules_block = get_mode_prompt_block(_coerce_mode(req.travel_mode, "walking"))
    user_prompt = (
        f"城市：{req.city}；出行方式：{req.travel_mode}；补充背景：{req.query or '用户自选多点路线'}\n"
        f"{mode_rules_block}\n"
        f"请将以下 {len(selected)} 个已选点位全部纳入路线，按最顺路、不绕路原则重排顺序（若存在步行街不可直达点位请在步骤中提示外围停放/步行接入）：\n"
        + "\n".join(lines)
    )

    try:
        raw = await call_llm_json(REPLAN_SYSTEM_PROMPT, user_prompt, temperature=0.3, timeout=40.0)
        ordered_ids: list[str] = []
        for pid in raw.get("poi_ids") or []:
            pid_s = str(pid).strip()
            if pid_s in valid_ids and pid_s not in ordered_ids:
                ordered_ids.append(pid_s)
        # Ensure zero selected stops are ever dropped
        for pid in original_ids:
            if pid not in ordered_ids:
                ordered_ids.append(pid)

        ordered_ids = optimize_poi_order(ordered_ids, poi_map)
        steps = _coerce_steps(raw.get("steps"), valid_ids, ordered_ids, poi_map)
        route = RouteOption(
            id="route-custom",
            name=str(raw.get("name") or f"自选定制路线（{len(ordered_ids)}站）").strip(),
            style_tag="自选定制",
            description=str(raw.get("description") or "根据你勾选的点位动态优化动线顺序。").strip(),
            color="#8b5cf6",
            estimated_budget=str(raw.get("estimated_budget") or "").strip(),
            poi_ids=ordered_ids,
            guide_summary=str(raw.get("guide_summary") or "").strip()
            or f"自选路线顺路游览顺序：{' → '.join(poi_map[i].name for i in ordered_ids)}。",
            steps=steps,
        )
        assign_and_validate_route_schedule([route], poi_map)
        trace = timed_trace(
            tool_name="replan_selected_route",
            title="多点自选动态重排",
            phase="planning",
            status="ok",
            start_ts=start_ts,
            summary=f"已为 {len(ordered_ids)} 个自选点位重排顺路顺序并更新游玩指引",
        )
        return route, trace
    except Exception as exc:
        ordered_fallback = optimize_poi_order(original_ids, poi_map)
        route = RouteOption(
            id="route-custom",
            name=f"自选定制路线（{len(ordered_fallback)}站）",
            style_tag="自选定制",
            description="按已选点位生成串联路线。",
            color="#8b5cf6",
            estimated_budget="",
            poi_ids=ordered_fallback,
            guide_summary=f"自选路线顺路游览顺序：{' → '.join(poi_map[i].name for i in ordered_fallback)}。",
            steps=_coerce_steps([], valid_ids, ordered_fallback, poi_map),
        )
        assign_and_validate_route_schedule([route], poi_map)
        trace = timed_trace(
            tool_name="replan_selected_route",
            title="多点自选动态重排",
            phase="planning",
            status="fallback",
            start_ts=start_ts,
            summary=f"动态重排回退为当前勾选顺序（{type(exc).__name__}）",
        )
        return route, trace
