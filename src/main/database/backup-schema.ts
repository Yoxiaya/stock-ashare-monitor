import { fundsSchema } from './funds-schema';
import { z } from 'zod';
import { chinaClock, normalizeSymbol, validSort } from '@/shared/domain';
import { positionFields, validateTrades } from '@/shared/positions';

const symbol = z.string().refine(value => normalizeSymbol(value) === value);
const day = z.iso.date();
const timestamp = z
  .int()
  .positive()
  .refine(value => Number.isFinite(new Date(value).getTime()));
const id = z.string().min(1);
const name = z.string();
const amount = z.number().nonnegative();
const rule = z.object({
  id,
  symbol,
  metric: z.enum(['price', 'change']),
  direction: z.enum(['above', 'below']),
  threshold: z.number(),
});
const trade = z
  .strictObject({
    id,
    day,
    at: timestamp,
    kind: z.enum(['opening', 'buy', 'sell']),
    recordedAt: timestamp.optional(),
    timing: z.strictObject({ source: z.enum(['estimated', 'located', 'manual']), at: timestamp }).optional(),
    quantity: z.int().positive(),
    price: z.number().positive(),
    fee: amount,
    feePending: z.boolean().optional(),
    feeSource: z.enum(['estimated', 'confirmed']).optional(),
    feeBreakdown: z.strictObject({ commission: amount, stampDuty: amount, transfer: amount }).optional(),
    previousClose: z.number().positive().nullable(),
  })
  .refine(
    value =>
      chinaClock(value.at).date === value.day &&
      (!value.recordedAt || chinaClock(value.recordedAt).date === value.day) &&
      (!value.timing ||
        (value.kind !== 'opening' &&
          chinaClock(value.timing.at).date === value.day &&
          (value.timing.source !== 'manual' || value.timing.at === value.at) &&
          (value.timing.source !== 'estimated' || value.timing.at <= (value.recordedAt ?? value.at)))),
  );
function unique(values: string[]) {
  return new Set(values).size === values.length;
}
const book = z.strictObject({ symbol, name, trades: z.array(trade).min(1) }).refine(({ trades }) => {
  validateTrades(trades);
  return unique(trades.map(item => item.id));
});
const profile = z
  .strictObject({
    stocks: z.array(z.strictObject({ symbol, name, pinned: z.boolean() })),
    groups: z.array(
      z.strictObject({ id, name, symbols: z.array(symbol).refine(unique), collapsed: z.boolean() }),
    ),
    funds: fundsSchema.optional(),
    positions: z.array(book),
    hidePositions: z.boolean(),
    positionPrefs: z.strictObject({
      daily: z.boolean(),
      sort: z.strictObject({ key: z.enum(positionFields), desc: z.boolean() }).nullable(),
    }),
    sorts: z.strictObject({
      watch: z.string().refine(value => validSort('watch', value)),
      groups: z.string().refine(value => validSort('groups', value)),
      members: z.string().refine(value => validSort('members', value)),
    }),
    rules: z.array(rule),
    alerts: z.array(
      rule.extend({
        name,
        mode: z.enum(['demo', 'live']),
        price: z.number(),
        value: z.number(),
        at: timestamp,
      }),
    ),
  })
  .refine(
    data =>
      unique(data.positions.map(item => item.symbol)) &&
      unique(data.stocks.map(item => item.symbol)) &&
      unique(data.groups.map(item => item.id)),
  );
const profit = z.strictObject({
  day,
  at: timestamp,
  daily: z.number(),
  pct: z.number().nullable(),
  base: z.number().optional(),
  closed: z.boolean(),
  items: z.array(z.strictObject({ symbol, name, daily: z.number() })),
});
const account = z.strictObject({
  profile,
  profits: z.array(profit).refine(values => unique(values.map(item => item.day))),
});
export const backupSchema = z.strictObject({
  version: z.union([z.literal(1), z.literal(2)]),
  createdAt: timestamp,
  demo: account,
  live: account,
});
export type Backup = z.infer<typeof backupSchema>;
