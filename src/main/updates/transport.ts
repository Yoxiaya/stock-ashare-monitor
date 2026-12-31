import { Readable, addAbortSignal } from 'node:stream';
import type { ClientRequest, IncomingMessage } from 'electron';
import { LATEST_API, latestVersion, newer, releaseUrl, UpdateError, verifyManifest } from './manifest';

const REDIRECT_LIMIT = 3;
const METADATA_LIMIT = 512 * 1024;
const CHECK_TIMEOUT_MS = 20000;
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
          if (++redirects > REDIRECT_LIMIT) throw new UpdateError('下载重定向过多。');
          assetLocation(target);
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

async function metadata(url: string, signal: AbortSignal, request: UpdateRequest) {
  const stage = url === LATEST_API ? '版本信息' : '更新清单';
  try {
    const response = await request(url, signal);
    if (response.status !== 200 || !response.body) {
      await response.body?.cancel();
      throw new UpdateError('获取' + stage + '失败（HTTP ' + response.status + '）。');
    }
    return await readMetadata(response.body);
  } catch (error) {
    if (error instanceof UpdateError) throw error;
    if (error instanceof SyntaxError) throw new UpdateError(stage + '格式错误。');
    const reason = signal.aborted ? '超时' : '失败';
    throw new UpdateError('获取' + stage + reason + '，请检查网络或系统代理后重试。');
  }
}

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
  const signal = AbortSignal.any([stop, AbortSignal.timeout(CHECK_TIMEOUT_MS)]);
  const version = latestVersion(await metadata(LATEST_API, signal, request));
  if (!newer(version, current)) return;
  const manifest = verifyManifest(await metadata(releaseUrl(version, 'manifest'), signal, request), current);
  if (manifest.version !== version) throw new UpdateError('清单与发布版本不一致。');
  return manifest;
}
