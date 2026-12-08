import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FilterCategory } from '../components/FloatingControls';
import { computeRoute, resolvePOIs, searchNearby } from '../lib/amap';
import {
  deleteHistoryPlan,
  deleteImportedNote,
  fetchConfig,
  fetchDemoPlan,
  fetchHistory,
  fetchHistoryPlan,
  fetchImportedNotes,
  generatePlanStream,
  refinePlan,
  replanCustomRoute,
} from '../lib/api';
import { evaluateRoute } from '../lib/routeEvaluator';
import type {
  ClientConfig,
  HistorySummary,
  ImportedNoteItem,
  ResearchMode,
  ResolvedPOI,
  RouteMetrics,
  RouteOption,
  ToolTrace,
  TravelMode,
  TravelPlanResponse,
} from '../types';

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface PlanSubmitParams {
  query: string;
  city: string;
  travel_mode: TravelMode;
  travel_modes: TravelMode[];
  research_mode: ResearchMode;
  pasted_notes: string;
  travel_weekday: number;
  days: number;
}

const EMPTY_METRICS: RouteMetrics = {
  distanceMeters: 0,
  durationSeconds: 0,
  path: [],
  segments: [],
  resolvedStopCount: 0,
  requestedStopCount: 0,
};

export function useTravelPlan(fitView: () => void) {
  const amapClassRef = useRef<any>(null);
  const fitViewRef = useRef(fitView);
  useEffect(() => {
    fitViewRef.current = fitView;
  }, [fitView]);

  const [config, setConfig] = useState<ClientConfig | null>(null);
  const [plan, setPlan] = useState<TravelPlanResponse | null>(null);
  const [resolvedPois, setResolvedPois] = useState<ResolvedPOI[]>([]);
  const [routeMetrics, setRouteMetrics] = useState<RouteMetrics>(EMPTY_METRICS);

  const [activeRouteId, setActiveRouteId] = useState<string>('route-1');
  const [activeDay, setActiveDay] = useState<number>(0); // 0 = all days, 1..N = Day N
  const [activeTravelMode, setActiveTravelMode] = useState<TravelMode>('walking');
  const [routingLoading, setRoutingLoading] = useState(false);

  const [customRoutePoiIds, setCustomRoutePoiIds] = useState<string[]>([]);
  const [customReplanResult, setCustomReplanResult] = useState<RouteOption | null>(null);
  const [replanning, setReplanning] = useState(false);
  const [refining, setRefining] = useState(false);
  const [refineReply, setRefineReply] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [loadingHint, setLoadingHint] = useState('');
  const [liveTraces, setLiveTraces] = useState<ToolTrace[]>([]);
  const [historyList, setHistoryList] = useState<HistorySummary[]>([]);
  const [importedNotes, setImportedNotes] = useState<ImportedNoteItem[]>([]);
  const [nearbyLoading, setNearbyLoading] = useState(false);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);

  const presetRoutes = useMemo(() => plan?.routes || [], [plan]);
  const isCustomMode = activeRouteId === 'route-custom';

  const activePresetRoute = useMemo(
    () => presetRoutes.find((r) => r.id === activeRouteId) || presetRoutes[0] || null,
    [presetRoutes, activeRouteId],
  );

  const activeRoute: RouteOption | null = useMemo(() => {
    if (isCustomMode) {
      if (customReplanResult) return customReplanResult;
      return {
        id: 'route-custom',
        name: `自选路线 (${customRoutePoiIds.length}站)`,
        style_tag: '自选定制',
        description: '你自由勾选的站点组合，可点击「AI重排顺序」自动优化动线。',
        color: '#8b5cf6',
        estimated_budget: '',
        poi_ids: customRoutePoiIds,
        guide_summary: `当前已自选 ${customRoutePoiIds.length} 个站点；点击顶部或抽屉里的「AI重排顺序」即可生成专属顺路指引。`,
        steps: [],
      };
    }
    return activePresetRoute;
  }, [isCustomMode, customReplanResult, customRoutePoiIds, activePresetRoute]);

  const availableDays = useMemo(() => {
    if (isCustomMode || !activePresetRoute?.day_poi_ids) return [];
    return Object.keys(activePresetRoute.day_poi_ids)
      .map((k) => Number(k))
      .filter((n) => Number.isFinite(n) && n > 0 && (activePresetRoute.day_poi_ids?.[String(n)]?.length || 0) > 0)
      .sort((a, b) => a - b);
  }, [isCustomMode, activePresetRoute]);

  const activeRoutePoiIds = useMemo(() => {
    if (isCustomMode) return customRoutePoiIds;
    if (!activePresetRoute) return [];
    if (activeDay > 0 && activePresetRoute.day_poi_ids?.[String(activeDay)]?.length) {
      return activePresetRoute.day_poi_ids[String(activeDay)];
    }
    return activePresetRoute.poi_ids || [];
  }, [isCustomMode, customRoutePoiIds, activePresetRoute, activeDay]);

  const activeRouteColor = isCustomMode
    ? '#8b5cf6'
    : activePresetRoute?.color || '#0ea5e9';

  const orderedActiveStops = useMemo(() => {
    const poiMap = new Map(resolvedPois.map((p) => [p.id, p]));
    return activeRoutePoiIds
      .map((id) => poiMap.get(id))
      .filter((p): p is ResolvedPOI => Boolean(p));
  }, [resolvedPois, activeRoutePoiIds]);

  const routeEvaluation = useMemo(
    () => evaluateRoute(activeTravelMode, orderedActiveStops, routeMetrics),
    [activeTravelMode, orderedActiveStops, routeMetrics],
  );

  const applyPlanState = useCallback((nextPlan: TravelPlanResponse, preserveSelection = false) => {
    const firstId = preserveSelection
      ? nextPlan.active_route_id || nextPlan.routes?.[0]?.id || 'route-1'
      : nextPlan.active_route_id || nextPlan.routes?.[0]?.id || 'route-1';
    const defaultRoute =
      nextPlan.routes?.find((r) => r.id === firstId) || nextPlan.routes?.[0];
    setPlan(nextPlan);
    setActiveRouteId(firstId);
    setActiveDay(0);
    setActiveTravelMode(
      defaultRoute?.recommended_mode ||
        nextPlan.travel_mode ||
        nextPlan.travel_modes?.[0] ||
        'walking',
    );
    if (!preserveSelection) {
      setCustomRoutePoiIds([]);
      setCustomReplanResult(null);
      setRefineReply(null);
    }
  }, []);

  const hydratePOIsOnMap = useCallback(
    async (nextPlan: TravelPlanResponse, AMapInstance?: any) => {
      const AMap = AMapInstance || amapClassRef.current;
      if (!AMap) {
        setResolvedPois(
          nextPlan.pois.map((p) => ({
            ...p,
            verified: typeof p.lng === 'number' && typeof p.lat === 'number',
          })),
        );
        return;
      }

      const verified = await resolvePOIs(AMap, nextPlan.city, nextPlan.pois);
      setResolvedPois(verified);
      window.setTimeout(() => {
        fitViewRef.current();
      }, 180);
    },
    [],
  );

  // Recompute AMap polyline whenever resolvedPois, activeTravelMode, or activeRoutePoiIds changes
  useEffect(() => {
    const AMap = amapClassRef.current;
    if (!AMap || !plan || resolvedPois.length === 0) return;

    let cancelled = false;
    setRoutingLoading(true);
    computeRoute(AMap, activeTravelMode, resolvedPois, plan.city, activeRoutePoiIds).then(
      (metrics) => {
        if (cancelled) return;
        setRouteMetrics(metrics);
        setRoutingLoading(false);
        window.setTimeout(() => {
          fitViewRef.current();
        }, 120);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [plan, resolvedPois, activeTravelMode, activeRoutePoiIds]);

  // Initial load: config + demo plan + history + imported notes
  useEffect(() => {
    let active = true;
    Promise.all([
      fetchConfig(),
      fetchDemoPlan(),
      fetchHistory().catch(() => []),
      fetchImportedNotes().catch(() => []),
    ])
      .then(([cfg, demo, history, notes]) => {
        if (!active) return;
        setConfig(cfg);
        setHistoryList(history);
        setImportedNotes(notes);
        applyPlanState(demo);
        setResolvedPois(
          demo.pois.map((p) => ({
            ...p,
            verified: typeof p.lng === 'number' && typeof p.lat === 'number',
          })),
        );
      })
      .catch((err) => {
        if (!active) return;
        setBannerMsg(err?.message || '无法连接后端服务，请确认 FastAPI 服务已启动。');
      });
    return () => {
      active = false;
    };
  }, [applyPlanState]);

  const handleMapReady = useCallback(
    (AMap: any) => {
      amapClassRef.current = AMap;
      if (plan) {
        hydratePOIsOnMap(plan, AMap);
      }
    },
    [plan, hydratePOIsOnMap],
  );

  const handleLoadDemo = useCallback(
    async (weekday?: number) => {
      setLoading(true);
      setLoadingHint('加载香港多路线示例...');
      setLiveTraces([]);
      setBannerMsg(null);
      try {
        const demo = await fetchDemoPlan(weekday);
        applyPlanState(demo);
        await hydratePOIsOnMap(demo);
      } catch (err: any) {
        setBannerMsg(err?.message || '加载示例失败');
      } finally {
        setLoading(false);
        setLoadingHint('');
      }
    },
    [applyPlanState, hydratePOIsOnMap],
  );

  const handlePlan = useCallback(
    async (params: PlanSubmitParams) => {
      setLoading(true);
      setBannerMsg(null);
      setLiveTraces([]);
      setRefineReply(null);
      setLoadingHint(
        params.research_mode === 'deep_browser'
          ? '第 1/5 步 · 正在启动 Browser 深度调研...'
          : params.research_mode === 'web_search'
            ? '第 1/5 步 · 正在解析出行意图...'
            : '正在启动多阶段路线规划...',
      );

      try {
        const nextPlan = await generatePlanStream(
          {
            ...params,
            use_cache: true,
          },
          (event) => {
            if (event.type === 'stage') {
              setLiveTraces((prev) => [...prev, event.trace]);
              setLoadingHint(
                `已完成 ${event.step}/${event.total} · ${event.trace.title}`,
              );
            }
          },
        );
        applyPlanState(nextPlan);
        const closedCount = nextPlan.pois.filter(
          (p) => p.business_status === 'closed_on_day',
        ).length;
        if (nextPlan.warnings.length > 0) {
          setBannerMsg(nextPlan.warnings[0]);
        } else if (closedCount > 0) {
          setBannerMsg(
            `注意：候选点位中有 ${closedCount} 家门店在所选出行日可能公休，已在地图气泡标红提示！`,
          );
        }
        setLoadingHint('正在高德地图定位全部候选点位...');
        await hydratePOIsOnMap(nextPlan);
        fetchHistory()
          .then((list) => setHistoryList(list))
          .catch(() => null);
      } catch (err: any) {
        setBannerMsg(err?.message || '规划失败，请检查配置后重试。');
      } finally {
        setLoading(false);
        setLoadingHint('');
      }
    },
    [applyPlanState, hydratePOIsOnMap],
  );

  const handleRefine = useCallback(
    async (instruction: string) => {
      if (!plan || !instruction.trim() || refining) return;
      setRefining(true);
      setBannerMsg(null);
      try {
        const targetRouteId = isCustomMode
          ? presetRoutes[0]?.id || 'route-1'
          : activeRouteId;
        const res = await refinePlan({
          plan,
          instruction: instruction.trim(),
          active_route_id: targetRouteId,
          travel_mode: activeTravelMode,
        });
        setPlan(res.plan);
        setActiveRouteId(targetRouteId);
        setActiveDay(0);
        setRefineReply(res.reply);
        await hydratePOIsOnMap(res.plan);
        fetchHistory()
          .then((list) => setHistoryList(list))
          .catch(() => null);
      } catch (err: any) {
        setBannerMsg(err?.message || '路线微调失败');
      } finally {
        setRefining(false);
      }
    },
    [plan, refining, isCustomMode, presetRoutes, activeRouteId, activeTravelMode, hydratePOIsOnMap],
  );

  const handleLoadHistory = useCallback(
    async (planId: string) => {
      setLoading(true);
      setLoadingHint('正在恢复历史行程...');
      setBannerMsg(null);
      try {
        const savedPlan = await fetchHistoryPlan(planId);
        applyPlanState(savedPlan);
        await hydratePOIsOnMap(savedPlan);
      } catch (err: any) {
        setBannerMsg(err?.message || '读取历史行程失败');
      } finally {
        setLoading(false);
        setLoadingHint('');
      }
    },
    [applyPlanState, hydratePOIsOnMap],
  );

  const handleDeleteHistory = useCallback(async (planId: string) => {
    try {
      await deleteHistoryPlan(planId);
      setHistoryList((prev) => prev.filter((item) => item.id !== planId));
    } catch (err: any) {
      setBannerMsg(err?.message || '删除历史行程失败');
    }
  }, []);

  const handleRefreshNotes = useCallback(async () => {
    try {
      const notes = await fetchImportedNotes();
      setImportedNotes(notes);
    } catch {
      // ignore network glitches
    }
  }, []);

  const handleDeleteNote = useCallback(async (noteId: string) => {
    try {
      await deleteImportedNote(noteId);
      setImportedNotes((prev) => prev.filter((item) => item.id !== noteId));
    } catch (err: any) {
      setBannerMsg(err?.message || '删除剪藏笔记失败');
    }
  }, []);

  const handleToggleRoutePoi = useCallback(
    (poiId: string) => {
      const baseIds = isCustomMode
        ? customRoutePoiIds
        : activePresetRoute?.poi_ids || [];
      const nextIds = baseIds.includes(poiId)
        ? baseIds.filter((id) => id !== poiId)
        : [...baseIds, poiId];
      setCustomRoutePoiIds(nextIds);
      setCustomReplanResult(null);
      setActiveRouteId('route-custom');
      setActiveDay(0);
    },
    [isCustomMode, customRoutePoiIds, activePresetRoute],
  );

  const handleReplanCustom = useCallback(async (): Promise<boolean> => {
    if (!plan || customRoutePoiIds.length < 2) return false;
    const poiMap = new Map(resolvedPois.map((p) => [p.id, p]));
    const selectedPois = customRoutePoiIds
      .map((id) => poiMap.get(id))
      .filter((p): p is ResolvedPOI => Boolean(p));
    if (selectedPois.length < 2) return false;

    setReplanning(true);
    setBannerMsg(null);
    try {
      const res = await replanCustomRoute({
        city: plan.city,
        query: plan.title,
        travel_mode: activeTravelMode,
        selected_pois: selectedPois,
      });
      setCustomReplanResult(res.route);
      setCustomRoutePoiIds(res.route.poi_ids);
      setActiveRouteId('route-custom');
      setActiveDay(0);
      setPlan((prev) =>
        prev
          ? {
              ...prev,
              tool_traces: [...(prev.tool_traces || []), res.tool_trace],
            }
          : prev,
      );
      return true;
    } catch (err: any) {
      setBannerMsg(err?.message || '自选路线重排失败');
      return false;
    } finally {
      setReplanning(false);
    }
  }, [plan, customRoutePoiIds, resolvedPois, activeTravelMode]);

  const handleResetCustom = useCallback(() => {
    const fallbackId = presetRoutes[0]?.id || 'route-1';
    setActiveRouteId(fallbackId);
    setActiveDay(0);
    setCustomReplanResult(null);
  }, [presetRoutes]);

  const handleSelectRoute = useCallback(
    (rid: string) => {
      setActiveRouteId(rid);
      setActiveDay(0);
      if ((plan?.travel_modes?.length ?? 0) > 1) {
        const target = presetRoutes.find((r) => r.id === rid);
        if (target?.recommended_mode) {
          setActiveTravelMode(target.recommended_mode);
        }
      }
    },
    [plan?.travel_modes, presetRoutes],
  );

  const handleSearchNearby = useCallback(
    async (activeCategory: FilterCategory, currentCenter: [number, number] | null) => {
      const AMap = amapClassRef.current;
      const center = currentCenter || plan?.center;
      if (!AMap || !center) return;
      const cat = activeCategory === 'all' ? 'food' : activeCategory;
      setNearbyLoading(true);
      try {
        const extras = await searchNearby(AMap, center, cat, plan?.city || '');
        if (extras.length === 0) {
          setBannerMsg('当前中心附近暂未检索到更多高分补充点位。');
        } else {
          setResolvedPois((prev) => {
            const existingIds = new Set(prev.map((p) => p.id));
            const merged = [...prev];
            for (const item of extras) {
              if (!existingIds.has(item.id)) {
                merged.push(item);
              }
            }
            return merged;
          });
        }
      } finally {
        setNearbyLoading(false);
      }
    },
    [plan],
  );

  return {
    config,
    plan,
    resolvedPois,
    routeMetrics,
    presetRoutes,
    activeRouteId,
    activeDay,
    activeRoute,
    availableDays,
    activeRoutePoiIds,
    activeRouteColor,
    orderedActiveStops,
    routeEvaluation,
    activeTravelMode,
    routingLoading,
    customRoutePoiIds,
    isCustomMode,
    replanning,
    refining,
    refineReply,
    loading,
    loadingHint,
    liveTraces,
    historyList,
    importedNotes,
    nearbyLoading,
    bannerMsg,
    setActiveDay,
    setActiveTravelMode,
    setActiveRouteId,
    setBannerMsg,
    handleMapReady,
    handleLoadDemo,
    handlePlan,
    handleRefine,
    handleLoadHistory,
    handleDeleteHistory,
    handleRefreshNotes,
    handleDeleteNote,
    handleToggleRoutePoi,
    handleReplanCustom,
    handleResetCustom,
    handleSelectRoute,
    handleSearchNearby,
  };
}
