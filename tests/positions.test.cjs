const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  estimateTradeFee,
  needsFee,
  roundTrips,
  adjustProfitFee,
  tradeBuckets,
  pairedNet,
  dailyProfit,
  changeBooks,
  positionValue,
  previewTrade,
  previewRoundTrip,
  summarizePositions,
  quantityOf,
} = require('../dist/positions.js');

const at = Date.parse('2026-12-21T10:30:00+08:00');
const today = '2026-12-21';
const quote = { at, symbol: 'SZ.000001', price: 13, prevClose: 11 };

test('做 T 仅配对本轮两笔，含双边费用，先买或先卖均按原持仓摊薄', () => {
  const [book] = trade(trade([], 'opening', 100, 10), 'buy', 100, 12, 5);
  const original = structuredClone(book);
  const plan = { quantity: 100, buyPrice: 10, sellPrice: 11, buyFee: 5.01, sellFee: 5.56 };
  for (const first of ['buy', 'sell']) {
    const result = previewRoundTrip(book, { ...plan, first }, at);
    assert.equal(result.gross, 100);
    assert.equal(result.fees, 10.57);
    assert.equal(result.net, 89.43);
    assert.equal(result.after.quantity, 200);
    assert.equal(result.after.average.toFixed(3), '10.578');
    assert.equal(result.isReopened, false);
  }
  assert.deepEqual(book, original);
});

test('做 T 先清仓再买回重置成本，支持零费、亏损和超量校验', () => {
  const [book] = trade([], 'opening', 100, 10);
  const plan = { first: 'sell', quantity: 100, buyPrice: 12, sellPrice: 11, buyFee: 5, sellFee: 0 };
  const result = previewRoundTrip(book, plan, at);
  assert.equal(result.isReopened, true);
  assert.equal(result.after.average, 12.05);
  assert.equal(result.net, -105);
  for (const first of ['buy', 'sell'])
    assert.throws(() => previewRoundTrip(book, { ...plan, first, quantity: 101 }, at), /超过/);
});

test('删除一笔重算持仓，禁止超卖、失效 ID 和破坏下一轮期初', () => {
  function remove(books, tradeId) {
    return changeBooks(books, { action: 'delete-trade', symbol: quote.symbol, tradeId }, at, 'unused');
  }
  const opening = trade([], 'opening', 100, 10);
  const bought = trade(opening, 'buy', 100, 12, 5);
  const sold = trade(bought, 'sell', 200, 15, 6);
  assert.deepEqual(remove(sold, '2'), bought);
  assert.deepEqual(remove(bought, '1'), opening);
  assert.deepEqual(remove(opening, '0'), []);
  assert.throws(() => remove(sold, '1'), /超过/);
  assert.throws(() => remove(sold, 'missing'), /流水/);
  assert.throws(() => remove(trade(sold, 'opening', 50, 9), '2'), /已有持仓/);
  assert.equal(sold[0].trades.length, 3);
});

test('试算按实记规则计费、摊薄和清仓，原流水不变', () => {
  const [book] = trade([], 'opening', 100, 10);
  const original = structuredClone(book);
  const buy = previewTrade(book, { kind: 'buy', quantity: 100, price: 12, fee: 5 }, at);
  assert.equal(buy.cash, 1205);
  assert.equal(buy.after.average, 11.025);
  const sell = { kind: 'sell', quantity: 50, price: 12, fee: 6 };
  const result = previewTrade(book, sell, at);
  assert.equal(result.cash, 594);
  assert.equal(result.after.average, 8.12);
  assert.equal(previewTrade(book, { ...sell, quantity: 100 }, at).after.quantity, 0);
  assert.throws(() => previewTrade(book, { ...sell, quantity: 101 }, at), /超过/);
  assert.deepEqual(book, original);
});
function trade(books, kind, quantity, price, fee = 0, editId) {
  const cmd = {
    type: 'position',
    mode: 'demo',
    symbol: '000001',
    action: 'record',
    name: '',
    editId,
    trade: { kind, quantity, price, fee },
  };
  return changeBooks(books, cmd, at, String(books[0]?.trades.length ?? 0), quote);
}

test('已有仓位按昨收，今日买入按成交价，加仓含费用，减仓按卖出净额冲减成本', () => {
  let books = trade([], 'opening', 100, 10);
  assert.equal(books[0].symbol, 'SZ.000001');
  const first = positionValue(books[0], quote, today);
  assert.equal(first.daily, 200);
  assert.equal(first.floating, 300);
  assert.equal(first.returnPct, 30);
  books = trade(books, 'buy', 100, 12, 4);
  books = trade(books, 'sell', 50, 14, 3);
  const row = positionValue(books[0], quote, today);
  assert.equal(row.quantity, 150);
  assert.equal(row.average, 1507 / 150);
  assert.equal(row.value, 1950);
  assert.equal(row.floating, 443);
  assert.equal(row.daily, 343);
  assert.equal(row.base, 2304);
  const next = positionValue(
    books[0],
    { ...quote, at: at + 86400000, price: 12, prevClose: 13 },
    '2026-12-22',
  );
  assert.equal(next.daily, -150);
  assert.equal(next.floating, 293);
});

test('清仓后恢复流水仍保留今日盈亏，次日不重复计入，重开仓独立计算成本', () => {
  let books = trade(trade([], 'opening', 100, 10), 'sell', 100, 12, 2);
  const book = JSON.parse(JSON.stringify(books))[0];
  assert.equal(quantityOf(book), 0);
  const closed = positionValue(book, undefined, today);
  assert.equal(closed.floating, 0);
  assert.equal(summarizePositions([closed]).daily, 98);
  assert.equal(summarizePositions([positionValue(book, undefined, '2026-12-22')]).daily, 0);
  books = trade(books, 'buy', 50, 14);
  const reopened = positionValue(books[0], quote, today);
  assert.equal(reopened.average, 14);
  assert.equal(reopened.daily, 48);
  assert.equal(reopened.floating, -50);
});

test('今日买入不需要昨收，缺失价格或昨收不产生虚假盈亏或部分汇总', () => {
  const buy = trade([], 'buy', 100, 12, 3)[0];
  const row = positionValue(buy, { ...quote, prevClose: null }, today);
  assert.equal(row.daily, 97);
  assert.equal(row.floating, 97);
  const opening = { ...buy, trades: [{ ...buy.trades[0], kind: 'opening', previousClose: null }] };
  const partial = positionValue(opening, { ...quote, prevClose: 0 }, today);
  assert.equal(partial.daily, null);
  assert.equal(summarizePositions([row, partial]).daily, null);
  const missing = positionValue(opening, undefined, today);
  assert.equal(summarizePositions([row, missing]).value, null);
  assert.equal(summarizePositions([row, missing]).floating, null);
  assert.equal(positionValue(buy, quote, '2026-12-22').daily, null);
});

test('卖超、重复录入和非法输入被拒，编辑早期流水后重新校验后续交易', () => {
  const books = trade(trade([], 'opening', 100, 10), 'sell', 80, 12);
  assert.throws(() => trade(books, 'sell', 21, 10), /超过/);
  assert.throws(() => trade(books, 'opening', 10, 10), /已有持仓/);
  assert.throws(() => trade(books, 'opening', 70, 11, 0, '0'), /超过/);
  assert.throws(() => trade(books, 'buy', 2.5, 10), /正整数/);
  assert.throws(() => trade(books, 'buy', 2, NaN), /价格/);
  assert.throws(() => trade(books, 'buy', 2, 10, -1), /费用/);
  assert.equal(quantityOf(books[0]), 20);
  const corrected = trade(books, 'opening', 120, 11, 0, '0');
  assert.equal(quantityOf(corrected[0]), 40);
  assert.equal(corrected[0].trades.length, 2);
  assert.deepEqual(changeBooks(corrected, { action: 'delete', symbol: '000001' }, at, 'unused'), []);
});

test('已有持仓与当天买入的盈亏口径不同，更正不改原交易时间、金额和数量', () => {
  const pairs = [
    ['SZ.000001', 200, 10.125, 10, 9.9, 20, -25],
    ['SH.600000', 400, 5.5, 5.25, 5.2, 20, -100],
  ].map(([symbol, quantity, price, last, prevClose, daily, floating]) => {
    const q = { symbol, at, price: last, prevClose };
    const cmd = {
      type: 'position',
      mode: 'demo',
      symbol,
      action: 'record',
      name: '',
      trade: { kind: 'opening', quantity, price, fee: 0 },
    };
    const books = changeBooks([], cmd, at, 'first');
    const before = positionValue(books[0], q, today);
    assert.equal(before.daily, daily);
    assert.equal(before.floating, floating);
    const corrected = changeBooks(
      books,
      { ...cmd, editId: 'first', trade: { ...cmd.trade, kind: 'buy' } },
      at + 86400000,
      'other',
    );
    assert.deepEqual(corrected[0].trades[0], { ...books[0].trades[0], kind: 'buy' });
    const after = positionValue(corrected[0], q, today);
    assert.equal(after.daily, floating);
    return { before, after };
  });
  const before = summarizePositions(pairs.map(p => p.before));
  const after = summarizePositions(pairs.map(p => p.after));
  assert.equal(before.daily, 40);
  assert.equal(before.floating, -125);
  assert.equal(after.daily, -125);
  assert.equal(after.dailyPct.toFixed(2), '-2.96');
});

test('更正开仓类型不能更改卖出方向或将加仓改为期初持仓', () => {
  const books = trade(trade(trade([], 'buy', 200, 4), 'buy', 50, 3), 'sell', 20, 5);
  assert.throws(() => trade(books, 'opening', 50, 3, 0, '1'));
  assert.throws(() => trade(books, 'buy', 20, 5, 0, '2'));
  assert.throws(() => trade(books, 'sell', 50, 3, 0, '1'));
  assert.equal(trade(books, 'opening', 200, 4, 0, '0')[0].trades[0].kind, 'opening');
});

test('盈亏日历仅汇总完整报价，区分盘中、收盘和模拟', () => {
  const books = trade([], 'opening', 100, 9);
  const run = (q, now, live = true) => dailyProfit(books, { [quote.symbol]: q }, now, live);
  const close = Date.parse(today + 'T15:00:00+08:00');
  assert.equal(run(quote, at).daily, 200);
  assert.equal(run(quote, close).closed, false);
  assert.equal(run({ ...quote, at: close }, close).closed, true);
  assert.equal(run({ ...quote, at: close }, close, false).closed, false);
  assert.equal(run({ ...quote, prevClose: null }, at).daily, 200);
  assert.equal(run(quote, at + 86400000), null);
  assert.equal(run(quote, at - 2 * 3600000), null);
  assert.equal(
    dailyProfit([...books, { ...books[0], symbol: 'SH.510300' }], { [quote.symbol]: quote }, at, true),
    null,
  );
  assert.equal(dailyProfit([], {}, at, true), null);
});

test('盈亏日历包含当日清仓净额，零盈亏有记录，隔日不重复', () => {
  const books = trade(trade([], 'buy', 100, 10, 2), 'sell', 100, 10.04, 2);
  const day = dailyProfit(books, {}, at, true);
  assert.equal(day.day, today);
  assert.equal(day.daily, 0);
  assert.equal(day.items[0].daily, 0);
  assert.equal(dailyProfit(books, {}, at + 86400000, true), null);
});

test('待补费用、旧数据零费用与确认免佣可区分，次日补费用原成交日期', () => {
  const cmd = {
    action: 'record',
    symbol: '000001',
    name: '',
    executionTime: '10:05',
    trade: { kind: 'buy', price: 12.3455, quantity: 1, fee: 0, feePending: true },
  };
  const [book] = changeBooks([], cmd, at, 'a', quote);
  const t = book.trades[0];
  assert.equal(t.at, Date.parse(today + 'T10:05:00+08:00'));
  assert.equal(needsFee(t), true);
  assert.equal(needsFee({ ...t, feePending: undefined }), true);
  assert.equal(needsFee({ ...t, kind: 'opening' }), false);
  assert.equal(positionValue(book, quote, today).daily, 0.65);
  assert.throws(() => changeBooks([], { ...cmd, executionTime: '25:00' }, at, 'bad'));
  assert.throws(() => changeBooks([], { ...cmd, executionTime: '10:35' }, at, 'bad'));
  const record = dailyProfit([book], { [quote.symbol]: quote }, at, true);
  for (const fee of [0, 1]) {
    const edit = { ...cmd, editId: 'a', trade: { ...cmd.trade, fee, feePending: false } };
    const next = changeBooks([book], edit, at + 86400000, 'x')[0].trades[0];
    assert.equal(next.at, t.at);
    assert.equal(needsFee(next), false);
    const fixed = adjustProfitFee(record, book.symbol, t, next);
    assert.equal(fixed.daily, fee ? -0.35 : 0.65);
    assert.equal(fixed.items[0].daily, fixed.daily);
    assert.equal(fixed.base, record.base + fee);
  }
});

test('同日做 T 按先后配对，允许先卖再买，费用按匹配数量分摊', () => {
  const opening = trade([], 'opening', 500, 10);
  const a = trade(opening, 'sell', 200, 11, 4);
  const b = trade(a, 'buy', 100, 10, 2);
  assert.deepEqual(roundTrips(b[0]).get(today), {
    quantity: 100,
    gross: 100,
    fees: 4,
    net: 96,
    pending: false,
  });
  const c = trade(b, 'buy', 200, 12, 2);
  assert.equal(roundTrips(c[0]).get(today).net, -7);
  const d = trade(c, 'sell', 100, 13, 1);
  assert.equal(roundTrips(d[0]).get(today).net, 91);
  const [first, second, third] = b[0].trades;
  assert.equal(roundTrips({ trades: [first, second, { ...third, day: '2026-12-22' }] }).size, 0);
  assert.equal(
    roundTrips({ trades: [first, second, { ...third, fee: 0, feePending: true }] }).get(today).pending,
    true,
  );
});

test('图表同日买卖均保留，不标记期初库存或错配到相邻日期', () => {
  const book = trade(trade(trade([], 'opening', 200, 5), 'buy', 100, 10), 'sell', 50, 12)[0];
  const start = Date.parse(today + 'T00:00:00+08:00');
  const [, buy, sell] = book.trades;
  const common = { count: 1, fee: 0, pending: false, estimated: false };
  const pair = { quantity: 50, gross: 100, fees: 0, estimated: false };
  const both = {
    buy: {
      ...common,
      first: buy,
      last: buy,
      quantity: 100,
      cash: 1000,
      averageAfter: 2000 / 300,
      pair: { ...pair, cash: 600 },
    },
    sell: {
      ...common,
      first: sell,
      last: sell,
      quantity: 50,
      cash: 600,
      averageAfter: 1400 / 250,
      pair: { ...pair, cash: 500 },
    },
  };
  assert.deepEqual(tradeBuckets(book.trades, '1d', [start]).get(start), both);
  assert.deepEqual(tradeBuckets(book.trades, '5m', [at]).get(at), both);
  assert.deepEqual(tradeBuckets(book.trades, 'intraday', [at - 1000]).get(at - 1000), both);
  assert.equal(tradeBuckets(book.trades, '1d', [start - 86400000]).size, 0);
  assert.equal(tradeBuckets(book.trades, 'intraday', [at - 120000]).size, 0);
});

test('跨日减仓将卖出净额摊入余仓，最后每股成本为 10.777', () => {
  const symbol = 'SZ.000001';
  const quantity = 200;
  const lastFee = estimateTradeFee({ kind: 'sell', isFund: false, price: 11.2, quantity });
  assert.equal(lastFee, 6.14);
  const records = [
    ['2025-03-03', 'buy', 12.34, 5.02],
    ['2025-03-04', 'buy', 11.5, 5.02],
    ['2025-03-05', 'sell', 12, 6.22],
    ['2025-03-07', 'buy', 10, 5.02],
    ['2025-03-10', 'sell', 11.2, lastFee],
  ];
  const trades = records.map(([day, kind, price, fee]) => ({
    day,
    kind,
    price,
    fee,
    quantity,
    id: day,
    at: Date.parse(day + 'T10:00:00+08:00'),
    previousClose: null,
  }));
  const book = { symbol, name: '模拟股票', trades };
  const day = trades.at(-1).day;
  const firstSale = positionValue({ ...book, trades: trades.slice(0, 3) }, undefined, day);
  assert.equal(firstSale.average.toFixed(4), '11.9213');
  const result = positionValue(book, undefined, day);
  assert.equal(result.quantity, 200);
  assert.equal(result.average.toFixed(4), '10.7771');
  assert.equal(result.average.toFixed(3), '10.777');
});

test('标记按完整账本计算成交后的成本，反 T 部分配对按数量分摊双边费用', () => {
  const book = trade(trade(trade([], 'opening', 300, 10), 'sell', 200, 12, 6), 'buy', 100, 11, 5)[0];
  const trades = book.trades.map((row, index) => ({ ...row, at: at + index * 60000 }));
  const sell = tradeBuckets(trades, 'intraday', [at + 60000]).get(at + 60000).sell;
  assert.equal(sell.averageAfter, 6.06);
  assert.equal(sell.pair.quantity, 100);
  assert.equal(pairedNet(sell.pair), 92);
  const buy = tradeBuckets(trades, 'intraday', [at + 120000]).get(at + 120000).buy;
  assert.equal(buy.averageAfter, 1711 / 200);
  assert.equal(pairedNet(buy.pair), 92);
  assert.equal(buy.pair.cash, 1200);
});
test('多笔合并标记、费用待补、清仓后重新建仓和配对反转', () => {
  const opening = trade([], 'opening', 100, 10);
  const a = trade(trade(opening, 'buy', 100, 9, 5), 'sell', 200, 11, 6);
  const b = trade(trade(a, 'buy', 50, 10, 0), 'buy', 50, 10, 5)[0];
  const trades = b.trades.map((row, index) => (index === 3 ? { ...row, feePending: true } : row));
  const { buy, sell } = tradeBuckets(trades, '5m', [at]).get(at);
  assert.equal(buy.count, 3);
  assert.equal(buy.pending, true);
  assert.equal(buy.cash, 1900);
  assert.equal(buy.averageAfter, 10.05);
  assert.equal(sell.averageAfter, null);
  assert.equal(sell.pair.estimated, true);
  assert.equal(buy.pair.quantity, 200);
  assert.equal(pairedNet(sell.pair), 284);
  assert.equal(pairedNet(buy.pair), roundTrips({ ...b, trades }).get(today).net);
});
