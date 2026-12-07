"""SQLite persistence for generated travel plans."""

from __future__ import annotations

import sqlite3
import uuid
from datetime import datetime
from typing import Optional

from backend import config
from backend.schemas import (
    HistorySummary,
    ImportedNoteItem,
    ImportNoteRequest,
    TravelPlanResponse,
)

MAX_HISTORY_ROWS = 30
MAX_NOTE_ROWS = 20


def _connect() -> sqlite3.Connection:
    config.DB_FILE.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(config.DB_FILE))
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    """Initialize SQLite schema if missing."""
    with _connect() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS saved_plans (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                city TEXT NOT NULL,
                travel_mode TEXT NOT NULL,
                travel_weekday INTEGER NOT NULL DEFAULT 0,
                poi_count INTEGER NOT NULL DEFAULT 0,
                route_count INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                plan_json TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS imported_notes (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                url TEXT NOT NULL,
                content TEXT NOT NULL,
                comments TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.commit()


def save_plan_history(plan: TravelPlanResponse) -> None:
    """Upsert a generated plan and trim history beyond MAX_HISTORY_ROWS."""
    init_db()
    now_iso = datetime.now().isoformat(timespec="seconds")
    plan_json = plan.model_dump_json()
    with _connect() as conn:
        conn.execute(
            """
            INSERT INTO saved_plans (
                id, title, city, travel_mode, travel_weekday,
                poi_count, route_count, created_at, plan_json
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                city = excluded.city,
                travel_mode = excluded.travel_mode,
                travel_weekday = excluded.travel_weekday,
                poi_count = excluded.poi_count,
                route_count = excluded.route_count,
                created_at = excluded.created_at,
                plan_json = excluded.plan_json
            """,
            (
                plan.id,
                plan.title,
                plan.city,
                plan.travel_mode,
                plan.travel_weekday,
                len(plan.pois),
                len(plan.routes),
                now_iso,
                plan_json,
            ),
        )
        conn.execute(
            """
            DELETE FROM saved_plans
            WHERE id NOT IN (
                SELECT id FROM saved_plans
                ORDER BY created_at DESC
                LIMIT ?
            )
            """,
            (MAX_HISTORY_ROWS,),
        )
        conn.commit()


def list_plan_history(limit: int = 20) -> list[HistorySummary]:
    """Return newest-first list of saved travel plans."""
    init_db()
    with _connect() as conn:
        rows = conn.execute(
            """
            SELECT id, title, city, travel_mode, travel_weekday,
                   poi_count, route_count, created_at
            FROM saved_plans
            ORDER BY created_at DESC
            LIMIT ?
            """,
            (limit,),
        ).fetchall()
    return [
        HistorySummary(
            id=row["id"],
            title=row["title"],
            city=row["city"],
            travel_mode=row["travel_mode"],
            travel_weekday=int(row["travel_weekday"]),
            poi_count=int(row["poi_count"]),
            route_count=int(row["route_count"]),
            created_at=row["created_at"],
        )
        for row in rows
    ]


def get_plan_history(plan_id: str) -> Optional[TravelPlanResponse]:
    """Load a full saved TravelPlanResponse by id."""
    init_db()
    with _connect() as conn:
        row = conn.execute(
            "SELECT plan_json FROM saved_plans WHERE id = ?",
            (plan_id,),
        ).fetchone()
    if not row:
        return None
    return TravelPlanResponse.model_validate_json(row["plan_json"])


def delete_plan_history(plan_id: str) -> bool:
    """Delete a saved plan by id, returning whether a row was removed."""
    init_db()
    with _connect() as conn:
        cur = conn.execute("DELETE FROM saved_plans WHERE id = ?", (plan_id,))
        conn.commit()
        return cur.rowcount > 0


def save_imported_note(req: ImportNoteRequest) -> ImportedNoteItem:
    """Persist a clipped travel/Xiaohongshu note pushed by the browser extension."""
    init_db()
    note_id = f"note-{uuid.uuid4().hex[:8]}"
    now_iso = datetime.now().isoformat(timespec="seconds")
    title = (req.title or "").strip() or "网页剪藏攻略"
    url = (req.url or "").strip()
    content = (req.content or "").strip()
    comments = (req.comments or "").strip()
    if not content:
        raise ValueError("剪藏正文内容不能为空")

    with _connect() as conn:
        conn.execute(
            """
            INSERT INTO imported_notes (id, title, url, content, comments, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (note_id, title, url, content, comments, now_iso),
        )
        conn.execute(
            """
            DELETE FROM imported_notes
            WHERE id NOT IN (
                SELECT id FROM imported_notes
                ORDER BY created_at DESC
                LIMIT ?
            )
            """,
            (MAX_NOTE_ROWS,),
        )
        conn.commit()

    return ImportedNoteItem(
        id=note_id,
        title=title,
        url=url,
        content=content,
        comments=comments,
        created_at=now_iso,
    )


def list_imported_notes(limit: int = 20) -> list[ImportedNoteItem]:
    """Return newest-first list of clipped browser notes."""
    init_db()
    with _connect() as conn:
        rows = conn.execute(
            """
            SELECT id, title, url, content, comments, created_at
            FROM imported_notes
            ORDER BY created_at DESC
            LIMIT ?
            """,
            (limit,),
        ).fetchall()
    return [
        ImportedNoteItem(
            id=row["id"],
            title=row["title"],
            url=row["url"],
            content=row["content"],
            comments=row["comments"],
            created_at=row["created_at"],
        )
        for row in rows
    ]


def delete_imported_note(note_id: str) -> bool:
    """Delete a clipped note by id."""
    init_db()
    with _connect() as conn:
        cur = conn.execute("DELETE FROM imported_notes WHERE id = ?", (note_id,))
        conn.commit()
        return cur.rowcount > 0
