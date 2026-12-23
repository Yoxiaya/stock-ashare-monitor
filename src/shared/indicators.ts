// 技术指标纯计算，供渲染层绘图与测试使用。所有函数不修改入参，样本不足时对应位置返回 null。
export interface KlineBarLike {
  high: number;
  low: number;
  close: number;
  volume?: number | null;
}

// 最近 N 个收盘价的算术均值，未满 N 根不出值。
export function movingAverage(closes: number[], period: number): (number | null)[] {
  const result: (number | null)[] = [];
  let sum = 0;
  for (let index = 0; index < closes.length; index++) {
    sum += closes[index];
    if (index >= period) sum -= closes[index - period];
    result.push(index >= period - 1 ? sum / period : null);
  }
  return result;
}

// EMA：α = 2/(N+1)，首个收盘价初始化，之后 EMA = α×本期收盘 + (1−α)×上期 EMA。
export function exponentialMovingAverage(closes: number[], period: number): (number | null)[] {
  const result: (number | null)[] = [];
  if (period <= 0) return closes.map(() => null);
  const factor = 2 / (period + 1);
  let previous = 0;
  for (let index = 0; index < closes.length; index++) {
    if (index === 0) {
      previous = closes[0];
    } else {
      previous = closes[index] * factor + previous * (1 - factor);
    }
    result.push(previous);
  }
  return result;
}

// BOLL(n, k)：中轨为 MA n，上下轨为中轨 ± k 倍总体标准差（窗口内全样本）。
export function bollingerBands(
  closes: number[],
  period = 20,
  width = 2,
): {
  mid: (number | null)[];
  upper: (number | null)[];
  lower: (number | null)[];
} {
  const mid = movingAverage(closes, period);
  const upper: (number | null)[] = [];
  const lower: (number | null)[] = [];
  for (let index = 0; index < closes.length; index++) {
    const mean = mid[index];
    if (mean == null) {
      upper.push(null);
      lower.push(null);
      continue;
    }
    let variance = 0;
    for (let lookback = index - period + 1; lookback <= index; lookback++) {
      const diff = closes[lookback] - mean;
      variance += diff * diff;
    }
    const deviation = Math.sqrt(variance / period);
    upper.push(mean + width * deviation);
    lower.push(mean - width * deviation);
  }
  return { mid, upper, lower };
}

// OBV：初值 0；收盘高于上期加成交量，低于减成交量，相等保持；缺量保持前值。
export function onBalanceVolume(bars: KlineBarLike[]): number[] {
  let value = 0;
  const result: number[] = [];
  for (let index = 0; index < bars.length; index++) {
    if (index > 0) {
      const change = bars[index].close - bars[index - 1].close;
      const volume =
        typeof bars[index].volume === 'number' && Number.isFinite(bars[index].volume as number)
          ? (bars[index].volume as number)
          : null;
      if (volume != null) {
        if (change > 0) value += volume;
        else if (change < 0) value -= volume;
      }
    }
    result.push(value);
  }
  return result;
}

// MACD(12,26,9)：EMA 系数 2/(N+1)，首个收盘价初始化快慢 EMA，首个 DIF 初始化 DEA。
// 柱值 = 2 × (DIF − DEA)，前 33 根隐藏（与主流软件对齐，DEA 需要 9 周期 EMA 预热）。
export function macd(
  closes: number[],
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9,
): {
  dif: (number | null)[];
  dea: (number | null)[];
  hist: (number | null)[];
} {
  const fastFactor = 2 / (fastPeriod + 1);
  const slowFactor = 2 / (slowPeriod + 1);
  const signalFactor = 2 / (signalPeriod + 1);
  const dif: (number | null)[] = [];
  const dea: (number | null)[] = [];
  const hist: (number | null)[] = [];
  let fast = 0;
  let slow = 0;
  let signal = 0;
  for (let index = 0; index < closes.length; index++) {
    const close = closes[index];
    if (index === 0) {
      fast = close;
      slow = close;
      signal = 0;
    } else {
      fast = fast + (close - fast) * fastFactor;
      slow = slow + (close - slow) * slowFactor;
      const current = fast - slow;
      signal = signal + (current - signal) * signalFactor;
    }
    const current = fast - slow;
    dif.push(current);
    dea.push(signal);
    hist.push(index < slowPeriod + signalPeriod - 2 ? null : (current - signal) * 2);
  }
  return { dif, dea, hist };
}

// RSI(period)：首 period 次涨跌取简单均值，之后 Wilder 平滑（上期均值 × (period−1) + 当期值）÷ period。
// 全平取 50，仅涨取 100，仅跌取 0。
export function rsi(closes: number[], period = 14): (number | null)[] {
  const result: (number | null)[] = new Array(closes.length).fill(null);
  if (closes.length <= period) return result;
  let averageGain = 0;
  let averageLoss = 0;
  for (let index = 1; index <= period; index++) {
    const change = closes[index] - closes[index - 1];
    if (change > 0) averageGain += change;
    else averageLoss -= change;
  }
  averageGain /= period;
  averageLoss /= period;
  result[period] = rsiValue(averageGain, averageLoss);
  for (let index = period + 1; index < closes.length; index++) {
    const change = closes[index] - closes[index - 1];
    const gain = change > 0 ? change : 0;
    const loss = change < 0 ? -change : 0;
    averageGain = (averageGain * (period - 1) + gain) / period;
    averageLoss = (averageLoss * (period - 1) + loss) / period;
    result[index] = rsiValue(averageGain, averageLoss);
  }
  return result;
}

function rsiValue(averageGain: number, averageLoss: number): number {
  if (averageGain + averageLoss === 0) return 50;
  if (averageLoss === 0) return 100;
  if (averageGain === 0) return 0;
  return (100 * averageGain) / (averageGain + averageLoss);
}

// KDJ(n,3,3)：RSV 区间为零取 50；K、D 初值 50，从第 n 根起更新；J = 3K − 2D，不裁剪。
export function kdj(
  bars: KlineBarLike[],
  n = 9,
): { k: (number | null)[]; d: (number | null)[]; j: (number | null)[] } {
  const k: (number | null)[] = new Array(bars.length).fill(null);
  const d: (number | null)[] = new Array(bars.length).fill(null);
  const j: (number | null)[] = new Array(bars.length).fill(null);
  let previousK = 50;
  let previousD = 50;
  for (let index = n - 1; index < bars.length; index++) {
    let highest = bars[index].high;
    let lowest = bars[index].low;
    for (let lookback = index - n + 1; lookback <= index; lookback++) {
      highest = Math.max(highest, bars[lookback].high);
      lowest = Math.min(lowest, bars[lookback].low);
    }
    const range = highest - lowest;
    const rsv = range === 0 ? 50 : (100 * (bars[index].close - lowest)) / range;
    const currentK = (2 * previousK + rsv) / 3;
    const currentD = (2 * previousD + currentK) / 3;
    k[index] = currentK;
    d[index] = currentD;
    j[index] = 3 * currentK - 2 * currentD;
    previousK = currentK;
    previousD = currentD;
  }
  return { k, d, j };
}
