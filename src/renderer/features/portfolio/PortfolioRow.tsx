import type { MenuProps } from 'antd';
import { Dropdown } from 'antd';
import { MoreHorizontal } from 'lucide-react';
import { amount, holdingPrice, signedAmount, int, percent, trend } from '@/renderer/format';
import { type Row } from './portfolio-model';
import { type PortfolioActions } from './usePortfolioActions';
import { Profit } from './PortfolioSummary';

function positionMenu(row: Row, actions: PortfolioActions, hidden: boolean): MenuProps {
  const { setEditor, edit, setHistory, remove } = actions;
  const { book, symbol } = row;
  const latest = book.trades[book.trades.length - 1];
  return {
    items: [
      { key: 'buy', label: '加仓' },
      { key: 'sell', label: '减仓' },
      {
        key: 'edit',
        label: book.trades.length === 1 ? '编辑持仓' : '编辑最近流水',
        disabled: hidden,
      },
      { key: 'history', label: '交易流水' },
      { key: 'holding-review', label: '持仓周期', disabled: hidden },
      { key: 'cost-history', label: '成本变化', disabled: hidden },
      { type: 'divider' },
      { key: '加减仓', label: '加减仓试算', disabled: hidden },
      { key: '做 T', label: '做 T 试算', disabled: hidden },
      { key: '成本反推', label: '目标成本反推', disabled: hidden },
      { type: 'divider' },
      { key: 'delete', label: '删除持仓', danger: true },
    ],
    onClick: ({ key, domEvent }) => {
      domEvent.stopPropagation();
      if (key === 'buy' || key === 'sell') setEditor({ book, kind: key });
      if (key === '加减仓' || key === '做 T' || key === '成本反推') actions.setTool({ tab: key, symbol });
      if (key === 'edit') edit(book, latest);
      if (key === 'history') setHistory(book.symbol);
      if (key === 'cost-history' || key === 'holding-review')
        actions.setReview({ symbol, tab: key === 'cost-history' ? '成本变化' : '持仓周期' });
      if (key === 'delete') remove(book);
    },
  };
}

interface RowProps {
  row: Row;
  total: number | null;
  hidden: boolean;
  large: boolean;
  daily: boolean;
  actions: PortfolioActions;
}

function HoldingCells({ row, total, hidden, large }: RowProps) {
  const { symbol } = row;
  const weight = total && row.value != null ? (row.value / total) * 100 : null;
  const mask = (value: string) => (hidden ? '••••' : value);
  return (
    <>
      {' '}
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
    </>
  );
}

export function PortfolioRow(props: RowProps) {
  const { row, hidden, large, daily, actions } = props;
  const mask = (value: string) => (hidden ? '••••' : value);
  const { symbol } = row;

  const basis = hidden
    ? undefined
    : row.opening
      ? '昨收 ' + amount(row.previous, symbol) + (row.traded ? '，含当日交易' : '，当日盈亏按昨收计算')
      : '今日买入，按成交价和费用计算';
  const open = () => actions.openStock(symbol);
  const menu = positionMenu(row, actions, hidden);
  return (
    <Dropdown key={symbol} trigger={['contextMenu']} menu={menu}>
      <tr data-holding={symbol} onClick={open}>
        <HoldingCells {...props} />
        {large && <td title={basis}>{<Profit hidden={hidden} value={row.daily} pct={row.dailyPct} />}</td>}
        <td title={!large && daily ? basis : undefined}>
          {large ? (
            <span className={hidden ? '' : trend(row.floating)}>{mask(signedAmount(row.floating))}</span>
          ) : daily ? (
            <Profit hidden={hidden} value={row.daily} pct={row.dailyPct} />
          ) : (
            <Profit hidden={hidden} value={row.floating} pct={row.returnPct} />
          )}
        </td>
        {large && <td className={hidden ? '' : trend(row.returnPct)}>{mask(percent(row.returnPct))}</td>}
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
}
