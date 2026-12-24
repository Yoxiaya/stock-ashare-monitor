import { securityName } from '@/renderer/security-search';
import { SecurityInput } from '@/renderer/components/security-input';
import { Button, Input, InputNumber, Segmented } from 'antd';
import { chinaClock } from '@/shared/domain';
import { canChangeEntry, quantityOf, type TradeKind } from '@/shared/positions';
import { amount, int, minuteClock } from '@/renderer/format';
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

function TradeFee({ form }: { form: TradeForm }) {
  const { kind, fee, setFee, isAutomatic, estimate, recalculate } = form;
  return (
    <div className="trade-fee">
      <div className="fee-label">
        <label htmlFor="position-fee">交易费用（元）{isAutomatic && ' · 预估'}</label>
        {kind !== 'opening' && fee != null && form.feeSource !== 'confirmed' && (
          <button type="button" onClick={() => setFee(fee)}>
            确认金额
          </button>
        )}
        {form.feeSource === 'confirmed' && <small>已确认</small>}
      </div>
      <div className="trade-fee-input">
        <InputNumber
          id="position-fee"
          controls={false}
          min={0}
          precision={2}
          placeholder="留空待补，免手续费填 0"
          value={fee}
          onChange={value => setFee(value)}
        />

        {kind !== 'opening' && (
          <Button
            htmlType="button"
            disabled={estimate == null}
            onClick={recalculate}
            title="按佣金万2.5、最低5元重新估算并恢复自动计算"
          >
            计算
          </Button>
        )}
      </div>
    </div>
  );
}

function TradeOptions({ form, editor }: { form: TradeForm; editor: Editor }) {
  const { kind, separateFee, time, setTime } = form;
  const { trade } = editor;
  const originalTime = trade && trade.kind !== 'opening' ? minuteClock.format(trade.at) : null;
  return (
    <>
      {separateFee && <TradeFee form={form} />}
      {kind !== 'opening' && (
        <details className="trade-time">
          <summary>成交时间 · {time || originalTime || '保存时自动记录'}</summary>
          <Input
            id="position-time"
            aria-label="成交时间（北京时间）"
            type="time"
            value={time || originalTime || ''}
            onChange={event => setTime(event.target.value)}
          />
        </details>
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

export function TradeEditor(props: TradeEditorProps) {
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
      <TradeOptions form={form} editor={editor} />
      {error && <p role="alert">{error}</p>}
      <Button id="position-save" type="primary" htmlType="submit" block loading={busy}>
        保存
      </Button>
    </form>
  );
}
