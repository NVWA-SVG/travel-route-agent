"""Tool 6: Verify POIs via AMap Web Service API v5 and check weekday business hours."""

from __future__ import annotations

import asyncio
import math
import re
import statistics
import time
from typing import Any

import httpx

from backend import config
from backend.agent.tools.base import timed_trace
from backend.schemas import BusinessStatus, POIItem, RouteOption, ToolTrace

WEEKDAY_NAMES = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]
_DAY_CHAR_TO_IDX = {
    "一": 0,
    "二": 1,
    "三": 2,
    "四": 3,
    "五": 4,
    "六": 5,
    "日": 6,
    "天": 6,
}

_CLOSED_DAY_RE = re.compile(
    r"(?:每逢|逢)?周([一二三四五六日天])(?:及公众假期|、周?[一二三四五六日天])*\s*(?:公休|休息|店休|休业|闭馆|不营业|歇业)"
)
_EXPLICIT_MULTI_CLOSED_RE = re.compile(
    r"周([一二三四五六日天])(?:[、,，和及]+周?([一二三四五六日天]))+\s*(?:公休|休息|店休|休业|闭馆|不营业)"
)
_OPEN_RANGE_RE = re.compile(
    r"周([一二三四五六日天])\s*[至到\-~—]+\s*周([一二三四五六日天])"
)
_TIME_WINDOW_RE = re.compile(
    r"(\d{1,2})\s*[:：]\s*(\d{2})\s*[-~—至到]\s*(\d{1,2})\s*[:：]\s*(\d{2})"
)
_SINGLE_TIME_RE = re.compile(r"(\d{1,2})\s*[:：]\s*(\d{2})")


def parse_open_windows(hours_text: str) -> list[tuple[int, int]]:
    """Parse business hours text into [(start_min, end_min), ...] in minutes from midnight.

    Overnight ranges like '18:00-02:00' expand to (1080, 1560).
    '24小时' / '全天' expands to [(0, 1440)].
    """
    text = (hours_text or "").strip()
    if not text:
        return []
    if "24小时" in text or "全天营业" in text or text == "全天":
        return [(0, 1440)]

    windows: list[tuple[int, int]] = []
    for match in _TIME_WINDOW_RE.finditer(text):
        sh, sm, eh, em = (int(g) for g in match.groups())
        if not (0 <= sh <= 24 and 0 <= sm < 60 and 0 <= eh <= 24 and 0 <= em < 60):
            continue
        start_min = sh * 60 + sm
        end_min = eh * 60 + em
        if end_min <= start_min:
            end_min += 1440
        windows.append((start_min, end_min))
    return windows


def parse_step_slot(time_slot: str) -> tuple[int, int] | None:
    """Parse a step time slot like '09:30-10:45' or '18:30' into (start_min, end_min)."""
    text = (time_slot or "").strip()
    if not text:
        return None
    windows = parse_open_windows(text)
    if windows:
        return windows[0]
    single = _SINGLE_TIME_RE.search(text)
    if single:
        h, m = int(single.group(1)), int(single.group(2))
        if 0 <= h <= 24 and 0 <= m < 60:
            s = h * 60 + m
            return (s, s + 60)
    return None


def _fmt_minutes(total_min: int) -> str:
    norm = total_min % 1440
    return f"{norm // 60:02d}:{norm % 60:02d}"


def check_step_time_conflict(hours_text: str, time_slot: str) -> str:
    """Return a Chinese warning if time_slot has insufficient overlap with open windows."""
    slot = parse_step_slot(time_slot)
    windows = parse_open_windows(hours_text)
    if not slot or not windows:
        return ""

    s_start, s_end = slot
    # Check overlap against both regular day and +1440 shifted window for late-night slots
    candidates = [(s_start, s_end), (s_start + 1440, s_end + 1440)]
    for cs, ce in candidates:
        for ws, we in windows:
            overlap = min(ce, we) - max(cs, ws)
            if overlap >= 15:
                return ""

    win_desc = ", ".join(f"{_fmt_minutes(ws)}-{_fmt_minutes(we)}" for ws, we in windows)
    return f"⚠️ 计划时段 {time_slot} 超出营业时间（{win_desc}），到店可能已打烊或未开门"


def assign_and_validate_route_schedule(
    routes: list[RouteOption], poi_map: dict[str, POIItem]
) -> None:
    """Assign default chronological time slots per day if missing and validate against POI hours."""
    for route in routes:
        day_counters: dict[int, int] = {}
        for step in route.steps:
            day_num = max(1, int(step.day or 1))
            step.day = day_num
            idx_in_day = day_counters.get(day_num, 0)
            day_counters[day_num] = idx_in_day + 1

            if not (step.time_slot or "").strip():
                start_min = 9 * 60 + 30 + idx_in_day * 90
                end_min = start_min + 75
                if start_min >= 23 * 60:
                    start_min = 21 * 60
                    end_min = 22 * 60 + 15
                step.time_slot = f"{_fmt_minutes(start_min)}-{_fmt_minutes(end_min)}"

            if step.poi_id and step.poi_id in poi_map:
                poi = poi_map[step.poi_id]
                step.time_warning = check_step_time_conflict(
                    poi.business_hours, step.time_slot
                )
            else:
                step.time_warning = ""


def _haversine_km(a: tuple[float, float], b: tuple[float, float]) -> float:
    lat1, lat2 = math.radians(a[1]), math.radians(b[1])
    dlat = lat2 - lat1
    dlng = math.radians(b[0] - a[0])
    h = (
        math.sin(dlat / 2) ** 2
        + math.cos(lat1) * math.cos(lat2) * math.sin(dlng / 2) ** 2
    )
    return 6371.0 * 2 * math.atan2(math.sqrt(h), math.sqrt(1 - h))


def _strip_parens(name: str) -> str:
    return re.sub(r"[（(][^）)]*[)）]", "", name).strip() or name


def evaluate_weekday_status(
    hours_text: str, tips: str, weekday: int
) -> tuple[BusinessStatus, str]:
    """Check whether a POI is open or likely closed on the selected weekday (0=Mon..6=Sun)."""
    combined = f"{hours_text} {tips}".strip()
    if not combined:
        return "unknown", ""

    day_label = WEEKDAY_NAMES[weekday % 7]

    # 1. Explicit closed weekday mentions (e.g. "周日及公众假期休息", "周一闭馆", "周二、周三休息")
    for match in _EXPLICIT_MULTI_CLOSED_RE.finditer(combined):
        days_hit = {
            _DAY_CHAR_TO_IDX[ch]
            for ch in match.groups()
            if ch and ch in _DAY_CHAR_TO_IDX
        }
        if weekday in days_hit:
            snippet = hours_text or match.group(0)
            return (
                "closed_on_day",
                f"⚠️ 营业信息「{snippet}」显示{day_label}可能公休，建议调整行程日或更换备选店。",
            )

    for match in _CLOSED_DAY_RE.finditer(combined):
        closed_idx = _DAY_CHAR_TO_IDX.get(match.group(1))
        if closed_idx == weekday:
            snippet = hours_text or match.group(0)
            return (
                "closed_on_day",
                f"⚠️ 营业信息「{snippet}」显示{day_label}可能公休，建议调整行程日或更换备选店。",
            )

    # 2. Explicit open day range (e.g. "周一至周六 12:30-22:30")
    range_match = _OPEN_RANGE_RE.search(combined)
    if range_match:
        start_idx = _DAY_CHAR_TO_IDX.get(range_match.group(1))
        end_idx = _DAY_CHAR_TO_IDX.get(range_match.group(2))
        if start_idx is not None and end_idx is not None:
            open_days: set[int] = set()
            cur = start_idx
            for _ in range(7):
                open_days.add(cur)
                if cur == end_idx:
                    break
                cur = (cur + 1) % 7
            if weekday not in open_days:
                snippet = hours_text or range_match.group(0)
                return (
                    "closed_on_day",
                    f"⚠️ 营业时间「{snippet}」未包含{day_label}，可能公休！",
                )
            return "open", ""

    if "每天" in combined or "全天" in combined or "全年" in combined or hours_text:
        return "open", ""

    return "unknown", ""


async def _query_amap_v5_poi(
    client: httpx.AsyncClient,
    sem: asyncio.Semaphore,
    city: str,
    poi: POIItem,
) -> dict[str, Any] | None:
    """Query AMap Web Service API v5 Place Text Search with show_fields=business."""
    candidates = []
    for kw in [poi.search_keyword, _strip_parens(poi.name)]:
        kw = (kw or "").strip()
        if kw and kw not in candidates:
            candidates.append(kw)

    async with sem:
        for kw in candidates:
            try:
                resp = await client.get(
                    "https://restapi.amap.com/v5/place/text",
                    params={
                        "key": config.AMAP_WEB_SERVICE_KEY,
                        "keywords": kw,
                        "region": city or "",
                        "city_limit": "false",
                        "page_size": 3,
                        "show_fields": "business",
                    },
                )
                data = resp.json()
                pois = data.get("pois") or []
                if data.get("status") == "1" and pois:
                    return pois[0]
            except Exception:
                continue
    return None


async def verify_pois_and_hours(
    city: str,
    pois: list[POIItem],
    weekday: int,
) -> tuple[list[POIItem], bool, ToolTrace]:
    """Verify POIs against AMap Web Service v5 (if key configured) and check weekday status."""
    start_ts = time.monotonic()
    day_label = WEEKDAY_NAMES[weekday % 7]

    if not config.AMAP_WEB_SERVICE_KEY:
        closed_count = 0
        for poi in pois:
            status, warning = evaluate_weekday_status(
                poi.business_hours, poi.tips, weekday
            )
            poi.business_status = status
            poi.business_warning = warning
            if status == "closed_on_day":
                closed_count += 1

        extra = f"（发现 {closed_count} 家{day_label}可能公休）" if closed_count else ""
        trace = timed_trace(
            tool_name="verify_pois_and_hours",
            title="营业状态与真实坐标核验",
            phase="knowledge",
            status="skipped",
            start_ts=start_ts,
            summary=(
                f"未配置 AMAP_WEB_SERVICE_KEY，已完成文本公休规则校验{extra}；"
                "在 backend/.env 配置高德 Web 服务 Key 可开启真实营业时间与后端坐标纠偏"
            ),
        )
        return pois, False, trace

    sem = asyncio.Semaphore(3)
    async with httpx.AsyncClient(timeout=6.0) as client:
        matches = await asyncio.gather(
            *(_query_amap_v5_poi(client, sem, city, poi) for poi in pois)
        )

    matched_coords: list[tuple[float, float]] = []
    verified_count = 0
    closed_count = 0
    unverified_count = 0

    for poi, raw in zip(pois, matches):
        if raw and raw.get("location"):
            parts = str(raw["location"]).split(",")
            if len(parts) == 2:
                try:
                    lng, lat = float(parts[0]), float(parts[1])
                    poi.lng = lng
                    poi.lat = lat
                    matched_coords.append((lng, lat))
                except ValueError:
                    pass

            poi.address = str(raw.get("address") or poi.address or "").strip()
            biz = raw.get("business") if isinstance(raw.get("business"), dict) else {}
            if biz:
                poi.tel = str(biz.get("tel") or "").strip()
                hours = str(
                    biz.get("opentime_week") or biz.get("opentime_today") or ""
                ).strip()
                if hours:
                    poi.business_hours = hours
                if poi.rating is None and biz.get("rating"):
                    try:
                        poi.rating = round(float(biz["rating"]), 1)
                    except (ValueError, TypeError):
                        pass
                if poi.avg_price is None and biz.get("cost"):
                    try:
                        cost_val = int(round(float(biz["cost"])))
                        if cost_val > 0:
                            poi.avg_price = cost_val
                            poi.price_text = f"¥{cost_val}"
                    except (ValueError, TypeError):
                        pass

            status, warning = evaluate_weekday_status(
                poi.business_hours, poi.tips, weekday
            )
            poi.business_status = "open" if status == "unknown" else status
            poi.business_warning = warning
            verified_count += 1
            if poi.business_status == "closed_on_day":
                closed_count += 1
        else:
            status, warning = evaluate_weekday_status(
                poi.business_hours, poi.tips, weekday
            )
            poi.business_status = (
                "closed_on_day" if status == "closed_on_day" else "unverified"
            )
            poi.business_warning = (
                warning or "高德未检索到该门店，请核实店名或是否已停业"
            )
            unverified_count += 1
            if poi.business_status == "closed_on_day":
                closed_count += 1

    # Geofence outlier check against median coordinates (filter >35km mis-matched branches)
    if len(matched_coords) >= 3:
        med_lng = statistics.median(c[0] for c in matched_coords)
        med_lat = statistics.median(c[1] for c in matched_coords)
        for poi in pois:
            if poi.lng is not None and poi.lat is not None:
                dist_km = _haversine_km((poi.lng, poi.lat), (med_lng, med_lat))
                if dist_km > 35.0:
                    poi.lng = None
                    poi.lat = None
                    poi.business_status = "unverified"
                    poi.business_warning = (
                        f"高德匹配坐标偏离主商圈 {dist_km:.0f}km，已剔除异常定位"
                    )

    trace = timed_trace(
        tool_name="verify_pois_and_hours",
        title="营业状态与真实坐标核验",
        phase="knowledge",
        status="ok",
        start_ts=start_ts,
        summary=(
            f"高德 Web API 核验 {verified_count}/{len(pois)} 家门店"
            f"（{day_label}公休 {closed_count} 家 · 待核实 {unverified_count} 家）"
        ),
    )
    return pois, True, trace
