'use strict';
// tools/plamo-check-eval.js（PLaMo 譯文檢查的真模型把關工具，開發用）：只測參數、語料讀取與每筆的推論參數（不啟動 llama-server）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ev = require('../tools/plamo-check-eval');
const { DEFAULT_LIMITS } = require('../live-plamo');
const { nPredictFor } = require('../plamo-translate');

test('plamo-check-eval 參數：要 --corpus 與 --out；--mode 只收 check／context；--size 只收 2b／8b；不認得的參數丟錯', () => {
  assert.deepEqual(ev.parseArgs(['--corpus', 'a', '--out', 'b']), { mode: 'check', size: '2b', corpus: 'a', out: 'b' });
  assert.equal(ev.parseArgs(['--corpus', 'a', '--out', 'b', '--mode', 'context', '--size', '8b']).mode, 'context');
  assert.throws(() => ev.parseArgs(['--corpus', 'a']), /--out/);
  assert.throws(() => ev.parseArgs(['--corpus', 'a', '--out', 'b', '--mode', 'x']), /--mode/);
  assert.throws(() => ev.parseArgs(['--corpus', 'a', '--out', 'b', '--size', '3b']), /--size/);
  assert.throws(() => ev.parseArgs(['--x']), /不認得/);
});

test('plamo-check-eval 語料：每行一筆 JSON（可有 BOM、空行）；沒有 src 或目標語言不支援 → 丟錯', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-lite-eval-'));
  try {
    const f = path.join(dir, 'c.jsonl');
    fs.writeFileSync(f, '﻿{"src":"今日は","srcLang":"ja","tgtLang":"zh-TW","kind":"live","cat":"x"}\n\n{"src":"Hello","tgtLang":"ja"}\n');
    assert.deepEqual(ev.readCorpus(f), [
      { src: '今日は', srcLang: 'ja', tgtLang: 'zh-TW', kind: 'live', seq: undefined, cat: 'x' },
      { src: 'Hello', srcLang: null, tgtLang: 'ja', kind: 'web', seq: undefined, cat: undefined },
    ]);
    fs.writeFileSync(f, '{"src":"x","tgtLang":"fr"}\n');
    assert.throws(() => ev.readCorpus(f), /tgtLang/);
    fs.writeFileSync(f, '{"tgtLang":"en"}\n');
    assert.throws(() => ev.readCorpus(f), /src/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('plamo-check-eval 推論參數和伺服器各功能一致：live＝內建直播詞彙表、輸出上限 256、檢查帶 srcLang；其他＝不套內建詞彙表、輸出上限照原文長度、不帶 srcLang', () => {
  const live = ev.paramsOf({ src: 'スパチャありがとう', srcLang: 'ja', tgtLang: 'zh-TW', kind: 'live' });
  assert.deepEqual(live, { lang: 'zh-hant', glossary: [{ source: 'スパチャ', target: 'SC' }], nPredict: DEFAULT_LIMITS.nPredict, srcLang: 'ja' });
  const web = ev.paramsOf({ src: 'スパチャありがとう', srcLang: 'ja', tgtLang: 'zh-TW', kind: 'web' });
  assert.deepEqual(web, { lang: 'zh-hant', glossary: [], nPredict: nPredictFor('スパチャありがとう'.length, 1536), srcLang: null });
});
