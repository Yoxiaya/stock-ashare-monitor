import { ChevronDown, ChevronUp } from 'lucide-react';
import { type PositionPrefs } from '@/shared/positions';
import { type Portfolio, type Field } from './portfolio-model';
import { type PortfolioActions } from './usePortfolioActions';
import { PortfolioRow } from './PortfolioRow';

export function PortfolioTable({
  portfolio,
  hidden,
  large,
  prefs,
  actions,
}: {
  portfolio: Portfolio;
  hidden: boolean;
  large: boolean;
  prefs: PositionPrefs;
  actions: PortfolioActions;
}) {
  const { daily, sort } = prefs;
  const { rows, summary } = portfolio;
  const { setPrefs } = actions;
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
  const profitKey = daily ? 'daily' : 'floating';
  return (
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
          {rows.map(row => (
            <PortfolioRow
              key={row.symbol}
              row={row}
              total={summary.value}
              hidden={hidden}
              large={large}
              daily={daily}
              actions={actions}
            />
          ))}{' '}
        </tbody>
      </table>
    </div>
  );
}
