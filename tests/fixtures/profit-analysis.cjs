const { app, BrowserWindow } = require('electron');
const { loadPortfolio, demoState } = require('./portfolio-dialog.cjs');
const { join } = require('node:path');
const { writeFileSync } = require('node:fs');

function demoProfit() {
  const state = demoState();
  const [book] = state.positions;
  const template = book.trades[0];
  const values = [4, -22, 9, 14, -21, -18, 26, 5, 77, 56, -90, 70, 50, 0, 51, -23, -33, -35, 30, 51];
  const profits = Object.fromEntries(
    values.map((daily, index) => {
      const day = new Date(Date.parse(template.day) - 86400000 * (values.length - index - 1))
        .toISOString()
        .slice(0, 10);
      return [
        day,
        {
          day,
          closed: true,
          daily,
          pct: daily / 100,
          items: [
            { symbol: book.symbol, name: book.name, daily: daily + 2 },
            { symbol: 'SH.600000', name: '测试乙', daily: -2 },
          ],
        },
      ];
    }),
  );
  const sale = { ...template, at: template.at + 1, id: 's', price: 11, kind: 'sell' };
  return { ...state, profits, positions: [{ ...book, trades: [template, sale] }] };
}
async function waitFor(find) {
  const deadline = performance.now() + 6000;
  while (!find()) {
    if (performance.now() > deadline)
      throw Error(
        '盈亏分析检查超时 ' + innerWidth + ' ' + find + ' ' + document.body.innerText.slice(0, 250),
      );
    await new Promise(resolve => setTimeout(resolve, 35));
  }
  return find();
}
async function showAnalysis() {
  const state = await window.desktop.getState();
  const q = selector => document.querySelector(selector);
  const button = text => [...document.querySelectorAll('button')].find(el => el.textContent === text);
  if (state.layout === 'compact') (await waitFor(() => q('[data-view="calendar"]'))).click();
  (await waitFor(() => button('盈亏分析'))).click();
  (await waitFor(() => button('全部'))).click();
  const report = await waitFor(() => q('[aria-label="盈亏分析报告"]'));
  await waitFor(() => report.querySelector('canvas') && report.innerText.includes('20 天'));
  if (report.scrollWidth > report.clientWidth + 1 || report.querySelector('table tbody tr td button'))
    throw Error('简版布局异常');
  button('每日').click();
  await waitFor(() => q('[aria-label="每日盈亏柱状图"] canvas'));
  button('累计').click();
  await waitFor(() => q('[aria-label="累计盈亏曲线"] canvas'));
  const surface = q('[aria-label="累计盈亏曲线"]');
  if (surface.getBoundingClientRect().bottom > q('footer').getBoundingClientRect().top)
    throw Error('小窗默认曲线不完整');
  window.desktop.run = async command => {
    if (command.type === 'window-layout') window.publishState({ ...state, layout: 'chart' });
    if (command.type === 'exit-chart') window.publishState(state);
    return {};
  };
}
async function verifyLarge() {
  const q = selector => document.querySelector(selector);
  const button = text => [...document.querySelectorAll('button')].find(el => el.textContent.trim() === text);
  const report = await waitFor(() => q('[aria-label="盈亏分析报告"]'));
  await waitFor(() => report.querySelector('canvas') && report.innerText.includes('做 T 分析'));
  if (report.scrollWidth > report.clientWidth + 1 || !report.innerText.includes('+90.00'))
    throw Error('大窗交易明细或宽度异常');
  await waitFor(() => {
    const pane = [...report.querySelectorAll('canvas')].filter(el => el.clientWidth > 150)[1];
    if (!pane) return false;
    const bounds = pane.getBoundingClientRect();
    for (const type of ['mouseenter', 'mousemove']) {
      pane.dispatchEvent(
        new MouseEvent(type, {
          view: window,
          bubbles: true,
          clientX: bounds.left + bounds.width / 2,
          clientY: bounds.top + 30,
        }),
      );
    }
    return report.querySelector('[role="tooltip"]')?.innerText.includes('做 T');
  });
  const best = [...report.querySelectorAll('button')].find(el => el.textContent.includes('最大盈利'));
  best.click();
  await waitFor(() => q('[aria-label="当日明细"]'));
  q('[aria-label="收起当日明细"]').click();
  button('亏损').click();
  await waitFor(() => report.querySelectorAll('tbody tr').length === 1);
  button('盈利').click();
  (await waitFor(() => button('测试股'))).click();
  await waitFor(() => report.innerText.includes('买卖流水') && report.innerText.includes('11.000'));
  button('‹ 全部股票').click();
  await waitFor(() => report.innerText.includes('个股盈亏排行'));
  const state = await window.desktop.getState();
  window.publishState({ ...state, layout: 'chart', hidePositions: true });
  await waitFor(() => report.innerText.includes('盈亏已隐藏'));
  if (report.querySelector('canvas') || report.innerText.includes('90.00')) throw Error('隐藏盈亏后仍可见');
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await waitFor(() => q('[aria-label="放大分析"]'));
  button('自定义').click();
  await waitFor(() => q('[aria-label="开始日期"]'));
  if (q('[aria-label="盈亏分析报告"]').scrollWidth > q('[aria-label="盈亏分析报告"]').clientWidth + 1)
    throw Error('日期控件溢出');
}
async function capture(win, name) {
  if (!process.env.TEST_PROFIT_SHOTS) return;
  await new Promise(resolve => setTimeout(resolve, 1150));
  const shot = await win.webContents.capturePage();
  writeFileSync(join(process.env.TEST_PROFIT_SHOTS, name + '.png'), shot.toPNG());
}
async function run() {
  await app.whenReady();
  const win = new BrowserWindow({
    show: false,
    frame: false,
    webPreferences: { backgroundThrottling: false },
  });
  const execute = fn =>
    win.webContents.executeJavaScript(
      '(async()=>{' + waitFor.toString() + 'await (' + fn.toString() + ')()})()',
    );
  for (const [width, height, layout] of [
    [280, 480, 'compact'],
    [374, 334, 'compact'],
    [1080, 680, 'expanded'],
  ]) {
    win.setSize(width, height);
    await loadPortfolio(win, layout, demoProfit());
    await execute(showAnalysis);
    await capture(win, 'analysis-' + width);
    win.setSize(width === 374 ? 640 : 960, width === 374 ? 460 : 680);
    await win.webContents.executeJavaScript('document.querySelector(\'[aria-label="放大分析"]\').click()');
    await capture(win, 'workspace-' + width);
    await execute(verifyLarge);
  }
  app.exit(0);
}
void run().catch(error => {
  console.error(error);
  app.exit(1);
});
