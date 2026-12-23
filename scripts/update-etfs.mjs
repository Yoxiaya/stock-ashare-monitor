import { writeFile } from 'node:fs/promises';

const url = 'https://fund.eastmoney.com/js/fundcode_search.js';
const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
if (!response.ok) throw new Error('无法下载基金名录');
const source = await response.text();
// 仅解析数据数组，不执行远端脚本。
const rows = JSON.parse(source.slice(source.indexOf('['), source.lastIndexOf(']') + 1));
const names = new Map();
for (const [code, , name] of rows) {
  if (typeof code !== 'string' || !/^(?:5\d{5}|15\d{4})$/.test(code)) continue;
  if (typeof name !== 'string' || !/ETF/i.test(name) || /联接|[\r\n]/.test(name) || name.length > 40)
    continue;
  names.set(code, name);
}
if (names.size < 1000 || !names.has('510300') || !names.has('159915')) throw new Error('基金名录不完整');
const lines = [...names]
  .sort()
  .map(([code, name]) => '  ' + JSON.stringify(code) + ': ' + JSON.stringify(name) + ',');
await writeFile(
  new URL('../src/shared/data/etfs.ts', import.meta.url),
  '// 由 node scripts/update-etfs.mjs 生成，数据来源为天天基金。\nexport const etfs: Readonly<Record<string, string>> = {\n' +
    lines.join('\n') +
    '\n};\n',
);
console.log(names.size);
