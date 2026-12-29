const { test } = require('node:test');
const { execFileSync } = require('node:child_process');
const {
  mkdtempSync,
  rmSync,
  readFileSync,
  existsSync,
  writeFileSync,
  readdirSync,
  renameSync,
  mkdirSync,
} = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const assert = require('node:assert/strict');

const { createHash } = require('node:crypto');
const { chinaClock } = require('../dist/domain.js');
function seedRetention(directory) {
  const daily = readdirSync(directory).find(name => name.startsWith('daily-'));
  const content = readFileSync(join(directory, daily), 'utf8');
  const { data } = JSON.parse(content);
  const older = days => {
    const createdAt = data.createdAt - days * 86400000;
    const old = { ...data, createdAt };
    const checksum = createHash('sha256').update(JSON.stringify(old)).digest('hex');
    const path = join(directory, 'daily-' + chinaClock(createdAt).date + '.suijian');
    writeFileSync(path, JSON.stringify({ data: old, checksum }));
    return path;
  };
  const expired = older(30);
  const retained = older(29);
  const manual = join(directory, 'manual.suijian');
  writeFileSync(manual, content);
  return () => {
    assert.equal(existsSync(expired), false);
    assert.equal(existsSync(retained), true);
    assert.equal(readFileSync(manual, 'utf8'), content);
    assert.equal(readFileSync(join(directory, daily), 'utf8'), content);
  };
}

test(
  '跨模式共享数据库，验证持仓事务、备份轮换、恢复回滚、导出与撤销',
  { skip: process.platform !== 'win32' },
  () => {
    const root = mkdtempSync(join(tmpdir(), 'suijian-profile-'));
    try {
      const env = { ...process.env, TEST_PROFILE_ROOT: root };
      delete env.ELECTRON_RUN_AS_NODE;
      let checkRetention;
      for (const step of ['normal', 'dev', 'verify']) {
        const args = [join(__dirname, 'fixtures', 'shared-profile.cjs')];
        if (step === 'dev') args.push('--ashare-monitor-dev');
        execFileSync(require('electron'), args, {
          env: { ...env, TEST_STEP: step },
          timeout: 20000,
          windowsHide: true,
        });
        assert.equal(readFileSync(join(root, 'done'), 'utf8'), step);
        if (step === 'normal') {
          const profile = join(root, '随笺');
          checkRetention = seedRetention(join(profile, 'backups'));
          writeFileSync(join(profile, 'migration-marker'), 'preserve');
          renameSync(profile, join(root, 'A股盯盘'));
          mkdirSync(profile);
        }
        if (step === 'dev') {
          checkRetention();
          assert.equal(existsSync(join(root, 'A股盯盘')), false);
          assert.equal(readFileSync(join(root, '随笺', 'migration-marker'), 'utf8'), 'preserve');
        }
      }
      assert.equal(existsSync(join(root, 'A股盯盘 Dev', 'monitor.sqlite')), false);
    } finally {
      rmSync(root, { recursive: true, force: true, maxRetries: 5 });
    }
  },
);
