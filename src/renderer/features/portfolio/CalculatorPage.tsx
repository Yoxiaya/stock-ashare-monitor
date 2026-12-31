import { useState } from 'react';
import { Select } from 'antd';
import type { ViewState } from '@/shared/domain';
import type { CalculatorTab } from './calculator-draft';
import type { Portfolio } from './portfolio-model';
import { TradingCalculator } from './TradingCalculator';
import { ToolHeader } from './ToolHeader';
import ui from './tools.module.css';

interface Props {
  state: ViewState;
  portfolio: Portfolio;
  tab: CalculatorTab;
  symbol?: string;
  back: () => void;
}

export function CalculatorPage({ state, portfolio, tab, symbol, back }: Props) {
  const [selected, setSelected] = useState(symbol ?? '');
  const holdings = state.hidePositions ? [] : portfolio.rows;
  const current = holdings.find(row => row.symbol === selected);
  const choices = holdings.map(row => ({ value: row.symbol, label: row.name + ' · ' + row.symbol }));
  const picker =
    !symbol && choices.length > 0 ? (
      <Select
        aria-label="关联持仓"
        className={ui.picker}
        showSearch
        optionFilterProp="label"
        options={[{ value: '', label: '自由试算 · 可关联持仓' }, ...choices]}
        value={selected}
        onChange={setSelected}
      />
    ) : null;
  return (
    <section className={ui.page} aria-label="交易工具">
      {selected && !current ? (
        <>
          <ToolHeader tab={tab} back={back} />
          {picker}
          <p>持仓已隐藏或已清仓，请返回重新选择。</p>
        </>
      ) : (
        <TradingCalculator
          funds={portfolio.funds}
          key={selected || 'manual'}
          tab={tab}
          back={back}
          name={current?.name}
          book={current?.book}
          mode={state.mode}
          quote={current && state.quotes[current.symbol]}
          connected={state.connection.phase === 'connected'}
        >
          {picker}
        </TradingCalculator>
      )}
    </section>
  );
}
