import { useState } from 'react';
import type { MenuProps } from 'antd';
import { Button, Dropdown } from 'antd';
import { ChevronDown, ChevronUp, Eye, EyeOff, History, MoreHorizontal, Plus } from 'lucide-react';
import { type ViewState } from '../../../shared/domain';
import { needsFee, type PositionBook, type PositionPrefs, type Trade } from '../../../shared/positions';
import { act, selectStock, show } from '../../store/store';
import { amount, holdingPrice, signedAmount, int, percent, trend } from '../../format';
import './positions.css';
import { type Editor, type Field, selectPortfolio } from './portfolio-model';
import { TradeEditor } from './TradeEditor';
import { TradeHistory } from './TradeHistory';
export function Positions({ state }: { state: ViewState }) {
  const large = state.layout === 'expanded';
  const hidden = state.hidePositions;
  const mask = (value: string) => (hidden ? '••••' : value);
  const { daily, sort } = state.positionPrefs;
  const setPrefs = (prefs: PositionPrefs) => void act({ type: 'position-prefs', mode: state.mode, prefs });
  const [editor, setEditor] = useState<Editor>();
  const [history, setHistory] = useState<string>();
  const { all, rows, summary } = selectPortfolio(state, Date.now());
  const column = (key: Field, label: string) => {
    const active = sort?.key === key;
    const Icon = active && !sort.desc ? ChevronUp : ChevronDown;
    return (
      <th aria-sort={active ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
        <button
          onClick={() =>
            setPrefs({ daily, sort: !active ? { key, desc: true } : sort.desc ? { key, desc: false } : null })
          }
        >
          {label}
          <Icon size={11} />
        </button>
      </th>
    );
  };
  function pnl(value: number | null, pct: number | null) {
    return (
      <span className={hidden ? 'flat' : trend(value)}>
        <b>{mask(signedAmount(value))}</b>
        <small>{mask(percent(pct))}</small>
      </span>
    );
  }
  function remove(book: PositionBook) {
    setHistory(undefined);
    show({
      kind: 'confirm',
      title: '删除持仓和流水',
      description: '删除 ' + book.symbol + ' 的全部持仓和交易记录？如已卖出，请用减仓保留流水。',
      command: { type: 'position', action: 'delete', mode: state.mode, symbol: book.symbol },
    });
  }
  const pending = !hidden && all.some(row => row.book.trades.some(needsFee));
  const edit = (book: PositionBook, trade: Trade) => {
    setEditor({ book, trade, kind: trade.kind });
  };
  const profitKey = daily ? 'daily' : 'floating';
  const hasClosed = all.some(row => row.traded && !row.quantity);
  return (
    <section id="positions-view" aria-label="持仓">
      <div className="position-head">
        <div className="position-tools">
          <span>持仓市值（元）</span>
          <button
            className="icon-button"
            title={hidden ? '显示持仓数据' : '隐藏持仓数据'}
            id="position-eye"
            onClick={() => void act({ type: 'position-privacy', mode: state.mode, hidden: !hidden })}
          >
            {hidden ? <EyeOff size={14} /> : <Eye size={14} />}
          </button>
          <button
            className="icon-button"
            title="交易流水"
            id="position-history"
            onClick={() => setHistory('*')}
          >
            <History size={15} />
            {pending && <i className="fee-dot" title="有交易费用待补" />}
          </button>
          <button
            className="icon-button"
            title="添加持仓"
            id="position-add"
            onClick={() => setEditor({ kind: 'opening' })}
          >
            <Plus size={17} />
          </button>
        </div>
        <div className="position-totals">
          <strong>{mask(amount(summary.value))}</strong>
          <button
            aria-pressed={!large && daily}
            onClick={() => setPrefs({ daily: true, sort: large ? { key: 'daily', desc: true } : null })}
          >
            当日盈亏{pnl(summary.daily, summary.dailyPct)}
          </button>
          <button
            aria-pressed={!large && !daily}
            onClick={() => setPrefs({ daily: false, sort: large ? { key: 'floating', desc: true } : null })}
          >
            持仓盈亏{pnl(summary.floating, summary.returnPct)}
          </button>
        </div>
        {!hidden && large && summary.value != null && summary.value > 0 && (
          <div className="position-weights" aria-label="持仓占比">
            {rows.map((row, index) => (
              <i
                key={row.symbol}
                style={{
                  flex: row.value ?? 0,
                  background: ['#8dbbff', '#62d6aa', '#f6c26b', '#c792ea', '#7fd3f2'][index % 5],
                }}
                title={row.name + ' ' + (((row.value ?? 0) / summary.value!) * 100).toFixed(2) + '%'}
              />
            ))}
          </div>
        )}
        {hasClosed && <small>当日盈亏含已清仓股票</small>}
        {summary.daily == null && <small>部分报价或昨收缺失，当日盈亏暂不可算</small>}
      </div>
      {!rows.length ? (
        <div className="positions-empty">
          <Plus size={22} />
          <b>暂无持仓</b>
          <span>手动记录，自动跟踪行情</span>
          <Button size="small" onClick={() => setEditor({ kind: 'opening' })}>
            添加持仓
          </Button>
        </div>
      ) : (
        <div className="positions-scroll">
          <table className="positions-table">
            <thead>
              <tr>
                {column('name', large ? '股票' : '名称/数量')}
                {large && column('quantity', '股数')}
                {column('price', large ? '现价' : '现价/成本')}
                {large && column('average', '成本价')}
                {large && column('value', '市值/占比')}
                {large && column('daily', '当日盈亏')}
                {large ? column('floating', '持仓盈亏') : column(profitKey, daily ? '当日盈亏' : '持仓盈亏')}
                {large && column('returnPct', '收益率')}
                <th aria-label="操作" />
              </tr>
            </thead>
            <tbody>
              {rows.map(row => {
                const { book, symbol } = row;
                const latest = book.trades[book.trades.length - 1];
                const weight = summary.value && row.value != null ? (row.value / summary.value) * 100 : null;
                const basis = hidden
                  ? undefined
                  : row.opening
                    ? '昨收 ' +
                      amount(row.previous, symbol) +
                      (row.traded ? '，含当日交易' : '，当日盈亏按昨收计算')
                    : '今日买入，按成交价和费用计算';
                const open = () => selectStock(state, symbol, 'positions');
                const menu: MenuProps = {
                  items: [
                    { key: 'buy', label: '加仓' },
                    { key: 'sell', label: '减仓' },
                    {
                      key: 'edit',
                      label: book.trades.length === 1 ? '编辑持仓' : '编辑最近流水',
                      disabled: hidden,
                    },
                    { key: 'history', label: '交易流水' },
                    { type: 'divider' },
                    { key: 'delete', label: '删除持仓', danger: true },
                  ],
                  onClick: ({ key, domEvent }) => {
                    domEvent.stopPropagation();
                    if (key === 'buy' || key === 'sell') setEditor({ book, kind: key });
                    if (key === 'edit') edit(book, latest);
                    if (key === 'history') setHistory(book.symbol);
                    if (key === 'delete') remove(book);
                  },
                };
                return (
                  <Dropdown key={symbol} trigger={['contextMenu']} menu={menu}>
                    <tr data-holding={symbol} onClick={open}>
                      <td>
                        <button title={row.name + ' · ' + symbol}>{row.name}</button>
                        <small className={row.warning ? 'holding-warning' : ''}>
                          {row.warning || (large ? symbol : mask(int.format(row.quantity) + '股'))}
                        </small>
                      </td>
                      {large && <td>{mask(int.format(row.quantity))}</td>}
                      <td>
                        <b>{holdingPrice(row.price)}</b>
                        {!large && <small>{mask(holdingPrice(row.average))}</small>}
                      </td>
                      {large && <td>{mask(holdingPrice(row.average))}</td>}
                      {large && (
                        <td>
                          {mask(amount(row.value))}
                          <small>{mask(weight == null ? '—' : weight.toFixed(2) + '%')}</small>
                          {!hidden && weight != null && <i style={{ width: weight + '%' }} />}
                        </td>
                      )}
                      {large && <td title={basis}>{pnl(row.daily, row.dailyPct)}</td>}
                      <td title={!large && daily ? basis : undefined}>
                        {large ? (
                          <span className={hidden ? '' : trend(row.floating)}>
                            {mask(signedAmount(row.floating))}
                          </span>
                        ) : daily ? (
                          pnl(row.daily, row.dailyPct)
                        ) : (
                          pnl(row.floating, row.returnPct)
                        )}
                      </td>
                      {large && (
                        <td className={hidden ? '' : trend(row.returnPct)}>{mask(percent(row.returnPct))}</td>
                      )}
                      <td onClick={event => event.stopPropagation()}>
                        <Dropdown trigger={['click']} menu={menu} placement="bottomRight">
                          <button aria-label="持仓操作">
                            <MoreHorizontal size={14} />
                          </button>
                        </Dropdown>
                      </td>
                    </tr>
                  </Dropdown>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {editor && <TradeEditor editor={editor} state={state} close={() => setEditor(undefined)} />}
      {history && !editor && (
        <TradeHistory
          history={history}
          all={all}
          hidden={hidden}
          edit={edit}
          remove={remove}
          close={() => setHistory(undefined)}
        />
      )}
    </section>
  );
}
