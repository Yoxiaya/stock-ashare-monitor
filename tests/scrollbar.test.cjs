const { test } = require('node:test');
const { execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

test(
  'Windows 滚动条出现时内容宽度稳定，指标变化时图表位置及高度稳定，分割线不遮挡菜单，多层弹窗返回保留位置，日历可切换收益率',
  { skip: process.platform !== 'win32' },
  () => {
    const profile = mkdtempSync(join(tmpdir(), 'stock-scrollbar-'));
    try {
      const env = { ...process.env };
      delete env.ELECTRON_RUN_AS_NODE;
      execFileSync(
        require('electron'),
        [join(__dirname, 'fixtures', 'scrollbar.cjs'), '--user-data-dir=' + profile],
        {
          env,
          timeout: 20000,
          windowsHide: true,
        },
      );
    } finally {
      rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
    }
  },
);
