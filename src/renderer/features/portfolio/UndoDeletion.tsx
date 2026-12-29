import { Button } from 'antd';
import type { Mode, UndoInfo } from '@/shared/domain';
import { act } from '@/renderer/store/store';

export function UndoDeletion({ mode, undo, busy }: { mode: Mode; undo?: UndoInfo; busy: boolean }) {
  if (!undo) return null;
  const command = { type: 'position', action: 'undo', mode, undoId: undo.id, symbol: undo.symbol } as const;
  return (
    <Button size="small" block disabled={busy} onClick={() => void act(command, '已撤销删除')}>
      撤销删除 · {undo.symbol} · {undo.count} 笔
    </Button>
  );
}
