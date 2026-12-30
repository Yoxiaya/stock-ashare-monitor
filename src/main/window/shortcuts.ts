import { globalShortcut } from 'electron';
import { hotkeys, type Hotkey, type WindowPrefs } from '@/shared/window-prefs';

export class WindowShortcuts {
  private registered = new Set<string>();
  constructor(private readonly invoke: (key: Hotkey) => void) {}
  bind(keys: WindowPrefs['keys'], passthrough: boolean) {
    this.stop();
    return hotkeys.flatMap(action => {
      const key = keys[action];
      if (!key || (!passthrough && action === 'interact')) return [];
      try {
        if (!globalShortcut.register(key, () => this.invoke(action))) return [key];
        this.registered.add(key);
        return [];
      } catch {
        return [key];
      }
    });
  }
  stop() {
    for (const key of this.registered) globalShortcut.unregister(key);
    this.registered.clear();
  }
}
