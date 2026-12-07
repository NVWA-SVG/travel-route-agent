import {
  Bookmark,
  Check,
  Clock,
  ExternalLink,
  MapPin,
  MinusCircle,
  Navigation,
  Phone,
  PlusCircle,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import type { ResolvedPOI } from '../types';

interface PoiDetailModalProps {
  poi: ResolvedPOI | null;
  saved: boolean;
  inActiveRoute: boolean;
  onToggleSave: (poiId: string) => void;
  onToggleRoutePoi: (poiId: string) => void;
  onClose: () => void;
}

const CATEGORY_LABEL: Record<ResolvedPOI['category'], string> = {
  food: '高分餐饮',
  hotel: '口碑酒店',
  attraction: '沿线景点',
};

export function PoiDetailModal({
  poi,
  saved,
  inActiveRoute,
  onToggleSave,
  onToggleRoutePoi,
  onClose,
}: PoiDetailModalProps) {
  if (!poi) return null;

  const amapNavUrl =
    typeof poi.lng === 'number' && typeof poi.lat === 'number'
      ? `https://uri.amap.com/marker?position=${poi.lng},${poi.lat}&name=${encodeURIComponent(poi.name)}`
      : `https://uri.amap.com/search?keyword=${encodeURIComponent(poi.search_keyword || poi.name)}`;

  return (
    <div className="pointer-events-auto fixed right-4 bottom-24 z-30 w-[345px] max-w-[calc(100vw-32px)] rounded-2xl bg-white p-4 shadow-2xl ring-1 ring-slate-200 md:right-16">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-600">
              {CATEGORY_LABEL[poi.category]}
            </span>
            {poi.area_tag && (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                {poi.area_tag}
              </span>
            )}
            {poi.price_text && (
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-700">
                人均 {poi.price_text}
              </span>
            )}
            {poi.rating && (
              <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-amber-600">
                <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                {poi.rating}
              </span>
            )}
            {poi.vehicle_access === 'pedestrian_only' && (
              <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-700">
                仅限步行
              </span>
            )}
            {poi.vehicle_access === 'nearby_parking' && (
              <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700">
                外围停车
              </span>
            )}
            {poi.business_status === 'closed_on_day' && (
              <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[11px] font-bold text-white">
                计划日公休
              </span>
            )}
          </div>
          <h3 className="mt-1.5 text-base font-bold text-slate-900">{poi.name}</h3>
          {poi.highlight_tag && (
            <p className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-rose-500">
              <Sparkles className="h-3.5 w-3.5" />
              {poi.highlight_tag}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {poi.reason && (
        <p className="mt-2.5 text-xs leading-relaxed text-slate-600">{poi.reason}</p>
      )}

      {poi.must_try.length > 0 && (
        <div className="mt-2.5">
          <p className="text-[11px] font-semibold text-slate-500">小红书高频必点 / 必看</p>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {poi.must_try.map((item) => (
              <span
                key={item}
                className="rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
              >
                {item}
              </span>
            ))}
          </div>
        </div>
      )}

      {poi.business_warning && (
        <div className="mt-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-medium leading-relaxed text-rose-800">
          {poi.business_warning}
        </div>
      )}

      {(poi.business_hours || poi.tel) && (
        <div className="mt-2 space-y-1 text-[11px] text-slate-600">
          {poi.business_hours && (
            <div className="flex items-start gap-1.5">
              <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
              <span>营业时间：{poi.business_hours}</span>
            </div>
          )}
          {poi.tel && (
            <div className="flex items-start gap-1.5">
              <Phone className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
              <span>电话：{poi.tel}</span>
            </div>
          )}
        </div>
      )}

      {(poi.tips || poi.access_note) && (
        <div className="mt-2.5 rounded-xl bg-amber-50/80 px-3 py-2 text-[11px] leading-relaxed text-amber-900">
          {poi.tips && (
            <div>
              <span className="font-semibold">避雷 / 贴士：</span>
              {poi.tips}
            </div>
          )}
          {poi.access_note && (
            <div className={poi.tips ? 'mt-1' : ''}>
              <span className="font-semibold">通行提示：</span>
              {poi.access_note}
            </div>
          )}
        </div>
      )}

      {(poi.amapAddress || poi.address) && (
        <div className="mt-2.5 flex items-start gap-1.5 text-[11px] text-slate-500">
          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
          <span>
            {poi.amapAddress || poi.address}
            {!poi.verified && ' (未在高德精确匹配坐标)'}
          </span>
        </div>
      )}

      <div className="mt-3.5 flex flex-col gap-2">
        <button
          type="button"
          onClick={() => onToggleRoutePoi(poi.id)}
          className={`flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
            inActiveRoute
              ? 'bg-violet-50 text-violet-700 ring-1 ring-violet-200 hover:bg-violet-100'
              : 'bg-violet-600 text-white shadow-sm hover:bg-violet-700'
          }`}
        >
          {inActiveRoute ? (
            <>
              <MinusCircle className="h-3.5 w-3.5" />
              <span>从自选路线移出</span>
            </>
          ) : (
            <>
              <PlusCircle className="h-3.5 w-3.5" />
              <span>加入自选多点路线</span>
            </>
          )}
        </button>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => onToggleSave(poi.id)}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
              saved
                ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {saved ? <Check className="h-3.5 w-3.5" /> : <Bookmark className="h-3.5 w-3.5" />}
            <span>{saved ? '已收藏' : poi.category === 'hotel' ? '存到我的酒店' : '存到我的地图'}</span>
          </button>
          <a
            href={amapNavUrl}
            target="_blank"
            rel="noreferrer"
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-sky-700"
          >
            <Navigation className="h-3.5 w-3.5" />
            <span>高德导航</span>
            <ExternalLink className="h-3 w-3 opacity-80" />
          </a>
        </div>
      </div>
    </div>
  );
}
