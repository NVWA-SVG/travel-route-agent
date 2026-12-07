"""FastAPI entrypoint for travel-route-agent."""

from __future__ import annotations

import json
from contextlib import asynccontextmanager
from typing import Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

from backend import config
from backend.agent.demo_data import get_demo_plan
from backend.agent.planner import (
    generate_plan,
    generate_plan_stream,
    refine_plan,
    replan_route,
)
from backend.agent.rules import TRAVEL_MODE_RULES
from backend.agent.tools import TOOL_REGISTRY
from backend.research.web_search import get_search_status
from backend.schemas import (
    HistorySummary,
    ImportedNoteItem,
    ImportNoteRequest,
    PlanRequest,
    RefineRequest,
    RefineResponse,
    ReplanRequest,
    ReplanResponse,
    TravelPlanResponse,
)
from backend.storage.db import (
    delete_imported_note,
    delete_plan_history,
    get_plan_history,
    init_db,
    list_imported_notes,
    list_plan_history,
    save_imported_note,
)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(title="Travel Route Agent API", version="0.4.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
    ],
    allow_origin_regex=r"^chrome-extension://.*$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/config")
async def get_client_config() -> dict:
    return {
        "amapJsKey": config.AMAP_JS_KEY,
        "amapSecurityCode": config.AMAP_SECURITY_CODE,
        "amapWebServiceConfigured": bool(config.AMAP_WEB_SERVICE_KEY),
        "llmConfigured": bool(config.LLM_API_KEY),
        "llmModel": config.LLM_MODEL,
        "search": get_search_status(),
    }


@app.get("/api/tools")
async def list_agent_tools() -> list[dict]:
    return [spec.model_dump() for spec in TOOL_REGISTRY]


@app.get("/api/rules")
async def list_travel_mode_rules() -> dict[str, dict]:
    return {mode: rule.model_dump() for mode, rule in TRAVEL_MODE_RULES.items()}


@app.get("/api/search/status")
async def search_status() -> dict:
    return get_search_status()


@app.get("/api/demo", response_model=TravelPlanResponse)
async def get_demo(
    weekday: Optional[int] = Query(default=None, ge=0, le=6),
) -> TravelPlanResponse:
    return get_demo_plan(weekday=weekday)


@app.post("/api/plan", response_model=TravelPlanResponse)
async def create_plan(req: PlanRequest) -> TravelPlanResponse:
    try:
        return await generate_plan(req)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=500, detail=f"路线规划失败: {type(exc).__name__}: {exc}"
        ) from exc


@app.post("/api/plan/stream")
async def create_plan_stream(req: PlanRequest) -> StreamingResponse:
    async def event_generator():
        try:
            async for event in generate_plan_stream(req):
                payload = json.dumps(event, ensure_ascii=False)
                yield f"data: {payload}\n\n"
        except Exception as exc:
            err_payload = json.dumps(
                {"type": "error", "message": f"{type(exc).__name__}: {exc}"},
                ensure_ascii=False,
            )
            yield f"data: {err_payload}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.post("/api/replan", response_model=ReplanResponse)
async def replan_custom_route(req: ReplanRequest) -> ReplanResponse:
    try:
        return await replan_route(req)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=500, detail=f"自选路线重排失败: {type(exc).__name__}: {exc}"
        ) from exc


@app.post("/api/refine", response_model=RefineResponse)
async def refine_existing_plan(req: RefineRequest) -> RefineResponse:
    try:
        return await refine_plan(req)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=500, detail=f"路线微调失败: {type(exc).__name__}: {exc}"
        ) from exc


@app.post("/api/import-note", response_model=ImportedNoteItem)
async def import_clipped_note(req: ImportNoteRequest) -> ImportedNoteItem:
    try:
        return save_imported_note(req)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=500, detail=f"剪藏笔记保存失败: {type(exc).__name__}: {exc}"
        ) from exc


@app.get("/api/imported-notes", response_model=list[ImportedNoteItem])
async def get_imported_notes() -> list[ImportedNoteItem]:
    return list_imported_notes()


@app.delete("/api/imported-notes/{note_id}")
async def remove_imported_note(note_id: str) -> dict[str, bool]:
    deleted = delete_imported_note(note_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="未找到该剪藏笔记")
    return {"deleted": True}


@app.get("/api/history", response_model=list[HistorySummary])
async def list_history() -> list[HistorySummary]:
    return list_plan_history()


@app.get("/api/history/{plan_id}", response_model=TravelPlanResponse)
async def get_history_detail(plan_id: str) -> TravelPlanResponse:
    plan = get_plan_history(plan_id)
    if not plan:
        raise HTTPException(status_code=404, detail="未找到该历史行程")
    return plan


@app.delete("/api/history/{plan_id}")
async def remove_history_item(plan_id: str) -> dict[str, bool]:
    deleted = delete_plan_history(plan_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="未找到该历史行程")
    return {"deleted": True}
