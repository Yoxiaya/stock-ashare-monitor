const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { empty } = require('../../dist/profile.js');
const { chinaClock } = require('../../dist/domain.js');

function demoState() {
  const at = Date.now();
  const day = chinaClock(at).date;
  const trades = Array.from({ length: 12 }, (_, index) => ({
    id: String(index),
    at,
    day,
    kind: 'buy',
    quantity: 100,
    price: 10,
    fee: 5,
    feeSource: 'confirmed',
  }));
  return {
    ...empty,
    mode: 'demo',
    layout: 'compact',
    connection: { phase: 'demo', message: '模拟' },
    positions: [{ symbol: 'SZ.000158', name: '测试股', trades }],
    quotes: {},
    profits: { [day]: { day, at, daily: -123.45, pct: -1.23, items: [] } },
    subscriptions: {},
    series: {},
  };
}

async function checkNavigation() {
  async function waitFor(find) {
    const limit = performance.now() + 3000;
    while (!find()) {
      if (performance.now() > limit) throw Error('等待弹窗控件超时 ' + find);
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    return find();
  }
  const query = selector => document.querySelector(selector);
  const active = () => query('.ant-modal-body > div:not([hidden])');
  (await waitFor(() => query('[data-view="calendar"]'))).click();
  const cell = await waitFor(() => query('#profit-calendar [aria-current="date"]'));
  const metric = () => cell.querySelector('b').textContent;
  if (metric() !== '−123') throw Error('日历未默认显示金额');
  const toggle = query('#profit-calendar [role="group"]');
  toggle.lastElementChild.click();
  await waitFor(() => metric() === '−1.23%');
  if (cell.scrollWidth > cell.clientWidth + 1 || !cell.title.includes('-1.23%'))
    throw Error('收益率截断或提示缺失');
  toggle.firstElementChild.click();
  await waitFor(() => metric() === '−123');
  (await waitFor(() => query('[data-view="positions"]'))).click();
  (await waitFor(() => query('#position-fees'))).click();
  const button = await waitFor(() =>
    Array.from(document.querySelectorAll('.ant-modal-body button')).find(item =>
      item.innerText.includes('测试股'),
    ),
  );
  const modal = query('.ant-modal');
  const fees = active();
  fees.querySelector('summary').click();
  fees.scrollTop = 80;
  const original = fees.scrollTop;
  if (!original || fees.scrollWidth > fees.clientWidth + 1) throw Error('费用弹窗滚动范围异常');
  button.click();
  const edit = await waitFor(() => query('.position-record button'));
  const history = active();
  history.scrollTop = 100;
  edit.click();
  await waitFor(() => query('#position-save'));
  query('.ant-modal-close').click();
  await waitFor(() => !query('#position-save'));
  if (active() !== history || history.scrollTop !== 100) throw Error('返回流水后滚动位置丢失');
  query('.fee-back').click();
  await waitFor(() => !query('.position-record'));
  if (
    modal !== query('.ant-modal') ||
    active() !== fees ||
    fees.scrollTop !== original ||
    !fees.querySelector('details').open
  )
    throw Error('返回费用分析时弹窗重新挂载或丢失状态');
}

async function checkPortfolioDialog(win) {
  win.setSize(280, 480);
  win.webContents.setBackgroundThrottling(false);
  await win.loadURL('data:text/html,<div id="root"></div>');
  const read = file => readFileSync(join(__dirname, '../../dist', file), 'utf8');
  await win.webContents.insertCSS(read('renderer.css'));
  await win.webContents.executeJavaScript(
    `window.desktop={onState:()=>()=>{},run:async()=>({}),getState:async()=>(${JSON.stringify(demoState())})};void 0`,
  );
  await win.webContents.executeJavaScript(read('renderer.js') + '\n;void 0');
  await win.webContents.executeJavaScript(`(${checkNavigation.toString()})()`);
}
module.exports = { checkPortfolioDialog };
