import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { FloatingControls, type FilterCategory } from './components/FloatingControls';
import { GuideDrawer, type DrawerTab } from './components/GuideDrawer';
import { MapView, type MapViewHandle } from './components/MapView';
import { NavSyncModal } from './components/NavSyncModal';
import { PlannerPanel } from './components/PlannerPanel';
import { PoiDetailModal } from './components/PoiDetailModal';
import { RouteSwitcher } from './components/RouteSwitcher';
import { useTravelPlan } from './hooks/useTravelPlan';
import type { ResolvedPOI } from './types';

const SAVED_STORAGE_KEY = 'travel_route_agent_saved_ids_v1';

function loadSavedIds(): string[] {
  try {
    const raw = localStorage.getItem(SAVED_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function App() {
  const mapRef = useRef<MapViewHandle | null>(null);
  const fitView = useCallback(() => {
    mapRef.current?.fitView();
  }, []);

  const {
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
  } = useTravelPlan(fitView);

  const [plannerOpen, setPlannerOpen] = useState(true);
  const [locating, setLocating] = useState(false);
  const [activeCategory, setActiveCategory] = useState<FilterCategory>('all');
  const [selectedPoiId, setSelectedPoiId] = useState<string | null>(null);
  const [drawerExpanded, setDrawerExpanded] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('steps');
  const [navModalOpen, setNavModalOpen] = useState(false);
  const [savedIds, setSavedIds] = useState<string[]>(loadSavedIds);

  useEffect(() => {
    try {
      localStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify(savedIds));
    } catch {
      // ignore storage quota errors
    }
  }, [savedIds]);

  const handleLocateMe = useCallback(async () => {
    setLocating(true);
    try {
      const res = await mapRef.current?.locateMe();
      if (!res) {
        setBannerMsg(
          '定位失败（浏览器精确定位和高德 IP 定位均未返回位置），请检查网络连接或浏览器位置权限。',
        );
      } else if (res.source === 'ip') {
        setBannerMsg(
          `桌面浏览器精确定位不可用，已通过高德 IP 自动定位到「${res.city || '当前城市'}」附近（可拖动地图后点击左下角「搜附近」）。`,
        );
      } else {
        setBannerMsg(null);
      }
    } finally {
      setLocating(false);
    }
  }, [setBannerMsg]);

  const handleSelectPoi = useCallback((poi: ResolvedPOI) => {
    setSelectedPoiId(poi.id);
    mapRef.current?.focusPoi(poi);
  }, []);

  const handleToggleSave = useCallback((poiId: string) => {
    setSavedIds((prev) =>
      prev.includes(poiId) ? prev.filter((id) => id !== poiId) : [...prev, poiId],
    );
  }, []);

  const visiblePois = useMemo(() => {
    if (activeCategory === 'all') return resolvedPois;
    return resolvedPois.filter((p) => p.category === activeCategory);
  }, [resolvedPois, activeCategory]);

  const selectedPoi = useMemo(
    () => resolvedPois.find((p) => p.id === selectedPoiId) || null,
    [resolvedPois, selectedPoiId],
  );

  const savedMapCount = useMemo(
    () => resolvedPois.filter((p) => savedIds.includes(p.id) && p.category !== 'hotel').length,
    [resolvedPois, savedIds],
  );
  const savedHotelCount = useMemo(
    () => resolvedPois.filter((p) => savedIds.includes(p.id) && p.category === 'hotel').length,
    [resolvedPois, savedIds],
  );

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-slate-100 select-none">
      {/* 全屏高德地图 */}
      {config?.amapJsKey ? (
        <MapView
          ref={mapRef}
          amapJsKey={config.amapJsKey}
          amapSecurityCode={config.amapSecurityCode}
          center={plan?.center || [114.1543, 22.2836]}
          zoom={plan?.zoom || 16}
          pois={visiblePois}
          routePath={routeMetrics.path}
          activeRoutePoiIds={activeRoutePoiIds}
          routeColor={activeRouteColor}
          selectedPoiId={selectedPoiId}
          onSelectPoi={handleSelectPoi}
          onMapReady={handleMapReady}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-sm text-slate-500">
          正在连接后端加载高德地图配置...
        </div>
      )}

      {/* 左上角 AI 路线规划浮窗 */}
      <div className="pointer-events-none fixed top-3 left-3 z-20 flex flex-col gap-2">
        <PlannerPanel
          open={plannerOpen}
          onToggleOpen={() => setPlannerOpen((v) => !v)}
          loading={loading}
          loadingHint={loadingHint}
          liveTraces={liveTraces}
          searchStatus={config?.search || null}
          amapWebServiceConfigured={Boolean(config?.amapWebServiceConfigured)}
          historyList={historyList}
          importedNotes={importedNotes}
          onPlan={(params) => {
            setSelectedPoiId(null);
            setActiveCategory('all');
            handlePlan(params);
          }}
          onLoadDemo={(weekday) => {
            setSelectedPoiId(null);
            setActiveCategory('all');
            handleLoadDemo(weekday);
          }}
          onLoadHistory={(id) => {
            setSelectedPoiId(null);
            setActiveCategory('all');
            handleLoadHistory(id);
          }}
          onDeleteHistory={handleDeleteHistory}
          onRefreshNotes={handleRefreshNotes}
          onDeleteNote={handleDeleteNote}
        />
      </div>

      {/* 顶部居中：地图复位 + 同步导航 + 即时切换出行方式 + 多路线/多日切换条 */}
      <RouteSwitcher
        routes={presetRoutes}
        activeRouteId={activeRouteId}
        availableDays={availableDays}
        activeDay={activeDay}
        customCount={customRoutePoiIds.length}
        isCustomMode={isCustomMode}
        replanning={replanning}
        routingLoading={routingLoading}
        hasStops={orderedActiveStops.length > 0}
        travelMode={activeTravelMode}
        allowedModes={plan?.travel_modes || []}
        evaluation={routeEvaluation}
        resolvedStopCount={routeMetrics.resolvedStopCount}
        requestedStopCount={routeMetrics.requestedStopCount}
        distanceMeters={routeMetrics.distanceMeters}
        durationSeconds={routeMetrics.durationSeconds}
        onSelectRoute={handleSelectRoute}
        onSelectDay={setActiveDay}
        onSelectCustom={() => {
          setActiveRouteId('route-custom');
          setActiveDay(0);
        }}
        onReplanCustom={async () => {
          const ok = await handleReplanCustom();
          if (ok) {
            setDrawerTab('steps');
            setDrawerExpanded(true);
          }
        }}
        onChangeTravelMode={setActiveTravelMode}
        onOpenNavSync={() => setNavModalOpen(true)}
        onFitView={fitView}
      />

      {/* 顶部提示条 */}
      {bannerMsg && (
        <div className="pointer-events-auto fixed top-24 left-1/2 z-30 flex w-[calc(100vw-32px)] max-w-md -translate-x-1/2 items-start gap-2 rounded-xl bg-amber-50/95 px-3.5 py-2.5 text-xs text-amber-900 shadow-lg ring-1 ring-amber-200 backdrop-blur">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span className="flex-1 leading-relaxed">{bannerMsg}</span>
          <button
            type="button"
            onClick={() => setBannerMsg(null)}
            className="rounded p-0.5 text-amber-600 hover:bg-amber-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 四周地图控制按钮 */}
      <FloatingControls
        activeCategory={activeCategory}
        onChangeCategory={setActiveCategory}
        onLocateMe={handleLocateMe}
        onSearchNearby={() =>
          handleSearchNearby(activeCategory, mapRef.current?.getCenter() || null)
        }
        nearbyLoading={nearbyLoading}
        onOpenSaved={(tab) => {
          setDrawerTab(tab);
          setDrawerExpanded(true);
        }}
        savedMapCount={savedMapCount}
        savedHotelCount={savedHotelCount}
        customCount={customRoutePoiIds.length}
        locating={locating}
      />

      {/* 选中气泡详情卡片 */}
      <PoiDetailModal
        poi={selectedPoi}
        saved={selectedPoi ? savedIds.includes(selectedPoi.id) : false}
        inActiveRoute={selectedPoi ? activeRoutePoiIds.includes(selectedPoi.id) : false}
        onToggleSave={handleToggleSave}
        onToggleRoutePoi={handleToggleRoutePoi}
        onClose={() => setSelectedPoiId(null)}
      />

      {/* 底部逐步引导 & 多点自选 & 对话微调 & Agent 链路抽屉 */}
      <GuideDrawer
        plan={plan}
        activeRoute={activeRoute}
        activeRoutePoiIds={activeRoutePoiIds}
        activeDay={activeDay}
        travelMode={activeTravelMode}
        routingLoading={routingLoading}
        evaluation={routeEvaluation}
        segments={routeMetrics.segments}
        isCustomMode={isCustomMode}
        replanning={replanning}
        refining={refining}
        refineReply={refineReply}
        pois={resolvedPois}
        savedIds={savedIds}
        expanded={drawerExpanded}
        activeTab={drawerTab}
        onToggleExpanded={() => setDrawerExpanded((v) => !v)}
        onChangeTab={setDrawerTab}
        onChangeTravelMode={setActiveTravelMode}
        onSelectPoi={handleSelectPoi}
        onToggleRoutePoi={handleToggleRoutePoi}
        onReplanCustom={async () => {
          const ok = await handleReplanCustom();
          if (ok) {
            setDrawerTab('steps');
            setDrawerExpanded(true);
          }
        }}
        onResetCustom={handleResetCustom}
        onRefine={handleRefine}
        onOpenNavSync={() => setNavModalOpen(true)}
        onRemoveSaved={handleToggleSave}
      />

      {/* 同步到高德导航弹窗（二维码 + 分段导航 + GPX/KML导出 + 分享） */}
      <NavSyncModal
        open={navModalOpen}
        onClose={() => setNavModalOpen(false)}
        plan={plan}
        activeRoute={activeRoute}
        travelMode={activeTravelMode}
        stops={orderedActiveStops}
        segments={routeMetrics.segments}
        routePath={routeMetrics.path}
        distanceMeters={routeMetrics.distanceMeters}
        durationSeconds={routeMetrics.durationSeconds}
      />
    </div>
  );
}

export default App;
