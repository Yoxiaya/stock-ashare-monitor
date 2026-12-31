import { useState } from 'react';
import { Input } from 'antd';
import { minuteClock, holdingPrice } from '@/renderer/format';
import { timeSource } from '@/shared/positions';
import type { TradeForm } from './useTradeForm';
import type { Editor } from './portfolio-model';
import css from './TradeTime.module.css';

function title(form: TradeForm, editor: Editor) {
  const { trade } = editor;
  if (form.time) return form.time + ' · 手填';
  if (form.estimatedAt) return minuteClock.format(form.estimatedAt) + ' · 估算';
  if (form.loading) return '匹配中…';
  if (trade) return minuteClock.format(trade.timing?.at ?? trade.at) + ' · ' + timeSource(trade);
  return form.enabled ? '待确认' : '保存时记录';
}
function Candidates({ form }: { form: TradeForm }) {
  const { candidates, estimatedAt, choose, error, sampled } = form;
  if (!form.enabled) return null;
  if (form.loading)
    return (
      <button type="button" onClick={() => choose(null)}>
        跳过匹配，保留流水时间
      </button>
    );
  if (!candidates.length) return <small>{error || '未找到相符价格'}，可手填或保留原时间。</small>;
  return (
    <>
      <small>{sampled ? '分时同价采样' : '一分钟高低价匹配'} · 仅调整图上位置</small>
      <div className={css.list}>
        {candidates.map((point, index) => (
          <button
            type="button"
            key={point.t}
            aria-pressed={estimatedAt === point.t}
            onClick={() => choose(point.t)}
          >
            {minuteClock.format(point.t)}{' '}
            <span>
              {point.low != null && point.high != null
                ? holdingPrice(point.low) + '–' + holdingPrice(point.high)
                : holdingPrice(point.p)}
            </span>
            {index === 0 ? ' 推荐' : ''}
          </button>
        ))}
      </div>
      <button type="button" onClick={() => choose(null)}>
        不使用估算
      </button>
    </>
  );
}
export function TradeTime({ form, editor }: { form: TradeForm; editor: Editor }) {
  const { trade } = editor;
  const [expanded, expand] = useState(editor.timeMode !== undefined);
  const original = trade && trade.kind !== 'opening' ? minuteClock.format(trade.at) : '';
  return (
    <details
      className={'trade-time ' + css.panel}
      open={expanded}
      onToggle={event => expand(event.currentTarget.open)}
    >
      <summary>
        成交时间 · {title(form, editor)}{' '}
        <button
          type="button"
          disabled={!form.code || !form.price || form.loading}
          onClick={event => {
            event.preventDefault();
            expand(true);
            form.rematch();
          }}
        >
          重新匹配
        </button>
      </summary>
      <div className={css.controls}>
        <Input
          id="position-time"
          aria-label="成交时间（北京时间）"
          type="time"
          value={form.time}
          onChange={event => form.setTime(event.target.value)}
        />
        <span>北京时间</span>
      </div>
      <small>{original ? '原流水 ' + original + ' · ' : ''}手填后保存会按成交时间重排流水。</small>
      <ConfirmTime form={form} editor={editor} />
      <Candidates form={form} />
    </details>
  );
}

function ConfirmTime({ form, editor }: { form: TradeForm; editor: Editor }) {
  const { trade } = editor;
  const saved =
    trade && trade.kind !== 'opening' && trade.timing?.source !== 'manual'
      ? (trade.timing?.at ?? trade.at)
      : undefined;
  const candidate = form.estimatedAt ?? saved;
  if (!candidate || form.time || form.loading) return null;
  const value = minuteClock.format(candidate);
  return (
    <button type="button" onClick={() => form.setTime(value)}>
      确认 {value} 为实际成交时间
    </button>
  );
}
