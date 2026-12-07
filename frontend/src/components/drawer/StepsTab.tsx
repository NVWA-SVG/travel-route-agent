import { AlertTriangle, Clock, Loader2, MapPin, Navigation } from 'lucide-react';
import { buildSegmentNavUrl } from '../../lib/navigation';
import { MODE_LABELS } from '../../lib/routeEvaluator';
import { validateRouteSchedule } from '../../lib/scheduleValidator';
import type {
  GuideStep,
  ResolvedPOI,
  RouteEvaluation,
  SegmentMetric,
  TravelMode,
} from '../../types';
import { RefineBar } from './RefineBar';

const SWITCHABLE_MODES: { value: TravelMode; label: string }[] = [
  { value: 'walking', label: '步行' },
  { value: 'riding', label: '骑行' },
  { value: 'transit', label: '公交' },
  { value: 'driving', label: '驾车' },
  { value: 'hybrid', label: '混合' },
];

interface StepsTabProps {
  steps: GuideStep[];
  pois: ResolvedPOI[];
  travelMode: TravelMode;
  activeDay: number;
  routingLoading: boolean;
  evaluation: RouteEvaluation | null;
  segments: SegmentMetric[];
  refining: boolean;
  refineReply: string | null;
  onChangeTravelMode: (mode: TravelMode) => void;
  onSelectPoi: (poi: ResolvedPOI) => void;
  onRefine: (instruction: string) => void;
  onOpenNavSync: () => void;
}

export function StepsTab({
  steps,
  pois,
  travelMode,
  activeDay,
  routingLoading,
  evaluation,
  segments,
  refining,
  refineReply,
  onChangeTravelMode,
  onSelectPoi,
  onRefine,
  onOpenNavSync,
}: StepsTabProps) {
  const validatedSteps = validateRouteSchedule(steps, pois);
  const filteredSteps =
    activeDay > 0
      ? validatedSteps.filter((s) => (s.day || 1) === activeDay)
      : validatedSteps;

  const handleStepClick = (step: GuideStep) => {
    if (!step.poi_id) return;
    const match = pois.find((p) => p.id === step.poi_id);
    if (match) {
      onSelectPoi(match);
    }
  };

  return (
    <div className="space-y-2">
      <RefineBar refining={refining} refineReply={refineReply} onRefine={onRefine} />

      {evaluation && (
        <div
          className={`rounded-xl border p-2.5 text-xs ${
            evaluation.level === 'good'
              ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
              : evaluation.level === 'warn'
                ? 'border-amber-200 bg-amber-50/80 text-amber-950'
                : 'border-rose-200 bg-rose-50/80 text-rose-950'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-bold">
              <span>出行方式规则评估 · {evaluation.headline}</span>
              {routingLoading && <Loader2 className="h-3 w-3 animate-spin" />}
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {SWITCHABLE_MODES.map((m) => {
                const active = travelMode === m.value;
                const isRec =
                  evaluation.level !== 'good' && evaluation.recommendedMode === m.value;
                return (
                  <button
                    key={m.value}
                    type="button"
                    onClick={() => onChangeTravelMode(m.value)}
                    className={`flex items-center gap-0.5 rounded-lg px-2 py-0.5 text-[11px] font-semibold transition ${
                      active
                        ? 'bg-slate-900 text-white shadow-xs'
                        : 'bg-white/90 text-slate-700 ring-1 ring-slate-200 hover:bg-white'
                    }`}
                  >
                    <span>{m.label}</span>
                    {isRec && !active && (
                      <span className="rounded bg-emerald-500 px-1 text-[9px] font-bold text-white">
                        荐
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="mt-1.5 grid gap-1 sm:grid-cols-2">
            {evaluation.checks.map((c) => (
              <div key={c.label} className="text-[11px] leading-snug">
                <span
                  className={`mr-1 font-semibold ${
                    c.status === 'ok'
                      ? 'text-emerald-700'
                      : c.status === 'warn'
                        ? 'text-amber-700'
                        : 'text-rose-700'
                  }`}
                >
                  {c.status === 'ok' ? '✓' : c.status === 'warn' ? '!' : '✕'} {c.label}:
                </span>
                <span className="opacity-90">{c.detail}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex items-center justify-between rounded-xl bg-sky-50/70 px-3 py-2 text-xs text-sky-900">
        <span>点击任意步骤可定位，或直接发起逐站高德导航</span>
        <button
          type="button"
          onClick={onOpenNavSync}
          className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-sky-700"
        >
          <Navigation className="h-3 w-3" />
          <span>扫码 / 导出路线</span>
        </button>
      </div>

      {filteredSteps.map((s, stepIdx) => {
        const targetPoi = s.poi_id ? pois.find((p) => p.id === s.poi_id) : undefined;
        const prevStep = stepIdx > 0 ? filteredSteps[stepIdx - 1] : undefined;
        const prevPoi = prevStep?.poi_id
          ? pois.find((p) => p.id === prevStep.poi_id)
          : undefined;
        const matchingSeg =
          targetPoi && prevPoi
            ? segments.find(
                (seg) => seg.fromId === prevPoi.id && seg.toId === targetPoi.id,
              )
            : undefined;
        const effectiveLegMode = matchingSeg?.legMode || travelMode;
        const navUrl =
          targetPoi && typeof targetPoi.lng === 'number' && typeof targetPoi.lat === 'number'
            ? buildSegmentNavUrl(targetPoi, effectiveLegMode, prevPoi)
            : null;

        return (
          <div
            key={`${s.step}-${s.title}`}
            onClick={() => handleStepClick(s)}
            className={`rounded-xl border border-slate-100 bg-slate-50/80 p-2.5 transition ${
              s.poi_id ? 'cursor-pointer hover:border-rose-200 hover:bg-rose-50/40' : ''
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex flex-wrap items-center gap-1.5 text-xs font-bold text-slate-900">
                {(s.day || 1) > 1 && (
                  <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                    Day {s.day}
                  </span>
                )}
                {s.time_slot && (
                  <span className="inline-flex items-center gap-0.5 rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                    <Clock className="h-2.5 w-2.5" />
                    {s.time_slot}
                  </span>
                )}
                <span>第 {s.step} 步 · {s.title}</span>
                {matchingSeg?.legMode && travelMode === 'hybrid' && (
                  <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700">
                    {MODE_LABELS[matchingSeg.legMode]}
                  </span>
                )}
                {targetPoi?.business_status === 'closed_on_day' && (
                  <span className="rounded bg-rose-600 px-1.5 py-0.5 text-[9px] font-bold text-white">
                    当日公休预警
                  </span>
                )}
              </span>

              <div className="flex items-center gap-2">
                {s.poi_id && (
                  <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-rose-500">
                    <MapPin className="h-3 w-3" />
                    定位
                  </span>
                )}
                {navUrl && (
                  <a
                    href={navUrl}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center gap-0.5 rounded-md bg-sky-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-sky-700"
                  >
                    <Navigation className="h-2.5 w-2.5" />
                    导航
                  </a>
                )}
              </div>
            </div>

            {s.time_warning && (
              <div className="mt-1.5 flex items-center gap-1 rounded-lg bg-amber-100/90 px-2 py-1 text-[11px] font-medium text-amber-900">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                <span>{s.time_warning}</span>
              </div>
            )}

            <p className="mt-1 text-xs leading-relaxed text-slate-600">{s.detail}</p>
          </div>
        );
      })}
    </div>
  );
}
