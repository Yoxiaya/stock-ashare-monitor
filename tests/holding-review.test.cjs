const { test } = require('node:test');
const assert = require('node:assert/strict');
const { holdingReport, reviewRound } = require('../dist/positions.js');

const start = '2026-04-01',
  middle = '2026-04-02',
  today = '2026-04-03';
const tick = (day, price) => ({ price, at: Date.parse(day + 'T14:00:00+08:00') });
function fill(id, day, kind, quantity, price, fee = 0) {
  return Object.freeze({ ...tick(day, price), id, day, kind, quantity, fee, feePending: false });
}
const book = trades => ({ name: '测试股', symbol: 'SZ.000158', trades });
const opening = fill('a', start, 'opening', 400, 10);
const sale = fill('b', middle, 'sell', 200, 11);
const bar = (tradingDate, close) => ({ tradingDate, close });

test('部分卖出保留已实现收益，按每日实际持股复盘，现价覆盖同日日线', () => {
  const report = holdingReport(book([opening, sale]), today, tick(today, 12));
  const cycle = report.cycles[0];
  assert.equal(cycle.days, 3);
  assert.equal(cycle.net, 600);
  const review = reviewRound(cycle, [bar(start, 9), bar(middle, 13), bar(today, 12.5)]);
  assert.deepEqual(
    review.points.map(point => point.net),
    [-400, 800, 600],
  );
  assert.equal(review.range.high.day, middle);
  assert.equal(review.range.low.net, -400);
  assert.equal(review.giveback, 200);
  assert.equal(review.range.drawdown, (-200 / 4800) * 100);
  assert.equal(review.buys, 0);
  assert.equal(review.sells, 1);
});

test('清仓结算不使用收盘价，同日再买开新轮，做 T 不跨轮且不重复计入', () => {
  const trades = [
    opening,
    fill('b', middle, 'buy', 100, 9, 5),
    fill('c', middle, 'sell', 100, 11, 6),
    fill('d', today, 'sell', 400, 11, 6),
    fill('e', today, 'buy', 100, 12, 5),
  ];
  const { cycles, total } = holdingReport(book(trades), today, tick(today, 13));
  const [active, closed] = cycles;
  assert.equal(active.net, 95);
  assert.equal(closed.net, 583);
  assert.equal(total, 678);
  const review = reviewRound(closed, [bar(start, 10), bar(middle, 10), bar(today, 20)]);
  assert.deepEqual(
    review.points.map(point => point.net),
    [0, 189, 583],
  );
  assert.equal(review.trips.net, 189);
  assert.equal(review.trips.count, 1);
  assert.equal(closed.fees, 17);
  assert.equal(reviewRound(active, []).trips.count, 0);
  assert.equal(active.days, 1);
});

test('缺失报价、早于最后交易日的报价和无效收盘价不填零，预估与待补区分', () => {
  const trades = [opening, { ...sale, feePending: true }];
  for (const quote of [undefined, tick(start, 11), tick(today, 0)]) {
    const report = holdingReport(book(trades), today, quote);
    const cycle = report.cycles[0];
    assert.equal(report.total, null);
    assert.equal(cycle.pending, true);
    assert.equal(reviewRound(cycle, [bar(start, 0)]).range, null);
    assert.equal(reviewRound(cycle, [bar(start, 11)]).range.drawdown, null);
  }
  const closed = holdingReport(book([...trades, fill('c', today, 'sell', 200, 10)]), today).cycles[0];
  assert.equal(closed.estimated, true);
  assert.ok(closed.net < 200);
  assert.equal(reviewRound(closed, []).points[0].net, closed.net);
});
