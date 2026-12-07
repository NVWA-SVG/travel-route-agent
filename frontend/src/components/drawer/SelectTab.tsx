import { CheckSquare, Loader2, MapPin, RotateCcw, Square, Wand2 } from 'lucide-react';
import type { ResolvedPOI } from '../../types';

const CAT_BADGE: Record<ResolvedPOI['category'], string> = {
  food: '餐饮',
  hotel: '酒店',
  attraction: '景点',
};

interface SelectTabProps {
  pois: ResolvedPOI[];
  activeRoutePoiIds: string[];
  isCustomMode: boolean;
  replanning: boolean;
  onToggleRoutePoi: (poiId: string) => void;
  onReplanCustom: () => void;
  onResetCustom: () => void;
  onSelectPoi: (poi: ResolvedPOI) => void;
}

export function SelectTab({
  pois,
  activeRoutePoiIds,
  isCustomMode,
  replanning,
  onToggleRoutePoi,
  onReplanCustom,
  onResetCustom,
  onSelectPoi,
}: SelectTabProps) {
  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-violet-50/80 px-3 py-2 text-xs text-violet-900">
        <span>
          已勾选 <strong>{activeRoutePoiIds.length}</strong> 个站点（地图实时连线）
        </span>
        <div className="flex items-center gap-1.5">
          {isCustomMode && (
            <button
              type="button"
              onClick={onResetCustom}
              className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
            >
              <RotateCcw className="h-3 w-3" />
              恢复推荐路线
            </button>
          )}
          <button
            type="button"
            disabled={activeRoutePoiIds.length < 2 || replanning}
            onClick={onReplanCustom}
            className="inline-flex items-center gap-1 rounded-lg bg-violet-600 px-2.5 py-1 text-[11px] font-bold text-white shadow-xs hover:bg-violet-700 disabled:opacity-50"
          >
            {replanning ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Wand2 className="h-3 w-3" />
            )}
            <span>{replanning ? '重排中...' : 'AI 智能重排 & 生成指引'}</span>
          </button>
        </div>
      </div>

      <div className="grid gap-1.5 sm:grid-cols-2">
        {pois.map((poi) => {
          const checked = activeRoutePoiIds.includes(poi.id);
          const stopIdx = activeRoutePoiIds.indexOf(poi.id) + 1;
          return (
            <div
              key={poi.id}
              className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 transition ${
                checked
                  ? 'border-violet-300 bg-violet-50/50'
                  : 'border-slate-100 bg-slate-50 hover:border-slate-200'
              }`}
            >
              <button
                type="button"
                onClick={() => onToggleRoutePoi(poi.id)}
                className="flex min-w-0 flex-1 items-center gap-2 text-left"
              >
                {checked ? (
                  <CheckSquare className="h-4 w-4 shrink-0 text-violet-600" />
                ) : (
                  <Square className="h-4 w-4 shrink-0 text-slate-400" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    {checked && (
                      <span className="rounded bg-violet-600 px-1 text-[10px] font-bold text-white">
                        #{stopIdx}
                      </span>
                    )}
                    <span className="truncate text-xs font-bold text-slate-900">
                      {poi.name}
                    </span>
                    {poi.price_text && (
                      <span className="text-[11px] font-semibold text-rose-600">
                        {poi.price_text}
                      </span>
                    )}
                    {poi.business_status === 'closed_on_day' && (
                      <span className="rounded bg-rose-600 px-1 text-[9px] font-bold text-white">
                        公休
                      </span>
                    )}
                  </div>
                  <p className="truncate text-[10px] text-slate-500">
                    {CAT_BADGE[poi.category]}
                    {poi.vehicle_access === 'pedestrian_only' ? ' · 仅步行' : ''}
                    {poi.vehicle_access === 'nearby_parking' ? ' · 外围停车' : ''}
                    {poi.area_tag ? ` · ${poi.area_tag}` : ''}
                    {poi.highlight_tag ? ` · ${poi.highlight_tag}` : ''}
                  </p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => onSelectPoi(poi)}
                className="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-white hover:text-rose-500"
                title="在地图定位"
              >
                <MapPin className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
