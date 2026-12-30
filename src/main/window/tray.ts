import { Menu, nativeImage, Tray } from 'electron';

export function createTray(iconPath: string, displayName: string, showWindow: () => void, quit: () => void) {
  const tray = new Tray(nativeImage.createFromPath(iconPath).resize({ width: 20, height: 20 }));
  tray.setToolTip(displayName);
  tray.on('click', showWindow);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '打开随笺', click: showWindow },
      { label: '恢复交互（关闭穿透）', click: showWindow },
      { label: '退出', click: quit },
    ]),
  );
  return tray;
}
