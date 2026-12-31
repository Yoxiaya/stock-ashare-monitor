import { Modal, Button } from 'antd';
import type { ViewState } from '@/shared/domain';
import { timeSource } from '@/shared/positions';
import { holdingPrice, amount, minuteClock } from '@/renderer/format';
import { PortfolioDialog } from '../../portfolio/PortfolioDialog';
import { selectPortfolio, kinds } from '../../portfolio/portfolio-model';
import type { MarkerActions } from '../hooks/useMarkerActions';
export function MarkerDialog({ control, state }: { control: MarkerActions; state: ViewState }) {
  const { book, actions, selection, selected, close, choose } = control;
  if (!book) return null;
  if (actions.editor)
    return <PortfolioDialog actions={actions} portfolio={selectPortfolio(state, Date.now())} state={state} />;
  if (!selection || !selected.length) return null;
  const details = selection.key === 'details';
  return (
    <Modal
      centered
      width={320}
      open
      title={details ? '交易详情' : '选择交易流水'}
      onCancel={close}
      footer={null}
      styles={{ body: { maxHeight: '52vh', overflowY: 'auto', fontSize: 12 } }}
    >
      {selected.map(trade => (
        <section key={trade.id}>
          <b>
            {trade.day} · {kinds[trade.kind]} {trade.quantity} 股 × {holdingPrice(trade.price)}
          </b>
          <p>
            图上 {minuteClock.format(trade.timing?.at ?? trade.at)} · {timeSource(trade)}　流水{' '}
            {minuteClock.format(trade.at)}
          </p>
          {details && (
            <p>
              成交金额 {amount(trade.quantity * trade.price)}　费用{' '}
              {trade.feePending ? '待补' : amount(trade.fee)}
            </p>
          )}
          <Button size="small" onClick={() => choose(details ? 'edit' : selection.key, trade)}>
            {details ? '编辑流水' : '选择此笔'}
          </Button>
        </section>
      ))}
    </Modal>
  );
}
