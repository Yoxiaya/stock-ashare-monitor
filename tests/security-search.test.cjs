const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  matchesStock,
  resolveSecurity,
  securityMatches,
  securityName,
} = require('../dist/security-search.js');

test('未添加的沪深股票可按部分名称、完整名称或简拼搜索', () => {
  assert.ok(securityMatches('茅台').some(s => s.symbol === 'SH.600519'));
  assert.equal(securityMatches(' gzmt ')[0].symbol, 'SH.600519');
  assert.equal(securityMatches('平安银行')[0].symbol, 'SZ.000001');
  assert.equal(resolveSecurity('平安银行'), 'SZ.000001');
  assert.throws(() => resolveSecurity('银行'), /选择/);
  assert.equal(securityMatches('  ').length, 0);
});

test('代码和 ETF 兼容，股票别名与默认名称可以同时检索且结果去重', () => {
  const stock = { symbol: 'SZ.000001', name: '我的银行', pinned: true };
  assert.ok(matchesStock(stock, 'PAYH'));
  assert.ok(matchesStock(stock, '我的'));
  assert.equal(securityMatches('银行', [stock]).filter(s => s.symbol === stock.symbol).length, 1);
  assert.equal(resolveSecurity('000001.SZ'), 'SZ.000001');
  assert.equal(securityMatches('000001.SZ')[0].symbol, stock.symbol);
  assert.equal(securityName('SH.600519'), '贵州茅台');
  assert.equal(securityName('SZ.600519'), '');
  assert.equal(securityMatches('510300')[0].symbol, 'SH.510300');
  assert.ok(securityMatches('创业板ETF').some(s => s.symbol === 'SZ.159915'));
});
