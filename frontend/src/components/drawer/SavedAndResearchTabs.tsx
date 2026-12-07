import { Cpu, ExternalLink, Trash2 } from 'lucide-react';
import type {
  ResolvedPOI,
  SourceItem,
  ToolTrace,
  TravelPlanResponse,
} from '../../types';

const PHASE_LABEL: Record<string, string> = {
  research: '调研',
  knowledge: '知识梳理',
  planning: '动态规划',
};

export function SavedListTab({
  pois,
  onSelectPoi,
  onRemoveSaved,
}: {
  pois: ResolvedPOI[];
  onSelectPoi: (poi: ResolvedPOI) => void;
  onRemoveSaved: (poiId: string) => void;
}) {
  if (pois.length === 0) {
    return (
      <p className="py-6 text-center text-xs text-slate-400">
        暂无收藏点位，点击地图上的任意气泡即可收藏。
      </p>
    );
  }

  return (
    <div className="space-y-2">
      {pois.map((poi) => (
        <div
          key={poi.id}
          className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2"
        >
          <button
            type="button"
            onClick={() => onSelectPoi(poi)}
            className="min-w-0 flex-1 text-left"
          >
            <div className="flex items-center gap-2">
              <span className="truncate text-xs font-bold text-slate-900">
                {poi.name}
              </span>
              {poi.price_text && (
                <span className="text-[11px] font-semibold text-rose-600">
                  {poi.price_text}
                </span>
              )}
            </div>
            <p className="truncate text-[11px] text-slate-500">
              {poi.highlight_tag || poi.reason}
            </p>
          </button>
          <button
            type="button"
            onClick={() => onRemoveSaved(poi.id)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-rose-600"
            title="移出收藏"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

export function ResearchTab({
  sources,
  rawResearch,
}: {
  sources: SourceItem[];
  rawResearch: string;
}) {
  return (
    <div className="space-y-2.5">
      {sources.length > 0 && (
        <div className="grid gap-1.5 sm:grid-cols-2">
          {sources.map((src) => {
            const isXhs = src.domain.includes('xiaohongshu.com');
            return (
              <a
                key={src.url}
                href={src.url}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-2.5 py-2 text-xs transition hover:border-rose-300 hover:bg-rose-50/40"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        isXhs
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {isXhs ? '小红书' : src.domain || '网页'}
                    </span>
                    <span className="truncate font-semibold text-slate-800">
                      {src.title}
                    </span>
                  </div>
                </div>
                <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              </a>
            );
          })}
        </div>
      )}

      <div className="rounded-xl bg-slate-50 p-3 text-xs leading-relaxed whitespace-pre-wrap text-slate-700">
        {rawResearch ||
          '当前为极速规划模式，未调用联网攻略检索。可在规划面板选择「联网调研」或「贴笔记」。'}
      </div>
    </div>
  );
}

export function AgentTraceTab({
  plan,
  traces,
}: {
  plan: TravelPlanResponse;
  traces: ToolTrace[];
}) {
  return (
    <div className="space-y-2.5">
      {plan.knowledge_summary && (
        <div className="rounded-xl bg-sky-50/70 p-2.5 text-xs leading-relaxed text-sky-950">
          <span className="font-bold">知识梳理总结：</span>
          {plan.knowledge_summary}
        </div>
      )}

      {plan.intent && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="rounded-md bg-slate-200 px-2 py-0.5 font-semibold text-slate-700">
            城市：{plan.intent.city}
          </span>
          {plan.intent.area_focus && (
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-slate-700">
              片区：{plan.intent.area_focus}
            </span>
          )}
          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-slate-700">
            时长：{plan.intent.duration}
          </span>
          {plan.intent.preferences.map((pref) => (
            <span
              key={pref}
              className="rounded-md bg-rose-50 px-2 py-0.5 text-rose-700"
            >
              {pref}
            </span>
          ))}
        </div>
      )}

      <div className="space-y-1.5">
        {traces.map((t, idx) => (
          <div
            key={`${t.tool_name}-${idx}`}
            className="flex items-start gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
          >
            <Cpu className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-bold text-slate-800">{t.title}</span>
                <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                  {PHASE_LABEL[t.phase] || t.phase}
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                    t.status === 'ok'
                      ? 'bg-emerald-100 text-emerald-700'
                      : t.status === 'skipped'
                        ? 'bg-slate-200 text-slate-600'
                        : 'bg-amber-100 text-amber-700'
                  }`}
                >
                  {t.status} · {t.duration_ms}ms
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-600">{t.summary}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
