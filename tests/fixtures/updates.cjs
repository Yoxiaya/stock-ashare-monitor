const { app, BrowserWindow } = require('electron');
const { loadPortfolio, demoState } = require('./portfolio-dialog.cjs');

async function checkScreen() {
  const query = selector => document.querySelector(selector);
  async function waitFor(find) {
    const deadline = performance.now() + 4000;
    while (!find()) {
      if (performance.now() > deadline) throw Error('等待更新控件超时 ' + find);
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    return find();
  }
  const state = await window.desktop.getState();
  const publish = patch => window.publishState({ ...state, update: { ...state.update, ...patch } });
  const button = text =>
    [...document.querySelectorAll('[aria-label="关于与更新"] button')].find(item => item.innerText === text);
  const commands = [];
  window.desktop.run = async input => {
    commands.push(input);
    return {};
  };
  (await waitFor(() => query('#settings [aria-label="发现新版本"]'))).parentElement.click();
  (await waitFor(() => query('#about-updates'))).click();
  (await waitFor(() => button('下载更新'))).click();
  publish({ phase: 'downloading', bytes: 524288, speed: 20000 });
  (await waitFor(() => button('取消下载'))).click();
  publish({ phase: 'ready' });
  (await waitFor(() => button('立即重启更新'))).click();
  const panel = query('[aria-label="关于与更新"]');
  if (panel.scrollWidth > panel.clientWidth + 1) throw Error('关于与更新横向溢出');
  if (
    commands
      .filter(command => command.type === 'update')
      .map(command => command.action)
      .join() !== 'download,cancel,install'
  )
    throw Error('更新命令与操作不符');
  publish({ badge: false, supported: false });
  await waitFor(() => !query('#settings i') && panel.innerText.includes('仅 Windows'));
  if (button('立即重启更新')) throw Error('开发模式不允许安装');
}

async function run() {
  await app.whenReady();
  const win = new BrowserWindow({ show: false, frame: false });
  for (const [width, height] of [
    [280, 480],
    [374, 334],
    [960, 680],
  ]) {
    win.setSize(width, height);
    const update = {
      current: '0.11.0',
      supported: true,
      preferences: { automatic: true, autoDownload: false, onExit: false },
      latest: { version: '0.12.0', size: 1048576, notes: '模拟更新说明' },
      phase: 'available',
      badge: true,
      bytes: 0,
      speed: 0,
    };
    await loadPortfolio(win, width > 500 ? 'expanded' : 'compact', { ...demoState(), update });
    await win.webContents.executeJavaScript('(' + checkScreen.toString() + ')()');
  }
  app.exit(0);
}
void run().catch(error => {
  console.error(error);
  app.exit(1);
});
