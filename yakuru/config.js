'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { DEFAULT_HAAS_URL, DEFAULT_HAAS_MODEL, validateHaasUrl, validateHaasModel } = require('./live-haas');

const ALLOWED_MODELS = Object.freeze(['opus', 'sonnet', 'haiku']);
// 本機 PLaMo 3（llama-server）：只有這幾個用途的 models.<用途> 可以設成 'plamo'（plans/imt-lite-plamo-all.md）。
const PLAMO_MODEL = 'plamo';
const PLAMO_TASKS = Object.freeze(['webpage', 'selection', 'input', 'subtitles']);
// Google 翻譯引擎（網頁翻譯元件的端點＋非官方免費端點當退路，plans/imt-lite-google.md、plans/imt-lite-google-pa.md）：這幾個用途的
// models.<用途> 可以設成 'google'（plans/yakuru-google-all-tasks.md）。寫作輔助只有「翻譯」能用（潤飾、照要點寫要 Claude，write.js 擋）；
const GOOGLE_MODEL = 'google';
const GOOGLE_TASKS = Object.freeze(['webpage', 'selection', 'input', 'subtitles', 'write']);
const CHAT_ENGINES = Object.freeze([GOOGLE_MODEL, PLAMO_MODEL]); // plans/yakuru-youtube-chat.md
const CHAT_DISPLAYS = Object.freeze(['follow', 'dual', 'translation']);

// 改用別家 AI（plans/yakuru-other-ai.md「設定」）：models.<用途> 仍是「現在實際用的模型」，只有 AI_TASKS 能用 GPT／Gemini。
const AI_PROVIDERS = Object.freeze(['claude', 'gpt', 'gemini']);
const AI_TASKS = Object.freeze(['webpage', 'selection', 'input', 'write', 'subtitles']);
const AI_MODELS = Object.freeze({
  gpt: Object.freeze(['gpt-luna', 'gpt-astra']),
  gemini: Object.freeze(['gemini-helium', 'gemini-carbon', 'gemini-neon']),
});
const AI_DEFAULT_MODEL = Object.freeze({ gpt: 'gpt-astra', gemini: 'gemini-helium' });
const AI_DISABLED_MODEL = 'ai-disabled';

function providerOfModel(v) {
  if (ALLOWED_MODELS.includes(v)) return 'claude';
  return Object.keys(AI_MODELS).find((p) => AI_MODELS[p].includes(v)) || null;
}

function aiProviderOf(config) {
  const p = config && config.ai && config.ai.provider;
  return AI_PROVIDERS.includes(p) ? p : 'claude';
}
function aiAccepted(config, provider) {
  return provider === 'claude' || !!(config && config.ai && config.ai.accepted && config.ai.accepted[provider] === true);
}

function aiTaskState(config, task) {
  const model = config && config.models ? config.models[task] : undefined;
  if (model === GOOGLE_MODEL || model === PLAMO_MODEL) return { provider: null, model, disabled: false, reason: null };
  const owner = providerOfModel(model);
  const selected = AI_TASKS.includes(task) ? aiProviderOf(config) : 'claude';
  if (owner === selected && aiAccepted(config, selected)) return { provider: owner, model, disabled: false, reason: null };
  return { provider: selected, model: null, disabled: true, reason: aiAccepted(config, selected) ? 'AI_MODEL_MISMATCH' : 'AI_NOT_ACCEPTED' };
}

function modelChoices(config, task) {
  const provider = AI_TASKS.includes(task) ? aiProviderOf(config) : 'claude';
  const own = provider === 'claude' ? ALLOWED_MODELS : aiAccepted(config, provider) ? AI_MODELS[provider] : [];
  return [...own, ...(PLAMO_TASKS.includes(task) ? [PLAMO_MODEL] : []), ...(GOOGLE_TASKS.includes(task) ? [GOOGLE_MODEL] : [])];
}
const TARGET_LANGS = Object.freeze(['zh-TW', 'zh-CN', 'en', 'ja', 'ko']);
const THEMES = Object.freeze(['auto', 'light', 'dark']);
const DISPLAY_MODES = Object.freeze(['dual', 'translation']);
const TRANSLATION_ORDERS = Object.freeze(['translation-first', 'source-first']);
const TASKS = Object.freeze(['webpage', 'selection', 'input', 'write', 'subtitles', 'image', 'live']);
const WEBPAGE_SCOPES = Object.freeze(['main', 'main-and-sidebar', 'all']);
const BALL_SIDES = Object.freeze(['left', 'right']);
const SELECTION_TRIGGERS = Object.freeze(['click', 'hover', 'direct']);
const INPUT_SHORTCUTS = Object.freeze(['Alt+I', 'Alt+K', 'Alt+U', 'Alt+Shift+I', 'Ctrl+Shift+I', 'off']);
const WRITE_SHORTCUTS = Object.freeze(['Alt+W', 'Alt+J', 'Alt+Shift+W', 'off']);
const WRITE_TARGET_LANGS = Object.freeze(['auto', ...TARGET_LANGS]);
const WRITE_TONES = Object.freeze(['neutral', 'formal', 'casual']);
const UI_LANGS = Object.freeze(['zh-TW', 'en', 'ja']);
// 介面語言「跟著預設目標語言」（general.uiLangFollow，plans/yakuru-ui-lang-follow.md）：目標語言有字典就用同一種，其他（zh-CN、ko）用 English。
function uiLangForTarget(targetLang) {
  return UI_LANGS.includes(targetLang) ? targetLang : 'en';
}
const LIVE_SHORTCUTS = Object.freeze(['Alt+L', 'Alt+Shift+L', 'off']);
const WHISPER_MODELS = Object.freeze(['large-v3-turbo', 'large-v3', 'medium', 'small']);
const MAX_PYTHON_PATH = 512;
// 直播字幕的翻譯引擎（live.engine）：claude、plamo（本機 PLaMo）、google（Google 翻譯，plans/yakuru-google-all-tasks.md）
const LIVE_ENGINES = Object.freeze(['claude', 'plamo', 'google']);
const LIVE_ASR_ENGINES = Object.freeze(['whisper', 'haas']);
// 圖片翻譯的翻譯引擎（image.translator，plans/yakuru-image-one-pipeline.md 第 1 節）
const IMAGE_TRANSLATORS = Object.freeze(['google', 'plamo', 'claude']);
const PLAMO_SIZES = Object.freeze(['2b', '8b', '31b']);
// 模型常駐中改了會重新載入（格數只能在 llama-server 啟動時給）；每多一格多佔一點顯示卡記憶體（plans/imt-lite-speed.md G）
const PLAMO_PARALLEL_MIN = 1;
const PLAMO_PARALLEL_MAX = 4;
const DEFAULT_PLAMO_PARALLEL = 3;
const MAX_RELEASE_AFTER_SEC = 600;
const MAX_PLAMO_GLOSSARY = 200;
const MAX_PLAMO_TERM_CHARS = 40;

function defaultConfig() {
  return {
    port: 8787,
    token: '',
    // 同時跑幾個 claude（plans/imt-lite-speed.md 項目 C：網頁改成小批多送；腳本號碼牌的在飛上限是 4）
    concurrency: 4,
    ticketMode: false,
    timeouts: { webpage: 60, selection: 30, input: 30, write: 60, subtitles: 180, image: 120, live: 60 },
    models: { webpage: 'haiku', selection: 'haiku', input: 'haiku', write: 'sonnet', subtitles: 'sonnet', image: 'opus', live: 'haiku' },
    general: {
      targetLang: 'zh-TW',
      uiLang: 'zh-TW',
      uiLangFollow: true,
      theme: 'auto',
      displayMode: 'dual',
      translationOrder: 'translation-first',
      learningMode: false,
      disabledSites: [],
      workTerms: true,   // 用 Claude 翻譯前先查作品的人名與專有名詞（plans/yakuru-work-terms.md）
    },
    subtitles: {
      primeVideo: true,
      skipIfTargetLang: true,
      thinking: true,
      offsetMs: 0,
      bottomPercent: 10,
      translation: { fontPercent: 100, color: '#ffffff', bgOpacity: 60 },
      source: { fontPercent: 80, color: '#d0d0d0', bgOpacity: 60 },
    },
    webpage: {
      scope: 'main',
      continuous: true,
      autoTranslate: false,
      minChars: 2,
      immediateChars: 4999,
      translateToBottom: false,
      thinking: false,
      // 行內重排（plans/imt-lite-web-inline-reorder.md）：腳本看它決定要不要送新格式（帶 units 的段落）；關著時伺服器也不收
      inlineReorder: true,
      autoTranslateSites: [],
    },
    floatingBall: {
      enabled: true,
      side: 'right',
      opacity: 85,
      hiddenSites: [],
    },
    selection: {
      enabled: true,
      trigger: 'click',
      blockedSites: [],
      translateSameLang: false,
      thinking: false,
    },
    input: {
      enabled: true,
      targetLang: 'en',
      shortcut: 'Alt+I',
      blockedSites: [],
    },
    write: {
      enabled: true,
      shortcut: 'Alt+W',
      targetLang: 'auto',
      tone: 'neutral',
      thinking: true,
      blockedSites: [],
    },
    image: {
      enabled: true,
      minSize: 100,
      thinking: false,
      follow: true,
      translator: 'claude',      // IMAGE_TRANSLATORS 其中之一（plans/yakuru-image-one-pipeline.md）
    },
    // YouTube 聊天室翻譯（plans/yakuru-youtube-chat.md）：engine＝CHAT_ENGINES 其中之一，刻意沒有 Claude
    chat: { enabled: true, engine: 'google', display: 'follow' },
    live: {
      enabled: true,
      pythonPath: '',
      whisperModel: 'large-v3-turbo',
      displayLines: 3,
      bilingual: true,
      shortcut: 'Alt+L',
      engine: 'claude',
      releaseAfterSec: 300,
      plamoGlossary: [],
      plamoServerPath: '',
      plamoModelPath: '',
      asrEngine: 'whisper',
      /*
       理由與決定見 plans/done/imt-lite-live-haas.md（A79）。
       Haas 服務的位址與模型名：只能手動改 config.json（/api/settings 不回傳也不接受，任何更新都保留原值；設定頁只顯示）。
       為什麼不開放設定頁改（使用者決定，2026-12-09）：設定頁的寫入端點（PUT /api/settings）只要有通行碼就能呼叫。位址若能從那裡改，
       任何拿到通行碼的程式（或被誘導的腳本）都能把直播的聲音改送到這台電腦上別的連接埠——即使只收本機位址，本機上搶聽某個埠的
       程式就能收到音訊。只能改檔案的話，要改位址得先有這台電腦的檔案寫入權，門檻高一級。
       以後若要改成設定頁可改，至少要先做到：改位址時在設定頁另外確認一次、啟動時核對 /v1/models 的模型名，並重新評估本機搶埠的風險。
       */
      // 位址規則見 live-haas.js 的 validateHaasUrl（只收 http://127.0.0.1｜[::1]｜localhost:<埠>；localhost 會改寫成 127.0.0.1）
      haasUrl: DEFAULT_HAAS_URL,
      haasModel: DEFAULT_HAAS_MODEL,
      // 暫定字幕（plans/imt-lite-live-interim.md）：講話中先顯示還沒講完的那句（辨識原文；快速模式另有暫定譯文），講完由定稿取代。
      interim: true,
      // 直播字幕字級 live.fontPercent（%，50–200；plans/imt-lite-live-caption-ux.md）：新版腳本不再使用，但要保留給舊腳本相容，不要刪（A132，plans/yakuru-live-sub-style.md）
      fontPercent: 100,
    },
    plamo: { size: '2b', parallel: DEFAULT_PLAMO_PARALLEL },
    claude: { command: 'auto', argsPrefix: [] },
    userscriptAutoUpdate: true,
    ai: { provider: 'claude', accepted: { gpt: false, gemini: false }, saved: { claude: {}, gpt: {}, gemini: {} } },
  };
}

function generateToken() {
  return crypto.randomBytes(32).toString('hex');
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function deepMerge(base, patch) {
  if (!isPlainObject(base) || !isPlainObject(patch)) return clone(patch);
  const out = clone(base);
  for (const key of Object.keys(patch)) {
    const pv = patch[key];
    if (isPlainObject(pv) && isPlainObject(out[key])) out[key] = deepMerge(out[key], pv);
    else out[key] = clone(pv);
  }
  return out;
}

function clone(v) {
  return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}

function deepFreeze(obj) {
  if (obj && typeof obj === 'object') {
    for (const v of Object.values(obj)) deepFreeze(v);
    Object.freeze(obj);
  }
  return obj;
}

const LIVE_LOCAL_PATH_KEYS = Object.freeze(['pythonPath', 'plamoServerPath', 'plamoModelPath']);
const LIVE_LOCAL_KEYS = Object.freeze([...LIVE_LOCAL_PATH_KEYS, 'haasUrl', 'haasModel']);

// 已退役，換成 image.translator（plans/yakuru-image-one-pipeline.md 第 4 節）
const RETIRED_IMAGE_KEYS = Object.freeze(['manga', 'mangaEngine', 'mangaTranslator']);

// google（已退役的使用者自填 Google 官方金鑰，plans/imt-lite-google-pa.md）：validateSettings 已經丟掉，這裡再防一次（不回傳舊金鑰）
function toPublicSettings(config) {
  const { claude, codex, agy, ...rest } = config; // eslint-disable-line no-unused-vars
  const out = clone(rest);
  if (isPlainObject(out.live)) for (const k of LIVE_LOCAL_KEYS) delete out.live[k];
  delete out.google;
  return out;
}

function toResponseSettings(config) {
  const out = toPublicSettings(config);
  if (isPlainObject(out.input)) out.input.triggerSpaces = false;
  if (isPlainObject(out.live) && isPlainObject(out.general) && DISPLAY_MODES.includes(out.general.displayMode)) {
    out.live.bilingual = out.general.displayMode === 'dual';
  }
  return out;
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function checkInt(errors, pathStr, v, min, max) {
  if (!Number.isInteger(v) || v < min || v > max) {
    errors.push({ path: pathStr, message: `必須是 ${min} 到 ${max} 之間的整數` });
  }
}

function checkEnum(errors, pathStr, v, list) {
  if (typeof v !== 'string' || !list.includes(v)) {
    errors.push({ path: pathStr, message: `必須是下列其中之一：${list.join('、')}` });
  }
}

function checkBool(errors, pathStr, v) {
  if (typeof v !== 'boolean') {
    errors.push({ path: pathStr, message: '必須是布林值（true 或 false）' });
  }
}

const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function checkSubtitleStyle(errors, prefix, obj) {
  if (!isPlainObject(obj)) {
    errors.push({ path: prefix, message: '必須是物件' });
    return;
  }
  checkInt(errors, `${prefix}.fontPercent`, obj.fontPercent, 50, 200);
  if (typeof obj.color !== 'string' || !COLOR_RE.test(obj.color)) {
    errors.push({ path: `${prefix}.color`, message: '必須是 # 加 6 位十六進位的色碼（例如 #ffffff）' });
  } else {
    obj.color = obj.color.toLowerCase();
  }
  checkInt(errors, `${prefix}.bgOpacity`, obj.bgOpacity, 0, 100);
}

function siteHostOf(entry) {
  if (typeof entry !== 'string') return '';
  let s = entry.trim().toLowerCase();
  if (!s) return '';
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  s = s.split(/[/?#]/)[0];
  s = s.replace(/^[^@]*@/, '');
  s = s.replace(/:\d*$/, '');
  s = s.replace(/^\*\./, '').replace(/^\.+/, '').replace(/\.+$/, '');
  return /^[a-z0-9-]+(?:\.[a-z0-9-]+)*$/.test(s) ? s : '';
}

function isSiteHost(v) {
  return typeof v === 'string' && v.length > 0 && v.length <= 256 && siteHostOf(v) === v;
}

function checkSiteList(errors, pathStr, list) {
  if (!Array.isArray(list)) {
    errors.push({ path: pathStr, message: '必須是字串陣列' });
    return null;
  }
  const seen = new Set();
  const sites = [];
  list.forEach((s, i) => {
    if (typeof s !== 'string' || s.trim() === '') {
      errors.push({ path: `${pathStr}[${i}]`, message: '必須是非空字串' });
      return;
    }
    const t = s.trim();
    if (t.length > 256) {
      errors.push({ path: `${pathStr}[${i}]`, message: '長度不可超過 256 個字元' });
      return;
    }
    if (!seen.has(t)) { seen.add(t); sites.push(t); }
  });
  if (sites.length > 500) {
    errors.push({ path: pathStr, message: '最多 500 筆' });
  }
  return sites;
}

const PLAMO_TERM_BAD_RE = /[\u0000-\u001f\u007f]|<\|/;
function checkPlamoGlossary(errors, pathStr, list) {
  if (!Array.isArray(list)) {
    errors.push({ path: pathStr, message: '必須是 { source, target } 物件的陣列' });
    return null;
  }
  const out = [];
  const seen = new Set();
  list.forEach((e, i) => {
    const p = `${pathStr}[${i}]`;
    if (!isPlainObject(e) || !Object.keys(e).every((k) => k === 'source' || k === 'target')) {
      errors.push({ path: p, message: '必須是只有 source、target 兩個欄位的物件' });
      return;
    }
    const src = typeof e.source === 'string' ? e.source.trim() : '';
    const dst = typeof e.target === 'string' ? e.target.trim() : '';
    for (const [k, v] of [['source', src], ['target', dst]]) {
      if (!v || [...v].length > MAX_PLAMO_TERM_CHARS || PLAMO_TERM_BAD_RE.test(v)) {
        errors.push({ path: `${p}.${k}`, message: `必須是 1 到 ${MAX_PLAMO_TERM_CHARS} 字、不含控制字元與「<|」的字串` });
      }
    }
    const key = src.toLowerCase();
    if (src && dst && !seen.has(key)) { seen.add(key); out.push({ source: src, target: dst }); }
  });
  if (out.length > MAX_PLAMO_GLOSSARY) errors.push({ path: pathStr, message: `最多 ${MAX_PLAMO_GLOSSARY} 條` });
  return out;
}

function checkAi(errors, value) {
  if (value.ai === undefined) value.ai = defaultConfig().ai;
  const ai = value.ai;
  if (!isPlainObject(ai)) {
    errors.push({ path: 'ai', message: '必須是物件' });
    return;
  }
  checkEnum(errors, 'ai.provider', ai.provider, AI_PROVIDERS);
  if (!isPlainObject(ai.accepted)) errors.push({ path: 'ai.accepted', message: '必須是物件' });
  else for (const p of Object.keys(AI_MODELS)) checkBool(errors, `ai.accepted.${p}`, ai.accepted[p]);
  const saved = isPlainObject(ai.saved) ? ai.saved : {};
  ai.saved = {};
  for (const p of AI_PROVIDERS) {
    const from = isPlainObject(saved[p]) ? saved[p] : {};
    ai.saved[p] = {};
    for (const task of AI_TASKS) if (providerOfModel(from[task]) === p) ai.saved[p][task] = from[task];
  }
}

function validateSettings(input) {
  const errors = [];
  if (!isPlainObject(input)) {
    return { errors: [{ path: '', message: '設定必須是物件' }], value: null };
  }
  const value = clone(input);

  checkInt(errors, 'port', value.port, 1024, 65535);
  if (typeof value.token !== 'string' || value.token.length < 16) {
    errors.push({ path: 'token', message: '通行碼遺失或格式不正確' });
  }
  checkInt(errors, 'concurrency', value.concurrency, 1, 16);
  checkBool(errors, 'ticketMode', value.ticketMode);
  checkBool(errors, 'userscriptAutoUpdate', value.userscriptAutoUpdate);

  checkAi(errors, value);

  for (const group of ['timeouts', 'models']) {
    if (!isPlainObject(value[group])) {
      errors.push({ path: group, message: '必須是物件' });
      continue;
    }
    for (const task of TASKS) {
      const p = `${group}.${task}`;
      if (group === 'timeouts') checkInt(errors, p, value[group][task], 1, 3600);
      else if (!(AI_TASKS.includes(task) && value[group][task] === AI_DISABLED_MODEL)) checkEnum(errors, p, value[group][task], modelChoices(value, task));
    }
  }

  const g = value.general;
  if (!isPlainObject(g)) {
    errors.push({ path: 'general', message: '必須是物件' });
  } else {
    checkEnum(errors, 'general.targetLang', g.targetLang, TARGET_LANGS);
    checkEnum(errors, 'general.uiLang', g.uiLang, UI_LANGS);
    checkBool(errors, 'general.uiLangFollow', g.uiLangFollow);
    checkEnum(errors, 'general.theme', g.theme, THEMES);
    checkEnum(errors, 'general.displayMode', g.displayMode, DISPLAY_MODES);
    checkEnum(errors, 'general.translationOrder', g.translationOrder, TRANSLATION_ORDERS);
    if (typeof g.learningMode !== 'boolean') {
      errors.push({ path: 'general.learningMode', message: '必須是布林值（true 或 false）' });
    }
    checkBool(errors, 'general.workTerms', g.workTerms);
    const sites = checkSiteList(errors, 'general.disabledSites', g.disabledSites);
    if (sites) g.disabledSites = sites;
  }

  const wp = value.webpage;
  if (!isPlainObject(wp)) {
    errors.push({ path: 'webpage', message: '必須是物件' });
  } else {
    checkEnum(errors, 'webpage.scope', wp.scope, WEBPAGE_SCOPES);
    checkBool(errors, 'webpage.continuous', wp.continuous);
    checkBool(errors, 'webpage.autoTranslate', wp.autoTranslate);
    checkInt(errors, 'webpage.minChars', wp.minChars, 1, 200);
    checkInt(errors, 'webpage.immediateChars', wp.immediateChars, 0, 50000);
    checkBool(errors, 'webpage.translateToBottom', wp.translateToBottom);
    checkBool(errors, 'webpage.thinking', wp.thinking);
    checkBool(errors, 'webpage.inlineReorder', wp.inlineReorder);
    const autoSites = checkSiteList(errors, 'webpage.autoTranslateSites', wp.autoTranslateSites);
    if (autoSites) wp.autoTranslateSites = autoSites;
  }

  const ball = value.floatingBall;
  if (!isPlainObject(ball)) {
    errors.push({ path: 'floatingBall', message: '必須是物件' });
  } else {
    checkBool(errors, 'floatingBall.enabled', ball.enabled);
    checkEnum(errors, 'floatingBall.side', ball.side, BALL_SIDES);
    checkInt(errors, 'floatingBall.opacity', ball.opacity, 10, 100);
    const hidden = checkSiteList(errors, 'floatingBall.hiddenSites', ball.hiddenSites);
    if (hidden) ball.hiddenSites = hidden;
  }

  const sel = value.selection;
  if (!isPlainObject(sel)) {
    errors.push({ path: 'selection', message: '必須是物件' });
  } else {
    checkBool(errors, 'selection.enabled', sel.enabled);
    checkEnum(errors, 'selection.trigger', sel.trigger, SELECTION_TRIGGERS);
    const blocked = checkSiteList(errors, 'selection.blockedSites', sel.blockedSites);
    if (blocked) sel.blockedSites = blocked;
    checkBool(errors, 'selection.translateSameLang', sel.translateSameLang);
    checkBool(errors, 'selection.thinking', sel.thinking);
  }

  const inp = value.input;
  if (!isPlainObject(inp)) {
    errors.push({ path: 'input', message: '必須是物件' });
  } else {
    delete inp.triggerSpaces;
    checkBool(errors, 'input.enabled', inp.enabled);
    checkEnum(errors, 'input.targetLang', inp.targetLang, TARGET_LANGS);
    checkEnum(errors, 'input.shortcut', inp.shortcut, INPUT_SHORTCUTS);
    const blocked = checkSiteList(errors, 'input.blockedSites', inp.blockedSites);
    if (blocked) inp.blockedSites = blocked;
  }

  const wr = value.write;
  if (!isPlainObject(wr)) {
    errors.push({ path: 'write', message: '必須是物件' });
  } else {
    checkBool(errors, 'write.enabled', wr.enabled);
    checkEnum(errors, 'write.shortcut', wr.shortcut, WRITE_SHORTCUTS);
    checkEnum(errors, 'write.targetLang', wr.targetLang, WRITE_TARGET_LANGS);
    checkEnum(errors, 'write.tone', wr.tone, WRITE_TONES);
    checkBool(errors, 'write.thinking', wr.thinking);
    const blocked = checkSiteList(errors, 'write.blockedSites', wr.blockedSites);
    if (blocked) wr.blockedSites = blocked;
  }

  const sub = value.subtitles;
  if (!isPlainObject(sub)) {
    errors.push({ path: 'subtitles', message: '必須是物件' });
  } else {
    checkBool(errors, 'subtitles.primeVideo', sub.primeVideo);
    checkBool(errors, 'subtitles.skipIfTargetLang', sub.skipIfTargetLang);
    checkBool(errors, 'subtitles.thinking', sub.thinking);
    checkInt(errors, 'subtitles.offsetMs', sub.offsetMs, -10000, 10000);
    checkInt(errors, 'subtitles.bottomPercent', sub.bottomPercent, 0, 40);
    checkSubtitleStyle(errors, 'subtitles.translation', sub.translation);
    checkSubtitleStyle(errors, 'subtitles.source', sub.source);
  }

  const img = value.image;
  if (!isPlainObject(img)) {
    errors.push({ path: 'image', message: '必須是物件' });
  } else {
    checkBool(errors, 'image.enabled', img.enabled);
    checkInt(errors, 'image.minSize', img.minSize, 32, 1000);
    checkBool(errors, 'image.thinking', img.thinking);
    checkBool(errors, 'image.follow', img.follow);
    for (const k of RETIRED_IMAGE_KEYS) delete img[k];
    checkEnum(errors, 'image.translator', img.translator, IMAGE_TRANSLATORS);
  }

  const ch = value.chat;
  if (!isPlainObject(ch)) {
    errors.push({ path: 'chat', message: '必須是物件' });
  } else {
    checkBool(errors, 'chat.enabled', ch.enabled);
    checkEnum(errors, 'chat.engine', ch.engine, CHAT_ENGINES);
    checkEnum(errors, 'chat.display', ch.display, CHAT_DISPLAYS);
  }

  const lv = value.live;
  if (!isPlainObject(lv)) {
    errors.push({ path: 'live', message: '必須是物件' });
  } else {
    checkBool(errors, 'live.enabled', lv.enabled);
    for (const k of LIVE_LOCAL_PATH_KEYS) {
      if (typeof lv[k] !== 'string' || lv[k].length > MAX_PYTHON_PATH || /[\u0000-\u001f\u007f]/.test(lv[k])) {
        errors.push({ path: `live.${k}`, message: `必須是不含控制字元、最長 ${MAX_PYTHON_PATH} 字元的字串（空字串＝預設路徑）` });
      }
    }
    checkEnum(errors, 'live.whisperModel', lv.whisperModel, WHISPER_MODELS);
    checkInt(errors, 'live.displayLines', lv.displayLines, 1, 4);
    checkBool(errors, 'live.bilingual', lv.bilingual);
    checkEnum(errors, 'live.shortcut', lv.shortcut, LIVE_SHORTCUTS);
    checkEnum(errors, 'live.engine', lv.engine, LIVE_ENGINES);
    checkInt(errors, 'live.releaseAfterSec', lv.releaseAfterSec, 0, MAX_RELEASE_AFTER_SEC);
    const gl = checkPlamoGlossary(errors, 'live.plamoGlossary', lv.plamoGlossary);
    if (gl) lv.plamoGlossary = gl;
    checkEnum(errors, 'live.asrEngine', lv.asrEngine, LIVE_ASR_ENGINES);
    try { lv.haasUrl = validateHaasUrl(lv.haasUrl, lv.asrEngine === 'haas' ? value.port : undefined); } catch (err) { errors.push({ path: 'live.haasUrl', message: err.message }); }
    try { validateHaasModel(lv.haasModel); } catch (err) { errors.push({ path: 'live.haasModel', message: err.message }); }
    checkBool(errors, 'live.interim', lv.interim);
    checkInt(errors, 'live.fontPercent', lv.fontPercent, 50, 200);
  }

  const pl = value.plamo;
  if (!isPlainObject(pl)) {
    errors.push({ path: 'plamo', message: '必須是物件' });
  } else {
    checkEnum(errors, 'plamo.size', pl.size, PLAMO_SIZES);
    checkInt(errors, 'plamo.parallel', pl.parallel, PLAMO_PARALLEL_MIN, PLAMO_PARALLEL_MAX);
  }

  // 已退役（plans/imt-lite-google-pa.md 拿掉使用者自填的 Google 官方金鑰）：舊 config.json 帶著（不管值是什麼）也安靜丟掉，
  delete value.google;

  const c = value.claude;
  if (!isPlainObject(c)) {
    errors.push({ path: 'claude', message: '必須是物件' });
  } else {
    if (typeof c.command !== 'string' || c.command.trim() === '') {
      errors.push({ path: 'claude.command', message: '必須是非空字串（"auto" 或可執行檔路徑）' });
    }
    if (!Array.isArray(c.argsPrefix) || c.argsPrefix.some((a) => typeof a !== 'string')) {
      errors.push({ path: 'claude.argsPrefix', message: '必須是字串陣列' });
    }
  }

  return { errors, value: errors.length ? null : value };
}

function sanitizePatch(input) {
  if (!isPlainObject(input)) {
    return { errors: [{ path: '', message: '請求內容必須是 JSON 物件' }], patch: null };
  }
  const template = toPublicSettings(defaultConfig());
  delete template.token;
  delete template.ai;
  const errors = [];

  function walk(obj, tmpl, prefix) {
    const out = {};
    for (const key of Object.keys(obj)) {
      const p = prefix ? `${prefix}.${key}` : key;
      if (!prefix && (key === 'token' || key === 'claude')) continue;
      if (prefix === 'image' && RETIRED_IMAGE_KEYS.includes(key)) continue; // 還開著的舊設定頁送來時安靜忽略（plans/yakuru-image-one-pipeline.md）
      if (prefix === 'input' && key === 'triggerSpaces') continue;
      if (!prefix && key === 'google') continue;
      if (!Object.prototype.hasOwnProperty.call(tmpl, key)) {
        errors.push({ path: p, message: '不認得的欄位' });
        continue;
      }
      if (isPlainObject(tmpl[key])) {
        if (!isPlainObject(obj[key])) {
          errors.push({ path: p, message: '必須是物件' });
          continue;
        }
        out[key] = walk(obj[key], tmpl[key], p);
      } else {
        out[key] = obj[key];
      }
    }
    return out;
  }

  const patch = walk(input, template, '');
  if (patch.models) {
    for (const task of AI_TASKS) {
      if (patch.models[task] === AI_DISABLED_MODEL) errors.push({ path: `models.${task}`, message: '不認得的模型' });
    }
  }
  return { errors, patch: errors.length ? null : patch };
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function writeJsonAtomic(filePath, data, fsp = fs.promises) {
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  const text = JSON.stringify(data, null, 2) + '\n';
  try {
    await fsp.writeFile(tmp, text, 'utf8');
    for (let attempt = 0; ; attempt++) {
      try {
        await fsp.rename(tmp, filePath);
        return;
      } catch (err) {
        if (attempt < 3 && (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES')) {
          await sleep(20 + attempt * 15);
          continue;
        }
        throw err;
      }
    }
  } catch (err) {
    try { await fsp.unlink(tmp); } catch { }
    throw err;
  }
}

class ConfigError extends Error {
  constructor(message, details) {
    super(message);
    this.name = 'ConfigError';
    this.code = 'INVALID_SETTINGS';
    this.details = details || [];
  }
}

function settingKeyPath(errPath) {
  return String(errPath).split('[')[0].split('.').filter(Boolean);
}

function getAt(obj, keys) {
  let o = obj;
  for (const k of keys) {
    if (!isPlainObject(o) || !Object.prototype.hasOwnProperty.call(o, k)) return { has: false, value: undefined };
    o = o[k];
  }
  return { has: true, value: o };
}

function setAt(obj, keys, value) {
  let o = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    if (!isPlainObject(o[keys[i]])) o[keys[i]] = {};
    o = o[keys[i]];
  }
  o[keys[keys.length - 1]] = value;
}

const CONSERVATIVE_KEYS = Object.freeze({
  userscriptAutoUpdate: false,
  'general.workTerms': false,      // 會多花額度、把作品名拿去上網搜尋（plans/yakuru-work-terms.md）
  'floatingBall.enabled': false,
  'selection.enabled': false,
  'input.enabled': false,
  'write.enabled': false,
  'image.enabled': false,
  'image.follow': false,
  'chat.enabled': false,
  'live.enabled': false,
  'live.interim': false,
  'subtitles.primeVideo': false,
  'webpage.autoTranslate': false,
  'webpage.continuous': false,
  'webpage.inlineReorder': false,
  'input.shortcut': 'off',
  'write.shortcut': 'off',
  'live.shortcut': 'off',
});

const SITE_LIST_KEYS = Object.freeze([
  'general.disabledSites', 'floatingBall.hiddenSites', 'selection.blockedSites', 'input.blockedSites', 'write.blockedSites',
  'webpage.autoTranslateSites',
]);
function keepValidItems(pathStr, value) {
  const list = typeof value === 'string' && SITE_LIST_KEYS.includes(pathStr) ? [value] : value;
  if (!Array.isArray(list)) return [];
  if (pathStr === 'live.plamoGlossary') {
    const out = [];
    for (const item of list) {
      const errs = [];
      const one = checkPlamoGlossary(errs, pathStr, [item]);
      if (!errs.length && one.length && !out.some((e) => e.source.toLowerCase() === one[0].source.toLowerCase())) out.push(one[0]);
    }
    return out.slice(0, MAX_PLAMO_GLOSSARY);
  }
  const out = [];
  for (const item of list) {
    const errs = [];
    const one = checkSiteList(errs, pathStr, [item]);
    if (!errs.length && !out.includes(one[0])) out.push(one[0]);
  }
  return out.slice(0, 500);
}
const isListKey = (p) => SITE_LIST_KEYS.includes(p) || p === 'live.plamoGlossary';

// 讀進來的內容 → { config, warnings, preserved }（不碰檔案）。規則（plans/imt-lite-dist-stage3.md 3a；新版寫過的設定檔，舊版也要讀得進去）：
function settleConfig(parsed, configPath) {
  const defaults = defaultConfig();
  const merged = deepMerge(defaults, parsed);
  if (typeof merged.token !== 'string' || merged.token.length < 16) {
    const detail = { path: 'token', message: '通行碼遺失或格式不正確' };
    throw new ConfigError(`config.json 的通行碼遺失或格式不正確（${configPath}）：請改回原本的通行碼，或刪掉 config.json 讓伺服器重新建立（會產生新的通行碼，腳本要重新配對）`, [detail]);
  }
  const warnings = [];
  const preserved = [];
  const note = (keys, message, fallback) => {
    const p = keys.join('.');
    const w = warnings.find((x) => x.path === p);
    if (w) { w.fallback = fallback; return; }
    warnings.push({ path: p, message, fallback });
    const raw = getAt(parsed, keys);
    if (raw.has) preserved.push({ keys: keys.slice(), value: clone(raw.value) });
  };
  for (let round = 0; round < 3; round++) {
    const { errors, value } = validateSettings(merged);
    if (!errors.length) return { config: settleImageTranslator(settleUiLang(value, parsed), parsed), warnings, preserved };
    let changed = false;
    const seen = new Set();
    for (const e of errors) {
      const keys = settingKeyPath(e.path);
      if (!keys.length || keys[0] === 'token') continue;
      const p = keys.join('.');
      if (seen.has(p)) continue;
      seen.add(p);
      const def = getAt(defaults, keys);
      if (!def.has) continue;
      const cur = getAt(merged, keys).value;
      let next;
      let fallback;
      const aiTask = keys[0] === 'models' && AI_TASKS.includes(keys[1]) ? keys[1] : null;
      const provider = aiProviderOf(merged);
      if (aiTask && (provider !== 'claude' || AI_MODELS.gpt.includes(cur) || AI_MODELS.gemini.includes(cur))) {
        const usable = provider !== 'claude' && aiAccepted(merged, provider);
        next = usable ? AI_DEFAULT_MODEL[provider] : AI_DISABLED_MODEL;
        fallback = usable ? 'ai-default' : 'ai-disabled';
      } else if (isListKey(p)) {
        next = keepValidItems(p, cur);
        fallback = 'items';
        if (JSON.stringify(next) === JSON.stringify(cur)) { next = clone(def.value); fallback = 'default'; }
      } else if (Object.prototype.hasOwnProperty.call(CONSERVATIVE_KEYS, p) && cur !== CONSERVATIVE_KEYS[p]) {
        next = CONSERVATIVE_KEYS[p];
        fallback = 'conservative';
      } else {
        next = clone(def.value);
        fallback = 'default';
        for (const [ck, cv] of Object.entries(CONSERVATIVE_KEYS)) {
          if (!ck.startsWith(`${p}.`) || !isPlainObject(next)) continue;
          const sub = ck.split('.').slice(keys.length);
          if (getAt(next, sub).value !== cv) fallback = 'default+conservative';
          setAt(next, sub, cv);
        }
      }
      setAt(merged, keys, next);
      changed = true;
      note(keys, e.message, fallback);
    }
    if (!changed) break;
  }
  const { errors } = validateSettings(merged);
  const lines = errors.map((e) => `${e.path}：${e.message}`).join('；');
  throw new ConfigError(`config.json 有不正確的設定值（${configPath}）：${lines}`, errors);
}

function settleUiLang(config, parsed) {
  const g = config.general;
  const raw = isPlainObject(parsed.general) ? parsed.general.uiLangFollow : undefined;
  if (typeof raw !== 'boolean') g.uiLangFollow = g.uiLang === 'zh-TW' && g.targetLang === 'zh-TW';
  if (g.uiLangFollow) g.uiLang = uiLangForTarget(g.targetLang);
  return config;
}

// 舊的三個漫畫鍵 → image.translator（plans/yakuru-image-one-pipeline.md 第 4 節；只改記憶體，下一次存檔寫進去）
function settleImageTranslator(config, parsed) {
  const raw = isPlainObject(parsed.image) ? parsed.image : {};
  if (!IMAGE_TRANSLATORS.includes(raw.translator) && raw.manga !== false && raw.mangaEngine === 'local') {
    config.image.translator = raw.mangaTranslator === 'plamo' ? 'plamo' : 'google';
  }
  return config;
}

function describeFallback(w) {
  const how = w.fallback === 'conservative' ? '退到保守值（關掉／不用快捷鍵）'
    : w.fallback === 'default+conservative' ? '整塊改用預設值，其中的開關已關閉（退到保守值）'
      : w.fallback === 'items' ? '只丟掉清單裡不合的項目、其餘照用'
        : w.fallback === 'ai-default' ? '改用目前所選 AI 的預設模型'
          : w.fallback === 'ai-disabled' ? '停用這個用途（不送給任何 AI）' : '改用預設值';
  return `${w.path} 不正確（${w.message}），這次${how}；檔案裡的原值不會被改掉`;
}

function patchLeafPaths(patch, prefix = []) {
  const out = [];
  for (const k of Object.keys(patch)) {
    const keys = [...prefix, k];
    if (isPlainObject(patch[k])) out.push(...patchLeafPaths(patch[k], keys));
    else out.push(keys);
  }
  return out;
}
const startsWithKeys = (a, b) => b.length <= a.length && b.every((k, i) => a[i] === k);

function parseConfigText(text, configPath) {
  let parsed;
  try {
    parsed = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    throw new ConfigError(`config.json 不是合法的 JSON，請檢查語法（逗號、引號、括號）或刪掉它讓伺服器重新建立：${configPath}`);
  }
  if (!isPlainObject(parsed)) throw new ConfigError(`config.json 內容必須是物件（${configPath}）`);
  return parsed;
}

async function loadConfig(configPath, { fsp = fs.promises } = {}) {
  let text;
  try {
    text = await fsp.readFile(configPath, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    const e = new ConfigError(`找不到設定檔：${configPath}`);
    e.code = 'CONFIG_NOT_FOUND';
    e.missing = true;
    throw e;
  }
  return settleConfig(parseConfigText(text, configPath), configPath);
}

async function loadOrCreateConfig(configPath, { fsp = fs.promises } = {}) {
  let text = null;
  try {
    text = await fsp.readFile(configPath, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }

  if (text === null) {
    const config = defaultConfig();
    config.token = generateToken();
    await writeJsonAtomic(configPath, config, fsp);
    return { config, created: true, warnings: [], preserved: [] };
  }

  const { config, warnings, preserved } = settleConfig(parseConfigText(text, configPath), configPath);
  return { config, created: false, warnings, preserved };
}

function createConfigStore(configPath, initialConfig, { fsp = fs.promises, preserved: initialPreserved = [] } = {}) {
  let current = deepFreeze(clone(initialConfig));
  let chain = Promise.resolve();
  let preserved = Array.isArray(initialPreserved) ? initialPreserved.map((x) => ({ keys: x.keys.slice(), value: clone(x.value) })) : [];

  function fileContent(value, touched) {
    preserved = preserved.filter((x) => !touched.some((t) => startsWithKeys(t, x.keys) || startsWithKeys(x.keys, t)));
    if (!preserved.length) return value;
    const out = clone(value);
    for (const x of preserved) setAt(out, x.keys, clone(x.value));
    return out;
  }

  function get() {
    return current;
  }

  function enqueue(getPatch, { allowAi = false } = {}) {
    const run = async () => {
      const base = current;
      const patch = getPatch(base);
      if (!isPlainObject(patch)) throw new ConfigError('設定必須是物件', [{ path: '', message: '設定必須是物件' }]);
      const safePatch = clone(patch);
      delete safePatch.token;
      delete safePatch.claude;
      if (!allowAi) delete safePatch.ai;
      if (isPlainObject(safePatch.live)) for (const k of LIVE_LOCAL_KEYS) delete safePatch.live[k];
      const merged = deepMerge(base, safePatch);
      merged.token = base.token;
      merged.claude = clone(base.claude);
      if (isPlainObject(base.live) && isPlainObject(merged.live)) for (const k of LIVE_LOCAL_KEYS) merged.live[k] = base.live[k];
      const mode = isPlainObject(merged.general) ? merged.general.displayMode : undefined;
      const touched = patchLeafPaths(safePatch);
      if (isPlainObject(merged.live) && DISPLAY_MODES.includes(mode) && !(isPlainObject(base.general) && base.general.displayMode === mode)) {
        merged.live.bilingual = mode === 'dual';
        touched.push(['live', 'bilingual']);
      }
      // 介面語言跟著預設目標語言（plans/yakuru-ui-lang-follow.md D1）：
      if (isPlainObject(merged.general)) {
        const pg = isPlainObject(safePatch.general) ? safePatch.general : {};
        const baseUi = isPlainObject(base.general) ? base.general.uiLang : undefined;
        if (Object.prototype.hasOwnProperty.call(pg, 'uiLang') && !Object.prototype.hasOwnProperty.call(pg, 'uiLangFollow') && pg.uiLang !== baseUi) {
          merged.general.uiLangFollow = false;
          touched.push(['general', 'uiLangFollow']);
        }
        if (merged.general.uiLangFollow === true && TARGET_LANGS.includes(merged.general.targetLang)) {
          const ui = uiLangForTarget(merged.general.targetLang);
          if (merged.general.uiLang !== ui || baseUi !== ui) {
            merged.general.uiLang = ui;
            touched.push(['general', 'uiLang']);
          }
        }
      }
      const { errors, value } = validateSettings(merged);
      if (errors.length) throw new ConfigError('設定值不正確', errors);
      const keep = preserved;
      try {
        await writeJsonAtomic(configPath, fileContent(value, touched), fsp);
      } catch (err) {
        preserved = keep;
        throw err;
      }
      current = deepFreeze(value);
      return { previous: base, settings: current };
    };
    const p = chain.then(run, run);
    chain = p.then(() => undefined, () => undefined);
    return p;
  }

  function update(patch) {
    return enqueue(() => patch);
  }

  function mutate(fn) {
    return enqueue((base) => {
      const patch = fn(base);
      if (patch && typeof patch.then === 'function') {
        Promise.resolve(patch).catch(() => {});
        throw new ConfigError('設定必須是物件', [{ path: '', message: 'mutate 的 fn 必須同步回傳 patch' }]);
      }
      return patch;
    });
  }

  function switchAi(provider, { accept } = {}) {
    return enqueue((base) => {
      const fail = (p, message) => { throw new ConfigError('設定值不正確', [{ path: p, message }]); };
      if (!AI_PROVIDERS.includes(provider)) fail('ai.provider', `必須是下列其中之一：${AI_PROVIDERS.join('、')}`);
      if (accept !== true && !aiAccepted(base, provider)) fail(`ai.accepted.${provider}`, '要先同意才能使用這個 AI');
      const prev = aiProviderOf(base);
      const saved = clone(base.ai.saved);
      for (const x of preserved) {
        const [group, task] = x.keys;
        const owner = providerOfModel(x.value);
        if (group === 'models' && base.models[task] === AI_DISABLED_MODEL && owner) saved[owner][task] = x.value;
      }
      const models = {};
      for (const task of AI_TASKS) {
        const cur = base.models[task];
        if (cur === GOOGLE_MODEL || cur === PLAMO_MODEL) continue;
        if (providerOfModel(cur) === prev) saved[prev][task] = cur;
        models[task] = saved[provider][task] || (provider === 'claude' ? defaultConfig().models[task] : AI_DEFAULT_MODEL[provider]);
      }
      const ai = { provider, saved };
      if (provider !== 'claude') ai.accepted = { [provider]: true };
      return { ai, models };
    }, { allowAi: true });
  }

  return { get, update, mutate, switchAi, path: configPath };
}

module.exports = {
  ALLOWED_MODELS,
  PLAMO_MODEL,
  PLAMO_TASKS,
  GOOGLE_MODEL,
  GOOGLE_TASKS,
  AI_PROVIDERS,
  AI_TASKS,
  AI_MODELS,
  AI_DEFAULT_MODEL,
  AI_DISABLED_MODEL,
  providerOfModel,
  aiProviderOf,
  aiAccepted,
  aiTaskState,
  TARGET_LANGS,
  THEMES,
  DISPLAY_MODES,
  TRANSLATION_ORDERS,
  TASKS,
  WEBPAGE_SCOPES,
  BALL_SIDES,
  SELECTION_TRIGGERS,
  INPUT_SHORTCUTS,
  WRITE_SHORTCUTS,
  WRITE_TARGET_LANGS,
  WRITE_TONES,
  UI_LANGS,
  uiLangForTarget,
  LIVE_SHORTCUTS,
  WHISPER_MODELS,
  LIVE_ENGINES,
  CHAT_ENGINES,
  LIVE_ASR_ENGINES,
  IMAGE_TRANSLATORS,
  PLAMO_SIZES,
  PLAMO_PARALLEL_MIN,
  PLAMO_PARALLEL_MAX,
  DEFAULT_PLAMO_PARALLEL,
  LIVE_LOCAL_PATH_KEYS,
  LIVE_LOCAL_KEYS,
  MAX_RELEASE_AFTER_SEC,
  MAX_PLAMO_GLOSSARY,
  MAX_PLAMO_TERM_CHARS,
  ConfigError,
  defaultConfig,
  generateToken,
  deepMerge,
  toPublicSettings,
  toResponseSettings,
  siteHostOf,
  isSiteHost,
  validateSettings,
  sanitizePatch,
  writeJsonAtomic,
  loadConfig,
  loadOrCreateConfig,
  CONSERVATIVE_KEYS,
  SITE_LIST_KEYS,
  describeFallback,
  createConfigStore,
};
