import type {
  ResolvedPOI,
  RouteMetrics,
  SegmentMetric,
  TravelMode,
} from '../types';

/* eslint-disable @typescript-eslint/no-explicit-any */

export const FALLBACK_SPEED_MPS: Record<TravelMode, number> = {
  walking: 1.25,
  riding: 4.0,
  transit: 5.5,
  driving: 8.5,
  hybrid: 4.5,
};

const MAX_ROUTE_CACHE_SIZE = 60;
const routeCache = new Map<string, RouteMetrics>();

export function clearRouteCache(): void {
  routeCache.clear();
}

export function getRouteCacheSize(): number {
  return routeCache.size;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => globalThis.setTimeout(resolve, ms));
}

export function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = globalThis.setTimeout(() => resolve(fallback), ms);
    promise
      .then((res) => {
        globalThis.clearTimeout(timer);
        resolve(res);
      })
      .catch(() => {
        globalThis.clearTimeout(timer);
        resolve(fallback);
      });
  });
}

export function isQpsError(result: any): boolean {
  const text = String(result?.info || result || '').toUpperCase();
  return text.includes('QPS') || text.includes('LIMIT');
}

export function haversineMeters(a: [number, number], b: [number, number]): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)));
}

function buildRouteCacheKey(
  mode: TravelMode,
  city: string,
  stops: ResolvedPOI[],
): string {
  const coordSig = stops
    .map((s) => `${s.id}@${Number(s.lng).toFixed(5)},${Number(s.lat).toFixed(5)}`)
    .join('|');
  return `${mode}::${city}::${coordSig}`;
}

export function chooseHybridLegMode(
  fromStop: ResolvedPOI,
  toStop: ResolvedPOI,
  distanceMeters: number,
): Exclude<TravelMode, 'hybrid'> {
  const hasPedestrian =
    fromStop.vehicle_access === 'pedestrian_only' ||
    toStop.vehicle_access === 'pedestrian_only';
  const walkCutoff = hasPedestrian ? 1800 : 1300;
  return distanceMeters <= walkCutoff ? 'walking' : 'transit';
}

function extractSegmentPath(
  mode: Exclude<TravelMode, 'hybrid'>,
  result: any,
  from: [number, number],
  to: [number, number],
): { path: [number, number][]; distance: number; duration: number; isFallback: boolean } {
  const straightMeters = Math.max(50, Math.round(haversineMeters(from, to) * 1.25));
  const estSeconds = Math.max(60, Math.round(straightMeters / FALLBACK_SPEED_MPS[mode]));
  const fallback = {
    path: [from, to],
    distance: straightMeters,
    duration: estSeconds,
    isFallback: true,
  };
  if (!result) return fallback;

  if (mode === 'transit') {
    const plan = result?.plans?.[0];
    if (!plan) return fallback;
    const pts: [number, number][] = [];
    for (const seg of plan.segments || []) {
      const pathArr =
        seg?.transit?.path || seg?.walking?.steps?.flatMap((s: any) => s.path || []) || [];
      for (const pt of pathArr) {
        if (typeof pt?.lng === 'number' && typeof pt?.lat === 'number') {
          pts.push([pt.lng, pt.lat]);
        }
      }
    }
    return {
      path: pts.length >= 2 ? pts : [from, to],
      distance: Number(plan.distance || straightMeters),
      duration: Number(plan.time || estSeconds),
      isFallback: pts.length < 2,
    };
  }

  const route = result?.routes?.[0];
  if (!route) return fallback;
  const pts: [number, number][] = [];
  const stepList = route.steps || route.rides || [];
  for (const step of stepList) {
    for (const pt of step?.path || []) {
      if (typeof pt?.lng === 'number' && typeof pt?.lat === 'number') {
        pts.push([pt.lng, pt.lat]);
      }
    }
  }
  return {
    path: pts.length >= 2 ? pts : [from, to],
    distance: Number(route.distance || straightMeters),
    duration: Number(route.time || estSeconds),
    isFallback: pts.length < 2,
  };
}

function computeSegmentOnce(
  AMap: any,
  mode: Exclude<TravelMode, 'hybrid'>,
  from: [number, number],
  to: [number, number],
  city: string,
): Promise<{
  path: [number, number][];
  distance: number;
  duration: number;
  isFallback: boolean;
  qpsLimited: boolean;
}> {
  const straightMeters = Math.max(50, Math.round(haversineMeters(from, to) * 1.25));
  const estSeconds = Math.max(60, Math.round(straightMeters / FALLBACK_SPEED_MPS[mode]));
  const fallback = {
    path: [from, to],
    distance: straightMeters,
    duration: estSeconds,
    isFallback: true,
    qpsLimited: false,
  };

  return withTimeout(
    new Promise((resolve) => {
      try {
        let planner: any;
        if (mode === 'driving') {
          planner = new AMap.Driving({});
        } else if (mode === 'riding') {
          planner = new AMap.Riding({});
        } else if (mode === 'transit') {
          planner = new AMap.Transfer({ city: city || '全国' });
        } else {
          planner = new AMap.Walking({});
        }
        planner.search(from, to, (status: string, result: any) => {
          if (status === 'complete') {
            const parsed = extractSegmentPath(mode, result, from, to);
            resolve({ ...parsed, qpsLimited: false });
          } else {
            resolve({ ...fallback, qpsLimited: isQpsError(result) });
          }
        });
      } catch {
        resolve(fallback);
      }
    }),
    5000,
    fallback,
  );
}

export async function computeRoute(
  AMap: any,
  mode: TravelMode,
  pois: ResolvedPOI[],
  city: string,
  orderedPoiIds?: string[],
): Promise<RouteMetrics> {
  let requestedStopCount = 0;
  let stops: ResolvedPOI[];

  if (orderedPoiIds && orderedPoiIds.length > 0) {
    requestedStopCount = orderedPoiIds.length;
    const poiMap = new Map(pois.map((p) => [p.id, p]));
    stops = orderedPoiIds
      .map((id) => poiMap.get(id))
      .filter(
        (p): p is ResolvedPOI =>
          Boolean(p && typeof p.lng === 'number' && typeof p.lat === 'number'),
      )
      .slice(0, 12);
  } else {
    stops = pois
      .filter(
        (p) =>
          p.category !== 'hotel' &&
          typeof p.lng === 'number' &&
          typeof p.lat === 'number',
      )
      .sort((a, b) => a.order - b.order)
      .slice(0, 10);
    requestedStopCount = stops.length;
  }

  if (stops.length < 2) {
    return {
      distanceMeters: 0,
      durationSeconds: 0,
      path: [],
      segments: [],
      resolvedStopCount: stops.length,
      requestedStopCount,
    };
  }

  const cacheKey = buildRouteCacheKey(mode, city, stops);
  const cached = routeCache.get(cacheKey);
  if (cached) {
    routeCache.delete(cacheKey);
    routeCache.set(cacheKey, cached);
    return {
      ...cached,
      requestedStopCount,
    };
  }

  // Pace segment routing sequentially to avoid AMap QPS throttling
  const fullPath: [number, number][] = [];
  const segments: SegmentMetric[] = [];
  let distanceMeters = 0;
  let durationSeconds = 0;

  for (let i = 0; i < stops.length - 1; i++) {
    const fromStop = stops[i];
    const toStop = stops[i + 1];
    const from: [number, number] = [fromStop.lng as number, fromStop.lat as number];
    const to: [number, number] = [toStop.lng as number, toStop.lat as number];
    const straight = haversineMeters(from, to);
    const legMode: Exclude<TravelMode, 'hybrid'> =
      mode === 'hybrid' ? chooseHybridLegMode(fromStop, toStop, straight) : mode;

    let seg = await computeSegmentOnce(AMap, legMode, from, to, city);
    if (seg.isFallback && seg.qpsLimited) {
      await sleep(360);
      seg = await computeSegmentOnce(AMap, legMode, from, to, city);
    }

    distanceMeters += seg.distance;
    durationSeconds += seg.duration;
    segments.push({
      fromId: fromStop.id,
      toId: toStop.id,
      fromName: fromStop.name,
      toName: toStop.name,
      distanceMeters: seg.distance,
      durationSeconds: seg.duration,
      isFallback: seg.isFallback,
      legMode,
    });
    for (const pt of seg.path) {
      fullPath.push(pt);
    }
    if (i < stops.length - 2) {
      await sleep(110);
    }
  }

  const result: RouteMetrics = {
    distanceMeters,
    durationSeconds,
    path: fullPath,
    segments,
    resolvedStopCount: stops.length,
    requestedStopCount,
  };

  if (routeCache.size >= MAX_ROUTE_CACHE_SIZE) {
    const oldestKey = routeCache.keys().next().value;
    if (oldestKey) {
      routeCache.delete(oldestKey);
    }
  }
  routeCache.set(cacheKey, result);

  return result;
}
