const { test } = require('node:test');
const assert = require('node:assert/strict');
const { hasPendingTrades, pendingTrades, reconcileBalances } = require('../dist/positions.js');
const trade = { kind: 'buy', fee: 5, feeSource: 'confirmed', at: 1000, id: 'first' };
const manual = { source: 'manual', at: 1000 };
test('核对含清仓交易，同一笔费用及时间都待确认只算一次', () => {
  const books = [
    {
      trades: [
        { ...trade, kind: 'opening' },
        { ...trade, fee: 0, feePending: true },
        {
          ...trade,
          kind: 'sell',
          id: 'last',
          at: 2000,
          feeSource: 'estimated',
          timing: { source: 'located', at: 1800 },
        },
      ],
    },
  ];
  assert.equal(hasPendingTrades(books), true);
  assert.deepEqual(
    pendingTrades(books).map(row => [row.trade.id, row.issues]),
    [
      ['last', ['费用预估', '时间待确认']],
      ['first', ['费用待补', '时间待确认']],
    ],
  );
});
test('手填时间及明确免佣不提示，自动记录与智能匹配待确认', () => {
  const settled = [{ trades: [{ ...trade, fee: 0, feePending: false, timing: manual }] }];
  assert.equal(hasPendingTrades(settled), false);
  assert.equal(pendingTrades(settled).length, 0);
  assert.deepEqual(
    pendingTrades([{ trades: [trade, { ...trade, timing: { source: 'estimated', at: 1000 } }] }]).map(
      row => row.issues,
    ),
    [['时间待确认'], ['时间待确认']],
  );
});
test('资金差额按券商减本地四舍五入到分，可用余额为零和缺失分别处理', () => {
  const local = { total: 1000.01, cash: 80.05 };
  const report = reconcileBalances(local, { total: 1001.02, cash: 0 });
  assert.equal(report.total.difference, 1.01);
  assert.equal(report.cash.difference, -80.05);
  assert.equal(report.residual, 81.06);
  const missing = reconcileBalances({ total: null, cash: 0 }, { total: 20, cash: 0 });
  assert.equal(missing.total.difference, null);
  assert.equal(missing.cash.difference, 0);
  assert.equal(missing.residual, null);
  assert.equal(reconcileBalances(local, { cash: null, total: 1000.01 }).cash.difference, null);
});
