"""API and SQLite storage integration tests."""

from __future__ import annotations

from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient

from backend import config
from backend.agent.demo_data import get_demo_plan
from backend.main import app
from backend.schemas import ImportNoteRequest
from backend.storage import db


@pytest.fixture()
def isolated_db(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    db_file = tmp_path / "test_travel.db"
    monkeypatch.setattr(config, "DB_FILE", db_file)
    db.init_db()
    return db_file


def test_core_metadata_and_demo_endpoints(isolated_db: Path) -> None:
    client = TestClient(app)

    assert client.get("/api/health").json() == {"status": "ok"}

    cfg = client.get("/api/config").json()
    assert "amapJsKey" in cfg
    assert "amapWebServiceConfigured" in cfg

    tools = client.get("/api/tools").json()
    tool_names = [t["name"] for t in tools]
    assert len(tools) == 7
    assert "refine_travel_plan" in tool_names

    rules = client.get("/api/rules").json()
    assert set(rules.keys()) == {"walking", "riding", "transit", "driving", "hybrid"}

    demo_sun = client.get("/api/demo?weekday=6").json()
    closed_names = [p["name"] for p in demo_sun["pois"] if p["business_status"] == "closed_on_day"]
    assert set(closed_names) == {"生记粥品", "九记牛腩", "兰芳园"}
    assert all(s["time_slot"] for s in demo_sun["routes"][0]["steps"])


def test_history_and_imported_notes_crud(isolated_db: Path) -> None:
    client = TestClient(app)

    demo = get_demo_plan(weekday=1)
    db.save_plan_history(demo)
    hist_list = client.get("/api/history").json()
    assert len(hist_list) == 1
    assert hist_list[0]["id"] == demo.id

    loaded = client.get(f"/api/history/{demo.id}").json()
    assert loaded["title"] == demo.title

    del_res = client.delete(f"/api/history/{demo.id}").json()
    assert del_res == {"deleted": True}
    assert client.get(f"/api/history/{demo.id}").status_code == 404

    note_res = client.post(
        "/api/import-note",
        json=ImportNoteRequest(
            title="武康路避雷贴",
            url="https://www.xiaohongshu.com/explore/123",
            content="推荐某咖啡店，避雷某网红打卡排队点",
            comments="- 评论说周二闭店",
        ).model_dump(),
    )
    assert note_res.status_code == 200
    note_id = note_res.json()["id"]

    notes = client.get("/api/imported-notes").json()
    assert len(notes) == 1
    assert notes[0]["title"] == "武康路避雷贴"

    assert client.delete(f"/api/imported-notes/{note_id}").json() == {"deleted": True}
    assert client.get("/api/imported-notes").json() == []


def test_refine_endpoint_with_mock_llm(isolated_db: Path) -> None:
    client = TestClient(app)
    demo = get_demo_plan(weekday=6)

    mock_payload = {
        "reply": "已替你剔除周日公休门店，并改排为 2 天轻松吃喝线。",
        "days": 2,
        "recommended_mode": "walking",
        "name": "周日不踩空版",
        "description": "避开公休老店的 2 日吃喝路线。",
        "estimated_budget": "约 ¥200/人",
        "poi_ids": ["demo-kuaiziji", "demo-yatloc", "demo-vission", "demo-jenny"],
        "day_poi_ids": {
            "1": ["demo-kuaiziji", "demo-yatloc"],
            "2": ["demo-vission", "demo-jenny"],
        },
        "guide_summary": "Day 1 威灵顿街，Day 2 苏豪到上环。",
        "steps": [
            {"step": 1, "day": 1, "time_slot": "11:30-12:45", "title": "筷子记", "detail": "午餐捞面", "poi_id": "demo-kuaiziji"},
            {"step": 2, "day": 1, "time_slot": "13:30-14:45", "title": "一乐烧鹅", "detail": "脆皮烧鹅", "poi_id": "demo-yatloc"},
            {"step": 3, "day": 2, "time_slot": "14:00-15:15", "title": "Vission Bakery", "detail": "开心果酥", "poi_id": "demo-vission"},
            {"step": 4, "day": 2, "time_slot": "16:00-17:00", "title": "珍妮曲奇", "detail": "伴手礼", "poi_id": "demo-jenny"},
        ],
        "new_pois": [],
    }

    with patch("backend.agent.tools.refine_tool.call_llm_json", new=AsyncMock(return_value=mock_payload)):
        res = client.post(
            "/api/refine",
            json={
                "plan": demo.model_dump(),
                "instruction": "避开周日公休店并拆成2天",
                "active_route_id": "route-1",
                "travel_mode": "walking",
            },
        )

    assert res.status_code == 200
    body = res.json()
    assert "剔除周日公休" in body["reply"]
    assert body["plan"]["days"] == 2
    assert body["plan"]["routes"][0]["day_poi_ids"]["1"]
    assert body["plan"]["routes"][0]["day_poi_ids"]["2"]
    assert body["tool_trace"]["tool_name"] == "refine_travel_plan"
    # Verify refined plan persisted to SQLite
    hist = client.get("/api/history").json()
    assert len(hist) == 1
