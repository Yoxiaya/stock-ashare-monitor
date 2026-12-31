const { app, BrowserWindow } = require('electron');
const { loadPortfolio, demoState } = require('./portfolio-dialog.cjs');
const { defaultDemo } = require('../../dist/profile.js');
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');
function checkAxis(period) {
  const intraday = period === '分时';
  const axis = document.querySelector('[aria-label="时间轴"]');
  const ticks = [...axis.querySelectorAll('span')];
  const panel = document.querySelector('[aria-label="分组走势"]').getBoundingClientRect();
  const labels = ticks.map(tick => tick.textContent);
  if (ticks.length < 3) throw Error('缺少中间刻度 ' + labels);
  if (intraday && !['09:30', '10:30', '14:00', '15:00'].every(label => labels.includes(label)))
    throw Error('分时刻度不全 ' + labels);
  if (intraday && ticks.length !== 5) throw Error('分时未按小时标注');
  if (period === '1年') {
    if (!labels.every(label => /^\d{2}月$/.test(label))) throw Error('年图应按月显示');
  } else if (!intraday && !labels.every(label => /^\d{2}-\d{2}$/.test(label)))
    throw Error('日期格式错误 ' + labels);
  const wide = axis.getBoundingClientRect().width >= 400;
  const dates = period === '1月' || period === '3月';
  if (dates && ticks.length > (wide ? 7 : 5)) throw Error('日期刻度太密 ' + labels);
  let previous = panel.left;
  for (const tick of ticks) {
    const rect = tick.getBoundingClientRect();
    if (rect.left < previous || rect.right > panel.right || rect.bottom > panel.bottom || rect.height === 0)
      throw Error(
        '时间轴重叠或被裁切 ' +
          labels +
          ' ' +
          rect.left +
          ' ' +
          previous +
          ' ' +
          rect.bottom +
          ' ' +
          panel.bottom,
      );
    previous = rect.right + (dates ? (wide ? 32 : 14) : 0);
  }
}
async function checkTooltip(page, wait, count) {
  const slider = page.querySelector('input[type=range]');
  const bounds = slider.getBoundingClientRect();
  const tooltip = () => page.querySelector('[role=tooltip]');
  for (const fraction of [0.02, 0.48, 0.98]) {
    slider.dispatchEvent(
      new PointerEvent('pointermove', { bubbles: true, clientX: bounds.left + bounds.width * fraction }),
    );
    const tip = await wait(
      () => tooltip()?.innerText.includes(slider.getAttribute('aria-valuetext').split(' ')[0]) && tooltip(),
    );
    const rect = tip.getBoundingClientRect();
    if (
      tip.querySelectorAll('b').length !== count ||
      rect.left < bounds.left - 1 ||
      rect.right > bounds.right + 1 ||
      slider.getBoundingClientRect().top !== bounds.top
    )
      throw Error('提示框越界、数据缺失或引起布局变化');
  }
  slider.dispatchEvent(new PointerEvent('pointerout', { bubbles: true }));
  await wait(() => !tooltip());
}
async function check(large) {
  const find = selector => document.querySelector(selector);
  async function wait(fn) {
    const limit = performance.now() + 5000;
    while (!fn()) {
      if (performance.now() > limit)
        throw Error('分组测试超时 ' + fn + ' ' + document.body.innerText.slice(-360));
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    return fn();
  }
  const day = '2026-06-08';
  const calls = [];
  window.desktop.run = async input => {
    if (input.type !== 'group-series') return {};
    const { kind, symbol } = input;
    calls.push(kind + symbol);
    const factor = symbol === 'SZ.300014' ? -1 : 1;
    if (kind === 'daily')
      return {
        groupSeries: {
          kind,
          prices: Array.from({ length: 370 }, (_, i) => ({
            date: new Date(Date.UTC(2025, 4, 1 + i)).toISOString().slice(0, 10),
            price: 100 + factor * (i / 30 + Math.sin(i / 6)),
          })),
        },
      };
    const points = Array.from({ length: 121 }, (_, i) => ({
      t: Date.parse(day + 'T09:30:00+08:00') + i * 60000,
      p: 100 + factor * (i / 30 + Math.sin(i / 5)),
    }));
    return { groupSeries: { kind, series: { date: day, prevClose: 100, points } } };
  };
  if (!large) (await wait(() => find('[data-view="groups"]'))).click();
  (await wait(() => find('[aria-label="新能源 操作"]'))).click();
  (
    await wait(() =>
      [...document.querySelectorAll('[role=menuitem]')].find(item => item.innerText.includes('分组走势')),
    )
  ).click();
  const page = await wait(() => find('[aria-label="分组走势"]'));
  await wait(() => page.innerText.includes('3/3'));
  if (page.scrollWidth > page.clientWidth + 1) throw Error('分组走势溢出');
  if (calls.length !== 3) throw Error('请求了其他分组');
  const slider = find('[aria-label="查看分组涨跌幅"]');
  await wait(() => find('[aria-label="时间轴"]')?.innerText.includes('10:30'));
  checkAxis('分时');
  const rect = slider.getBoundingClientRect();
  slider.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: rect.left + 10 }));
  await wait(() => slider.valueAsNumber < 50);
  await wait(
    () =>
      find('[aria-label="时间轴"] strong')?.textContent ===
      slider.getAttribute('aria-valuetext').split(' ')[0],
  );
  slider.dispatchEvent(new PointerEvent('pointerout', { bubbles: true }));
  await checkTooltip(page, wait, 1);
  const ranking = find('[aria-label="成分股排行"]');
  ranking.firstChild.click();
  await wait(() => ranking.children[1].innerText.includes('亿纬锂能'));
  const compare = find('[aria-label="对比走势"]');
  if (!!compare !== large) throw Error('对比控件布局错误');
  if (large) {
    const toggle = () =>
      compare
        .closest('.ant-select')
        .querySelector('.ant-select-selector')
        .dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    toggle();
    for (const name of ['分组 · 白酒', '个股 · 亿纬锂能']) {
      const item = await wait(() =>
        [...document.querySelectorAll('.ant-select-item-option')].find(option =>
          option.innerText.includes(name),
        ),
      );
      item.click();
    }
    await wait(() => page.querySelectorAll('polyline').length === 3 && page.innerText.includes('1/1'));
    toggle();
  }
  for (const period of ['5日', '1月', '1年', '3月']) {
    [...page.querySelectorAll('nav button')].find(button => button.innerText === period).click();
    await wait(
      () =>
        page.querySelector('nav [aria-pressed="true"]')?.innerText === period &&
        page.innerText.includes('当前成员回算') &&
        page.innerText.includes('3/3') &&
        page.querySelectorAll('[aria-label="时间轴"] span').length >= 3,
    );
    checkAxis(period);
    await checkTooltip(page, wait, large ? 3 : 1);
  }
  const chart = page.querySelector('input[type=range]');
  chart.focus();
  if (getComputedStyle(chart.parentElement).outlineStyle !== 'none') throw Error('图表焦点出现外框');
  chart.blur();
  if (page.scrollWidth > page.clientWidth + 1) throw Error('历史走势溢出');
  return true;
}
async function run() {
  await app.whenReady();
  const win = new BrowserWindow({ show: false, frame: false });
  for (const [width, height] of [
    [280, 480],
    [374, 334],
    [960, 680],
    [1080, 700],
  ]) {
    win.setSize(width, height);
    const layout = width > 500 ? 'expanded' : 'compact';
    const state = { ...demoState(), ...defaultDemo, layout, quotes: {} };
    await loadPortfolio(win, layout, state);
    await win.webContents.executeJavaScript(
      checkTooltip.toString() +
        ';' +
        checkAxis.toString() +
        ';(' +
        check.toString() +
        ')(' +
        (width > 500) +
        ')',
    );
    await new Promise(resolve => setTimeout(resolve, 350));
    if (process.env.TREND_SHOTS)
      writeFileSync(
        join(process.env.TREND_SHOTS, width + '.png'),
        (await win.webContents.capturePage()).toPNG(),
      );
  }
  app.exit(0);
}
void run().catch(error => {
  console.error(error);
  app.exit(1);
});
