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
    chartPrefs: require('../../dist/chart-prefs.js').defaultChartPrefs,
    detail: null,
    mode: 'demo',
    layout: 'compact',
    connection: { phase: 'demo', message: '模拟' },
    positions: [{ symbol: 'SZ.000158', name: '测试股', trades }],
    quotes: { 'SZ.000158': { symbol: 'SZ.000158', at, price: 10.25, prevClose: 10 } },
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
  (await waitFor(() => query('[data-view="positions"], #portfolio-switch'))).click();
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

function checkPriceLayout(priceId, adjacent) {
  const label = document.querySelector('label[for="' + priceId + '"]');
  const button = label.parentElement.querySelector('button');
  const text = document.createRange();
  text.selectNodeContents(button);
  if (
    text.getClientRects().length !== 1 ||
    button.getBoundingClientRect().left < label.getBoundingClientRect().right
  )
    throw Error(priceId + ' 现价按钮换行或遮挡标签');
  const price = document.getElementById(priceId).getBoundingClientRect();
  if (Math.abs(price.top - document.querySelector(adjacent).getBoundingClientRect().top) > 1)
    throw Error(priceId + ' 同行输入框未对齐');
}

async function checkTradeActions(
  checkRoundTrip,
  checkCalculator,
  checkLedger,
  checkCostPlan,
  checkBuyEntry,
  checkPriceLayout,
) {
  const query = selector => document.querySelector(selector);
  async function waitFor(find) {
    const limit = performance.now() + 3000;
    while (!find()) {
      if (performance.now() > limit) throw Error('等待试算控件超时 ' + find);
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    return find();
  }
  function fill(selector, value) {
    const input = query(selector);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  (await waitFor(() => query('#tools-switch, [data-view="tools"]'))).click();
  await checkCalculator({ query, waitFor, fill }, checkCostPlan);
  (await waitFor(() => query('#portfolio-switch, [data-view="positions"]'))).click();
  (await waitFor(() => query('[aria-label="持仓操作"]'))).click();
  if (query('#position-calculator')) throw Error('持仓顶部仍有计算器');
  const menu = () => [...document.querySelectorAll('[role="menuitem"]')];
  await checkRoundTrip({ query, waitFor, menu, fill, checkPriceLayout });
  (await waitFor(() => query('[aria-label="持仓操作"]'))).click();
  (await waitFor(() => menu().find(item => item.textContent.includes('加减仓试算')))).click();
  await waitFor(() => query('#calc-quantity'));
  checkPriceLayout('calc-price', '#calc-quantity');
  fill('#calc-quantity', '100');
  fill('#calc-price', '12');
  const preview = () => query('.trade-editor [aria-live="polite"]');
  await waitFor(() => preview()?.textContent.includes('1,205.01'));
  if (query('#position-save') || preview().scrollWidth > preview().clientWidth + 1)
    throw Error('试算显示保存按钮或内容溢出');
  [...document.querySelectorAll('.trade-editor .ant-segmented-item')]
    .find(item => item.textContent === '减仓')
    .click();
  await waitFor(() => preview()?.textContent.includes('1,194.39'));
  if (window.lastTrade) throw Error('试算写入了交易流水');
  query('[aria-label^="返回 · "]').click();
  await waitFor(() => !query('.trade-editor'));
  query('[aria-label="持仓操作"]').click();
  (await waitFor(() => menu().find(item => item.textContent === '目标成本反推'))).click();
  await waitFor(() => query('#plan-price'));
  checkPriceLayout('plan-price', '#plan-target');
  if (query('#calc-held') || !query('[aria-label="行情参考"]')) throw Error('持仓反推未关联持仓');
  query('[aria-label^="返回 · "]').click();
  await waitFor(() => query('[aria-label="持仓操作"]'));
  await checkBuyEntry({ query, waitFor, fill, menu });
  await checkLedger({ query, waitFor, fill });
}

async function checkBuyEntry({ query, waitFor, fill, menu }) {
  query('[aria-label="持仓操作"]').click();
  (await waitFor(() => menu().find(item => item.textContent === '加仓'))).click();
  await waitFor(() => query('#position-quantity'));
  fill('#position-quantity', '200');
  fill('#position-price', '8');
  query('form .fee-back').click();
  await waitFor(() => query('#plan-count')?.value === '200');
  fill('#plan-target', '10');
  await waitFor(() => query('[aria-live="polite"]')?.textContent.includes('9.670'));
  [...document.querySelectorAll('.ant-segmented-item')].find(item => item.textContent === '反推数量').click();
  await waitFor(() => Number(query('#plan-price')?.value) === 8);
  query('.ant-modal-title .fee-back').click();
  await waitFor(() => !query('#plan-price'));
  if (
    query('#position-quantity').value !== '200' ||
    Number(query('#position-price').value) !== 8 ||
    window.lastTrade
  )
    throw Error('加仓试算返回时交易被改动');
  query('.ant-modal-close').click();
  await waitFor(() => !query('.trade-editor'));
}

async function checkLedger({ query, waitFor, fill }) {
  query('#position-history').click();
  const close = await waitFor(() => query('.ant-modal-close'));
  await waitFor(
    () => close.getBoundingClientRect().width >= 36 && !query('.ant-modal').getAnimations().length,
  );
  const page = query('.ant-modal-body > div:not([hidden])');
  page.scrollTop = page.scrollHeight;
  const rect = close.getBoundingClientRect();
  const drag = () => getComputedStyle(query('.toolbar')).getPropertyValue('app-region');
  if (
    drag() === 'drag' ||
    rect.width < 36 ||
    rect.height < 36 ||
    rect.bottom > page.getBoundingClientRect().top
  )
    throw Error('交易流水关闭按钮过小、与拖动区或滚动区重叠');
  for (const x of [rect.left + 4, rect.right - 4]) {
    for (const y of [rect.top + 4, rect.bottom - 4]) {
      if (!close.contains(document.elementFromPoint(x, y))) throw Error('关闭按钮边缘被遮挡');
    }
  }
  document.elementFromPoint(rect.right - 4, rect.top + 4).click();
  await waitFor(() => !query('.ant-modal') && drag() === 'drag');
  query('#position-history').click();
  const action = label =>
    [...document.querySelectorAll('.position-record button')].find(
      item => item.textContent.replaceAll(' ', '') === label,
    );
  (await waitFor(() => action('做T试算'))).click();
  const result = () => query('.trade-editor [aria-live="polite"]');
  await waitFor(() => result()?.textContent.includes('10.110'));
  if (!result().textContent.includes('+0.48') || !query('.trade-editor').textContent.includes('+14.48'))
    throw Error('未按已记费用试算或行情对比错误');
  fill('#round-target', '20');
  await waitFor(() => result()?.textContent.includes('10.310'));
  if (window.lastTrade) throw Error('反推价格写入流水');
  query('.fee-back').click();
  await waitFor(() => !query('.trade-editor'));
  (await waitFor(() => action('删除'))).click();
  (await waitFor(() => action('取消'))).click();
  await waitFor(() => !action('确认删除'));
  if (window.lastTrade) throw Error('取消删除仍发出写入命令');
  action('删除').click();
  (await waitFor(() => action('确认删除'))).click();
  await waitFor(() => window.lastTrade?.action === 'delete-trade' && window.lastTrade.tradeId === '0');
}

async function checkCostPlan({ query, waitFor, fill, choice, result }) {
  (
    await waitFor(() =>
      [...document.querySelectorAll('main button')].find(item => item.textContent === '目标成本反推'),
    )
  ).click();
  await waitFor(() => query('#plan-price'));
  fill('#calc-held', '300');
  fill('#calc-average', '20');
  fill('#plan-price', '17.5');
  fill('#plan-target', '19');
  await waitFor(() => result()?.includes('5,255.05'));
  choice('反推价格').click();
  await waitFor(() => query('#plan-count'));
  fill('#plan-count', '200');
  await waitFor(() => result()?.includes('17.470'));
  choice('按资金').click();
  await waitFor(() => query('#plan-budget'));
  fill('#plan-budget', '5000');
  await waitFor(() => result()?.includes('1,494.96'));
  const editor = query('.trade-editor');
  editor.querySelectorAll('summary').forEach(item => item.click());
  await waitFor(() => editor.innerText.includes('保本卖价'));
  if (editor.scrollWidth > editor.clientWidth + 1) throw Error('成本对比表横向溢出');
  editor.querySelector('details button').click();
  await waitFor(() => query('#calc-quantity')?.value === '100');
  if (!result().includes('1,755.02') || query('#position-save')) throw Error('对比行带入失败');
  [...editor.querySelectorAll('button')].find(item => item.textContent === '重置').click();
  await waitFor(() => query('#plan-price'));
}
async function checkCalculator({ query, waitFor, fill }, checkCostPlan) {
  const open = async () => {
    (
      await waitFor(() =>
        [...document.querySelectorAll('main button')].find(item => item.textContent === '做 T 试算'),
      )
    ).click();
    await waitFor(() => query('#round-quantity'));
  };
  const close = async () => {
    query('[aria-label^="返回 · "]').click();
    await waitFor(() => !query('.trade-editor'));
  };
  const choice = label =>
    [...document.querySelectorAll('.trade-editor .ant-segmented-item')].find(
      item => item.textContent === label,
    );
  const result = () => query('.trade-editor [aria-live="polite"]')?.textContent;
  await open();
  if (query('.ant-modal') || query('main').scrollWidth > query('main').clientWidth + 1)
    throw Error('工具页面弹窗或溢出');
  choice('ETF').click();
  await waitFor(() => choice('ETF').querySelector('input').checked);
  fill('#round-quantity', '2000');
  fill('#round-buy', '1');
  fill('#round-sell', '1.1');
  await waitFor(() => result()?.includes('+190.00'));
  if (result().includes('成本价') || query('[aria-label="行情参考"]') || query('#position-save'))
    throw Error('独立试算关联了持仓或报价');
  choice('保本价').click();
  await waitFor(() => result()?.includes('1.005'));
  fill('#round-target', '10');
  await waitFor(() => result()?.includes('1.010'));
  await close();
  await open();
  await waitFor(() => result()?.includes('1.010'));
  await close();
  await checkCostPlan({ query, waitFor, fill, choice, result });
  await close();
  await open();
  await waitFor(() => result()?.includes('1.010'));
  const editor = query('.trade-editor');
  if (editor.scrollWidth > editor.clientWidth + 1) throw Error('独立试算横向溢出');
  [...editor.querySelectorAll('button')].find(item => item.textContent === '重置').click();
  await waitFor(() => !query('#round-target') && !query('#round-quantity').value);
  await close();
  await open();
  if (query('#round-quantity').value || !choice('普通股票').querySelector('input').checked)
    throw Error('重置后仍加载上次试算');
  await close();
  (
    await waitFor(() =>
      [...document.querySelectorAll('main button')].find(item => item.textContent === '交易费用统计'),
    )
  ).click();
  await waitFor(() => query('main summary'));
  query('[aria-label^="返回 · "]').click();
  await waitFor(() => query('[aria-label="工具"]'));
  [...document.querySelectorAll('main button')].find(item => item.textContent === '加减仓试算').click();
  const selector = await waitFor(() => query('main .ant-select-selector'));
  selector.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  (
    await waitFor(() =>
      [...document.querySelectorAll('.ant-select-item-option')].find(item =>
        item.textContent.includes('测试股'),
      ),
    )
  ).click();
  await waitFor(() => !query('#calc-held') && query('[aria-label="行情参考"]'));
  await close();
  if (window.lastTrade) throw Error('独立计算器写入流水');
}

async function checkRoundTrip({ query, waitFor, menu, fill, checkPriceLayout }) {
  (await waitFor(() => menu().find(item => item.textContent.includes('做 T 试算')))).click();
  await waitFor(() => query('#round-quantity'));
  checkPriceLayout('round-buy', '.trade-editor label .ant-input-number-input:not([id])');
  query('[aria-label="买入价使用现价"]').click();
  await waitFor(() => Number(query('#round-buy').value) === 10.25);
  const state = await window.desktop.getState();
  const symbol = state.positions[0].symbol;
  window.publishState({ ...state, quotes: { [symbol]: { ...state.quotes[symbol], price: 10.5 } } });
  await waitFor(() => query('[aria-label="行情参考"]')?.textContent.includes('10.500'));
  if (Number(query('#round-buy').value) !== 10.25) throw Error('更新行情覆盖了原试算价');
  query('[aria-label="卖出价使用现价"]').click();
  await waitFor(() => Number(query('#round-sell').value) === 10.5);
  window.publishState(state);
  await waitFor(() => query('[aria-label="行情参考"]')?.textContent.includes('10.250'));
  fill('#round-quantity', '100');
  fill('#round-buy', '10');
  fill('#round-sell', '11');
  const preview = () => query('.trade-editor [aria-live="polite"]');
  await waitFor(() => preview()?.textContent.includes('+89.43'));
  [...document.querySelectorAll('.trade-editor .ant-segmented-item')]
    .find(item => item.textContent === '先卖后买')
    .click();
  await waitFor(() => query('.trade-editor input[id^="round-"]:not(#round-quantity)')?.id === 'round-sell');
  if (window.lastTrade || query('#position-save') || !preview().textContent.includes('+89.43'))
    throw Error('做 T 切换方向后结果错误或出现记账操作');
  const editor = query('.trade-editor');
  const targetTab = [...editor.querySelectorAll('.ant-segmented-item')].find(
    item => item.textContent === '保本价',
  );
  targetTab.click();
  await waitFor(() => preview()?.textContent.includes('最高买回价'));
  if (!preview().textContent.includes('10.890')) throw Error('反 T 价格错误');
  if (editor.scrollWidth > editor.clientWidth + 1) throw Error('做 T 试算横向溢出');
  query('[aria-label^="返回 · "]').click();
  await waitFor(() => !query('.trade-editor'));
}

async function loadPortfolio(win, layout, initial = demoState()) {
  win.webContents.setBackgroundThrottling(false);
  await win.loadFile(join(__dirname, 'portfolio.html'));
  const read = file =>
    readFileSync(join(process.env.TEST_RENDERER_DIR || join(__dirname, '../../dist'), file), 'utf8');
  await win.webContents.insertCSS(read('renderer.css'));
  await win.webContents.executeJavaScript(
    `window.desktop={onState:callback=>{window.publishState=callback;return ()=>{}},run:async command=>{
      if(command.type==='data')return {dataStatus:{path:'C:/Users/example/AppData/Roaming/测试/monitor.sqlite',bytes:16384,automaticAt:Date.now()}};
      if(command.type==='position') window.lastTrade=command;
      return {};
    },getState:async()=>(${JSON.stringify({ ...initial, layout })})};void 0`,
  );
  await win.webContents.executeJavaScript(read('renderer.js') + '\n;void 0');
}

async function checkDataLayout() {
  async function waitFor(selector) {
    const deadline = performance.now() + 3000;
    while (!document.querySelector(selector)) {
      if (performance.now() > deadline) throw Error('未找到数据管理控件 ' + selector);
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    return document.querySelector(selector);
  }
  (await waitFor('#settings')).click();
  (await waitFor('#data-management')).click();
  const panel = await waitFor('[aria-label="数据管理"]');
  await waitFor('[aria-label="数据管理"] small');
  if (panel.scrollWidth > panel.clientWidth + 1) throw Error('数据管理横向溢出');
  for (const button of panel.querySelectorAll('button')) {
    if (button.scrollWidth > button.clientWidth + 1) throw Error('按钮被截断 ' + button.innerText);
  }
  panel.querySelector('header button').click();
  (await waitFor('.ant-modal-close')).click();
  await new Promise(resolve => setTimeout(resolve, 350));
}
async function checkTiming() {
  const query = selector => document.querySelector(selector);
  async function wait(find) {
    const deadline = performance.now() + 4000;
    while (!find()) {
      if (performance.now() > deadline)
        throw Error('交易时间控件超时 ' + find + ' ' + document.body.innerText.slice(-200));
      await new Promise(resolve => setTimeout(resolve, 35));
    }
    return find();
  }
  const initial = await window.desktop.getState();
  const date = '2026-05-08';
  const at = Date.parse(date + 'T10:35:00+08:00');
  const book = initial.positions[0];
  const trade = { ...book.trades[0], day: date, at };
  const points = [-15, -5, 1].map(offset => ({ t: at + offset * 60000, low: 9.99, high: 10.12, p: 10.1 }));
  const original = window.desktop.run;
  window.desktop.run = async input =>
    input.resource === 'historical-intraday' ? { intraday: { date, points } } : await original(input);
  await wait(() => window.publishState);
  window.publishState({ ...initial, positions: [{ ...book, trades: [trade] }] });
  (await wait(() => query('#portfolio-switch,[data-view="positions"]'))).click();
  (await wait(() => query('#position-history'))).click();
  (
    await wait(() =>
      [...document.querySelectorAll('.position-record button')].find(
        button => button.innerText === '重新匹配时间',
      ),
    )
  ).click();
  const summary = await wait(() => query('.trade-time summary')?.innerText.includes('10:30'));
  const buttons = document.querySelectorAll('.trade-time [aria-pressed]');
  if (!summary || buttons.length !== 2) throw Error('候选未排除未来分钟');
  buttons[1].click();
  await wait(() => query('.trade-time summary').innerText.includes('10:20'));
  const panel = query('.trade-time');
  if (panel.scrollWidth > panel.clientWidth + 1) throw Error('时间候选横向溢出');
  query('#position-save').click();
  await wait(() => window.lastTrade);
  if (window.lastTrade.estimatedAt !== points[0].t || window.lastTrade.executionTime)
    throw Error('匹配改变了成交顺序');
}
async function checkPortfolioDialog(win) {
  win.setSize(280, 480);
  await loadPortfolio(win, 'compact');
  await win.webContents.executeJavaScript(`(${checkNavigation.toString()})()`);
  for (const [width, height, layout] of [
    [280, 480, 'compact'],
    [374, 334, 'compact'],
    [1080, 680, 'expanded'],
  ]) {
    win.setSize(width, height);
    await loadPortfolio(win, layout);
    await win.webContents.executeJavaScript('(' + checkTiming.toString() + ')()');
    await loadPortfolio(win, layout);
    await win.webContents.executeJavaScript('(' + checkDataLayout.toString() + ')()');
    await win.webContents.executeJavaScript(
      `(${checkTradeActions.toString()})(${checkRoundTrip.toString()},${checkCalculator.toString()},${checkLedger.toString()},${checkCostPlan.toString()},${checkBuyEntry.toString()},${checkPriceLayout.toString()})`,
    );
  }
}
module.exports = { checkPortfolioDialog, loadPortfolio, demoState };
