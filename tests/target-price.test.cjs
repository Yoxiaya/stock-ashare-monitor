const { test } = require('node:test');
const assert = require('node:assert/strict');
const { findTargetPrice, evaluateExit, estimateTradeFee } = require('../dist/positions.js');

const plan = { symbol: 'SZ.000001', first: 'buy', quantity: 100, price: 10, fee: 5.01, target: 0 };

test('正 T 和反 T 保本价按档位取整，第二笔计入对应费税', () => {
  const sell = findTargetPrice(plan);
  assert.equal(sell.price, 10.11);
  assert.equal(sell.fee, 5.52);
  assert.equal(sell.net, 0.47);
  const buy = findTargetPrice({ ...plan, first: 'sell', fee: 5.51 });
  assert.equal(buy.price, 9.89);
  assert.equal(buy.net, 0.48);
  assert.equal(evaluateExit(plan, 10.25).net, 14.47);
  assert.equal(findTargetPrice({ ...plan, fee: 0 }).price, 10.06);
  assert.equal(findTargetPrice({ ...plan, target: 20 }).price, 10.31);
});

test('ETF 精确到厘，保留首笔均价和零费用，不把不足一分的亏损算成达标', () => {
  const fund = { ...plan, symbol: 'SH.510300', fee: 5, quantity: 1000 };
  assert.equal(findTargetPrice(fund).price, 10.01);
  assert.equal(findTargetPrice({ ...fund, first: 'sell', target: 0.01 }).price, 9.989);
  const fractional = { ...fund, quantity: 1, price: 10.0001, fee: 0 };
  assert.equal(evaluateExit(fractional, 15).reached, false);
  assert.equal(findTargetPrice(fractional).price, 15.001);
});

test('跨过最低佣金边界后仍精确到最靠近目标的一档', () => {
  for (const symbol of ['SH.600000', 'SZ.159915']) {
    const isFund = symbol === 'SZ.159915';
    const tick = isFund ? 0.001 : 0.01;
    for (const first of ['buy', 'sell']) {
      for (const quantity of [100, 2000, 10000]) {
        const fee = estimateTradeFee({ kind: first, price: 10, isFund, quantity });
        const input = { ...plan, symbol, quantity, fee, first, target: 13.37 };
        const result = findTargetPrice(input);
        assert.ok(result.net >= input.target);
        const neighbor = result.price + (first === 'buy' ? -tick : tick);
        assert.equal(evaluateExit(input, neighbor).reached, false);
      }
    }
  }
});

test('单股卖出遇到两项费用同时进位时保留前一档的保本机会', () => {
  const input = { ...plan, price: 20484.42, quantity: 1, fee: 0 };
  assert.equal(findTargetPrice(input).price, 20499.99);
  assert.equal(evaluateExit(input, 20500).reached, false);
});

test('反 T 目标不可达、无效费用和数量给出提示', () => {
  assert.throws(() => findTargetPrice({ ...plan, first: 'sell', target: 1000 }), /无法达到/);
  assert.throws(() => findTargetPrice({ ...plan, quantity: 0.5 }), /整数股数/);
  assert.throws(() => findTargetPrice({ ...plan, fee: -1 }), /费用/);
  assert.throws(() => findTargetPrice({ ...plan, target: -1 }), /目标/);
});
