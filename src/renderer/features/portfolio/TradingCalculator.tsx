import { RoundCash } from './funds/CashPreview';
import type { FundsSummary } from '@/shared/domain/portfolio/funds';
import type { ReactNode } from 'react';
import type { CalculatorTab } from './calculator-draft';
import { ToolHeader } from './ToolHeader';
import { Segmented } from 'antd';
import { int } from '@/renderer/format';
import { quantityOf } from '@/shared/domain/portfolio/trade';
import type { PositionBook, Trade } from '@/shared/domain/portfolio/types';
import type { MarketProps } from './TargetPrice';
import { RoundTripPreview } from './RoundTripPreview';
import { PositionCalculator } from './PositionCalculator';
import { useCalculatorForm, type CalculatorForm, type CalculatorSeed } from './useCalculatorForm';
import ui from './trade.module.css';

interface Props extends MarketProps {
  funds?: FundsSummary;
  seed?: CalculatorSeed;
  tab: CalculatorTab;
  back?: () => void;
  children?: ReactNode;
  book?: PositionBook;
  name?: string;
  trade?: Trade;
}

function CalculatorTools({ form }: { form: CalculatorForm }) {
  return (
    <div className={ui.calculatorTools}>
      <Segmented
        block
        options={['普通股票', 'ETF']}
        value={form.isFund ? 'ETF' : '普通股票'}
        onChange={value => form.setFund(value === 'ETF')}
      />
      <button type="button" onClick={form.reset}>
        重置
      </button>
    </div>
  );
}

export function TradingCalculator(props: Props) {
  const { book, name, trade, quote, mode, connected, seed, tab, back, children, funds } = props;
  const form = useCalculatorForm(mode, tab, book, trade, seed);
  const validQuote =
    quote &&
    quote.symbol === book?.symbol &&
    Number.isFinite(quote.at) &&
    Number.isFinite(quote.price) &&
    quote.price > 0
      ? quote
      : undefined;
  const market = { mode, connected, quote: validQuote };
  return (
    <div className="trade-editor">
      {back && <ToolHeader tab={form.tab} back={form.tab === tab ? back : () => form.setTab(tab)} />}
      {children}
      {book ? (
        <div className="trade-symbol">
          <b>{name || book.symbol}</b> ·{' '}
          {trade && form.tab === '做 T'
            ? trade.day + ' 流水'
            : '持有 ' + int.format(quantityOf(book)) + ' 股'}
        </div>
      ) : (
        <CalculatorTools form={form} />
      )}
      {form.warning && <small role="alert">{form.warning}</small>}
      {!back && form.tab !== tab && (
        <button className="fee-back" onClick={() => form.setTab(tab)}>
          ‹ 返回目标成本反推
        </button>
      )}
      {form.tab === '做 T' ? (
        <RoundTripPreview form={form} market={market} />
      ) : (
        <PositionCalculator funds={funds} form={form} market={market} />
      )}
      {funds && form.tab === '做 T' && <RoundCash form={form} funds={funds} />}
    </div>
  );
}
