import { BrowserWindow, ipcMain } from 'electron';

import type { Command, ViewState } from '../../shared/domain';

export function registerIpc(getWindow: () => BrowserWindow | undefined, snapshot: () => ViewState, command: (input: Command) => Promise<unknown>) {
    ipcMain.handle('monitor:state', (event) => {
      if (event.sender !== getWindow()?.webContents) throw new Error('窗口不可用。');
      return snapshot();
    });
    ipcMain.handle('monitor:command', async (event, input: Command) => {
      if (event.sender !== getWindow()?.webContents) return { error: '窗口不可用。' };
      try {
        // detail-chart / kline-data 等命令的返回值是图表批量数据的唯一通道，必须原样带回。
        const result = await command(input);
        return result ?? {};
      }
      catch (error) { return { error: error instanceof Error ? error.message : '操作失败。' }; }
    });
}
