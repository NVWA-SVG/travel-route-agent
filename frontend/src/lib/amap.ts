import AMapLoader from '@amap/amap-jsapi-loader';
import type { Category, POIItem, ResolvedPOI } from '../types';
import {
  chooseHybridLegMode,
  clearRouteCache,
  computeRoute,
  getRouteCacheSize,
  haversineMeters,
  isQpsError,
  sleep,
  withTimeout,
} from './routeCompute';

export {
  chooseHybridLegMode,
  clearRouteCache,
  computeRoute,
  getRouteCacheSize,
  haversineMeters,
};

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    _AMapSecurityConfig?: {
      securityJsCode: string;
    };
  }
}

let cachedAMapPromise: Promise<any> | null = null;
let cachedKeySignature = '';

export function loadAMap(key: string, securityJsCode: string): Promise<any> {
  const sig = `${key}::${securityJsCode}`;
  if (cachedAMapPromise && cachedKeySignature === sig) {
    return cachedAMapPromise;
  }
  if (!key) {
    return Promise.reject(new Error('高德 Web JS Key 未配置'));
  }
  if (securityJsCode) {
    window._AMapSecurityConfig = { securityJsCode };
  }
  cachedKeySignature = sig;
  cachedAMapPromise = AMapLoader.load({
    key,
    version: '2.0',
    plugins: [
      'AMap.PlaceSearch',
      'AMap.Geocoder',
      'AMap.Walking',
      'AMap.Driving',
      'AMap.Riding',
      'AMap.Transfer',
      'AMap.Geolocation',
      'AMap.CitySearch',
      'AMap.Scale',
    ],
  });
  return cachedAMapPromise;
}

function cleanPoiSearchName(name: string): string {
  return name.replace(/[（(][^）)]*[)）]/g, '').trim() || name;
}

function placeSearchOnce(
  AMap: any,
  city: string,
  keyword: string,
): Promise<{ ok: boolean; qpsLimited: boolean; poi?: any }> {
  return withTimeout(
    new Promise((resolve) => {
      try {
        const placeSearch = new AMap.PlaceSearch({
          city: city || '全国',
          citylimit: false,
          pageSize: 3,
        });
        placeSearch.search(keyword, (status: string, result: any) => {
          const first = result?.poiList?.pois?.[0];
          if (status === 'complete' && first?.location) {
            resolve({ ok: true, qpsLimited: false, poi: first });
            return;
          }
          resolve({ ok: false, qpsLimited: isQpsError(result) });
        });
      } catch {
        resolve({ ok: false, qpsLimited: false });
      }
    }),
    5500,
    { ok: false, qpsLimited: false },
  );
}

function geocodeOnce(
  AMap: any,
  city: string,
  address: string,
): Promise<{ lng: number; lat: number; address: string } | null> {
  return withTimeout(
    new Promise((resolve) => {
      try {
        const geocoder = new AMap.Geocoder({ city: city || '全国' });
        geocoder.getLocation(address, (status: string, result: any) => {
          const geo = result?.geocodes?.[0];
          if (status === 'complete' && geo?.location) {
            resolve({
              lng: Number(geo.location.lng),
              lat: Number(geo.location.lat),
              address: String(geo.formattedAddress || address),
            });
            return;
          }
          resolve(null);
        });
      } catch {
        resolve(null);
      }
    }),
    4500,
    null,
  );
}

async function searchSinglePoi(AMap: any, city: string, poi: POIItem): Promise<ResolvedPOI> {
  if (typeof poi.lng === 'number' && typeof poi.lat === 'number') {
    return {
      ...poi,
      verified: true,
      amapAddress: poi.address,
    };
  }

  const candidates = Array.from(
    new Set(
      [
        poi.search_keyword,
        `${city} ${cleanPoiSearchName(poi.name)}`.trim(),
        cleanPoiSearchName(poi.name),
      ].filter(Boolean),
    ),
  );

  for (const kw of candidates) {
    let res = await placeSearchOnce(AMap, city, kw);
    if (!res.ok && res.qpsLimited) {
      await sleep(360);
      res = await placeSearchOnce(AMap, city, kw);
    }
    if (res.ok && res.poi?.location) {
      return {
        ...poi,
        lng: Number(res.poi.location.lng),
        lat: Number(res.poi.location.lat),
        address: poi.address || res.poi.address || '',
        amapAddress: res.poi.address || '',
        verified: true,
      };
    }
  }

  // Tier 3: Geocoder fallback using city + area_tag + name
  const geoQuery = `${city}${poi.area_tag || ''}${cleanPoiSearchName(poi.name)}`.trim();
  const geo = await geocodeOnce(AMap, city, geoQuery);
  if (geo) {
    return {
      ...poi,
      lng: geo.lng,
      lat: geo.lat,
      address: poi.address || geo.address,
      amapAddress: geo.address,
      verified: true,
    };
  }

  return { ...poi, verified: false };
}

export async function resolvePOIs(
  AMap: any,
  city: string,
  pois: POIItem[],
): Promise<ResolvedPOI[]> {
  const results: ResolvedPOI[] = new Array(pois.length);
  const concurrency = 2;
  let cursor = 0;

  async function worker() {
    while (cursor < pois.length) {
      const currentIdx = cursor++;
      results[currentIdx] = await searchSinglePoi(AMap, city, pois[currentIdx]);
      if (currentIdx < pois.length - 1) {
        await sleep(120);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, pois.length) }, () => worker()));
  return results;
}

export function searchNearby(
  AMap: any,
  center: [number, number],
  category: Category,
  city: string,
  radius = 1500,
): Promise<ResolvedPOI[]> {
  const keywordMap: Record<Category, string> = {
    food: '高分餐厅美食',
    hotel: '精品酒店',
    attraction: '热门景点',
  };

  const promise = new Promise<ResolvedPOI[]>((resolve) => {
    try {
      const placeSearch = new AMap.PlaceSearch({
        city: city || '全国',
        pageSize: 6,
      });
      placeSearch.searchNearBy(
        keywordMap[category],
        center,
        radius,
        (status: string, result: any) => {
          if (status !== 'complete' || !result?.poiList?.pois) {
            resolve([]);
            return;
          }
          const items: ResolvedPOI[] = result.poiList.pois
            .filter((p: any) => p?.location)
            .map((p: any, i: number) => ({
              id: `nearby-${category}-${p.id || i}`,
              name: String(p.name || '附近地点').slice(0, 14),
              search_keyword: String(p.name || ''),
              category,
              avg_price: null,
              price_text: '附近发现',
              highlight_tag: String(p.type || '').split(';')[1] || '高德周边高热地点',
              reason: `位于当前地图中心 ${p.distance ? `${p.distance} 米` : '附近'} 的周边补充点位。`,
              must_try: [],
              tips: p.tel ? `联系电话: ${p.tel}` : '可点击右上角导航前往查看实时评价。',
              rating: null,
              is_featured: false,
              vehicle_access: 'direct',
              access_note: '',
              order: 100 + i,
              lng: Number(p.location.lng),
              lat: Number(p.location.lat),
              address: String(p.address || ''),
              amapAddress: String(p.address || ''),
              verified: true,
              isNearbyExtra: true,
            }));
          resolve(items);
        },
      );
    } catch {
      resolve([]);
    }
  });

  return withTimeout(promise, 6000, []);
}
