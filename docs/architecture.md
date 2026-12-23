# 随笺架构

## 从一次持仓操作读代码

1. 在 `src/renderer/features/portfolio/TradeEditor.tsx` 提交交易。页面通过 `store/store.ts` 调用已有的桌面接口。
2. `src/shared/contracts/desktop.ts` 描述命令和返回值。preload 只暴露受限的 `window.desktop`，主进程的 `ipc/register.ts` 检查发送窗口。
3. `src/main/bootstrap.ts` 将持仓命令交给 `ipc/portfolio.ts`。`shared/domain/portfolio/trade.ts` 校验数量、费用和成交时间，并生成新的账本。
4. 主进程先在同一 SQLite 事务内写入需更正的历史盈亏与当前组合。提交后再替换内存状态、清理缓存并更新订阅。失败时沿用旧状态。
5. `PortfolioPage.tsx` 通过 `portfolio-model.ts` 选择展示数据。市值、成本和盈亏由共享模块计算，格式化只影响显示。

## 行情和图表

- `main/providers/quote-provider.ts` 定义实时连接、订阅列表、快照和交易日查询。富途适配器在 `main/providers/futu/provider.ts`。模拟报价由本地定时器生成，无需授权。
- `main/services/subscriptions.ts` 计算自选与未清仓持仓的并集。仅分组的标的在分组可见时按需获取快照。
- `main/services/snapshots.ts` 处理补查、权限降级和收盘查询。跨模式返回的旧请求应丢弃。报价由 `acceptQuote` 按交易所时间排序，快照保留来源标识。
- 详情与 K 线保留单独的请求、缓存和分页接口。图表数据通过命令返回，避免随每次状态更新复制完整历史。
- `renderer/features/chart/workspace.tsx` 管理用户交互和 React 生命周期，`series.ts` 转换指标数据，`controller.ts` 调用 Lightweight Charts。交易标记由 `shared/domain/portfolio/trade-markers.ts` 生成。

## 修改入口

| 要修改的功能 | 优先查看 |
| --- | --- |
| 窗口尺寸和布局恢复 | main/window/layout.ts |
| 持仓排序与展示 | renderer/features/portfolio/portfolio-model.ts |
| 日历与历史补费 | shared/domain/portfolio/daily-profit.ts、main/services/profit.ts |
| 做 T 统计 | shared/domain/portfolio/round-trip.ts |
| 自选与分组操作 | main/ipc/watchlist.ts |
| 交易时段、代码与涨跌幅 | shared/domain.ts |
| 字体、颜色和响应式布局 | renderer/styles/、renderer/fonts/ |

路径均相对 `src/`。`shared/positions.ts` 保留统一导出，方便现有调用者和测试继续使用。
