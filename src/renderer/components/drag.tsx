import { useCallback, useState, type ReactNode } from 'react';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useDndContext,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { arrayMove } from '@dnd-kit/sortable';
import type { ViewState } from '@/shared/domain';
import { act } from '@/renderer/store/store';
import ui from '@/renderer/app/shell.module.css';

type Row = { kind: 'watch' | 'group' | 'member'; id: string; group?: string; label: string };
type Destination = { row: Row; edge: 'before' | 'after' | 'into' };
const identifier = (r: Row) => [r.kind, r.group, r.id].join(':');

function move(state: ViewState, source: Row, { row, edge }: Destination) {
  if (identifier(source) === identifier(row)) return;
  if (source.kind === 'member') {
    const to = row.kind === 'group' ? row.id : row.group;
    const group = state.groups.find(g => g.id === to);
    if (!group || !source.group) return;
    const ids = group.symbols.filter(id => id !== source.id);
    const index = ids.indexOf(row.id);
    const before = edge === 'into' || index === -1 ? null : (ids[index + Number(edge === 'after')] ?? null);
    void act({ type: 'group-move', from: source.group, to: group.id, symbol: source.id, before });
    return;
  }
  if (row.kind !== source.kind) return;
  const ids =
    source.kind === 'watch'
      ? state.stocks.filter(s => s.pinned).map(s => s.symbol)
      : state.groups.map(g => g.id);
  const from = ids.indexOf(source.id);
  const target = ids.indexOf(row.id);
  if (from < 0 || target < 0) return;
  const to = target + Number(edge === 'after') - Number(from < target);
  if (from === to) return;
  const order = arrayMove(ids, from, to);
  void act(
    source.kind === 'watch' ? { type: 'watch-order', symbols: order } : { type: 'group-order', ids: order },
  );
}

export function DragList({ state, children }: { state: ViewState; children: ReactNode }) {
  const [active, set] = useState<Row>();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={args =>
        pointerWithin(args).map(hit => {
          const rect = args.droppableRects.get(hit.id);
          const after =
            rect && args.pointerCoordinates && args.pointerCoordinates.y > rect.top + rect.height / 2;
          return { ...hit, data: { ...hit.data, after } };
        })
      }
      onDragStart={event => set(event.active.data.current?.row)}
      onDragCancel={() => set(undefined)}
      onDragEnd={event => {
        set(undefined);
        const source: Row | undefined = event.active.data.current?.row;
        const row: Row | undefined = event.over?.data.current?.row;
        if (!source || !row || !event.over) return;
        move(state, source, { row, edge: dropEdge(source, row, event.collisions?.[0]?.data?.after) });
      }}
    >
      {children}
      <DragOverlay
        dropAnimation={null}
        modifiers={[({ transform }) => ({ ...transform, y: transform.y + 22 })]}
      >
        {active && <div className={ui.preview}>{active.label}</div>}
      </DragOverlay>
    </DndContext>
  );
}

function dropEdge(source: Row, target: Row, after: boolean | undefined) {
  if (source.kind === 'member' && target.kind === 'group') return 'into';
  return after ? 'after' : 'before';
}

export function useRow(row: Row, enabled: boolean) {
  const id = identifier(row);
  const drag = useDraggable({ id, data: { row }, disabled: !enabled });
  const drop = useDroppable({ id, data: { row } });
  const setDragRef = drag.setNodeRef;
  const setDropRef = drop.setNodeRef;
  const { collisions } = useDndContext();
  const source: Row | undefined = drop.active?.data.current?.row;
  const edge =
    drop.isOver && source && !drag.isDragging && (source.kind === row.kind || source.kind === 'member')
      ? dropEdge(source, row, collisions?.[0]?.data?.after)
      : undefined;
  return {
    ref: useCallback(
      (el: HTMLElement | null) => {
        setDragRef(el);
        setDropRef(el);
      },
      [setDragRef, setDropRef],
    ),
    ...drag.listeners,
    'data-dragging': drag.isDragging || undefined,
    'data-drop': edge,
    'data-movable': enabled || undefined,
  };
}
