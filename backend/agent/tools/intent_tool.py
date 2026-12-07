"""Tool 1: Parse natural-language travel request into structured TravelIntent."""

from __future__ import annotations

import time

from backend.agent.llm_client import call_llm_json
from backend.agent.tools.base import timed_trace
from backend.schemas import ToolTrace, TravelIntent

INTENT_SYSTEM_PROMPT = """你是一个出行需求解析工具（parse_travel_intent）。
请将用户的自然语言出行需求解析为标准 JSON，不要输出多余文字：
{
  "city": "城市中文名（如：广州、上海、香港、成都）",
  "area_focus": "核心片区或地标范围（如：越秀老城、武康路-安福路）",
  "duration": "行程时长（如：半日、一日游、周末两日）",
  "budget_preference": "预算倾向（如：性价比、均衡、轻奢）",
  "preferences": ["偏好标签1", "偏好标签2", "偏好标签3"],
  "search_queries": [
    "针对路线和必去景点的精准小红书检索词（带城市与片区）",
    "针对沿线高评分美食小吃咖啡人均与避雷的精准小红书检索词",
    "针对附近口碑酒店住宿推荐的精准小红书检索词"
  ]
}
要求：search_queries 必须正好包含 3 条简短精准的中文搜索词（每条不超过24字），结尾可带「小红书」。"""


def _fallback_intent(query: str, city: str) -> TravelIntent:
    clean_city = city.strip() or "中国"
    prefix = f"{clean_city} {query.strip()}".strip()
    return TravelIntent(
        city=clean_city,
        area_focus=query.strip()[:20],
        duration="一日游",
        budget_preference="均衡",
        preferences=["高分美食", "顺路游玩", "口碑住宿"],
        search_queries=[
            f"{prefix} 路线 景点 攻略 小红书",
            f"{prefix} 美食 必吃 人均 避雷 小红书",
            f"{prefix} 酒店 推荐 高分 小红书",
        ],
    )


async def parse_travel_intent(
    query: str, city: str, travel_mode: str
) -> tuple[TravelIntent, ToolTrace]:
    """Parse user query into TravelIntent and 3 targeted search queries."""
    start_ts = time.monotonic()
    user_prompt = (
        f"用户输入：{query}\n"
        f"指定城市：{city or '未指定，请从输入中识别'}\n"
        f"出行方式：{travel_mode}"
    )

    try:
        raw = await call_llm_json(INTENT_SYSTEM_PROMPT, user_prompt, temperature=0.2, timeout=25.0)
        parsed_city = str(raw.get("city") or city or "中国").strip()
        queries = [
            str(q).strip()
            for q in (raw.get("search_queries") or [])
            if str(q).strip()
        ][:3]
        if len(queries) < 3:
            fb = _fallback_intent(query, parsed_city)
            queries = (queries + fb.search_queries)[:3]

        prefs = [
            str(p).strip() for p in (raw.get("preferences") or []) if str(p).strip()
        ][:5]

        intent = TravelIntent(
            city=parsed_city,
            area_focus=str(raw.get("area_focus") or "").strip(),
            duration=str(raw.get("duration") or "一日游").strip(),
            budget_preference=str(raw.get("budget_preference") or "均衡").strip(),
            preferences=prefs,
            search_queries=queries,
        )
        trace = timed_trace(
            tool_name="parse_travel_intent",
            title="意图解析与检索词生成",
            phase="research",
            status="ok",
            start_ts=start_ts,
            summary=f"识别城市「{intent.city}」· 片区「{intent.area_focus or '全城'}」· 生成 {len(intent.search_queries)} 组检索词",
        )
        return intent, trace
    except Exception as exc:
        intent = _fallback_intent(query, city)
        trace = timed_trace(
            tool_name="parse_travel_intent",
            title="意图解析与检索词生成",
            phase="research",
            status="fallback",
            start_ts=start_ts,
            summary=f"意图解析使用启发式回退（{type(exc).__name__}），已生成 3 组检索词",
        )
        return intent, trace
