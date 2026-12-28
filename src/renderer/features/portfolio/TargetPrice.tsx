import { InputNumber } from 'antd';
import { amount, clock, holdingPrice, percent, signedAmount, trend } from '@/renderer/format';
import { chinaClock, staleAfter, type Mode, type Quote } from '@/shared/domain/market';
import { evaluateExit, findTargetPrice, type TargetPlan } from '@/shared/domain/portfolio/target-price';
import ui from './trade.module.css';

export interface MarketProps {
  quote?: Quote;
  mode: Mode;
  connected?: boolean;
}

const presets = [0, 10, 20, 50];

interface TargetInputProps {
  value: number | null;
  onChange: (value: number | null) => void;
}

export function TargetInput({ value, onChange }: TargetInputProps) {
  return (
    <div className={ui.targetInput}>
      <label htmlFor="round-target">目标净盈利（元）</label>
      <InputNumber
        id="round-target"
        min={0}
        controls={false}
        precision={2}
        placeholder="自定义"
        value={value}
        onChange={onChange}
      />
      <div className={ui.presets}>
        {presets.map(target => (
          <button key={target} aria-pressed={value === target} onClick={() => onChange(target)}>
            {target ? target + ' 元' : '保本'}
          </button>
        ))}
      </div>
    </div>
  );
}

function quoteLabel({ mode, quote, connected }: MarketProps & { quote: Quote }) {
  if (quote.suspended) return '停牌';
  if (mode === 'demo') return '模拟';
  if (!connected) return '已断开';
  if (Date.now() - quote.at > staleAfter) return '历史报价';
  return quote.snapshot ? '快照' : '推送';
}

function QuoteDetails({ plan, targetPrice, quote }: { plan: TargetPlan; targetPrice: number; quote: Quote }) {
  const result = evaluateExit(plan, quote.price);
  const distance = Math.abs(targetPrice - quote.price);
  const direction = plan.first === 'buy' ? '需涨' : '需跌';
  return (
    <>
      <div>
        按此价净盈亏 <strong className={trend(result.net)}>{signedAmount(result.net)} 元</strong>
      </div>
      <small>
        {result.reached
          ? '该报价已达到目标'
          : `${direction} ${holdingPrice(distance)} 元（${((distance / quote.price) * 100).toFixed(2)}%）`}
      </small>
    </>
  );
}

export function QuoteReference({
  quote,
  comparison,
  ...market
}: MarketProps & {
  comparison?: { plan: TargetPlan; targetPrice: number };
}) {
  if (!quote) return <small>暂无报价，可手动填写价格。</small>;
  const date = chinaClock(quote.at).date.slice(5);
  return (
    <div className={ui.preview} aria-label="行情参考">
      <div>
        <small>
          {quoteLabel({ ...market, quote })} · {date} {clock.format(quote.at)}
        </small>
        <b>{holdingPrice(quote.price)}</b>
      </div>
      {comparison && <QuoteDetails {...comparison} quote={quote} />}
    </div>
  );
}

export function TargetPrice({ plan, ...market }: MarketProps & { plan: TargetPlan }) {
  let result;
  try {
    result = findTargetPrice(plan);
  } catch (error) {
    return <small role="alert">{error instanceof Error ? error.message : '请检查目标金额。'}</small>;
  }
  const buyFirst = plan.first === 'buy';
  const move = ((result.price - plan.price) / plan.price) * 100;
  return (
    <>
      <div className={ui.preview} aria-live="polite">
        <div>
          {buyFirst ? '最低卖出价' : '最高买回价'} <b>{holdingPrice(result.price)}</b>
        </div>
        <div>
          价差 / 涨跌幅{' '}
          <span>
            {Number(result.spread.toFixed(4))} / {percent(move)}
          </span>
        </div>
        <div>
          买入费 / 卖出费{' '}
          <span>
            {amount(buyFirst ? plan.fee : result.fee)} / {amount(buyFirst ? result.fee : plan.fee)}
          </span>
        </div>
        <div>
          预计净盈亏 <strong className={trend(result.net)}>{signedAmount(result.net)} 元</strong>
        </div>
      </div>
      {'symbol' in plan && <QuoteReference {...market} comparison={{ plan, targetPrice: result.price }} />}
    </>
  );
}
