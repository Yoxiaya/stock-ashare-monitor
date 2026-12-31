const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  startFunds,
  dailyAccountRate,
  positionValue,
  summarizePositions,
  changeCash,
  fundsSummary,
  assetHistory,
  affordableShares,
} = require('../dist/positions.js');
const at = Date.parse('2026-01-05T00:00:00+08:00');
const day = 86400000;
const trade = { at, day: '2026-01-05', id: 'old', kind: 'buy', quantity: 100, price: 10, fee: 5 };
const books = (...trades) => [{ symbol: 'SZ.000001', name: '测试股', trades }];
const start = (cash = 1000) => startFunds({ action: 'start', cash }, books(trade), 1000, at);
const add = (account, kind, amount, offset = 0) =>
  changeCash(account, { action: 'add', kind, amount, note: '模拟' }, [], kind, at + offset);
test('当日盈亏率以昨日现金与昨收市值为基准，午间资金进出按一半计入', () => {
  const today = '2026-01-06';
  const quote = { at: at + day, price: 10.5, prevClose: 10 };
  const row = { book: books(trade)[0], ...positionValue(books(trade)[0], quote, today) };
  const original = summarizePositions([row]);
  const calculate = account =>
    dailyAccountRate(account, fundsSummary(account, books(trade), 1050), [row], today, original.daily);
  assert.equal(calculate(start()), 2.5);
  assert.equal(calculate(add(start(), '入金', 1000, day * 1.5)), 2);
  assert.equal(calculate(add(start(), '出金', 800, day * 1.5)), 3.125);
  assert.equal(calculate(add(start(), '利息收入', 10, day * 1.5)), 2.5);
  assert.equal(calculate({ ...start(), initializedAt: at + day * 1.2 }), null);
  assert.equal(
    calculate({ ...start(), marks: [{ day: '2026-01-05', at, prices: { 'SZ.000001': 8 } }] }),
    2.5,
  );
  assert.equal(original.dailyPct, 5);
  assert.equal(original.returnPct, (45 / 1005) * 100);
});
test('初始化冻结已有交易，后续买卖、补费、删除和期初持仓只记一次', () => {
  const account = start();
  assert.throws(() => startFunds({ action: 'start', cash: 0 }, books(trade), null, at));
  const buy = { ...trade, id: 'buy', fee: 0, feePending: true };
  const sell = { ...trade, id: 'sell', price: 11, kind: 'sell', fee: 6 };
  const summary = (...trades) => fundsSummary(account, books({ ...trade, fee: 7 }, ...trades), 1000);
  assert.equal(summary(buy).cash, 0);
  assert.equal(summary({ ...buy, fee: 5, feePending: false }, sell).cash, 1089);
  assert.equal(summary(buy, sell).profit, 94);
  assert.equal(summary().cash, 1000);
  const opening = { ...trade, id: 'opening', kind: 'opening', fee: 0 };
  const transferred = fundsSummary(
    account,
    [...books(trade), { symbol: 'SH.600000', name: '转入', trades: [opening] }],
    2000,
  );
  assert.equal(transferred.profit, 0);
  assert.equal(transferred.net, 3000);
});
test('入金、出金和余额校准剔除，现金分红、利息、其他费用计入，可撤销', () => {
  const deposited = add(start(), '入金', 500);
  const withdrawn = add(deposited, '出金', 200);
  const corrected = add(withdrawn, '余额校准', 1500);
  const account = add(add(add(corrected, '现金分红', 5), '利息收入', 0.25), '其他费用', 1);
  const summary = fundsSummary(account, [], 1000);
  assert.equal(summary.cash, 1504.25);
  assert.equal(summary.net, 2500);
  assert.equal(summary.profit, 4.25);
  const removed = changeCash(account, { action: 'remove', id: '余额校准' }, [], '', at);
  assert.equal(fundsSummary(removed, [], 1000).cash, 1304.25);
  assert.throws(() => changeCash(removed, { action: 'remove', id: '余额校准' }, [], '', at));
});
test('按资金进出时间加权，连续两日 10% 和 5% 复合收益为 15.5%', () => {
  const account = {
    ...add(start(0), '入金', 1000, day / 2),
    marks: [{ at, day: '2026-01-05', prices: { 'SZ.000001': 11.5 } }],
  };
  const history = assetHistory(account, books(trade), fundsSummary(account, books(trade), 1257.5), at + day);
  assert.equal(history[1].dailyPct, 10);
  assert.equal(history[2].dailyPct, 5);
  assert.equal(history[2].returnPct.toFixed(2), '15.50');
  assert.equal(history[2].profit, 257.5);
});
test('纯现金初始化、历史净入金与报价缺失', () => {
  const account = startFunds({ action: 'start', cash: 300, priorNet: 250 }, [], 0, at);
  const summary = fundsSummary(account, [], 0);
  assert.equal(summary.profit, 50);
  assert.equal(summary.weight, 0);
  assert.equal(assetHistory(account, [], summary, at).at(-1).returnPct, 0);
  assert.equal(fundsSummary(account, books(trade), null).profit, null);
});
test('整手上限预留最低佣金和过户费，支持 ETF 及手填费用', () => {
  const basis = { quantity: 100, cost: 1000, isFund: false };
  assert.equal(affordableShares(basis, 10, 1005, null), 0);
  assert.equal(affordableShares(basis, 10, 1005.01, null), 100);
  assert.equal(affordableShares({ ...basis, isFund: true }, 10, 1005, null), 100);
  assert.equal(affordableShares(basis, 10, 2000, 0), 200);
});
