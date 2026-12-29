# 本地开发

在 Windows 上推荐使用 Node.js 24 LTS。Node.js 22 需至少 22.13。首次运行先在项目根目录执行 `npm ci`。该命令会重建 node_modules。

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 界面热刷新，主进程和共享模块变更时重启 |
| `npm run typecheck` | 只检查类型 |
| `npm run lint` / `npm run lint:fix` | 检查或自动修复源码 |
| `npm run format` / `npm run format:check` | 格式化或只检查格式 |
| `npm test` | 类型检查、构建、运行 node:test 和 Windows 集成测试 |
| `npm run pack:win` | 生成当前架构的安装程序 |

开发版与安装版共用业务数据。运行前从托盘退出已有实例。调试持仓、授权和迁移时使用临时配置目录，参考 tests/fixtures/shared-profile.cjs。

## 首次获取 Electron

Windows 下 `npm test` 会先检查 Electron 可执行文件，缺失时先下载，再并行启动测试。首次运行 `npm start` 或 `npm run dev` 也可能触发下载。npm 注册表和 Electron 二进制下载源相互独立。

若默认下载源不可用，可在当前 PowerShell 会话中指定你信任的镜像后重试。以下示例只影响当前终端。

```powershell
$env:ELECTRON_MIRROR = 'https://npmmirror.com/mirrors/electron/'
npm test
```

## 验收

使用模拟数据检查 280 × 480 和 374 × 334 两种小窗、放大模式与大图返回。核对自选排序、分组折叠、交易录入和手续费补填、日历与图表标记。窗口改动还要检查托盘隐藏、恢复、退出。

证券索引由 scripts/update-stocks.mjs 和 scripts/update-etfs.mjs 生成。只在需要更新时执行，单独提交数据差异。

## 自动化

Windows checks 在推送和拉取请求时运行。手动运行 Build Windows installer 只生成工作流附件。普通分支推送不会创建 Release。

发布前同步 package.json、package-lock.json 和 CHANGELOG.md。更新记录使用独立的二级标题，例如 `## 0.6.0`。提交后创建对应标签，推送主分支与标签，例如 `git push --atomic origin main v0.6.0`。

推送 `v主版本.次版本.补丁号` 标签后，Build Windows installer 校验版本，运行检查和测试，在 Windows x64 打包。工作流通过 GitHub 自带的令牌创建草稿，附上本版更新记录、使用 Suijian 英文文件名前缀的安装程序和 SHA256SUMS.txt。发布前请在 Releases 中检查草稿，下载并核对校验值，然后手动发布。若上传中断，先检查是否已有同名草稿，避免重复创建。
