import { writeFile } from 'node:fs/promises';

const response = await fetch('https://www.cninfo.com.cn/new/data/szse_stock.json', {
  signal: AbortSignal.timeout(15000),
});
if (!response.ok) throw new Error('无法下载股票名录');
const { stockList } = await response.json();
const stocks = new Map();
for (const { code, zwjc, pinyin, category } of stockList) {
  if (!['A股', 'CDR'].includes(category) || typeof code !== 'string' || !/^[036]\d{5}$/.test(code)) continue;
  if (typeof zwjc !== 'string' || !zwjc.trim() || zwjc.length > 40 || typeof pinyin !== 'string') continue;
  stocks.set(code, [zwjc.trim(), pinyin.toUpperCase()]);
}
if (stocks.size < 5000 || !stocks.has('600519') || !stocks.has('000001')) throw new Error('股票名录不完整');
const lines = [...stocks]
  .sort()
  .map(([code, data]) => '  ' + JSON.stringify(code) + ': ' + JSON.stringify(data) + ',');
await writeFile(
  new URL('../src/shared/data/stocks.ts', import.meta.url),
  '// 由 node scripts/update-stocks.mjs 生成，数据来源为巨潮资讯网。\nexport const stocks: Readonly<Record<string, readonly [string, string]>> = {\n' +
    lines.join('\n') +
    '\n};\n',
);
console.log(stocks.size);
