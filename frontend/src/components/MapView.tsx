import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { loadAMap } from '../lib/amap';
import type { ResolvedPOI } from '../types';

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface LocateResult {
  pos: [number, number];
  source: 'gps' | 'ip';
  city?: string;
  detail?: string;
}

export interface MapViewHandle {
  fitView: () => void;
  focusPoi: (poi: ResolvedPOI) => void;
  locateMe: () => Promise<LocateResult | null>;
  getCenter: () => [number, number] | null;
}

interface MapViewProps {
  amapJsKey: string;
  amapSecurityCode: string;
  center: [number, number];
  zoom: number;
  pois: ResolvedPOI[];
  routePath: [number, number][];
  activeRoutePoiIds: string[];
  routeColor: string;
  selectedPoiId: string | null;
  onSelectPoi: (poi: ResolvedPOI) => void;
  onMapReady?: (AMap: any) => void;
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildMarkerContent(
  poi: ResolvedPOI,
  isSelected: boolean,
  stopIndex: number,
  routeColor: string,
): string {
  const iconEmoji =
    poi.category === 'food' ? '🍴' : poi.category === 'hotel' ? '🛏️' : '📍';
  const badgeBg =
    poi.category === 'food'
      ? '#f59e0b'
      : poi.category === 'hotel'
        ? '#2563eb'
        : '#ef4444';
  const safeName = escapeHtml(poi.name);
  const safePrice = escapeHtml(poi.price_text || '');
  const safeTag = escapeHtml(poi.highlight_tag || '');
  const inRoute = stopIndex > 0;
  const isClosed = poi.business_status === 'closed_on_day';
  const isFeatured = poi.is_featured || isSelected;
  const closedBadge = isClosed
    ? '<span style="background:#e11d48;color:#fff;font-size:9px;font-weight:700;padding:1px 4px;border-radius:4px;">公休</span>'
    : '';
  const stopBadge = inRoute
    ? `<span style="min-width:17px;height:17px;padding:0 4px;border-radius:999px;background:${routeColor};color:#fff;font-size:10px;font-weight:800;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;">${stopIndex}</span>`
    : `<span style="width:17px;height:17px;border-radius:999px;background:${badgeBg};color:#fff;font-size:10px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;">${iconEmoji}</span>`;
  const opacityStyle = inRoute || isSelected ? 'opacity:1;' : 'opacity:0.86;';

  if (isFeatured && safeTag) {
    return `
      <div class="poi-pill" style="position:relative;display:inline-flex;flex-direction:column;align-items:flex-start;transform:translate(-50%,-100%);cursor:pointer;user-select:none;${opacityStyle}">
        <div style="background:${isSelected ? '#e11d48' : '#fff5f5'};border:1.5px solid #f43f5e;border-radius:14px;padding:6px 10px;box-shadow:0 6px 18px rgba(225,29,72,0.22);display:flex;flex-direction:column;gap:2px;max-width:225px;">
          <div style="display:flex;align-items:center;gap:5px;white-space:nowrap;">
            ${stopBadge}
            <span style="font-size:13px;font-weight:700;color:${isSelected ? '#fff' : '#be123c'};">${safeName}</span>
            ${safePrice ? `<span style="font-size:12px;font-weight:700;color:${isSelected ? '#ffe4e6' : '#e11d48'};">${safePrice}</span>` : ''}
            ${closedBadge}
            <span style="font-size:11px;color:${isSelected ? '#ffe4e6' : '#f43f5e'};">&gt;</span>
          </div>
          <div style="font-size:11px;font-weight:600;color:${isSelected ? '#fff1f2' : '#e11d48'};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:190px;padding-left:2px;">
            ${safeTag}
          </div>
        </div>
        <div style="width:10px;height:10px;border-radius:999px;background:${inRoute ? routeColor : '#e11d48'};border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35);margin:-2px auto 0;"></div>
      </div>
    `;
  }

  return `
    <div class="poi-pill" style="position:relative;display:inline-flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);cursor:pointer;user-select:none;${opacityStyle}">
      <div style="background:#ffffff;border:${isClosed ? '1.5px solid #e11d48' : inRoute ? `1.5px solid ${routeColor}` : '1px solid #e2e8f0'};border-radius:999px;padding:4px 9px;box-shadow:0 4px 12px rgba(15,23,42,0.16);display:inline-flex;align-items:center;gap:5px;white-space:nowrap;">
        ${stopBadge}
        <span style="font-size:12px;font-weight:700;color:#0f172a;">${safeName}</span>
        ${safePrice ? `<span style="font-size:11px;font-weight:700;color:#334155;">${safePrice}</span>` : ''}
        ${closedBadge}
        <span style="font-size:11px;color:#94a3b8;">&gt;</span>
      </div>
      <div style="width:9px;height:9px;border-radius:999px;background:${inRoute ? routeColor : '#94a3b8'};border:2px solid #fff;box-shadow:0 2px 5px rgba(0,0,0,0.3);margin-top:2px;"></div>
    </div>
  `;
}

export const MapView = forwardRef<MapViewHandle, MapViewProps>(function MapView(
  {
    amapJsKey,
    amapSecurityCode,
    center,
    zoom,
    pois,
    routePath,
    activeRoutePoiIds,
    routeColor,
    selectedPoiId,
    onSelectPoi,
    onMapReady,
  },
  ref,
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const amapClassRef = useRef<any>(null);
  const markersRef = useRef<any[]>([]);
  const polylineRef = useRef<any[]>([]);
  const userMarkerRef = useRef<any>(null);
  const onSelectRef = useRef(onSelectPoi);
  onSelectRef.current = onSelectPoi;

  const [mapError, setMapError] = useState<string | null>(null);
  const [mapLoaded, setMapLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    if (!amapJsKey || !containerRef.current) return;

    loadAMap(amapJsKey, amapSecurityCode)
      .then((AMap) => {
        if (!active || !containerRef.current) return;
        amapClassRef.current = AMap;

        if (!mapRef.current) {
          const map = new AMap.Map(containerRef.current, {
            zoom: zoom || 15,
            center,
            viewMode: '2D',
            mapStyle: 'amap://styles/normal',
          });
          map.addControl(new AMap.Scale({ position: 'LB' }));
          mapRef.current = map;
        }
        setMapLoaded(true);
        setMapError(null);
        onMapReady?.(AMap);
      })
      .catch((err) => {
        if (!active) return;
        setMapError(err?.message || '高德地图加载失败，请检查网络与 Key 配置');
      });

    return () => {
      active = false;
    };
  }, [amapJsKey, amapSecurityCode]);

  // Destroy map on unmount
  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.destroy();
        mapRef.current = null;
      }
    };
  }, []);

  // Re-center when plan center changes explicitly
  useEffect(() => {
    if (!mapRef.current || !center?.length) return;
    mapRef.current.setZoomAndCenter(zoom || 15, center, false, 300);
  }, [center[0], center[1], zoom]);

  // Render route polylines
  useEffect(() => {
    const map = mapRef.current;
    const AMap = amapClassRef.current;
    if (!map || !AMap || !mapLoaded) return;

    if (polylineRef.current.length > 0) {
      map.remove(polylineRef.current);
      polylineRef.current = [];
    }

    if (routePath.length >= 2) {
      const outer = new AMap.Polyline({
        path: routePath,
        strokeColor: '#ffffff',
        strokeWeight: 9,
        strokeOpacity: 0.9,
        lineJoin: 'round',
        lineCap: 'round',
        zIndex: 40,
      });
      const inner = new AMap.Polyline({
        path: routePath,
        strokeColor: routeColor || '#0ea5e9',
        strokeWeight: 5.5,
        strokeOpacity: 0.95,
        showDir: true,
        lineJoin: 'round',
        lineCap: 'round',
        zIndex: 45,
      });
      map.add([outer, inner]);
      polylineRef.current = [outer, inner];
    }
  }, [routePath, routeColor, mapLoaded]);

  // Render POI markers
  useEffect(() => {
    const map = mapRef.current;
    const AMap = amapClassRef.current;
    if (!map || !AMap || !mapLoaded) return;

    if (markersRef.current.length > 0) {
      map.remove(markersRef.current);
      markersRef.current = [];
    }

    const validPois = pois.filter(
      (p) => typeof p.lng === 'number' && typeof p.lat === 'number',
    );
    const stopIndexMap = new Map<string, number>();
    activeRoutePoiIds.forEach((id, idx) => stopIndexMap.set(id, idx + 1));

    const newMarkers = validPois.map((poi) => {
      const isSelected = poi.id === selectedPoiId;
      const stopIndex = stopIndexMap.get(poi.id) || 0;
      const marker = new AMap.Marker({
        position: [poi.lng as number, poi.lat as number],
        content: buildMarkerContent(poi, isSelected, stopIndex, routeColor || '#0ea5e9'),
        offset: new AMap.Pixel(0, 0),
        zIndex: isSelected ? 170 : stopIndex > 0 ? 150 : poi.is_featured ? 130 : 100,
      });
      marker.on('click', () => onSelectRef.current(poi));
      return marker;
    });

    if (newMarkers.length > 0) {
      map.add(newMarkers);
      markersRef.current = newMarkers;
    }
  }, [pois, selectedPoiId, activeRoutePoiIds, routeColor, mapLoaded]);

  useImperativeHandle(
    ref,
    () => ({
      fitView: () => {
        const map = mapRef.current;
        if (!map) return;
        const overlays = [...markersRef.current, ...polylineRef.current];
        if (overlays.length > 0) {
          map.setFitView(overlays, false, [110, 90, 140, 90]);
        } else {
          map.setZoomAndCenter(zoom || 15, center);
        }
      },
      focusPoi: (poi: ResolvedPOI) => {
        const map = mapRef.current;
        if (!map || typeof poi.lng !== 'number' || typeof poi.lat !== 'number') return;
        map.setZoomAndCenter(17, [poi.lng, poi.lat], false, 280);
      },
      locateMe: () => {
        const map = mapRef.current;
        const AMap = amapClassRef.current;
        if (!map || !AMap) return Promise.resolve(null);

        const placeUserDot = (pos: [number, number], targetZoom: number) => {
          if (userMarkerRef.current) {
            map.remove(userMarkerRef.current);
          }
          const dot = new AMap.Marker({
            position: pos,
            content:
              '<div style="width:18px;height:18px;border-radius:999px;background:#2563eb;border:3px solid #fff;box-shadow:0 0 0 6px rgba(37,99,235,0.25);"></div>',
            offset: new AMap.Pixel(-9, -9),
            zIndex: 200,
          });
          map.add(dot);
          userMarkerRef.current = dot;
          map.setZoomAndCenter(targetZoom, pos);
        };

        return new Promise<LocateResult | null>((resolve) => {
          let settled = false;
          const finish = (val: LocateResult | null) => {
            if (!settled) {
              settled = true;
              resolve(val);
            }
          };

          const fallbackCitySearch = (reason?: string) => {
            try {
              const citySearch = new AMap.CitySearch();
              citySearch.getLocalCity((s2: string, r2: any) => {
                if (s2 === 'complete' && r2?.bounds) {
                  const centerPt = r2.bounds.getCenter();
                  if (centerPt && typeof centerPt.lng === 'number' && typeof centerPt.lat === 'number') {
                    const pos: [number, number] = [centerPt.lng, centerPt.lat];
                    placeUserDot(pos, 13);
                    finish({
                      pos,
                      source: 'ip',
                      city: r2.city || r2.province,
                      detail: reason,
                    });
                    return;
                  }
                }
                finish(null);
              });
            } catch {
              finish(null);
            }
          };

          const geo = new AMap.Geolocation({
            enableHighAccuracy: false,
            timeout: 5000,
            showButton: false,
            showMarker: false,
            panToLocation: false,
            zoomToAccuracy: false,
            getCityWhenFail: true,
          });

          geo.getCurrentPosition((status: string, result: any) => {
            if (status === 'complete' && result?.position) {
              const pos: [number, number] = [result.position.lng, result.position.lat];
              placeUserDot(pos, 16);
              finish({
                pos,
                source: 'gps',
                city: result?.addressComponent?.city || result?.city,
              });
              return;
            }

            const errMsg = result?.message ? String(result.message) : undefined;
            try {
              geo.getCityInfo((cityStatus: string, cityResult: any) => {
                if (
                  cityStatus === 'complete' &&
                  Array.isArray(cityResult?.center) &&
                  cityResult.center.length === 2
                ) {
                  const pos: [number, number] = [
                    Number(cityResult.center[0]),
                    Number(cityResult.center[1]),
                  ];
                  placeUserDot(pos, 13);
                  finish({
                    pos,
                    source: 'ip',
                    city: cityResult.city || cityResult.province,
                    detail: errMsg,
                  });
                  return;
                }
                fallbackCitySearch(errMsg);
              });
            } catch {
              fallbackCitySearch(errMsg);
            }
          });
        });
      },
      getCenter: () => {
        const map = mapRef.current;
        if (!map) return null;
        const c = map.getCenter();
        return c ? [Number(c.lng), Number(c.lat)] : null;
      },
    }),
    [center, zoom],
  );

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />
      {mapError && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-100/90 p-6">
          <div className="max-w-md rounded-2xl bg-white p-5 text-center shadow-lg">
            <p className="text-base font-semibold text-rose-600">地图初始化异常</p>
            <p className="mt-2 text-sm text-slate-600">{mapError}</p>
          </div>
        </div>
      )}
    </div>
  );
});
