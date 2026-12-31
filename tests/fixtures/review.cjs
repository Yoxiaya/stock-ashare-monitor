const { app, BrowserWindow } = require('electron');
const { demoState, loadPortfolio } = require('./portfolio-dialog.cjs');
const { startFunds } = require('../../dist/positions.js');
async function checkReview(state) {
  const query = selector => document.querySelector(selector);
  const button = text => [...document.querySelectorAll('button')].find(item => item.innerText.includes(text));
  async function wait(find) {
    const end = performance.now() + 4000;
    while (!find()) {
      if (performance.now() > end)
        throw Error('核对控件超时 ' + find + ' ' + document.body.innerText.slice(-300));
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    return find();
  }
  const fill = (label, value) => {
    const input = label === '费用' ? query('#position-fee') : query('input[aria-label="' + label + '"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  await checkTransactions(state, { query, button, wait, fill });
}
async function checkTransactions(state, { query, button, wait, fill }) {
  let command;
  window.desktop.run = async input => {
    if (['position', 'funds'].includes(input.type)) command = input;
    return {};
  };
  (await wait(() => query('#tools-switch,[data-view="tools"]'))).click();
  await wait(() => query('[aria-label="有待核对数据"]'));
  button('数据核对').click();
  const panel = await wait(() => query('[aria-label="数据核对"]'));
  const summary = panel.querySelector('summary');
  if (!summary.innerText.includes('1 笔')) throw Error('重复计算待确认交易');
  summary.click();
  (await wait(() => button('费用待补 1'))).click();
  (await wait(() => button('测试股'))).click();
  (await wait(() => button('为实际成交时间'))).click();
  fill('费用', '5');
  query('#position-save').click();
  await wait(() => command?.executionTime && command.trade.fee === 5);
  window.publishState({
    ...state,
    positions: state.positions.map(book => ({
      ...book,
      trades: book.trades.map(trade => ({
        ...trade,
        fee: 5,
        feePending: false,
        timing: { source: 'manual', at: trade.at },
      })),
    })),
  });
  await wait(() => summary.innerText.includes('0 笔'));
  summary.click();
  await checkBalances(state, { query, button, wait, fill, panel, command: () => command });
}
async function checkBalances(state, { query, button, wait, fill, panel, command }) {
  fill('券商总资产', '6300');
  fill('券商可用资金', '5100');
  (await wait(() => button('开始核对') && !button('开始核对').disabled && button('开始核对'))).click();
  await wait(() => panel.innerText.includes('+275.00') && panel.innerText.includes('+100.00'));
  if (panel.scrollWidth > panel.clientWidth + 1) throw Error('核对页横向溢出');
  button('按券商可用资金校准').click();
  await wait(() => query('.ant-modal')?.innerText.includes('确认校准'));
  if (command().type === 'funds') throw Error('未确认就写入资金');
  query('.ant-modal .ant-btn-primary').click();
  await wait(() => command().type === 'funds' && command().amount === 5100 && command().kind === '余额校准');
  window.publishState({ ...state, hidePositions: true });
  await wait(() => panel.innerText.includes('数据已隐藏'));
  if (panel.innerText.includes('5,100')) throw Error('隐私隐藏失效');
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
    const book = demo.positions[0];
    const positions = [
      { ...book, trades: [{ ...book.trades[0], fee: 0, feePending: true, feeSource: undefined }] },
    ];
    const funds = startFunds({ action: 'start', cash: 5000 }, positions, 1025, Date.now());
    const state = { ...demo, positions, funds, layout: width > 500 ? 'expanded' : 'compact' };
    await loadPortfolio(win, state.layout, state);
    await win.webContents.executeJavaScript(
      checkTransactions.toString() +
        ';' +
        checkBalances.toString() +
        ';(' +
        checkReview.toString() +
        ')(' +
        JSON.stringify(state) +
        ')',
    );
  }
  app.exit(0);
}
void run().catch(error => {
  console.error(error);
  app.exit(1);
});
