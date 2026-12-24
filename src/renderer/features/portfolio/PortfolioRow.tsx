import type { MenuProps } from 'antd';
import { Dropdown } from 'antd';
import { MoreHorizontal } from 'lucide-react';
import { amount, holdingPrice, signedAmount, int, percent, trend } from '@/renderer/format';
import { type Row } from './portfolio-model';
import { type PortfolioActions } from './usePortfolioActions';
import { Profit } from './PortfolioSummary';

export function PortfolioRow({
  row,
  total,
  hidden,
  large,
  daily,
  actions,
}: {
  row: Row;
  total: number | null;
  hidden: boolean;
  large: boolean;
  daily: boolean;
  actions: PortfolioActions;
}) {
  const { setEditor, edit, setHistory, remove, openStock } = actions;
  const mask = (value: string) => (hidden ? '••••' : value);
  const { book, symbol } = row;
  const latest = book.trades[book.trades.length - 1];
  const weight = total && row.value != null ? (row.value / total) * 100 : null;
  const basis = hidden
    ? undefined
    : row.opening
      ? '昨收 ' + amount(row.previous, symbol) + (row.traded ? '，含当日交易' : '，当日盈亏按昨收计算')
      : '今日买入，按成交价和费用计算';
  const open = () => openStock(symbol);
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
