const { test } = require('node:test');
const assert = require('node:assert/strict');
const { estimateTradeFee } = require('../dist/positions.js');
const { isExchangeFund, normalizeSymbol } = require('../dist/domain.js');

function estimate(symbol, kind, price, quantity = 100) {
  return estimateTradeFee({ isFund: isExchangeFund(normalizeSymbol(symbol)), kind, price, quantity });
}

test('普通股票双向收过户费，仅卖出加印花税', () => {
  assert.equal(estimate('600519', 'buy', 100), 5.1);
  assert.equal(estimate('000001', 'sell', 100), 10.1);
  assert.equal(estimate('000001', 'sell', 300), 22.8);
});
test('沪深 ETF 只收佣金，超过最低收费后按万 2.5 计算', () => {
  for (const symbol of ['SH.510300', '159915.SZ']) {
    assert.equal(estimate(symbol, 'buy', 1.2345), 5);
    assert.equal(estimate(symbol, 'sell', 2, 10000), 5);
    assert.equal(estimate(symbol, 'sell', 2.002, 10000), 5.01);
  }
});
test('各分项先独立四舍五入到分', () => {
  assert.equal(estimate('600519', 'buy', 4.9999), 5);
  assert.equal(estimate('600519', 'buy', 5), 5.01);
  assert.equal(estimate('600519', 'sell', 5.1), 5.27);
});
test('已有持仓及未完成录入不产生估算费用', () => {
  assert.equal(estimate('600519', 'opening', 10), null);
  assert.equal(estimate('600519', 'buy', null), null);
  assert.equal(estimate('600519', 'sell', 10, null), null);
  assert.equal(estimate('600519', 'sell', 10, 1.5), null);
});
