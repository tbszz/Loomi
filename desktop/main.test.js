import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { compileFunction } from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { navigationAction } from './core.js';

test('desktop IPC bridge validates senders and rebuilds localized menus', async t => {
  const handlers = new Map(), listeners = new Map(), menus = [];
  const window = { isDestroyed: () => false, webContents: { mainFrame: { url: 'http://127.0.0.1:1234/' }, send() {} } };
  const fixture = {
    app: { isPackaged: false, getVersion: () => 'test', getPath: () => process.cwd(), setPath() {}, setAppUserModelId() {}, requestSingleInstanceLock: () => false, quit() {} },
    Menu: { buildFromTemplate: template => template, setApplicationMenu: menu => menus.push(menu) },
    ipcMain: { handle: (name, callback) => handlers.set(name, callback), on: (name, callback) => listeners.set(name, callback) },
  };
  // Inject Electron/process boundaries without launching a window.
  // Only imports/import.meta are adapted; the production handler bodies run unchanged.
  const source = (await readFile(new URL('./main.js', import.meta.url), 'utf8')).replace(/^import .+;\r?$/gm, '').replaceAll('import.meta.url', 'mainFileUrl');
  const dependencies = { ...fixture, process, path, fileURLToPath, existsSync, navigationAction, mainFileUrl: new URL('./main.js', import.meta.url).href };
  const setupFixture = compileFunction(`${source}\nreturn f => { mainWindow = f.window; origin = f.origin; warnings = ['unrelated warning']; installBridge(); };`, Object.keys(dependencies))(...Object.values(dependencies));
    setupFixture({ window, origin: 'http://127.0.0.1:1234' });
    const event = { sender: window.webContents, senderFrame: window.webContents.mainFrame };
    await t.test('locale IPC validates sender and value, then rebuilds every menu label', () => {
      const setLocale = listeners.get('desktop:set-locale');
      assert.equal(typeof setLocale, 'function');
      for (const invalid of ['fr', '', null, {}, 'EN']) setLocale(event, invalid);
      setLocale({ ...event, sender: {} }, 'zh');
      setLocale({ ...event, senderFrame: { ...event.senderFrame } }, 'zh');
      setLocale({ ...event, senderFrame: { url: 'https://foreign.test' } }, 'zh');
      assert.equal(menus.length, 0);
      // macOS adds the standard app menu first and a Window menu, and quits from the app menu.
      const mac = process.platform === 'darwin';
      const own = () => menus.at(-1).filter(item => item.role !== 'appMenu');
      setLocale(event, 'en');
      assert.equal(menus.at(-1)[0].role === 'appMenu', mac);
      assert.deepEqual(own().map(item => item.label), mac ? ['Edit', 'View', 'Window', 'Help'] : ['Edit', 'View', 'Help']);
      assert.equal(own()[0].submenu.find(item => item.role === 'copy').label, 'Copy');
      setLocale(event, 'zh');
      assert.deepEqual(own().map(item => item.label), mac ? ['编辑', '视图', '窗口', '帮助'] : ['编辑', '视图', '帮助']);
      assert.equal(own()[0].submenu.find(item => item.role === 'copy').label, '复制');
      const helpItems = own().at(-1).submenu;
      if (mac) assert.ok(!helpItems.some(item => item.role === 'quit'));
      else assert.equal(helpItems.at(-1).label, '退出');
      setLocale(event, 'en');
      assert.equal(own().at(-1).submenu[0].label, 'Open data folder');
    });
    const diagnostics = () => handlers.get('desktop:diagnostics')(event);
    await t.test('rejects foreign renderers and subframes', () => {
      assert.throws(() => handlers.get('desktop:diagnostics')({ ...event, sender: {} }), /access denied/);
      assert.throws(() => handlers.get('desktop:diagnostics')({ ...event, senderFrame: { ...event.senderFrame } }), /access denied/);
      assert.deepEqual(diagnostics().warnings, ['unrelated warning']);
      assert.equal(handlers.has('desktop:install-python-deps'), false);
    });
});
