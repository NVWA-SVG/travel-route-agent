"""Tool 3: Synthesize raw travel research into a structured candidate POI knowledge pool."""

from __future__ import annotations

import re
import time
from typing import Any

from backend.agent.llm_client import call_llm_json
from backend.agent.tools.base import timed_trace
from backend.schemas import POIItem, ToolTrace, TravelIntent

KNOWLEDGE_SYSTEM_PROMPT = """你是一位城市旅行知识整理专家（synthesize_poi_knowledge）。
你的任务是先对调研资料与城市地理知识进行「梳理、去重与结构化」，构建一个丰富但真实的「候选 POI 知识池」，以便下一步在此池中组合多条路线。

严格输出合法 JSON（不要输出额外文字）：
{
  "city": "城市中文名",
  "center": [经度, 纬度],
  "zoom": 15,
  "knowledge_summary": "2-3句话总结该区域的核心玩法、必吃亮点与整体游玩节奏建议",
  "pois": [
    {
      "id": "poi-1",
      "name": "简短准确店名或景点名（不超过12字）",
      "search_keyword": "城市 简洁高德官方店名/景点名（去掉多余形容词，确保高德PlaceSearch可命中）",
      "category": "attraction | food | hotel",
      "area_tag": "所属商圈/街区（如：北京路、西华路、越秀公园）",
      "avg_price": 45,
      "price_text": "¥45",
      "highlight_tag": "不超过12字的亮点短标签",
      "reason": "1-2句基于小红书口碑的推荐理由",
      "must_try": ["招牌1", "招牌2"],
      "tips": "营业时间、排队或避雷贴士",
      "rating": 4.8,
      "is_featured": false,
      "vehicle_access": "direct | nearby_parking | pedestrian_only",
      "access_note": "车辆可达性说明（如：位于步行街内不可开车进入，需外围停放后步行3分钟）"
    }
  ]
}

约束要求：
1. 候选 POI 池数量控制在 10 到 14 个，足够支撑后续拆分 3 条不同风格路线：
   - `attraction`（景点/街区/地标）：3~4 个（免费景点 `avg_price` 设为 null、`price_text` 为 ""）
   - `food`（高分餐饮/老字号/咖啡/糖水）：5~8 个（给出合理预估人均 `avg_price` 和 `price_text`）
   - `hotel`（沿线或交通便利的口碑酒店）：2 个（给出参考每晚价格）
2. `vehicle_access` 必须如实评估：
   - `pedestrian_only`：位于步行街、老城窄巷、胡同、台阶坡道、景区内部或禁行区，汽车无法开到门口；
   - `nearby_parking`：在老城主干道旁但门前不便临停，需停附近商场/公共停车场；
   - `direct`：大型景点、商场餐厅、高档酒店等可直接开车或打车到门口。
3. 优先忠实提取「调研原文」中出现的真实店铺与避雷细节；`search_keyword` 请写标准简称/门店全称（避免加“打卡”“网红”等修饰词），确保高德地图能搜出坐标。
4. 至少选 1 个最代表性的爆款店铺设 `is_featured: true`。
5. `id` 按 `poi-1`, `poi-2`, ... 依次递增。"""


_PEDESTRIAN_HINT_RE = re.compile(
    r"步行街|窄巷|小巷|胡同|古巷|台阶|阶梯|半山扶梯|骑楼街|禁行|老街内|巷弄|市场内"
)
_PARKING_HINT_RE = re.compile(r"难停车|不便停车|外围停|附近停车场|老城区|停车紧张")


def _coerce_poi(raw_poi: dict[str, Any], idx: int, city: str) -> POIItem:
    category = str(raw_poi.get("category", "attraction")).strip().lower()
    if category not in {"attraction", "food", "hotel"}:
        category = "attraction"

    avg_price_raw = raw_poi.get("avg_price")
    avg_price: int | None = None
    if isinstance(avg_price_raw, (int, float)) and avg_price_raw > 0:
        avg_price = int(round(avg_price_raw))
    elif isinstance(avg_price_raw, str):
        digits = re.findall(r"\d+", avg_price_raw)
        if digits:
            avg_price = int(digits[0])

    price_text = str(raw_poi.get("price_text", "")).strip()
    if not price_text and avg_price is not None:
        price_text = f"¥{avg_price}"

    rating_raw = raw_poi.get("rating")
    rating: float | None = None
    if isinstance(rating_raw, (int, float)) and 0 < rating_raw <= 5:
        rating = round(float(rating_raw), 1)

    must_try_raw = raw_poi.get("must_try") or []
    must_try = [str(item).strip() for item in must_try_raw if str(item).strip()][:5]

    name = str(raw_poi.get("name", f"站点{idx}")).strip()
    search_keyword = (
        str(raw_poi.get("search_keyword", "")).strip() or f"{city} {name}".strip()
    )
    area_tag = str(raw_poi.get("area_tag", "")).strip()
    highlight_tag = str(raw_poi.get("highlight_tag", "")).strip()
    reason = str(raw_poi.get("reason", "")).strip()
    tips = str(raw_poi.get("tips", "")).strip()

    raw_access = str(raw_poi.get("vehicle_access", "")).strip().lower()
    access_note = str(raw_poi.get("access_note", "")).strip()
    combined_hint = f"{name} {area_tag} {highlight_tag} {reason} {tips} {access_note}"
    if raw_access in {"direct", "nearby_parking", "pedestrian_only"}:
        vehicle_access = raw_access
    elif _PEDESTRIAN_HINT_RE.search(combined_hint):
        vehicle_access = "pedestrian_only"
    elif _PARKING_HINT_RE.search(combined_hint):
        vehicle_access = "nearby_parking"
    else:
        vehicle_access = "direct"

    if not access_note and vehicle_access == "pedestrian_only":
        access_note = "位于步行街或老城窄巷，驾车不可直达门口，建议步行或停外围。"
    elif not access_note and vehicle_access == "nearby_parking":
        access_note = "门前不便临停，驾车建议停附近停车场后步行前往。"

    return POIItem(
        id=f"poi-{idx}",
        name=name,
        search_keyword=search_keyword,
        category=category,  # type: ignore[arg-type]
        area_tag=area_tag,
        avg_price=avg_price,
        price_text=price_text,
        highlight_tag=highlight_tag,
        reason=reason,
        must_try=must_try,
        tips=tips,
        rating=rating,
        is_featured=bool(raw_poi.get("is_featured", False)),
        vehicle_access=vehicle_access,  # type: ignore[arg-type]
        access_note=access_note,
        order=idx,
        lng=None,
        lat=None,
        address=str(raw_poi.get("address", "")).strip(),
    )


async def synthesize_poi_knowledge(
    query: str,
    intent: TravelIntent,
    travel_mode: str,
    raw_research: str = "",
    days: int = 1,
) -> tuple[str, list[float], int, str, list[POIItem], ToolTrace]:
    """Distill research text & intent into a deduplicated candidate POI pool."""
    start_ts = time.monotonic()

    target_count = min(18, 10 + max(1, days) * 2) if days > 1 else 14
    parts = [
        f"原始需求：{query}",
        f"目标城市：{intent.city}；重点片区：{intent.area_focus or '核心城区'}",
        f"行程天数：{days}天；时长：{intent.duration}；预算偏好：{intent.budget_preference}；出行方式：{travel_mode}",
    ]
    if days > 1:
        parts.append(
            f"本次为 {days} 日行程，请尽可能梳理 {max(12, target_count - 2)}~{target_count} 个分布合理且覆盖早中晚的候选点位以支撑多日分组。"
        )
    if intent.preferences:
        parts.append(f"用户偏好标签：{', '.join(intent.preferences)}")
    if raw_research.strip():
        parts.append(
            f"以下为调研阶段收集到的攻略文本，请从中提炼去重并整理候选地点池：\n---\n{raw_research.strip()}\n---"
        )

    raw_json = await call_llm_json(
        KNOWLEDGE_SYSTEM_PROMPT, "\n\n".join(parts), temperature=0.35
    )

    city = str(raw_json.get("city") or intent.city or "中国").strip()
    seen_names: set[str] = set()
    pois: list[POIItem] = []
    for item in raw_json.get("pois") or []:
        if not isinstance(item, dict):
            continue
        poi = _coerce_poi(item, len(pois) + 1, city)
        norm_name = poi.name.lower()
        if norm_name in seen_names:
            continue
        seen_names.add(norm_name)
        pois.append(poi)

    if pois and not any(p.is_featured for p in pois):
        first_food = next((p for p in pois if p.category == "food"), pois[0])
        first_food.is_featured = True

    center_raw = raw_json.get("center")
    center = [116.3974, 39.9093]
    if (
        isinstance(center_raw, list)
        and len(center_raw) == 2
        and all(isinstance(v, (int, float)) for v in center_raw)
    ):
        center = [float(center_raw[0]), float(center_raw[1])]

    zoom_raw = raw_json.get("zoom")
    zoom = (
        int(zoom_raw)
        if isinstance(zoom_raw, (int, float)) and 3 <= zoom_raw <= 20
        else 15
    )
    knowledge_summary = str(raw_json.get("knowledge_summary") or "").strip()

    food_cnt = sum(1 for p in pois if p.category == "food")
    attr_cnt = sum(1 for p in pois if p.category == "attraction")
    hotel_cnt = sum(1 for p in pois if p.category == "hotel")
    trace = timed_trace(
        tool_name="synthesize_poi_knowledge",
        title="知识梳理与候选 POI 池构建",
        phase="knowledge",
        status="ok",
        start_ts=start_ts,
        summary=f"整理出 {len(pois)} 个候选点位（景点 {attr_cnt} · 美食 {food_cnt} · 酒店 {hotel_cnt}）",
    )
    return city, center, zoom, knowledge_summary, pois, trace
