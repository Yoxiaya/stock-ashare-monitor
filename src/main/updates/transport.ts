import { LATEST_API, latestVersion, newer, releaseUrl, UpdateError, verifyManifest } from './manifest';

const REDIRECT_LIMIT = 3;
const METADATA_LIMIT = 512 * 1024;
const CHECK_TIMEOUT_MS = 20000;
const ASSET_HOSTS = ['release-assets.githubusercontent.com', 'objects.githubusercontent.com'];

export function assetLocation(location: string) {
  const url = new URL(location);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    !ASSET_HOSTS.includes(url.hostname)
  )
    throw new UpdateError('更新下载地址不受信任。');
  return url.href;
}

export async function request(url: string, signal: AbortSignal, offset = 0) {
  const headers = {
    'User-Agent': 'Suijian-Updater',
    'Accept-Encoding': 'identity',
    ...(offset ? { Range: 'bytes=' + offset + '-' } : {}),
  };
  let address = url;
  for (let redirects = 0; redirects <= REDIRECT_LIMIT; redirects++) {
    const response = await fetch(address, { redirect: 'manual', headers, signal });
    if (response.status < 300 || response.status >= 400) return response;
    await response.body?.cancel();
    address = assetLocation(response.headers.get('location') ?? '');
  }
  throw new UpdateError('下载重定向过多。');
}

async function metadata(url: string, signal: AbortSignal) {
  const response = await request(url, signal);
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel();
    throw new UpdateError('无法取得正式版信息，请稍后重试。');
  }
  const reader = response.body.getReader();
  const output = Buffer.alloc(METADATA_LIMIT);
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(output.toString('utf8', 0, length)) as unknown;
      if (length + value.length > METADATA_LIMIT) throw new UpdateError('更新信息过大。');
      output.set(value, length);
      length += value.length;
    }
  } finally {
    await reader.cancel();
  }
}

export async function checkLatest(current: string, stop: AbortSignal) {
  const signal = AbortSignal.any([stop, AbortSignal.timeout(CHECK_TIMEOUT_MS)]);
  const version = latestVersion(await metadata(LATEST_API, signal));
  if (!newer(version, current)) return;
  const manifest = verifyManifest(await metadata(releaseUrl(version, 'manifest'), signal), current);
  if (manifest.version !== version) throw new UpdateError('清单与发布版本不一致。');
  return manifest;
}
