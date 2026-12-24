import { object } from '@/main/providers/futu/feed';
import { httpFailure } from '@/main/providers/futu/detail';
import { QuotePolling } from '@/main/providers/futu/quote-polling';
import { getToken } from './auth';
export const quotePolling = new QuotePolling();
async function requestQuote(path: string, params: Record<string, string>, codeList?: string[]) {
  const target = new URL('https://webapi.futunn.com/api/v1.0/quote/' + path);
  target.search = new URLSearchParams(params).toString();
  return fetch(target, {
    method: codeList ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + (await getToken()), 'Content-Type': 'application/json' },
    body: codeList ? JSON.stringify({ code_list: codeList }) : undefined,
    signal: AbortSignal.timeout(12_000),
  });
}
export async function getFutu(path: string, params: Record<string, string>, codeList?: string[]) {
  const response = await requestQuote(path, params, codeList);
  if (path === 'stock-quote') return quotePolling.read(response);
  if (!response.ok) throw new Error('行情查询失败');
  const result = object(await response.json());
  if (result.ret_code !== 0) throw new Error('行情查询失败');
  return object(result.data);
}

export async function detailRequest(path: string, params: Record<string, string>, codeList?: string[]) {
  const response = await requestQuote(path, params, codeList);
  if (!response.ok) {
    const retryAfter = Number(response.headers.get('retry-after'));
    throw httpFailure(
      response.status,
      Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : undefined,
    );
  }
  return response.json();
}
