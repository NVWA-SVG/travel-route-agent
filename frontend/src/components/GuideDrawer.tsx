import { ChevronDown, ChevronUp } from 'lucide-react';
import type {
  ResolvedPOI,
  RouteEvaluation,
  RouteOption,
  SegmentMetric,
  TravelMode,
  TravelPlanResponse,
} from '../types';
import { AgentTraceTab, ResearchTab, SavedListTab } from './drawer/SavedAndResearchTabs';
import { SelectTab } from './drawer/SelectTab';
import { StepsTab } from './drawer/StepsTab';

export type DrawerTab = 'steps' | 'select' | 'map' | 'hotel' | 'research' | 'agent';

interface GuideDrawerProps {
  plan: TravelPlanResponse | null;
  activeRoute: RouteOption | null;
  activeRoutePoiIds: string[];
  activeDay: number;
  travelMode: TravelMode;
  routingLoading?: boolean;
  evaluation: RouteEvaluation | null;
  segments?: SegmentMetric[];
  isCustomMode: boolean;
  replanning: boolean;
  refining: boolean;
  refineReply: string | null;
  pois: ResolvedPOI[];
  savedIds: string[];
  expanded: boolean;
  activeTab: DrawerTab;
  onToggleExpanded: () => void;
  onChangeTab: (tab: DrawerTab) => void;
  onChangeTravelMode: (mode: TravelMode) => void;
  onSelectPoi: (poi: ResolvedPOI) => void;
  onToggleRoutePoi: (poiId: string) => void;
  onReplanCustom: () => void;
  onResetCustom: () => void;
  onRefine: (instruction: string) => void;
  onOpenNavSync: () => void;
  onRemoveSaved: (poiId: string) => void;
}

export function GuideDrawer({
  plan,
  activeRoute,
  activeRoutePoiIds,
  activeDay,
  travelMode,
  routingLoading = false,
  evaluation,
  segments = [],
  isCustomMode,
  replanning,
  refining,
  refineReply,
  pois,
  savedIds,
  expanded,
  activeTab,
  onToggleExpanded,
  onChangeTab,
  onChangeTravelMode,
  onSelectPoi,
  onToggleRoutePoi,
  onReplanCustom,
  onResetCustom,
  onRefine,
  onOpenNavSync,
  onRemoveSaved,
}: GuideDrawerProps) {
  if (!plan) return null;

  const savedPois = pois.filter((p) => savedIds.includes(p.id));
  const savedMapPois = savedPois.filter((p) => p.category !== 'hotel');
  const savedHotelPois = savedPois.filter((p) => p.category === 'hotel');
  const sources = plan.sources || [];
  const traces = plan.tool_traces || [];

  const displayTitle = activeRoute ? `${plan.title} · ${activeRoute.name}` : plan.title;
  const displaySummary =
    activeRoute?.guide_summary ||
    plan.guide_summary ||
    '点击展开查看逐步游玩顺序与沿线高分点位清单。';
  const displaySteps = activeRoute?.steps?.length ? activeRoute.steps : plan.steps;

  return (
    <div className="pointer-events-auto fixed right-3 bottom-3 left-3 z-20 mx-auto max-w-2xl rounded-2xl bg-white/95 shadow-2xl ring-1 ring-slate-200/90 backdrop-blur-md">
      {/* 顶部摘要栏 */}
      <button
        type="button"
        onClick={onToggleExpanded}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-md bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
              {activeRoute?.style_tag || '攻略指引'}
            </span>
            <span className="truncate text-xs font-bold text-slate-900">{displayTitle}</span>
            {(plan.days || 1) > 1 && (
              <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                {plan.days}日行程
              </span>
            )}
            {activeRoute?.estimated_budget && (
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                {activeRoute.estimated_budget}
              </span>
            )}
            <span className="hidden rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-500 sm:inline">
              {plan.research_source}
            </span>
          </div>
          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-700">
            {displaySummary}
          </p>
        </div>
        <span className="flex shrink-0 items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
          {expanded ? '收起' : '展开'}
          {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
        </span>
      </button>

      {/* 展开内容区 */}
      {expanded && (
        <div className="border-t border-slate-100 px-4 pt-2.5 pb-4">
          <div className="mb-3 flex flex-wrap gap-1.5">
            {(
              [
                { key: 'steps', label: `路线步骤 (${displaySteps.length})` },
                { key: 'select', label: `多点自选 (${activeRoutePoiIds.length})` },
                { key: 'map', label: `我的地图 (${savedMapPois.length})` },
                { key: 'hotel', label: `我的酒店 (${savedHotelPois.length})` },
                {
                  key: 'research',
                  label: sources.length > 0 ? `调研来源 (${sources.length})` : '调研来源',
                },
                { key: 'agent', label: `Agent 链路 (${traces.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => onChangeTab(tab.key)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  activeTab === tab.key
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="max-h-72 overflow-y-auto pr-1">
            {activeTab === 'steps' && (
              <StepsTab
                steps={displaySteps}
                pois={pois}
                travelMode={travelMode}
                activeDay={activeDay}
                routingLoading={routingLoading}
                evaluation={evaluation}
                segments={segments}
                refining={refining}
                refineReply={refineReply}
                onChangeTravelMode={onChangeTravelMode}
                onSelectPoi={onSelectPoi}
                onRefine={onRefine}
                onOpenNavSync={onOpenNavSync}
              />
            )}

            {activeTab === 'select' && (
              <SelectTab
                pois={pois}
                activeRoutePoiIds={activeRoutePoiIds}
                isCustomMode={isCustomMode}
                replanning={replanning}
                onToggleRoutePoi={onToggleRoutePoi}
                onReplanCustom={onReplanCustom}
                onResetCustom={onResetCustom}
                onSelectPoi={onSelectPoi}
              />
            )}

            {(activeTab === 'map' || activeTab === 'hotel') && (
              <SavedListTab
                pois={activeTab === 'map' ? savedMapPois : savedHotelPois}
                onSelectPoi={onSelectPoi}
                onRemoveSaved={onRemoveSaved}
              />
            )}

            {activeTab === 'research' && (
              <ResearchTab sources={sources} rawResearch={plan.raw_research} />
            )}

            {activeTab === 'agent' && <AgentTraceTab plan={plan} traces={traces} />}
          </div>
        </div>
      )}
    </div>
  );
}
