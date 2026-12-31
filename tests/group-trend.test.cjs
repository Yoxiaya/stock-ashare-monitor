const { test } = require('node:test');
const assert = require('node:assert/strict');
const { groupTrend, equalWeightChange } = require('../dist/domain.js');
const { buildSync } = require('esbuild');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { mkdtempSync, rmSync } = require('node:fs');
const directory = mkdtempSync(join(tmpdir(), 'group-trend-'));
const outfile = join(directory, 'group.cjs');
buildSync({
  stdin: {
    resolveDir: process.cwd(),
    contents:
      "export * from './src/main/services/group-history';export {httpFailure} from './src/main/providers/futu/detail'",
  },
  bundle: true,
  platform: 'node',
  outfile,
});
const { GroupHistory, httpFailure } = require(outfile);
rmSync(directory, { recursive: true, force: true });
const day = '2026-06-08';
const at = clock => Date.parse(day + 'T' + clock + ':00+08:00');
const target = (...symbols) => ({ id: symbols.join(), name: '测试', symbols });
const minute = (prevClose, ...pairs) => ({
  kind: 'intraday',
  series: { date: day, prevClose, points: pairs.map(([clock, p]) => ({ t: at(clock), p })) },
});
const daily = prices => ({ kind: 'daily', prices: prices.map(([date, price]) => ({ date, price })) });

test('分时午休断开，延迟开盘不回填，缺昨收剔除，最新快照与列表等权一致', () => {
  const series = {
    A: minute(10, ['09:30', 11], ['11:30', 12], ['12:30', 99]),
    B: minute(20, ['13:00', 19]),
    C: minute(null, ['13:00', 15]),
  };
  const quotes = {
    A: { price: 13, prevClose: 10, at: at('13:01') },
    B: { price: 19, prevClose: 20, at: at('13:01') },
  };
  const targets = [target('A', 'B', 'C'), target('B')];
  const result = groupTrend({ targets, quotes, series, period: '分时' });
  assert.equal(result.labels.includes('12:30'), false);
  assert.equal(result.labels.at(-2), '13:00');
  assert.equal(result.lines[0].samples[0].count, 1);
  assert.equal(result.lines[1].samples[0].value, null);
  assert.equal(result.lines[0].samples.at(-1).value, equalWeightChange(targets[0].symbols, quotes));
  assert.deepEqual([result.up, result.down, result.flat], [1, 1, 0]);
  assert.equal(result.rows[2].change, null);
});

test('历史统一基准日，按价格相对变化等权，比较组不改变主组区间，缺基准不参与', () => {
  const prices = [1, 2, 3, 4, 5, 6, 7].map(n => ['2026-06-0' + n, 10 * n]);
  const series = { A: daily(prices), B: daily(prices.slice(2)), C: daily([...prices, [day, 140]]) };
  const targets = [target('A', 'B'), target('A', 'C'), target('C')];
  const result = groupTrend({ targets, series, period: '5日', quotes: {} });
  assert.deepEqual(
    result.labels,
    prices.slice(1).map(pair => pair[0]),
  );
  assert.deepEqual(result.lines[0].samples.at(-1), { count: 1, value: 250 });
  assert.equal(result.lines[2].samples.at(-1).value, 250);
  assert.equal(result.lines[1].samples[0].count, 2);
  assert.equal(result.rows[1].change, null);
});

test('历史按自然月和年取边界，闰年、月末与无行情', () => {
  const dates = ['2023-02-28', '2023-11-29', '2024-01-29', '2024-02-29'];
  const series = { A: daily(dates.map(date => [date, 10])) };
  const run = period => groupTrend({ targets: [target('A')], series, period, quotes: {} });
  assert.equal(run('1年').labels[0], dates[0]);
  assert.equal(run('3月').labels[0], dates[1]);
  assert.equal(run('1月').labels[0], dates[2]);
  assert.equal(run('分时').high, null);
});

test('分组历史缓存合并并发查询，重置丢弃在途结果，限流暂停，模拟不访问富途', async () => {
  const state = { mode: 'live', session: () => ({ active: true, label: '交易中' }), quotes: {} };
  let calls = 0;
  const history = new GroupHistory(state, async () => {
    calls++;
    return {
      ret_code: 0,
      data: {
        section_list: [
          {
            last_close: 10,
            point_list: [
              { time: at('09:30'), cur_price: 10 },
              { time: at('09:31'), cur_price: 11 },
            ],
          },
        ],
      },
    };
  });
  const read = () => history.query('SH.600519', 'intraday');
  const pending = [read(), read()];
  history.reset();
  for (const item of await Promise.all(pending)) assert.ok(item.error);
  assert.equal((await read()).groupSeries.series.points.length, 2);
  await read();
  assert.equal(calls, 2);
  const blocked = new GroupHistory(state, async () => {
    throw httpFailure(429);
  });
  assert.ok((await blocked.query('A', 'intraday')).error);
  assert.match((await blocked.query('B', 'daily')).error, /限流/);
  const demo = new GroupHistory({ ...state, mode: 'demo' }, async () => assert.fail('模拟不联网'));
  assert.ok((await demo.query('SH.600519', 'daily')).groupSeries.prices.length > 240);
});

test('相反涨跌等权抵消无虚假波动，短历史显示不完整', () => {
  const targets = [target('A', 'B')];
  const series = { A: minute(100, ['09:30', 102.33]), B: minute(100, ['09:30', 97.67]) };
  const result = groupTrend({ targets, quotes: {}, series, period: '分时' });
  assert.equal(result.high, 0);
  assert.equal(result.low, 0);
  const short = groupTrend({ targets, quotes: {}, series: { A: daily([[day, 100]]) }, period: '1年' });
  assert.equal(short.partial, true);
});
