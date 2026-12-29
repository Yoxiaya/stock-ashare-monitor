import { chinaClock, sessionStatus } from '@/shared/domain';
import type { Connection, Mode, Quote, ViewState } from '@/shared/domain';
import { type Saved, empty } from '@/main/database/profile';

export class MarketState {
  mode: Mode = 'demo';
  saved: Saved = structuredClone(empty);
  undo: ViewState['undo'];
  backupWarning?: string;
  authorizing = false;
  connection: Connection = { phase: 'idle', message: '尚未连接富途' };
  quotes: Record<string, Quote> = {};
  series: ViewState['series'] = {};
  subscriptions: Record<string, string> = {};
  groupsPageVisible = false;
  sessionDate = '';
  tradingDay: boolean | null = null;

  reset(mode: Mode, profile: Saved) {
    this.mode = mode;
    this.saved = profile;
    this.quotes = {};
    this.series = {};
    this.subscriptions = {};
    this.sessionDate = '';
    this.tradingDay = null;
  }
  session(now = Date.now()) {
    return this.mode === 'demo'
      ? { label: '模拟交易时段', active: true }
      : sessionStatus(now, chinaClock(now).date === this.sessionDate ? this.tradingDay : null);
  }
}
