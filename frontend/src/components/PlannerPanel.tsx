import { useState } from 'react';
import {
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  FileText,
  Globe,
  History,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import type {
  HistorySummary,
  ImportedNoteItem,
  ResearchMode,
  SearchStatus,
  ToolTrace,
  TravelMode,
} from '../types';

interface PlannerPanelProps {
  open: boolean;
  onToggleOpen: () => void;
  loading: boolean;
  loadingHint: string;
  liveTraces: ToolTrace[];
  searchStatus: SearchStatus | null;
  amapWebServiceConfigured: boolean;
  historyList: HistorySummary[];
  importedNotes: ImportedNoteItem[];
  onPlan: (params: {
    query: string;
    city: string;
    travel_mode: TravelMode;
    travel_modes: TravelMode[];
    research_mode: ResearchMode;
    pasted_notes: string;
    travel_weekday: number;
    days: number;
  }) => void;
  onLoadDemo: (weekday: number) => void;
  onLoadHistory: (planId: string) => void;
  onDeleteHistory: (planId: string) => void;
  onRefreshNotes: () => void;
  onDeleteNote: (noteId: string) => void;
}

const TRAVEL_MODES: { value: TravelMode; label: string }[] = [
  { value: 'walking', label: '步行' },
  { value: 'transit', label: '公交' },
  { value: 'driving', label: '驾车' },
  { value: 'riding', label: '骑行' },
  { value: 'hybrid', label: '混合' },
];

const WEEKDAYS = [
  { value: 0, label: '周一' },
  { value: 1, label: '周二' },
  { value: 2, label: '周三' },
  { value: 3, label: '周四' },
  { value: 4, label: '周五' },
  { value: 5, label: '周六' },
  { value: 6, label: '周日' },
];

function getTodayWeekday(): number {
  const jsDay = new Date().getDay(); // 0=Sun..6=Sat
  return (jsDay + 6) % 7; // 0=Mon..6=Sun
}

const PRESETS = [
  {
    label: '香港上环-中环美食',
    city: '香港',
    query: '香港上环到中环半日Citywalk，推荐沿线高分老字号美食和酒店',
    isDemo: true,
  },
  {
    label: '上海武康路-安福路',
    city: '上海',
    query: '上海武康路到安福路半日Citywalk，推荐沿线高分咖啡馆、brunch餐厅和设计酒店',
    isDemo: false,
  },
  {
    label: '成都春熙路-宽窄巷子',
    city: '成都',
    query: '成都春熙路到宽窄巷子一日美食游玩路线，推荐沿线高分川菜火锅和周边酒店',
    isDemo: false,
  },
];

export function PlannerPanel({
  open,
  onToggleOpen,
  loading,
  loadingHint,
  liveTraces,
  searchStatus,
  amapWebServiceConfigured,
  historyList,
  importedNotes,
  onPlan,
  onLoadDemo,
  onLoadHistory,
  onDeleteHistory,
  onRefreshNotes,
  onDeleteNote,
}: PlannerPanelProps) {
  const [query, setQuery] = useState(
    '上海武康路到安福路半日Citywalk，推荐沿线高分咖啡和餐厅',
  );
  const [city, setCity] = useState('上海');
  const [selectedModes, setSelectedModes] = useState<TravelMode[]>(['walking', 'transit']);
  const [travelWeekday, setTravelWeekday] = useState<number>(getTodayWeekday);
  const [days, setDays] = useState<number>(1);
  const [researchMode, setResearchMode] = useState<ResearchMode>('web_search');
  const [pastedNotes, setPastedNotes] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);

  const toggleMode = (mode: TravelMode) => {
    setSelectedModes((prev) => {
      if (prev.includes(mode)) {
        return prev.length <= 1 ? prev : prev.filter((m) => m !== mode);
      }
      return [...prev, mode];
    });
  };

  const allSelected = selectedModes.length === TRAVEL_MODES.length;

  const handleToggleAllModes = () => {
    if (allSelected) {
      setSelectedModes(['walking']);
    } else {
      setSelectedModes(TRAVEL_MODES.map((m) => m.value));
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    onPlan({
      query,
      city,
      travel_mode: selectedModes[0] || 'walking',
      travel_modes: selectedModes,
      research_mode: researchMode,
      pasted_notes: pastedNotes,
      travel_weekday: travelWeekday,
      days,
    });
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={onToggleOpen}
        className="pointer-events-auto flex items-center gap-2 rounded-full bg-white/95 px-4 py-2.5 text-sm font-semibold text-slate-800 shadow-lg ring-1 ring-slate-200/80 backdrop-blur transition hover:bg-white"
      >
        <Sparkles className="h-4 w-4 text-rose-500" />
        <span>AI 路线规划</span>
      </button>
    );
  }

  return (
    <div className="pointer-events-auto max-h-[calc(100vh-140px)] w-[345px] max-w-[calc(100vw-24px)] overflow-y-auto rounded-2xl bg-white/95 p-4 shadow-xl ring-1 ring-slate-200/90 backdrop-blur-md">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-rose-500 text-white shadow-sm">
            <Compass className="h-4 w-4" />
          </span>
          <div>
            <h1 className="text-sm font-bold text-slate-900">出行路线规划 Agent</h1>
            <p className="text-[11px] text-slate-500">
              {amapWebServiceConfigured
                ? '小红书检索 + 高德营业核验'
                : '小红书检索 + 高德沿线实时上图'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onToggleOpen}
          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          title="收起规划面板"
        >
          <ChevronUp className="h-4 w-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="mt-3 space-y-2.5">
        <div className="flex gap-2">
          <div className="relative w-24 shrink-0">
            <MapPin className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="城市"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-2 pl-7 text-xs text-slate-800 outline-none focus:border-rose-400 focus:bg-white"
            />
          </div>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="想去哪？例：上环到中环美食"
            className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 outline-none focus:border-rose-400 focus:bg-white"
          />
        </div>

        {/* 出行方式（可多选） + 计划出行星期 + 天数 */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
              <span className="font-medium">出行方式（多选）</span>
              <button
                type="button"
                onClick={handleToggleAllModes}
                className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 transition hover:bg-slate-200 hover:text-slate-900"
              >
                {allSelected ? '仅步行' : '全选'}
              </button>
            </div>

            <div className="flex items-center gap-1">
              <div className="relative shrink-0">
                <Calendar className="pointer-events-none absolute top-1.5 left-2 h-3 w-3 text-slate-500" />
                <select
                  value={travelWeekday}
                  onChange={(e) => setTravelWeekday(Number(e.target.value))}
                  title="用于校验门店是否当日公休"
                  className="rounded-lg border border-slate-200 bg-slate-50 py-1 pr-1.5 pl-6 text-[11px] font-medium text-slate-700 outline-none focus:border-rose-400"
                >
                  {WEEKDAYS.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>
              <select
                value={days}
                onChange={(e) => setDays(Number(e.target.value))}
                title="行程天数（支持1-3天分日规划）"
                className="rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-1 text-[11px] font-medium text-slate-700 outline-none focus:border-rose-400"
              >
                <option value={1}>1天</option>
                <option value={2}>2天</option>
                <option value={3}>3天</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-5 gap-1">
            {TRAVEL_MODES.map((m) => {
              const checked = selectedModes.includes(m.value);
              return (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => toggleMode(m.value)}
                  className={`flex items-center justify-center gap-0.5 rounded-lg px-1 py-1.5 text-[11px] font-medium transition ${
                    checked
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {checked && <Check className="h-2.5 w-2.5 shrink-0 text-emerald-400" />}
                  <span>{m.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 调研源切换 */}
        <div className="rounded-xl bg-slate-50 p-2 ring-1 ring-slate-200/70">
          <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-500">
            <span className="font-medium">攻略调研来源</span>
            {searchStatus && (
              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                <Globe className="h-3 w-3" />
                {searchStatus.provider_label}
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-1">
            <button
              type="button"
              onClick={() => setResearchMode('web_search')}
              className={`flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition ${
                researchMode === 'web_search'
                  ? 'bg-rose-500 text-white shadow-xs'
                  : 'bg-white text-slate-700 hover:bg-slate-100'
              }`}
              title="过滤低质站并并发精读公开攻略正文"
            >
              <Globe className="h-3 w-3 shrink-0" />
              <span>联网调研（搜+精读）</span>
            </button>
            <button
              type="button"
              onClick={() => setResearchMode('deep_browser')}
              className={`flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition ${
                researchMode === 'deep_browser'
                  ? 'bg-rose-500 text-white shadow-xs'
                  : 'bg-white text-slate-700 hover:bg-slate-100'
              }`}
              title="使用无头浏览器精读长文并二次检索避雷评价"
            >
              <Search className="h-3 w-3 shrink-0" />
              <span>Browser 深度</span>
            </button>
            <button
              type="button"
              onClick={() => setResearchMode('llm_fast')}
              className={`flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition ${
                researchMode === 'llm_fast'
                  ? 'bg-rose-500 text-white shadow-xs'
                  : 'bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Zap className="h-3 w-3 shrink-0" />
              <span>极速规划（免联网）</span>
            </button>
            <button
              type="button"
              onClick={() => setResearchMode('paste_notes')}
              className={`flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition ${
                researchMode === 'paste_notes'
                  ? 'bg-rose-500 text-white shadow-xs'
                  : 'bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              <FileText className="h-3 w-3 shrink-0" />
              <span>贴笔记（全文/剪藏）</span>
            </button>
          </div>

          {researchMode === 'deep_browser' && (
            <p className="mt-1.5 rounded-lg bg-sky-50/90 px-2 py-1.5 text-[10px] leading-relaxed text-sky-900 ring-1 ring-sky-200/70">
              {searchStatus?.browser_ready === false
                ? '未检测到 Playwright 浏览器依赖，将自动使用公开正文 HTTP 精读 + 二次避雷检索。'
                : '启动本地无头浏览器精读 3~4 篇公开攻略长文并二次检索避雷（约 15~25 秒，自动跳过需登录站点）。'}
            </p>
          )}

          {researchMode === 'paste_notes' && (
            <div className="mt-2 space-y-1.5">
              <textarea
                value={pastedNotes}
                onChange={(e) => setPastedNotes(e.target.value)}
                rows={3}
                placeholder="把小红书攻略原文粘贴到这里，Agent 会自动提取所有店名、人均、必点菜并标上地图..."
                className="w-full rounded-lg border border-slate-200 bg-white p-2 text-xs text-slate-700 outline-none focus:border-rose-400"
              />
              <div className="rounded-lg border border-slate-200/80 bg-white p-2">
                <div className="flex items-center justify-between text-[10px] text-slate-500">
                  <span className="font-semibold text-slate-700">
                    Chrome 插件剪藏队列 ({importedNotes.length})
                  </span>
                  <button
                    type="button"
                    onClick={onRefreshNotes}
                    className="inline-flex items-center gap-0.5 text-sky-600 hover:text-sky-800"
                  >
                    <RefreshCw className="h-2.5 w-2.5" />
                    <span>刷新</span>
                  </button>
                </div>
                {importedNotes.length === 0 ? (
                  <p className="mt-1 text-[10px] text-slate-400">
                    在 Chrome 加载 `chrome-extension/` 扩展后，浏览小红书时点击插件即可一键推送正文与评论。
                  </p>
                ) : (
                  <div className="mt-1.5 max-h-24 space-y-1 overflow-y-auto">
                    {importedNotes.map((note) => (
                      <div
                        key={note.id}
                        className="flex items-center justify-between gap-1 rounded bg-slate-50 px-1.5 py-1 text-[10px]"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            const merged = [
                              `【${note.title}】`,
                              note.content,
                              note.comments ? `【评论区避雷】\n${note.comments}` : '',
                            ]
                              .filter(Boolean)
                              .join('\n');
                            setPastedNotes(merged);
                          }}
                          className="min-w-0 flex-1 truncate text-left font-medium text-slate-700 hover:text-rose-600"
                          title="点击一键填入上方输入框"
                        >
                          📥 {note.title}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteNote(note.id)}
                          className="rounded p-0.5 text-slate-400 hover:text-rose-600"
                          title="删除此剪藏"
                        >
                          <Trash2 className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={loading}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-rose-500 px-4 py-2.5 text-xs font-bold text-white shadow-md shadow-rose-500/20 transition hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{loadingHint || '规划生成中...'}</span>
            </>
          ) : (
            <>
              <Sparkles className="h-4 w-4" />
              <span>生成路线与高分气泡图</span>
            </>
          )}
        </button>

        {/* SSE 实时进度反馈 */}
        {loading && liveTraces.length > 0 && (
          <div className="space-y-1 rounded-xl bg-slate-50 p-2 text-[11px] ring-1 ring-slate-200/70">
            {liveTraces.map((tr) => (
              <div key={tr.tool_name} className="flex items-center justify-between gap-2 text-slate-700">
                <span className="flex min-w-0 items-center gap-1 truncate font-medium">
                  <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-600" />
                  <span className="truncate">{tr.title}</span>
                </span>
                <span className="shrink-0 text-[10px] text-slate-400">
                  {(tr.duration_ms / 1000).toFixed(1)}s
                </span>
              </div>
            ))}
          </div>
        )}
      </form>

      {/* 示例快捷入口 */}
      <div className="mt-3 border-t border-slate-100 pt-2.5">
        <p className="mb-1.5 text-[11px] font-medium text-slate-400">快捷示例路线</p>
        <div className="flex flex-wrap gap-1.5">
          {PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              disabled={loading}
              onClick={() => {
                setCity(preset.city);
                setQuery(preset.query);
                if (preset.isDemo) {
                  onLoadDemo(travelWeekday);
                } else {
                  onPlan({
                    query: preset.query,
                    city: preset.city,
                    travel_mode: selectedModes[0] || 'walking',
                    travel_modes: selectedModes,
                    research_mode: researchMode,
                    pasted_notes: pastedNotes,
                    travel_weekday: travelWeekday,
                    days,
                  });
                }
              }}
              className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] text-slate-700 transition hover:bg-rose-50 hover:text-rose-600"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* 历史行程列表（SQLite） */}
      {historyList.length > 0 && (
        <div className="mt-2.5 border-t border-slate-100 pt-2">
          <button
            type="button"
            onClick={() => setHistoryOpen((v) => !v)}
            className="flex w-full items-center justify-between text-[11px] font-semibold text-slate-600 hover:text-slate-900"
          >
            <span className="inline-flex items-center gap-1">
              <History className="h-3.5 w-3.5 text-sky-600" />
              历史行程 ({historyList.length})
            </span>
            {historyOpen ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          {historyOpen && (
            <div className="mt-1.5 max-h-36 space-y-1 overflow-y-auto pr-0.5">
              {historyList.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-1.5 rounded-lg bg-slate-50 px-2 py-1.5 text-[11px] ring-1 ring-slate-200/60"
                >
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => onLoadHistory(item.id)}
                    className="min-w-0 flex-1 text-left hover:text-rose-600"
                  >
                    <div className="truncate font-semibold text-slate-800">{item.title}</div>
                    <div className="text-[10px] text-slate-400">
                      {item.city} · {item.poi_count}点 · {item.route_count}线
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteHistory(item.id)}
                    className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-rose-600"
                    title="删除历史记录"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
