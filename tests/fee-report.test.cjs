const { test } = require('node:test');
const assert = require('node:assert/strict');
const { changeBooks, feeReport, feeStatus, feeTrades } = require('../dist/positions.js');
const date = '2026-12-22';
const range = { start: date, end: date };
const at = Date.parse(date + 'T10:00:00+08:00');
const symbol = 'SZ.000158';

function add(books, trade, id, editId) {
  return changeBooks(books, { symbol, action: 'record', name: '测试股', trade, editId }, at, id);
}
const buy = { kind: 'buy', price: 10, quantity: 200, fee: 5.02, feeSource: 'estimated' };
const sell = { kind: 'sell', price: 11, quantity: 100, fee: 5.56, feeSource: 'estimated' };

test('费用按成交日期统计，包含清仓股，排除期初和区间外流水', () => {
  const books = add(add([], buy, 'a'), sell, 'b');
  const legacy = {
    symbol: 'SH.510300',
    name: '基金',
    trades: [
      { ...buy, day: '2026-12-21', fee: 29 },
      { kind: 'opening', day: date, quantity: 100, price: 10, fee: 5 },
      { kind: 'sell', day: date, quantity: 100, price: 11, fee: 5 },
      { ...buy, day: '2026-12-23', fee: 29 },
    ],
  };
  const { totals, stocks, trips } = feeReport([...books, legacy], range);
  assert.equal(feeTrades(legacy, range).length, 1);
  assert.equal(totals.count, 3);
  assert.equal(totals.total, 15.58);
  assert.equal(totals.turnover, 4200);
  assert.equal(totals.buy, 5.02);
  assert.equal(totals.sell, 10.56);
  assert.equal(totals.estimated, 10.58);
  assert.equal(totals.legacy, 5);
  assert.equal(totals.unallocated, 5);
  assert.deepEqual([totals.commission, totals.stampDuty, totals.transfer], [10, 0.55, 0.03]);
  assert.deepEqual(
    stocks.map(stock => stock.total),
    [10.58, 5],
  );
  assert.equal(trips.gross, 100);
  assert.equal(trips.fees, 8.07);
  assert.equal(trips.net, 91.93);
  assert.equal(trips.ratio.toFixed(2), '8.07');
});

test('预估修改为实收后去除预估分项，待补与明确免费分开', () => {
  const original = add([], buy, 'a');
  const pending = add(original, { ...sell, fee: 0, feePending: true }, 'b');
  const report = feeReport(pending, range);
  assert.equal(report.totals.pending, 1);
  assert.equal(report.trips.pending, true);
  const updated = add(pending, { ...buy, fee: 4.8, feeSource: 'confirmed' }, 'c', 'a');
  const settled = add(updated, { ...sell, fee: 0, feeSource: 'confirmed' }, 'd', 'b');
  const { totals, trips } = feeReport(JSON.parse(JSON.stringify(settled)), range);
  assert.equal(totals.confirmedCount, 2);
  assert.equal(totals.total, 4.8);
  assert.equal(totals.unallocated, 4.8);
  assert.equal(totals.estimated, 0);
  assert.equal(totals.commission, 0);
  assert.equal(totals.pending, 0);
  assert.equal(trips.pending, false);
  assert.equal(feeStatus(original[0].trades[0]), 'estimated');
  assert.equal(feeStatus({ ...sell, fee: 0, feeSource: undefined }), 'pending');
  assert.throws(() => add([], { ...buy, fee: 5 }, 'invalid'), /预估费用/);
});

test('双向均可统计做 T，亏损时不计算费用占利润比，空区间总额为零', () => {
  const trades = [
    { ...sell, day: date, fee: 5, feeSource: 'confirmed' },
    { ...buy, day: date, price: 12, quantity: 100, fee: 5, feeSource: 'confirmed' },
  ];
  const result = feeReport([{ symbol, trades }], range);
  assert.equal(result.trips.net, -110);
  assert.equal(result.trips.ratio, null);
  assert.equal(feeReport([], range).totals.total, 0);
});
