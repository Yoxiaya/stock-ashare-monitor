import { useState } from 'react';
import type { ClosedCycle, ClosedStock } from '@/shared/positions';
import { amount, percent, signedAmount, trend } from '@/renderer/format';
import css from './closed.module.css';

type Row = ClosedCycle | ClosedStock;
const columns = { name: '名称', at: '清仓日', fees: '费用', net: '清仓盈亏', returnPct: '收益率' };
type Field = keyof typeof columns;
type Sort = { field: Field; desc: boolean };
const fields = Object.keys(columns) as Field[];

function compareRows(left: Row, right: Row, { field, desc }: Sort) {
  const first = left[field],
    second = right[field];
  if (first == null || second == null) return first == null ? Number(second != null) : -1;
  const diff =
    typeof first === 'number' && typeof second === 'number'
      ? first - second
      : String(first).localeCompare(String(second), 'zh-CN');
  return desc ? -diff : diff;
}

function period(row: Row) {
  if ('cycles' in row) return row.count + ' 次清仓';
  const sameYear = row.start.slice(0, 4) === row.end.slice(0, 4);
  return sameYear ? row.start.slice(5) + ' 至 ' + row.end.slice(5) : row.start + ' 至 ' + row.end;
}

function ClosedRow({ row, select }: { row: Row; select: (row: Row) => void }) {
  return (
    <button className={css.row} onClick={() => select(row)} title={row.symbol + ' · ' + row.end}>
      <span>
        <b>{row.name}</b>
        <small>{period(row)}</small>
      </span>
      <span className={css.extra}>{row.end}</span>
      <span className={css.extra}>{amount(row.fees)}</span>
      <span className={trend(row.net)}>
        {signedAmount(row.net)}
        {row.estimated && <small>预估</small>}
      </span>
      <span className={trend(row.net)}>{percent(row.returnPct)}</span>
    </button>
  );
}

export function useClosedSort() {
  const [sort, setSort] = useState<Sort>({ field: 'at', desc: true });
  function toggle(field: Field) {
    setSort(current => ({ field, desc: current.field === field ? !current.desc : field !== 'name' }));
  }
  return { sort, toggle };
}

interface ListProps {
  rows: Row[];
  select: (row: Row) => void;
  order: ReturnType<typeof useClosedSort>;
}

export function ClosedList({ rows, select, order }: ListProps) {
  const { sort, toggle } = order;
  if (!rows.length) return <p className={css.empty}>这段时间暂无清仓记录</p>;
  return (
    <>
      <div className={css.head}>
        {fields.map(field => (
          <button
            key={field}
            className={field === 'at' || field === 'fees' ? css.extra : undefined}
            onClick={() => toggle(field)}
          >
            {columns[field]}
            {sort.field === field ? (sort.desc ? '▾' : '▴') : '↕'}
          </button>
        ))}
      </div>
      {rows
        .toSorted((left, right) => compareRows(left, right, sort))
        .map(row => (
          <ClosedRow key={row.id} row={row} select={select} />
        ))}
    </>
  );
}
