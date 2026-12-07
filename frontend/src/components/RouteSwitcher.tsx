import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Navigation,
  RotateCcw,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { MODE_LABELS } from '../lib/routeEvaluator';
import type { RouteEvaluation, RouteOption, TravelMode } from '../types';

const ALL_TRAVEL_MODES: TravelMode[] = ['walking', 'riding', 'transit', 'driving', 'hybrid'];

const SHORT_MODE_LABELS: Record<TravelMode, string> = {
  walking: '步行',
  riding: '骑行',
  transit: '公交',
  driving: '驾车',
  hybrid: '混合',
};

interface RouteSwitcherProps {
  routes: RouteOption[];
  activeRouteId: string;
  availableDays?: number[];
  activeDay?: number;
  customCount: number;
  isCustomMode: boolean;
  replanning: boolean;
  routingLoading?: boolean;
  hasStops: boolean;
  travelMode: TravelMode;
  allowedModes?: TravelMode[];
  evaluation: RouteEvaluation | null;
  resolvedStopCount: number;
  requestedStopCount: number;
  distanceMeters: number;
  durationSeconds: number;
  onSelectRoute: (routeId: string) => void;
  onSelectDay?: (day: number) => void;
  onSelectCustom: () => void;
  onReplanCustom: () => void;
  onChangeTravelMode: (mode: TravelMode) => void;
  onOpenNavSync: () => void;
  onFitView: () => void;
}

function formatMetrics(distanceMeters: number, durationSeconds: number): string {
  if (!distanceMeters) return '';
  const km =
    distanceMeters >= 1000
      ? `${(distanceMeters / 1000).toFixed(1)} 公里`
      : `${Math.round(distanceMeters)} 米`;
  const mins = Math.max(1, Math.round(durationSeconds / 60));
  return `约 ${km} · ${mins} 分钟`;
}

export function RouteSwitcher({
  routes,
  activeRouteId,
  availableDays = [],
  activeDay = 0,
  customCount,
  isCustomMode,
  replanning,
  routingLoading = false,
  hasStops,
  travelMode,
  allowedModes = [],
  evaluation,
  resolvedStopCount,
  requestedStopCount,
  distanceMeters,
  durationSeconds,
  onSelectRoute,
  onSelectDay,
  onSelectCustom,
  onReplanCustom,
  onChangeTravelMode,
  onOpenNavSync,
  onFitView,
}: RouteSwitcherProps) {
  const metricsText = formatMetrics(distanceMeters, durationSeconds);
  const distinctRouteModes = new Set(routes.map((r) => r.recommended_mode).filter(Boolean)).size;
  const showRouteModeTag = allowedModes.length > 1 || distinctRouteModes > 1;

  return (
    <div className="pointer-events-none fixed top-3 left-1/2 z-20 flex max-w-[calc(100vw-160px)] -translate-x-1/2 flex-col items-center gap-1.5">
      {/* 顶部复位 + 同步导航 + 即时出行方式切换 + 距离耗时 + 出行方式评判 */}
      <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1.5">
        <button
          type="button"
          onClick={onFitView}
          className="flex items-center gap-1.5 rounded-full bg-white/95 px-3.5 py-1.5 text-xs font-semibold text-slate-800 shadow-lg ring-1 ring-slate-200/80 backdrop-blur transition hover:bg-white active:scale-95"
        >
          <span>地图复位</span>
          <RotateCcw className="h-3.5 w-3.5 text-slate-600" />
        </button>
        <button
          type="button"
          disabled={!hasStops}
          onClick={onOpenNavSync}
          className="flex items-center gap-1.5 rounded-full bg-sky-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-lg shadow-sky-600/25 transition hover:bg-sky-700 active:scale-95 disabled:opacity-50"
        >
          <Navigation className="h-3.5 w-3.5" />
          <span>同步导航</span>
        </button>

        {/* 常驻 4 模式即时切换条（选哪一个立刻用哪一个重算路线） */}
        <div
          className="flex items-center gap-0.5 rounded-full bg-white/95 p-0.5 shadow-lg ring-1 ring-slate-200/80 backdrop-blur"
          title="随时点击切换出行方式，无需重新规划即可实时重算路线"
        >
          {ALL_TRAVEL_MODES.map((m) => {
            const active = travelMode === m;
            const isRecommended =
              evaluation && evaluation.level !== 'good' && evaluation.recommendedMode === m;
            const inPreferred = allowedModes.length > 1 && allowedModes.includes(m);
            return (
              <button
                key={m}
                type="button"
                onClick={() => onChangeTravelMode(m)}
                className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                  active
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {inPreferred && !active && (
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-sky-500"
                    title="规划前已勾选偏好"
                  />
                )}
                <span>{SHORT_MODE_LABELS[m]}</span>
                {isRecommended && !active && (
                  <span className="rounded-full bg-emerald-500 px-1 py-0.2 text-[9px] font-bold text-white">
                    荐
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {routingLoading ? (
          <div className="flex items-center gap-1 rounded-full bg-slate-900/85 px-3 py-1.5 text-[11px] font-medium text-white shadow backdrop-blur">
            <Loader2 className="h-3 w-3 animate-spin" />
            <span>{MODE_LABELS[travelMode]} 计算中...</span>
          </div>
        ) : (
          metricsText && (
            <div className="rounded-full bg-slate-900/85 px-3 py-1.5 text-[11px] font-medium text-white shadow backdrop-blur">
              {MODE_LABELS[travelMode]} {metricsText}
            </div>
          )
        )}
        {evaluation && (
          <div
            className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold shadow backdrop-blur ${
              evaluation.level === 'good'
                ? 'bg-emerald-50/95 text-emerald-700 ring-1 ring-emerald-200'
                : evaluation.level === 'warn'
                  ? 'bg-amber-50/95 text-amber-800 ring-1 ring-amber-200'
                  : 'bg-rose-50/95 text-rose-700 ring-1 ring-rose-200'
            }`}
          >
            {evaluation.level === 'good' ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{evaluation.headline}</span>
            {evaluation.level !== 'good' && evaluation.recommendedMode !== travelMode && (
              <button
                type="button"
                onClick={() => onChangeTravelMode(evaluation.recommendedMode)}
                className="ml-0.5 rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-slate-700"
              >
                改用{MODE_LABELS[evaluation.recommendedMode]}
              </button>
            )}
          </div>
        )}
        {requestedStopCount > 0 && resolvedStopCount < requestedStopCount && (
          <div className="rounded-full bg-amber-100/95 px-2.5 py-1 text-[10px] font-semibold text-amber-900 shadow">
            已定位 {resolvedStopCount}/{requestedStopCount} 站
          </div>
        )}
      </div>

      {/* 多路线切换条 */}
      {(routes.length > 0 || customCount > 0) && (
        <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 rounded-2xl bg-white/90 p-1.5 shadow-lg ring-1 ring-slate-200/80 backdrop-blur-md">
          {routes.map((route) => {
            const active = !isCustomMode && activeRouteId === route.id;
            return (
              <button
                key={route.id}
                type="button"
                onClick={() => onSelectRoute(route.id)}
                className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold transition ${
                  active
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'bg-white/70 text-slate-700 hover:bg-slate-100'
                }`}
                title={route.mode_suitability_note || route.description}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: route.color || '#0ea5e9' }}
                />
                <span>{route.name}</span>
                {showRouteModeTag && route.recommended_mode && (
                  <span
                    className={`rounded-md px-1 text-[10px] ${
                      active ? 'bg-sky-500/30 text-sky-100' : 'bg-sky-50 text-sky-700'
                    }`}
                  >
                    {SHORT_MODE_LABELS[route.recommended_mode]}
                  </span>
                )}
                <span
                  className={`rounded-md px-1 text-[10px] ${
                    active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {route.poi_ids.length}站
                </span>
              </button>
            );
          })}

          {customCount > 0 && (
            <button
              type="button"
              onClick={onSelectCustom}
              className={`flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold transition ${
                isCustomMode
                  ? 'bg-violet-600 text-white shadow-sm'
                  : 'bg-violet-50 text-violet-700 hover:bg-violet-100'
              }`}
            >
              <Sparkles className="h-3 w-3" />
              <span>自选路线 ({customCount}站)</span>
            </button>
          )}

          {isCustomMode && customCount >= 2 && (
            <button
              type="button"
              onClick={onReplanCustom}
              disabled={replanning}
              className="flex items-center gap-1 rounded-xl bg-rose-500 px-2.5 py-1.5 text-[11px] font-bold text-white shadow-sm transition hover:bg-rose-600 disabled:opacity-60"
            >
              {replanning ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Wand2 className="h-3 w-3" />
              )}
              <span>{replanning ? '重排中...' : 'AI重排顺序'}</span>
            </button>
          )}
        </div>
      )}

      {/* 多日行程分天切换条 */}
      {availableDays.length > 1 && onSelectDay && (
        <div className="pointer-events-auto flex items-center gap-1 rounded-full bg-white/90 px-2 py-1 shadow ring-1 ring-slate-200/80 backdrop-blur">
          <button
            type="button"
            onClick={() => onSelectDay(0)}
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
              activeDay === 0
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            全部 ({availableDays.length}天)
          </button>
          {availableDays.map((day) => (
            <button
              key={day}
              type="button"
              onClick={() => onSelectDay(day)}
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                activeDay === day
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Day {day}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
