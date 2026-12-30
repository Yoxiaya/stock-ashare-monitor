import { feeStatus } from './fee-report';
import { money, rate } from './money';
import { matchedLots } from './round-trip';
import type { Trade } from './types';

type Direction = 'forward' | 'reverse';
interface TripGroup {
  day: string;
  direction: Direction;
  gross: number;
  fees: number;
  net: number;
  approximate: boolean;
}

export function groupTrips(trades: Trade[]): TripGroup[] {
  // 同毫秒成交沿用流水顺序。同股、同日、同方向拆单只算一组。
  const order = new Map(trades.map((trade, index) => [trade, index]));
  const groups = new Map<string, TripGroup>();
  for (const { buy, sell, gross, fees, pending } of matchedLots(trades)) {
    const day = buy.day;
    const direction = order.get(buy)! < order.get(sell)! ? 'forward' : 'reverse';
    const key = day + direction;
    const previous = groups.get(key);
    const totalGross = (previous?.gross ?? 0) + gross;
    const totalFees = (previous?.fees ?? 0) + fees;
    const estimated = [buy, sell].some(trade => feeStatus(trade) === 'estimated');
    groups.set(key, {
      day,
      direction,
      gross: totalGross,
      fees: totalFees,
      net: money(totalGross - totalFees),
      approximate: !!previous?.approximate || pending || estimated,
    });
  }
  return Array.from(groups.values(), group => settleGroup(group, groups));
}

// 先按个股当日总额取整，再将尾差留在反 T，保持与流水中的每日做 T 净额一致。
function settleGroup(group: TripGroup, groups: Map<string, TripGroup>) {
  const first = group.direction === 'reverse' ? groups.get(group.day + 'forward') : undefined;
  const gross = group.gross + (first?.gross ?? 0);
  const fees = group.fees + (first?.fees ?? 0);
  return {
    ...group,
    gross: money(money(gross) - money(first?.gross ?? 0)),
    fees: money(money(fees) - money(first?.fees ?? 0)),
    net: money(money(gross - fees) - (first?.net ?? 0)),
  };
}

export function tripStats(groups: TripGroup[]) {
  const wins = groups.filter(group => group.net > 0);
  const losses = groups.filter(group => group.net < 0);
  const net = money(groups.reduce((sum, group) => sum + group.net, 0));
  return {
    count: groups.length,
    wins: wins.length,
    losses: losses.length,
    winRate: rate(wins.length, groups.length),
    gross: money(groups.reduce((sum, group) => sum + group.gross, 0)),
    fees: money(groups.reduce((sum, group) => sum + group.fees, 0)),
    net: groups.length ? net : null,
    average: groups.length ? money(net / groups.length) : null,
    best: wins.length ? wins.reduce((best, group) => Math.max(best, group.net), 0) : null,
    worst: losses.length ? losses.reduce((worst, group) => Math.min(worst, group.net), 0) : null,
    approximate: groups.some(group => group.approximate),
  };
}
