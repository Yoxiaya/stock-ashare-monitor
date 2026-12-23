const { app } = require('electron');
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');

const { TEST_PROFILE_ROOT: root, TEST_STEP: step } = process.env;
app.setPath('appData', root);
app.once('browser-window-created', (_, win) => {
  win.webContents.once('did-finish-load', async () => {
    try {
      assert.equal(app.getPath('userData'), join(root, 'A股盯盘'));
      const run = code => win.webContents.executeJavaScript(code);
      const state = await run('window.desktop.getState()');
      assert.equal(state.mode, 'demo');
      const pinned = state.stocks.filter(stock => stock.pinned).map(stock => stock.symbol);
      if (step !== 'normal') assert.ok(pinned.includes('SH.510300'));
      if (step === 'verify') assert.ok(pinned.includes('SZ.159915'));
      else {
        const cmd = { type: 'add', symbol: step === 'normal' ? '510300' : '159915', name: '测试' };
        const result = await run('window.desktop.run(' + JSON.stringify(cmd) + ')');
        assert.ok(!result?.error);
      }
      writeFileSync(join(root, 'done'), step);
      app.quit();
    } catch (error) {
      console.error(error);
      app.exit(1);
    }
  });
});
require('../../dist/main.js');
