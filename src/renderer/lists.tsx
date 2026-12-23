import { matchesStock, securityMatches } from './security-search';
import { useEffect, useRef, useState } from 'react';
import { Dropdown, Input, Popover, Radio, Tooltip, type MenuProps, type InputRef } from 'antd';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronsDownUp, ChevronsUpDown, ChevronRight, FolderInput, FolderPlus, MoreHorizontal, Pencil, Plus, Search, Star, Trash2, X } from 'lucide-react';
import { equalWeightChange, nextWatchSort, quoteChangeAmount, quotePermissionDenied, quoteValue, sortWatch } from '../shared/domain';
import type { Group, Stock, ViewState, WatchColumn } from '../shared/domain';
import { act, pin, selectStock, show, update, useUi } from './store';
import { amount, clock, percent, signedAmount, status, trend } from './format';
import { DragList, useRow } from './drag';
import ui from './shell.module.css';

type Props = { state: ViewState; hidden: boolean };
const columns: [WatchColumn,string][] = [['name','名称'],['price','现价'],['delta','涨跌额'],['change','涨跌幅']];
const mutedStates = new Set(['报价未更新', quotePermissionDenied, '行情读取授权不足', '订阅额度不足', '停牌', '连接中断', '不支持此标的']);

function stockMenu(state: ViewState, stock: Stock, group?: Group): MenuProps {
  const { symbol, pinned } = stock;
  return { items: [
    { key: 'add', label: '添加到分组', icon: <FolderPlus size={14}/>, onClick: () => show({ kind: 'move', symbol, from: null }) },
    ...(group ? [{ key: 'move', label: '移动到分组', icon: <FolderInput size={14}/>, onClick: () => show({ kind: 'move', symbol, from: group.id }) }] : []),
    { key: 'pin', label: pinned ? '取消首页关注' : '加入首页自选', icon: <Star size={14}/>, onClick: () => pin(state, symbol) },
    ...(group ? [{ key: 'remove', danger: true, label: '从本组移除', icon: <Trash2 size={14}/>, onClick: () => show({
      kind: 'confirm', title: '移出分组', description: '从「' + group.name + '」移除 ' + (stock.name || symbol) + '？',
      command: { type: 'group-remove-stock', id: group.id, symbol },
    }) }] : []),
  ] };
}

function Price({ price, muted, symbol }: { symbol: string; price?: number; muted?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const previous = useRef(price);
  useEffect(() => {
    const old = previous.current;
    previous.current = price;
    if (muted || old == null || price == null || old === price || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const flash = ref.current?.animate([{ backgroundColor: price > old ? '#ff89922b' : '#69d7ad2b' }, { backgroundColor: 'transparent' }], 430);
    return () => flash?.cancel();
  }, [price, muted]);
  return <span className={ui.price} ref={ref}>{amount(price, symbol)}</span>;
}

// 首页保留股票代码和异常状态，完整的报价来源在详情显示。
function watchStatus(label: string) {
  switch (label) {
    case '快照': return '';
    case '快照未更新': return '报价未更新';
    case '快照 · 停牌': return '停牌';
    default: return label;
  }
}

function WatchRow({ stock, state }: { stock: Stock; state: ViewState }) {
  const { symbol, name } = stock;
  const selected = useUi(s => s.selected === symbol);
  const drag = useRow({ kind: 'watch', id: symbol, label: name || symbol }, state.sorts.watch === 'custom');
  const q = state.quotes[symbol];
  const change = q ? quoteValue(q, 'change') : null;
  const delta = q ? quoteChangeAmount(q) : null;
  const label = watchStatus(status(state, symbol, q));
  const muted = mutedStates.has(label);
  return <Dropdown trigger={['contextMenu']} menu={stockMenu(state, stock)}>
    <tr {...drag} className={selected ? 'selected-stock' : ''} onClick={() => selectStock(state, symbol, 'watch')}>
      <td><button className="watch-select" data-symbol={symbol} title={[name || symbol, label].filter(Boolean).join(' · ')}>
        <span>{name || symbol.slice(3)}</span>
        <small>{muted && state.layout === 'compact' ? <em>{label}</em> : symbol}</small>
      </button></td>
      <td className={'watch-price ' + (muted ? 'quote-muted' : '')}><Price symbol={symbol} price={q?.price} muted={muted}/></td>
      <td className={'watch-delta ' + (muted ? 'quote-muted' : trend(delta))}>{signedAmount(delta, symbol)}</td>
      <td className={'watch-percent ' + (muted ? 'quote-muted' : trend(change))}>{percent(change)}</td>
      <td className="expanded-only quote-time">{q ? clock.format(q.at) : '—'}</td>
      <td title={label} className={'expanded-only quote-status' + (muted ? ' attention' : '')}>{label || '—'}</td>
    </tr>
  </Dropdown>;
}

export function Watch({ state, hidden }: Props) {
  const filter = useUi(s => s.search);
  const field = useRef<InputRef>(null);
  useEffect(() => { if (filter !== null && !hidden) field.current?.focus(); }, [filter !== null, hidden]);
  const mode = state.sorts.watch;
  const rows = sortWatch(state.stocks.filter(s => s.pinned && matchesStock(s, filter ?? '')), state.quotes, mode);
  const suggestions = filter && !hidden ? securityMatches(filter).filter(item =>
    !state.stocks.some(stock => stock.pinned && stock.symbol === item.symbol)).slice(0, 6) : [];
  return <section id="watch-view" hidden={hidden} aria-label="自选列表">
    <div className="panel-head expanded-only"><h2>自选</h2><span>{rows.length} 只</span></div>
    {filter !== null && <div className="search-bar"><Input id="filter" ref={field} prefix={<Search size={13}/>} value={filter}
      placeholder="搜索名称、简拼或代码" onChange={e => update({ search: e.target.value })} onPressEnter={() => field.current?.blur()}
      onKeyDown={e => { if (e.key === 'Escape') update({ search: null }); }}/>
      <button className="icon-button" aria-label="关闭搜索" onClick={() => update({ search: null })}><X size={14}/></button></div>}
    <DragList state={state}><table><thead><tr>{columns.map(([key, label]) => {
      const next = nextWatchSort(mode, key);
      return <th key={key} scope="col" aria-sort={mode.startsWith(key + '-') ? (mode.endsWith('asc') ? 'ascending' : 'descending') : undefined}>
        <button data-watch-sort={key} onClick={() => void act({ type: 'sort-mode', page: 'watch', mode: next })}
          title={next === 'custom' ? '恢复自定义顺序' : '按' + label + (next.endsWith('asc') ? '升序' : '降序')}>
          {label}<span className="sort-caret" aria-hidden="true"/></button></th>;
    })}<th className="expanded-only">行情时间</th><th className="expanded-only">状态</th></tr></thead>
      <tbody id="watch-body">{rows.map(stock => <WatchRow key={stock.symbol} stock={stock} state={state}/>)}</tbody>
    </table></DragList>
    {suggestions.length > 0 && <div className="fund-results">
      {suggestions.slice(0, 5).map(({ symbol, name }) => <button className="text-button" key={symbol} onClick={() => {
        update({ search: null });
        show({ kind: 'stock', symbol });
      }}>＋ {symbol.slice(3)} {name}</button>)}
      {suggestions.length > 5 && <button className="text-button" onClick={() => {
        update({ search: null });
        show({ kind: 'stock', symbol: filter ?? '' });
      }}>更多结果…</button>}
    </div>}
    {!rows.length && !suggestions.length && <div className="empty">{filter ? '没有匹配的自选股' : '点击顶部 ＋ 添加自选'}</div>}
  </section>;
}

function Member({ state, stock, group }: { state: ViewState; stock: Stock; group: Group }) {
  const { symbol, pinned, name } = stock;
  const q = state.quotes[symbol];
  const change = q ? quoteValue(q, 'change') : null;
  const drag = useRow({ kind: 'member', group: group.id, id: symbol, label: name || symbol }, state.sorts.members === 'custom');
  return <Dropdown trigger={['contextMenu']} menu={stockMenu(state, stock, group)}>
    <div {...drag} className="group-row" data-symbol={symbol} onClick={() => selectStock(state, symbol, 'groups', group.id)}>
      <button className={'pin-toggle' + (pinned ? '' : ' unpinned')} aria-label={pinned ? '取消首页关注' : '加入首页自选'}
        onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); pin(state, symbol); }}>
        <Star size={13} fill={pinned ? 'currentColor' : 'none'}/></button>
      <button className="member-name"><span>{name || symbol.slice(3)}</span><small>{symbol}</small></button>
      <span className="member-price" title={status(state, symbol, q)}><Price symbol={symbol} price={q?.price}/></span>
      <span className={'member-change ' + trend(change)}>{percent(change)}</span>
    </div>
  </Dropdown>;
}

function GroupSection({ state, group, avg, stocks }: { state: ViewState; group: Group; avg: number | null; stocks: Map<string, Stock> }) {
  const { id, name, collapsed } = group;
  const drag = useRow({ kind: 'group', id, label: name }, state.sorts.groups === 'custom');
  const menu: MenuProps = { items: [
    { key: 'stock', icon: <Plus size={14}/>, label: '添加股票', onClick: () => show({ kind: 'stock', group }) },
    { key: 'rename', icon: <Pencil size={14}/>, label: '重命名', onClick: () => show({ kind: 'group', group }) },
    { key: 'delete', danger: true, icon: <Trash2 size={14}/>, label: '删除分组', onClick: () => show({
      kind: 'confirm', title: '删除分组', description: '删除「' + name + '」？首页自选、其他分组和持仓将保留。', command: { type: 'group-delete', id },
    }) },
  ] };
  const [keepMembers, setKeepMembers] = useState(!collapsed);
  useEffect(() => {
    if (!collapsed) { setKeepMembers(true); return; }
    const timer = setTimeout(() => setKeepMembers(false), 160);
    return () => clearTimeout(timer);
  }, [collapsed]);
  const rows = (collapsed && !keepMembers ? [] : group.symbols).map(s => stocks.get(s)).filter((s): s is Stock => !!s);
  const ordered = sortWatch(rows, state.quotes, state.sorts.members);
  return <section className={'group-item' + (collapsed ? '' : ' open')}>
    <Dropdown menu={menu} trigger={['contextMenu']}>
      <div className={ui.groupTitle} {...drag}>
        <button className="group-head" data-group-head={id} aria-expanded={!collapsed}
          onClick={() => void act({ type: 'group-collapsed', id, collapsed: !collapsed })}>
          <ChevronRight className={ui.chevron} size={14}/><span className="group-name">{name}</span><span className="group-count">{group.symbols.length}</span>
          <span className={'group-change ' + trend(avg)} title="成员等权平均涨跌幅">{percent(avg)}</span>
        </button>
        <Dropdown menu={menu} trigger={['click']} placement="bottomRight">
          <button className={ui.more} onPointerDown={e => e.stopPropagation()} aria-label={name + ' 操作'}><MoreHorizontal size={15}/></button>
        </Dropdown>
      </div>
    </Dropdown>
    <div className={ui.members} inert={collapsed}><div>
      {ordered.map(stock => <Member key={stock.symbol} state={state} group={group} stock={stock}/>)}
      <div className="group-add-row"><button className="text-button" onClick={() => show({ kind: 'stock', group })}><Plus size={13}/>添加股票</button></div>
    </div></div>
  </section>;
}

export function Groups({ state, hidden }: Props) {
  const [sorting, setSorting] = useState(false);
  useEffect(() => { if (hidden) setSorting(false); }, [hidden]);
  const anyOpen = state.groups.some(g => !g.collapsed);
  const stocks = new Map(state.stocks.map(s => [s.symbol, s]));
  const groups = state.groups.map(group => ({ group, avg: equalWeightChange(group.symbols, state.quotes) }));
  const mode = state.sorts.groups;
  if (mode !== 'custom') groups.sort((a, b) => a.avg == null ? (b.avg == null ? 0 : 1) : b.avg == null ? -1 :
    (a.avg - b.avg) * (mode === 'change-asc' ? 1 : -1));
  const options = <div className={ui.sorts}>{(['groups','members'] as const).map(page =>
    <div key={page}><strong>{page === 'groups' ? '分组平均涨跌幅' : '组内股票涨跌幅'}</strong>
      <Radio.Group value={state.sorts[page]} onChange={e => void act({ type: 'sort-mode', page, mode: e.target.value })}>
        <Radio.Button value="custom">自定义</Radio.Button><Radio.Button value="change-desc"><ArrowDown size={12}/>降序</Radio.Button>
        <Radio.Button value="change-asc"><ArrowUp size={12}/>升序</Radio.Button>
      </Radio.Group></div>)}</div>;
  return <section id="groups-view" hidden={hidden} aria-label="股票分组">
    <div className="panel-head expanded-only"><h2>分组</h2><span>{groups.length} 组</span></div>
    <div className="groups-toolbar">
      <button id="collapse-groups" className="text-button" disabled={!groups.length} onClick={() => void act({ type: 'groups-collapse', collapsed: anyOpen })}>
        {anyOpen ? <ChevronsDownUp size={14}/> : <ChevronsUpDown size={14}/>}{anyOpen ? '全部折叠' : '全部展开'}</button>
      <Popover trigger="click" content={options} placement="bottom" open={sorting} onOpenChange={setSorting}>
        <button id="group-sort-toggle" className="text-button" aria-expanded={sorting}><ArrowUpDown size={13}/>排序</button>
      </Popover>
      <Tooltip title="新建分组"><button id="new-group" className="text-button" onClick={() => show({ kind: 'group' })}><FolderPlus size={14}/>新建分组</button></Tooltip>
    </div>
    <DragList state={state}><div id="group-list">{groups.map(({ group, avg }) =>
      <GroupSection key={group.id} state={state} group={group} avg={avg} stocks={stocks}/>)}</div></DragList>
    {!groups.length && <div className="empty">新建分组，整理你的股票池</div>}
  </section>;
}
