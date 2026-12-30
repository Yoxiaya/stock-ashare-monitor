const { app, globalShortcut, Tray, screen } = require('electron');
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');
const callbacks = new Map();
let tray;
const setMenu = Tray.prototype.setContextMenu;
Tray.prototype.setContextMenu = function (menu) {
  tray = this;
  return setMenu.call(this, menu);
};
// 测试不抢占用户全局按键，通过回调验证主进程行为。
globalShortcut.register = (key, cb) => {
  if (key === 'Alt+X') return false;
  callbacks.set(key, cb);
  return true;
};
globalShortcut.unregister = key => callbacks.delete(key);
async function check(win) {
  const js = code => win.webContents.executeJavaScript(code);
  const send = input => js('window.desktop.run(' + JSON.stringify({ type: 'window-tools', ...input }) + ')');
  const read = () => js('window.desktop.getState()');
  async function wait(find) {
    const end = Date.now() + 6000;
    while (!(await find())) {
      if (Date.now() > end)
        throw Error(
          '等待窗口状态超时 ' +
            find +
            ' visible=' +
            win.isVisible() +
            ' ' +
            (await js('document.body.innerText.slice(0,80)')),
        );
      await delay(50);
    }
  }
  async function capture(name) {
    if (!process.env.TEST_MINI_SHOTS) return;
    await delay(1150);
    writeFileSync(
      join(process.env.TEST_MINI_SHOTS, name + '.png'),
      (await win.webContents.capturePage()).toPNG(),
    );
  }
  await wait(() => js('!!document.querySelector("#settings")'));
  if (!win.isVisible()) win.showInactive();
  const base = await read();
  assert.equal(base.mode, 'demo');
  assert.equal(base.windowTools.passthrough, false);
  const keys = base.windowTools.prefs.keys;
  const initial = win.getBounds();
  const context = { win, keys, initial, base, read, js, send, wait, capture };
  await checkControls(context);
  await checkEffects(context);
  app.quit();
}
async function checkControls({ win, keys, initial, base, read, js, send, wait, capture }) {
  await capture('main');
  await js('document.querySelector("#settings").click()');
  await wait(() => js('!!document.querySelector("#appearance")'));
  await js('document.querySelector("#appearance").click()');
  await wait(() => js('!!document.querySelector("details summary")'));
  await capture('settings');
  await js('document.querySelector(".ant-modal-close").click()');
  await wait(() => js('!document.querySelector(".ant-modal-wrap:not([style*=\\"display\\: none\\"])")'));
  await delay(300);
  const conflict = await send({ action: 'prefs', patch: { keys: { ...keys, pin: 'Alt+X' } } });
  assert.match(conflict.error, /快捷键/);
  assert.equal(callbacks.has(keys.pin), true);
  callbacks.get(keys.pin)();
  await wait(() => win.isAlwaysOnTop());
  callbacks.get(keys.pin)();
  await wait(() => !win.isAlwaysOnTop());
  callbacks.get(keys.privacy)();
  assert.equal((await read()).hidePositions, !base.hidePositions);
  callbacks.get(keys.toggle)();
  await wait(() => !win.isVisible());
  callbacks.get(keys.toggle)();
  await wait(() => win.isVisible());
  callbacks.get(keys.mini)();
  await wait(() => js('!!document.querySelector("[aria-label=极简行情]")'));
  assert.equal(win.getBounds().width, 220);
  await capture('vertical');
  assert.ok(!(await send({ action: 'prefs', patch: { direction: 'horizontal', palette: 'mono' } })).error);
  await wait(() => js('document.body.dataset.palette==="mono"'));
  assert.equal(win.getBounds().height, 36);
  await capture('horizontal');
  await js(
    'document.querySelector("[aria-label=极简行情]").lastElementChild.dispatchEvent(new MouseEvent("dblclick",{bubbles:true}))',
  );
  await wait(async () => (await read()).layout === 'compact');
  assert.deepEqual(win.getBounds(), initial);
}
async function checkEffects({ win, keys, initial, send, read, wait }) {
  let shape = [];
  let ignoring = false;
  const setShape = win.setShape.bind(win);
  const ignore = win.setIgnoreMouseEvents.bind(win);
  win.setShape = rects => {
    setShape(rects);
    shape = rects;
  };
  win.setIgnoreMouseEvents = (enabled, options) => {
    ignore(enabled, options);
    ignoring = enabled;
  };
  await send({ action: 'prefs', patch: { fade: true, hover: 80, idle: 80, dock: true } });
  await wait(() => Math.abs(win.getOpacity() - 0.8) < 0.02);
  const area = screen.getDisplayMatching(initial).workArea;
  const cursor = screen.getCursorScreenPoint;
  let pointer = { x: area.x + area.width - 10, y: area.y + 40 };
  screen.getCursorScreenPoint = () => pointer;
  win.setPosition(area.x + 5, area.y + 20);
  await wait(() => Math.abs(win.getBounds().x - area.x) <= 1);
  await wait(() => shape[0]?.width === 3);
  pointer = { x: area.x + 1, y: area.y + 45 };
  await wait(() => shape.length === 0);
  screen.getCursorScreenPoint = cursor;
  await send({ action: 'busy', busy: true });
  assert.equal(win.getOpacity(), 1);
  await send({ action: 'busy', busy: false });
  assert.ok(!(await send({ action: 'passthrough', enabled: true })).error);
  assert.equal((await read()).windowTools.passthrough, true);
  assert.equal(ignoring, true);
  callbacks.get(keys.interact)();
  assert.equal(ignoring, false);
  win.webContents.emit('before-input-event', {}, { type: 'keyUp', key: 'r' });
  assert.equal(ignoring, true);
  win.close();
  await wait(() => !win.isVisible());
  tray.emit('click');
  await wait(() => win.isVisible());
  assert.equal((await read()).windowTools.passthrough, false);
  assert.equal(callbacks.has(keys.interact), false);
  assert.equal(ignoring, false);
}
app.once('browser-window-created', (_, win) => {
  win.webContents.once('did-finish-load', async () => {
    try {
      await check(win);
    } catch (error) {
      console.error(error);
      app.exit(1);
    }
  });
});
require(process.env.TEST_WINDOW_MAIN || '../../dist/main.js');
