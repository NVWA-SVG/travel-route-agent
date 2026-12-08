export type Category = 'attraction' | 'food' | 'hotel';
export type TravelMode = 'walking' | 'transit' | 'driving' | 'riding' | 'hybrid';
export type ResearchMode = 'web_search' | 'deep_browser' | 'llm_fast' | 'paste_notes';
export type VehicleAccess = 'direct' | 'nearby_parking' | 'pedestrian_only';
export type BusinessStatus = 'open' | 'closed_on_day' | 'unverified' | 'unknown';
export type ToolPhase = 'research' | 'knowledge' | 'planning';
export type ToolStatus = 'ok' | 'fallback' | 'skipped' | 'error';

export interface SourceItem {
  title: string;
  url: string;
  domain: string;
}

export interface TravelIntent {
  city: string;
  area_focus: string;
  duration: string;
  budget_preference: string;
  preferences: string[];
  search_queries: string[];
}

export interface ToolTrace {
  tool_name: string;
  title: string;
  phase: ToolPhase;
  status: ToolStatus;
  duration_ms: number;
  summary: string;
}

export interface POIItem {
  id: string;
  name: string;
  search_keyword: string;
  category: Category;
  area_tag?: string;
  avg_price: number | null;
  price_text: string;
  highlight_tag: string;
  reason: string;
  must_try: string[];
  tips: string;
  rating: number | null;
  is_featured: boolean;
  vehicle_access?: VehicleAccess;
  access_note?: string;
  tel?: string;
  business_hours?: string;
  business_status?: BusinessStatus;
  business_warning?: string;
  order: number;
  lng: number | null;
  lat: number | null;
  address: string;
}

export interface ResolvedPOI extends POIItem {
  verified: boolean;
  amapAddress?: string;
  amapRating?: string;
  isNearbyExtra?: boolean;
}

export interface GuideStep {
  step: number;
  day?: number;
  time_slot?: string;
  time_warning?: string;
  title: string;
  detail: string;
  poi_id: string | null;
}

export interface RouteOption {
  id: string;
  name: string;
  style_tag: string;
  description: string;
  color: string;
  estimated_budget: string;
  poi_ids: string[];
  day_poi_ids?: Record<string, string[]>;
  recommended_mode?: TravelMode | null;
  mode_suitability_note?: string;
  guide_summary: string;
  steps: GuideStep[];
}

export interface TravelPlanResponse {
  id: string;
  title: string;
  city: string;
  travel_mode: TravelMode;
  travel_modes?: TravelMode[];
  travel_weekday?: number;
  days?: number;
  amap_verified?: boolean;
  research_mode: ResearchMode;
  research_source: string;
  center: [number, number];
  zoom: number;
  intent?: TravelIntent | null;
  knowledge_summary?: string;
  routes?: RouteOption[];
  active_route_id?: string;
  guide_summary: string;
  steps: GuideStep[];
  pois: POIItem[];
  raw_research: string;
  sources?: SourceItem[];
  tool_traces?: ToolTrace[];
  warnings: string[];
}

export interface SearchStatus {
  ready: boolean;
  provider: string;
  provider_label: string;
  browser_ready?: boolean;
}

export interface ClientConfig {
  amapJsKey: string;
  amapSecurityCode: string;
  amapWebServiceConfigured?: boolean;
  llmConfigured: boolean;
  llmModel: string;
  search: SearchStatus;
}

export interface PlanRequestPayload {
  query: string;
  city: string;
  travel_mode: TravelMode;
  travel_modes?: TravelMode[];
  research_mode: ResearchMode;
  pasted_notes: string;
  use_cache: boolean;
  travel_weekday?: number;
  days?: number;
}

export interface HistorySummary {
  id: string;
  title: string;
  city: string;
  travel_mode: string;
  travel_weekday: number;
  poi_count: number;
  route_count: number;
  created_at: string;
}

export type StreamEvent =
  | { type: 'stage'; step: number; total: number; trace: ToolTrace }
  | { type: 'complete'; plan: TravelPlanResponse }
  | { type: 'error'; message: string };

export interface ReplanRequestPayload {
  city: string;
  query: string;
  travel_mode: TravelMode;
  selected_pois: POIItem[];
}

export interface ReplanResponse {
  route: RouteOption;
  tool_trace: ToolTrace;
}

export interface SegmentMetric {
  fromId: string;
  toId: string;
  fromName: string;
  toName: string;
  distanceMeters: number;
  durationSeconds: number;
  isFallback: boolean;
  legMode?: Exclude<TravelMode, 'hybrid'>;
}

export interface RouteMetrics {
  distanceMeters: number;
  durationSeconds: number;
  path: [number, number][];
  segments: SegmentMetric[];
  resolvedStopCount: number;
  requestedStopCount: number;
}

export interface RouteEvaluationCheck {
  label: string;
  status: 'ok' | 'warn' | 'bad';
  detail: string;
}

export interface RouteEvaluation {
  score: number;
  level: 'good' | 'warn' | 'bad';
  headline: string;
  recommendedMode: TravelMode;
  checks: RouteEvaluationCheck[];
  restrictedPois: string[];
}

export interface RefineRequestPayload {
  plan: TravelPlanResponse;
  instruction: string;
  active_route_id?: string;
  travel_mode?: TravelMode;
}

export interface RefineResponse {
  plan: TravelPlanResponse;
  reply: string;
  tool_trace: ToolTrace;
}

export interface ImportedNoteItem {
  id: string;
  title: string;
  url: string;
  content: string;
  comments: string;
  created_at: string;
}
