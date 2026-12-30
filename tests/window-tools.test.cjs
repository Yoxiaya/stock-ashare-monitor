const { test } = require('node:test');
const assert = require('node:assert/strict');
const { miniStocks, miniSize, validatePrefs, defaultWindowPrefs } = require('../dist/window-prefs.js');
const { EdgeTimer, strip, clampBounds, snapEdge } = require('../dist/window-edge.js');
test('窗口设置拒绝不合规或重复的热键、无效透明度和持久化穿透', () => {
  const prefs = defaultWindowPrefs;
  assert.deepEqual(validatePrefs(prefs), prefs);
  for (const patch of [
    { idle: 19 },
    { hover: 101 },
    { passthrough: true },
    { source: 'bad' },
    { keys: { ...prefs.keys, pin: 'A' } },
    { keys: { ...prefs.keys, interact: '' } },
    { keys: { ...prefs.keys, pin: prefs.keys.toggle } },
  ]) {
    assert.throws(() => validatePrefs({ ...prefs, ...patch }));
  }
  assert.equal(
    validatePrefs({ ...prefs, keys: { ...prefs.keys, toggle: '', pin: 'Ctrl+Shift+F2' } }).keys.toggle,
    '',
  );
});
test('负坐标副屏双侧吸附，鼠标离开 800ms 收纳，边缘连续停留 300ms 恢复', () => {
  const area = { x: -1920, y: -120, width: 1920, height: 1080 };
  const bounds = { x: -220, y: 0, width: 220, height: 124 };
  assert.equal(snapEdge(bounds, area), 'right');
  assert.equal(snapEdge({ ...bounds, x: -1910 }, area), 'left');
  assert.equal(snapEdge({ ...bounds, x: -240 }, area), null);
  assert.equal(clampBounds({ ...bounds, x: 15 }, area).x, -220);
  assert.deepEqual(strip(bounds, 'right'), { x: 217, y: 0, width: 3, height: 124 });
  const timer = new EdgeTimer();
  const check = (x, now, hidden) => {
    timer.update(bounds, 'right', { x, y: 10 }, now);
    assert.equal(timer.collapsed, hidden);
  };
  check(50, 0, false);
  check(50, 799, false);
  check(50, 800, true);
  check(-1, 1000, true);
  check(-10, 1230, true);
  check(-2, 1300, true);
  check(-2, 1599, true);
  check(-2, 1600, false);
  check(50, 2000, false);
  timer.reset();
  check(50, 3000, false);
});
test('自选保持排序、持仓排除清仓、分组可独立查看，空列表和长列表尺寸有限', () => {
  const first = { symbol: 'SZ.000001', name: '甲', pinned: true };
  const second = { symbol: 'SH.600000', name: '乙', pinned: false };
  const state = {
    stocks: [first, second],
    positions: [
      { ...first, trades: [] },
      { ...second, trades: [{ kind: 'buy', quantity: 100 }] },
    ],
    groups: [{ id: 'g', symbols: [second.symbol, first.symbol] }],
    quotes: {},
    sorts: { watch: 'custom', members: 'custom' },
  };
  const names = source => miniStocks(state, source).map(stock => stock.name);
  assert.deepEqual(names('watch'), ['甲']);
  assert.deepEqual(names('group:g'), ['乙', '甲']);
  assert.deepEqual(names('positions'), ['乙']);
  assert.deepEqual(names('group:removed'), ['甲']);
  assert.deepEqual(miniSize(0, false), { width: 220, height: 37 });
  assert.equal(miniSize(2, false).height, 66);
  assert.equal(miniSize(200, false).height, miniSize(14, false).height);
  assert.equal(miniSize(200, true).width, miniSize(6, true).width);
});
