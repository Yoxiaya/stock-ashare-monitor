import '@ant-design/v5-patch-for-react-19';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ConfigProvider, Tooltip, theme } from 'antd';
import {
  CalendarDays,
  Columns2,
  Wrench,
  BriefcaseBusiness,
  Layers,
  Maximize2,
  Minimize2,
  Plus,
  Search,
  Settings2,
  Star,
  X,
} from 'lucide-react';
import { useAnalysis, changeAnalysis } from '@/renderer/features/calendar/analysis/useAnalysis';
import { ProfitAnalysis } from '@/renderer/features/calendar/analysis/ProfitAnalysis';
import { MiniQuotes } from '@/renderer/features/mini/MiniQuotes';
import { useWindowTools } from '@/renderer/features/mini/useWindowTools';

import { ProfitCalendar } from '@/renderer/features/calendar/profit-calendar';
import type { ViewState } from '@/shared/domain';
import { act, search, show, subscribe, update, useUi } from '@/renderer/store/store';
import { clock, connectionLabels } from '@/renderer/format';
import { Watch } from '@/renderer/features/watchlist/Watchlist';
import { GroupTrendPage } from '@/renderer/features/groups/trend/GroupTrendPage';
import { Groups } from '@/renderer/features/groups/Groups';
import { Dialogs } from '@/renderer/components/dialogs';
import updateUI from '@/renderer/features/settings/updates.module.css';
import { ToolsPage } from '@/renderer/features/portfolio/ToolsPage';
import { Positions } from '@/renderer/features/portfolio/PortfolioPage';
import { Detail } from '@/renderer/features/stock-detail/detail';
import { ChartPage } from '@/renderer/features/chart/components/ChartPage';
import '@/renderer/styles.css';

const tabs = [
  ['watch', '自选', Star],
  ['groups', '分组', Layers],
  ['positions', '持仓', BriefcaseBusiness],
  ['calendar', '盈亏', CalendarDays],
  ['tools', '工具', Wrench],
] as const;

function Time() {
  const [now, set] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => set(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <time title="北京时间" id="clock">
      {clock.format(now)}
    </time>
  );
}

function NavigationTabs() {
  const { view, origin } = useUi();
  const selected = view === 'detail' ? origin : view;
  return (
    <nav className="tabs" aria-label="盯盘页面">
      {tabs.map(([key, title, Icon]) => (
        <button
          key={key}
          data-view={key}
          aria-current={(selected === 'trend' ? 'groups' : selected) === key ? 'page' : undefined}
          onClick={() => update({ view: key })}
        >
          <Icon size={13} />
          {title}
        </button>
      ))}
    </nav>
  );
}

function DashboardLinks() {
  const { view } = useUi();
  return (
    <>
      <button id="tools-switch" onClick={() => update({ view: view === 'tools' ? 'watch' : 'tools' })}>
        <Wrench size={14} />
        {view === 'tools' ? '返回看板' : '工具'}
      </button>

      <button
        id="portfolio-switch"
        onClick={() => update({ view: view === 'positions' ? 'watch' : 'positions' })}
      >
        <BriefcaseBusiness size={14} />
        {view === 'positions' ? '返回看板' : '持仓'}
      </button>
    </>
  );
}

function WindowActions({ state }: { state: ViewState }) {
  const chart = state.layout === 'chart';
  const big = state.layout !== 'compact';
  return (
    <div className="window-actions">
      {state.layout === 'expanded' && <DashboardLinks />}
      {!chart && <WatchActions />}
      <Tooltip title={state.backupWarning || '行情与设置'}>
        <button
          className={updateUI.anchor}
          id="settings"
          aria-label="设置"
          onClick={() => show({ kind: 'settings' })}
        >
          <Settings2 color={state.backupWarning ? '#f7b967' : undefined} />
          {state.update?.badge && <i className={updateUI.badge} aria-label="发现新版本" />}
        </button>
      </Tooltip>
      {!chart && (
        <Tooltip title={big ? '小窗' : '放大'}>
          <button
            id="toggle-layout"
            aria-label={big ? '小窗' : '放大'}
            onClick={() => void act({ type: 'window-layout', layout: big ? 'compact' : 'expanded' })}
          >
            {big ? <Minimize2 /> : <Maximize2 />}
          </button>
        </Tooltip>
      )}
      <Tooltip title="隐藏到托盘">
        <button id="close-window" aria-label="隐藏到托盘" onClick={() => void act({ type: 'close-window' })}>
          <X />
        </button>
      </Tooltip>
    </div>
  );
}

function Header({ state }: { state: ViewState }) {
  const tabsNav = state.layout !== 'chart' && <NavigationTabs />;
  return (
    <>
      <header className="toolbar">
        <h1 className="expanded-only dashboard-title">
          <img src="./icon.png" alt="" width={19} height={19} />
          随笺
        </h1>
        <Time />
        <WindowActions state={state} />
      </header>
      {tabsNav}
    </>
  );
}

function useMonitorView(state: ViewState) {
  const { view, selected, tab, dialog } = useUi();
  const large = state.layout === 'expanded';
  const chart = state.layout === 'chart';
  const mini = state.layout === 'mini';
  const review = useAnalysis(store => store.expanded) && chart;
  const stock =
    state.stocks.find(s => s.symbol === selected) ?? state.stocks.find(s => s.pinned) ?? state.stocks[0];
  const symbol = stock?.symbol ?? '';
  const calendar = !chart && !large && view === 'calendar';
  const portfolio = !chart && view === 'positions';
  const tools = !chart && view === 'tools';
  const dashboard = large && !portfolio && !tools && view !== 'trend';
  const target = !mini && !review && (dashboard || chart || view === 'detail') ? symbol || null : null;
  const groups = mini
    ? !!state.windowTools?.prefs.source.startsWith('group:')
    : dashboard || (!chart && (view === 'groups' || view === 'trend'));
  useLayoutEffect(() => {
    document.body.dataset.layout = state.layout;
  }, [state.layout]);
  useLayoutEffect(() => {
    document.body.dataset.view = view;
  }, [view]);
  // 进入大图时记住来源页面，退出后还原，避免大图切股后丢失原详情页。
  const prevLayout = useRef(state.layout);
  useEffect(() => {
    if (state.layout === prevLayout.current) return;
    if (state.layout === 'chart') update({ chartReturnView: view });
    else if (prevLayout.current === 'chart') {
      changeAnalysis({ expanded: false });
      update({ view: useUi.getState().chartReturnView ?? 'watch' });
    }
    prevLayout.current = state.layout;
  }, [state.layout, view]);
  useEffect(() => {
    if (symbol !== selected) update({ selected: symbol, ...(view === 'detail' ? { view: 'watch' } : {}) });
  }, [symbol, selected, view]);
  useEffect(() => {
    void act({ type: 'groups-view', visible: groups });
  }, [groups, state.mode]);
  useEffect(() => {
    void act({ type: 'detail-target', symbol: target, tab });
  }, [target, tab, state.mode]);
  return { mini, review, view, dialog, large, chart, symbol, calendar, tools, portfolio, groups };
}

function useMonitorKeys({ mini, dialog, view, large, chart }: ReturnType<typeof useMonitorView>) {
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (dialog) return;
      if (mini) {
        if (event.key === 'Escape') void act({ type: 'window-tools', action: 'mini' });
        return;
      }
      if (event.ctrlKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        search();
      }
      if (event.key === 'Escape' && !chart && view === 'trend') update({ view: 'groups' });
      if (
        event.key === 'Escape' &&
        !chart &&
        view === 'detail' &&
        (!large || useUi.getState().origin === 'trend')
      )
        update({ view: useUi.getState().origin });
      if (event.key === 'Escape' && chart) void act({ type: 'exit-chart' });
    };
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  }, [mini, dialog, view, large, chart]);
}

function Monitor({ state }: { state: ViewState }) {
  const current = useMonitorView(state);
  useMonitorKeys(current);
  useWindowTools(state.windowTools, !!current.dialog);
  if (current.mini) return <MiniQuotes state={state} />;
  const { review, view, dialog, large, chart, symbol, calendar, tools, portfolio, groups } = current;
  return (
    <>
      <Header state={state} />
      {review ? (
        <main>
          <ProfitAnalysis key={state.mode} state={state} />
        </main>
      ) : chart ? (
        <ChartPage state={state} symbol={symbol} />
      ) : view === 'trend' ? (
        <main className="positions-main">
          <GroupTrendPage state={state} key={state.mode} />
        </main>
      ) : calendar ? (
        <main>
          <ProfitCalendar key={state.mode} state={state} />
        </main>
      ) : tools ? (
        <main className="positions-main">
          <ToolsPage key={state.mode} state={state} />
        </main>
      ) : portfolio ? (
        <main className="positions-main">
          <Positions key={state.mode} state={state} />
        </main>
      ) : (
        <main>
          <Watch state={state} hidden={!large && view !== 'watch'} />
          <Groups state={state} hidden={!groups} />
          {(large || view === 'detail') && <Detail key={state.mode + symbol} state={state} symbol={symbol} />}
          {large && <ProfitCalendar key={state.mode} state={state} />}
        </main>
      )}
      <StatusBar state={state} />
      {dialog && <Dialogs state={state} dialog={dialog} />}
    </>
  );
}

function Root() {
  const [state, set] = useState<ViewState>();
  const notice = useUi(s => s.notice);
  useEffect(() => subscribe(set), []);
  return (
    <>
      {state && <Monitor state={state} />}
      {notice && (
        <div role="status" id="toast">
          {notice}
        </div>
      )}
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <ConfigProvider
    componentSize="small"
    theme={{
      algorithm: [theme.darkAlgorithm, theme.compactAlgorithm],
      token: {
        colorPrimary: '#8dbdff',
        colorBgBase: '#282C34',
        colorBgElevated: '#303640',
        colorText: '#e7edf5',
        colorBorder: '#485365',
        fontSize: 14,
        borderRadius: 6,
        fontFamily: getComputedStyle(document.documentElement).fontFamily,
        controlHeightSM: 29,
      },
    }}
  >
    <Root />
  </ConfigProvider>,
);

function WatchActions() {
  return (
    <>
      <Tooltip title="搜索自选 Ctrl+F">
        <button id="open-search" onClick={search} aria-label="搜索自选">
          <Search />
        </button>
      </Tooltip>
      <Tooltip title="添加自选">
        <button id="add" aria-label="添加自选" onClick={() => show({ kind: 'stock' })}>
          <Plus />
        </button>
      </Tooltip>
      <Tooltip title="极简模式">
        <button aria-label="极简模式" onClick={() => void act({ type: 'window-tools', action: 'mini' })}>
          <Columns2 />
        </button>
      </Tooltip>
    </>
  );
}
function StatusBar({ state }: { state: ViewState }) {
  return (
    <footer>
      <button
        id="connection"
        className="connection"
        data-phase={state.connection.phase}
        title={state.connection.message}
        onClick={() => show({ kind: 'settings' })}
      >
        <i />
        <span>{connectionLabels[state.connection.phase]}</span>
      </button>
      <span id="session">{state.mode === 'live' ? state.session : ''}</span>
    </footer>
  );
}
