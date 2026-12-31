const { test } = require('node:test');
const { execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

test(
  '图表成本线随视口、隐私和清仓更新，买卖标记展示交易与做 T 盈亏，大窗支持区间测量与视图记忆',
  { skip: process.platform !== 'win32' },
  () => checkWindow('chart-cost.cjs'),
);
test(
  'Windows 滚动条出现时内容宽度稳定，指标变化时图表位置及高度稳定，分割线不遮挡菜单，多层弹窗返回保留位置，日历可切换收益率',
  { skip: process.platform !== 'win32' },
  () => checkWindow('scrollbar.cjs'),
);
test('盈亏分析小窗、放大复盘、筛选与隐私', { skip: process.platform !== 'win32' }, () =>
  checkWindow('profit-analysis.cjs'),
);
test('极简窗口切换与快捷键冲突、置顶、透明度、穿透和托盘恢复', { skip: process.platform !== 'win32' }, () =>
  checkWindow('window-tools.cjs'),
);
test('关于与更新在两种小窗和放大布局显示进度、提示和安装入口', { skip: process.platform !== 'win32' }, () =>
  checkWindow('updates.cjs'),
);
test('资金管理三种布局、行情、资金流水与隐私', { skip: process.platform !== 'win32' }, () =>
  checkWindow('funds.cjs'),
);
test('数据核对三种布局、编辑待确认交易与校准确认', { skip: process.platform !== 'win32' }, () =>
  checkWindow('review.cjs'),
);
test('持仓周期三种布局、工具和个股入口、曲线与隐私', { skip: process.platform !== 'win32' }, () =>
  checkWindow('holding-review.cjs'),
);
test('分组走势三种布局、五档周期、成分股排序与大窗对比', { skip: process.platform !== 'win32' }, () =>
  checkWindow('group-trend.cjs'),
);
function checkWindow(fixture) {
  const profile = mkdtempSync(join(tmpdir(), 'stock-scrollbar-'));
  try {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    execFileSync(require('electron'), [join(__dirname, 'fixtures', fixture), '--user-data-dir=' + profile], {
      env,
      timeout: 60000,
      windowsHide: true,
    });
  } finally {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
}
