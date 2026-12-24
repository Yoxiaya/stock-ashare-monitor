import { AutoComplete } from 'antd';
import type { Stock } from '@/shared/domain';
import { useMemo } from 'react';
import { securityMatches, securityName } from '@/renderer/security-search';

type Props = { id?: string; value?: string; onChange?: (value: string) => void; stocks: Stock[] };

export function SecurityInput({ id, value = '', onChange, stocks }: Props) {
  const options = useMemo(
    () =>
      securityName(value)
        ? []
        : securityMatches(value, stocks).map(({ symbol, name }) => ({
            value: symbol,
            label: symbol.slice(3) + ' ' + name,
          })),
    [value, stocks],
  );
  return (
    <AutoComplete
      id={id}
      autoFocus
      placeholder="股票 / ETF 名称、简拼或代码"
      style={{ width: '100%' }}
      value={value}
      onChange={onChange}
      defaultOpen={!!value && !securityName(value)}
      options={options}
      listHeight={112}
      defaultActiveFirstOption={false}
    />
  );
}
