const { app, BrowserWindow } = require('electron');
const { demoState, loadPortfolio } = require('./portfolio-dialog.cjs');

async function check(state) {
  const query = selector => document.querySelector(selector);
  const button = text => [...document.querySelectorAll('button')].find(item => item.innerText.includes(text));
  async function wait(find) {
    const end = performance.now() + 4000;
    while (!find()) {
      if (performance.now() > end)
        throw Error('等待失败 ' + find + ' ' + document.body.innerText.slice(-320));
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    return find();
  }
  window.desktop.run = async input => {
    if (input.type !== 'kline-data') return {};
    if (!input.costComparison || input.query.adjustment !== 'none' || input.query.period !== '1d')
      return { error: '日线参数错误' };
    const { day, at } = state.positions[0].trades[0];
    return {
      klinePage: {
        status: 'ready',
        hasMore: false,
        bars: [{ tradingDate: day, time: at, close: 11, completed: true }],
      },
    };
  };
  (await wait(() => query('#tools-switch,[data-view="tools"]'))).click();
  (await wait(() => button('持仓周期统计'))).click();
  const panel = await wait(() => query('[aria-label="持仓周期统计"]'));
  await wait(
    () => panel.querySelector('svg[aria-hidden="true"] polyline') && panel.innerText.includes('+240.00'),
  );
  if (panel.scrollWidth > panel.clientWidth + 1) throw Error('持仓周期横向溢出');
  panel.querySelector('summary').click();
  await wait(() => panel.innerText.includes('第1轮'));
  query('[aria-label="返回 · 持仓周期统计"]').click();
  (await wait(() => query('#portfolio-switch,[data-view="positions"]'))).click();
  (await wait(() => query('[aria-label="持仓操作"]'))).click();
  (
    await wait(() =>
      [...document.querySelectorAll('[role=menuitem]')].find(item => item.innerText.includes('持仓周期')),
    )
  ).click();
  await wait(() => query('[aria-label="持仓周期统计"]')?.innerText.includes('+240.00'));
  window.publishState({ ...state, hidePositions: true });
  await wait(() => document.body.innerText.includes('持仓数据已隐藏'));
  if (query('[aria-label="本轮盈亏曲线"]') || document.body.innerText.includes('+240.00'))
    throw Error('隐藏持仓后泄露周期信息');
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
    const demo = demoState();
    const yesterday = Date.now() - 86400000;
    const day = require('../../dist/domain.js').chinaClock(yesterday).date;
    const positions = demo.positions.map(book => ({
      ...book,
      trades: book.trades.map(trade => ({ ...trade, day, at: yesterday })),
    }));
    const state = { ...demo, positions, layout: width > 500 ? 'expanded' : 'compact' };
    await loadPortfolio(win, state.layout, state);
    await win.webContents.executeJavaScript('(' + check.toString() + ')(' + JSON.stringify(state) + ')');
  }
  app.exit(0);
}
void run().catch(error => {
  console.error(error);
  app.exit(1);
});
