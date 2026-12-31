# 随笺架构

## 应用与会话

`main/bootstrap.ts` 通过 `main/database/profile-directory.ts` 迁移旧业务目录，统一 userData 和 sessionData，在获取单实例锁后打开数据库、恢复授权、创建窗口与托盘。`main/application.ts` 创建行情状态、图表会话、行情会话、视图发布器和命令分发器，退出时释放定时器和电源监听。`main/state/market.ts` 管理当前模式和行情，`main/state/view.ts` 负责输出允许传给渲染进程的数据。

## 窗口与极简行情

`main/window/controller.ts` 管理窗口偏好、布局切换、托盘恢复和极简菜单。经 `window-tools` 命令校验后的设置保存于 SQLite 的 `window-prefs` 键，穿透和临时交互只存在内存中。`shortcuts.ts` 管理全局按键的注册和释放。`effects.ts` 管理鼠标穿透、窗口透明度和贴边收纳定时器，`edge.ts` 按当前显示器工作区推算吸附及裁剪范围。恢复时清除裁剪，避免移动到相邻显示器。

`renderer/features/mini/MiniQuotes.tsx` 和主进程复用 `shared/window-prefs.ts` 的来源筛选及尺寸常量。`useWindowTools.ts` 监听编辑、弹窗和拖动状态。极简模式沿用现有持仓与自选订阅，通过原分组可见性命令开启分组快照，不新增独立行情会话。

## 业务数据保护

更新模块位于 `src/main/updates/`。由 `manager.ts` 维护检查、下载、校验和待安装状态，`desktop.ts` 接入系统能力和 SQLite。更新请求使用独立的 Electron 内存会话，沿用系统代理，`transport.ts` 在跟随每次跳转前校验目标域名。直接请求 releases/latest/download/update.json，首次跳转可指向同仓库的正式版本清单，后续仅允许受信任的附件域名。清单先验签再比较版本，缓存恢复和安装时仍要求版本高于当前版本。更新 URL、版本和签名验证均在主进程处理，渲染端只发送 `UpdateCommand`。托盘的显式退出入口处理可选安装，普通隐藏、开发重启和系统退出不触发安装。Inno Setup 等待旧进程结束，成功后按启动参数决定是否重新启动。

`renderer/features/settings/DataManagement.tsx` 通过 `data` 命令请求操作。主进程 `ipc/data.ts` 持有文件选择与覆盖确认，渲染进程不能指定读写路径。`database/backup.ts` 只读取两个业务档案和盈亏快照，通过 `backup-schema.ts` 校验版本、字段、日期及持仓序列。保护副本校验成功后在同一事务中替换两套数据，提交后重载当前行情会话，跳过旧持仓归档。`database/undo.ts` 与持仓写入共用事务，按模式保留上次删除前的单只股票账本。`services/export-trades.ts` 生成当前模式的 Excel 流水。

## 工具页与交易试算

`renderer/features/portfolio/closed/` 负责清仓筛选、排序和明细导航。`shared/domain/portfolio/closed-positions.ts` 直接从当前模式的有序流水分轮结算，不持久化统计结果。

分组走势从 `renderer/features/groups/trend/` 发起 `group-series` 命令，`main/ipc/details.ts` 校验模式与成员资格，`main/services/group-history.ts` 独立管理分时、前复权日线缓存及限流退避。图表会话重置时清理缓存。页面只查询当前参与对比的去重成员，隐藏后暂停，切换后丢弃旧结果。`shared/domain/group-trend.ts` 按主组时间轴计算等权涨跌幅，分时只使用同日数据，历史使用当前成员，分组走势不改变个股订阅和 K 线游标。

持仓周期统计与成本变化复用股票、轮次选择器和 `useDailyPrices`。 `shared/domain/portfolio/holding-review.ts` 通过 `holdingCycles` 分轮，未平仓沿用持仓估值，清仓沿用结算费用，单轮内配对做 T。按日期推进持仓成本和数量，不复权日线只用于复盘。`renderer/features/portfolio/holding-review/` 展示盈亏曲线、回撤和各轮汇总，隐藏持仓时卸载并停止分页。统计不写数据库。

`renderer/features/portfolio/cost-history/` 展示成本曲线、流水和可选的日线对照。`shared/domain/portfolio/cost-history.ts` 按持仓归零分轮，复用摊薄成本计算生成逐笔数据和各周期末成本。对照请求只允许已记录交易的不复权日线，不占用主图的实时查询。图表的 `core/CostLine.ts` 绘制水平线或动态阶梯，不参与价格轴缩放。

`renderer/features/portfolio/ToolsPage.tsx` 管理工具列表和页面返回，费用统计复用持仓页的费用与流水组件。`CalculatorPage.tsx` 处理关联持仓，`TradingCalculator.tsx` 根据入口展示指定工具。`useCalculatorForm.ts` 管理输入，只有独立模式把草稿按工具与行情模式保存在本机。个股和流水入口只读持仓与报价，不提交交易命令。`shared/domain/portfolio/cost-plan.ts` 计算目标成本、数量档位和清仓保本价，复用 `fees.ts` 的分项费用和 `valuation.ts` 的持仓成本计算。

## 交易时间与图表定位

`shared/domain/portfolio/trade-time.ts` 筛选分钟行情并校验定位时间。`recordedAt` 是录入时间，`at` 参与账本排序和交易配对，`timing` 描述图中位置和时间来源。旧流水缺少这些可选字段时沿用原时间。只有显式的 `executionTime` 会修改账本时间。备份校验要求标记与流水同日。

`portfolio/useTradeTiming.ts` 按模式、代码、日期及查询次数隔离异步响应，`TradeTime.tsx` 提供候选选择。主进程复用 `ipc/historical-intraday.ts` 的单日不复权分钟查询。图表通过 `hooks/useMarkerActions.ts` 选中同周期内对应方向的流水，`components/MarkerPlacement.tsx` 仅在定位期间接管指针。`trade-markers.ts` 共用分桶算法进行标记绘制和右键命中。

## 数据核对

`shared/domain/portfolio/reconciliation.ts` 根据费用状态、成交时间来源计算待核对交易，按分计算券商和本地余额差异。`renderer/features/portfolio/review/` 复用交易编辑弹窗，输入与对账快照只保留在当前页面。可用余额校准经确认后复用资金命令，核对本身不写入数据。

## 资金账本与资产记录

`main/ipc/funds.ts` 校验模式和资金命令，写入当前模式的 SQLite 档案成功后更新视图。`database/funds-schema.ts` 定义输入和备份白名单。备份写入版本 2，读取兼容版本 1。资金可选，历史档案不会自动创建账户。

`shared/domain/portfolio/funds.ts` 按启用时已有的交易 ID 区分期初持仓和新成交，结合手工资金记录推算余额。买卖不会另存第二份现金流水。`main/services/assets.ts` 随行情归档每个自然日最近一次有效的持仓价格，`asset-history.ts` 按当日持仓数量、现金和出入金时间重建资产及收益。修改数量后若历史价格不足，跳过该日期。资金页面、试算提示及资产曲线集中在 `renderer/features/portfolio/funds/`。

## 从一次持仓操作读代码

1. 在 `src/renderer/features/portfolio/TradeEditor.tsx` 提交交易。页面通过 `store/store.ts` 调用已有的桌面接口。
2. `src/shared/contracts/desktop.ts` 描述命令和返回值。preload 只暴露受限的 `window.desktop`，主进程的 `ipc/register.ts` 检查发送窗口。
3. `src/main/ipc/dispatch.ts` 将持仓命令交给 `ipc/portfolio.ts`。`shared/domain/portfolio/trade.ts` 校验数量、费用和成交时间，并生成新的账本。
4. 主进程先在同一 SQLite 事务内写入需更正的历史盈亏与当前组合。提交后再替换内存状态、清理缓存并更新订阅。失败时沿用旧状态。
5. `PortfolioPage.tsx` 通过 `portfolio-model.ts` 选择展示数据。市值、成本和盈亏由共享模块计算，格式化只影响显示。

## 行情和图表

- `main/providers/quote-provider.ts` 定义实时连接、订阅列表、快照和交易日查询。富途适配器在 `main/providers/futu/provider.ts`。模拟报价由本地定时器生成，无需授权。
- `main/services/subscriptions.ts` 计算自选与未清仓持仓的并集。仅分组的标的在分组可见时按需获取快照。
- `main/services/snapshots.ts` 处理补查、权限降级和收盘查询。跨模式返回的旧请求应丢弃。`market-session.ts` 把报价交给 `quotes.ts` 的 `applyQuote` 过滤旧数据，再由 `chart-session.ts` 处理形成中的 K 线，快照保留来源标识。
- 详情与 K 线保留单独的请求、缓存和分页接口。图表数据通过命令返回，避免随每次状态更新复制完整历史。
- `renderer/features/chart/ChartWorkspace.tsx` 管理用户交互和 React 生命周期，`utils/series.ts` 转换指标数据，`core/ChartController.ts` 调用 Lightweight Charts。交易标记由 `shared/domain/portfolio/trade-markers.ts` 生成。

### 图表数据流

盈亏分析由 `renderer/features/calendar/analysis/ProfitAnalysis.tsx` 组合。日历面板与独立工作区通过 `useAnalysis.ts` 共享展示偏好，放大复用 chart 布局和退出逻辑，不订阅个股详情。`useProfitChart.ts` 负责图表生命周期。主进程继续通过已有视图提供日快照和持仓流水，`shared/domain/portfolio/profit-analysis.ts` 汇总两种来源，`trip-analysis.ts` 按同股同日同方向聚合配对。仅在本地内存计算，不写回历史盈亏。

大窗个股周期由主进程 `chart-session.ts` 分行情模式保存在 SQLite。渲染层 `hooks/useChartViewport.ts` 维护本机视口，`utils/viewport.ts` 区分跟随最新和历史时间锚点。`components/RangeMeasure.tsx` 通过主图逻辑坐标定位分时点或 K 线，测量结果仅在当前图表有效。小窗沿用默认周期，不使用个股视口。

图表入口为 `src/renderer/features/chart/ChartWorkspace.tsx`，跨层共享类型在 `types.ts`。目录内使用相对导入，跨目录从 `@/` 引用。

| 目录 | 主要职责 |
| --- | --- |
| components | ChartCanvas 承载画布，ChartTooltip、ChartLegend 负责读数，ChartToolbar、ChartContextMenu 处理交互入口 |
| hooks | useChartData 取数和翻页，useChartViewport 恢复视口，useChartIndicators 和 useChartMarkers 派生指标及交易标记，useChartInstance 和 useChartRender 管实例与同步 |
| core | ChartController 协调图表。SeriesManager 管主图、价格线和标记，IndicatorManager 管叠加指标和副图，DrawingManager 管水平线和鼠标操作，PercentAxis 管右轴 |
| utils | series 转换行情和计算指标，markers 合并交易与极值标记，readout 选择十字光标读数，time 格式化时间 |

## 修改入口

| 要修改的功能 | 优先查看 |
| --- | --- |
| 窗口尺寸和布局恢复 | main/window/layout.ts |
| 持仓排序与展示 | renderer/features/portfolio/portfolio-model.ts |
| 日历与历史补费 | shared/domain/portfolio/daily-profit.ts、main/services/profit.ts |
| 做 T 统计 | shared/domain/portfolio/round-trip.ts |
| 自选与分组操作 | main/ipc/watchlist.ts |
| 交易时段、代码与涨跌幅 | shared/domain/market.ts |
| 字体、颜色和响应式布局 | renderer/styles/、renderer/fonts/ |

路径均相对 `src/`。`shared/positions.ts` 保留统一导出，方便现有调用者和测试继续使用。
