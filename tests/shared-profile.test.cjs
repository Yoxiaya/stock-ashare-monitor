const { test } = require('node:test');
const { execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync, readFileSync, existsSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const assert = require('node:assert/strict');

test('开发版与普通版共用自选，持仓保存失败可回滚并重试', { skip: process.platform !== 'win32' }, () => {
  const root = mkdtempSync(join(tmpdir(), 'suijian-profile-'));
  try {
    const env = { ...process.env, TEST_PROFILE_ROOT: root };
    delete env.ELECTRON_RUN_AS_NODE;
    for (const step of ['normal', 'dev', 'verify']) {
      const args = [join(__dirname, 'fixtures', 'shared-profile.cjs')];
      if (step === 'dev') args.push('--ashare-monitor-dev');
      execFileSync(require('electron'), args, {
        env: { ...env, TEST_STEP: step },
        timeout: 20000,
        windowsHide: true,
      });
      assert.equal(readFileSync(join(root, 'done'), 'utf8'), step);
    }
    assert.equal(existsSync(join(root, 'A股盯盘 Dev', 'monitor.sqlite')), false);
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  }
});
