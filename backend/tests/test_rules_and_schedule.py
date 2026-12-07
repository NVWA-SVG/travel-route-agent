"""Unit tests for travel-mode rules, weekday/time-slot verification, and TSP ordering."""

from __future__ import annotations

from backend.agent.rules import get_multi_mode_prompt_block, resolve_travel_modes
from backend.agent.tools.amap_verify_tool import (
    assign_and_validate_route_schedule,
    check_step_time_conflict,
    evaluate_weekday_status,
    parse_open_windows,
    parse_step_slot,
)
from backend.agent.tools.route_planner_tool import (
    _fallback_routes,
    _haversine_km,
    optimize_poi_order,
)
from backend.schemas import GuideStep, POIItem, RouteOption


def test_resolve_travel_modes_deduplicates_and_falls_back() -> None:
    assert resolve_travel_modes("walking", None) == ["walking"]
    assert resolve_travel_modes("driving", []) == ["driving"]
    assert resolve_travel_modes("walking", ["transit", "walking", "transit", "hybrid"]) == [
        "transit",
        "walking",
        "hybrid",
    ]
    multi_block = get_multi_mode_prompt_block(["walking", "hybrid"])
    assert "用户多选出行方式偏好" in multi_block
    assert "智能混合" in multi_block


def test_weekday_closed_day_evaluation() -> None:
    status_sun, warn_sun = evaluate_weekday_status(
        "周一至周六 12:30-22:30,周日关闭", "", weekday=6
    )
    assert status_sun == "closed_on_day"
    assert "周日" in warn_sun

    status_tue, warn_tue = evaluate_weekday_status(
        "周一至周六 12:30-22:30", "", weekday=1
    )
    assert status_tue == "open"
    assert warn_tue == ""


def test_parse_open_windows_and_time_conflicts() -> None:
    assert parse_open_windows("06:30-14:00") == [(390, 840)]
    assert parse_open_windows("10:00-14:00, 17:00-21:30") == [(600, 840), (1020, 1290)]
    assert parse_open_windows("18:00-02:00") == [(1080, 1560)]
    assert parse_open_windows("24小时营业") == [(0, 1440)]
    assert parse_step_slot("09:30-10:45") == (570, 645)

    # Morning dim sum shop scheduled at dinner -> conflict
    warn = check_step_time_conflict("周一至周日 06:30-14:00", "18:30-19:45")
    assert warn != ""
    assert "超出营业时间" in warn

    # Lunch gap between split service hours -> conflict
    gap_warn = check_step_time_conflict("10:00-14:00, 17:00-21:30", "14:30-15:45")
    assert gap_warn != ""

    # Overnight bar scheduled at 23:30-00:45 -> open
    night_ok = check_step_time_conflict("18:00-02:00", "23:30-00:45")
    assert night_ok == ""

    # Normal overlap -> ok
    ok = check_step_time_conflict("08:30-21:30", "12:00-13:15")
    assert ok == ""


def test_assign_and_validate_route_schedule_populates_slots_and_warnings() -> None:
    pois = [
        POIItem(id="p1", name="早茶铺", business_hours="06:30-13:30"),
        POIItem(id="p2", name="夜市档", business_hours="17:00-23:30"),
    ]
    route = RouteOption(
        id="route-1",
        name="测试线",
        style_tag="测试",
        poi_ids=["p1", "p2"],
        steps=[
            GuideStep(step=1, day=1, time_slot="", title="第一站早茶", detail="", poi_id="p1"),
            GuideStep(step=2, day=1, time_slot="", title="第二站夜市", detail="", poi_id="p2"),
        ],
    )
    assign_and_validate_route_schedule([route], {p.id: p for p in pois})
    assert route.steps[0].time_slot == "09:30-10:45"
    assert route.steps[0].time_warning == ""
    assert route.steps[1].time_slot == "11:00-12:15"
    assert "超出营业时间" in route.steps[1].time_warning


def test_tsp_optimize_poi_order_shortens_zigzag() -> None:
    coords = {
        "p1": (114.150, 22.280),
        "p2": (114.190, 22.280),
        "p3": (114.151, 22.281),
        "p4": (114.189, 22.281),
        "p5": (114.152, 22.282),
    }
    pois = [
        POIItem(id=pid, name=pid, lng=lng, lat=lat)
        for pid, (lng, lat) in coords.items()
    ]
    poi_map = {p.id: p for p in pois}
    zigzag = ["p1", "p2", "p3", "p4", "p5"]
    optimized = optimize_poi_order(zigzag, poi_map)

    def total_km(seq: list[str]) -> float:
        return sum(_haversine_km(coords[seq[i]], coords[seq[i + 1]]) for i in range(len(seq) - 1))

    assert optimized[0] == "p1"
    assert set(optimized) == set(zigzag)
    assert total_km(optimized) < total_km(zigzag)


def test_fallback_routes_supports_multiday_splitting() -> None:
    pois = [
        POIItem(id=f"p{i}", name=f"点{i}", category="food", lng=120.1 + i * 0.002, lat=30.2 + i * 0.001)
        for i in range(1, 9)
    ]
    routes = _fallback_routes("杭州", pois, "hybrid", ["walking", "hybrid"], days=2)
    assert len(routes) == 3
    for r in routes:
        assert "1" in r.day_poi_ids and "2" in r.day_poi_ids
        assert all(s.time_slot for s in r.steps)
