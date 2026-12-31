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
  return find();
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
async function checkMarkerMenu(labels, wait) {
  const { canvas, x, y } = labels.get('B');
  const pane = canvas.parentElement.querySelector('canvas:last-child');
  const rect = pane.getBoundingClientRect();
  const placement = () => document.querySelector('[aria-label="重新定位交易"]');
  const original = window.desktop.run;
  let saved;
  window.desktop.run = async command => {
    if (command.action === 'locate') {
      saved = command;
      return {};
    }
    return await original(command);
  };
  async function openPlacement() {
    pane.dispatchEvent(
      new MouseEvent('contextmenu', {
        view: window,
        bubbles: true,
        clientX: Math.round(rect.left + x),
        clientY: Math.round(rect.top + y),
      }),
    );
    const menu = await wait(() =>
      [...document.querySelectorAll('.chart-menu li')].find(item =>
        item.textContent.includes('在图中重新定位'),
      ),
    );
    menu.click();
    return await wait(placement);
  }
  const surface = await openPlacement();
  const clientX = rect.left + rect.width / 2;
  surface.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX }));
  await wait(() => surface.textContent.includes('行情'));
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await wait(() => !placement());
  if (saved) throw Error('取消定位仍修改流水');
  const next = await openPlacement();
  next.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX }));
  await wait(() => !placement() && saved);
  if (saved.tradeId !== 'b' || !Number.isFinite(saved.markerAt)) throw Error('未选中正确的买入流水');
  window.desktop.run = original;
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
    await checkMarkerMenu(labels, wait);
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
    checkMarkerMenu.toString() +
    'await (' +
    checkMarkerHover.toString() +
    ')()})()',
};
