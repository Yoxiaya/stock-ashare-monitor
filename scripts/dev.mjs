import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { watch } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import electron from 'electron';
import { buildProject } from './build.mjs';

const output = resolve('dist-dev');
const pending = new Set();
const electronArgs = process.argv.slice(2);
let child;
let watcher;
let timer;
let rebuilding = false;
let needsRestart = false;
let restarting = false;
let stopping = false;
let stopPending;

function signalApp(action) {
  return writeFile(join(output, '.electron-' + action), '');
}

function launch() {
  const processHandle = spawn(electron, [output, '--ashare-monitor-dev', ...electronArgs], {
    stdio: 'inherit',
  });
  child = processHandle;
  processHandle.once('error', error => {
    console.error('[dev] Electron 启动失败', error);
    void shutdown(1);
  });
  processHandle.once('exit', code => {
    if (child === processHandle) child = undefined;
    if (!restarting && !stopping) void shutdown(code ?? 0);
  });
}

async function stopApp() {
  if (stopPending) return stopPending;
  const running = child;
  if (!running?.pid || running.exitCode !== null || running.signalCode !== null) return;
  stopPending = requestStop(running).finally(() => {
    stopPending = undefined;
  });
  return stopPending;
}

async function requestStop(running) {
  const exited = once(running, 'exit');
  try {
    await signalApp('quit');
  } finally {
    await Promise.race([exited, delay(1500, undefined, { ref: false })]);
    if (running.exitCode === null && running.signalCode === null) {
      running.kill();
      await exited;
    }
  }
}

async function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  clearTimeout(timer);
  watcher?.close();
  await stopApp().catch(error => console.error('[dev] Electron 退出失败', error));
}

function debounce() {
  clearTimeout(timer);
  timer = setTimeout(() => void rebuild(), 100);
}

async function rebuild() {
  if (rebuilding || stopping || !pending.size) return;
  rebuilding = true;
  needsRestart ||= [...pending].some(file => file.split(/[\\/]/, 1)[0] !== 'renderer');
  pending.clear();
  try {
    await buildProject(output, !needsRestart);
    if (stopping) return;
    if (needsRestart) {
      restarting = true;
      await stopApp();
      restarting = false;
      if (stopping) return;
      launch();
      needsRestart = false;
      console.log('[dev] 主进程已重启');
    } else {
      await signalApp('reload');
      console.log('[dev] 界面已刷新');
    }
  } catch (error) {
    restarting = false;
    console.error('[dev] 更新失败，保存修复后会重试。', error);
  } finally {
    rebuilding = false;
    if (pending.size && !stopping) debounce();
  }
}

process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());

await mkdir(output, { recursive: true });
await writeFile(
  join(output, 'package.json'),
  JSON.stringify({
    name: 'ashare-monitor-dev',
    productName: '随笺 Dev',
    version: '0.0.0',
    main: 'main.js',
  }),
);
await buildProject(output);

if (!stopping) {
  launch();
  watcher = watch('src', { recursive: true }, (_event, file) => {
    if (file && !/\.(?:tsx?|html|css|png|svg|woff2)$/.test(file)) return;
    pending.add(file ?? '');
    debounce();
  });
  watcher.on('error', error => {
    console.error('[dev] 无法监听源文件', error);
    void shutdown(1);
  });
  console.log('[dev] 正在监听 src，按 Ctrl+C 退出');
}
