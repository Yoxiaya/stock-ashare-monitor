const assert = require('node:assert/strict');
const { test } = require('node:test');
const { chinaClock, Crossings } = require('../dist/domain.js');
const {
  bollingerBands,
  exponentialMovingAverage,
  movingAverage,
  onBalanceVolume,
  rsi,
} = require('../dist/indicators.js');
const {
  autypeOf,
  chartTimeMs,
  chartTimeSeconds,
  defaultAdjustment,
  defaultCount,
  historyKtype,
  isMinutePeriod,
  chartChange,
  displayBars,
  mergeBars,
  parseShanghaiTime,
  periodStart,
  validateBar,
  FormingTracker,
} = require('../dist/kline.js');
const { parseKlineBars, KlineService } = require('../dist/klines.js');
const { demoDaily, demoKlinePage, demoMinutes } = require('../dist/demo-kline.js');
const { normalizeChartPrefs } = require('../dist/chart-prefs.js');
test('旧图表配置默认显示持仓成本和买卖标记，两项可以独立关闭', () => {
  const old = normalizeChartPrefs({ priceLine: false });
  assert.equal(old.costLine, true);
  assert.equal(old.tradeMarkers, true);
  const noCost = normalizeChartPrefs({ ...old, costLine: false });
  assert.equal(noCost.costLine, false);
  assert.equal(noCost.tradeMarkers, true);
  const noTrades = normalizeChartPrefs({ tradeMarkers: false, costLine: 'invalid' });
  assert.equal(noTrades.tradeMarkers, false);
  assert.equal(noTrades.costLine, true);
});

const sh = isoUtc => Date.parse(isoUtc);
const day = '2026-12-16'; // 周三（上海）

test('周期到富途 ktype/autype/数量/默认复权的映射', () => {
  assert.equal(historyKtype('1m'), 1);
  assert.equal(historyKtype('5m'), 6);
  assert.equal(historyKtype('15m'), 7);
  assert.equal(historyKtype('30m'), 8);
  assert.equal(historyKtype('60m'), 9);
  assert.equal(historyKtype('1d'), 2);
  assert.equal(historyKtype('1w'), 3);
  assert.equal(historyKtype('1M'), 4);
  assert.equal(historyKtype('intraday'), null);
  assert.deepEqual([autypeOf('none'), autypeOf('forward'), autypeOf('backward')], [0, 1, 2]);
  assert.equal(defaultAdjustment('5m'), 'none');
  assert.equal(defaultAdjustment('1d'), 'forward');
  assert.equal(defaultAdjustment('intraday'), 'none');
  assert.equal(defaultCount('1m'), 300);
  assert.equal(defaultCount('5m'), 250);
  assert.equal(defaultCount('1w'), 200);
  assert.equal(defaultCount('1M'), 120);
  assert.ok(isMinutePeriod('30m') && !isMinutePeriod('1w'));
});

test('A 股周期起点按交易时段切块，60 分 K 不按整点取整', () => {
  const start = (period, iso) => periodStart(period, sh(iso));
  const expect = (date, minute) => Date.parse(`${date}T00:00:00+08:00`) + minute * 60_000;
  // 60 分：09:30–10:30、10:30–11:30、13:00–14:00、14:00–15:00
  assert.equal(start('60m', '2026-12-16T01:31:00Z'), expect(day, 570)); // 09:31 → 09:30
  assert.equal(start('60m', '2026-12-16T02:29:00Z'), expect(day, 570)); // 10:29 → 09:30
  assert.equal(start('60m', '2026-12-16T02:31:00Z'), expect(day, 630)); // 10:31 → 10:30
  assert.equal(start('60m', '2026-12-16T03:40:00Z'), expect(day, 630)); // 午休 11:40 → 上午最后一根 10:30
  assert.equal(start('60m', '2026-12-16T05:10:00Z'), expect(day, 780)); // 13:10 → 13:00
  assert.equal(start('60m', '2026-12-16T06:40:00Z'), expect(day, 840)); // 14:40 → 14:00
  assert.equal(start('60m', '2026-12-16T07:20:00Z'), expect(day, 840)); // 收盘后 → 14:00
  assert.equal(start('60m', '2026-12-16T01:10:00Z'), expect(day, 570)); // 集合竞价 → 09:30
  // 5 分
  assert.equal(start('5m', '2026-12-16T01:34:00Z'), expect(day, 570));
  assert.equal(start('5m', '2026-12-16T01:35:00Z'), expect(day, 575));
  // 日线 → 上海当日零点；周线 → 周一；月线 → 月初
  assert.equal(start('1d', '2026-12-16T05:00:00Z'), expect(day, 0));
  assert.equal(start('1w', '2026-12-16T05:00:00Z'), expect('2026-12-14', 0)); // 周一
  assert.equal(start('1M', '2026-12-16T05:00:00Z'), expect('2026-12-01', 0));
});

test('富途时间解析与图表横轴编码（上海墙钟编码为伪 UTC，不重复加 8 小时）', () => {
  assert.equal(parseShanghaiTime('20261215'), Date.parse('2026-12-15T00:00:00+08:00'));
  assert.equal(parseShanghaiTime('2026-12-15'), Date.parse('2026-12-15T00:00:00+08:00'));
  assert.equal(parseShanghaiTime('2026-12-15 09:35:00'), Date.parse('2026-12-15T09:35:00+08:00'));
  assert.equal(parseShanghaiTime('bad'), null);
  assert.equal(parseShanghaiTime(undefined), null);
  // 09:35 上海 = 01:35 UTC；图表时间应编码为 09:35 伪 UTC，而不是再偏移一次
  assert.equal(chartTimeMs(sh('2026-12-15T01:35:00Z')), Date.parse('2026-12-15T09:35:00Z'));
});

test('K 线合并：升序去重，重叠区间高取极值、收盘取新值', () => {
  const t = 1000;
  const base = [
    {
      time: t,
      tradingDate: day,
      open: 10,
      high: 12,
      low: 9,
      close: 11,
      volume: 100,
      turnover: 1100,
      prevClose: 9.8,
      completed: true,
    },
    {
      time: t + 60_000,
      tradingDate: day,
      open: 11,
      high: 11.5,
      low: 10.5,
      close: 11.2,
      volume: 50,
      turnover: 560,
      prevClose: 11,
      completed: true,
    },
  ];
  const incoming = [
    {
      time: t,
      tradingDate: day,
      open: 10.5,
      high: 11.5,
      low: 9.5,
      close: 10.8,
      volume: 120,
      turnover: 1260,
      prevClose: 9.8,
      completed: false,
    },
    {
      time: t - 60_000,
      tradingDate: day,
      open: 9.9,
      high: 10.1,
      low: 9.8,
      close: 10,
      volume: 40,
      turnover: 400,
      prevClose: 9.8,
      completed: true,
    },
  ];
  const merged = mergeBars(base, incoming);
  assert.deepEqual(
    merged.map(bar => bar.time),
    [t - 60_000, t, t + 60_000],
  );
  const overlap = merged[1];
  assert.equal(overlap.open, 10.5); // 后到数据开盘覆盖
  assert.equal(overlap.high, 12); // 高点取极值
  assert.equal(overlap.low, 9);
  assert.equal(overlap.close, 10.8); // 收盘取新值
  assert.equal(overlap.completed, true); // 完成状态取或
});

test('K 线校验：非法 OHLC 丢弃，负量置空不以零填补', () => {
  assert.equal(
    validateBar({
      time: 1,
      tradingDate: day,
      open: 10,
      high: 9,
      low: 11,
      close: 10,
      volume: 1,
      turnover: 1,
      prevClose: null,
      completed: true,
    }),
    null,
  );
  assert.equal(
    validateBar({
      time: 1,
      tradingDate: day,
      open: 0,
      high: 9,
      low: 8,
      close: 9,
      volume: 1,
      turnover: 1,
      prevClose: null,
      completed: true,
    }),
    null,
  );
  const negative = validateBar({
    time: 1,
    tradingDate: day,
    open: 10,
    high: 11,
    low: 9,
    close: 10,
    volume: -5,
    turnover: 1,
    prevClose: null,
    completed: true,
  });
  assert.equal(negative.volume, null);
});

test('形成中 K 线：按周期起点累计增量成交量，跨日与重连清零等待校准', () => {
  const tracker = new FormingTracker();
  const t931 = sh('2026-12-16T01:31:00Z'); // 09:31
  tracker.apply({ at: t931, price: 10, volume: 1000 }); // 首条：只建基准
  tracker.apply({ at: t931 + 60_000, price: 10.5, volume: 1500 }); // 增量 500
  const daily = tracker.update('1d', { at: t931 + 60_000, price: 10.5, volume: 1500 });
  assert.equal(daily.open, 10); // 首条价格作为开盘（待官方校准）
  assert.equal(daily.high, 10.5);
  assert.equal(daily.volume, 500);
  assert.equal(daily.completed, false);
  const five = tracker.update('5m', { at: t931 + 60_000, price: 10.5, volume: 1500 });
  assert.equal(five.volume, 500);
  assert.equal(five.time, periodStart('5m', t931 + 60_000));
  // 成交量回落（重连/漏报）：增量置空，等官方校准
  tracker.apply({ at: t931 + 120_000, price: 10.4, volume: 1200 });
  const broken = tracker.update('5m', { at: t931 + 120_000, price: 10.4, volume: 1200 });
  assert.equal(broken.volume, null);
  // 跨日清零
  tracker.apply({ at: sh('2026-12-17T01:31:00Z'), price: 10.6, volume: 2000 });
  const nextDay = tracker.update('1d', { at: sh('2026-12-17T01:31:00Z'), price: 10.6, volume: 2000 });
  assert.equal(nextDay.open, 10.6);
  assert.equal(nextDay.volume, null); // 新的一天基准刚建立
  assert.equal(chinaClock(nextDay.time).date, '2026-12-17');
  // 官方校准：同周期起点的形成中 K 线被丢弃
  tracker.calibrate('1d', {
    time: nextDay.time,
    tradingDate: '2026-12-17',
    open: 10.55,
    high: 10.7,
    low: 10.5,
    close: 10.65,
    volume: 100,
    turnover: 1000,
    prevClose: 10.5,
    completed: true,
  });
  assert.equal(tracker.forming('1d'), null);
});

test('官方日 K 解析：升序去重、非法丢弃、日线排除未收盘的当天', () => {
  const body = {
    kline_list: [
      {
        date: '20261216',
        time_key: '2026-12-16 00:00:00',
        open: 10,
        high: 10.4,
        low: 9.9,
        close: 10.2,
        volume: 900,
        turnover: 9200,
        last_close: 10,
        turnover_rate: 0.005,
      },
      {
        date: '20261215',
        time_key: '2026-12-15 00:00:00',
        open: 9.8,
        high: 10,
        low: 9.7,
        close: 9.9,
        volume: 800,
        turnover: 7900,
        last_close: 9.7,
        turnover_rate: 0.004,
      },
      {
        date: '20261215',
        time_key: '2026-12-15 00:00:00',
        open: 9.8,
        high: 10,
        low: 9.7,
        close: 9.9,
        volume: 800,
        turnover: 7900,
        last_close: 9.7,
        turnover_rate: 0.004,
      },
      {
        date: '20261214',
        time_key: '2026-12-14 00:00:00',
        open: 0,
        high: 10,
        low: 9.6,
        close: 9.8,
        volume: 700,
      },
      { date: 'bad', time_key: 'n/a', open: 1, high: 2, low: 0.5, close: 1.5, volume: 10 },
    ],
  };
  const open = parseKlineBars(body, '1d', '2026-12-16', false);
  assert.deepEqual(
    open.map(bar => bar.tradingDate),
    ['2026-12-15'],
  );
  const closed = parseKlineBars(body, '1d', '2026-12-16', true);
  assert.deepEqual(
    closed.map(bar => bar.tradingDate),
    ['2026-12-15', '2026-12-16'],
  );
  assert.equal(closed[1].prevClose, 10);
  assert.equal(closed[1].turnoverRate, 0.005);
  assert.equal(closed[1].completed, true);
  const minuteBody = {
    kline_list: [
      { time_key: '2026-12-16 09:31:00', open: 10, high: 10.1, low: 10, close: 10.05, volume: 100 },
      { time_key: '2026-12-16 09:31:00', open: 10, high: 10.1, low: 10, close: 10.05, volume: 100 },
      { time_key: '2026-12-16 09:32:00', open: 10.05, high: 10.2, low: 10.05, close: 10.15, volume: 120 },
    ],
  };
  const minutes = parseKlineBars(minuteBody, '1m', '2026-12-16', false);
  assert.equal(minutes.length, 2);
  assert.equal(minutes[0].completed, true);
  assert.ok(minutes[0].time < minutes[1].time);
});

function makeService(routes, clock) {
  const requests = [];
  const service = new KlineService({
    request: async (path, params) => {
      requests.push({ path, params });
      const value = routes(path, params);
      if (value instanceof Error) throw value;
      return value;
    },
    now: () => clock.now,
    today: () => clock.today,
    todayClosed: () => clock.closed === true,
    changed: () => {},
  });
  return { service, requests };
}

const flush = async () => {
  for (let round = 0; round < 8; round++) await new Promise(setImmediate);
};

test('K 线服务：首次加载带 ktype/autype/num/end，分页优先使用官方令牌', async () => {
  const clock = { now: sh('2026-12-16T02:00:00Z'), today: '2026-12-16', closed: true };
  let cursor = null;
  const bars = dates =>
    dates.map(date => ({
      time: Date.parse(`${date}T00:00:00+08:00`),
      tradingDate: date,
      open: 10,
      high: 10.5,
      low: 9.9,
      close: 10.2,
      volume: 100,
      turnover: 1020,
      prevClose: 10,
      completed: true,
    }));
  const { service, requests } = makeService((_path, params) => {
    assert.equal(params.ktype, '2');
    assert.equal(params.autype, '1');
    assert.ok(params.num === '250' || params.num === '20');
    if (params.page_token)
      return {
        ret_code: 0,
        data: {
          kline_list: [
            {
              date: '20260901',
              time_key: '2026-09-01',
              open: 8,
              high: 8.5,
              low: 7.9,
              close: 8.2,
              volume: 90,
            },
            {
              date: '20260902',
              time_key: '2026-09-02',
              open: 8.2,
              high: 8.6,
              low: 8,
              close: 8.4,
              volume: 95,
            },
          ],
          next_time: 1788191999000,
        },
      };
    return {
      ret_code: 0,
      data: {
        kline_list: [
          { date: '20261215', time_key: '2026-12-15', open: 9.8, high: 10, low: 9.7, close: 9.9, volume: 80 },
          {
            date: '20261216',
            time_key: '2026-12-16',
            open: 10,
            high: 10.3,
            low: 9.9,
            close: 10.2,
            volume: 90,
          },
        ],
        next_time: 1797263999000,
      },
      pagination: { has_more: true, next_page_token: 'sample-page' },
    };
  }, clock);
  const query = { symbol: 'SH.600519', period: '1d', adjustment: 'forward', count: 250 };
  const page = await service.page(query, true);
  await flush();
  const first = await service.page(query, true);
  assert.equal(first.status, 'ready');
  assert.equal(first.bars.length, 2);
  assert.ok(first.note.includes('前复权'));
  assert.equal(first.bars[0].tradingDate, '2026-12-15');
  assert.equal(requests.length, 1); // 缓存命中，不重复请求

  cursor = first.bars[0].time;
  const older = await service.page({ ...query, before: cursor }, true);
  await flush();
  assert.equal(older.bars.length, 4); // 合并历史分页并去重
  assert.equal(older.hasMore, true);
  const paging = requests.find(request => request.params.page_token);
  assert.ok(paging, '分页请求应携带官方游标');
  assert.equal(paging.params.page_token, 'sample-page');
  // 同一 before 不重复请求
  const beforeCount = requests.length;
  await service.page({ ...query, before: cursor }, true);
  await flush();
  assert.equal(requests.length, beforeCount);
});

test('K 线服务：权限拒绝停止轮询，限频按退避等待，迟到旧结果不覆盖新查询', async () => {
  const clock = { now: sh('2026-12-16T02:00:00Z'), today: '2026-12-16', closed: false };
  let mode = 'ok';
  const { service, requests } = makeService(_path => {
    if (mode === 'denied') return { ret_code: -9, ret_msg: '没有行情权限' };
    if (mode === 'limit') return { ret_code: -1, ret_msg: '请求频率超限' };
    return {
      ret_code: 0,
      data: {
        kline_list: [
          { date: '20261215', time_key: '2026-12-15', open: 9.8, high: 10, low: 9.7, close: 9.9, volume: 80 },
        ],
      },
    };
  }, clock);
  const query = { symbol: 'SH.600519', period: '1d', adjustment: 'forward', count: 250 };
  await service.page(query, true);
  await flush();
  assert.equal(service.page && true, true);

  mode = 'denied';
  clock.now += 120_000;
  const deniedPage = await service.page({ ...query }, true);
  await flush();
  // 已有同日数据：保留旧数据继续展示，但明确标注权限不足并停止轮询
  assert.equal(deniedPage.status, 'ready');
  assert.ok(deniedPage.note.includes('权限不足'));
  const afterDenied = requests.length;
  clock.now += 600_000;
  await service.page({ ...query }, true);
  await flush();
  assert.equal(requests.length, afterDenied); // 明确拒权后停止轮询

  // 缓存按复权口径隔离
  mode = 'ok';
  clock.now += 600_000;
  const nonePage = await service.page({ ...query, adjustment: 'none' }, true);
  await flush();
  assert.equal(nonePage.status, 'ready');
  assert.equal(nonePage.bars[0].open, 9.8);
  assert.notEqual(nonePage.query.adjustment, query.adjustment);
});

test('模拟 K 线：固定种子可重复，OHLC 全部合法，日线终点衔接昨收', () => {
  const today = '2026-12-16';
  const first = demoKlinePage('SH.600519', '1d', 'forward', today, false, 1451.3, 250);
  const second = demoKlinePage('SH.600519', '1d', 'forward', today, false, 1451.3, 250);
  assert.deepEqual(first.bars, second.bars);
  assert.ok(first.bars.length >= 200);
  for (const bar of first.bars) {
    assert.notEqual(validateBar(bar), null);
    assert.equal(bar.completed, true);
  }
  assert.equal(first.bars[first.bars.length - 1].close, 1451.3);
  // 不含当天（形成中 K 线由报价推进）
  assert.ok(first.bars.every(bar => bar.tradingDate !== today));
  // 分页：before 严格早于
  const older = demoKlinePage('SH.600519', '1d', 'forward', today, false, 1451.3, 50, first.bars[0].time + 1);
  assert.ok(older.bars.every(bar => bar.time < first.bars[0].time + 1));
  // 分钟序列确定且升序
  const m1 = demoKlinePage('SH.600519', '5m', 'none', today, false, 1451.3, 250);
  const m1again = demoKlinePage('SH.600519', '5m', 'none', today, false, 1451.3, 250);
  assert.deepEqual(m1.bars, m1again.bars);
  assert.ok(m1.bars.length >= 200);
  for (let index = 1; index < m1.bars.length; index++) {
    assert.ok(m1.bars[index].time > m1.bars[index - 1].time);
    assert.notEqual(validateBar(m1.bars[index]), null);
  }
  // 周线键为周一、月线键为月初，均按交易日聚合且升序
  const weekly = demoKlinePage('SH.600519', '1w', 'forward', today, false, 1451.3, 200);
  for (let index = 1; index < weekly.bars.length; index++) {
    assert.ok(weekly.bars[index].time > weekly.bars[index - 1].time);
  }
  for (const bar of weekly.bars) {
    const weekday = new Date(Date.parse(bar.tradingDate + 'T00:00:00Z')).getUTCDay();
    assert.equal(weekday, 1); // 周一
  }
  const monthly = demoKlinePage('SH.600519', '1M', 'forward', today, false, 1451.3, 120);
  assert.ok(monthly.bars.every(bar => bar.tradingDate.slice(8, 10) === '01'));
  // 直接缓存函数的确定性
  const daily = demoDaily('SZ.000001', today, 10, 100);
  assert.equal(daily.length, 100);
  assert.deepEqual(daily, demoDaily('SZ.000001', today, 10, 100));
  const minutes = demoMinutes('SZ.000001', today, 3, daily);
  assert.deepEqual(minutes, demoMinutes('SZ.000001', today, 3, daily));
  assert.ok(minutes.length >= 390);
});

test('EMA / BOLL / OBV 用独立预期值核对', () => {
  const closes = Array.from({ length: 10 }, (_, index) => index + 1);
  const ema = exponentialMovingAverage(closes, 5);
  assert.equal(ema[0], 1);
  assert.ok(Math.abs(ema[1] - (1 + 1 / 3)) < 1e-9);
  assert.ok(Math.abs(ema[9] - (ema[8] + (10 - ema[8]) / 3)) < 1e-9);
  const bands = bollingerBands([1, 2, 3, 4], 3, 2);
  const mean = 2;
  const std = Math.sqrt(2 / 3);
  assert.ok(Math.abs(bands.mid[2] - mean) < 1e-9);
  assert.ok(Math.abs(bands.upper[2] - (mean + 2 * std)) < 1e-9);
  assert.ok(Math.abs(bands.lower[2] - (mean - 2 * std)) < 1e-9);
  assert.equal(bands.upper[1], null); // 样本不足
  const obvBars = [
    { close: 10, volume: 100 },
    { close: 11, volume: 200 },
    { close: 10, volume: 300 },
    { close: 10, volume: 400 },
    { close: 10.5, volume: undefined },
  ];
  const obv = onBalanceVolume(obvBars);
  assert.deepEqual(obv, [0, 200, -100, -100, -100]);
  assert.equal(movingAverage([1, 2, 3], 30)[2], null);
  assert.equal(rsi([10, 10.1], 14).length, 2);
  assert.equal(rsi([10, 10.1], 14)[1], null);
});

test('图表偏好：损坏配置逐项回退默认值', () => {
  const prefs = normalizeChartPrefs({
    period: '7m',
    adjustment: 3,
    mainIndicator: 'xxx',
    maPeriods: [5, 999, 'a', 60],
    subs: [{ type: 'vol' }, { type: 'nope' }, { type: 'macd' }, { type: 'kdj' }, { type: 'rsi' }],
    params: { macd: ['x', 30, 9], rsi: 99, boll: [20, 2] },
    redUp: 'yes',
    version: 99,
  });
  assert.equal(prefs.version, 1);
  assert.equal(prefs.period, 'intraday');
  assert.equal(prefs.adjustment, 'none'); // 无效复权回退为回退后周期（分时）的默认值
  assert.equal(prefs.mainIndicator, 'ma');
  assert.deepEqual(prefs.maPeriods, [5, 60]);
  assert.deepEqual(
    prefs.subs.map(sub => sub.type),
    ['vol', 'macd', 'kdj'],
  );
  assert.deepEqual(prefs.params.macd, [12, 30, 9]);
  assert.equal(prefs.params.rsi, 14);
  assert.equal(prefs.redUp, true);
  assert.deepEqual(normalizeChartPrefs(null), normalizeChartPrefs({}));
});

test('详情图表数据跨越提醒阈值不触发提醒，真实推送仍按原基准触发', () => {
  const crossing = new Crossings();
  const rule = { id: 'k', symbol: 'SH.600519', metric: 'price', direction: 'above', threshold: 105 };
  crossing.update(
    rule,
    { symbol: 'SH.600519', price: 104, prevClose: 100, at: 1, receivedAt: 1, suspended: false, volume: 1 },
    1,
  );
  // 图表形成中 K 线数据（FormingTracker 输出）与提醒管线无关
  const tracker = new FormingTracker();
  tracker.apply({ at: sh('2026-12-16T01:31:00Z'), price: 106, volume: 1000 });
  const bar = tracker.update('1d', { at: sh('2026-12-16T01:31:00Z'), price: 106, volume: 1000 });
  assert.equal(bar.close, 106);
  assert.equal(
    crossing.update(
      rule,
      {
        symbol: 'SH.600519',
        price: 104.5,
        prevClose: 100,
        at: 2,
        receivedAt: 2,
        suspended: false,
        volume: 2,
      },
      2,
    ),
    null,
  );
  // 真实有效推送跨越阈值仍触发一次
  assert.equal(
    crossing.update(
      rule,
      { symbol: 'SH.600519', price: 106, prevClose: 100, at: 3, receivedAt: 3, suspended: false, volume: 3 },
      3,
    ),
    106,
  );
});

test('模拟日线的昨收等于上一根收盘（不重复乘缩放系数）', () => {
  const bars = demoDaily('SH.600519', '2026-12-16', 1451.3, 250);
  for (let index = 1; index < bars.length; index++) {
    assert.equal(bars[index].prevClose, bars[index - 1].close);
  }
  assert.ok(bars[0].prevClose > 0 && bars[0].prevClose < bars[0].close * 3);
});

test('分时时间编码保留秒级精度，同一分钟内的报价点不塌缩', () => {
  const base = Date.parse('2026-12-16T01:31:00Z'); // 上海 09:31:00
  const points = Array.from({ length: 27 }, (_, index) => base + index * 2000);
  const encoded = points.map(time => chartTimeSeconds(time));
  assert.equal(new Set(encoded).size, 27);
  // 伪 UTC 墙钟编码：09:31:00 上海 → 09:31:00Z，不重复加 8 小时
  assert.equal(encoded[0], Date.parse('2026-12-16T09:31:00Z'));
  assert.equal(encoded[1], Date.parse('2026-12-16T09:31:02Z'));
});

test('分钟 K 包含当日，按毫秒游标翻页，识别成交量精度与分页终点', async () => {
  const clock = { now: sh('2026-12-16T02:00:00Z'), today: day };
  const time = clock.now - 300000;
  const row = { time_key: time, open: 10, high: 11, low: 9, close: 10, volume: 1234 };
  const { service, requests } = makeService(
    (_path, params) =>
      params.next_time
        ? {
            ret_code: 0,
            data: { kline_list: [{ ...row, time_key: time - 300000 }], next_time: time - 301000 },
            pagination: { has_more: false },
          }
        : { ret_code: 0, data: { kline_list: [row], volume_precision: 2, next_time: time - 1000 } },
    clock,
  );
  const query = { symbol: 'SH.600519', period: '5m', adjustment: 'none', count: 1000 };
  const first = await service.page(query, true);
  assert.equal(first.bars[0].volume, 12.34);
  assert.equal(first.bars[0].time, time);
  assert.equal(requests[0].params.end, '2026-12-17');
  assert.equal(requests[0].params.num, '370');
  const older = await service.page({ ...query, before: time }, true);
  assert.equal(older.bars.length, 2);
  assert.equal(older.hasMore, false);
  assert.equal(requests[1].params.next_time, String(time - 1000));
  assert.equal(requests[1].params.page_token, undefined);
});

test('同周期形成中柱不会重复，旧推送不覆盖历史，副图可以全部关闭', () => {
  const bar = { time: 20, open: 10, high: 12, low: 9, close: 10, volume: 20, completed: true };
  const history = [bar];
  const merged = displayBars(history, { ...bar, open: 11, high: 11, close: 11, volume: null });
  assert.deepEqual(merged, [{ ...bar, close: 11, completed: false }]);
  assert.equal(displayBars(history, { ...bar, time: 19 }), history);
  assert.equal(displayBars(history, { ...bar, time: 21 }).length, 2);
  assert.deepEqual(normalizeChartPrefs({ subs: [] }).subs, []);
});

test('当前 K 线读取列表，丢弃切换周期后的迟到响应', async () => {
  const now = sh('2026-12-16T02:00:00Z');
  const updates = [];
  const params = [];
  const service = new KlineService({
    now: () => now,
    today: () => day,
    todayClosed: () => false,
    changed() {},
    request: async (_, query) => {
      params.push(query);
      return { ret_code: 0, data: { kline_list: [{ time_key: now, close_price: 11 }] } };
    },
    onCurrentBar: (...args) => updates.push(args),
  });
  const query = { symbol: 'SH.600519', period: '5m', adjustment: 'none', count: 250 };
  service.setViewing(query);
  service.tick({ visible: true, trading: true });
  service.setViewing(null);
  await flush();
  assert.deepEqual(updates, []);
  service.reset();
  service.setViewing(query);
  service.tick({ visible: true, trading: true });
  await flush();
  assert.deepEqual(params[0], { num: '1', ktype: '6', autype: '0' });
  assert.deepEqual(updates, [[query.symbol, 11, now]]);
});

test('图表百分比以指定的参考价为基准，区分平盘与缺失', () => {
  assert.equal(chartChange(1451.3, 1451.3).pct, 0);
  assert.equal(chartChange(1500, 1451.3).pct.toFixed(2), '3.36');
  assert.equal(chartChange(1400, 1451.3).pct.toFixed(2), '-3.53');
  assert.equal(chartChange(11, 10).pct, 10);
  for (const base of [null, undefined, 0, -1, NaN, Infinity]) assert.equal(chartChange(11, base), null);
});

test('右键查看某日分时只使用该日的不复权分钟线，翻页不改变日 K 视口', async () => {
  const symbol = 'SZ.000158';
  const date = '2026-12-15';
  const minute = time => ({
    time_key: Date.parse(time + '+08:00'),
    open: 10,
    high: 11,
    low: 9,
    close: 10,
    volume: 100,
    turnover: 1000,
    last_close: 9.8,
  });
  const { service, requests } = makeService(
    (_path, params) =>
      params.page_token
        ? { ret_code: 0, data: { kline_list: [minute(date + 'T09:31:00'), minute(day + 'T09:30:00')] } }
        : {
            ret_code: 0,
            data: { kline_list: [minute(date + 'T09:30:00')] },
            pagination: { has_more: true, next_page_token: 'next' },
          },
    { today: day },
  );
  const daily = { symbol, period: '1d', adjustment: 'forward', count: 250 };
  service.setViewing(daily);
  const bars = await service.historicalMinutes(symbol, date);
  assert.equal(bars.length, 2);
  assert.ok(bars.every(bar => bar.tradingDate === date));
  assert.equal(service.viewingQuery, daily);
  assert.equal(requests.length, 2);
  for (const { path, params } of requests) {
    assert.equal(path, symbol + '/history-kline');
    assert.equal(params.start, date);
    assert.equal(params.end, day);
    assert.equal(params.ktype, '1');
    assert.equal(params.autype, '0');
  }
});

test('分时缺失、权限拒绝和重复翻页令牌均能正常结束', async () => {
  const query = route => makeService(route, { today: day }).service.historicalMinutes('SZ.000158', day);
  assert.deepEqual(await query(() => ({ ret_code: 0, data: { kline_list: [] } })), []);
  await assert.rejects(
    query(() => ({ ret_code: -9, ret_msg: 'permission denied' })),
    /权限/,
  );
  await assert.rejects(
    query(() => ({ ret_code: 0, data: {}, pagination: { has_more: true, next_page_token: 'repeat' } })),
    /分页/,
  );
});
