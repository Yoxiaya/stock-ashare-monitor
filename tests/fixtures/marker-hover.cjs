// 在临时窗口中读取真实绘制坐标，覆盖标签上移、重叠和左右边缘偏移。
async function wait(find) {
  const deadline = performance.now() + 5000;
  while (!find()) {
    if (performance.now() > deadline)
      throw Error(
        '交易标记检查超时 ' +
          innerWidth +
          ' ' +
          find +
          ' ' +
          document.querySelector('.chart-readout')?.textContent,
      );
    await new Promise(resolve => setTimeout(resolve, 40));
  }
}
async function verifyMarkerLabels(labels, wait) {
  for (const [letter, expected] of [
    ['B', '10.025'],
    ['S', '9.400'],
  ]) {
    const { canvas, x, y } = labels.get(letter);
    const pane = canvas.parentElement.querySelector('canvas:last-child');
    const rect = pane.getBoundingClientRect();
    for (const type of ['mouseenter', 'mousemove'])
      pane.dispatchEvent(
        new MouseEvent(type, {
          view: window,
          bubbles: true,
          clientX: Math.round(rect.left + x),
          clientY: Math.round(rect.top + y),
        }),
      );
    const tooltip = () => document.querySelector('[aria-label="交易详情"]');
    await wait(() => tooltip()?.textContent.includes(expected));
    const text = tooltip().textContent;
    if (!text.includes('+92.50') || !text.includes(letter === 'B' ? '配对卖出' : '配对买入'))
      throw Error('做 T 配对错误 ' + text);
    if (tooltip().scrollWidth > tooltip().clientWidth + 1) throw Error('交易详情横向溢出');
  }
}
async function checkMarkerHover() {
  const state = await window.desktop.getState();
  const [book] = state.positions;
  const at = state.series[book.symbol][60].t;
  const trade = { ...book.trades[0], at, day: '2026-05-08' };
  const trades = [
    { ...trade, kind: 'opening', id: 'base', fee: 0 },
    { ...trade, kind: 'buy', id: 'b' },
    { ...trade, kind: 'sell', id: 's', quantity: 50, price: 12 },
  ];
  const next = {
    ...state,
    positions: [{ ...book, trades }],
    chartPrefs: { ...state.chartPrefs, tradeMarkers: true, costLine: false },
  };
  const labels = new Map();
  const original = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...args) {
    if (text === 'B' || text === 'S') labels.set(text, { canvas: this.canvas, x, y });
    return original.call(this, text, x, y, ...args);
  };
  try {
    window.publishState(next);
    await wait(() => labels.size === 2);
    await verifyMarkerLabels(labels, wait);
    window.publishState({ ...next, hidePositions: true });
    await wait(() => !document.querySelector('[aria-label="交易详情"]'));
  } finally {
    CanvasRenderingContext2D.prototype.fillText = original;
  }
}
module.exports = {
  markerHoverScript:
    '(async()=>{' +
    wait.toString() +
    verifyMarkerLabels.toString() +
    'await (' +
    checkMarkerHover.toString() +
    ')()})()',
};
