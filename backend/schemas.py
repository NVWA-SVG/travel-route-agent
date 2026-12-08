"""Pydantic schemas for multi-tool travel route planning API."""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field

Category = Literal["attraction", "food", "hotel"]
TravelMode = Literal["walking", "transit", "driving", "riding", "hybrid"]
ResearchMode = Literal["web_search", "deep_browser", "llm_fast", "paste_notes"]
VehicleAccess = Literal["direct", "nearby_parking", "pedestrian_only"]
BusinessStatus = Literal["open", "closed_on_day", "unverified", "unknown"]
ToolPhase = Literal["research", "knowledge", "planning"]
ToolStatus = Literal["ok", "fallback", "skipped", "error"]


class SourceItem(BaseModel):
    """Web search reference source shown in the research drawer."""

    title: str
    url: str
    domain: str = ""


class TravelIntent(BaseModel):
    """Structured travel intent parsed from user input."""

    city: str
    area_focus: str = ""
    duration: str = "半日/一日"
    budget_preference: str = "均衡"
    preferences: list[str] = Field(default_factory=list)
    search_queries: list[str] = Field(default_factory=list)


class ToolTrace(BaseModel):
    """Execution trace entry for one Agent tool invocation."""

    tool_name: str
    title: str
    phase: ToolPhase
    status: ToolStatus
    duration_ms: int
    summary: str


class POIItem(BaseModel):
    """Single point of interest in the candidate knowledge pool."""

    id: str
    name: str
    search_keyword: str = ""
    category: Category = "attraction"
    area_tag: str = ""
    avg_price: Optional[int] = None
    price_text: str = ""
    highlight_tag: str = ""
    reason: str = ""
    must_try: list[str] = Field(default_factory=list)
    tips: str = ""
    rating: Optional[float] = None
    is_featured: bool = False
    vehicle_access: VehicleAccess = "direct"
    access_note: str = ""
    tel: str = ""
    business_hours: str = ""
    business_status: BusinessStatus = "unknown"
    business_warning: str = ""
    order: int = 0
    lng: Optional[float] = None
    lat: Optional[float] = None
    address: str = ""


class GuideStep(BaseModel):
    """Single step in the bottom itinerary drawer."""

    step: int
    day: int = 1
    time_slot: str = ""
    time_warning: str = ""
    title: str
    detail: str
    poi_id: Optional[str] = None


class RouteOption(BaseModel):
    """A selectable route option composed from candidate POIs."""

    id: str
    name: str
    style_tag: str
    description: str = ""
    color: str = "#0ea5e9"
    estimated_budget: str = ""
    poi_ids: list[str] = Field(default_factory=list)
    day_poi_ids: dict[str, list[str]] = Field(default_factory=dict)
    recommended_mode: Optional[TravelMode] = None
    mode_suitability_note: str = ""
    guide_summary: str = ""
    steps: list[GuideStep] = Field(default_factory=list)


class PlanRequest(BaseModel):
    """Request payload for generating a travel route plan."""

    query: str
    city: str = ""
    travel_mode: TravelMode = "walking"
    travel_modes: list[TravelMode] = Field(default_factory=list)
    research_mode: ResearchMode = "web_search"
    pasted_notes: str = ""
    use_cache: bool = True
    travel_weekday: Optional[int] = None
    days: int = Field(default=1, ge=1, le=5)


class TravelPlanResponse(BaseModel):
    """Structured multi-route travel plan returned to the frontend map UI."""

    id: str
    title: str
    city: str
    travel_mode: TravelMode = "walking"
    travel_modes: list[TravelMode] = Field(default_factory=list)
    travel_weekday: int = 0
    days: int = 1
    amap_verified: bool = False
    research_mode: ResearchMode = "web_search"
    research_source: str = ""
    center: list[float] = Field(default_factory=lambda: [114.155, 22.283])
    zoom: int = 15
    intent: Optional[TravelIntent] = None
    knowledge_summary: str = ""
    routes: list[RouteOption] = Field(default_factory=list)
    active_route_id: str = ""
    guide_summary: str = ""
    steps: list[GuideStep] = Field(default_factory=list)
    pois: list[POIItem] = Field(default_factory=list)
    raw_research: str = ""
    sources: list[SourceItem] = Field(default_factory=list)
    tool_traces: list[ToolTrace] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)


class ReplanRequest(BaseModel):
    """Request payload for optimizing a user-selected multi-point route."""

    city: str
    query: str = ""
    travel_mode: TravelMode = "walking"
    selected_pois: list[POIItem]


class ReplanResponse(BaseModel):
    """Optimized custom route and execution trace."""

    route: RouteOption
    tool_trace: ToolTrace


class HistorySummary(BaseModel):
    """Summary metadata for a persisted travel plan."""

    id: str
    title: str
    city: str
    travel_mode: str
    travel_weekday: int
    poi_count: int
    route_count: int
    created_at: str


class RefineRequest(BaseModel):
    """Conversational itinerary refinement request against an existing plan."""

    plan: TravelPlanResponse
    instruction: str
    active_route_id: str = ""
    travel_mode: TravelMode = "walking"


class RefineResponse(BaseModel):
    """Refined travel plan, conversational reply, and tool trace."""

    plan: TravelPlanResponse
    reply: str
    tool_trace: ToolTrace


class ImportNoteRequest(BaseModel):
    """Payload pushed by the Chrome clipper extension for Xiaohongshu/travel notes."""

    title: str = ""
    url: str = ""
    content: str
    comments: str = ""


class ImportedNoteItem(BaseModel):
    """Stored clipped note item exposed to the frontend planner."""

    id: str
    title: str
    url: str
    content: str
    comments: str
    created_at: str
