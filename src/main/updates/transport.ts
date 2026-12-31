import { setTimeout as delay } from 'node:timers/promises';
import { Readable, addAbortSignal } from 'node:stream';
import type { ClientRequest, IncomingMessage } from 'electron';
import { LATEST_MANIFEST, isVersion, newer, releaseUrl, UpdateError, verifySignedManifest } from './manifest';

const REDIRECT_LIMIT = 3;
const METADATA_LIMIT = 512 * 1024;
const ATTEMPT_TIMEOUT_MS = 10000;
const RETRY_DELAYS_MS = [500, 1500];
const RETRYABLE_STATUS = new Set([408, 500, 502, 503, 504]);
const ASSET_HOSTS = ['release-assets.githubusercontent.com', 'objects.githubusercontent.com'];

export function assetLocation(location: string) {
  if (!URL.canParse(location)) throw new UpdateError('更新下载地址不受信任。');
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

// GitHub 会先将 latest 指向同仓库的版本化清单，再跳转至附件服务器。
function validateRedirect(source: string, target: string, redirects: number) {
  if (redirects > REDIRECT_LIMIT) throw new UpdateError('下载重定向过多。');
  if (source === LATEST_MANIFEST && redirects === 1) {
    const version = target.split('/').at(-2)?.slice(1);
    if (isVersion(version) && target === releaseUrl(version, 'manifest')) return;
  }
  assetLocation(target);
}

export type UpdateRequest = (url: string, signal: AbortSignal, offset?: number) => Promise<Response>;

function readResponse(message: IncomingMessage, signal: AbortSignal) {
  const status = message.statusCode;
  if (status !== 200 && status !== 206) return new Response(null, { status });
  if (!(message instanceof Readable)) throw new UpdateError('无法读取更新数据流。');
  message.once('aborted', () => message.destroy(new Error('下载中断。')));
  const body = Readable.toWeb(addAbortSignal(signal, message)) as ReadableStream<Uint8Array>;
  const headers = new Headers();
  const range = message.headers['content-range'];
  if (range) headers.set('content-range', String(range));
  return new Response(body, { status, headers });
}

export function createUpdateRequest(open: (url: string) => ClientRequest): UpdateRequest {
  return (url, signal, offset = 0) =>
    new Promise<Response>((resolve, reject) => {
      signal.throwIfAborted();
      const client = open(url);
      const abort = () => {
        reject(signal.reason);
        client.abort();
      };
      signal.addEventListener('abort', abort, { once: true });
      client.once('close', () => signal.removeEventListener('abort', abort));
      client.on('error', reject);
      let redirects = 0;
      client.on('redirect', (_status, _method, target) => {
        try {
          validateRedirect(url, target, ++redirects);
          client.followRedirect();
        } catch (error) {
          reject(error);
          client.abort();
        }
      });
      client.once('response', message => {
        try {
          const response = readResponse(message, signal);
          resolve(response);
          if (!response.body) client.abort();
        } catch (error) {
          reject(error);
          client.abort();
        }
      });
      client.setHeader('User-Agent', 'Suijian-Updater');
      client.setHeader('Accept-Encoding', 'identity');
      if (offset) client.setHeader('Range', 'bytes=' + offset + '-');
      client.end();
    });
}

async function fetchManifest(signal: AbortSignal, request: UpdateRequest) {
  const response = await request(LATEST_MANIFEST, signal);
  if (response.status === 200 && response.body) return readMetadata(response.body);
  await response.body?.cancel();
  const message = '更新服务暂不可用（HTTP ' + response.status + '），请稍后重试。';
  if (RETRYABLE_STATUS.has(response.status)) throw new TemporaryServiceError(message);
  throw new UpdateError('获取更新清单失败（HTTP ' + response.status + '），请稍后重试。');
}

class TemporaryServiceError extends Error {}

async function readMetadata(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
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

export async function checkLatest(current: string, stop: AbortSignal, request: UpdateRequest) {
  for (let attempt = 0; ; attempt++) {
    stop.throwIfAborted();
    const signal = AbortSignal.any([stop, AbortSignal.timeout(ATTEMPT_TIMEOUT_MS)]);
    try {
      const input = await fetchManifest(signal, request);
      stop.throwIfAborted();
      const manifest = verifySignedManifest(input);
      return newer(manifest.version, current) ? manifest : undefined;
    } catch (error) {
      stop.throwIfAborted();
      if (error instanceof UpdateError) throw error;
      if (error instanceof SyntaxError) throw new UpdateError('更新清单格式错误。');
      if (attempt >= RETRY_DELAYS_MS.length) {
        if (error instanceof TemporaryServiceError) throw new UpdateError(error.message);
        const reason = signal.aborted ? '超时' : '失败';
        throw new UpdateError('获取更新清单' + reason + '，请检查网络或系统代理后重试。');
      }
      await delay(RETRY_DELAYS_MS[attempt], undefined, { signal: stop });
    }
  }
}
