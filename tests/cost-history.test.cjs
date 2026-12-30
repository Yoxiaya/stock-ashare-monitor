const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  costSummary,
  holdingCycles,
  historicalCosts,
  positionValue,
  calculateClosedCycle,
} = require('../dist/positions.js');
const { periodStart } = require('../dist/kline.js');
const { normalizeChartPrefs } = require('../dist/chart-prefs.js');
const time = (day, clock = '10:00') => Date.parse(day + 'T' + clock + ':00+08:00');
const day = '2026-04-02';
function fill(id, kind, price, fee = 0, clock = '10:00', quantity = 100) {
  return Object.freeze({ id, kind, price, quantity, at: time(day, clock), day, fee, feePending: false });
}
const trades = Object.freeze([
  fill('1', 'opening', 20, 0, '13:30'),
  fill('2', 'buy', 18, 5),
  fill('3', 'sell', 19.5, 6, '10:15'),
  fill('4', 'sell', 19, 6, '14:00'),
]);

test('逐笔成本复用含费摊薄计算，清仓不绘零成本，做 T 收益不重复入账', () => {
  const result = costSummary(trades);
  assert.deepEqual(
    result.points.map(point => point.after),
    [20, 19.025, 18.61, null],
  );
  assert.equal(result.final, 18.61);
  assert.equal(result.trips.net, 139);
  assert.equal(result.peak, 200);
  for (const [index, point] of result.points.slice(0, -1).entries()) {
    const holding = positionValue({ trades: trades.slice(0, index + 1) }, undefined, day);
    assert.equal(point.after, holding.average);
  }
});
test('同日重建独立分轮，单笔、负成本和待补费用保留', () => {
  const reopened = fill('5', 'buy', 2);
  const cycles = [...holdingCycles([...trades, reopened])];
  assert.deepEqual(
    cycles.map(cycle => cycle.closed),
    [true, false],
  );
  assert.equal(costSummary(cycles[1].trades).change, 0);
  const negative = costSummary([
    fill('6', 'buy', 2, 0, '10:00', 200),
    { ...fill('7', 'sell', 5), feePending: true },
  ]);
  assert.equal(negative.final, -1);
  assert.equal(negative.pending, true);
});
test('动态成本按分钟和分时取当时成本，期初在开盘生效，离场不跨周期连线', () => {
  const entries = [...trades, fill('5', 'buy', 17, 0, '14:50')];
  const times = ['09:30', '10:00', '10:15', '14:00', '14:50'].map(clock => time(day, clock));
  for (const period of ['intraday', '5m']) {
    const result = historicalCosts(entries, period, times);
    assert.deepEqual(
      result.map(row => row.value),
      [20, 19.025, 18.61, null, 17],
    );
    assert.deepEqual(
      result.map(row => row.cycle),
      [1, 1, 1, 1, 2],
    );
  }
  assert.equal(historicalCosts(entries, 'intraday', [times.at(-1)])[0].value, 17);
});
test('日周月线使用周期末成本，历史配置默认水平线', () => {
  for (const period of ['1d', '1w', '1M']) {
    const times = [periodStart(period, time(day))];
    assert.equal(historicalCosts(trades, period, times)[0].value, null);
    assert.equal(historicalCosts(trades.slice(0, 3), period, times)[0].value, 18.61);
  }
  assert.equal(normalizeChartPrefs({}).historicalCost, false);
  assert.equal(normalizeChartPrefs({ historicalCost: true }).historicalCost, true);
});

test('已清仓周期沿用清仓统计的费用估值，不改变原始记录', () => {
  const pending = { ...trades[1], fee: 0, feePending: true };
  const entries = [trades[0], pending, ...trades.slice(2)];
  const closed = calculateClosedCycle({ symbol: 'SZ.000001', name: '模拟', trades: entries }, entries);
  assert.equal(costSummary(closed.trades).final, 18.6102);
  assert.equal(pending.fee, 0);
});
