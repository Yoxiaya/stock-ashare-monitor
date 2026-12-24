import { safeStorage } from 'electron';
import type { Command } from '@/shared/domain';
import { queryDiagnostics } from '@/main/providers/futu/permissions';
import { authorizeFutu } from '@/main/providers/futu/oauth';
import { readSetting, writeSetting } from '@/main/database/settings';
import { grantStore, savedGrant, storeCredentials } from '@/main/services/auth';
import { detailRequest } from '@/main/services/market-client';
import type { MarketState } from '@/main/state/market';
import type { MarketSession } from '@/main/services/market-session';

export async function handleAuth(
  input: Extract<
    Command,
    { type: 'start-push-test' | 'clear-push-test' | 'quote-diagnostics' | 'authorize' | 'reconnect' | 'mode' }
  >,
  state: MarketState,
  market: MarketSession,
  publish: () => void,
) {
  const { feed, pushProbe, setMode } = market;
  switch (input.type) {
    case 'start-push-test':
      if (state.mode !== 'live' || !savedGrant || state.authorizing)
        return { error: '请先完成富途授权并切到实时行情。' };
      pushProbe.start();
      return;
    case 'clear-push-test':
      pushProbe.clear();
      return;
    case 'quote-diagnostics': {
      if (state.mode !== 'live' || !savedGrant || state.authorizing)
        return { error: '请先完成富途授权并切到实时行情。' };
      const grant = savedGrant;
      const diagnostics = await queryDiagnostics(detailRequest);
      if (state.mode !== 'live' || state.authorizing || savedGrant?.refreshToken !== grant.refreshToken) {
        return { error: '授权或行情模式已变化，请重新查询。' };
      }
      return { diagnostics };
    }
    case 'mode':
      if (input.mode !== 'demo' && input.mode !== 'live') throw new Error('无法识别行情模式。');
      if (input.mode !== state.mode) setMode(input.mode);
      return;
    case 'authorize': {
      if (state.authorizing) throw new Error('请在浏览器中完成正在进行的富途授权。');
      if (!grantStore && !(await safeStorage.isAsyncEncryptionAvailable()))
        throw new Error('系统凭据加密服务不可用。');
      pushProbe.clear();
      state.authorizing = true;
      if (state.mode !== 'live') setMode('live');
      feed.stop();
      state.connection = { phase: 'authorizing', message: '请在浏览器中登录富途并授权行情读取' };
      publish();
      try {
        const clientId = savedGrant?.clientId ?? readSetting<string | undefined>('clientId', undefined);
        const value = await authorizeFutu(clientId, id => writeSetting('clientId', id));
        await storeCredentials(value);
        market.resetAuthorization();
        if (state.mode === 'live') feed.start();
      } catch (error) {
        if (state.mode === 'live')
          state.connection = {
            phase: 'error',
            message: error instanceof Error ? error.message : '富途授权失败',
          };
        throw error;
      } finally {
        state.authorizing = false;
        publish();
      }
      return;
    }
    case 'reconnect':
      pushProbe.clear();
      if (state.mode === 'live' && savedGrant && !state.authorizing) feed.start();
      return;
  }
}
