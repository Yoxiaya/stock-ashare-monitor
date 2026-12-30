import { useEffect, useLayoutEffect } from 'react';
import type { ViewState } from '@/shared/domain';
import { act, notify } from '@/renderer/store/store';

export function useWindowTools(tools: ViewState['windowTools'] | undefined, dialog: boolean) {
  const palette = tools?.prefs.palette;
  const message = tools?.message;
  const conflicts = tools?.conflicts.join('、');
  const tracking = !!(tools?.prefs.dock || tools?.prefs.fade || tools?.passthrough);
  useLayoutEffect(() => {
    document.body.dataset.palette = palette ?? 'classic';
  }, [palette]);
  useEffect(() => {
    if (message) notify(message);
  }, [message]);
  useEffect(() => {
    if (conflicts) notify('快捷键不可用：' + conflicts + '，可在窗口与外观中更换。');
  }, [conflicts]);
  useEffect(() => {
    if (!tracking && !dialog) return;
    return trackInteraction(dialog);
  }, [tracking, dialog]);
  useEffect(() => {
    const wheel = (event: WheelEvent) => {
      if (
        document.body.dataset.layout !== 'compact' ||
        !event.ctrlKey ||
        !event.deltaY ||
        !(event.target instanceof Element) ||
        !event.target.closest('header.toolbar')
      )
        return;
      event.preventDefault();
      void act({ type: 'window-tools', action: 'opacity', step: event.deltaY < 0 ? 1 : -1 });
    };
    document.addEventListener('wheel', wheel, { passive: false });
    return () => document.removeEventListener('wheel', wheel);
  }, []);
}

function trackInteraction(dialog: boolean) {
  let dragging = false;
  let reported = false;
  function sync() {
    const busy =
      dialog ||
      dragging ||
      !!document.activeElement?.matches('input,textarea,select,[contenteditable=true]') ||
      !!document.querySelector(
        '.ant-modal-wrap:not([style*="display: none"]),.chart-menu,.ant-dropdown:not(.ant-dropdown-hidden)',
      );
    if (busy === reported) return;
    reported = busy;
    void act({ type: 'window-tools', action: 'busy', busy });
  }
  const start = () => {
    dragging = true;
    sync();
  };
  const stop = () => {
    dragging = false;
    sync();
  };
  let active = true;
  const focus = () =>
    queueMicrotask(() => {
      if (active) sync();
    });
  const observer = observeMenus(sync);
  document.addEventListener('pointerdown', start, true);
  document.addEventListener('pointerup', stop, true);
  document.addEventListener('pointercancel', stop, true);
  document.addEventListener('focusin', focus);
  document.addEventListener('focusout', focus);
  window.addEventListener('blur', stop);
  sync();
  return () => {
    active = false;
    observer.disconnect();
    document.removeEventListener('pointerdown', start, true);
    document.removeEventListener('pointerup', stop, true);
    document.removeEventListener('pointercancel', stop, true);
    document.removeEventListener('focusin', focus);
    document.removeEventListener('focusout', focus);
    window.removeEventListener('blur', stop);
    if (reported) void act({ type: 'window-tools', action: 'busy', busy: false });
  };
}
function observeMenus(sync: () => void) {
  const observer = new MutationObserver(records => {
    if (
      records.some(
        record =>
          record.type === 'childList' ||
          (record.target instanceof Element && record.target.matches('.ant-modal-wrap,.ant-dropdown')),
      )
    )
      sync();
  });
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'style'],
  });
  return observer;
}
