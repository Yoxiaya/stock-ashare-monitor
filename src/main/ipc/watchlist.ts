import { randomUUID } from 'node:crypto';

import { moveMember, normalizeSymbol, validSort } from '../../shared/domain';
import type { Command, Group, Stock } from '../../shared/domain';

import { type Saved, sample } from '../database/profile';

export function requireStock(saved: Saved, symbol: string): Stock {
  const stock = saved.stocks.find(item => item.symbol === symbol);
  if (!stock) throw new Error('请先添加股票到自选。');
  return stock;
}

export function updateWatchlist(input: Command, saved: Saved, gcStocks: () => void, simulate: () => void) {
  function requireGroup(id: string): Group {
    const group = saved.groups.find(item => item.id === id);
    if (!group) throw new Error('分组不存在或已被删除。');
    return group;
  }

  function requireGroupName(name: string): string {
    const value = name.trim().slice(0, 24);
    if (!value) throw new Error('请输入分组名称。');
    return value;
  }

  switch (input.type) {
    case 'add': {
      const symbol = normalizeSymbol(input.symbol);
      const existing = saved.stocks.find(stock => stock.symbol === symbol);
      if (existing?.pinned) throw new Error('这只股票已在自选中。');
      if (existing) {
        // 取消关注过的股票重新加入首页自选，移到自选末尾保持顺序可预期。
        saved.stocks = saved.stocks.filter(stock => stock.symbol !== symbol);
        saved.stocks.push({ ...existing, pinned: true });
      } else {
        const name =
          input.name.trim().slice(0, 40) || sample.find(stock => stock.symbol === symbol)?.name || '';
        saved.stocks.push({ symbol, name, pinned: true });
      }
      simulate();
      break;
    }
    case 'remove': {
      const stock = requireStock(saved, input.symbol);
      stock.pinned = false;
      // 取消首页关注保留分组和持仓。
      gcStocks();
      break;
    }
    case 'watch-order': {
      const pinned = saved.stocks.filter(({ pinned }) => pinned);
      const unique = new Set(input.symbols);
      if (input.symbols.length !== pinned.length || pinned.some(({ symbol }) => !unique.has(symbol))) {
        throw new Error('自选顺序无效，请重试。');
      }
      const bySymbol = new Map(saved.stocks.map(stock => [stock.symbol, stock]));
      const unpinned = saved.stocks.filter(({ pinned }) => !pinned);
      saved.stocks = input.symbols
        .map(symbol => bySymbol.get(symbol))
        .filter((stock): stock is Stock => !!stock)
        .concat(unpinned);
      break;
    }
    case 'sort-mode': {
      if (!validSort(input.page, input.mode)) {
        throw new Error('无法识别排序方式。');
      }
      if (input.page === 'watch') saved.sorts.watch = input.mode;
      else saved.sorts[input.page] = input.mode;
      break;
    }
    case 'group-add': {
      const name = requireGroupName(input.name);
      if (saved.groups.some(group => group.name === name)) throw new Error('已有同名分组。');
      saved.groups.push({ id: randomUUID(), name, symbols: [], collapsed: true });
      break;
    }
    case 'group-rename': {
      const group = requireGroup(input.id);
      const name = requireGroupName(input.name);
      if (saved.groups.some(item => item.id !== group.id && item.name === name))
        throw new Error('已有同名分组。');
      group.name = name;
      break;
    }
    case 'group-delete':
      // 只删除分组本身：成员的首页关注、其他分组归属都不受影响。
      saved.groups = saved.groups.filter(({ id }) => id !== input.id);
      gcStocks();
      break;
    case 'group-collapsed':
      requireGroup(input.id).collapsed = input.collapsed === true;
      break;
    case 'groups-collapse':
      for (const group of saved.groups) group.collapsed = input.collapsed === true;
      break;
    case 'group-order': {
      const byId = new Map(saved.groups.map(group => [group.id, group]));
      if (input.ids.length !== saved.groups.length || saved.groups.some(({ id }) => !byId.has(id))) {
        throw new Error('分组顺序无效，请重试。');
      }
      saved.groups = input.ids.map(id => byId.get(id)).filter((group): group is Group => !!group);
      break;
    }
    case 'group-move': {
      const source = input.from ? requireGroup(input.from) : null;
      const target = requireGroup(input.to);
      requireStock(saved, input.symbol);
      moveMember(source, target, input.symbol, input.before);
      break;
    }
    case 'group-add-stock': {
      const group = requireGroup(input.id);
      const symbol = normalizeSymbol(input.symbol);
      if (group.symbols.includes(symbol)) throw new Error('这只股票已在此分组中。');
      if (!saved.stocks.some(stock => stock.symbol === symbol)) {
        const name =
          input.name.trim().slice(0, 40) || sample.find(stock => stock.symbol === symbol)?.name || '';
        saved.stocks.push({ symbol, name, pinned: false });
      }
      group.symbols.push(symbol);
      break;
    }
    case 'group-remove-stock': {
      const group = requireGroup(input.id);
      if (!group.symbols.includes(input.symbol)) throw new Error('这只股票不在此分组中。');
      group.symbols = group.symbols.filter(symbol => symbol !== input.symbol);
      gcStocks();
      break;
    }
    default:
      throw new Error('无法识别此操作。');
  }
}
