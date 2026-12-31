import { randomUUID } from 'node:crypto';
import { fundsInput } from '../database/funds-schema';
import { writeSetting } from '../database/settings';
import type { MarketState } from '../state/market';
import { changeCash, startFunds, type FundsCommand } from '@/shared/domain/portfolio/funds';
import { positionValue, summarizePositions } from '@/shared/domain/portfolio/valuation';
import { chinaClock } from '@/shared/domain/market';

export function handleFunds(command: FundsCommand, state: MarketState) {
  if (command.mode !== state.mode) throw new Error('账户已切换，请重新打开资金管理。');
  const result = fundsInput.safeParse(command);
  if (!result.success) throw new Error('请核对金额（最多两位小数），校准需填写原因。');
  const input = result.data;
  const { positions, funds } = state.saved;
  const now = Date.now();
  if (input.action === 'start' && funds) throw new Error('已启用资金管理。');
  if (input.action !== 'start' && !funds) throw new Error('请先初始化资金。');
  const day = chinaClock(now).date;
  const market = () =>
    summarizePositions(positions.map(book => positionValue(book, state.quotes[book.symbol], day))).value;
  const updated =
    input.action === 'start'
      ? startFunds(input, positions, market(), now)
      : changeCash(funds!, input, positions, randomUUID(), now);
  const profile = { ...state.saved, funds: updated };
  try {
    writeSetting(state.mode, profile);
  } catch {
    throw new Error('资金记录保存失败，请检查本地数据库和磁盘空间。');
  }
  state.saved = profile;
}
