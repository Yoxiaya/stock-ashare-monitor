const { test, after, before } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { Readable } = require('node:stream');
const fs = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { setTimeout: pause } = require('node:timers/promises');
const { generateKeyPairSync } = require('node:crypto');
const { build } = require('esbuild');
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const publicDer = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
const directory = fs.mkdtempSync(join(tmpdir(), 'suijian-update-'));
after(() => fs.rmSync(directory, { force: true, recursive: true, maxRetries: 4 }));

// 使用一次性公钥，生产客户端不提供替换信任根的选项。
const fixture = join(directory, 'fixture.cjs');
fs.writeFileSync(
  join(directory, 'public-key.js'),
  'export const UPDATE_PUBLIC_KEY=' + JSON.stringify(publicDer),
);
let api, name;
before(async () => {
  await build({
    stdin: {
      contents:
        ['manifest', 'install', 'preferences', 'transport', 'download', 'manager']
          .map(name => "export * from './src/main/updates/" + name + "';")
          .join('\n') + "export * from './src/main/database/settings';",
      resolveDir: process.cwd(),
    },
    bundle: true,
    platform: 'node',
    outfile: fixture,
    plugins: [
      {
        name: 'test-key',
        setup(builder) {
          builder.onResolve({ filter: /^\.\/public-key$/ }, () => ({
            path: join(directory, 'public-key.js'),
          }));
        },
      },
    ],
  });
  api = require(fixture);
  name = api.installerName(version);
});
const version = '0.12.0',
  current = '0.11.0';
const bytes = Buffer.from('Suijian test installer');
async function signed() {
  const { signUpdate } = await import('../scripts/sign-update.mjs');
  fs.writeFileSync(join(directory, name), bytes);
  fs.writeFileSync(join(directory, 'release-notes.md'), '版本说明');
  const key = privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64');
  await signUpdate(directory, version, key, publicDer);
  return JSON.parse(fs.readFileSync(join(directory, 'update.json'), 'utf8'));
}

test('只接受更新的正式版本，拒绝跳转到外部站点', () => {
  assert.equal(api.newer('0.10.0', '0.9.9'), true);
  assert.equal(api.newer('1.0.0', '1.0.0'), false);
  assert.equal(api.newer('0.9.0', '0.11.0'), false);
  assert.throws(() => api.newer('1.0.0-beta', current));
  for (const url of [
    'https://example.org/setup',
    'http://release-assets.githubusercontent.com/setup',
    'https://objects.githubusercontent.com.evil.test',
  ])
    assert.throws(() => api.assetLocation(url));
});
test('签名脚本与客户端互通，版本、说明、大小、摘要和签名均不可篡改', async () => {
  const manifest = await signed();
  assert.deepEqual(api.verifyManifest(manifest, current), manifest);
  for (const patch of [
    { notes: '改动' },
    { size: 100 },
    { version: '1.0.0' },
    { sha256: '0'.repeat(64) },
    { signature: 'invalid' },
  ])
    assert.throws(() => api.verifyManifest({ ...manifest, ...patch }, current));
  assert.throws(() => api.verifyManifest(manifest, version));
});
function mockClient() {
  const headers = new Map();
  const client = Object.assign(new EventEmitter(), {
    headers,
    setHeader: (key, value) => headers.set(key, value),
    end() {},
    abort: () => client.emit('close'),
    followRedirect: () => client.emit('follow'),
  });
  return client;
}

test('更新请求验证跳转后保持续传范围并流式读取', async t => {
  const client = mockClient();
  const follow = t.mock.fn();
  client.on('follow', follow);
  const pending = api.createUpdateRequest(() => client)(api.LATEST_MANIFEST, new AbortController().signal, 3);
  client.emit('redirect', 302, 'GET', 'https://release-assets.githubusercontent.com/file');
  assert.equal(follow.mock.callCount(), 1);
  assert.equal(client.headers.get('Range'), 'bytes=3-');
  assert.equal(client.headers.get('Accept-Encoding'), 'identity');
  client.emit(
    'response',
    Object.assign(Readable.from([Buffer.from('ok')], { objectMode: false }), {
      statusCode: 206,
      headers: { 'content-range': ['bytes 3-4/5'] },
    }),
  );
  const response = await pending;
  assert.equal(response.headers.get('content-range'), 'bytes 3-4/5');
  assert.equal(await response.text(), 'ok');
  client.emit('close');
});

test('拒绝外部跳转和过多跳转，取消检查终止请求', async () => {
  for (const reason of ['外部', '循环', '取消']) {
    const client = mockClient();
    const controller = new AbortController();
    let closed = false;
    client.on('close', () => {
      closed = true;
    });
    const pending = api.createUpdateRequest(() => client)(api.LATEST_MANIFEST, controller.signal);
    if (reason === '取消') controller.abort();
    if (reason === '外部') client.emit('redirect', 302, 'GET', 'https://example.org/file');
    if (reason === '循环')
      for (let i = 0; i < 4; i++)
        client.emit('redirect', 302, 'GET', 'https://objects.githubusercontent.com/file');
    await assert.rejects(pending, /不受信任|重定向过多|AbortError/);
    assert.ok(closed);
  }
});

test('只允许最新清单首次跳至同仓库正式版本清单', async () => {
  const target = api.releaseUrl(version, 'manifest');
  for (const url of [
    target.replace('Yoxiaya', 'other'),
    target + '?url=x',
    target.replace(version, '1.0.0-beta'),
    api.releaseUrl(version, 'installer'),
  ]) {
    const client = mockClient();
    const pending = api.createUpdateRequest(() => client)(api.LATEST_MANIFEST, new AbortController().signal);
    client.emit('redirect', 302, 'GET', url);
    await assert.rejects(pending, /不受信任/);
  }
  const client = mockClient();
  const pending = api.createUpdateRequest(() => client)(api.LATEST_MANIFEST, new AbortController().signal);
  let follows = 0;
  client.on('follow', () => follows++);
  client.emit('redirect', 302, 'GET', target);
  assert.equal(follows, 1);
  client.emit('redirect', 302, 'GET', target);
  await assert.rejects(pending, /不受信任/);
});

test('同版和旧版清单均先验签，禁止降级', async () => {
  const manifest = await signed();
  for (const local of [version, '1.0.0']) {
    const check = data =>
      api.checkLatest(local, new AbortController().signal, async () => Response.json(data));
    assert.equal(await check(manifest), undefined);
    await assert.rejects(check({ ...manifest, notes: '修改' }), /签名/);
  }
});

test('临时网络和服务故障重试成功，连续失败隐藏敏感详情', async () => {
  const manifest = await signed();
  let count = 0;
  const result = await api.checkLatest(current, new AbortController().signal, async () => {
    if (++count === 1) throw new Error('offline');
    if (count === 2) return new Response(null, { status: 503 });
    return Response.json(manifest);
  });
  assert.deepEqual(result, manifest);
  assert.equal(count, 3);
  const failed = async () => {
    throw new Error('https://example.org/private');
  };
  await assert.rejects(api.checkLatest(current, new AbortController().signal, failed), {
    message: '获取更新清单失败，请检查网络或系统代理后重试。',
  });
});

test('拒绝访问、清单格式错误或签名异常不重试，取消可中止等待', async () => {
  for (const response of [new Response(null, { status: 403 }), new Response('{'), Response.json({})]) {
    let calls = 0;
    await assert.rejects(
      api.checkLatest(current, new AbortController().signal, async () => {
        calls++;
        return response;
      }),
      /403|格式|签名/,
    );
    assert.equal(calls, 1);
  }
  const controller = new AbortController();
  let attempts = 0;
  const pending = api.checkLatest(current, controller.signal, async () => {
    attempts++;
    return new Response(null, { status: 503 });
  });
  await pause(10);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(attempts, 1);
});

function requestFor(manifest, path, controller = new AbortController()) {
  return { manifest, path, signal: controller.signal, progress() {}, verifying() {} };
}
test('断点续传校验 Content-Range，服务器忽略 Range 时从头下载', async () => {
  const manifest = await signed();
  for (const partial of [true, false]) {
    const path = join(directory, 'resume' + partial);
    fs.writeFileSync(path + '.part', bytes.subarray(0, 4));
    await api.downloadInstaller(requestFor(manifest, path), async (url, signal, offset) => {
      assert.equal(offset, 4);
      if (!partial) return new Response(bytes);
      return new Response(bytes.subarray(4), {
        status: 206,
        headers: { 'content-range': 'bytes 4-' + (bytes.length - 1) + '/' + bytes.length },
      });
    });
    assert.deepEqual(fs.readFileSync(path), bytes);
  }
});
test('校验失败禁止安装，取消保留断点，自动重试可恢复', async () => {
  const manifest = await signed();
  const path = join(directory, 'retry');
  await assert.rejects(
    api.downloadInstaller(requestFor(manifest, path), async () => new Response(Buffer.alloc(bytes.length))),
    /校验失败/,
  );
  assert.equal(fs.existsSync(path + '.part'), false);
  const controller = new AbortController();
  fs.writeFileSync(path + '.part', bytes.subarray(0, 3));
  controller.abort();
  await assert.rejects(
    api.downloadInstaller(requestFor(manifest, path, controller), async () =>
      assert.fail('取消后仍发起请求'),
    ),
    { name: 'AbortError' },
  );
  let count = 0;
  await api.downloadInstaller(requestFor(manifest, path), async (url, signal, offset) => {
    assert.equal(offset, 3);
    if (++count === 1) throw Error('模拟断线');
    return new Response(bytes);
  });
  assert.equal(count, 2);
  fs.writeFileSync(join(directory, name), Buffer.alloc(bytes.length));
  await assert.rejects(
    api.verifyForInstall(directory, manifest, current, new AbortController().signal),
    /损坏/,
  );
});

async function until(predicate) {
  const limit = Date.now() + 3000;
  while (!predicate()) {
    if (Date.now() > limit) throw Error('等待更新状态超时');
    await pause(10);
  }
}
function setup(overrides = {}) {
  const events = [];
  const services = {
    current,
    directory,
    supported: true,
    settings: api.settingsFrom({}),
    save() {},
    publish() {},
    cached: () => null,
    cache() {},
    openRelease: async () => {},
    quit: () => events.push('quit'),
    prepare: () => events.push('backup'),
    launch: async (path, restart) => events.push(restart ? 'restart' : 'exit'),
    failedExit: () => events.push('failed'),
    ...overrides,
  };
  const manager = new api.UpdateManager(services);
  return { manager, events };
}
test('已缓存安装包重启后重新验签，立即更新先备份，托盘退出不重启', async t => {
  const manifest = await signed();
  for (const exit of [true, false]) {
    const { manager, events } = setup({
      cached: () => manifest,
      settings: api.settingsFrom({ onExit: exit }),
    });
    t.after(() => manager.stop());
    manager.start();
    await until(() => manager.view.phase === 'ready');
    if (exit) manager.quitFromTray();
    else manager.handle({ type: 'update', action: 'install' });
    await until(() => events.includes('quit'));
    assert.deepEqual(events, ['backup', exit ? 'exit' : 'restart', 'quit']);
  }
});
test('备份失败不启动安装，开发版拒绝更新，跳过后不在退出时安装', async t => {
  const manifest = await signed();
  const { manager, events } = setup({
    cached: () => manifest,
    settings: api.settingsFrom({ onExit: true }),
    prepare() {
      throw new api.UpdateError('备份失败');
    },
  });
  t.after(() => manager.stop());
  manager.start();
  await until(() => manager.view.phase === 'ready');
  manager.handle({ type: 'update', action: 'install' });
  await until(() => manager.view.message === '备份失败');
  assert.deepEqual(events, []);
  manager.handle({ type: 'update', action: 'skip' });
  assert.equal(manager.view.badge, false);
  manager.quitFromTray();
  assert.deepEqual(events, ['quit']);
  assert.ok(setup({ supported: false }).manager.handle({ type: 'update', action: 'install' }).error);
});
test('正式版检查只请求固定仓库，验签后可自动下载，失败不覆盖旧缓存', async t => {
  const manifest = await signed();
  fs.unlinkSync(join(directory, name));
  let cached,
    broken = false;
  const calls = [];
  const request = async url => {
    calls.push(url);
    if (url === api.LATEST_MANIFEST) return Response.json(broken ? { ...manifest, notes: '篡改' } : manifest);
    if (url === api.releaseUrl(version, 'installer')) return new Response(bytes);
    throw Error('错误地址');
  };
  const { manager } = setup({
    request,
    cache: value => {
      cached = value;
    },
    settings: api.settingsFrom({ autoDownload: true }),
  });
  t.after(() => manager.stop());
  manager.handle({ type: 'update', action: 'check' });
  await until(() => manager.view.phase === 'ready');
  assert.equal(manager.view.bytes, bytes.length);
  assert.deepEqual(cached, manifest);
  assert.deepEqual(calls, [
    'https://github.com/Yoxiaya/stock-ashare-monitor/releases/latest/download/update.json',
    api.releaseUrl(version, 'installer'),
  ]);
  broken = true;
  manager.handle({ type: 'update', action: 'check' });
  await until(() => manager.view.message?.includes('签名'));
  assert.equal(manager.view.phase, 'ready');
  assert.deepEqual(cached, manifest);
});
test('安装未完成时保留缓存，关闭退出安装以避免重复尝试', async t => {
  const manifest = await signed();
  const { manager, events } = setup({
    cached: () => manifest,
    settings: api.settingsFrom({ pending: version, onExit: true }),
  });
  t.after(() => manager.stop());
  manager.start();
  await until(() => manager.view.phase === 'ready');
  assert.match(manager.view.result, /未完成/);
  assert.equal(manager.view.preferences.onExit, false);
  manager.quitFromTray();
  assert.deepEqual(events, ['quit']);
});
test('升级成功核对版本，清理本应用旧缓存，保留其它文件和升级前备份', async t => {
  const manifest = await signed();
  const { manager } = setup({
    current: version,
    settings: api.settingsFrom({ pending: version }),
    cached: () => manifest,
  });
  t.after(() => manager.stop());
  api.openSettings(':memory:');
  api.protectData(join(directory, 'backups'));
  assert.ok(fs.readdirSync(join(directory, 'backups')).some(file => file.startsWith('before-update-')));
  manager.start();
  await until(() => manager.view.result?.includes(version));
  assert.equal(fs.existsSync(join(directory, name)), false);
  assert.ok(fs.existsSync(fixture));
});
