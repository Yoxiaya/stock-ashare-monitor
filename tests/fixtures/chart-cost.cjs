const { loadPortfolio, demoState } = require('./portfolio-dialog.cjs');
async function checkCostLine() {
  const wait = async find => {
    const deadline = performance.now() + 4000;
    for (;;) {
      const result = find();
      if (result) return result;
      if (performance.now() > deadline) throw Error('成本线检查超时 ' + innerWidth + ' ' + find);
      await new Promise(resolve => setTimeout(resolve, 30));
    }
  };
  const state = await window.desktop.getState();
  const [book] = state.positions;

  const base = state;
  const render = patch => window.publishState({ ...base, ...patch });
  await wait(() => window.publishState);
  if (state.layout === 'compact') (await wait(() => document.querySelector('.watch-select'))).click();
  const legend = () => document.querySelector('.chart-cost');
  await wait(() => legend()?.textContent.includes('10.050'));
  if (!legend().textContent.includes('+1.99%')) throw Error('顶部收益率计算不正确');
  await wait(() => document.querySelector('.chart-panes canvas'));
  await verifyCostVisibility({ legend, render, book, base, wait });
}
async function verifyCostVisibility({ legend, render, book, base, wait }) {
  function hasPurple() {
    return [...document.querySelectorAll('.chart-panes canvas')].some(canvas => {
      if (!canvas.width || !canvas.height) return false;
      const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      for (let index = 0; index < pixels.length; index += 4) {
        if (pixels[index] === 196 && pixels[index + 1] === 167 && pixels[index + 2] === 255) return true;
      }
      return false;
    });
  }
  await wait(hasPurple);
  const pane = [...document.querySelectorAll('.chart-panes canvas')]
    .filter(item => item.clientWidth > 90)
    .at(1);
  const bounds = pane.getBoundingClientRect();
  const hover = () => {
    for (const type of ['mouseenter', 'mousemove']) {
      pane.dispatchEvent(
        new MouseEvent(type, {
          view: window,
          bubbles: true,
          clientX: Math.round(bounds.left + bounds.width / 2),
          clientY: Math.round(bounds.top + 30),
        }),
      );
    }
    return document.querySelector('.chart-readout')?.textContent.includes('成本收益');
  };
  await wait(hover);
  render({ hidePositions: true });
  await wait(
    () =>
      !legend() && !hasPurple() && !document.querySelector('.chart-readout')?.textContent.includes('距成本'),
  );
  render({ positions: [{ ...book, trades: [{ ...book.trades[0], price: 200 }] }] });
  await wait(() => legend()?.textContent.includes('200.050'));
  if (hasPurple()) throw Error('超出视口的成本线仍然可见');
  render({ chartPrefs: { ...base.chartPrefs, costLine: false } });
  await wait(() => !legend() && !hasPurple());
  if (base.layout !== 'chart') return;
  render({ chartPrefs: { ...base.chartPrefs, period: '1d', adjustment: 'forward' } });
  await wait(() => legend()?.textContent.includes('10.050') && hasPurple());
  render({ chartPrefs: { ...base.chartPrefs, period: '1d', adjustment: 'backward' } });
  await wait(() => legend() && !hasPurple());
  render({
    positions: [{ ...book, trades: [...book.trades, { ...book.trades[0], kind: 'sell', quantity: 1200 }] }],
  });
  await wait(() => !legend() && !hasPurple());
}
function chartState() {
  const state = demoState();
  const symbol = state.positions[0].symbol;
  const points = Array.from({ length: 100 }, (_, i) => ({
    t: Date.parse('2026-05-08T09:30:00+08:00') + i * 60000,
    p: 9.5 + i * 0.011,
    average: 10,
    volume: 200,
  }));
  const base = {
    ...state,
    stocks: [{ symbol, name: '测试股', pinned: true }],
    series: { [symbol]: points },
    chartPrefs: { ...state.chartPrefs, tradeMarkers: false },
  };
  return base;
}
async function checkChartCost(win) {
  for (const [width, height, layout] of [
    [1080, 680, 'expanded'],
    [280, 480, 'compact'],
    [374, 334, 'compact'],
    [960, 680, 'chart'],
  ]) {
    win.setSize(width, height);
    await loadPortfolio(win, layout, chartState());
    const bars = require('../../dist/demo-kline.js').demoDaily('SZ.000158', '2026-05-08', 10.05, 40);
    await win.webContents.executeJavaScript(
      'window.desktop.run=async()=>({klinePage:{bars:' +
        JSON.stringify(bars) +
        ',hasMore:false,status:"ready"}});void 0',
    );
    await win.webContents.executeJavaScript(
      'const verifyCostVisibility=' +
        verifyCostVisibility.toString() +
        ';(' +
        checkCostLine.toString() +
        ')()',
    );
    const { markerHoverScript } = require('./marker-hover.cjs');
    await win.webContents.executeJavaScript(markerHoverScript);
    await win.webContents.executeJavaScript(require('./chart-review.cjs').reviewScript);
  }
}
const { app, BrowserWindow } = require('electron');
async function run() {
  await app.whenReady();
  const win = new BrowserWindow({
    show: false,
    frame: false,
    webPreferences: { backgroundThrottling: false },
  });
  await checkChartCost(win);
  app.exit(0);
}
void run().catch(error => {
  console.error(error);
  app.exit(1);
});
