'use strict';
// 清 Antigravity 對話會刪家目錄裡的資料夾：測試的家目錄一律換到暫存資料夾，推出來的位置不在裡面就不准跑（plans/yakuru-other-ai.md「實作時定案」）

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { brainDir } = require('../ai-agy-conversations');

function inside(dir, parent) {
  const rel = path.relative(parent, dir);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function useTempHome(root) {
  assert.ok(inside(root, os.tmpdir()), '測試的根目錄不在暫存資料夾');
  const home = path.join(root, '家 目錄');
  fs.mkdirSync(home, { recursive: true });
  const env = { USERPROFILE: home, HOME: home };
  Object.assign(process.env, env);
  for (const e of [env, {}, undefined]) assert.ok(inside(brainDir(e), root), '推出來的 brain 不在暫存資料夾');
  return env;
}

module.exports = { useTempHome, inside };
