const { app } = require('electron');
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');

const { TEST_PROFILE_ROOT: root, TEST_STEP: step } = process.env;
app.setPath('appData', root);
app.once('browser-window-created', (_, win) => {
  win.webContents.once('did-finish-load', async () => {
    try {
      assert.equal(app.getPath('userData'), join(root, '随笺'));
      assert.equal(app.getPath('sessionData'), join(root, '随笺'));
      const run = code => win.webContents.executeJavaScript(code);
      const state = await run('window.desktop.getState()');
      assert.equal(state.mode, 'demo');
      if (step === 'normal') {
        const send = input =>
          run('window.desktop.run(' + JSON.stringify({ type: 'funds', mode: 'demo', ...input }) + ')');
        assert.ok((await send({ action: 'start', cash: -1 })).error);
        assert.ok((await send({ action: 'start', cash: 10, mode: 'live' })).error);
        assert.deepEqual(await send({ action: 'start', cash: 1000 }), {});
        assert.ok((await send({ action: 'start', cash: 12 })).error);
        assert.deepEqual(await send({ action: 'add', kind: '入金', amount: 100, note: '测试' }), {});
      } else {
        assert.equal(state.funds.initialCash, 1000);
        assert.equal(state.funds.entries[0].amount, 100);
      }
      const pinned = state.stocks.filter(stock => stock.pinned).map(stock => stock.symbol);
      if (step !== 'normal') assert.ok(pinned.includes('SH.510300'));
      if (step === 'verify') assert.ok(pinned.includes('SZ.159915'));
      else {
        const cmd = { type: 'add', symbol: step === 'normal' ? '510300' : '159915', name: '测试' };
        const result = await run('window.desktop.run(' + JSON.stringify(cmd) + ')');
        assert.ok(!result?.error);
      }
      const periodCommand = period =>
        run(
          'window.desktop.run(' +
            JSON.stringify({ type: 'chart-period', symbol: '510300', mode: 'demo', period }) +
            ')',
        );
      if (step === 'normal') {
        assert.ok(!(await periodCommand('1w'))?.error);
        assert.ok((await periodCommand('bad')).error);
      } else {
        assert.equal(state.symbolPeriods['SH.510300'], '1w');
        assert.equal(state.symbolPeriods['SZ.159915'], undefined);
      }
      if (step === 'verify') {
        // 强制持仓写入失败，验证保存失败不会改变内存持仓或磁盘自选。
        const { DatabaseSync } = require('node:sqlite');
        const db = new DatabaseSync(join(root, '随笺', 'monitor.sqlite'));
        try {
          const readProfile = () => db.prepare("SELECT value FROM settings WHERE key = 'demo'").get().value;
          const before = readProfile();
          db.exec(
            "CREATE TRIGGER fail_save BEFORE UPDATE ON settings WHEN NEW.key='demo' BEGIN SELECT RAISE(ABORT,'test'); END",
          );
          const cmd = {
            type: 'position',
            action: 'record',
            mode: 'demo',
            symbol: '000001',
            name: '测试',
            trade: { kind: 'opening', quantity: 100, price: 12.345, fee: 0 },
          };
          const submit = () => run('window.desktop.run(' + JSON.stringify(cmd) + ')');
          assert.match((await submit()).error, /持仓保存失败/);
          assert.equal(readProfile(), before);
          assert.deepEqual((await run('window.desktop.getState()')).positions, state.positions);
          db.exec('DROP TRIGGER fail_save');
          assert.ok(!(await submit())?.error);
          assert.equal(JSON.parse(readProfile()).positions[0].trades[0].quantity, 100);
          await require('./data-management.cjs').checkDataManagement(root, run, db);
        } finally {
          db.close();
        }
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
