import { create } from 'zustand';
import type { Command, DesktopApi, DetailTab, Group, ViewState } from '@/shared/domain';

declare global {
  interface Window {
    desktop: DesktopApi;
  }
}

export type View = 'trend' | 'watch' | 'groups' | 'positions' | 'calendar' | 'tools' | 'detail';
export type Dialog =
  | { kind: 'settings' }
  | { kind: 'stock'; group?: Group; symbol?: string }
  | { kind: 'group'; group?: Group }
  | { kind: 'move'; symbol: string; from: string | null }
  | { kind: 'chart-settings' }
  | { kind: 'confirm'; title: string; description: string; command: Command };

// 水平线仅存会话内存（按股票），不写入偏好与运行时图表实例。
export const horizontalLines = new Map<string, Array<{ id: string; price: number }>>();

interface UiState {
  view: View;
  origin: 'watch' | 'groups' | 'positions' | 'trend';
  originGroup: string | null;
  selected: string;
  tab: DetailTab;
  search: string | null;
  dialog: Dialog | null;
  notice: string;
  // 进入大图时的页面：退出后还原，避免大图切股后丢失原详情页。
  chartReturnView: View;
}

export const useUi = create<UiState>(() => ({
  view: 'watch',
  origin: 'watch',
  originGroup: null,
  selected: '',
  tab: 'overview',
  search: null,
  dialog: null,
  notice: '',
  chartReturnView: 'watch',
}));
export const update = useUi.setState;
export const show = (dialog: Dialog | null) => update({ dialog });
export const search = () => update({ search: '', view: 'watch', dialog: null });

export function selectStock(
  state: ViewState,
  selected: string,
  origin: UiState['origin'],
  originGroup: string | null = null,
) {
  update({
    selected,
    origin,
    originGroup,
    view: state.layout === 'compact' || origin === 'positions' || origin === 'trend' ? 'detail' : origin,
  });
}

let timer: ReturnType<typeof setTimeout>;
export function notify(notice: string) {
  clearTimeout(timer);
  update({ notice });
  timer = setTimeout(() => update({ notice: '' }), 2600);
}

export async function run(command: Command) {
  try {
    return (await window.desktop.run(command)).error;
  } catch {
    return '应用连接暂不可用，请重试。';
  }
}

export async function act(command: Command, success?: string) {
  const error = await run(command);
  const message = error || success;
  if (message) notify(message);
}

export function toggleChart(isChartOpen: boolean) {
  return act(isChartOpen ? { type: 'exit-chart' } : { type: 'window-layout', layout: 'chart' });
}

export function pin(state: ViewState, symbol: string) {
  const stock = state.stocks.find(item => item.symbol === symbol);
  if (!stock?.pinned) return void act({ type: 'add', symbol, name: '' }, '已加入自选');
  show({
    kind: 'confirm',
    title: '取消关注',
    description: '从自选移除「' + (stock.name || symbol) + '」？分组和持仓将保留。',
    command: { type: 'remove', symbol },
  });
}

export function subscribe(receive: (state: ViewState) => void) {
  let received = false;
  const off = window.desktop.onState(state => {
    received = true;
    receive(state);
  });
  async function loadInitialState() {
    try {
      const initialState = await window.desktop.getState();
      if (!received) receive(initialState);
    } catch {
      if (!received) notify('读取本地数据失败，请重新启动');
    }
  }
  void loadInitialState();
  return () => {
    received = true;
    off();
  };
}
