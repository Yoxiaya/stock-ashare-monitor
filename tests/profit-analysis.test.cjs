const { test } = require('node:test');
const assert = require('node:assert/strict');
const { analyzeProfit } = require('../dist/positions.js');
const range = { start: '2026-01-01', end: '2026-01-31' };
const symbol = 'SZ.000001';
const name = '测试甲';
function record(day, daily, closed = true) {
  return { day, daily, closed, pct: 5, items: [{ symbol, name, daily }] };
}
const day = '2026-01-05';
function trade(at, kind, price, quantity = 100, fee = 5) {
  return { id: String(at), day, at, kind, quantity, price, fee, feeSource: 'confirmed' };
}
test('按有记录日排序，历史缺日不补零，持平中断连续天数，首日亏损计入回撤', () => {
  const rows = [
    record('2026-02-01', 100),
    record('2026-01-12', 0),
    record(day, -10),
    record('2026-01-09', 5),
    record('2026-01-06', -5),
    record('2026-01-15', 10, false),
  ];
  const report = analyzeProfit(Object.fromEntries(rows.map(row => [row.day, row])), [], range);
  assert.deepEqual(
    report.points.map(entry => entry.total),
    [-10, -15, -10, -10, 0],
  );
  const stats = report.summary;
  assert.deepEqual(
    [stats.wins, stats.losses, stats.flat, stats.winRate, stats.longestWin, stats.longestLoss],
    [2, 2, 1, 50, 1, 2],
  );
  assert.deepEqual(
    [stats.average, stats.best.daily, stats.worst.daily, stats.drawdown, stats.estimates],
    [0, 10, -10, -15, 1],
  );
  assert.equal(analyzeProfit({}, [], range).summary.total, null);
  assert.equal(analyzeProfit({ [day]: record(day, 0) }, [], range).summary.winRate, null);
});
test('同日拆单按正反方向合并，费用按成交股数分摊，不重复计算每日盈亏', () => {
  const trades = [
    trade(0, 'opening', 10),
    trade(1, 'buy', 10),
    trade(2, 'sell', 11, 50),
    trade(3, 'sell', 12, 50),
    trade(4, 'sell', 9),
    trade(5, 'buy', 10, 200, 10),
  ];
  const book = { symbol, name, trades: trades.toReversed() };
  const report = analyzeProfit({ [day]: record(day, 35) }, [book], range);
  assert.equal(report.fees.count, 5);
  assert.deepEqual([report.buy.turnover, report.sell.turnover, report.fees.total], [3000, 2050, 30]);
  assert.deepEqual([report.forward.count, report.forward.net, report.reverse.net], [1, 135, -110]);
  assert.deepEqual(
    [report.trips.count, report.trips.gross, report.trips.fees, report.trips.net],
    [2, 50, 25, 25],
  );
  assert.deepEqual(
    [report.trips.winRate, report.trips.average, report.trips.best, report.trips.worst],
    [50, 12.5, 135, -110],
  );
  assert.deepEqual([report.points[0].net, report.points[0].fees, report.summary.total], [25, 30, 35]);
  assert.equal(book.trades[0].at, 5);
});
test('保留已清仓和仅有流水的股票，个股不复用组合收益率，待补费用标为估算', () => {
  const trades = [
    { ...trade(1, 'buy', 10), feeSource: 'estimated' },
    { ...trade(2, 'sell', 12, 100, 0), feePending: true },
  ];
  const books = [{ symbol: 'SH.600000', name: '测试乙', trades }];
  const records = { [day]: record(day, 25) };
  const report = analyzeProfit(records, books, range);
  assert.deepEqual(
    report.stocks.map(item => item.daily),
    [25, null],
  );
  assert.equal(report.trips.approximate, true);
  assert.equal(report.summary.estimates, 1);
  assert.equal(report.fees.pending, 1);
  const stock = analyzeProfit(records, books, range, symbol);
  assert.equal(stock.points[0].pct, null);
  assert.equal(stock.fees.count, 0);
  assert.equal(stock.summary.total, 25);
  assert.equal(analyzeProfit(records, books, { ...range, start: '2026-01-06' }).stocks.length, 0);
});

test('正反 T 共用一笔卖出时，分摊到厘的费用不会让两组净额多算一分钱', () => {
  const trades = [trade(1, 'buy', 10), trade(2, 'sell', 11, 200, 5.01), trade(3, 'buy', 10)];
  const report = analyzeProfit({}, [{ symbol, name, trades }], range);
  assert.equal(report.trips.net, 184.99);
  assert.equal(report.trips.fees, 15.01);
  assert.equal(report.forward.net, 92.5);
  assert.equal(report.reverse.net, 92.49);
});
