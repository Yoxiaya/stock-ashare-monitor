async function waitFor(find) {
  const deadline = performance.now() + 5000;
  while (!find()) {
    if (performance.now() > deadline)
      throw Error(
        '图表复盘检查超时 ' +
          innerWidth +
          ' ' +
          find +
          ' ' +
          document.querySelector('.chart-legend')?.textContent,
      );
    await new Promise(resolve => setTimeout(resolve, 40));
  }
  return find();
}
async function verifyReview() {
  const state = await window.desktop.getState();
  const symbol = state.positions[0].symbol;
  const compact = state.layout === 'compact';
  const key = ['viewport-v1', state.mode, symbol, 'intraday', 'none', state.layout].join(':');
  const active = () => document.querySelector('.chart-toolbar .active')?.textContent;
  const setPeriod = period => window.publishState({ ...state, symbolPeriods: { [symbol]: period } });
  setPeriod('1d');
  await waitFor(() => active() === (compact ? '分时' : '日K'));
  if (!compact) {
    localStorage.setItem(
      key,
      JSON.stringify({ from: -79, to: -60, day: '2026-05-08', anchor: state.series[symbol][39].t }),
    );
    setPeriod('intraday');
    await waitFor(() => active() === '分时');
  }
  const panes = await waitFor(() => document.querySelector('.chart-panes canvas')?.closest('.chart-panes'));
  const rect = panes.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + 28;
  await waitFor(() => {
    panes.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y }),
    );
    return document.querySelector('.chart-menu');
  });
  const item = [...document.querySelectorAll('.chart-menu .ant-menu-item')].find(node =>
    node.textContent.includes('区间测量'),
  );
  if (compact) {
    if (item) throw Error('小窗不应显示区间测量');
    return;
  }
  if (!item) throw Error('缺少区间测量');
  item.click();
  const overlay = await waitFor(() => document.querySelector('[aria-label="区间测量"]'));

  const drag = (type, clientX) =>
    overlay.dispatchEvent(
      new PointerEvent(type, { bubbles: true, clientX, clientY: y, isPrimary: true, pointerId: 1 }),
    );
  const label = () => document.querySelector('.chart-legend [role=status]')?.textContent;
  const left = x - rect.width * 0.2;
  const right = x + rect.width * 0.2;
  await waitFor(() => {
    if (/^09:5\d .*→ 10:0\d .*\(\+/.test(label())) return true;
    drag('pointerdown', left);
    drag('pointerup', right);
    return false;
  });
  drag('pointerdown', right);
  drag('pointerup', left);
  await waitFor(() => label()?.includes('(-'));
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await waitFor(() => !overlay.isConnected);
  panes.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
  await waitFor(() => JSON.parse(localStorage.getItem(key))?.anchor === state.series[symbol][38].t);
  setPeriod('1d');
  await waitFor(() => active() === '日K');
  const tomorrow = state.series[symbol].map(point => ({ ...point, t: point.t + 86400000 }));
  window.publishState({ ...state, series: { [symbol]: tomorrow } });
  await waitFor(() => active() === '分时' && !localStorage.getItem(key));
}
module.exports = {
  reviewScript: '(async()=>{' + waitFor.toString() + 'await (' + verifyReview.toString() + ')()})()',
};
