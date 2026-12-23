const test = require('node:test');
const assert = require('node:assert/strict');
const { migrate } = require('../dist/profile.js');
const { subscriptionTargets, pruneStocks } = require('../dist/subscriptions.js');

test('旧版自选默认保留首页关注，缺少持仓字段时补齐默认值', () => {
  const profile = migrate({ stocks: [{ symbol: 'SH.600519', name: '贵州茅台' }] });
  assert.deepEqual(subscriptionTargets(profile), ['SH.600519']);
  assert.deepEqual(profile.positions, []);
  assert.deepEqual(profile.groups, []);
  assert.equal(profile.hidePositions, false);
});

test('自选与持仓订阅去重，分组单独保留，清仓后不删除持仓流水', () => {
  const symbols = ['SH.600519', 'SZ.000001', 'SH.510300', 'SZ.000002'];
  const profile = migrate({
    stocks: symbols.map((symbol, i) => ({ symbol, pinned: i === 0 })),
    groups: [{ symbols: [symbols[2]] }],
    positions: symbols.slice(0, 2).map(symbol => ({ symbol, trades: [{ kind: 'opening', quantity: 100 }] })),
  });
  assert.deepEqual(subscriptionTargets(profile), symbols.slice(0, 2));
  assert.deepEqual(pruneStocks(profile), [symbols[3]]);
  profile.positions[1].trades.push({ kind: 'sell', quantity: 100 });
  assert.deepEqual(pruneStocks(profile), [symbols[1]]);
  assert.deepEqual(
    profile.stocks.map(stock => stock.symbol),
    [symbols[0], symbols[2]],
  );
  assert.equal(profile.positions[1].trades.length, 2);
});
