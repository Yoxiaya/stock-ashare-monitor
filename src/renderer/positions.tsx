import { resolveSecurity, securityName } from './security-search';
import { SecurityInput } from './security-input';
import { useState } from 'react';
import type { MenuProps } from 'antd';
import { Button, Dropdown, Input, InputNumber, Modal, Segmented } from 'antd';
import { ChevronDown, ChevronUp, Eye, EyeOff, History, MoreHorizontal, Plus } from 'lucide-react';
import { chinaClock, staleAfter, type ViewState } from '../shared/domain';
import { needsFee, roundTrips, canChangeEntry, quantityOf, positionValue, summarizePositions, type PositionBook, type PositionPrefs, type PositionValue, type Trade, type TradeKind } from '../shared/positions';
import { act, notify, run, selectStock, show } from './store';
import { amount, clock, holdingPrice, signedAmount, int, minuteClock, percent, trend } from './format';
import ui from './shell.module.css';
import './positions.css';

const kinds = { opening: '已有持仓', buy: '买入', sell: '卖出' };
type Editor = { book?: PositionBook; trade?: Trade; kind: TradeKind };
type Field = NonNullable<PositionPrefs['sort']>['key'];
type Row = PositionValue & { book: PositionBook; name: string; warning: string };

function TradeEditor({ state, editor, close }: { state: ViewState; editor: Editor; close: () => void }) {
  const { trade, book } = editor;
  const [kind, setKind] = useState(editor.kind);
  const [customName, setCustomName] = useState('');
  const [symbol, setSymbol] = useState(book?.symbol ?? '');
  const chooseEntry = !book || (trade && canChangeEntry(book, trade.id));
  const buyLabel = trade && trade.day !== chinaClock(Date.now()).date ? '录入日买入' : '今日买入';
  const available = book && !trade ? quantityOf(book) : 0;
  const [quantity, setQuantity] = useState<number | null>(trade?.quantity ?? null);
  const [price, setPrice] = useState<number | null>(trade?.price ?? null);
  const [fee, setFee] = useState<number | null>(trade && !needsFee(trade) ? trade.fee : null);
  const [time, setTime] = useState(trade && trade.kind !== 'opening' ? minuteClock.format(trade.at) : '');
  const separateFee = kind !== 'opening' || !!fee;
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  let code = '';
  try { code = resolveSecurity(symbol); } catch { /* 输入过程中允许不完整的代码 */ }
  const stock = state.stocks.find(s => s.symbol === code);
  const quote = state.quotes[code];
  const name = stock?.name || book?.name || customName.trim() || securityName(code);
  const title = trade ? '编辑' + kinds[kind] : !book ? '添加持仓' : kind === 'sell' ? '减仓' : '加仓';
  async function save() {
    if (busy) return;
    if (!code) { setError('请选择股票或 ETF，或输入沪深代码。'); return; }
    if (!quantity || !price) { setError('请填写数量和价格。'); return; }
    setBusy(true);
    const message = await run({
      type: 'position', mode: state.mode, action: 'record', symbol: code, name, editId: trade?.id,
      executionTime: kind === 'opening' ? undefined : time || undefined,
      trade: { kind, quantity, price, fee: fee ?? 0, feePending: kind !== 'opening' && fee == null },
    });
    setBusy(false);
    if (message) { setError(message); return; }
    close();
    notify('持仓已保存');
  }
  return <Modal open centered width={324} className={ui.dialog} title={title} footer={null}
    onCancel={close} maskClosable={!busy} closable={!busy} keyboard={!busy}>
    <form className="trade-editor" onSubmit={e => { e.preventDefault(); void save(); }}>
      {chooseEntry && <Segmented block options={[{ label: '已有持仓', value: 'opening' }, { label: buyLabel, value: 'buy' }]}
        value={kind} onChange={value => {
          if (kind === 'opening' && !fee) setFee(null);
          setKind(value as TradeKind);
        }}/>}
      {!book && <SecurityInput id="position-symbol" stocks={state.stocks}
        value={symbol} onChange={value => { setSymbol(value); setCustomName(''); }}/>}
      {!book && code && !stock?.name && !securityName(code) && <Input aria-label="股票名称" placeholder="名称（可选，实盘自动获取）" maxLength={40}
        value={customName} onChange={e => setCustomName(e.target.value)}/>}
      <div className="trade-symbol"><b>{name || code || '输入代码后匹配名称'}</b>{name && ' ' + code}
        {quote && <span>现价 {amount(quote.price, quote.symbol)}</span>}</div>
      {kind === 'sell' && !trade && !state.hidePositions && <div className="trade-balance">
        持有 {int.format(available)} 股<button type="button" onClick={() => setQuantity(available)}>全部减仓</button>
      </div>}
      <label>{kind === 'opening' ? '持仓' : kinds[kind]}数量（股）
        <InputNumber id="position-quantity" controls={false} min={1} max={1000000000} placeholder="请输入股数"
          value={quantity} onChange={setQuantity}/></label>
      <label>{kind === 'opening' ? separateFee ? '不含费均价' : '平均成本价' : '成交价'}（元）
        <InputNumber id="position-price" controls={false} min={0.0001} precision={4} placeholder="每股价格"
          value={price} onChange={setPrice}/></label>
      {kind !== 'opening' && <label>成交时间（北京时间，默认当前）
        <Input id="position-time" type="time" value={time} onChange={e => setTime(e.target.value)}/></label>}
      {separateFee && <label>交易费用（元，可次日补填）
        <InputNumber id="position-fee" controls={false} min={0} precision={2} placeholder="留空待补，免手续费填 0" value={fee} onChange={setFee}/></label>}
      <small>{trade && trade.day + ' · '}{kind === 'opening'
        ? separateFee ? '按昨收算当日盈亏，费用另计。' : '开盘前已持有，按昨收算当日盈亏。成本价需含费用。'
        : kind === 'buy' ? '按成交价和费用算买入当天的盈亏。' : '按卖出净额计算，仅记账。'}</small>
      {error && <p role="alert">{error}</p>}
      <Button id="position-save" type="primary" htmlType="submit" block loading={busy}>保存</Button>
    </form>
  </Modal>;
}

export function Positions({ state }: { state: ViewState }) {
  const large = state.layout === 'expanded';
  const hidden = state.hidePositions;
  const mask = (value: string) => hidden ? '••••' : value;
  const { daily, sort } = state.positionPrefs;
  const setPrefs = (prefs: PositionPrefs) => void act({ type: 'position-prefs', mode: state.mode, prefs });
  const [editor, setEditor] = useState<Editor>();
  const [history, setHistory] = useState<string>();
  const now = Date.now();
  const day = chinaClock(now).date;
  const all: Row[] = state.positions.map(book => {
    const q = state.quotes[book.symbol];
    const name = state.stocks.find(stock => stock.symbol === book.symbol)?.name || book.name || book.symbol.slice(3);
    const warning = !q ? '暂无报价' : q.suspended ? '停牌' : state.mode === 'live' && state.connection.phase !== 'connected'
      ? '已断开' : state.activeSession && now - q.at > staleAfter ? '报价未更新' : '';
    return { book, name, warning, ...positionValue(book, q, day) };
  });
  const summary = summarizePositions(all);
  const rows = all.filter(row => row.quantity > 0);
  if (sort) rows.sort((a, b) => {
    const x = a[sort.key], y = b[sort.key];
    if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
    const diff = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'zh-CN');
    return sort.desc ? -diff : diff;
  });
  const column = (key: Field, label: string) => {
    const active = sort?.key === key;
    const Icon = active && !sort.desc ? ChevronUp : ChevronDown;
    return <th aria-sort={active ? sort.desc ? 'descending' : 'ascending' : 'none'}>
      <button onClick={() => setPrefs({ daily, sort: !active ? { key, desc: true } : sort.desc ? { key, desc: false } : null })}>
        {label}<Icon size={11}/></button></th>;
  };
  function pnl(value: number | null, pct: number | null) {
    return <span className={hidden ? 'flat' : trend(value)}>
      <b>{mask(signedAmount(value))}</b><small>{mask(percent(pct))}</small>
    </span>;
  }
  function remove(book: PositionBook) {
    setHistory(undefined);
    show({ kind: 'confirm', title: '删除持仓和流水', description: '删除 ' + book.symbol + ' 的全部持仓和交易记录？如已卖出，请用减仓保留流水。',
      command: { type: 'position', action: 'delete', mode: state.mode, symbol: book.symbol } });
  }
  const records = !history ? [] : all.filter(row => history === '*' || row.symbol === history)
    .flatMap(row => row.book.trades.map(trade => ({ row, trade }))).sort((a, b) =>
      b.trade.day.localeCompare(a.trade.day) || Number(a.trade.kind === 'opening') - Number(b.trade.kind === 'opening') ||
      b.trade.at - a.trade.at);
  const grouped = new Map<string, typeof records>();
  for (const record of records) {
    const list = grouped.get(record.trade.day) ?? [];
    list.push(record);
    grouped.set(record.trade.day, list);
  }
  const trips = history ? all.filter(row => history === '*' || row.symbol === history)
    .map(row => ({ name: row.name, symbol: row.symbol, days: roundTrips(row.book) })) : [];
  const pending = !hidden && all.some(row => row.book.trades.some(needsFee));
  const edit = (book: PositionBook, trade: Trade) => {
    setEditor({ book, trade, kind: trade.kind });
  };
  const profitKey = daily ? 'daily' : 'floating';
  const hasClosed = all.some(row => row.traded && !row.quantity);
  return <section id="positions-view" aria-label="持仓">
    <div className="position-head">
      <div className="position-tools">
        <span>持仓市值（元）</span>
        <button className="icon-button" title={hidden ? '显示持仓数据' : '隐藏持仓数据'} id="position-eye"
          onClick={() => void act({ type: 'position-privacy', mode: state.mode, hidden: !hidden })}>
          {hidden ? <EyeOff size={14}/> : <Eye size={14}/>}</button>
        <button className="icon-button" title="交易流水" id="position-history" onClick={() => setHistory('*')}><History size={15}/>{pending && <i className="fee-dot" title="有交易费用待补"/>}</button>
        <button className="icon-button" title="添加持仓" id="position-add" onClick={() => setEditor({ kind: 'opening' })}><Plus size={17}/></button>
      </div>
      <div className="position-totals">
        <strong>{mask(amount(summary.value))}</strong>
        <button aria-pressed={!large && daily} onClick={() => setPrefs({ daily: true, sort: large ? { key: 'daily', desc: true } : null })}>
          当日盈亏{pnl(summary.daily, summary.dailyPct)}</button>
        <button aria-pressed={!large && !daily} onClick={() => setPrefs({ daily: false, sort: large ? { key: 'floating', desc: true } : null })}>
          持仓盈亏{pnl(summary.floating, summary.returnPct)}</button>
      </div>
      {!hidden && large && summary.value != null && summary.value > 0 && <div className="position-weights" aria-label="持仓占比">
        {rows.map((row, index) => <i key={row.symbol} style={{ flex: row.value ?? 0, background: ['#8dbbff', '#62d6aa', '#f6c26b', '#c792ea', '#7fd3f2'][index % 5] }}
          title={row.name + ' ' + ((row.value ?? 0) / summary.value! * 100).toFixed(2) + '%'}/>)}
      </div>}
      {hasClosed && <small>当日盈亏含已清仓股票</small>}
      {summary.daily == null && <small>部分报价或昨收缺失，当日盈亏暂不可算</small>}
    </div>
    {!rows.length ? <div className="positions-empty">
      <Plus size={22}/>
      <b>暂无持仓</b>
      <span>手动记录，自动跟踪行情</span>
      <Button size="small" onClick={() => setEditor({ kind: 'opening' })}>添加持仓</Button>
    </div> : <div className="positions-scroll"><table className="positions-table">
      <thead><tr>
        {column('name', large ? '股票' : '名称/数量')}
        {large && column('quantity', '股数')}
        {column('price', large ? '现价' : '现价/成本')}
        {large && column('average', '成本价')}
        {large && column('value', '市值/占比')}
        {large && column('daily', '当日盈亏')}
        {large ? column('floating', '持仓盈亏') : column(profitKey, daily ? '当日盈亏' : '持仓盈亏')}
        {large && column('returnPct', '收益率')}
        <th aria-label="操作"/>
      </tr></thead>
      <tbody>{rows.map(row => {
        const { book, symbol } = row;
        const latest = book.trades[book.trades.length - 1];
        const weight = summary.value && row.value != null ? row.value / summary.value * 100 : null;
        const basis = hidden ? undefined : row.opening
          ? '昨收 ' + amount(row.previous, symbol) + (row.traded ? '，含当日交易' : '，当日盈亏按昨收计算')
          : '今日买入，按成交价和费用计算';
        const open = () => selectStock(state, symbol, 'positions');
        const menu: MenuProps = {
          items: [{ key: 'buy', label: '加仓' }, { key: 'sell', label: '减仓' },
            { key: 'edit', label: book.trades.length === 1 ? '编辑持仓' : '编辑最近流水', disabled: hidden },
            { key: 'history', label: '交易流水' }, { type: 'divider' },
            { key: 'delete', label: '删除持仓', danger: true }],
          onClick: ({ key, domEvent }) => {
            domEvent.stopPropagation();
            if (key === 'buy' || key === 'sell') setEditor({ book, kind: key });
            if (key === 'edit') edit(book, latest);
            if (key === 'history') setHistory(book.symbol);
            if (key === 'delete') remove(book);
          },
        };
        return <Dropdown key={symbol} trigger={['contextMenu']} menu={menu}>
          <tr data-holding={symbol} onClick={open}>
            <td>
              <button title={row.name + ' · ' + symbol}>{row.name}</button>
              <small className={row.warning ? 'holding-warning' : ''}>{row.warning || (large ? symbol : mask(int.format(row.quantity) + '股'))}</small>
            </td>
            {large && <td>{mask(int.format(row.quantity))}</td>}
            <td><b>{holdingPrice(row.price)}</b>{!large && <small>{mask(holdingPrice(row.average))}</small>}</td>
            {large && <td>{mask(holdingPrice(row.average))}</td>}
            {large && <td>{mask(amount(row.value))}<small>{mask(weight == null ? '—' : weight.toFixed(2) + '%')}</small>
              {!hidden && weight != null && <i style={{ width: weight + '%' }}/>}</td>}
            {large && <td title={basis}>{pnl(row.daily, row.dailyPct)}</td>}
            <td title={!large && daily ? basis : undefined}>{large ? <span className={hidden ? '' : trend(row.floating)}>{mask(signedAmount(row.floating))}</span>
              : daily ? pnl(row.daily, row.dailyPct) : pnl(row.floating, row.returnPct)}</td>
            {large && <td className={hidden ? '' : trend(row.returnPct)}>{mask(percent(row.returnPct))}</td>}
            <td onClick={event => event.stopPropagation()}>
              <Dropdown trigger={['click']} menu={menu} placement="bottomRight">
                <button aria-label="持仓操作"><MoreHorizontal size={14}/></button>
              </Dropdown>
            </td>
          </tr>
        </Dropdown>;
      })}</tbody>
    </table></div>}
    {editor && <TradeEditor editor={editor} state={state} close={() => setEditor(undefined)}/>}
    {history && !editor && <Modal open centered width={390} title="交易流水" className={ui.dialog} footer={null} onCancel={() => setHistory(undefined)}>
      {hidden ? <p>请先显示持仓数据，再查看流水。</p> : !records.length ? <p>暂无交易流水</p> :
        Array.from(grouped, ([date, list]) => {
          const results = trips.flatMap(({ name, symbol, days }) => {
            const result = days.get(date);
            return result ? [{ name, symbol, ...result }] : [];
          });
          const net = results.reduce((sum, r) => sum + r.net, 0);
          return <section key={date} className="ledger-day">
            <div className="ledger-heading"><b>{date}</b><small>{list.length} 笔</small></div>
            {results.length > 0 && <details className="trade-profit">
              <summary>做 T {results.some(r => r.pending) ? '预估' : '净盈亏'} <b className={trend(net)}>{signedAmount(net)}</b></summary>
              {results.map(r => <div key={r.symbol}>
                <b>{r.name} · {r.quantity} 股</b> <span className={trend(r.net)}>{signedAmount(r.net)}</span>
                <div>价差收益 {amount(r.gross)} · 费用 {amount(r.fees)}{r.pending && '（待补）'}</div>
              </div>)}
              <small>同股同日按成交先后配对，费用按股数分摊。结果已包含在当日盈亏中。</small>
            </details>}
            {list.map(({ row, trade }) => <div className="position-record" key={trade.id}>
              <small>{trade.kind === 'opening' ? '期初' : clock.format(trade.at)} · {row.symbol}</small>
              <b>{row.name} · {kinds[trade.kind]}</b>
              <span>{trade.quantity} 股 × {trade.price} 元</span>
              {needsFee(trade) ? <span className="fee-note"><i className="fee-dot"/>费用待补</span>
                : (trade.kind !== 'opening' || trade.fee > 0) && <small>费用 {amount(trade.fee)} 元</small>}
              <button onClick={() => edit(row.book, trade)}>编辑</button>
            </div>)}
          </section>;
        })}
      {!hidden && all.filter(row => !row.quantity && (history === '*' || row.symbol === history)).map(row =>
        <Button key={row.symbol} type="text" danger size="small" onClick={() => remove(row.book)}>删除 {row.name} 的清仓流水</Button>)}
    </Modal>}
  </section>;
}
