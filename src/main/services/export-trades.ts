import writeExcelFile, { type Row } from 'write-excel-file/node';
import { feeStatus, type PositionBook, type Trade } from '@/shared/positions';

const headings = [
  '日期',
  '时间（上海）',
  '代码',
  '名称',
  '类型',
  '数量（股）',
  '单价（元）',
  '金额（元）',
  '费用（元）',
  '费用状态',
];
const clock = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  timeStyle: 'medium',
  hour12: false,
});
const kinds = { opening: '期初', buy: '买入', sell: '卖出' };
const statuses = { pending: '待补', confirmed: '已确认', estimated: '预估', legacy: '历史未分类' };

function tradeRow(book: PositionBook, trade: Trade): Row {
  const status = feeStatus(trade);
  const opening = trade.kind === 'opening';
  return [
    trade.day,
    opening ? null : clock.format(trade.at),
    book.symbol,
    book.name,
    kinds[trade.kind],
    trade.quantity,
    { value: trade.price, format: '0.000' },
    { value: trade.quantity * trade.price, format: '0.00' },
    !opening && status === 'pending' ? null : { value: trade.fee, format: '0.00' },
    opening ? '期初' : statuses[status],
  ];
}
export async function exportTrades(books: PositionBook[]) {
  const records = books
    .flatMap(book => book.trades.map(trade => ({ book, trade })))
    .toSorted((a, b) => a.trade.at - b.trade.at);
  const header = headings.map(value => ({ value, fontWeight: 'bold' as const, backgroundColor: '#DCE7F5' }));
  const rows = [header, ...records.map(({ book, trade }) => tradeRow(book, trade))];
  return await writeExcelFile(rows, {
    sheet: '交易流水',
    columns: headings.map(() => ({ width: 17 })),
  }).toBuffer();
}
