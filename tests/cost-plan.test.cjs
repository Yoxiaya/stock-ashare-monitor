const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  planCost,
  compareLots,
  projectPosition,
  recovery,
  estimateTradeFee,
} = require('../dist/positions.js');
const basis = { quantity: 300, cost: 6000, isFund: false };
const plan = { mode: 'quantity', step: 100, price: 17.5, target: 19 };

test('费用使临界股数增加一档，按未舍入的持仓总成本反推', () => {
  const result = planCost(basis, plan);
  assert.equal(result.quantity, 300);
  assert.equal(result.fee, 5.05);
  assert.equal(result.cash, 5255.05);
  assert.equal(result.after.average.toFixed(3), '18.758');
  assert.equal(compareLots(basis, 17.5, 100)[1].after.average.toFixed(3), '19.010');
  assert.equal(planCost(basis, { ...plan, step: 1 }).quantity, 204);
  assert.equal(planCost({ ...basis, cost: 5994.97 }, plan).quantity, 300);
  assert.equal(planCost({ ...basis, cost: 5994.96 }, plan).quantity, 200);
});
test('反推价格以最高达标报价为准，ETF 支持厘', () => {
  const request = { mode: 'price', quantity: 200, target: 19 };
  const result = planCost(basis, request);
  assert.equal(result.price, 17.47);
  assert.equal(result.cash, 3499.03);
  assert.ok(projectPosition(basis, 'buy', 200, 17.48).after.average > 19);
  assert.equal(planCost({ ...basis, isFund: true }, request).price, 17.475);
});
test('预算包含费用，不足、刚好用完以及低于一档', () => {
  const request = { mode: 'budget', budget: 5000, step: 100, price: 17.5 };
  const result = planCost(basis, request);
  assert.equal(result.quantity, 200);
  assert.equal(result.remaining, 1494.96);
  assert.equal(planCost(basis, { ...request, budget: 3505.04 }).remaining, 0);
  assert.equal(planCost(basis, { ...request, budget: 3505.03 }).quantity, 100);
  assert.throws(() => planCost(basis, { ...request, budget: 1755 }), /不足/);
});
test('原目标已达、价格不合理、费用超过价差或数量不足时提示', () => {
  assert.throws(() => planCost(basis, { ...plan, target: 20 }), /已达到/);
  assert.throws(() => planCost(basis, { ...plan, price: 19 }), /低于/);
  assert.throws(() => planCost(basis, { ...plan, price: 18.997 }), /0.01/);
  assert.throws(() => planCost(basis, { ...plan, price: 18.99, target: 18.991 }), /无法/);
  assert.throws(() => planCost(basis, { mode: 'price', quantity: 1, target: 19 }), /无法/);
});
test('逐档核对高于最低佣金的数量反推以及含费回本价', () => {
  const large = { ...basis, quantity: 3000, cost: 60000 };
  const result = planCost(large, plan);
  assert.ok(result.after.average <= 19);
  assert.ok(projectPosition(large, 'buy', result.quantity - 100, 17.5).after.average > 19);
  const before = recovery(basis, 17.5);
  assert.equal(before.floating, -750);
  for (const price of [before.price, before.price - 0.01]) {
    const fee = estimateTradeFee({ ...basis, kind: 'sell', price });
    assert.equal(price * 300 - fee >= 6000, price === before.price);
  }
  assert.equal(recovery({ ...planCost(basis, plan).after, isFund: false }, 17.5).floating, -755.05);
});
test('价差恰好抵消比例费时识别不可达目标，不逐股遍历整个持仓上限', () => {
  const input = { quantity: 1, cost: 5.0113, isFund: false };
  assert.throws(() => planCost(input, { mode: 'quantity', price: 5, target: 5.0013, step: 1 }), /无法/);
});
