export const rate = (pnl: number | null, base: number) =>
  pnl == null || base <= 0 ? null : (pnl / base) * 100;
export const money = (value: number) => {
  const units = Math.round(Math.abs(value) * 100 + 1e-8);
  return units === 0 ? 0 : (Math.sign(value) * units) / 100;
};
