const { app, BrowserWindow } = require('electron');
const { demoState, loadPortfolio } = require('./portfolio-dialog.cjs');
const { startFunds } = require('../../dist/positions.js');
async function checkScreen(state) {
  const query = selector => document.querySelector(selector);
  const button = text =>
    [...document.querySelectorAll('button')].find(item => item.textContent.includes(text));
  async function wait(find) {
    const limit = performance.now() + 3500;
    while (!find()) {
      if (performance.now() > limit)
        throw Error('等待资金控件超时 ' + find + ' ' + document.body.innerText.slice(0, 240));
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    return find();
  }
  (await wait(() => query('#tools-switch,[data-view="tools"]'))).click();
  (await wait(() => button('资金管理'))).click();
  await wait(() => query('[aria-label="当前可用资金"]'));
  window.publishState(state);
  (await wait(() => button('记一笔'))).click();
  await wait(() => query('[aria-label="资金金额"]'));
  button('资产走势').click();
  await wait(() => query('[aria-label="总资产走势"]'));
  button('收益率').click();
  await wait(() => query('[aria-label="收益率走势"]'));
  const section = query('[aria-label="资金管理"]');
  if (section.scrollWidth > section.clientWidth + 1) throw Error('资金管理横向溢出');
  (await wait(() => query('#portfolio-switch,[data-view="positions"]'))).click();
  await wait(() => button('总资产（元）'));
  await wait(() => button('当日盈亏')?.innerText.includes('—'));
  const previousDay = Date.now() - 86400000;
  const previousState = {
    ...state,
    funds: {
      ...state.funds,
      initializedAt: previousDay,
      baselineIds: [],
      initialMarket: 0,
      initialCash: 20000,
    },
  };
  window.publishState(previousState);
  await wait(() => button('当日盈亏')?.innerText.includes('+1.20%'));
  if (!button('持仓盈亏').innerText.includes('+1.99%')) throw Error('持仓收益率口径变化');
  window.publishState(state);
  await wait(() => button('当日盈亏')?.innerText.includes('—'));
  button('总资产（元）').click();
  await wait(() => query('[aria-label="资金管理"]')?.innerText.includes('5,000.00'));
  window.publishState({ ...state, hidePositions: true });
  await wait(
    () => section !== query('[aria-label="资金管理"]') && document.body.innerText.includes('资金已隐藏'),
  );
  if (document.body.innerText.includes('5,000.00')) throw Error('隐藏后仍可见可用资金');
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
    const state = { ...demoState(), layout: width > 500 ? 'expanded' : 'compact' };
    await loadPortfolio(win, state.layout, state);
    const funds = startFunds({ action: 'start', cash: 5000 }, state.positions, 12300, Date.now());
    await win.webContents.executeJavaScript(
      '(' + checkScreen.toString() + ')(' + JSON.stringify({ ...state, funds }) + ')',
    );
  }
  app.exit(0);
}
void run().catch(error => {
  console.error(error);
  app.exit(1);
});
