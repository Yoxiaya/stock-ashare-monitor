import { z } from 'zod';
import { cashKinds } from '@/shared/domain/portfolio/funds';
import { chinaClock, normalizeSymbol } from '@/shared/domain';

const money = z
  .number()
  .min(-1e12)
  .max(1e12)
  .refine(value => Math.round(value * 100) / 100 === value);
const timestamp = z.int().positive().max(8640000000000000);
const id = z.string().min(1);
const note = z.string().trim().max(120);
const kind = z.enum(cashKinds);
const positive = money.refine(value => value > 0);
const cash = money.refine(value => value >= 0);
export const fundsInput = z
  .discriminatedUnion('action', [
    z.object({ action: z.literal('start'), cash, priorNet: money.optional() }),
    z.object({ action: z.literal('add'), kind, amount: cash, note }),
    z.object({ action: z.literal('remove'), id }),
  ])
  .refine(input => input.action !== 'add' || (input.kind === '余额校准' ? !!input.note : input.amount > 0));
const entry = z
  .strictObject({ id, kind, at: timestamp, amount: z.number(), note })
  .refine(item =>
    item.kind === '余额校准'
      ? !!item.note && item.amount !== 0 && Math.round(item.amount * 100) / 100 === item.amount
      : positive.safeParse(item.amount).success,
  );
const mark = z
  .strictObject({
    day: z.iso.date(),
    at: timestamp,
    prices: z.record(
      z.string().refine(value => normalizeSymbol(value) === value),
      z.number().positive(),
    ),
  })
  .refine(item => chinaClock(item.at).date === item.day);
export const fundsSchema = z
  .strictObject({
    initializedAt: timestamp,
    initialCash: cash,
    initialMarket: z.number().nonnegative(),
    priorNet: money.optional(),
    baselineIds: z.array(id),
    entries: z.array(entry),
    marks: z.array(mark),
  })
  .refine(
    account =>
      account.entries.every(item => item.at >= account.initializedAt) &&
      new Set(account.entries.map(item => item.id)).size === account.entries.length &&
      account.marks.every(
        (item, index) =>
          item.at >= account.initializedAt && (!index || item.day > account.marks[index - 1].day),
      ),
  );
