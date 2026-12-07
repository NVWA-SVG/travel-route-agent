import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Navigation,
  QrCode,
  Route,
  Share2,
  Smartphone,
  X,
} from 'lucide-react';
import {
  buildAmapAppScheme,
  buildFullRouteWebUrl,
  buildGpxXml,
  buildKmlXml,
  buildSegmentNavUrl,
  buildShareItineraryText,
  downloadTextFile,
} from '../lib/navigation';
import { MODE_LABELS } from '../lib/routeEvaluator';
import type {
  ResolvedPOI,
  RouteOption,
  SegmentMetric,
  TravelMode,
  TravelPlanResponse,
} from '../types';

interface NavSyncModalProps {
  open: boolean;
  onClose: () => void;
  plan: TravelPlanResponse | null;
  activeRoute: RouteOption | null;
  travelMode: TravelMode;
  stops: ResolvedPOI[];
  segments?: SegmentMetric[];
  routePath: [number, number][];
  distanceMeters: number;
  durationSeconds: number;
}

type QrPreset = 'web_full' | 'android_scheme' | 'ios_scheme' | 'custom_leg';

export function NavSyncModal({
  open,
  onClose,
  plan,
  activeRoute,
  travelMode,
  stops,
  segments = [],
  routePath,
  distanceMeters,
  durationSeconds,
}: NavSyncModalProps) {
  const [tab, setTab] = useState<'nav' | 'export'>('nav');
  const [qrPreset, setQrPreset] = useState<QrPreset>('web_full');
  const [customLegUrl, setCustomLegUrl] = useState('');
  const [customLegLabel, setCustomLegLabel] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copied, setCopied] = useState(false);

  const validStops = useMemo(
    () => stops.filter((s) => typeof s.lng === 'number' && typeof s.lat === 'number'),
    [stops],
  );

  const routeTitle = useMemo(() => {
    if (!plan) return '出行路线';
    return activeRoute ? `${plan.title}-${activeRoute.name}` : plan.title;
  }, [plan, activeRoute]);

  const activeQrTarget = useMemo(() => {
    if (!plan) return { url: '', label: '' };
    if (qrPreset === 'custom_leg' && customLegUrl) {
      return { url: customLegUrl, label: customLegLabel };
    }
    if (qrPreset === 'android_scheme') {
      return {
        url: buildAmapAppScheme(validStops, travelMode, 'android'),
        label: 'Android 高德 APP 多途经点直达',
      };
    }
    if (qrPreset === 'ios_scheme') {
      return {
        url: buildAmapAppScheme(validStops, travelMode, 'ios'),
        label: 'iOS 高德 APP 多途经点直达',
      };
    }
    return {
      url: buildFullRouteWebUrl(validStops, travelMode),
      label: '整条路线起点→终点（高德 H5 / 唤起 APP）',
    };
  }, [plan, qrPreset, customLegUrl, customLegLabel, validStops, travelMode]);

  useEffect(() => {
    if (!open || !activeQrTarget.url) return;
    let active = true;
    QRCode.toDataURL(activeQrTarget.url, {
      width: 210,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((dataUrl) => {
        if (active) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [open, activeQrTarget.url]);

  const shareText = useMemo(() => {
    if (!plan) return '';
    return buildShareItineraryText(
      plan,
      activeRoute,
      validStops,
      distanceMeters,
      durationSeconds,
    );
  }, [plan, activeRoute, validStops, distanceMeters, durationSeconds]);

  if (!open || !plan) return null;

  const handleCopyShare = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadGpx = () => {
    const xml = buildGpxXml(routeTitle, validStops, routePath);
    downloadTextFile(`${routeTitle}.gpx`, xml, 'application/gpx+xml;charset=utf-8');
  };

  const handleDownloadKml = () => {
    const xml = buildKmlXml(routeTitle, validStops, routePath);
    downloadTextFile(
      `${routeTitle}.kml`,
      xml,
      'application/vnd.google-earth.kml+xml;charset=utf-8',
    );
  };

  return (
    <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-200">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-600 text-white">
              <Navigation className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-slate-900">同步路线到高德导航</h2>
              <p className="text-[11px] text-slate-500">
                {routeTitle} · 共 {validStops.length} 个已定位站点
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-2.5">
          <button
            type="button"
            onClick={() => setTab('nav')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
              tab === 'nav'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
            }`}
          >
            <Smartphone className="h-3.5 w-3.5" />
            <span>手机扫码 &amp; 分段导航</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('export')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
              tab === 'export'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
            }`}
          >
            <Share2 className="h-3.5 w-3.5" />
            <span>导出 GPX / KML &amp; 分享清单</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {tab === 'nav' && (
            <div className="grid gap-5 md:grid-cols-[230px_1fr]">
              {/* Left: QR Code card */}
              <div className="flex flex-col items-center rounded-2xl border border-slate-200/80 bg-slate-50/80 p-3.5 text-center">
                <div className="flex items-center gap-1 text-xs font-bold text-slate-800">
                  <QrCode className="h-3.5 w-3.5 text-sky-600" />
                  <span>手机扫码直达高德</span>
                </div>
                <div className="mt-2.5 flex h-48 w-48 items-center justify-center rounded-xl bg-white p-2 shadow-xs ring-1 ring-slate-200/80">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="高德导航二维码"
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <span className="text-xs text-slate-400">暂无有效坐标</span>
                  )}
                </div>
                <p className="mt-2 line-clamp-2 text-[11px] font-medium text-sky-700">
                  {activeQrTarget.label}
                </p>

                <div className="mt-2.5 grid w-full gap-1">
                  <button
                    type="button"
                    onClick={() => setQrPreset('web_full')}
                    className={`rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                      qrPreset === 'web_full'
                        ? 'bg-sky-600 text-white'
                        : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    整条路线 (通用网页/APP)
                  </button>
                  <button
                    type="button"
                    onClick={() => setQrPreset('android_scheme')}
                    className={`rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                      qrPreset === 'android_scheme'
                        ? 'bg-sky-600 text-white'
                        : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    多途经点 (Android 高德)
                  </button>
                  <button
                    type="button"
                    onClick={() => setQrPreset('ios_scheme')}
                    className={`rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                      qrPreset === 'ios_scheme'
                        ? 'bg-sky-600 text-white'
                        : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    多途经点 (iOS 高德)
                  </button>
                </div>
              </div>

              {/* Right: Per-leg navigation list */}
              <div className="space-y-3">
                <div className="rounded-xl bg-amber-50/90 px-3 py-2 text-[11px] leading-relaxed text-amber-900 ring-1 ring-amber-200/70">
                  高德网页端对步行/公交暂不支持多途经点；建议出门后使用下方{' '}
                  <strong>「逐站分段接力导航」</strong>，或直接用手机高德/浏览器扫描右侧任意分段二维码。
                </div>

                {validStops.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-400">
                    当前路线尚未获取到有效高德坐标，请稍候定位完成。
                  </p>
                ) : (
                  <div className="space-y-2">
                    {validStops.map((stop, idx) => {
                      const prevStop = idx === 0 ? null : validStops[idx - 1];
                      const matchingSeg = prevStop
                        ? segments.find(
                            (seg) => seg.fromId === prevStop.id && seg.toId === stop.id,
                          )
                        : undefined;
                      const legMode = matchingSeg?.legMode || travelMode;
                      const segUrl = buildSegmentNavUrl(stop, legMode, prevStop);
                      const directUrl = buildSegmentNavUrl(stop, legMode, null);
                      const legTitle = prevStop
                        ? `第 ${idx}→${idx + 1} 站：${prevStop.name} → ${stop.name}`
                        : `起点→第 1 站：当前位置 → ${stop.name}`;

                      return (
                        <div
                          key={stop.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/60 px-3 py-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-600 text-[10px] font-bold text-white">
                                {idx + 1}
                              </span>
                              <span className="truncate text-xs font-bold text-slate-900">
                                {prevStop ? `${prevStop.name} → ${stop.name}` : `当前位置 → ${stop.name}`}
                              </span>
                              {travelMode === 'hybrid' && matchingSeg?.legMode && (
                                <span className="shrink-0 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700">
                                  {MODE_LABELS[matchingSeg.legMode]}
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 truncate pl-6 text-[10px] text-slate-500">
                              {stop.amapAddress || stop.address || stop.highlight_tag}
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setCustomLegUrl(segUrl);
                                setCustomLegLabel(legTitle);
                                setQrPreset('custom_leg');
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100"
                              title="生成本段专属二维码"
                            >
                              <QrCode className="h-3 w-3 text-sky-600" />
                              <span>扫码</span>
                            </button>
                            {prevStop && (
                              <a
                                href={directUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100"
                                title="从我当前位置直接导航到该站"
                              >
                                <span>定位直达</span>
                              </a>
                            )}
                            <a
                              href={segUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-sky-700"
                            >
                              <span>高德导航</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'export' && (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={handleDownloadGpx}
                  disabled={validStops.length === 0}
                  className="flex items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-left transition hover:border-sky-300 hover:bg-sky-50/50 disabled:opacity-50"
                >
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                      <Route className="h-4 w-4 text-sky-600" />
                      <span>导出 .GPX 轨迹文件</span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">
                      含完整路网折线与 {validStops.length} 个航点，可导入高德路书 / 两步路
                    </p>
                  </div>
                  <Download className="h-4 w-4 shrink-0 text-sky-600" />
                </button>

                <button
                  type="button"
                  onClick={handleDownloadKml}
                  disabled={validStops.length === 0}
                  className="flex items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-left transition hover:border-emerald-300 hover:bg-emerald-50/50 disabled:opacity-50"
                >
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                      <Route className="h-4 w-4 text-emerald-600" />
                      <span>导出 .KML 路线文件</span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">
                      包含点位详情与路线轨迹，通用导入各类地图工具
                    </p>
                  </div>
                  <Download className="h-4 w-4 shrink-0 text-emerald-600" />
                </button>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">
                    微信行程单（含每站人均、避雷与直达导航链接）
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyShare}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      copied
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-900 text-white hover:bg-slate-800'
                    }`}
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copied ? '已复制' : '一键复制发送给手机'}</span>
                  </button>
                </div>
                <pre className="max-h-56 overflow-y-auto rounded-xl bg-white p-3 text-[11px] leading-relaxed whitespace-pre-wrap text-slate-700 ring-1 ring-slate-200/70">
                  {shareText}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
