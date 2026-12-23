# A 股盯盘维护指南

本指南适用于整个项目。应用运行在 Windows 上，使用 Electron、TypeScript 和 SQLite，通过富途云端 WebSocket 接收沪深行情。维护时优先保证报价和盈亏准确、用户数据完整、授权信息保密。

## 从哪里开始

先根据改动范围阅读对应源码和测试。复现问题时记录运行环境（开发或普通）、行情模式（模拟或实盘）和窗口布局（小窗或放大）。

| 改动范围 | 入口与职责 |
| --- | --- |
| 代码格式转换、交易时段、涨跌幅、越线判断 | `src/shared/domain.ts` 中的 `normalizeSymbol`、`sessionStatus`、`quoteValue`、`Crossings` |
| 行情接入 | `src/main/providers/futu/feed.ts` 处理富途协议、鉴权、订阅与报价解析。沿 `src/main/bootstrap.ts` 的 `acceptQuote` 追踪行情如何更新走势和形成中 K 线 |
| 本地状态与系统集成 | `src/main/bootstrap.ts` 管理 SQLite、模式切换、IPC、窗口、托盘和系统通知 |
| 浏览器授权与凭据 | `src/main/providers/futu/oauth.ts` 处理 OAuth，`src/main/providers/futu/credential-store.ts` 负责 Windows 凭据存储 |
| 界面与进程通信 | `src/preload/index.ts` 暴露 `window.desktop`，`src/renderer/app/App.tsx` 组合页面，业务界面在 `src/renderer/features/`，通信类型在 `src/shared/contracts/desktop.ts` |
| 构建与开发刷新 | `scripts/build.mjs` 负责打包及复制静态资源，`scripts/dev.mjs` 负责监听变化和重启 |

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
- 开发和普通模式共用打包版业务数据库、单实例锁与富途授权，保留旧开发库，不自动覆盖打包版数据。模拟与实盘分别保存自选、分组（一只股票可多归属，`pinned` 表示是否在首页自选）、各页排序方式和最近 500 条提醒记录。调整存储结构时验证旧数据可读，避免用清空数据库解决兼容问题。
- 实时订阅范围是首页自选与未清仓持仓。只属于分组的股票按需查询快照。清仓后保留流水。持仓金额计算在 `src/shared/domain/portfolio/`，修改后验证费率、持仓精度、盈亏日历及事务回滚。
- Windows 续期令牌由 DPAPI 加密保存。迁移旧授权时保留已有新授权。日志、错误提示、界面状态和测试样例中不得包含真实令牌、授权码或完整回调地址。

## 编码与审查

- 界面使用 React 19 + Zustand + Ant Design + CSS Modules，K 线图使用 Lightweight Charts v5。本环境的 esbuild 二进制存在解析缺陷（0.25.12 与 0.28.2 均复现）：TSX 片段内 `{cond && <nav>…}</>`、以及「元组 + 内联字符串联合」的泛型类型会被误报；已用具名类型/变量提取绕开，升级 esbuild 后可复查是否还原。

- 遵循现有 TypeScript 严格模式、两空格缩进、单引号和命名导出。优先用明确类型和联合类型处理分支，外部数据先校验再使用，避免 `any`。
- 函数名表达动作，变量名体现业务含义和单位。用提前返回减少嵌套，提取有业务含义的阈值和重复逻辑。注释说明容易被误改的原因。
- 异步流程优先使用 `async/await`。向用户提供简洁的中文错误提示，去除敏感信息和临时调试输出。重连或切换模式时检查旧连接、定时器和监听器是否已清理。
- 让计算逻辑可独立测试。优先向函数传入时间和行情，避免在界面中重复计算提醒条件。修改范围聚焦当前任务。

## 交付前验证

- [ ] 代码改动后运行 `npm run lint`、`npm run format:check` 和 `npm test`。修复缺陷时补充能复现问题的回归用例。
- [ ] 行情或提醒改动在 `tests/monitor.test.cjs` 中使用固定时间、构造报价和模拟 WebSocket，覆盖相关边界与异常路径。
- [ ] 凭据改动在 Windows 上运行 `tests/credential-store.test.cjs`，使用临时目录和虚构令牌验证加密、跨进程恢复与迁移。其他平台会跳过该测试。
- [ ] 界面改动在开发模式下检查280 × 480、374 × 334 小窗和放大布局。用模拟行情检查持仓、交易流水、日历与 K 线，切换布局后确认状态一致。
- [ ] 窗口或通知改动检查关闭后隐藏到托盘、从托盘恢复和退出。分别核对应用内记录与 Windows 通知，系统设置可能影响通知显示。
- [ ] 用户操作、依赖要求或启动方式变化时同步更新 `README.md`。交付时说明实际执行的检查、结果及未验证项。
