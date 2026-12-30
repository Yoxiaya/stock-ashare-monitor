import type { ClosedCycle } from '@/shared/positions';
import { amount, holdingPrice, int, minuteClock, percent, signedAmount, trend } from '@/renderer/format';
import { kinds } from '../portfolio-model';
import css from './closed.module.css';

function TradeLine({ trade }: { trade: ClosedCycle['trades'][number] }) {
  return (
    <div className={css.trade}>
      <span>
        {trade.day} {trade.kind !== 'opening' && minuteClock.format(trade.at)}
      </span>
      <span>{kinds[trade.kind]}</span>
      <b>
        {holdingPrice(trade.price)} × {int.format(trade.quantity)} 股
      </b>
      <small>
        {trade.estimated ? '预估费用' : '费用'} {amount(trade.fee)}
      </small>
    </div>
  );
}

export function ClosedDetail({ cycle, onHistory }: { cycle: ClosedCycle; onHistory: () => void }) {
  return (
    <>
      <section className={css.card}>
        <b>
          {cycle.name} · {cycle.symbol}
        </b>
        <div className={css.line}>
          {cycle.start} 至 {cycle.end}
          <span>{cycle.trades.length} 笔</span>
        </div>
        <div className={trend(cycle.net)}>
          <strong>{signedAmount(cycle.net)}</strong> {percent(cycle.returnPct)} {cycle.estimated && '预估'}
        </div>
        <div className={css.line}>
          {cycle.opening ? '自录入起' : '持有天数'}
          <b>{cycle.days} 天</b>
        </div>
        <div className={css.line}>
          {cycle.opening ? '期初成本及买入' : '累计买入'}
          <b>{amount(cycle.bought)}</b>
        </div>
        <div className={css.line}>
          累计卖出<b>{amount(cycle.sold)}</b>
        </div>
        <div className={css.line}>
          交易费用<b>{amount(cycle.fees)}</b>
        </div>
        <div className={css.line}>
          最大净投入<b>{amount(cycle.peak)}</b>
        </div>
      </section>
      <div className={css.line}>
        <h3>本轮交易流水</h3>
        <button className="icon-button" style={{ width: 'auto' }} onClick={onHistory}>
          成本变化 ›
        </button>
      </div>
      {cycle.trades.toReversed().map(trade => (
        <TradeLine trade={trade} key={trade.id} />
      ))}
    </>
  );
}
