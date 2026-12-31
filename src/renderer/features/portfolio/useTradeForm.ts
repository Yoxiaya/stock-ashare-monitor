import { useTradeTiming } from './useTradeTiming';
import { useState } from 'react';
import { resolveSecurity, securityName } from '@/renderer/security-search';
import { isExchangeFund, type ViewState } from '@/shared/domain';
import { estimateTradeFee, needsFee, type Trade } from '@/shared/positions';
import { notify, run } from '@/renderer/store/store';
import type { Editor } from './portfolio-model';

export interface TradeEditorProps {
  state: ViewState;
  editor: Editor;
  close: () => void;
  busy: boolean;
  setBusy: (value: boolean) => void;
}

function resolveInput(symbol: string) {
  try {
    return resolveSecurity(symbol);
  } catch {
    // 输入尚未完成时不估算，提交时由表单提示。
    return '';
  }
}

function initialFee(trade?: Trade) {
  if (!trade || trade.kind === 'opening' || trade.feeSource === 'estimated') return undefined;
  return needsFee(trade) ? null : trade.fee;
}

function useTradeFees(
  trade: Trade | undefined,
  kind: Trade['kind'],
  code: string,
  price: number | null,
  quantity: number | null,
) {
  const [openingFee, setOpeningFee] = useState<number | null>(trade?.kind === 'opening' ? trade.fee : null);
  // undefined 跟随估算，null 明确留空待补，0 表示已确认免收。
  const [override, setOverride] = useState(() => initialFee(trade));

  const estimate = code ? estimateTradeFee({ kind, price, quantity, isFund: isExchangeFund(code) }) : null;
  const isAutomatic = override === undefined && kind !== 'opening';
  const fee = kind === 'opening' ? openingFee : override === undefined ? estimate : override;
  const [wasEdited, setWasEdited] = useState(false);
  function setFee(value: number | null) {
    if (kind === 'opening') return setOpeningFee(value);
    setWasEdited(true);
    setOverride(value);
  }
  const feeSource: Trade['feeSource'] =
    kind === 'opening' || fee == null
      ? undefined
      : isAutomatic
        ? 'estimated'
        : wasEdited
          ? 'confirmed'
          : trade?.feeSource;
  const separateFee = kind !== 'opening' || (trade?.kind === 'opening' && trade.fee > 0);

  return {
    fee,
    feeSource,
    setFee,
    estimate,
    isAutomatic,
    recalculate: () => setOverride(undefined),
    separateFee,
  };
}

export function useTradeForm({ state, editor }: TradeEditorProps) {
  const { trade, book } = editor;
  const [kind, setKind] = useState(editor.kind);
  const [customName, setCustomName] = useState('');
  const [symbol, setSymbol] = useState(book?.symbol ?? '');
  const [quantity, setQuantity] = useState<number | null>(trade?.quantity ?? null);
  const [price, setPrice] = useState<number | null>(trade?.price ?? null);

  const code = resolveInput(symbol);
  const fees = useTradeFees(trade, kind, code, price, quantity);
  const timing = useTradeTiming(state, editor, kind, code, price);
  const stock = state.stocks.find(s => s.symbol === code);
  const quote = state.quotes[code];
  const name = stock?.name || book?.name || customName.trim() || securityName(code);

  return {
    kind,
    setKind,
    symbol,
    setSymbol,
    customName,
    setCustomName,
    quantity,
    setQuantity,
    price,
    setPrice,
    ...fees,
    ...timing,
    code,
    stock,
    quote,
    name,
  };
}
export type TradeForm = ReturnType<typeof useTradeForm>;

export function useTradeSave({ state, editor, close, busy, setBusy }: TradeEditorProps, form: TradeForm) {
  const { trade } = editor;
  const { kind, quantity, price, code, name, time, fee } = form;
  const [error, setError] = useState('');
  async function save() {
    if (busy) return;
    if (!code) {
      setError('请选择股票或 ETF，或输入沪深代码。');
      return;
    }
    if (!quantity || !price) {
      setError('请填写数量和价格。');
      return;
    }
    setBusy(true);
    const message = await run({
      type: 'position',
      mode: state.mode,
      action: 'record',
      symbol: code,
      name,
      editId: trade?.id,
      estimatedAt: form.estimatedAt,
      executionTime: kind === 'opening' ? undefined : time || undefined,
      trade: {
        kind,
        quantity,
        price,
        feeSource: form.feeSource,
        fee: fee ?? 0,
        feePending: kind !== 'opening' && fee == null,
      },
    });
    setBusy(false);
    if (message) {
      setError(message);
      return;
    }
    close();
    notify('持仓已保存');
  }
  return { save, error, busy };
}
