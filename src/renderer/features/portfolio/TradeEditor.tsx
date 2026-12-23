import { resolveSecurity, securityName } from '../../security-search';
import { SecurityInput } from '../../components/security-input';
import { useState } from 'react';

import { Button, Input, InputNumber, Modal, Segmented } from 'antd';

import { chinaClock, type ViewState } from '../../../shared/domain';
import { needsFee, canChangeEntry, quantityOf, type TradeKind } from '../../../shared/positions';
import { notify, run } from '../../store/store';
import { amount, int, minuteClock } from '../../format';
import ui from '../../app/shell.module.css';
import { kinds, type Editor } from './portfolio-model';
export function TradeEditor({
  state,
  editor,
  close,
}: {
  state: ViewState;
  editor: Editor;
  close: () => void;
}) {
  const { trade, book } = editor;
  const [kind, setKind] = useState(editor.kind);
  const [customName, setCustomName] = useState('');
  const [symbol, setSymbol] = useState(book?.symbol ?? '');
  const chooseEntry = !book || (trade && canChangeEntry(book, trade.id));
  const buyLabel = trade && trade.day !== chinaClock(Date.now()).date ? '录入日买入' : '今日买入';
  const available = book && !trade ? quantityOf(book) : 0;
  const [quantity, setQuantity] = useState<number | null>(trade?.quantity ?? null);
  const [price, setPrice] = useState<number | null>(trade?.price ?? null);
  const [fee, setFee] = useState<number | null>(trade && !needsFee(trade) ? trade.fee : null);
  const [time, setTime] = useState(trade && trade.kind !== 'opening' ? minuteClock.format(trade.at) : '');
  const separateFee = kind !== 'opening' || !!fee;
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  let code = '';
  try {
    code = resolveSecurity(symbol);
  } catch {
    /* 输入过程中允许不完整的代码 */
  }
  const stock = state.stocks.find(s => s.symbol === code);
  const quote = state.quotes[code];
  const name = stock?.name || book?.name || customName.trim() || securityName(code);
  const title = trade ? '编辑' + kinds[kind] : !book ? '添加持仓' : kind === 'sell' ? '减仓' : '加仓';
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
      executionTime: kind === 'opening' ? undefined : time || undefined,
      trade: { kind, quantity, price, fee: fee ?? 0, feePending: kind !== 'opening' && fee == null },
    });
    setBusy(false);
    if (message) {
      setError(message);
      return;
    }
    close();
    notify('持仓已保存');
  }
  return (
    <Modal
      open
      centered
      width={324}
      className={ui.dialog}
      title={title}
      footer={null}
      onCancel={close}
      maskClosable={!busy}
      closable={!busy}
      keyboard={!busy}
    >
      <form
        className="trade-editor"
        onSubmit={e => {
          e.preventDefault();
          void save();
        }}
      >
        {chooseEntry && (
          <Segmented
            block
            options={[
              { label: '已有持仓', value: 'opening' },
              { label: buyLabel, value: 'buy' },
            ]}
            value={kind}
            onChange={value => {
              if (kind === 'opening' && !fee) setFee(null);
              setKind(value as TradeKind);
            }}
          />
        )}
        {!book && (
          <SecurityInput
            id="position-symbol"
            stocks={state.stocks}
            value={symbol}
            onChange={value => {
              setSymbol(value);
              setCustomName('');
            }}
          />
        )}
        {!book && code && !stock?.name && !securityName(code) && (
          <Input
            aria-label="股票名称"
            placeholder="名称（可选，实盘自动获取）"
            maxLength={40}
            value={customName}
            onChange={e => setCustomName(e.target.value)}
          />
        )}
        <div className="trade-symbol">
          <b>{name || code || '输入代码后匹配名称'}</b>
          {name && ' ' + code}
          {quote && <span>现价 {amount(quote.price, quote.symbol)}</span>}
        </div>
        {kind === 'sell' && !trade && !state.hidePositions && (
          <div className="trade-balance">
            持有 {int.format(available)} 股
            <button type="button" onClick={() => setQuantity(available)}>
              全部减仓
            </button>
          </div>
        )}
        <label>
          {kind === 'opening' ? '持仓' : kinds[kind]}数量（股）
          <InputNumber
            id="position-quantity"
            controls={false}
            min={1}
            max={1000000000}
            placeholder="请输入股数"
            value={quantity}
            onChange={setQuantity}
          />
        </label>
        <label>
          {kind === 'opening' ? (separateFee ? '不含费均价' : '平均成本价') : '成交价'}（元）
          <InputNumber
            id="position-price"
            controls={false}
            min={0.0001}
            precision={4}
            placeholder="每股价格"
            value={price}
            onChange={setPrice}
          />
        </label>
        {kind !== 'opening' && (
          <label>
            成交时间（北京时间，默认当前）
            <Input id="position-time" type="time" value={time} onChange={e => setTime(e.target.value)} />
          </label>
        )}
        {separateFee && (
          <label>
            交易费用（元，可次日补填）
            <InputNumber
              id="position-fee"
              controls={false}
              min={0}
              precision={2}
              placeholder="留空待补，免手续费填 0"
              value={fee}
              onChange={setFee}
            />
          </label>
        )}
        <small>
          {trade && trade.day + ' · '}
          {kind === 'opening'
            ? separateFee
              ? '按昨收算当日盈亏，费用另计。'
              : '开盘前已持有，按昨收算当日盈亏。成本价需含费用。'
            : kind === 'buy'
              ? '按成交价和费用算买入当天的盈亏。'
              : '按卖出净额计算，仅记账。'}
        </small>
        {error && <p role="alert">{error}</p>}
        <Button id="position-save" type="primary" htmlType="submit" block loading={busy}>
          保存
        </Button>
      </form>
    </Modal>
  );
}
