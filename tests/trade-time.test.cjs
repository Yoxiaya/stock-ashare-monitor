const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  changeBooks,
  positionValue,
  tradeBuckets,
  matchTradeMinutes,
  timeSource,
  matchedLots,
} = require('../dist/positions.js');
const day = '2026-05-08';
const minute = 60000;
const now = Date.parse(day + 'T10:35:00+08:00');
const symbol = 'SZ.000001';
const command = {
  action: 'record',
  symbol,
  name: '测试股',
  trade: { kind: 'buy', quantity: 100, price: 10, fee: 5 },
};
const located = { action: 'locate', symbol, tradeId: 'buy', markerAt: now - 10 * minute };
test('分时匹配按分钟区间和录入时间过滤，旧日、未来、零成交量不会进入候选', () => {
  const tick = { t: now, p: 10.1, high: 10.2, low: 10 };
  const points = [
    { t: now - 2 * minute, p: 10 },
    tick,
    { ...tick, t: now + minute },
    { ...tick, t: now - 86400000 },
    { ...tick, t: now - minute, volume: 0 },
    { t: now - 3 * minute, p: 10.01 },
  ];
  assert.deepEqual(
    matchTradeMinutes(points, day, 10, now).map(point => point.t),
    [now, now - 2 * minute],
  );
  assert.deepEqual(matchTradeMinutes(points, day, 9, now), []);
});
test('估算与手动定位只影响分时和分钟标记，补费保留位置，修改成交价作废旧估算', () => {
  const estimatedAt = now - 5 * minute;
  const books = changeBooks([], { ...command, estimatedAt }, now, 'buy');
  const original = books[0].trades[0];
  assert.equal(original.at, now);
  assert.equal(timeSource(original), '智能匹配');
  assert.ok(tradeBuckets([original], 'intraday', [estimatedAt]).get(estimatedAt).buy);
  assert.ok(tradeBuckets([original], '5m', [estimatedAt]).get(estimatedAt).buy);
  const edit = { ...command, editId: 'buy', trade: { ...command.trade, fee: 6 } };
  const changed = changeBooks(books, edit, now + 86400000, 'unused');
  assert.equal(changed[0].trades[0].timing.at, estimatedAt);
  const repriced = changeBooks(books, { ...edit, trade: { ...edit.trade, price: 11 } }, now, 'unused');
  assert.equal(repriced[0].trades[0].timing, undefined);
  const moved = changeBooks(books, located, now, 'unused');
  assert.equal(timeSource(moved[0].trades[0]), '手动定位');
  assert.equal(moved[0].trades[0].at, now);
  assert.deepEqual(positionValue(moved[0], undefined, day), positionValue(books[0], undefined, day));
  assert.equal(original.timing.at, estimatedAt);
  assert.throws(() => changeBooks(books, { ...located, markerAt: now + 1 }, now, 'unused'));
  assert.throws(() => changeBooks(books, { ...located, markerAt: now - 86400000 }, now, 'unused'));
  assert.throws(() => changeBooks(books, { ...edit, estimatedAt: now + 1 }, now + minute, 'unused'));
});
test('估算不改变做 T 配对，手填时间重排时校验卖出不能超过持仓', () => {
  const held = changeBooks([], command, now, 'buy');
  const sell = { ...command, trade: { ...command.trade, kind: 'sell', price: 11 } };
  const sold = changeBooks(held, sell, now + minute, 'sell');
  const moved = changeBooks(sold, { ...located, tradeId: 'sell' }, now + minute, 'unused');
  assert.deepEqual(
    moved[0].trades.map(trade => trade.id),
    ['buy', 'sell'],
  );
  assert.equal(Array.from(matchedLots(moved[0].trades))[0].gross, 100);
  assert.throws(
    () => changeBooks(moved, { ...sell, editId: 'sell', executionTime: '10:15' }, now + minute, 'unused'),
    /超过/,
  );
  const confirmed = changeBooks(
    moved,
    { ...sell, editId: 'sell', executionTime: '10:40' },
    now + 10 * minute,
    'unused',
  )[0].trades[1];
  assert.equal(timeSource(confirmed), '手动填写');
  assert.equal(confirmed.at, now + 5 * minute);
  assert.equal(confirmed.timing.at, confirmed.at);
  assert.equal(confirmed.recordedAt, now + minute);
});
