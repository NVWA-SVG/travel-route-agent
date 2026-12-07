import type {
  ResolvedPOI,
  RouteOption,
  TravelMode,
  TravelPlanResponse,
} from '../types';

const WEB_MODE_MAP: Record<TravelMode, string> = {
  walking: 'walk',
  transit: 'bus',
  driving: 'car',
  riding: 'ride',
  hybrid: 'bus',
};

const SCHEME_MODE_MAP: Record<TravelMode, string> = {
  driving: '0',
  transit: '1',
  walking: '2',
  riding: '3',
  hybrid: '1',
};

function hasCoords(poi: ResolvedPOI | null | undefined): poi is ResolvedPOI & {
  lng: number;
  lat: number;
} {
  return Boolean(poi && typeof poi.lng === 'number' && typeof poi.lat === 'number');
}

function formatPoiParam(poi: ResolvedPOI & { lng: number; lat: number }): string {
  const safeName = poi.name.replace(/[,|]/g, ' ').trim();
  return `${poi.lng},${poi.lat},${encodeURIComponent(safeName)}`;
}

function escapeXml(input: string): string {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildSegmentNavUrl(
  to: ResolvedPOI,
  mode: TravelMode,
  from?: ResolvedPOI | null,
): string {
  const amapMode = WEB_MODE_MAP[mode] || 'walk';
  if (!hasCoords(to)) {
    return `https://uri.amap.com/search?keyword=${encodeURIComponent(to.search_keyword || to.name)}`;
  }
  const fromPart = hasCoords(from) ? formatPoiParam(from) : '';
  const toPart = formatPoiParam(to);
  return `https://uri.amap.com/navigation?from=${fromPart}&to=${toPart}&mode=${amapMode}&src=travel-route-agent&callnative=1`;
}

export function buildFullRouteWebUrl(
  stops: ResolvedPOI[],
  mode: TravelMode,
): string {
  const valid = stops.filter(hasCoords);
  if (valid.length === 0) return 'https://uri.amap.com/';
  if (valid.length === 1) {
    return buildSegmentNavUrl(valid[0], mode, null);
  }
  const amapMode = WEB_MODE_MAP[mode] || 'walk';
  const fromPart = formatPoiParam(valid[0]);
  const toPart = formatPoiParam(valid[valid.length - 1]);
  const viaPart =
    mode === 'driving' && valid.length >= 3
      ? `&via=${formatPoiParam(valid[Math.floor(valid.length / 2)])}`
      : '';
  return `https://uri.amap.com/navigation?from=${fromPart}&to=${toPart}${viaPart}&mode=${amapMode}&src=travel-route-agent&callnative=1`;
}

export function buildAmapAppScheme(
  stops: ResolvedPOI[],
  mode: TravelMode,
  platform: 'android' | 'ios',
): string {
  const valid = stops.filter(hasCoords);
  if (valid.length === 0) {
    return platform === 'ios' ? 'iosamap://' : 'amapuri://';
  }
  const t = SCHEME_MODE_MAP[mode] || '2';
  const start = valid[0];
  const end = valid.length >= 2 ? valid[valid.length - 1] : valid[0];
  const vias = valid.length > 2 ? valid.slice(1, -1) : [];

  const params = new URLSearchParams({
    sourceApplication: 'travel-route-agent',
    dev: '0',
    t,
    dlat: String(end.lat),
    dlon: String(end.lng),
    dname: end.name.replace(/\|/g, ' '),
  });

  if (valid.length >= 2) {
    params.set('slat', String(start.lat));
    params.set('slon', String(start.lng));
    params.set('sname', start.name.replace(/\|/g, ' '));
  }

  if (vias.length > 0) {
    params.set('vian', String(vias.length));
    params.set('vialons', vias.map((v) => String(v.lng)).join('|'));
    params.set('vialats', vias.map((v) => String(v.lat)).join('|'));
    params.set('vianames', vias.map((v) => v.name.replace(/\|/g, ' ')).join('|'));
  }

  const base = platform === 'ios' ? 'iosamap://path' : 'amapuri://route/plan/';
  return `${base}?${params.toString()}`;
}

export function buildGpxXml(
  title: string,
  stops: ResolvedPOI[],
  routePath: [number, number][],
): string {
  const validStops = stops.filter(hasCoords);
  const trackPts =
    routePath.length >= 2
      ? routePath
      : validStops.map((s) => [s.lng, s.lat] as [number, number]);

  const wptsXml = validStops
    .map((s, idx) => {
      const descParts = [
        s.price_text ? `人均 ${s.price_text}` : '',
        s.highlight_tag,
        s.tips,
      ].filter(Boolean);
      return [
        `  <wpt lat="${s.lat}" lon="${s.lng}">`,
        `    <name>${escapeXml(`${idx + 1}. ${s.name}`)}</name>`,
        `    <desc>${escapeXml(descParts.join(' | '))}</desc>`,
        `    <type>${escapeXml(s.category)}</type>`,
        `  </wpt>`,
      ].join('\n');
    })
    .join('\n');

  const trkptsXml = trackPts
    .map(([lng, lat]) => `      <trkpt lat="${lat}" lon="${lng}"></trkpt>`)
    .join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="travel-route-agent" xmlns="http://www.topografix.com/GPX/1/1">',
    '  <metadata>',
    `    <name>${escapeXml(title)}</name>`,
    '  </metadata>',
    wptsXml,
    '  <trk>',
    `    <name>${escapeXml(title)}</name>`,
    '    <trkseg>',
    trkptsXml,
    '    </trkseg>',
    '  </trk>',
    '</gpx>',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildKmlXml(
  title: string,
  stops: ResolvedPOI[],
  routePath: [number, number][],
): string {
  const validStops = stops.filter(hasCoords);
  const trackPts =
    routePath.length >= 2
      ? routePath
      : validStops.map((s) => [s.lng, s.lat] as [number, number]);

  const placemarks = validStops
    .map((s, idx) => {
      const desc = [
        s.price_text ? `人均 ${s.price_text}` : '',
        s.highlight_tag,
        s.reason,
        s.tips ? `贴士: ${s.tips}` : '',
      ]
        .filter(Boolean)
        .join('\n');
      return [
        '    <Placemark>',
        `      <name>${escapeXml(`${idx + 1}. ${s.name}`)}</name>`,
        `      <description>${escapeXml(desc)}</description>`,
        '      <Point>',
        `        <coordinates>${s.lng},${s.lat},0</coordinates>`,
        '      </Point>',
        '    </Placemark>',
      ].join('\n');
    })
    .join('\n');

  const coordLines = trackPts.map(([lng, lat]) => `${lng},${lat},0`).join(' ');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<kml xmlns="http://www.opengis.net/kml/2.2">',
    '  <Document>',
    `    <name>${escapeXml(title)}</name>`,
    placemarks,
    trackPts.length >= 2
      ? [
          '    <Placemark>',
          `      <name>${escapeXml(`${title} 轨迹`)}</name>`,
          '      <LineString>',
          '        <tessellate>1</tessellate>',
          `        <coordinates>${coordLines}</coordinates>`,
          '      </LineString>',
          '    </Placemark>',
        ].join('\n')
      : '',
    '  </Document>',
    '</kml>',
  ]
    .filter(Boolean)
    .join('\n');
}

export function downloadTextFile(
  filename: string,
  content: string,
  mimeType = 'text/plain;charset=utf-8',
): void {
  const safeName = filename.replace(/[\\/:*?"<>|]/g, '_');
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildShareItineraryText(
  plan: TravelPlanResponse,
  activeRoute: RouteOption | null,
  stops: ResolvedPOI[],
  distanceMeters: number,
  durationSeconds: number,
): string {
  const routeTitle = activeRoute ? `${plan.title} · ${activeRoute.name}` : plan.title;
  const kmText = distanceMeters
    ? `全程约 ${distanceMeters >= 1000 ? `${(distanceMeters / 1000).toFixed(1)} 公里` : `${Math.round(distanceMeters)} 米`} · ${Math.max(1, Math.round(durationSeconds / 60))} 分钟`
    : '';

  const lines: string[] = [
    `📍 ${routeTitle}`,
    [activeRoute?.style_tag, activeRoute?.estimated_budget, kmText]
      .filter(Boolean)
      .join(' | '),
    '',
    '【顺路打卡清单】',
  ];

  stops.forEach((s, idx) => {
    const head = `${idx + 1}. ${s.name}${s.price_text ? `（${s.price_text}）` : ''}`;
    lines.push(head);
    if (s.highlight_tag) lines.push(`   亮点：${s.highlight_tag}`);
    if (s.must_try.length > 0) lines.push(`   必点：${s.must_try.join('、')}`);
    if (s.tips) lines.push(`   贴士：${s.tips}`);
    if (s.amapAddress || s.address) lines.push(`   地址：${s.amapAddress || s.address}`);
    lines.push(`   高德导航：${buildSegmentNavUrl(s, plan.travel_mode, null)}`);
  });

  const steps = activeRoute?.steps?.length ? activeRoute.steps : plan.steps;
  if (steps.length > 0) {
    lines.push('', '【游玩顺序指引】');
    steps.forEach((st) => {
      lines.push(`第${st.step}步 ${st.title}：${st.detail}`);
    });
  }

  return lines.join('\n');
}
