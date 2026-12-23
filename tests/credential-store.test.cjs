const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { mkdtemp, readFile, rmdir, unlink } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const { WindowsGrantStore } = require('../dist/credential-store.js');

test(
  'Windows 续期令牌加密落盘，另一个进程能恢复，旧版迁移不会覆盖已有授权',
  {
    skip: process.platform !== 'win32',
  },
  async context => {
    const directory = await mkdtemp(join(tmpdir(), 'ashare-grant-test-'));
    const file = join(directory, 'grant.dpapi');
    context.after(async () => {
      await unlink(file).catch(error => {
        if (error.code !== 'ENOENT') throw error;
      });
      await rmdir(directory);
    });

    const first = { clientId: 'old-client', refreshToken: 'synthetic-old-refresh-token' };
    const current = { clientId: 'current-client', refreshToken: 'synthetic-current-refresh-token' };
    const store = new WindowsGrantStore(file);
    assert.equal(await store.load(), undefined);
    assert.deepEqual(await store.save(first, true), first);
    assert.deepEqual(await store.save(current), current);
    assert.deepEqual(await store.save(first, true), current);

    const disk = await readFile(file);
    assert.equal(disk.includes(Buffer.from(current.refreshToken)), false);
    const testChild = `
    const { createHash } = require('node:crypto');
    const { WindowsGrantStore } = require(process.argv[1]);
    new WindowsGrantStore(process.argv[2]).load().then((grant) => {
      process.stdout.write(createHash('sha256').update(JSON.stringify(grant)).digest('hex'));
    }).catch(() => { process.exitCode = 1; });
  `;
    const actual = execFileSync(
      process.execPath,
      ['-e', testChild, require.resolve('../dist/credential-store.js'), file],
      { encoding: 'utf8', windowsHide: true, timeout: 15_000 },
    );
    const expected = createHash('sha256').update(JSON.stringify(current)).digest('hex');
    assert.equal(actual, expected);
  },
);
