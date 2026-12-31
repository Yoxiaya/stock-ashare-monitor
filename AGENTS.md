# A 股盯盘维护指南

本指南适用于整个项目。应用运行在 Windows 上，使用 Electron、TypeScript 和 SQLite，通过富途云端 WebSocket 接收沪深行情。维护时优先保证报价和盈亏准确、用户数据完整、授权信息保密。

## 从哪里开始

开发新功能前先与用户讨论需求、交互和验收标准，涉及交易计算或数据变更时说明计算口径和数据影响。用户确认方案后再动手。若用户已明确确认，直接按确认范围执行。[功能路线图](docs/roadmap.md) 记录候选方向，列入计划不代表已获开发授权。

先根据改动范围阅读对应源码和测试。复现问题时记录运行环境（开发或普通）、行情模式（模拟或实盘）和窗口布局（小窗或放大）。

| 改动范围 | 入口与职责 |
| --- | --- |
| 代码、交易时段与涨跌幅 | `src/shared/domain/market.ts` 维护代码、时段与报价计算，`domain/watchlist.ts` 维护自选与分组，`domain/crossings.ts` 保留旧越线规则 |
| 行情接入 | `src/main/providers/futu/feed.ts` 负责富途协议。沿 `services/market-session.ts` 的 `acceptQuote` 追踪 `services/quotes.ts` 的报价筛选和 `services/chart-session.ts` 的形成中 K 线 |
| 小窗与极简行情 | `main/window/controller.ts` 管理窗口偏好、快捷键和穿透恢复，`effects.ts` 管理窗口行为，`edge.ts` 计算贴边区域，`renderer/features/mini/` 展示行情，`shared/window-prefs.ts` 校验偏好。穿透不能持久化。 |
| 应用生命周期 | `src/main/bootstrap.ts` 管单实例、启动和退出，`application.ts` 组装服务，`state/market.ts` 保存行情会话状态，`state/view.ts` 生成和发布视图 |
| 持仓与本地数据 | `src/main/ipc/portfolio.ts` 处理持仓写入，`database/settings.ts` 管 SQLite 事务，`src/shared/domain/portfolio/` 负责计算 |
| 交易时间 | `shared/domain/portfolio/trade-time.ts` 管匹配和定位校验，`portfolio/useTradeTiming.ts` 管行情查询，`chart/hooks/useMarkerActions.ts` 管右键操作。图中估算和手动定位不得改变账本时间、成本或配对。 |
| 数据核对 | `shared/domain/portfolio/reconciliation.ts` 筛选待核对交易和计算差额，`renderer/features/portfolio/review/` 管理核对页面。核对只读，校准需用户明确确认。 |
| 资金管理 | `main/ipc/funds.ts` 与 `database/funds-schema.ts` 管写入和校验，`services/assets.ts` 归档价格。`shared/domain/portfolio/funds.ts` 和 `asset-history.ts` 计算余额与收益，`renderer/features/portfolio/funds/` 管界面。期初交易不能重复扣款，校准和净入金不计收益。 |
| 数据管理 | `src/main/ipc/data.ts` 管理系统对话框与备份状态，`database/backup.ts` 和 `backup-schema.ts` 负责业务备份、校验和恢复，`database/undo.ts` 保存删除撤销，`services/export-trades.ts` 导出 Excel。仅允许备份业务字段，禁止复制授权信息。 |
| 交易工具 | `src/renderer/features/portfolio/ToolsPage.tsx` 管理独立入口，`CalculatorPage.tsx` 管关联持仓，`TradingCalculator.tsx` 展示对应试算页，`useCalculatorForm.ts` 管理草稿，`src/shared/domain/portfolio/cost-plan.ts` 负责成本反推与回本对比。试算不写持仓流水。 |
| 盈亏分析 | `src/renderer/features/calendar/analysis/` 管理区间、简版与放大复盘，`src/shared/domain/portfolio/profit-analysis.ts` 计算快照统计，`trip-analysis.ts` 复用流水配对。交易与快照分开汇总。 |
| 分组走势 | `renderer/features/groups/trend/` 展示等权走势、对比及排序，`shared/domain/group-trend.ts` 对齐日期和分时，`main/services/group-history.ts` 隔离历史缓存与限流。 |
| 持仓复盘 | `src/renderer/features/portfolio/closed/` 和 `cost-history/` 分别管理清仓统计与成本曲线。分轮、逐笔与历史成本在 `src/shared/domain/portfolio/cost-history.ts`，清仓结算在 `closed-positions.ts`。`holding-review/` 展示持仓周期统计，`shared/domain/portfolio/holding-review.ts` 生成分轮盈亏曲线与回撤。 |
| 图表与详情 | `src/renderer/features/chart/ChartWorkspace.tsx` 组合图表，`hooks/` 管数据和交互生命周期，`core/` 管图表实例，`components/` 管展示，`utils/` 负责转换，`types.ts` 定义共享图表类型。大窗视图记忆由 `hooks/useChartViewport.ts` 管理，测量交互在 `components/RangeMeasure.tsx`。分时入口在 `stock-detail/useIntraday.ts` |
| 浏览器授权与凭据 | `src/main/providers/futu/oauth.ts` 处理 OAuth，`src/main/providers/futu/credential-store.ts` 负责 Windows 凭据存储 |
| 界面与进程通信 | `src/preload/index.ts` 暴露 `window.desktop`，`src/renderer/app/App.tsx` 组合页面，业务界面在 `src/renderer/features/`，通信类型在 `src/shared/contracts/desktop.ts` |
| 构建与开发刷新 | `scripts/build.mjs` 负责打包及复制静态资源，`scripts/dev.mjs` 负责监听变化和重启 |
| 全量更新 | `src/main/updates/` 负责清单验签、断点下载、备份和安装，`AboutUpdates.tsx` 管理交互，`scripts/sign-update.mjs` 在独立发布任务中签名。私钥不得写入仓库、应用或日志。 |

## 本地开发

在项目根目录使用 PowerShell，按 README 准备 Node.js 22.13 或更高版本。

| 命令 | 用途 |
| --- | --- |
| `npm ci` | 首次安装或按锁文件重装依赖，会重建 `node_modules` |
| `npm run dev` | 开发调试。界面改动刷新窗口，主进程、preload 或共享模块改动重启 Electron |
| `npm run build` | 先执行 `tsc --noEmit`，再用 esbuild 打包到 `dist` |
| `npm test` | 重新构建并运行 `tests/*.test.cjs` |
| `npm start` | 重新构建并以普通模式启动，使用普通模式的本地数据 |

测试直接加载 `dist` 下的模块。单独运行用例前先执行 `npm run build`，确认成功后再运行如 `node --test tests/monitor.test.cjs`。开发模式输出到 `dist-dev`，不会更新这些测试使用的文件。不要直接修改构建产物或 `node_modules`。

## 行情与历史兼容规则

当前版本已移除提醒界面。以下越线规则仅用于维护已有的兼容逻辑与测试。

- 股票代码统一通过 `normalizeSymbol` 处理，保留前导零。例如 `000001` 和 `000001.SZ` 都归一为 `SZ.000001`。
- 按交易所报价时间排序，按 `Asia/Shanghai` 判断交易日和时段。旧报价不能覆盖新报价。区分交易日历待确认与已确认休市。
- 涨跌幅阈值使用百分点，输入 `5` 表示 5%。昨收缺失或非正时跳过涨跌幅判断，不能用零代替缺失值。
- 按规则 ID 独立记录上次有效值。向上触及要求前值低于阈值、当前值达到或超过阈值。向下触及反向判断。阈值为 10 时，价格序列 `9 → 10 → 11 → 9 → 10` 应触发两次向上提醒。
- 休市、停牌或报价过期时暂停提醒。重连、跨交易日或数据间隔超过 `staleAfter` 后，首条有效推送只建立基准。修改行情处理时保留展示用快照与可触发提醒的推送之间的区别。
- 富途鉴权成功后再订阅。部分订阅失败时保留成功项并显示失败原因。移除股票时检查退订及关联状态清理。

## 进程边界与用户数据

- 新增交互时先检查 `src/shared/contracts/desktop.ts` 的 `Command`、`ViewState` 和 `DesktopApi`。复用已有的 `run`、`getState`、`onState`，在主进程校验输入并发布更新。只有接口变化时才需要同步修改 preload。
- 保持 `contextIsolation` 和 `sandbox` 启用。渲染进程只通过 `window.desktop` 调用桌面能力，不暴露原始 IPC、文件系统或令牌。订阅状态更新时保留取消监听的途径。
- 开发和普通模式共用 `%APPDATA%\随笺` 下的打包版业务数据库、单实例锁与富途授权，保留旧开发库，不自动覆盖打包版数据。模拟与实盘分别保存自选、分组（一只股票可多归属，`pinned` 表示是否在首页自选）、各页排序方式和最近 500 条提醒记录。调整存储结构时验证旧数据可读，避免用清空数据库解决兼容问题。
- 实时订阅范围是首页自选与未清仓持仓。只属于分组的股票按需查询快照。清仓后保留流水。持仓金额计算在 `src/shared/domain/portfolio/`，修改后验证费率、持仓精度、盈亏日历及事务回滚。
- Windows 续期令牌由 DPAPI 加密保存。迁移旧授权时保留已有新授权。日志、错误提示、界面状态和测试样例中不得包含真实令牌、授权码或完整回调地址。

## 文件拆分与依赖约束

- 改动前先确定功能归属和状态所有者。同一业务的组件、Hook、模型和样式就近放在 `renderer/features/<业务>/`。跨功能复用且不依赖具体页面的组件才进入 `renderer/components/`。新组件样式优先使用 CSS Modules，维护既有全局选择器时检查关联布局与测试。
- 页面负责组合和导航。数据获取、订阅、键盘和图表实例的生命周期放进对应 Hook。纯筛选、金额计算、格式化和坐标转换使用独立函数。子组件只接收所需数据和动作，避免整份状态逐层转传。
- 主进程启动层只组装应用和管理生命周期。新命令先定义共享协议，再由 `main/ipc/dispatch.ts` 路由到对应处理器。分发器不写 SQL、不解析供应商报文。需要回滚的操作在事务成功后再发布内存状态和清理缓存。
- 每项可变状态只有一个写入入口或明确的所有者。新建会话状态优先用工厂或实例管理，避免模块级可变变量。注册事件和定时器时同时实现释放逻辑。模式、授权、股票或周期切换后，旧请求返回不得覆盖当前状态。
- `shared/` 不依赖 Electron、React、主进程或渲染进程。共享入口只做兼容导出，内部模块直接导入具体实现。目录内用相对路径，跨目录优先使用 `@/` 指向 `src/`，类型依赖使用 `import type`。避免双向导入、重复类型和只转发一次调用的包装层。
- 函数最多 50 行，只做一件事。嵌套最多 5 层，优先用提前返回。页面或 Hook 超过 150 行、组件文件超过 200 行、服务文件超过 250 行时重新审查职责。按格式化后的源文件审查，不通过压缩代码、空转发或挪到同名大文件规避。
- 图表目录固定为 `ChartWorkspace.tsx`、`types.ts`、`components/`、`hooks/`、`core/`、`utils/` 和样式资源。子组件使用 PascalCase 文件名，Hook 使用 use 前缀。控制器协调图表实例，主图、指标和画线分别由 SeriesManager、IndicatorManager、DrawingManager 管理。新增业务组件不得平铺到图表根目录。
- 拆分后检查旧入口是否仍持有业务实现、是否引入隐式共享状态、能否单独测试关键分支。新增回归用例覆盖行为，避免只断言文件名、行数或源码文本。改动目录与职责时同步维护本表及 `docs/architecture.md`。

## 核心原则与命名

- 可读性优先。代码被阅读的次数远多于编写次数，清晰的结构与名称应直接体现意图。注释解释业务原因、约束、特殊边界和容易误改的选择。
- 保持代码质量。遵循 KISS、YAGNI 和 DRY，优先选择满足当前需求的简单实现。同一逻辑出现第三次时检查能否提取有业务含义的公共实现，禁止推测性抽象。
- 变量使用描述性名称，如 `marketSearchQuery`、`previousQuote`，避免 `q`、`x` 等含义不明的缩写。函数用动词加名词，如 `fetchMarketData`。布尔状态用 `is`、`has` 或 `should` 前缀。时间、价格、比例、数量须能从名称或类型判断单位。
- 业务阈值、重试次数、延迟、分页大小、状态码和有业务含义的固定字符串使用命名常量或明确的联合类型。避免重复硬编码。修改已有协议或持久化字段名时保留兼容性。

## 禁止事项

- TypeScript 禁止使用 `any`，外部数据先按 `unknown` 校验和收窄。业务代码使用命名导出，禁止默认导出。
- 禁止直接修改对象或数组。使用展开、`map`、`filter`、`toSorted`、`with` 等不可变更新。嵌套更新逐级复制，禁止修改调用方传入的引用。将 Electron、图表库等命令式资源限制在其所有者中。
- 异步控制流用 `async/await`，禁用 `.then()` 链。必须处理失败并给出明确且脱敏的错误信息。禁止静默吞错、空 catch、遗留调试语句和 `console.log`。不得为了复用引入无实际用途的抽象。

## 编码与审查

- 界面使用 React 19 + Zustand + Ant Design + CSS Modules，K 线图使用 Lightweight Charts v5。本环境的 esbuild 二进制存在解析缺陷（0.25.12 与 0.28.2 均复现）：TSX 片段内 `{cond && <nav>…}</>`、以及「元组 + 内联字符串联合」的泛型类型会被误报；已用具名类型/变量提取绕开，升级 esbuild 后可复查是否还原。

- 遵循现有 TypeScript 严格模式、两空格缩进、单引号和命名导出。优先用明确类型和联合类型处理分支，外部数据先校验再使用，禁止 `any`。
- 函数名表达动作，变量名体现业务含义和单位。用提前返回减少嵌套，提取有业务含义的阈值和重复逻辑。注释说明容易被误改的原因。
- 异步流程优先使用 `async/await`。向用户提供简洁的中文错误提示，去除敏感信息和临时调试输出。重连或切换模式时检查旧连接、定时器和监听器是否已清理。
- 让计算逻辑可独立测试。优先向函数传入时间和行情，避免在界面中重复计算提醒条件。修改范围聚焦当前任务。

## 提交与审查前自检

- [ ] 每个函数不超过 50 行且职责单一，嵌套不超过 5 层，异常分支提前返回。
- [ ] 名称清晰一致，业务常量有名称和单位，没有魔法数字或魔法字符串。
- [ ] 检查重复三次以上的逻辑，消除不必要的重复与抽象。
- [ ] 仅使用命名导出，异步流程使用 async/await，错误已明确处理并脱敏。
- [ ] 没有 any、console.log、静默失败或直接修改对象和数组。代码便于阅读、独立测试和安全重构。

## 交付前验证

- [ ] 代码改动后运行 `npm run lint`、`npm run format:check` 和 `npm test`。修复缺陷时补充能复现问题的回归用例。
- [ ] 行情或提醒改动在 `tests/monitor.test.cjs` 中使用固定时间、构造报价和模拟 WebSocket，覆盖相关边界与异常路径。
- [ ] 凭据改动在 Windows 上运行 `tests/credential-store.test.cjs`，使用临时目录和虚构令牌验证加密、跨进程恢复与迁移。其他平台会跳过该测试。
- [ ] 界面改动在开发模式下检查 280 × 480、374 × 334 小窗和放大布局。用模拟行情检查持仓、交易流水、日历与 K 线，切换布局后确认状态一致。
- [ ] 窗口或通知改动检查关闭后隐藏到托盘、从托盘恢复和退出。分别核对应用内记录与 Windows 通知，系统设置可能影响通知显示。
- [ ] 用户操作、依赖要求或启动方式变化时同步更新 `README.md`。交付时说明实际执行的检查、结果及未验证项。
