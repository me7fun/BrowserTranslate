'use strict';
// 產品身分（Yakuru）在各檔的寫死值要一致（plans/yakuru-rename.md 包 2）：同一個名稱在好幾個檔各寫一份，
// 只改到其中一份時，打包、更新檢查、系統匣、安裝與移除會互相找不到。這裡只讀原始碼字串，不執行任何安裝或登錄動作。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = (f) => fs.readFileSync(path.join(__dirname, '..', ...f.split('/')), 'utf8');
const all = (text, re) => [...text.matchAll(re)];

test('發佈檔名：tools/make-release.js、update-check.js、tray/ImtTray.cs 三處都是 yakuru-<版本>.zip', () => {
  const js = (f) => {
    const m = all(src(f), /const zipName = `([^`$]*)\$\{version\}([^`]*)`/g);
    assert.equal(m.length, 1, `${f} 裡組 zip 檔名的地方只有一處`);
    return [m[0][1], m[0][2]];
  };
  const cs = all(src('tray/ImtTray.cs'), /ZipName = "([^"]*)" \+ v \+ "([^"]*)"/g);
  assert.equal(cs.length, 1, 'ImtTray.cs 裡組 zip 檔名的地方只有一處');
  const forms = {
    'tools/make-release.js': js('tools/make-release.js'),
    'update-check.js': js('update-check.js'),
    'tray/ImtTray.cs': [cs[0][1], cs[0][2]],
  };
  for (const [f, v] of Object.entries(forms)) assert.deepEqual(v, ['yakuru-', '.zip'], `${f} 的 zip 檔名樣式`);
});

test('開機啟動的值名稱：install.ps1、uninstall.ps1 與 ImtTray.cs 的 ReleaseRunName 都是 yakuru-tray', () => {
  for (const f of ['install.ps1', 'uninstall.ps1']) {
    const m = all(src(f), /^\$RunName = '([^']*)'/gm);
    assert.deepEqual(m.map((x) => x[1]), ['yakuru-tray'], f);
  }
  const cs = all(src('tray/ImtTray.cs'), /ReleaseRunName = "([^"]*)"/g);
  assert.deepEqual(cs.map((x) => x[1]), ['yakuru-tray']);
});

test('解除安裝登記、開始功能表資料夾與捷徑名稱：install.ps1、register.ps1、uninstall.ps1 一致', () => {
  const key = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Yakuru';
  for (const f of ['install.ps1', 'register.ps1', 'uninstall.ps1']) {
    const keys = all(src(f), /'(HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\[^']*)'/g).map((x) => x[1]);
    assert.ok(keys.length >= 1, `${f} 有寫死解除安裝登記的位置`);
    for (const k of keys) assert.equal(k, key, `${f} 的解除安裝登記位置`);
  }
  for (const f of ['register.ps1', 'uninstall.ps1']) {
    const t = src(f);
    const one = (name) => {
      const m = all(t, new RegExp(`^\\$${name} = '([^']*)'`, 'gm'));
      assert.equal(m.length, 1, `${f} 的 $${name}`);
      return m[0][1];
    };
    assert.equal(one('MenuFolderName'), 'Yakuru', `${f} 的開始功能表資料夾`);
    assert.equal(one('RemoveShortcutName'), '移除 Yakuru.lnk', `${f} 的移除捷徑`);
    assert.equal(one(f === 'register.ps1' ? 'LaunchShortcutName' : 'ShortcutName'), 'Yakuru.lnk', `${f} 的啟動捷徑`);
  }
});
