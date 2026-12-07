"""Codified rules for evaluating and planning routes across travel modes."""

from __future__ import annotations

from pydantic import BaseModel

from backend.schemas import TravelMode


class TravelModeRule(BaseModel):
    """Explicit planning and scoring thresholds for a travel mode."""

    mode: TravelMode
    label: str
    ideal_total_km: tuple[float, float]
    max_total_km: float
    max_leg_km: float
    min_recommended_km: float
    max_transit_minutes: int
    recommended_stops: tuple[int, int]
    strengths: str
    restrictions: str
    prompt_constraints: str


TRAVEL_MODE_RULES: dict[TravelMode, TravelModeRule] = {
    "walking": TravelModeRule(
        mode="walking",
        label="步行",
        ideal_total_km=(1.0, 4.5),
        max_total_km=6.5,
        max_leg_km=1.8,
        min_recommended_km=0.0,
        max_transit_minutes=90,
        recommended_stops=(4, 7),
        strengths="可深入步行街、骑楼老巷、景区内部与小吃街",
        restrictions="单段超过 1.8km 或总长超 6.5km 偏累，跨区/跨江无步行桥不便",
        prompt_constraints=(
            "当前用户选择【步行】模式：\n"
            "- 理想总步行里程 1.0~4.5km（上限 6.5km），相邻两站尽量控制在 1.5km（步行 20 分钟）以内；\n"
            "- 非常适合串联老街、步行街、胡同、骑楼等 vehicle_access=pedestrian_only 的密集小吃点。"
        ),
    ),
    "riding": TravelModeRule(
        mode="riding",
        label="骑行",
        ideal_total_km=(3.0, 12.0),
        max_total_km=18.0,
        max_leg_km=5.0,
        min_recommended_km=1.0,
        max_transit_minutes=75,
        recommended_stops=(4, 6),
        strengths="串联相邻多个商圈与滨江绿道效率高",
        restrictions="台阶山路、纯步行街与禁骑核心路段需推车或外围停放共享单车",
        prompt_constraints=(
            "当前用户选择【骑行】模式：\n"
            "- 理想总里程 3.0~12.0km（上限 18.0km），单段建议不超过 5.0km；\n"
            "- 若站点位于纯步行街或台阶坡道（pedestrian_only），请在步骤中提醒「路口锁车步行进入」。"
        ),
    ),
    "transit": TravelModeRule(
        mode="transit",
        label="公交地铁",
        ideal_total_km=(4.0, 22.0),
        max_total_km=35.0,
        max_leg_km=12.0,
        min_recommended_km=1.5,
        max_transit_minutes=120,
        recommended_stops=(3, 6),
        strengths="跨区串联、免找车位、地铁沿线准点可控",
        restrictions="1km 内短距离不建议坐车，偏远无地铁片区换乘耗时长",
        prompt_constraints=(
            "当前用户选择【公交地铁】模式：\n"
            "- 适合 4~22km 跨片区串联，单段尽量沿地铁线衔接，避免频繁折返换乘；\n"
            "- 同一步行商圈内相邻短距离站点可直接提示步行串联。"
        ),
    ),
    "driving": TravelModeRule(
        mode="driving",
        label="驾车",
        ideal_total_km=(5.0, 45.0),
        max_total_km=80.0,
        max_leg_km=30.0,
        min_recommended_km=2.0,
        max_transit_minutes=120,
        recommended_stops=(3, 5),
        strengths="远郊景点、跨区大范围游玩与携带行李最舒适",
        restrictions="步行街、老城窄巷、古城禁行区与核心商圈停车极难，不可直达门口，需外围停车+步行接入",
        prompt_constraints=(
            "当前用户选择【驾车】模式（必须严格遵守可达性规则）：\n"
            "- 理想总里程 5~45km，站点控制在 3~5 个大站；\n"
            "- 优先挑选 vehicle_access=direct 或 nearby_parking 的点位；\n"
            "- 严禁把多个 vehicle_access=pedestrian_only（步行街/窄巷）且相距几百米的点硬塞成逐站开车路线！若必须包含步行街美食，请在路线里集中为 1 个停车片区并标注「停外围车场后步行扫街」，或在 recommended_mode 建议改用步行。"
        ),
    ),
    "hybrid": TravelModeRule(
        mode="hybrid",
        label="智能混合",
        ideal_total_km=(3.0, 28.0),
        max_total_km=50.0,
        max_leg_km=15.0,
        min_recommended_km=1.0,
        max_transit_minutes=120,
        recommended_stops=(4, 8),
        strengths="短段 ≤1.3km 自动步行深入老街窄巷、跨区长段 >1.3km 自动换乘公交地铁，兼顾深度逛吃与跨区效率",
        restrictions="部分跨城超远郊点位需留意末班车时间",
        prompt_constraints=(
            "当前用户选择【智能混合】模式：\n"
            "- 支持老城密集区步行扫街 + 跨片区长距离段自动公交/地铁接驳；\n"
            "- 可同时纳入步行街小吃（pedestrian_only）与跨区地标，但单日站点控制在 4~8 站、跨段不超过 15km。"
        ),
    ),
}


def resolve_travel_modes(
    travel_mode: TravelMode, travel_modes: list[TravelMode] | None = None
) -> list[TravelMode]:
    """Deduplicate and normalize requested travel modes, falling back to [travel_mode]."""
    resolved: list[TravelMode] = []
    for mode in travel_modes or []:
        if mode in TRAVEL_MODE_RULES and mode not in resolved:
            resolved.append(mode)
    if not resolved:
        fallback: TravelMode = travel_mode if travel_mode in TRAVEL_MODE_RULES else "walking"
        resolved.append(fallback)
    return resolved


def get_mode_prompt_block(mode: TravelMode) -> str:
    """Return formatted rules prompt block for the requested travel mode."""
    rule = TRAVEL_MODE_RULES[mode]
    return (
        f"【出行方式硬性规划规范 - {rule.label}】\n"
        f"- 理想总距离：{rule.ideal_total_km[0]}~{rule.ideal_total_km[1]} km（上限 {rule.max_total_km} km），"
        f"单段上限 {rule.max_leg_km} km，交通总耗时建议 ≤ {rule.max_transit_minutes} 分钟，推荐站点数 {rule.recommended_stops[0]}~{rule.recommended_stops[1]} 站。\n"
        f"- 优势场景：{rule.strengths}\n"
        f"- 禁区与限制：{rule.restrictions}\n"
        f"{rule.prompt_constraints}"
    )


def get_multi_mode_prompt_block(modes: list[TravelMode]) -> str:
    """Return rules prompt block supporting single or multiple user-selected travel modes."""
    unique_modes = resolve_travel_modes("walking", modes)
    if len(unique_modes) == 1:
        return get_mode_prompt_block(unique_modes[0])

    labels = "、".join(TRAVEL_MODE_RULES[m].label for m in unique_modes)
    blocks = [get_mode_prompt_block(m) for m in unique_modes]
    return (
        f"【用户多选出行方式偏好：{labels}】\n"
        "请为 3 条差异化路线分别匹配最合适的 `recommended_mode`（必须优先从用户勾选的方式中选择），"
        "例如短距密集老街扫街线优先 `walking`、跨区打卡或较远点位优先 `transit`/`driving`/`riding`，"
        "每条路线必须满足其自身 `recommended_mode` 的里程与可达性规范，并在 `mode_suitability_note` 说明选择依据：\n\n"
        + "\n\n".join(blocks)
    )
