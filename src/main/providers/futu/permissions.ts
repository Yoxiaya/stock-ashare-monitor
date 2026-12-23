import type { QuoteDiagnostics, QuoteLevel } from '../../../shared/domain';
import { classifyRequestError, httpFailure } from './detail';
import { object } from './feed';

type Request = (path: string, params: Record<string, string>) => Promise<unknown>;

function count(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function level(items: unknown[], exchange: 'SH' | 'SZ'): QuoteLevel | null {
  const item = items
    .map(object)
    .find(
      row =>
        row.category === 'stock' &&
        row.key === 'cn_' + exchange.toLowerCase() &&
        (row.exchange == null || row.exchange === exchange),
    );
  const value = item?.level;
  return value === 'NONE' || value === 'LV1' || value === 'LV2' || value === 'LV3' || value === 'SF'
    ? value
    : null;
}

// 只向界面返回白名单字段和本地提示，接口原文可能包含账户标识。
async function read(request: Request, path: string) {
  try {
    const body = object(await request(path, {}));
    if (body.ret_code === 0) return { data: object(body.data) };
    if (body.ret_code === -9) throw httpFailure(403);
    if (body.ret_code === -11) throw httpFailure(429);
    if (body.ret_code === -3 && object(body.error).code === 'missing_uid') throw httpFailure(401);
    return { error: '服务暂不可用，请稍后重试。' };
  } catch (error) {
    switch (classifyRequestError(error).kind) {
      case 'auth':
        return { error: '请重新授权富途。' };
      case 'denied':
        return { error: '富途拒绝了查询，无法确认。' };
      case 'ratelimit':
        return { error: '查询过于频繁，请稍后重试。' };
      case 'timeout':
        return { error: '查询超时，请稍后重试。' };
      default:
        return { error: '请求失败，请稍后重试。' };
    }
  }
}

export async function queryDiagnostics(request: Request): Promise<QuoteDiagnostics> {
  const [permissions, quota] = await Promise.all([
    read(request, 'permissions'),
    read(request, 'quotas/subscription'),
  ]);
  const markets = permissions.data?.markets;
  const cn = Array.isArray(markets) ? markets.map(object).find(row => row.market === 'CN') : undefined;
  const items = Array.isArray(cn?.items) ? cn.items : [];
  const granted = permissions.data?.open_api_granted;
  const sh = level(items, 'SH');
  const sz = level(items, 'SZ');
  const total = count(quota.data?.total);
  const used = count(quota.data?.used);
  const remaining = count(quota.data?.remaining);
  return {
    granted: typeof granted === 'boolean' ? granted : null,
    sh,
    sz,
    total: total ?? count(object(permissions.data?.quotas).sub_limit),
    used,
    remaining,
    permissionError:
      permissions.error ?? (typeof granted !== 'boolean' || !sh || !sz ? '部分权限字段缺失。' : undefined),
    quotaError:
      quota.error ?? (total == null || used == null || remaining == null ? '部分额度字段缺失。' : undefined),
  };
}
