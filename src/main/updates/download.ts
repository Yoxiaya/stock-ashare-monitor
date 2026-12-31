import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { open, rename, rm, stat } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { releaseUrl, UpdateError, type Manifest } from './manifest';
import type { UpdateRequest } from './transport';

const RETRY_DELAYS_MS = [1000, 3000];
const IDLE_TIMEOUT_MS = 30000;
const REPORT_INTERVAL_MS = 400;
type Progress = (bytes: number, speed: number) => void;
interface Download {
  manifest: Manifest;
  path: string;
  signal: AbortSignal;
  progress: Progress;
  verifying: () => void;
}

export async function validInstaller(path: string, manifest: Manifest, signal: AbortSignal) {
  if (!existsSync(path) || (await stat(path)).size !== manifest.size) return false;
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path, { signal })) hash.update(chunk);
  return hash.digest('hex') === manifest.sha256;
}

function responseOffset(response: Response, offset: number, size: number) {
  if (response.status === 200) return 0;
  if (
    response.status === 206 &&
    response.headers.get('content-range') === 'bytes ' + offset + '-' + (size - 1) + '/' + size
  )
    return offset;
  throw new Error('服务器暂未提供完整下载。');
}

async function streamFile(
  body: ReadableStream<Uint8Array>,
  download: Download,
  offset: number,
  touch: () => void,
) {
  const { path, manifest, progress, signal } = download;
  const file = await open(path + '.part', offset ? 'a' : 'w');
  let bytes = offset,
    previous = offset,
    lastAt = Date.now();
  const reader = body.getReader();
  try {
    progress(offset, 0);
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      signal.throwIfAborted();
      touch();
      if (bytes + value.length > manifest.size) throw new UpdateError('安装包超过签名清单中的大小。');
      await file.writeFile(value);
      bytes += value.length;
      const now = Date.now();
      if (now - lastAt >= REPORT_INTERVAL_MS) {
        progress(bytes, Math.round(((bytes - previous) * 1000) / (now - lastAt)));
        previous = bytes;
        lastAt = now;
      }
    }
    if (bytes !== manifest.size) throw new Error('下载中断。');
    await file.sync();
    progress(bytes, 0);
  } finally {
    await file.close();
    reader.releaseLock();
  }
}

async function transfer(download: Download, fetchFile: UpdateRequest) {
  const { manifest, path, signal } = download;
  const part = path + '.part';
  const offset = existsSync(part) ? (await stat(part)).size : 0;
  if (offset === manifest.size) return;
  if (offset > manifest.size) await rm(part);
  const controller = new AbortController();
  const combined = AbortSignal.any([signal, controller.signal]);
  const timeout = setTimeout(() => controller.abort(), IDLE_TIMEOUT_MS);
  try {
    const response = await fetchFile(
      releaseUrl(manifest.version, 'installer'),
      combined,
      offset > manifest.size ? 0 : offset,
    );
    if (response.status === 416 && offset) {
      await rm(part, { force: true });
      throw new Error('断点已失效，重新下载。');
    }
    const start = responseOffset(response, offset, manifest.size);
    if (!response.body) throw new Error('安装包响应为空。');
    await streamFile(response.body, download, start, () => timeout.refresh());
  } finally {
    clearTimeout(timeout);
    controller.abort();
  }
}

export async function downloadInstaller(download: Download, fetchFile: UpdateRequest) {
  const { path, signal, manifest } = download;
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try {
      await transfer(download, fetchFile);
      break;
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof UpdateError) throw error;
      if (attempt >= RETRY_DELAYS_MS.length) throw new UpdateError('下载中断，请检查网络和磁盘空间后重试。');
      await delay(RETRY_DELAYS_MS[attempt], undefined, { signal });
    }
  }
  download.verifying();
  if (!(await validInstaller(path + '.part', manifest, signal))) {
    await rm(path + '.part', { force: true });
    throw new UpdateError('安装包校验失败，已移除损坏的下载。');
  }
  signal.throwIfAborted();
  await rename(path + '.part', path);
}
