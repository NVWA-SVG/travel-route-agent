"""Tests for 5-stage SSE plan stream, custom replan, and search/research helpers."""

from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient

from backend import config
from backend.agent.tools.search_tool import search_travel_knowledge
from backend.main import app
from backend.research.web_search import _decode_ddg_url
from backend.schemas import POIItem, TravelIntent
from backend.storage import db


@pytest.fixture()
def isolated_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    db_file = tmp_path / "stream_test.db"
    monkeypatch.setattr(config, "DB_FILE", db_file)
    monkeypatch.setattr(config, "AMAP_WEB_SERVICE_KEY", "")
    db.init_db()
    return db_file


def test_decode_ddg_url_and_paste_notes_research() -> None:
    encoded = "//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.xiaohongshu.com%2Fexplore%2Fabc123&rut=xyz"
    assert _decode_ddg_url(encoded) == "https://www.xiaohongshu.com/explore/abc123"
    assert _decode_ddg_url("https://example.com/guide") == "https://example.com/guide"
    assert _decode_ddg_url("", "example.com/path extra") == "https://example.com/path"


@pytest.mark.anyio
async def test_search_travel_knowledge_paste_notes_mode() -> None:
    intent = TravelIntent(city="上海", area_focus="武康路", search_queries=["上海 武康路 咖啡"])
    raw, sources, label, warnings, trace = await search_travel_knowledge(
        query="武康路半日",
        intent=intent,
        research_mode="paste_notes",
        pasted_notes="推荐 %Arabica 咖啡、老麦咖啡馆，避雷排队太久。",
    )
    assert "老麦咖啡馆" in raw
    assert sources == []
    assert "粘贴" in label
    assert warnings == []
    assert trace.status == "ok"


def test_plan_stream_sse_and_replan_with_mock_llm(isolated_env: Path) -> None:
    client = TestClient(app)

    intent_json = {
        "city": "杭州",
        "area_focus": "湖滨-南山路",
        "duration": "2日游",
        "budget_preference": "均衡",
        "preferences": ["杭帮菜", "西湖步行"],
        "search_queries": ["杭州 西湖 美食", "杭州 湖滨 餐厅", "杭州 酒店"],
    }
    knowledge_json = {
        "city": "杭州",
        "center": [120.163, 30.251],
        "zoom": 15,
        "knowledge_summary": "西湖东岸聚集知味观、外婆家等口碑门店，适合短距步行+跨片区公交。",
        "pois": [
            {
                "id": "poi-1",
                "name": "知味观",
                "search_keyword": "杭州 知味观(湖滨总店)",
                "category": "food",
                "area_tag": "湖滨",
                "avg_price": 68,
                "price_text": "¥68",
                "highlight_tag": "百年点心老字号",
                "reason": "小笼包与猫耳朵人气极高。",
                "must_try": ["鲜肉小笼"],
                "tips": "周一至周日 08:30-21:30",
                "rating": 4.6,
                "is_featured": True,
                "vehicle_access": "nearby_parking",
            },
            {
                "id": "poi-2",
                "name": "断桥残雪",
                "search_keyword": "杭州 断桥残雪",
                "category": "attraction",
                "area_tag": "北山街",
                "avg_price": None,
                "price_text": "",
                "highlight_tag": "西湖经典起点",
                "reason": "清晨与黄昏最出片。",
                "must_try": ["北山街漫步"],
                "tips": "全天开放",
                "rating": 4.9,
                "is_featured": False,
                "vehicle_access": "pedestrian_only",
            },
            {
                "id": "poi-3",
                "name": "河坊街夜市摊",
                "search_keyword": "杭州 河坊街",
                "category": "food",
                "area_tag": "吴山广场",
                "avg_price": 45,
                "price_text": "¥45",
                "highlight_tag": "夜市小吃街",
                "reason": "葱包桧与定胜糕。",
                "must_try": ["葱包桧"],
                "tips": "步行街",
                "rating": 4.4,
                "is_featured": False,
                "vehicle_access": "pedestrian_only",
            },
            {
                "id": "poi-4",
                "name": "南宋御街",
                "search_keyword": "杭州 南宋御街",
                "category": "attraction",
                "area_tag": "吴山广场",
                "avg_price": None,
                "price_text": "",
                "highlight_tag": "古风步行老街",
                "reason": "适合饭后消食散步。",
                "must_try": ["古街夜景"],
                "tips": "全天开放",
                "rating": 4.7,
                "is_featured": False,
                "vehicle_access": "pedestrian_only",
            },
        ],
    }
    routes_json = {
        "title": "杭州西湖2日经典与美食漫步",
        "routes": [
            {
                "id": "route-1",
                "name": "西湖美食2日精华",
                "style_tag": "经典人气",
                "description": "Day1 湖滨-北山街，Day2 吴山老街。",
                "estimated_budget": "约 ¥150/人",
                "recommended_mode": "hybrid",
                "mode_suitability_note": "步行街区结合跨片区公交最省力。",
                "poi_ids": ["poi-1", "poi-2", "poi-3", "poi-4"],
                "day_poi_ids": {"1": ["poi-1", "poi-2"], "2": ["poi-3", "poi-4"]},
                "guide_summary": "按分日顺序游览西湖与老街。",
                "steps": [
                    {"step": 1, "day": 1, "time_slot": "09:30-10:45", "title": "知味观早点", "detail": "吃小笼包", "poi_id": "poi-1"},
                    {"step": 2, "day": 1, "time_slot": "11:15-12:30", "title": "断桥残雪", "detail": "沿白堤漫步", "poi_id": "poi-2"},
                    {"step": 3, "day": 2, "time_slot": "14:00-15:15", "title": "河坊街小吃", "detail": "品尝定胜糕", "poi_id": "poi-3"},
                    {"step": 4, "day": 2, "time_slot": "16:00-17:30", "title": "南宋御街", "detail": "逛古风老街", "poi_id": "poi-4"},
                ],
            }
        ],
    }
    replan_json = {
        "name": "自选西湖双站",
        "description": "精选2个核心站点顺路打卡。",
        "estimated_budget": "约 ¥80/人",
        "poi_ids": ["poi-2", "poi-1"],
        "guide_summary": "先逛断桥再去知味观用餐。",
        "steps": [
            {"step": 1, "day": 1, "time_slot": "09:30-10:45", "title": "断桥残雪", "detail": "湖畔漫步", "poi_id": "poi-2"},
            {"step": 2, "day": 1, "time_slot": "11:00-12:15", "title": "知味观", "detail": "午餐小笼", "poi_id": "poi-1"},
        ],
    }

    with (
        patch("backend.agent.tools.intent_tool.call_llm_json", new=AsyncMock(return_value=intent_json)),
        patch("backend.agent.tools.knowledge_tool.call_llm_json", new=AsyncMock(return_value=knowledge_json)),
        patch("backend.agent.tools.route_planner_tool.call_llm_json", new=AsyncMock(return_value=routes_json)),
    ):
        with client.stream(
            "POST",
            "/api/plan/stream",
            json={
                "query": "杭州西湖2天美食游玩",
                "city": "杭州",
                "travel_mode": "walking",
                "travel_modes": ["walking", "hybrid"],
                "research_mode": "llm_fast",
                "days": 2,
                "travel_weekday": 2,
            },
        ) as resp:
            assert resp.status_code == 200
            raw_sse = resp.read().decode("utf-8")

    events = []
    for block in raw_sse.split("\n\n"):
        for line in block.splitlines():
            if line.startswith("data:"):
                events.append(json.loads(line[5:].strip()))

    stage_events = [e for e in events if e.get("type") == "stage"]
    complete_events = [e for e in events if e.get("type") == "complete"]
    assert [e["step"] for e in stage_events] == [1, 2, 3, 4, 5]
    assert len(complete_events) == 1

    plan = complete_events[0]["plan"]
    assert plan["city"] == "杭州"
    assert plan["days"] == 2
    assert plan["travel_modes"] == ["walking", "hybrid"]
    assert plan["routes"][0]["recommended_mode"] == "hybrid"
    assert "1" in plan["routes"][0]["day_poi_ids"] and "2" in plan["routes"][0]["day_poi_ids"]

    # Saved to isolated SQLite history automatically
    history = client.get("/api/history").json()
    assert len(history) == 1
    assert history[0]["id"] == plan["id"]

    # Test /api/replan preserves all selected stops
    selected = [
        POIItem(id="poi-1", name="知味观", lng=120.1635, lat=30.2526),
        POIItem(id="poi-2", name="断桥残雪", lng=120.1512, lat=30.2586),
    ]
    with patch("backend.agent.tools.route_planner_tool.call_llm_json", new=AsyncMock(return_value=replan_json)):
        replan_res = client.post(
            "/api/replan",
            json={
                "city": "杭州",
                "query": "西湖自选",
                "travel_mode": "walking",
                "selected_pois": [p.model_dump() for p in selected],
            },
        )
    assert replan_res.status_code == 200
    replan_body = replan_res.json()
    assert set(replan_body["route"]["poi_ids"]) == {"poi-1", "poi-2"}
    assert replan_body["tool_trace"]["tool_name"] == "replan_selected_route"
