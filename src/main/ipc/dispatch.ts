import { layout } from '@/main/window/layout';
import { pruneStocks } from '@/main/services/subscriptions';
import { BrowserWindow } from 'electron';
import type { Command, ViewState } from '@/shared/domain';
import { updateWatchlist } from '@/main/ipc/watchlist';
import type { MarketState } from '@/main/state/market';
import type { MarketSession } from '@/main/services/market-session';
import type { ChartSession } from '@/main/services/chart-session';
import type { CommandResult } from '@/shared/contracts/desktop';
import { handleAuth } from './auth';
import { handleDetails } from './details';
import { handleWindow } from './window';
import type { createDataManager } from './data';
import { handlePortfolio } from './portfolio';

interface CommandContext {
  data: ReturnType<typeof createDataManager>;
  state: MarketState;
  market: MarketSession;
  charts: ChartSession;
  getWindow: () => BrowserWindow | undefined;
  snapshot: () => ViewState;
  visible: () => boolean;
  publish: () => void;
}
export function createDispatcher(context: CommandContext) {
  const { data, state, market, charts, getWindow, snapshot, visible, publish } = context;
  return async function dispatch(input: Command): Promise<CommandResult | void> {
    switch (input.type) {
      case 'data':
        return await data.handle(input, getWindow());
      case 'start-push-test':
      case 'clear-push-test':
      case 'quote-diagnostics':
      case 'authorize':
      case 'reconnect':
      case 'mode':
        return handleAuth(input, state, market, publish);
      case 'detail-target':
      case 'detail-refresh':
      case 'detail-chart':
      case 'kline-data':
      case 'chart-period':
      case 'chart-prefs':
        return handleDetails(input, state, charts, visible, publish);
      case 'exit-chart':
      case 'window-layout': {
        const previous = layout;
        handleWindow(input, getWindow(), snapshot);
        if (previous !== layout) charts.stopViewing();
        return;
      }
      case 'close-window':
      case 'notification-shortcut':
        return handleWindow(input, getWindow(), snapshot);
      case 'position':
      case 'position-prefs':
      case 'position-privacy':
        handlePortfolio(input, state, market);
        publish();
        return;
      case 'groups-view':
        state.groupsPageVisible = input.visible === true;
        return;
      default:
        updateWatchlist(
          input,
          state.saved,
          () => market.forgetSymbols(pruneStocks(state.saved)),
          market.simulate,
        );
        market.saveProfile();
        if (input.type === 'add' || input.type === 'remove') market.syncSymbols();
        publish();
    }
  };
}
