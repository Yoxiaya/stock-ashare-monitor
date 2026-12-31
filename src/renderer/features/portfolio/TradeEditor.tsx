import { TradeTime } from './TradeTime';
import { fundsSummary } from '@/shared/domain/portfolio/funds';
import { TradeFee } from './TradeFee';
import type { CalculatorSeed } from './useCalculatorForm';
import { securityName } from '@/renderer/security-search';
import { SecurityInput } from '@/renderer/components/security-input';
import { Button, Input, InputNumber, Segmented } from 'antd';
import { chinaClock } from '@/shared/domain';
import { canChangeEntry, quantityOf, type TradeKind } from '@/shared/positions';
import { amount, int } from '@/renderer/format';
import { kinds, type Editor } from './portfolio-model';
import { useTradeForm, useTradeSave, type TradeForm, type TradeEditorProps } from './useTradeForm';

const MAX_QUANTITY = 1_000_000_000;
const PRICE_DECIMALS = 4;
const MIN_PRICE = 10 ** -PRICE_DECIMALS;
type FieldsProps = Pick<TradeEditorProps, 'state' | 'editor'> & { form: TradeForm };

function SecurityFields({ form, state, editor }: FieldsProps) {
  const { symbol, setSymbol, setCustomName, customName, code, stock, quote, name } = form;
  const { book } = editor;
  return (
    <>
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
    </>
  );
}

function TradeAmounts({ form, editor, state }: FieldsProps) {
  const { kind, quantity, setQuantity, price, setPrice, separateFee } = form;
  const { book, trade } = editor;
  const available = book && !trade ? quantityOf(book) : 0;
  return (
    <>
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
          max={MAX_QUANTITY}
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
          min={MIN_PRICE}
          precision={PRICE_DECIMALS}
          placeholder="每股价格"
          value={price}
          onChange={setPrice}
        />
      </label>
    </>
  );
}

function TradeOptions({ form, editor }: { form: TradeForm; editor: Editor }) {
  const { kind, separateFee } = form;
  const { trade } = editor;
  return (
    <>
      {separateFee && <TradeFee form={form} />}
      {kind !== 'opening' && <TradeTime form={form} editor={editor} />}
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
    </>
  );
}

function EntrySelector({ form, editor }: { form: TradeForm; editor: Editor }) {
  const { trade, book } = editor;
  const { kind, setKind } = form;
  const chooseEntry = !book || (trade && canChangeEntry(book, trade.id));
  const buyLabel = trade && trade.day !== chinaClock(Date.now()).date ? '录入日买入' : '今日买入';
  if (!chooseEntry) return null;
  return (
    <Segmented
      block
      options={[
        { label: '已有持仓', value: 'opening' },
        { label: buyLabel, value: 'buy' },
      ]}
      value={kind}
      onChange={value => setKind(value as TradeKind)}
    />
  );
}

export function TradeEditor(props: TradeEditorProps & { openCalculator: (seed: CalculatorSeed) => void }) {
  const { editor, state } = props;
  const form = useTradeForm(props);
  const { save, busy, error } = useTradeSave(props, form);
  const fields = { form, state, editor };
  return (
    <form
      className="trade-editor"
      onSubmit={e => {
        e.preventDefault();
        void save();
      }}
    >
      <EntrySelector form={form} editor={editor} />
      <SecurityFields {...fields} />
      <TradeAmounts {...fields} />
      {editor.book && !editor.trade && form.kind === 'buy' && !state.hidePositions && (
        <button
          type="button"
          className="fee-back"
          onClick={() => props.openCalculator({ price: form.price, count: form.quantity })}
        >
          目标成本反推 ›
        </button>
      )}
      <BalanceNotice {...fields} />
      <TradeOptions form={form} editor={editor} />
      {error && <p role="alert">{error}</p>}
      <Button
        id="position-save"
        type="primary"
        htmlType="submit"
        block
        loading={busy}
        disabled={form.loading}
      >
        {form.loading ? '匹配中…' : '保存'}
      </Button>
    </form>
  );
}

function BalanceNotice({ state, editor, form }: FieldsProps) {
  if (!state.funds || state.hidePositions || editor.trade) return null;
  if (form.kind === 'opening') return <small>按持仓成本转入本金，不扣可用资金。</small>;
  if (form.kind !== 'buy' || !form.price || !form.quantity) return null;
  const required = form.price * form.quantity + (form.fee ?? 0);
  const available = fundsSummary(state.funds, state.positions, null).cash;
  return required > available ? <small role="alert">可用资金不足，仍可保存并在资金管理中核对。</small> : null;
}
