const { test } = require('node:test');
const assert = require('node:assert/strict');
const { closedReport } = require('../dist/positions.js');
const day = '2026-05-02';
const symbol = 'SZ.000001';
function trade(id, kind, price, fee = 0, date = day, quantity = 100) {
  return Object.freeze({
    id,
    kind,
    price,
    fee,
    day: date,
    quantity,
    feePending: false,
    at: Date.parse(date + 'T10:00:00+08:00'),
  });
}
function report(trades, since = '', code = symbol) {
  return closedReport([{ symbol: code, name: '测试', trades: Object.freeze(trades) }], since, day);
}
test('按清仓日跨月纳入已有持仓，做 T 只结算一次，收益率按峰值净投入', () => {
  const { cycles, totals } = report(
    [
      trade('1', 'opening', 20, 0, '2026-04-30'),
      trade('2', 'buy', 18, 5),
      trade('3', 'sell', 19, 6),
      trade('4', 'sell', 22, 6),
      trade('5', 'buy', 24, 5),
    ],
    '2026-05-01',
  );
  assert.equal(totals.count, 1);
  const [cycle] = cycles;
  assert.equal(cycle.days, 3);
  assert.equal(cycle.opening, true);
  assert.equal(cycle.peak, 3805);
  assert.equal(cycle.net, 283);
  assert.equal(cycle.fees, 17);
  assert.equal(cycle.returnPct, (283 / 3805) * 100);
  assert.equal(cycle.trades.length, 4);
});
test('同日清仓再买单列，股票按各轮峰值之和加权，平局计入胜率分母', () => {
  const result = report([
    trade('1', 'buy', 10),
    trade('2', 'sell', 11),
    trade('3', 'buy', 20),
    trade('4', 'sell', 19.5),
    trade('5', 'buy', 10),
    trade('6', 'sell', 10),
  ]);
  assert.deepEqual(
    result.cycles.map(row => row.id),
    ['6', '4', '2'],
  );
  assert.equal(result.stocks[0].returnPct, 1.25);
  assert.equal(result.totals.net, 50);
  assert.equal(result.totals.wins, 1);
  assert.equal(result.totals.losses, 1);
  assert.equal(result.totals.winRate, (1 / 3) * 100);
  assert.equal(result.totals.estimated, false);
});
test('待补按股票或 ETF 预估，显式零保留，修改或删除后重新计算', () => {
  const buy = trade('1', 'buy', 10);
  const sell = trade('2', 'sell', 11);
  const pending = { ...sell, feePending: true };
  assert.equal(report([buy, pending]).totals.net, 94.44);
  assert.equal(report([buy, pending], '', 'SH.510300').totals.net, 95);
  assert.equal(report([buy, pending]).totals.estimated, true);
  assert.equal(report([buy, { ...sell, fee: 6, feeSource: 'estimated' }]).totals.estimated, true);
  assert.equal(report([buy, sell]).totals.net, 100);
  assert.equal(report([buy]).totals.winRate, null);
});
test('反 T 卖出净额抵减再投入，排除筛选前已经结束的轮次', () => {
  const result = report(
    [
      trade('1', 'buy', 10, 0, '2026-04-29'),
      trade('2', 'sell', 12, 0, '2026-04-30'),
      trade('3', 'buy', 10, 5, day, 200),
      trade('4', 'sell', 12, 6),
      trade('5', 'buy', 11, 5),
      trade('6', 'sell', 11, 6, day, 200),
    ],
    day,
  );
  assert.equal(result.cycles.length, 1);
  assert.equal(result.cycles[0].peak, 2005);
  assert.equal(result.totals.net, 278);
});
