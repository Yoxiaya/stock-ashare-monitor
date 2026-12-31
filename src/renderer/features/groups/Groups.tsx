import { useEffect, useState } from 'react';
import { Dropdown, Popover, Radio, Tooltip, type MenuProps } from 'antd';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronsDownUp,
  ChevronsUpDown,
  ChevronRight,
  FolderPlus,
  ChartLine,
  MoreHorizontal,
  Pencil,
  Plus,
  Star,
  Trash2,
} from 'lucide-react';
import { equalWeightChange, quoteValue, sortWatch } from '@/shared/domain';
import type { Group, Stock, ViewState } from '@/shared/domain';
import { act, pin, selectStock, show, update } from '@/renderer/store/store';
import { percent, status, trend } from '@/renderer/format';
import { DragList, useRow } from '@/renderer/components/drag';
import ui from '@/renderer/app/shell.module.css';
import { stockMenu, Price, type Props } from '@/renderer/components/stock-row';
function Member({ state, stock, group }: { state: ViewState; stock: Stock; group: Group }) {
  const { symbol, pinned, name } = stock;
  const q = state.quotes[symbol];
  const change = q ? quoteValue(q, 'change') : null;
  const drag = useRow(
    { kind: 'member', group: group.id, id: symbol, label: name || symbol },
    state.sorts.members === 'custom',
  );
  return (
    <Dropdown trigger={['contextMenu']} menu={stockMenu(state, stock, group)}>
      <div
        {...drag}
        className="group-row"
        data-symbol={symbol}
        onClick={() => selectStock(state, symbol, 'groups', group.id)}
      >
        <button
          className={'pin-toggle' + (pinned ? '' : ' unpinned')}
          aria-label={pinned ? '取消首页关注' : '加入首页自选'}
          onPointerDown={e => e.stopPropagation()}
          onClick={e => {
            e.stopPropagation();
            pin(state, symbol);
          }}
        >
          <Star size={13} fill={pinned ? 'currentColor' : 'none'} />
        </button>
        <button className="member-name">
          <span>{name || symbol.slice(3)}</span>
          <small>{symbol}</small>
        </button>
        <span className="member-price" title={status(state, symbol, q)}>
          <Price symbol={symbol} price={q?.price} />
        </span>
        <span className={'member-change ' + trend(change)}>{percent(change)}</span>
      </div>
    </Dropdown>
  );
}

function GroupSection({
  state,
  group,
  avg,
  stocks,
}: {
  state: ViewState;
  group: Group;
  avg: number | null;
  stocks: Map<string, Stock>;
}) {
  const { id, name, collapsed } = group;
  const drag = useRow({ kind: 'group', id, label: name }, state.sorts.groups === 'custom');
  const menu: MenuProps = {
    items: [
      {
        key: 'trend',
        icon: <ChartLine size={14} />,
        label: '分组走势',
        disabled: !group.symbols.length,
        onClick: () => update({ view: 'trend', originGroup: id }),
      },
      {
        key: 'stock',
        icon: <Plus size={14} />,
        label: '添加股票',
        onClick: () => show({ kind: 'stock', group }),
      },
      {
        key: 'rename',
        icon: <Pencil size={14} />,
        label: '重命名',
        onClick: () => show({ kind: 'group', group }),
      },
      {
        key: 'delete',
        danger: true,
        icon: <Trash2 size={14} />,
        label: '删除分组',
        onClick: () =>
          show({
            kind: 'confirm',
            title: '删除分组',
            description: '删除「' + name + '」？首页自选、其他分组和持仓将保留。',
            command: { type: 'group-delete', id },
          }),
      },
    ],
  };
  const [keepMembers, setKeepMembers] = useState(!collapsed);
  useEffect(() => {
    if (!collapsed) {
      setKeepMembers(true);
      return;
    }
    const timer = setTimeout(() => setKeepMembers(false), 160);
    return () => clearTimeout(timer);
  }, [collapsed]);
  const rows = (collapsed && !keepMembers ? [] : group.symbols)
    .map(s => stocks.get(s))
    .filter((s): s is Stock => !!s);
  const ordered = sortWatch(rows, state.quotes, state.sorts.members);
  return (
    <section className={'group-item' + (collapsed ? '' : ' open')}>
      <Dropdown menu={menu} trigger={['contextMenu']}>
        <div className={ui.groupTitle} {...drag}>
          <button
            className="group-head"
            data-group-head={id}
            aria-expanded={!collapsed}
            onClick={() => void act({ type: 'group-collapsed', id, collapsed: !collapsed })}
          >
            <ChevronRight className={ui.chevron} size={14} />
            <span className="group-name">{name}</span>
            <span className="group-count">{group.symbols.length}</span>
            <span className={'group-change ' + trend(avg)} title="成员等权平均涨跌幅">
              {percent(avg)}
            </span>
          </button>
          <Dropdown menu={menu} trigger={['click']} placement="bottomRight">
            <button className={ui.more} onPointerDown={e => e.stopPropagation()} aria-label={name + ' 操作'}>
              <MoreHorizontal size={15} />
            </button>
          </Dropdown>
        </div>
      </Dropdown>
      <div className={ui.members} inert={collapsed}>
        <div>
          {ordered.map(stock => (
            <Member key={stock.symbol} state={state} group={group} stock={stock} />
          ))}
          <div className="group-add-row">
            <button className="text-button" onClick={() => show({ kind: 'stock', group })}>
              <Plus size={13} />
              添加股票
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

export function Groups({ state, hidden }: Props) {
  const [sorting, setSorting] = useState(false);
  useEffect(() => {
    if (hidden) setSorting(false);
  }, [hidden]);
  const anyOpen = state.groups.some(g => !g.collapsed);
  const stocks = new Map(state.stocks.map(s => [s.symbol, s]));
  const groups = state.groups.map(group => ({ group, avg: equalWeightChange(group.symbols, state.quotes) }));
  const mode = state.sorts.groups;
  if (mode !== 'custom')
    groups.sort((a, b) =>
      a.avg == null
        ? b.avg == null
          ? 0
          : 1
        : b.avg == null
          ? -1
          : (a.avg - b.avg) * (mode === 'change-asc' ? 1 : -1),
    );
  const options = (
    <div className={ui.sorts}>
      {(['groups', 'members'] as const).map(page => (
        <div key={page}>
          <strong>{page === 'groups' ? '分组平均涨跌幅' : '组内股票涨跌幅'}</strong>
          <Radio.Group
            value={state.sorts[page]}
            onChange={e => void act({ type: 'sort-mode', page, mode: e.target.value })}
          >
            <Radio.Button value="custom">自定义</Radio.Button>
            <Radio.Button value="change-desc">
              <ArrowDown size={12} />
              降序
            </Radio.Button>
            <Radio.Button value="change-asc">
              <ArrowUp size={12} />
              升序
            </Radio.Button>
          </Radio.Group>
        </div>
      ))}
    </div>
  );
  return (
    <section id="groups-view" hidden={hidden} aria-label="股票分组">
      <div className="panel-head expanded-only">
        <h2>分组</h2>
        <span>{groups.length} 组</span>
      </div>
      <div className="groups-toolbar">
        <button
          id="collapse-groups"
          className="text-button"
          disabled={!groups.length}
          onClick={() => void act({ type: 'groups-collapse', collapsed: anyOpen })}
        >
          {anyOpen ? <ChevronsDownUp size={14} /> : <ChevronsUpDown size={14} />}
          {anyOpen ? '全部折叠' : '全部展开'}
        </button>
        <Popover
          trigger="click"
          content={options}
          placement="bottom"
          open={sorting}
          onOpenChange={setSorting}
        >
          <button id="group-sort-toggle" className="text-button" aria-expanded={sorting}>
            <ArrowUpDown size={13} />
            排序
          </button>
        </Popover>
        <Tooltip title="新建分组">
          <button id="new-group" className="text-button" onClick={() => show({ kind: 'group' })}>
            <FolderPlus size={14} />
            新建分组
          </button>
        </Tooltip>
      </div>
      <DragList state={state}>
        <div id="group-list">
          {groups.map(({ group, avg }) => (
            <GroupSection key={group.id} state={state} group={group} avg={avg} stocks={stocks} />
          ))}
        </div>
      </DragList>
      {!groups.length && <div className="empty">新建分组，整理你的股票池</div>}
    </section>
  );
}
