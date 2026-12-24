import { matchesStock, securityMatches } from '@/renderer/security-search';
import { useEffect, useRef } from 'react';
import { Dropdown, Input, type InputRef } from 'antd';
import { Search, X } from 'lucide-react';
import { nextWatchSort, quoteChangeAmount, quoteValue, sortWatch } from '@/shared/domain';
import type { Stock, ViewState, WatchColumn } from '@/shared/domain';
import { act, selectStock, show, update, useUi } from '@/renderer/store/store';
import { clock, percent, signedAmount, status, trend } from '@/renderer/format';
import { DragList, useRow } from '@/renderer/components/drag';
import { stockMenu, Price, watchStatus, mutedStates, type Props } from '@/renderer/components/stock-row';
const columns: [WatchColumn, string][] = [
  ['name', '名称'],
  ['price', '现价'],
  ['delta', '涨跌额'],
  ['change', '涨跌幅'],
];
function WatchRow({ stock, state }: { stock: Stock; state: ViewState }) {
  const { symbol, name } = stock;
  const selected = useUi(s => s.selected === symbol);
  const drag = useRow({ kind: 'watch', id: symbol, label: name || symbol }, state.sorts.watch === 'custom');
  const q = state.quotes[symbol];
  const change = q ? quoteValue(q, 'change') : null;
  const delta = q ? quoteChangeAmount(q) : null;
  const label = watchStatus(status(state, symbol, q));
  const muted = mutedStates.has(label);
  return (
    <Dropdown trigger={['contextMenu']} menu={stockMenu(state, stock)}>
      <tr
        {...drag}
        className={selected ? 'selected-stock' : ''}
        onClick={() => selectStock(state, symbol, 'watch')}
      >
        <td>
          <button
            className="watch-select"
            data-symbol={symbol}
            title={[name || symbol, label].filter(Boolean).join(' · ')}
          >
            <span>{name || symbol.slice(3)}</span>
            <small>{muted && state.layout === 'compact' ? <em>{label}</em> : symbol}</small>
          </button>
        </td>
        <td className={'watch-price ' + (muted ? 'quote-muted' : '')}>
          <Price symbol={symbol} price={q?.price} muted={muted} />
        </td>
        <td className={'watch-delta ' + (muted ? 'quote-muted' : trend(delta))}>
          {signedAmount(delta, symbol)}
        </td>
        <td className={'watch-percent ' + (muted ? 'quote-muted' : trend(change))}>{percent(change)}</td>
        <td className="expanded-only quote-time">{q ? clock.format(q.at) : '—'}</td>
        <td title={label} className={'expanded-only quote-status' + (muted ? ' attention' : '')}>
          {label || '—'}
        </td>
      </tr>
    </Dropdown>
  );
}

export function Watch({ state, hidden }: Props) {
  const filter = useUi(s => s.search);
  const field = useRef<InputRef>(null);
  const searching = filter !== null;
  useEffect(() => {
    if (searching && !hidden) field.current?.focus();
  }, [searching, hidden]);
  const mode = state.sorts.watch;
  const rows = sortWatch(
    state.stocks.filter(s => s.pinned && matchesStock(s, filter ?? '')),
    state.quotes,
    mode,
  );
  const suggestions =
    filter && !hidden
      ? securityMatches(filter)
          .filter(item => !state.stocks.some(stock => stock.pinned && stock.symbol === item.symbol))
          .slice(0, 6)
      : [];
  return (
    <section id="watch-view" hidden={hidden} aria-label="自选列表">
      <div className="panel-head expanded-only">
        <h2>自选</h2>
        <span>{rows.length} 只</span>
      </div>
      {filter !== null && (
        <div className="search-bar">
          <Input
            id="filter"
            ref={field}
            prefix={<Search size={13} />}
            value={filter}
            placeholder="搜索名称、简拼或代码"
            onChange={e => update({ search: e.target.value })}
            onPressEnter={() => field.current?.blur()}
            onKeyDown={e => {
              if (e.key === 'Escape') update({ search: null });
            }}
          />
          <button className="icon-button" aria-label="关闭搜索" onClick={() => update({ search: null })}>
            <X size={14} />
          </button>
        </div>
      )}
      <DragList state={state}>
        <table>
          <thead>
            <tr>
              {columns.map(([key, label]) => {
                const next = nextWatchSort(mode, key);
                return (
                  <th
                    key={key}
                    scope="col"
                    aria-sort={
                      mode.startsWith(key + '-')
                        ? mode.endsWith('asc')
                          ? 'ascending'
                          : 'descending'
                        : undefined
                    }
                  >
                    <button
                      data-watch-sort={key}
                      onClick={() => void act({ type: 'sort-mode', page: 'watch', mode: next })}
                      title={
                        next === 'custom'
                          ? '恢复自定义顺序'
                          : '按' + label + (next.endsWith('asc') ? '升序' : '降序')
                      }
                    >
                      {label}
                      <span className="sort-caret" aria-hidden="true" />
                    </button>
                  </th>
                );
              })}
              <th className="expanded-only">行情时间</th>
              <th className="expanded-only">状态</th>
            </tr>
          </thead>
          <tbody id="watch-body">
            {rows.map(stock => (
              <WatchRow key={stock.symbol} stock={stock} state={state} />
            ))}
          </tbody>
        </table>
      </DragList>
      {suggestions.length > 0 && (
        <div className="fund-results">
          {suggestions.slice(0, 5).map(({ symbol, name }) => (
            <button
              className="text-button"
              key={symbol}
              onClick={() => {
                update({ search: null });
                show({ kind: 'stock', symbol });
              }}
            >
              ＋ {symbol.slice(3)} {name}
            </button>
          ))}
          {suggestions.length > 5 && (
            <button
              className="text-button"
              onClick={() => {
                update({ search: null });
                show({ kind: 'stock', symbol: filter ?? '' });
              }}
            >
              更多结果…
            </button>
          )}
        </div>
      )}
      {!rows.length && !suggestions.length && (
        <div className="empty">{filter ? '没有匹配的自选股' : '点击顶部 ＋ 添加自选'}</div>
      )}
    </section>
  );
}
