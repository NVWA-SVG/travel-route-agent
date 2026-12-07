import {
  BedDouble,
  BookOpen,
  Compass,
  Hotel,
  ListChecks,
  LocateFixed,
  Map as MapIcon,
  Radar,
  Utensils,
} from 'lucide-react';
import type { Category } from '../types';

export type FilterCategory = 'all' | Category;

interface FloatingControlsProps {
  activeCategory: FilterCategory;
  onChangeCategory: (cat: FilterCategory) => void;
  onLocateMe: () => void;
  onSearchNearby: () => void;
  nearbyLoading: boolean;
  onOpenSaved: (tab: 'map' | 'hotel' | 'research' | 'select') => void;
  savedMapCount: number;
  savedHotelCount: number;
  customCount: number;
  locating: boolean;
}

export function FloatingControls({
  activeCategory,
  onChangeCategory,
  onLocateMe,
  onSearchNearby,
  nearbyLoading,
  onOpenSaved,
  savedMapCount,
  savedHotelCount,
  customCount,
  locating,
}: FloatingControlsProps) {
  return (
    <>
      {/* 右上角竖排：我的地图 / 我的酒店 / 多点自选 / 调研原文 */}
      <div className="pointer-events-auto fixed top-3 right-3 z-20 flex flex-col gap-2">
        <button
          type="button"
          onClick={() => onOpenSaved('map')}
          className="flex flex-col items-center rounded-xl bg-white/95 px-2.5 py-2 text-[11px] font-semibold text-slate-700 shadow-md ring-1 ring-slate-200/80 backdrop-blur transition hover:bg-white"
        >
          <MapIcon className="h-4 w-4 text-sky-600" />
          <span className="mt-0.5 leading-tight">我的地图</span>
          {savedMapCount > 0 && (
            <span className="mt-0.5 rounded-full bg-sky-100 px-1.5 text-[10px] text-sky-700">
              {savedMapCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => onOpenSaved('hotel')}
          className="flex flex-col items-center rounded-xl bg-white/95 px-2.5 py-2 text-[11px] font-semibold text-slate-700 shadow-md ring-1 ring-slate-200/80 backdrop-blur transition hover:bg-white"
        >
          <BedDouble className="h-4 w-4 text-indigo-600" />
          <span className="mt-0.5 leading-tight">我的酒店</span>
          {savedHotelCount > 0 && (
            <span className="mt-0.5 rounded-full bg-indigo-100 px-1.5 text-[10px] text-indigo-700">
              {savedHotelCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => onOpenSaved('select')}
          className="flex flex-col items-center rounded-xl bg-white/95 px-2.5 py-2 text-[11px] font-semibold text-slate-700 shadow-md ring-1 ring-slate-200/80 backdrop-blur transition hover:bg-white"
        >
          <ListChecks className="h-4 w-4 text-violet-600" />
          <span className="mt-0.5 leading-tight">多点自选</span>
          {customCount > 0 && (
            <span className="mt-0.5 rounded-full bg-violet-100 px-1.5 text-[10px] text-violet-700">
              {customCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => onOpenSaved('research')}
          className="flex flex-col items-center rounded-xl bg-white/95 px-2.5 py-2 text-[11px] font-semibold text-slate-700 shadow-md ring-1 ring-slate-200/80 backdrop-blur transition hover:bg-white"
        >
          <BookOpen className="h-4 w-4 text-rose-500" />
          <span className="mt-0.5 leading-tight">调研来源</span>
        </button>
      </div>

      {/* 左下角（引导栏上方）：美食攻略 / 酒店地图 / 景点路线 / 搜附近 */}
      <div className="pointer-events-auto fixed bottom-24 left-3 z-20 flex flex-col gap-1.5">
        <div className="flex flex-col overflow-hidden rounded-xl bg-white/95 shadow-lg ring-1 ring-slate-200/80 backdrop-blur">
          {(
            [
              { key: 'all', label: '全部点位', icon: Compass },
              { key: 'food', label: '美食攻略', icon: Utensils },
              { key: 'hotel', label: '酒店地图', icon: Hotel },
              { key: 'attraction', label: '景点路线', icon: MapIcon },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activeCategory === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onChangeCategory(item.key)}
                className={`flex items-center gap-1.5 border-b border-slate-100 px-3 py-2 text-xs font-semibold last:border-b-0 transition ${
                  active
                    ? 'bg-rose-500 text-white'
                    : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onSearchNearby}
          disabled={nearbyLoading}
          className="flex items-center justify-center gap-1 rounded-xl bg-white/95 px-3 py-2 text-xs font-semibold text-slate-800 shadow-md ring-1 ring-slate-200/80 backdrop-blur transition hover:bg-sky-50 hover:text-sky-700 disabled:opacity-60"
        >
          <Radar className={`h-3.5 w-3.5 text-sky-600 ${nearbyLoading ? 'animate-spin' : ''}`} />
          <span>{nearbyLoading ? '检索中...' : '搜附近'}</span>
        </button>
      </div>

      {/* 右下角（引导栏上方）：当前位置 */}
      <div className="pointer-events-auto fixed right-3 bottom-24 z-20 flex flex-col gap-2">
        <button
          type="button"
          onClick={onLocateMe}
          disabled={locating}
          className="flex flex-col items-center rounded-xl bg-white/95 px-2.5 py-2 text-[11px] font-semibold text-slate-700 shadow-lg ring-1 ring-slate-200/80 backdrop-blur transition hover:bg-white active:scale-95"
        >
          <LocateFixed className={`h-5 w-5 text-blue-600 ${locating ? 'animate-pulse' : ''}`} />
          <span className="mt-0.5">当前位置</span>
        </button>
      </div>
    </>
  );
}
