const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  chinaClock,
  Crossings,
  equalWeightChange,
  normalizeSymbol,
  priceDigits,
  quoteChangeAmount,
  sessionStatus,
} = require('../dist/domain.js');
const { FutuFeed, parseQuote } = require('../dist/futu.js');
const { movingAverage, macd, rsi, kdj } = require('../dist/indicators.js');
const {
  DetailService,
  demoDetailView,
  httpFailure,
  parseIntraday,
  parseKline,
  parseSnapshot,
  unwrapBody,
  classifyRequestError,
} = require('../dist/detail.js');

const at = Date.parse('2026-12-16T02:00:00Z');
const price = (value, time = at, fields = {}) => ({
  symbol: 'SH.600519',
  price: value,
  prevClose: 100,
  at: time,
  receivedAt: time,
  suspended: false,
  ...fields,
});
const rule = { id: 'one', symbol: 'SH.600519', metric: 'price', direction: 'above', threshold: 105 };

test('涨跌额按现价减昨收计算，昨收缺失时返回空值', () => {
  assert.equal(quoteChangeAmount(price(100.23)), 0.23);
  assert.equal(quoteChangeAmount(price(99.87)), -0.13);
  assert.equal(quoteChangeAmount(price(100)), 0);
  assert.equal(quoteChangeAmount(price(100, at, { prevClose: null })), null);
  assert.equal(quoteChangeAmount(price(100, at, { prevClose: 0 })), null);
});

test('沪深代码规范化，交易时段使用北京时间', () => {
  assert.equal(normalizeSymbol('600519'), 'SH.600519');
  assert.equal(normalizeSymbol('000001.SZ'), 'SZ.000001');
  assert.equal(normalizeSymbol('sz.300750'), 'SZ.300750');
  assert.throws(() => normalizeSymbol('HK.00700'));
  for (const code of ['510300', '588000', '520000', '513100', '159915', '158001']) {
    const symbol = (code.startsWith('5') ? 'SH.' : 'SZ.') + code;
    assert.equal(normalizeSymbol(code), symbol);
    assert.equal(normalizeSymbol(symbol.toLowerCase().replace('.', '')), symbol);
    assert.equal(normalizeSymbol(code + '.' + symbol.slice(0, 2)), symbol);
    assert.equal(priceDigits(symbol), 3);
  }
  assert.equal(priceDigits('SH.600519'), 2);
  assert.equal(chinaClock(at).date, '2026-12-16');
  assert.equal(sessionStatus(at, true).label, '交易中');
  assert.equal(sessionStatus(at, false).label, '休市');
  assert.equal(sessionStatus(Date.parse('2026-12-16T04:00:00Z'), true).label, '午间休市');
});

test('价格越线只触发一次，回到原侧后允许再次触发', () => {
  const crossing = new Crossings();
  assert.equal(crossing.update(rule, price(104), at), null);
  assert.equal(crossing.update(rule, price(105, at + 1000), at + 1000), 105);
  assert.equal(crossing.update(rule, price(106, at + 2000), at + 2000), null);
  assert.equal(crossing.update(rule, price(104, at + 3000), at + 3000), null);
  assert.equal(crossing.update(rule, price(106, at + 4000), at + 4000), 106);
});

test('重连、停牌和过期数据不会造成跨缺口触发', () => {
  const crossing = new Crossings();
  crossing.update(rule, price(104), at);
  crossing.clear();
  assert.equal(crossing.update(rule, price(106, at + 1000), at + 1000), null);
  crossing.update(rule, price(104, at + 2000), at + 2000);
  crossing.update(rule, price(104, at + 3000, { suspended: true }), at + 3000);
  assert.equal(crossing.update(rule, price(106, at + 4000), at + 4000), null);
  crossing.update(rule, price(104, at + 5000), at + 5000);
  assert.equal(crossing.update(rule, price(106, at + 6000), at + 60_000), null);
  crossing.update(rule, price(104, at + 9000), at + 9000);
  assert.equal(crossing.update(rule, price(106, at + 60_000), at + 60_000), null);
});

test('涨跌幅提醒按百分点判断向下触及', () => {
  const crossing = new Crossings();
  const change = { ...rule, metric: 'change', direction: 'below', threshold: -5 };
  crossing.update(change, price(96), at);
  assert.equal(crossing.update(change, price(95, at + 1000), at + 1000), -5);
});

test('展示用报价快照不会触发提醒或建立越线基准', () => {
  const crossing = new Crossings();
  assert.equal(crossing.update(rule, price(104, at, { snapshot: true }), at), null);
  assert.equal(crossing.update(rule, price(106, at + 1000), at + 1000), null);
  crossing.update(rule, price(104, at + 2000), at + 2000);
  assert.equal(crossing.update(rule, price(106, at + 3000, { snapshot: true }), at + 3000), null);
  assert.equal(crossing.update(rule, price(106, at + 4000), at + 4000), 106);
});

test('富途报价用交易所时间而非推送时间，缺失字段安全解析', () => {
  const frame = {
    type: 'QUOTE',
    symbol: 'SH.600519',
    timestamp: at + 500,
    data: {
      data_time_ms: at,
      last_price: 104,
      prev_close_price: 100,
      volume: 0,
      sec_status: 'NORMAL',
    },
  };
  const result = parseQuote(frame, at + 600);
  assert.equal(result.at, at);
  assert.equal(result.receivedAt, at + 600);
  assert.equal(result.open, null);
  assert.equal(result.volume, 0);
  assert.equal(parseQuote({ ...frame, data: { last_price: 1 } }, at), null);
});

class FakeSocket extends EventTarget {
  readyState = 0;
  sent = [];
  open() {
    this.readyState = 1;
    this.dispatchEvent(new Event('open'));
  }
  send(body) {
    this.sent.push(JSON.parse(body));
  }
  receive(body) {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(body) }));
  }
  close() {
    this.readyState = 3;
    this.dispatchEvent(new Event('close'));
  }
}

test('鉴权以后才订阅，部分拒绝可见，删除股票发出退订', async context => {
  const socket = new FakeSocket();
  const updates = [];
  const frames = [];
  const feed = new FutuFeed(
    {
      token: async () => 'test-token',
      status() {},
      subscriptions: v => updates.push(v),
      quote: v => frames.push(v),
      subscribed() {},
    },
    () => socket,
  );
  context.after(() => feed.stop());
  feed.setSymbols(['SH.600519', 'SZ.000001']);
  feed.start();
  await new Promise(setImmediate);
  assert.equal(socket.sent.length, 0);
  socket.open();
  assert.equal(socket.sent[0].action, 'auth');
  socket.receive({ id: socket.sent[0].id, session_id: 'fake-session' });
  const subscribe = socket.sent[1];
  assert.deepEqual(subscribe.quote, ['SH.600519', 'SZ.000001']);
  socket.receive({
    ret_code: 0,
    data: { id: subscribe.id },
    skipped: [{ code: 'SZ.000001', reason: 'permission_denied' }],
  });
  assert.deepEqual(updates.at(-1), { 'SH.600519': '已订阅', 'SZ.000001': '行情权限不足' });
  socket.receive({ type: 'QUOTE', symbol: 'SH.600519', data: {} });
  socket.receive({ type: 'QUOTE', symbol: 'SZ.000001', data: {} });
  assert.equal(frames.length, 1);
  feed.setSymbols(['SZ.000001']);
  assert.deepEqual(socket.sent[2].quote, ['SH.600519']);
  assert.equal(socket.sent[2].action, 'unsubscribe');
});

// ---- 个股详情：指标、解析与服务调度 ----

test('技术指标按统一口径计算，独立预期值核对', () => {
  const closes = Array.from({ length: 60 }, (_, index) => index + 1);
  assert.equal(movingAverage(closes, 5)[3], null);
  assert.equal(movingAverage(closes, 5)[4], 3);
  assert.equal(movingAverage(closes, 5)[59], 58);
  assert.equal(movingAverage(closes, 60)[59], 30.5);
  const rsiSeries = rsi(closes, 14);
  assert.equal(rsiSeries[13], null);
  assert.equal(rsiSeries[14], 100);
  assert.equal(rsiSeries[59], 100);

  const flat = Array.from({ length: 60 }, () => 10);
  const flatBars = flat.map(close => ({ high: close, low: close, close }));
  const flatMacd = macd(flat);
  assert.equal(flatMacd.dif[59], 0);
  assert.equal(flatMacd.dea[59], 0);
  assert.equal(flatMacd.hist[59], 0);
  assert.equal(flatMacd.hist[32], null);
  assert.equal(flatMacd.hist[33], 0);
  assert.equal(rsi(flat, 14)[59], 50);
  const flatKdj = kdj(flatBars);
  assert.equal(flatKdj.k[7], null);
  assert.equal(flatKdj.k[8], 50);
  assert.equal(flatKdj.d[59], 50);
  assert.equal(flatKdj.j[59], 50);
});

test('RSI 涨跌混合样本核对 Wilder 递推', () => {
  const closes = [10, 11, 10.5, 11.5, 10.5, 11.5, 10.5, 11.5, 10.5, 11.5, 10.5, 11.5, 10.5, 11.5, 12.5, 11.5];
  const series = rsi(closes, 14);
  const firstGain = 8 / 14;
  const firstLoss = 5.5 / 14;
  assert.ok(Math.abs(series[14] - (100 * firstGain) / (firstGain + firstLoss)) < 1e-6);
  const gain = (firstGain * 13 + 0) / 14;
  const loss = (firstLoss * 13 + 1) / 14;
  assert.ok(Math.abs(series[15] - (100 * gain) / (gain + loss)) < 1e-6);
});

test('KDJ 从第 9 根起更新，J 值不裁剪', () => {
  const bars = [
    { high: 11, low: 9, close: 10 },
    { high: 12, low: 9.5, close: 11 },
    { high: 12.5, low: 10.5, close: 12 },
    { high: 12, low: 11, close: 11.2 },
    { high: 11.8, low: 10.8, close: 11 },
    { high: 11.5, low: 10.6, close: 10.8 },
    { high: 11, low: 10, close: 10.4 },
    { high: 10.9, low: 9.8, close: 10.1 },
    { high: 10.8, low: 9.6, close: 9.9 },
    { high: 10.4, low: 9.4, close: 9.6 },
    { high: 10.2, low: 9.2, close: 9.3 },
    { high: 9.9, low: 8.8, close: 8.9 },
  ];
  const result = kdj(bars);
  for (let index = 0; index < bars.length; index++) {
    if (index < 8) {
      assert.equal(result.k[index], null);
      continue;
    }
    assert.ok(Math.abs(result.j[index] - (3 * result.k[index] - 2 * result.d[index])) < 1e-9);
  }
  // 最后一根创新低：J 应显著低于 50（未裁剪）
  assert.ok(result.j[11] < 50);
});

test('行情快照按代码匹配，保留真实零、负值与百分数单位', () => {
  const body = {
    ret_code: 0,
    data: {
      snapshot_list: [
        { code: 'SZ.000001', update_time: at, last_price: 10 },
        {
          code: 'SH.600519',
          update_time: at,
          last_price: 10.2,
          open_price: 0,
          high_price: 10.3,
          low_price: 9.95,
          prev_close_price: 10,
          volume: 0,
          turnover: 0,
          turnover_rate: 0.209,
          amplitude: 0,
          volume_ratio: 1.2,
          bid_price: 10.19,
          ask_price: 10.2,
          bid_ask_ratio: -12.5,
          pe_ratio: -8.6,
          pe_ttm_ratio: 0,
          pb_ratio: 2.4,
          dividend_ratio_ttm: 0,
          total_market_val: 128000000000,
          circular_market_val: 120000000000,
          issued_shares: 1256197800,
          outstanding_shares: 0,
          close_price_5day: 10,
          close_price_20day: 8.5,
          close_price_60day: 12.75,
        },
      ],
    },
  };
  const row = parseSnapshot(body.data, 'SH.600519');
  assert.equal(row.last, 10.2);
  assert.equal(row.open, null);
  assert.equal(row.volume, 0);
  assert.equal(row.turnover, 0);
  assert.equal(row.turnoverRate, 0.209);
  assert.equal(row.amplitude, 3.5);
  assert.equal(row.pe, -8.6);
  assert.equal(row.peTtm, null);
  assert.equal(row.bidAskRatio, -12.5);
  assert.equal(row.outstandingShares, null);
  assert.equal(row.change5, 2);
  assert.equal(row.change20, 20);
  assert.equal(row.change60, -20);
  assert.equal(parseSnapshot(body.data, 'SH.600000'), null);
  const withTurnover = {
    snapshot_list: [{ code: 'SH.600519', update_time: at, volume: 200, turnover: 2448 }],
  };
  assert.equal(parseSnapshot(withTurnover, 'SH.600519').avgPrice, 12.24);
  assert.equal(parseSnapshot(withTurnover, 'SH.600519').updateTime, at);
});

test('分时按时间去重升序，跳过空点并保留午休断开', () => {
  const t1 = Date.parse('2026-12-16T01:31:00Z');
  const t2 = Date.parse('2026-12-16T01:32:00Z');
  const lunch = Date.parse('2026-12-16T03:30:00Z');
  const afternoon = Date.parse('2026-12-16T05:01:00Z');
  const body = {
    section_list: [
      {
        last_close: 10,
        point_list: [
          { time: t2, cur_price: 10.3 },
          { time: t1, cur_price: 10.1 },
          { time: t2, cur_price: 10.2 },
          { time: t1 + 1, cur_price: 0 },
          { time: lunch, cur_price: 10.2 },
          { time: afternoon, cur_price: 10.4 },
        ],
      },
    ],
  };
  const series = parseIntraday(body, 'SH.600519');
  assert.equal(series.date, '2026-12-16');
  assert.equal(series.prevClose, 10);
  assert.deepEqual(
    series.points.map(point => point.t),
    [t1, t2, lunch, afternoon],
  );
  assert.deepEqual(
    series.points.map(point => point.p),
    [10.1, 10.2, 10.2, 10.4],
  );
  assert.equal(
    parseIntraday({ section_list: [{ point_list: [{ time: t1, cur_price: 10 }] }] }, 'SH.600519'),
    null,
  );
  assert.equal(parseIntraday({}, 'SH.600519'), null);
});

test('日K去重校验，仅使用已收盘的有效日 K', () => {
  const body = {
    kline_list: [
      { date: '20261216', open: 10, high: 10.5, low: 9.8, close: 10.2, volume: 1000, turnover_rate: 0.004 },
      { date: '20261215', open: 9.9, high: 10.1, low: 9.7, close: 10, volume: 900, turnover_rate: 0.007 },
      { date: '20261215', open: 9.9, high: 10.1, low: 9.7, close: 10, volume: 900, turnover_rate: 0.007 },
      { date: '20261214', open: 9.7, high: 10, low: 9.6, close: 9.9, volume: 800 },
      { date: '20261213', open: 9.8, high: 9.5, low: 9.6, close: 9.9, volume: 700 },
      { date: 'bad', open: 1, high: 1, low: 1, close: 1, volume: 0 },
    ],
  };
  const open = parseKline(body, '20261216', false);
  assert.deepEqual(
    open.bars.map(bar => bar.date),
    ['20261214', '20261215'],
  );
  assert.equal(open.asOf, '2026-12-15');
  assert.equal(open.bars[1].turnoverRate, 0.007);
  assert.equal(open.bars[0].turnoverRate, null);
  const closed = parseKline(body, '20261216', true);
  assert.deepEqual(
    closed.bars.map(bar => bar.date),
    ['20261214', '20261215', '20261216'],
  );
  assert.equal(parseKline({ kline_list: [] }, '20261216', true), null);
});

test('详情错误安全分类，不透出原始响应内容', () => {
  assert.equal(unwrapBody({ ret_code: 0, data: { ok: 1 } }).ok, 1);
  assert.throws(
    () => unwrapBody({ ret_code: -9, ret_msg: '没有行情权限' }),
    error => error.kind === 'denied',
  );
  assert.throws(
    () => unwrapBody({ ret_code: -1, ret_msg: '请求频率超限' }),
    error => error.kind === 'ratelimit',
  );
  try {
    unwrapBody({ ret_code: -1, ret_msg: 'secret-path /usr/local/token' });
    assert.fail('应抛出错误');
  } catch (error) {
    assert.ok(!error.message.includes('secret-path'));
    assert.equal(error.kind, 'error');
  }
  const limited = httpFailure(429, 3000);
  assert.equal(limited.kind, 'ratelimit');
  assert.equal(limited.retryAfterMs, 3000);
  assert.equal(httpFailure(429).retryAfterMs, 60_000);
  assert.equal(httpFailure(401).kind, 'auth');
  assert.equal(httpFailure(403).kind, 'denied');
  const timeout = new Error('aborted');
  timeout.name = 'TimeoutError';
  assert.equal(classifyRequestError(timeout).kind, 'timeout');
  assert.equal(classifyRequestError(new Error('富途授权已过期，请重新连接富途。')).kind, 'auth');
  assert.equal(classifyRequestError('boom').kind, 'error');
});

const tradingTime = Date.parse('2026-12-16T02:00:00Z');

function makeService(routes, clock) {
  const requests = [];
  const service = new DetailService({
    request: async (path, params, codeList) => {
      requests.push({ path, code: codeList ? codeList[0] : path.split('/')[0] });
      const value = routes(path, params, codeList ? codeList[0] : '');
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

test('详情服务加载概览资源，按间隔与交易时段轮询', async () => {
  const clock = { now: tradingTime, today: '2026-12-16', closed: false };
  let snapshotRow = {
    code: 'SH.600519',
    update_time: tradingTime - 5000,
    last_price: 10.2,
    prev_close_price: 10,
  };
  const { service, requests } = makeService(path => {
    if (path === 'snapshot') return { ret_code: 0, data: { snapshot_list: [snapshotRow] } };
    if (path.endsWith('/rt-data'))
      return {
        ret_code: 0,
        data: {
          section_list: [
            {
              last_close: 10,
              point_list: [
                { time: tradingTime - 60_000, cur_price: 10.1 },
                { time: tradingTime - 30_000, cur_price: 10.2 },
              ],
            },
          ],
        },
      };
    throw new Error('unexpected ' + path);
  }, clock);
  service.setTarget('SH.600519', 'overview');
  service.tick({ visible: true, trading: true });
  await flush();
  assert.equal(requests.length, 2);
  const view = service.view();
  assert.equal(view.symbol, 'SH.600519');
  assert.equal(view.tab, 'overview');
  assert.equal(view.snapshot.status, 'ready');
  assert.equal(view.intraday.status, 'ready');
  assert.equal(view.data.last, 10.2);
  assert.equal(service.payload('intraday').points.length, 2);
  assert.equal(service.payload('kline'), null);

  clock.now += 29_000;
  service.tick({ visible: true, trading: true });
  await flush();
  assert.equal(requests.length, 2);

  clock.now += 2_000;
  snapshotRow = { code: 'SH.600519', update_time: clock.now - 1000, last_price: 10.3, prev_close_price: 10 };
  service.tick({ visible: true, trading: true });
  await flush();
  assert.equal(requests.length, 3);
  assert.equal(service.view().data.last, 10.3);

  clock.now += 60_000;
  service.tick({ visible: false, trading: true });
  await flush();
  assert.equal(requests.length, 3);

  clock.now += 60_000;
  service.tick({ visible: true, trading: false });
  await flush();
  assert.equal(requests.length, 3);
});

test('权限拒绝停止轮询并保留同日旧数据，手动刷新可恢复', async () => {
  const clock = { now: tradingTime, today: '2026-12-16', closed: false };
  let snapshotOk = true;
  const { service, requests } = makeService(path => {
    if (path === 'snapshot' && !snapshotOk) return { ret_code: -9, ret_msg: '行情权限不足' };
    if (path === 'snapshot')
      return {
        ret_code: 0,
        data: { snapshot_list: [{ code: 'SH.600519', update_time: clock.now - 1000, last_price: 10.2 }] },
      };
    return { ret_code: 0, data: { section_list: [] } };
  }, clock);
  const snapshotCalls = () => requests.filter(request => request.path === 'snapshot').length;
  service.setTarget('SH.600519', 'overview');
  service.tick({ visible: true, trading: true });
  await flush();
  assert.equal(service.view().snapshot.status, 'ready');

  snapshotOk = false;
  clock.now += 31_000;
  service.tick({ visible: true, trading: true });
  await flush();
  assert.equal(service.view().snapshot.status, 'ready');
  assert.equal(service.view().snapshot.note, '行情权限不足');
  assert.equal(service.view().data.last, 10.2);

  const deniedCalls = snapshotCalls();
  clock.now += 120_000;
  service.tick({ visible: true, trading: true });
  await flush();
  assert.equal(snapshotCalls(), deniedCalls);

  snapshotOk = true;
  clock.now += 6_000;
  assert.equal(service.refresh(), undefined);
  await flush();
  assert.equal(snapshotCalls(), deniedCalls + 1);
  assert.equal(service.view().snapshot.note, '');
});

test('查询失败保留同日旧数据并按退避重试', async () => {
  const clock = { now: tradingTime, today: '2026-12-16', closed: false };
  let snapshotOk = true;
  const { service, requests } = makeService(path => {
    if (path === 'snapshot' && !snapshotOk) return { ret_code: -1, ret_msg: 'internal error' };
    if (path === 'snapshot')
      return {
        ret_code: 0,
        data: { snapshot_list: [{ code: 'SH.600519', update_time: clock.now - 1000, last_price: 10.2 }] },
      };
    return { ret_code: 0, data: { section_list: [] } };
  }, clock);
  const snapshotCalls = () => requests.filter(request => request.path === 'snapshot').length;
  service.setTarget('SH.600519', 'overview');
  service.tick({ visible: true, trading: true });
  await flush();
  assert.equal(service.view().snapshot.status, 'ready');

  snapshotOk = false;
  clock.now += 31_000;
  service.tick({ visible: true, trading: true });
  await flush();
  assert.equal(service.view().snapshot.status, 'ready');
  assert.equal(service.view().snapshot.note, '更新失败，稍后自动重试');

  const failedCalls = snapshotCalls();
  service.tick({ visible: true, trading: true });
  await flush();
  assert.equal(snapshotCalls(), failedCalls);

  clock.now += 11_000;
  service.tick({ visible: true, trading: true });
  await flush();
  assert.equal(snapshotCalls(), failedCalls + 1);
  assert.equal(service.view().snapshot.status, 'ready');
  assert.equal(service.view().snapshot.note, '更新失败，稍后自动重试');
});

test('日线按完成交易日缓存，收盘确认后失效重取', async () => {
  const clock = { now: Date.parse('2026-12-16T01:00:00Z'), today: '2026-12-16', closed: false };
  const { service, requests } = makeService(path => {
    assert.ok(path.endsWith('/history-kline'));
    return {
      ret_code: 0,
      data: {
        kline_list: [
          { date: '20261215', open: 9.9, high: 10.1, low: 9.7, close: 10, volume: 900, turnover_rate: 0.007 },
          {
            date: '20261216',
            open: 10,
            high: 10.3,
            low: 9.9,
            close: 10.2,
            volume: 500,
            turnover_rate: 0.004,
          },
        ],
      },
    };
  }, clock);
  service.setTarget('SH.600519', 'technical');
  service.tick({ visible: true, trading: true });
  await flush();
  assert.equal(requests.length, 1);
  const view = service.view();
  assert.equal(view.kline.status, 'ready');
  assert.equal(view.kline.bars, 1);
  assert.equal(view.kline.asOf, '2026-12-15');
  assert.equal(service.payload('kline').bars[0].date, '20261215');

  clock.now += 10_000;
  service.tick({ visible: true, trading: true });
  await flush();
  assert.equal(requests.length, 1);

  clock.closed = true;
  service.tick({ visible: true, trading: false });
  await flush();
  assert.equal(requests.length, 2);
  assert.equal(service.view().kline.bars, 2);
  assert.equal(service.view().kline.asOf, '2026-12-16');

  service.tick({ visible: true, trading: false });
  await flush();
  assert.equal(requests.length, 2);

  clock.today = '2026-12-17';
  service.tick({ visible: true, trading: false });
  await flush();
  assert.equal(requests.length, 3);
});

test('切股乱序时详情数据按标的隔离，重置后丢弃迟到结果', async () => {
  const clock = { now: tradingTime, today: '2026-12-16', closed: false };
  let resolveA = () => {};
  const { service, requests } = makeService((path, _params, code) => {
    if (path === 'snapshot' && code === 'SH.600519') {
      return new Promise(resolve => {
        resolveA = () =>
          resolve({
            ret_code: 0,
            data: { snapshot_list: [{ code: 'SH.600519', update_time: clock.now - 1000, last_price: 10.5 }] },
          });
      });
    }
    if (path === 'snapshot')
      return {
        ret_code: 0,
        data: { snapshot_list: [{ code: 'SZ.000001', update_time: clock.now - 1000, last_price: 20.4 }] },
      };
    return { ret_code: 0, data: { section_list: [] } };
  }, clock);
  const snapshotCalls = () => requests.filter(request => request.path === 'snapshot').length;
  service.setTarget('SH.600519', 'overview');
  service.tick({ visible: true, trading: true });
  await flush();
  assert.equal(snapshotCalls(), 1);

  service.setTarget('SZ.000001', 'overview');
  service.tick({ visible: true, trading: true });
  await flush();
  assert.equal(service.view().symbol, 'SZ.000001');
  assert.equal(service.view().data.last, 20.4);

  resolveA();
  await flush();
  assert.equal(service.view().symbol, 'SZ.000001');
  assert.equal(service.view().data.last, 20.4);

  service.setTarget('SH.600519', 'overview');
  service.tick({ visible: true, trading: true });
  await flush();
  assert.equal(snapshotCalls(), 2);
  assert.equal(service.view().symbol, 'SH.600519');
  assert.equal(service.view().data.last, 10.5);

  // 模式或授权切换（reset）后，仍未完成的旧请求结果被丢弃
  clock.now += 6_000;
  assert.equal(service.refresh(), undefined);
  await flush();
  service.reset();
  resolveA();
  await flush();
  assert.equal(service.view().snapshot.status, 'idle');
  assert.equal(service.view().data, null);
  assert.equal(service.payload('intraday'), null);
});

test('详情数据不进入提醒管线，真实推送的越线基准不受影响', () => {
  const crossing = new Crossings();
  crossing.update(rule, price(104), at);
  const detailRow = parseSnapshot(
    { snapshot_list: [{ code: 'SH.600519', update_time: at, last_price: 106, prev_close_price: 100 }] },
    'SH.600519',
  );
  assert.equal(detailRow.last, 106);
  assert.equal(detailRow.change5, null);
  assert.equal(crossing.update(rule, price(106, at + 1000), at + 1000), 106);
  // 快照行存在但价格字段无效（0 视为缺失）：返回对象本身，字段为 null 由界面显示「—」
  const emptyRow = parseSnapshot(
    { snapshot_list: [{ code: 'SH.600519', update_time: at, last_price: 0 }] },
    'SH.600519',
  );
  assert.equal(emptyRow.last, null);
  assert.equal(emptyRow.updateTime, at);
});

test('模拟模式详情仅由本地报价推导，不请求富途', () => {
  const quote = price(10.2, at, { open: 10.05, high: 10.3, low: 9.95, volume: 1200000 });
  const view = demoDetailView('SH.600519', 'overview', quote);
  assert.equal(view.snapshot.status, 'ready');
  assert.equal(view.data.last, 10.2);
  assert.equal(view.data.pe, null);
  assert.equal(view.intraday.status, 'empty');
  assert.equal(view.intraday.note, '模拟模式使用最近报价走势');
  assert.equal(view.kline.note, '模拟模式暂无日线数据');
  assert.equal(demoDetailView('', 'overview', quote), null);
  assert.equal(demoDetailView('SH.600519', 'overview', undefined).snapshot.status, 'empty');
});

test('分组等权平均涨跌幅跳过缺失行情与缺失昨收', () => {
  const quotes = {
    'SH.600519': price(102, at),
    'SZ.300750': price(98, at),
    'SZ.000333': price(100, at, { prevClose: 0 }),
  };
  assert.equal(equalWeightChange(['SH.600519', 'SZ.300750'], quotes), 0);
  assert.equal(equalWeightChange(['SH.600519'], quotes), 2);
  assert.equal(equalWeightChange(['SZ.000333'], quotes), null);
  assert.equal(equalWeightChange(['SZ.300014'], quotes), null);
  assert.equal(equalWeightChange([], quotes), null);
});

test('自选表头按拼音和数值排序，缺失值置底，恢复原顺序且不影响分组', () => {
  const { sortWatch, nextWatchSort, validSort } = require('../dist/domain.js');
  const stocks = ['中国平安', '比亚迪', '贵州茅台', '招商银行'].map((name, i) => ({
    name,
    symbol: String(i),
    pinned: true,
  }));
  const quotes = {
    0: price(105),
    1: price(12, at, { prevClose: 10 }),
    2: price(120, at, { prevClose: null }),
  };
  const order = mode =>
    sortWatch(stocks, quotes, mode)
      .map(s => s.symbol)
      .join('');
  assert.equal(order('name-asc'), '1230');
  assert.equal(order('price-desc'), '2013');
  assert.equal(order('price-asc'), '1023');
  assert.equal(order('delta-desc'), '0123');
  assert.equal(order('change-desc'), '1023');
  assert.equal(order('change-asc'), '0123');
  assert.equal(order('custom'), '0123');
  assert.equal(nextWatchSort('custom', 'name'), 'name-asc');
  assert.equal(nextWatchSort('name-asc', 'price'), 'price-desc');
  assert.equal(nextWatchSort('price-desc', 'price'), 'price-asc');
  assert.equal(nextWatchSort('price-asc', 'price'), 'custom');
  assert.equal(validSort('watch', 'delta-desc'), true);
  assert.equal(validSort('groups', 'delta-desc'), false);
  assert.equal(validSort('members', 'change-asc'), true);
});

test('跨组移动只移除源组成员，添加保留原组，非法位置无副作用', () => {
  const { moveMember } = require('../dist/domain.js');
  const a = { symbols: ['A', 'B'] };
  const b = { symbols: ['C'] };
  moveMember(null, b, 'A', 'C');
  assert.deepEqual(a.symbols, ['A', 'B']);
  assert.deepEqual(b.symbols, ['A', 'C']);
  assert.throws(() => moveMember(a, b, 'B', 'missing'));
  assert.deepEqual(a.symbols, ['A', 'B']);
  assert.deepEqual(b.symbols, ['A', 'C']);
  moveMember(a, b, 'A', null);
  assert.deepEqual(a.symbols, ['B']);
  assert.deepEqual(b.symbols, ['C', 'A']);
  moveMember(b, b, 'A', 'C');
  assert.deepEqual(b.symbols, ['A', 'C']);
});

test('分时按时间去重，再按真实成交量计算累计均价', () => {
  const time = Date.parse('2026-12-16T09:31:00+08:00');
  const series = parseIntraday(
    {
      volume_precision: 1,
      section_list: [
        {
          point_list: [
            { time, cur_price: 8, volume: 10, turnover: 8 },
            { time: time + 60000, cur_price: 12, volume: 300, turnover: 360 },
            { time, cur_price: 10, volume: 100, turnover: 100 },
          ],
        },
      ],
    },
    'SH.600519',
  );
  assert.deepEqual(
    series.points.map(p => [p.volume, p.average]),
    [
      [10, 10],
      [30, 11.5],
    ],
  );
});

const { queryDiagnostics } = require('../dist/permissions.js');

test('权限诊断只读取沪深股票权限和账户订阅用量，不返回账户标识', async () => {
  const calls = [];
  const report = await queryDiagnostics(async (path, params) => {
    calls.push([path, params]);
    return {
      ret_code: 0,
      data:
        path === 'permissions'
          ? {
              uid: 123456,
              open_api_granted: true,
              quotas: { sub_limit: 120 },
              markets: [
                { market: 'US', items: [{ key: 'cn_sh', category: 'stock', level: 'LV2' }] },
                {
                  market: 'CN',
                  items: [
                    { key: 'cn_sz', exchange: 'SZ', category: 'index', level: 'LV2' },
                    { key: 'cn_sz', exchange: 'SZ', category: 'stock', level: 'LV1' },
                    { key: 'cn_sh', exchange: 'SH', category: 'stock', level: 'NONE' },
                  ],
                },
              ],
            }
          : { total: 100, used: 100, remaining: 0 },
    };
  });
  assert.deepEqual(calls, [
    ['permissions', {}],
    ['quotas/subscription', {}],
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(report)), {
    granted: true,
    sh: 'NONE',
    sz: 'LV1',
    total: 100,
    used: 100,
    remaining: 0,
  });
});

test('权限诊断部分失败保留上限，缺失权限和未知枚举不当作 NONE', async () => {
  const report = await queryDiagnostics(async path => {
    if (path === 'quotas/subscription') return { ret_code: -11 };
    return {
      ret_code: 0,
      data: {
        open_api_granted: false,
        quotas: { sub_limit: 0 },
        markets: [{ market: 'CN', items: [{ key: 'cn_sh', category: 'stock', level: 'unexpected' }] }],
      },
    };
  });
  assert.equal(report.granted, false);
  assert.equal(report.total, 0);
  assert.equal(report.used, null);
  assert.equal(report.remaining, null);
  assert.equal(report.sh, null);
  assert.equal(report.sz, null);
  assert.match(report.quotaError, /频繁/);
});

test('权限查询被拒不影响额度结果，外部错误文本不返回界面', async () => {
  const report = await queryDiagnostics(async path =>
    path === 'permissions'
      ? { ret_code: -9, ret_msg: 'private-test-message' }
      : { ret_code: 0, data: { total: 12, used: 3, remaining: 9 } },
  );
  assert.equal(report.granted, null);
  assert.equal(report.remaining, 9);
  assert.match(report.permissionError, /拒绝/);
  assert.doesNotMatch(JSON.stringify(report), /private-test-message/);
  const failed = await queryDiagnostics(async () => {
    throw new Error('重新授权 private-test-message');
  });
  assert.doesNotMatch(JSON.stringify(failed), /private-test-message/);
  assert.equal(failed.total, null);
});

const { PushProbe } = require('../dist/push-test.js');
const probeNow = Date.parse('2026-12-16T10:05:30+08:00');

async function startProbe(context) {
  const socket = new FakeSocket();
  const probe = new PushProbe(
    { token: async () => 'sample-credential', now: () => probeNow, changed() {} },
    () => socket,
  );
  context.after(() => probe.clear());
  probe.start();
  await Promise.resolve();
  socket.open();
  assert.deepEqual(
    socket.sent.map(row => row.action),
    ['auth'],
  );
  return { probe, socket };
}

test('独立推送测试区分两市结果、初始报价、过期报价和实时更新，完成后断开', async context => {
  const { probe, socket } = await startProbe(context);
  socket.receive({ session_id: 'sample-session' });
  const sh = socket.sent[1];
  assert.deepEqual(sh.quote, ['SH.600519']);
  socket.receive({ ret_code: -9, data: { id: 'ignored' } });
  assert.equal(socket.sent.length, 2);
  socket.receive({
    ret_code: -9,
    data: { id: sh.id },
    error: { code: 'permission_denied' },
    ret_msg: 'private-text',
  });
  const sz = socket.sent[2];
  assert.deepEqual(sz.quote, ['SZ.000001']);
  socket.receive({ ret_code: 0, data: { id: sz.id } });
  assert.equal(probe.result.stage, 'observe');
  const [first, second] = probe.result.subscriptions;
  assert.match(first.response, /-9.*permission_denied/);
  const quote = (at, suspension = false) =>
    socket.receive({
      type: 'QUOTE',
      symbol: 'SZ.000001',
      data: { last_price: 12, data_time_ms: at, suspension },
    });
  quote(probeNow - 90000);
  quote(probeNow - 60000);
  quote(probeNow - 1000, true);
  quote(probeNow - 1000);
  assert.equal(second.updated, false);
  quote(probeNow);
  assert.equal(second.updated, true);
  assert.equal(probe.result.stage, 'done');
  assert.equal(socket.readyState, 3);
  assert.doesNotMatch(JSON.stringify(probe.result), /sample-session|sample-credential|private-text/);
});

test('推送测试识别跳过和额度不足，拒绝结果不等待行情', async context => {
  const { probe, socket } = await startProbe(context);
  socket.receive({ session_id: 'sample-session' });
  socket.receive({ ret_code: 0, skipped: [{ code: 'SH.600519', reason: 'permission_denied' }] });
  socket.receive({ ret_code: -12, ret_msg: 'private-text' });
  assert.equal(probe.result.stage, 'done');
  assert.match(probe.result.subscriptions[0].response, /permission_denied/);
  assert.match(probe.result.subscriptions[1].response, /-12.*额度不足/);
  assert.equal(socket.readyState, 3);
});

test('测试鉴权错误不订阅、不回显原文，取消后忽略迟到应答', async context => {
  const { probe, socket } = await startProbe(context);
  socket.receive({ code: 4003, message: 'private-text' });
  assert.match(probe.result.error, /4003/);
  assert.doesNotMatch(probe.result.error, /private-text/);
  assert.equal(socket.sent.length, 1);
  probe.clear();
  socket.receive({ session_id: 'late' });
  assert.equal(probe.result, undefined);
  assert.equal(socket.sent.length, 1);
});

test('测试在授权等待期间取消后不再创建连接', async () => {
  let opened = false;
  const probe = new PushProbe({ token: async () => 'sample', changed() {}, now: () => probeNow }, () => {
    opened = true;
    return new FakeSocket();
  });
  probe.start();
  probe.clear();
  await Promise.resolve();
  assert.equal(opened, false);
});

test('观察期只有首帧不能确认实时，超时自动断开', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const { probe, socket } = await startProbe(context);
  socket.receive({ session_id: 'sample-session' });
  socket.receive({ ret_code: 0 });
  socket.receive({ ret_code: 0 });
  socket.receive({ type: 'QUOTE', symbol: 'SH.600519', data: { last_price: 99, data_time_ms: probeNow } });
  context.mock.timers.tick(12001);
  assert.equal(probe.result.stage, 'done');
  assert.equal(probe.result.subscriptions[0].updated, false);
  assert.equal(probe.result.subscriptions[1].frames, 0);
  assert.equal(socket.readyState, 3);
});

const { QuotePolling } = require('../dist/quote-polling.js');
const fallbackStocks = { 'SH.600519': '行情权限不足', 'SZ.000001': '已订阅' };

test('报价轮询只补查被拒股票，交易时段每四秒一次，休市后不重复请求', () => {
  const poll = new QuotePolling();
  const now = Date.parse('2026-12-16T10:00:00+08:00');
  const calls = [];
  for (let elapsed = 0; elapsed < 60000; elapsed += 2000) {
    const batch = poll.take(fallbackStocks, true, now + elapsed);
    if (batch.length) calls.push(batch);
  }
  assert.equal(calls.length, 15);
  assert.ok(calls.every(batch => batch.length === 1 && batch[0] === 'SH.600519'));
  assert.deepEqual(poll.take(fallbackStocks, false, now + 60000), []);
  poll.sync({});
  assert.deepEqual(poll.take(fallbackStocks, false, now + 61000), ['SH.600519']);
});

test('报价限频兼容 HTTP 429、业务限频和额度服务异常，按服务端指定时间恢复', async () => {
  for (const [status, body, seconds] of [
    [429, {}, 90],
    [200, { ret_code: -11 }, 10],
    [200, { code: -11 }, 0],
    [200, { ret_code: -13 }, 0],
    [200, { error: { code: 'rate_limited' } }, 30],
  ]) {
    const poll = new QuotePolling();
    const symbols = poll.take(fallbackStocks, true, 1000);
    const response = Response.json(body, {
      status,
      headers: seconds ? { 'Retry-After': String(seconds) } : {},
    });
    await assert.rejects(poll.read(response, () => 1500));
    poll.failed(symbols, 1000, 1500);
    const retryAt = 1500 + (seconds || 60) * 1000;
    assert.equal(poll.ready(retryAt - 1), false);
    assert.deepEqual(poll.take(fallbackStocks, true, retryAt - 1), []);
    assert.deepEqual(poll.take(fallbackStocks, true, retryAt), symbols);
  }
});

test('报价网络失败退避一分钟，超出 400 只的股票优先补查', async () => {
  const poll = new QuotePolling();
  const stocks = Object.fromEntries(
    Array.from({ length: 401 }, (_, i) => ['SH.' + (600000 + i), '行情权限不足']),
  );
  const first = poll.take(stocks, true, 1000);
  assert.equal(first.length, 400);
  const second = poll.take(stocks, true, 5000);
  assert.equal(second[0], 'SH.600400');
  poll.failed(second, 5000, 5100);
  assert.deepEqual(poll.take(stocks, true, 65099), ['SH.600399']);
  assert.deepEqual(poll.take(stocks, true, 65100), second.slice().sort());
  const data = { quote_list: [{ code: 'SH.600519', data_time: 10100 }] };
  assert.deepEqual(await poll.read(Response.json({ ret_code: 0, data })), data);
});

test('盘中快照可以计入盈亏，所有股票报价达到收盘时间后才能标记收盘', () => {
  const { dailyProfit } = require('../dist/positions.js');
  const close = Date.parse('2026-12-16T15:00:00+08:00');
  const books = ['SH.600519', 'SZ.000001'].map(symbol => ({
    symbol,
    name: '',
    trades: [
      {
        id: symbol,
        day: '2026-12-15',
        at: at - 86400000,
        quantity: 100,
        fee: 0,
        kind: 'opening',
        price: 110,
      },
    ],
  }));
  const quotes = {
    'SH.600519': price(101, close, { snapshot: true }),
    'SZ.000001': price(98, close - 2000, { symbol: 'SZ.000001', snapshot: true }),
  };
  const first = dailyProfit(books, quotes, close, true);
  assert.equal(first.daily, -100);
  assert.equal(first.closed, false);
  quotes['SZ.000001'].at = close;
  assert.equal(dailyProfit(books, quotes, close, true).closed, true);
  quotes['SH.600519'].prevClose = 0;
  assert.equal(dailyProfit(books, quotes, close, true), null);
});

test('报价状态拒绝旧报价与同时间快照，跨日清空旧走势，移除后忽略推送', () => {
  const { applyQuote } = require('../dist/quote-state.js');
  const symbol = 'SZ.000001';
  const state = { saved: { stocks: [{ symbol }] }, quotes: {}, series: {}, subscriptions: {} };
  const quote = { symbol, at, price: 12 };
  assert.equal(applyQuote(state, quote, true), true);
  assert.equal(applyQuote(state, { ...quote, at: at - 1, price: 11 }, true), false);
  assert.equal(applyQuote(state, { ...quote, price: 11, snapshot: true }, false), false);
  assert.equal(state.quotes[symbol].price, 12);
  const tomorrow = at + 86400000;
  assert.equal(applyQuote(state, { ...quote, price: 13, at: tomorrow }, true), true);
  assert.deepEqual(state.series[symbol], [{ t: tomorrow, p: 13 }]);
  state.saved.stocks = [];
  assert.equal(applyQuote(state, { ...quote, price: 14, at: tomorrow + 10 }, true), false);
});
test('切换会话后旧交易日请求不能覆盖新日历', async () => {
  const { createCalendar } = require('../dist/calendar.js');
  const state = { mode: 'live', connection: { phase: 'connected' }, sessionDate: '', tradingDay: null };
  const requests = [];
  const calendar = createCalendar(
    state,
    { isTradingDay: () => new Promise(resolve => requests.push(resolve)) },
    () => {},
    () => at,
  );
  const old = calendar.loadCalendar();
  calendar.reset();
  const current = calendar.loadCalendar();
  requests[1](true);
  await current;
  requests[0](false);
  await old;
  assert.equal(state.tradingDay, true);
  assert.equal(state.sessionDate, chinaClock(at).date);
});
