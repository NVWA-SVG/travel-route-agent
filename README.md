# Travel Route Agent · 出行路线攻略规划助手

![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?logo=fastapi&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-Vite%208-3178C6?logo=typescript&logoColor=white)
![Pytest](https://img.shields.io/badge/Tests-Pytest%20%2B%20Vitest-0A9EDC)

集成了 **高德地图 JS API 2.0 + Web 服务 v5**、**全网/小红书攻略检索与 Chrome 剪藏** 与 **7-Tool 动态规划引擎** 的 Web 端出行路线规划 Agent。

---

## 系统架构图

```mermaid
flowchart LR
  User["用户端交互<br/>自然语言 / 多选出行方式 / 天数 / 星期"] --> ReactUI["React 19 + Vite 8 + 高德 JS API 2.0<br/>(useTravelPlan + LRU 算路缓存)"]
  ChromeExt["Chrome 剪藏扩展<br/>(chrome-extension/ MV3)"] -->|"POST /api/import-note"| FastAPI["FastAPI 后端 (:8000)<br/>SSE 流式接口 + REST"]
  ReactUI -->|"POST /api/plan/stream (SSE)<br/>POST /api/refine / /api/replan"| FastAPI

  subgraph Pipeline["7-Tool Agent Pipeline"]
    direction TB
    T1["1. parse_travel_intent<br/>意图解析与 3 组小红书检索词"] --> T2["2. search_travel_knowledge<br/>全网并发检索 / 本地缓存 / 贴笔记"]
    T2 --> T3["3. synthesize_poi_knowledge<br/>候选 POI 知识池 + 车辆可达性标签"]
    T3 --> T4["4. verify_pois_and_hours<br/>高德 v5 真实坐标/营业时间/公休校验"]
    T4 --> T5["5. generate_route_options<br/>3 条风格路线 + 分日 2-opt TSP 排序"]
    T5 -.-> T6["6. replan_selected_route<br/>多点自选动态重排"]
    T5 -.-> T7["7. refine_travel_plan<br/>对话式微调（预算/公休/室内/多日）"]
  end

  FastAPI --> Pipeline
  T4 <-->|"restapi.amap.com/v5/place/text"| AMapV5["高德 Web 服务 API v5"]
  T1 & T3 & T5 & T7 <-->|"OpenAI Compatible JSON"| LLM["DeepSeek LLM"]
  FastAPI <--> DB["SQLite 持久化<br/>(saved_plans + imported_notes)"]
```

---

## 端到端工作时序

```mermaid
sequenceDiagram
  autonumber
  actor U as 用户
  participant FE as 前端 React + 高德地图
  participant API as FastAPI + 7-Tool Agent
  participant AM as 高德 JS/v5 接口

  U->>FE: 输入需求 + 多选出行方式 + 天数/星期
  FE->>API: POST /api/plan/stream (SSE)
  loop Stage 1 ~ 5 实时推送
    API-->>FE: stage 事件 (意图/检索/知识池/营业核验/3条路线)
  end
  API-->>FE: complete 事件 (完整路线 + 公休与时段校验结果)
  FE->>AM: 并发限流算路 (步行/骑行/公交/驾车/智能混合)
  FE-->>U: 渲染价格气泡、公休标红与折线

  U->>FE: 顶部/底部直接切换任意出行方式
  FE-->>U: 命中 LRU 算路缓存即刻切换，无需重跑 AI

  U->>FE: 对话微调 ("压低预算到150 / 避开周日公休")
  FE->>API: POST /api/refine
  API-->>FE: 基于候选 POI 池秒级调整并返回新行程
```

---

## 核心能力

- **小红书风格美食攻略地图**：价格/卖点自定义气泡、主推红卡、路线顺序编号、当日公休标红预警、左下角分类筛选与「搜附近」高德周边掘金。
- **规划前多选出行方式 + 分日规划**：支持同时勾选 `步行 / 骑行 / 公交 / 驾车 / 智能混合` 及 `1~3天` 行程天数，按天独立做 Nearest-Neighbor + 2-opt 最短路排序。
- **规划后“选哪一个立刻切哪一个”**：顶部与底部规则评估卡常驻 5 模式即时切换按钮，带 **LRU 算路缓存** 切回秒开；`智能混合` 模式自动按段距拆分「短距步行 + 长段公交地铁」。
- **营业时段 + 周几公休双校验**：接通高德 Web 服务 v5 实时获取坐标、电话与营业时间，同时排查「周日公休」与「早茶排深夜 / 夜市排上午」等营业时段冲突。
- **对话式微调 & 多点自选**：在底部抽屉直接输入自然语言微调要求（或点击“压低预算 / 避开公休 / 雨天室内 / 拆成2天”），也可在地图自由勾选多点让 AI 现场重排。
- **同步到高德导航**：支持本地离线二维码（H5 / Android & iOS 多途经点 Scheme）、逐站分段导航（混合模式下自动匹配每段方式）、`.gpx` / `.kml` 轨迹导出、微信行程单复制。
- **四种攻略调研源 + Chrome 剪藏插件**：
  1. **联网调研（搜+精读）**：自动过滤百度文库等低质站，除摘要外并发精读前 3 篇公开攻略正文；
  2. **Browser 深度调研**：启动本地无头 Playwright 浏览器渲染阅读公开 JS 攻略长文，并自动执行“避雷/排队/最新营业”二次检索（严格跳过登录/验证码墙）；
  3. **极速规划（免联网）**：跳过搜索直接规划；
  4. **贴笔记 + Chrome MV3 剪藏**：粘贴小红书全文或一键剪藏当前页可见正文与评论。

---

## 目录结构

```text
travel-route-agent/
├── backend/
│   ├── agent/
│   │   ├── rules/travel_mode_rules.py   # 5种出行方式规则阈值与多选Prompt
│   │   ├── tools/                       # 7个Agent工具 (意图/检索/知识/高德核验/路线/微调)
│   │   ├── demo_data.py                 # 香港上环-中环多路线示例
│   │   └── planner.py                   # 5阶段SSE管线与微调/重排编排
│   ├── research/
│   │   ├── web_search.py                # 多源并行检索、去噪与公开正文二级精读
│   │   └── browser_research.py          # Playwright无头Browser深度调研与二次避雷检索
│   ├── storage/db.py                    # SQLite 历史行程与剪藏笔记持久化
│   ├── tests/                           # Pytest 后端单元测试与集成测试
│   ├── main.py                          # FastAPI 应用入口
│   └── schemas.py                       # Pydantic 数据契约
├── frontend/
│   ├── src/
│   │   ├── components/drawer/           # RefineBar / StepsTab / SelectTab / SavedAndResearchTabs
│   │   ├── components/                  # MapView / PlannerPanel / RouteSwitcher / NavSyncModal
│   │   ├── hooks/useTravelPlan.ts       # 核心状态与API编排Hook
│   │   ├── lib/                         # routeCompute(LRU+混合) / routeEvaluator / scheduleValidator / navigation
│   │   └── App.tsx                      # 页面容器
│   └── tests/core.test.ts               # Vitest 前端核心模块单元测试
├── chrome-extension/                    # Chrome MV3 小红书/攻略剪藏助手
├── start.cmd                            # Windows 一键启动脚本
└── README.md
```

---

## 快速启动

### 1. 后端配置与依赖

```powershell
cd travel-route-agent
pip install -r backend/requirements.txt
```

复制 [backend/.env.example](backend/.env.example) 为 `backend/.env` 并填写：

| 变量名 | 必填 | 说明 |
| :--- | :---: | :--- |
| `AMAP_JS_KEY` | 是 | 高德开放平台 `Web端` JS API Key |
| `AMAP_SECURITY_CODE` | 是 | 高德 Web 端安全密钥 |
| `LLM_API_KEY` | 可选 | 留空时自动读取系统环境变量 `DEEPSEEK_API_KEY` |
| `AMAP_WEB_SERVICE_KEY` | 推荐 | 高德 `Web服务` Key，开启真实坐标纠偏、营业时间与公休校验 |
| `BOCHA_API_KEY` / `TAVILY_API_KEY` | 可选 | 升级全网搜索质量；不填时自动启用内置免 Key 全网检索 |

### 2. 前端依赖与一键启动

```powershell
npm --prefix frontend install
.\start.cmd
```

启动后访问：`http://127.0.0.1:5173`（后端 Swagger 文档：`http://127.0.0.1:8000/docs`）。

### 3. 安装 Chrome 小红书剪藏插件（可选）

1. Chrome 打开 `chrome://extensions/` 并开启右上角 **开发者模式**；
2. 点击 **加载已解压的扩展程序**，选择项目根目录下的 `chrome-extension`；
3. 打开任意攻略或小红书笔记页，点击插件图标即可抓取可见正文与评论并推送至「贴笔记 → Chrome 剪藏队列」。

---

## 主要 API 接口

| 方法与路径 | 说明 |
| :--- | :--- |
| `GET /api/health` / `GET /api/config` | 健康检查与前端安全配置下发 |
| `GET /api/tools` / `GET /api/rules` | 查询 7 个 Agent 工具清单与 5 种出行方式规则 |
| `GET /api/demo?weekday=0..6` | 获取内置香港多路线示例与当日公休/时段校验 |
| `POST /api/plan` / `POST /api/plan/stream` | 5 阶段 SSE 实时推送生成多风格/多日路线 |
| `POST /api/replan` | 多点自选 2-opt TSP 重排与分步指引生成 |
| `POST /api/refine` | 基于现有候选 POI 池的对话式微调 |
| `GET/DELETE /api/history` | SQLite 历史行程查询与删除 |
| `POST /api/import-note` / `GET/DELETE /api/imported-notes` | Chrome 剪藏笔记推送与队列管理 |

---

## 自动化测试（Pytest + Vitest）

```powershell
cd travel-route-agent

# 后端单元测试与 API 集成测试
python -m pytest backend/tests -v

# 前端核心逻辑单元测试 (Vitest)
npm --prefix frontend run test

# 前端 TypeScript 类型检查 + 生产构建 + Lint
npm --prefix frontend run build
npm --prefix frontend run lint
```
