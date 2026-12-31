const assert = require('node:assert/strict');
const { dialog } = require('electron');
const { readFileSync, readdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

async function checkDataManagement(root, run, db) {
  const command = input => run('window.desktop.run(' + JSON.stringify({ mode: 'demo', ...input }) + ')');
  const data = action => command({ type: 'data', action });
  const position = (action, extra = {}) =>
    command({ type: 'position', symbol: 'SZ.000001', action, ...extra });
  const get = () => run('window.desktop.getState()');
  const info = await data('status');
  assert.ok(info.dataStatus.automaticAt);
  const directory = join(root, '随笺', 'backups');
  assert.equal(readdirSync(directory).filter(name => name.startsWith('daily-')).length, 2);
  const path = join(root, 'test.suijian');
  const excel = join(root, 'test.xlsx');
  const commandForMatch = {
    type: 'detail-chart',
    resource: 'historical-intraday',
    symbol: '600519',
    date: '2026-05-08',
    matchMode: 'demo',
  };
  assert.ok((await command({ ...commandForMatch, matchMode: 'live' })).error);
  const minutes = (await command(commandForMatch)).intraday.points;
  assert.ok(minutes.length && minutes.every(point => point.high >= point.low));
  const current = (await get()).positions[0].trades[0];
  const buy = { kind: 'buy', price: current.price, quantity: current.quantity, fee: 0 };
  assert.deepEqual(
    await position('record', { name: '测试', editId: current.id, trade: buy, estimatedAt: current.at }),
    {},
  );
  assert.equal((await get()).positions[0].trades[0].timing.source, 'estimated');
  assert.deepEqual(await position('locate', { tradeId: current.id, markerAt: current.at }), {});
  const original = JSON.parse(JSON.stringify(await get()));
  assert.equal(original.positions[0].trades[0].timing.source, 'located');
  db.prepare('INSERT OR REPLACE INTO settings VALUES (?,?)').run('clientId', '"fictional-client"');
  const archived = {
    day: '2025-03-03',
    daily: -1.25,
    pct: null,
    closed: true,
    at: Date.parse('2025-03-03T15:00:00+08:00'),
    items: [],
  };
  const profitKey = 'profit-live-' + archived.day;
  db.prepare('INSERT INTO settings VALUES (?,?)').run(profitKey, JSON.stringify(archived));
  dialog.showSaveDialog = async () => ({ filePath: path });
  assert.ok((await data('backup')).dataStatus.manualAt);
  db.prepare('DELETE FROM settings WHERE key=?').run(profitKey);
  const content = readFileSync(path, 'utf8');
  assert.equal(JSON.parse(content).data.live.profile.funds, undefined);
  assert.equal(JSON.parse(content).data.demo.profile.funds.initialCash, 1000);
  assert.deepEqual(await command({ type: 'funds', action: 'add', kind: '出金', amount: 88, note: '' }), {});
  assert.ok(!content.includes('fictional-client'));
  dialog.showSaveDialog = async () => ({ filePath: excel });
  assert.match((await data('export')).notice, /已导出模拟流水/);
  verifyWorkbook(excel);
  await checkUndo(position, get, original);
  await checkRestore({ db, path, get, data, content, original, profitKey, archived });
  await checkStaleUndo(position, get, db);
  const protection = readdirSync(directory).find(name => name.startsWith('before-restore-'));
  assert.equal(
    JSON.parse(readFileSync(join(directory, protection), 'utf8')).data.demo.profile.positions.length,
    0,
  );
  await verifyLegacyBackup(content, path, data, get);
}
async function verifyLegacyBackup(content, path, data, get) {
  const backup = JSON.parse(content).data;
  const { funds, ...profile } = backup.demo.profile;
  assert.ok(funds);
  const legacy = { ...backup, version: 1, demo: { ...backup.demo, profile } };
  const checksum = require('node:crypto').createHash('sha256').update(JSON.stringify(legacy)).digest('hex');
  writeFileSync(path, JSON.stringify({ data: legacy, checksum }));
  assert.match((await data('restore')).notice, /已恢复/);
  assert.equal((await get()).funds, undefined);
}

function verifyWorkbook(excel) {
  const { unzipSync, strFromU8 } = require('fflate');
  const workbook = unzipSync(readFileSync(excel));
  const cells = strFromU8(workbook['xl/worksheets/sheet1.xml']);
  assert.match(cells, />12.345</);
  assert.match(cells, />100</);
  assert.match(
    strFromU8(workbook['xl/sharedStrings.xml'] ?? workbook['xl/worksheets/sheet1.xml']),
    /SZ.000001/,
  );
}
async function checkUndo(position, get, original) {
  const tradeId = original.positions[0].trades[0].id;
  assert.deepEqual(await position('delete-trade', { tradeId }), {});
  const empty = await get();
  assert.equal(empty.positions.length, 0);
  assert.ok((await position('undo', { undoId: 'wrong' })).error);
  assert.deepEqual(await position('undo', { undoId: empty.undo.id }), {});
  assert.deepEqual((await get()).positions, original.positions);
  assert.deepEqual(await position('delete'), {});
}
async function checkRestore({ db, path, get, data, content, original, profitKey, archived }) {
  const deleted = await get();
  dialog.showOpenDialog = async () => ({ filePaths: [path] });
  dialog.showMessageBox = async () => ({ response: 0 });
  assert.deepEqual((await data('restore')).notice, undefined);
  assert.deepEqual((await get()).undo, deleted.undo);
  dialog.showMessageBox = async (_, options) => {
    assert.match(options.detail, /模拟.*流水 1/);
    assert.match(options.detail, /实盘.*流水 0/);
    return { response: 1 };
  };
  writeFileSync(path, content.replace('12.345', '12.346'));
  assert.ok((await data('restore')).error);
  writeFileSync(path, content);
  db.exec(
    "CREATE TRIGGER fail_restore BEFORE INSERT ON settings WHEN NEW.key='live' BEGIN SELECT RAISE(ABORT,'test'); END",
  );
  assert.ok((await data('restore')).error);
  const read = key => JSON.parse(db.prepare('SELECT value FROM settings WHERE key=?').get(key).value);
  assert.equal(read('demo').positions.length, 0);
  assert.deepEqual(read('undo-demo').info, deleted.undo);
  db.exec('DROP TRIGGER fail_restore');
  assert.match((await data('restore')).notice, /已恢复/);
  assert.deepEqual((await get()).positions, original.positions);
  assert.equal((await get()).undo, undefined);
  assert.deepEqual((await get()).funds.entries, original.funds.entries);
  assert.deepEqual(read(profitKey), archived);
  assert.equal(read('clientId'), 'fictional-client');
}
async function checkStaleUndo(position, get, db) {
  const read = key => JSON.parse(db.prepare('SELECT value FROM settings WHERE key=?').get(key).value);
  assert.deepEqual(await position('delete'), {});
  const undoId = (await get()).undo.id;
  const stale = read('undo-demo');
  assert.deepEqual(
    await position('record', { name: '测试', trade: { kind: 'buy', quantity: 300, fee: 5, price: 10 } }),
    {},
  );
  assert.equal((await get()).undo, undefined);
  db.prepare('INSERT INTO settings VALUES (?,?)').run('undo-demo', JSON.stringify(stale));
  assert.ok((await position('undo', { undoId })).error);
  assert.equal((await get()).positions[0].trades[0].quantity, 300);
}
module.exports = { checkDataManagement };
