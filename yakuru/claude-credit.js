'use strict';
/* Claude 用哪個計費來源、用了多少（plans/yakuru-api-credit.md）。唯一狀態：<資料位置>/claude-credit.json（金鑰是 DPAPI 密文）；解開的金鑰只在記憶體。

   createClaudeCredit({ file, onChange?, log?, now?, crypt?, write?, saveDelayMs? })
   load()                      啟動時 await 一次；不丟例外（檔壞掉、金鑰解不開都當成沒有金鑰、沒勾）；完成前 lease() 回 null
   給呼叫 claude 的地方（同步）：
     lease({ subscriptionOnly })  null＝沒存過金鑰，環境完全照舊｜{ source:'credit', gen, env }｜{ source:'subscription', gen:null, env }
                                  env 交給 claude.childEnv（值是 undefined＝刪掉）；含金鑰，不可寫進 log。gen 變了＝勾選或金鑰變過
     addCost(gen, usd)            這一次增加的費用；常駐行程的累計差額由呼叫者自己減
     exhausted(gen, reason)       額度用完：gen 是現在這一代才取消勾選並回 true；false＝別人已處理。兩種都該改用月費重送
     noteApiError(gen, code)      其他 API 錯誤（claude.classifyApiError 的代碼），不取消勾選；auth 另放一次通知（同一個 gen 只放一次）
   給設定頁（非同步，失敗丟 CreditError，.status 是 HTTP 狀態碼）：
     setKey(key)、clearKey()、enable({ confirmed:true })、disable()、setPeriod({ amountUsd?, expiresOn?, restart?, confirm? })，都回 view()
     setPlan(plan)                claude.checkLogin 回的 plan；null＝讀不到
     view()                       可以整份回給設定頁，沒有完整金鑰；spent＝用完後估計剩餘還不能信
   takeNotice()                'credit-exhausted'｜'credit-low'｜'credit-key-invalid'｜null，拿走就清掉（金鑰無效只在記憶體，排在前兩種後面）
   active()                    勾著而且有金鑰
   onChange({ type })          'key'｜'cleared'｜'enabled'｜'disabled'｜'exhausted'：每一種都要把預熱的閒置行程全部收掉
                               （池子的分組看不出「值是 undefined」的差別，存金鑰前後的月費行程會被當成同一組）
   flush()、close()            把還沒寫的用量寫完；關機時等 claude 工作都結束再叫 close()，之後才回來的費用不會寫檔
   直播：claude.interpretEnvelope 的 apiError 不分計費來源都會附上，只有那個行程是 source:'credit' 時才照它動作 */

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const { writeJsonAtomic } = require('./config');
const { subscriptionEnv, CREDIT_ERROR_MESSAGES } = require('./claude');

const KEY_RE = /^sk-ant-[A-Za-z0-9_-]+$/;
const REJECTED_KEY_RE = /^sk-ant-(?:admin|oat)/;
const KEY_MIN = 20;
const KEY_MAX = 256;
const CIPHER_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const MAX_CIPHER_CHARS = 8192;
const DPAPI_TIMEOUT_MS = 20000;
const SAVE_DELAY_MS = 1000;
const LOW_RATIO = 0.1;
const MAX_AMOUNT_USD = 100000;
const NOTICES = Object.freeze(['credit-exhausted', 'credit-low']);
const KEY_INVALID_NOTICE = 'credit-key-invalid';
const AUTO_OFF_REASONS = Object.freeze(['credit-exhausted', 'key-unreadable']);
const INELIGIBLE_PLANS = new Set(['free', 'pro', 'enterprise']);
const ELIGIBLE_PLANS = new Set(['max', 'ultra', 'team']);
const PLAN_AMOUNT_USD = Object.freeze({ max_20x: 200, ultra: 200, max_5x: 100 });
const PERIOD_FIELDS = new Set(['amountUsd', 'expiresOn', 'restart', 'confirm']);

const CREDIT_ERRORS = Object.freeze({
  INVALID_KEY: [400, '金鑰格式不對：要用 Claude Console 建立的 API 金鑰（sk-ant- 開頭，不能是管理用或登入用的）'],
  NOT_CONFIRMED: [400, '還沒確認，沒有勾選'],
  INVALID_PERIOD: [400, '額度金額或到期日不對'],
  NO_KEY: [409, '還沒有金鑰，不能勾選'],
  PLAN_NOT_ELIGIBLE: [409, '目前的 Claude 方案沒有贈送 API 額度，不能勾選'],
  ENCRYPT_FAILED: [500, 'Windows 加密失敗，金鑰沒有存'],
  UNSUPPORTED_PLATFORM: [501, '只有 Windows 能安全保存金鑰，金鑰沒有存'],
  SAVE_FAILED: [500, '寫不進狀態檔，請確認磁碟空間與權限後再試一次'],
});

class CreditError extends Error {
  constructor(code) {
    super(CREDIT_ERRORS[code][1]);
    this.name = 'CreditError';
    this.code = code;
    this.status = CREDIT_ERRORS[code][0];
  }
}

const defaultLog = { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };
const ts = () => new Date().toISOString();

const psCommand = (method, input, output) => [
  "$ErrorActionPreference = 'Stop'",
  "[void][Reflection.Assembly]::LoadWithPartialName('System.Security')",
  '$t = [Console]::In.ReadToEnd().Trim()',
  `$b = [Security.Cryptography.ProtectedData]::${method}(${input}, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)`,
  `[Console]::Out.Write(${output})`,
].join('; ');
const PS_PROTECT = psCommand('Protect', '[Text.Encoding]::ASCII.GetBytes($t)', '[Convert]::ToBase64String($b)');
const PS_UNPROTECT = psCommand('Unprotect', '[Convert]::FromBase64String($t)', '[Text.Encoding]::ASCII.GetString($b)');

function createDpapi({ platform = process.platform, spawn: spawnFn = spawn, timeoutMs = DPAPI_TIMEOUT_MS } = {}) {
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const run = (command, input) => new Promise((resolve, reject) => {
    if (platform !== 'win32') { reject(new CreditError('UNSUPPORTED_PLATFORM')); return; }
    const failed = () => reject(new Error('DPAPI 失敗'));
    let child;
    try {
      child = spawnFn(exe, ['-NoProfile', '-NonInteractive', '-Command', command], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: false });
    } catch { failed(); return; }
    const out = [];
    const timer = setTimeout(() => { try { child.kill(); } catch { } failed(); }, timeoutMs);
    child.stdout.on('data', (c) => out.push(c));
    child.stderr.resume();
    child.stdin.on('error', () => { });
    child.once('error', () => { clearTimeout(timer); failed(); });
    child.once('close', (code) => {
      clearTimeout(timer);
      const text = Buffer.concat(out).toString('utf8').trim();
      if (code === 0 && text) resolve(text); else failed();
    });
    child.stdin.end(input, 'utf8');
  });
  return { encrypt: (key) => run(PS_PROTECT, key), decrypt: (cipher) => run(PS_UNPROTECT, cipher) };
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isKey = (v) => typeof v === 'string' && v.length >= KEY_MIN && v.length <= KEY_MAX && KEY_RE.test(v) && !REJECTED_KEY_RE.test(v);
const isAmount = (v) => typeof v === 'number' && v > 0 && v <= MAX_AMOUNT_USD;
const isCost = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const roundUsd = (v) => Math.round(v * 1e6) / 1e6;

const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const formatDay = (y, m, d) => `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

function parseDay(text) {
  const m = typeof text === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(text) : null;
  if (!m) return null;
  const [y, mo, d] = m.slice(1).map(Number);
  return y >= 2000 && mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(y, mo) ? { y, m: mo, d } : null;
}

function localDay(ms) {
  const t = new Date(ms);
  return formatDay(t.getFullYear(), t.getMonth() + 1, t.getDate());
}

function nextDay(day) {
  const { y, m, d } = parseDay(day);
  const t = new Date(Date.UTC(y, m - 1, d + 1));
  return formatDay(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

function nextExpiry(day, anchorDay) {
  const { y, m } = parseDay(day);
  const [ny, nm] = m === 12 ? [y + 1, 1] : [y, m + 1];
  return formatDay(ny, nm, Math.min(anchorDay, daysInMonth(ny, nm)));
}

function emptyState() {
  return {
    keyCipher: null, last4: null, enabled: false, periodStart: null, expiresOn: null, anchorDay: null, amountUsd: null, usedUsd: 0,
    lowNotified: false, needsConfirm: false, notice: null, spent: false, lastAutoOff: null,
  };
}

function readState(raw) {
  const s = emptyState();
  if (!isObject(raw)) return s;
  if (typeof raw.keyCipher === 'string' && raw.keyCipher.length <= MAX_CIPHER_CHARS && CIPHER_RE.test(raw.keyCipher)) {
    s.keyCipher = raw.keyCipher;
    s.enabled = raw.enabled === true;
  }
  if (parseDay(raw.periodStart)) s.periodStart = raw.periodStart;
  const expiry = parseDay(raw.expiresOn);
  if (expiry) {
    s.expiresOn = raw.expiresOn;
    s.anchorDay = Number.isInteger(raw.anchorDay) && raw.anchorDay >= expiry.d && raw.anchorDay <= 31 ? raw.anchorDay : expiry.d;
  }
  if (isAmount(raw.amountUsd)) s.amountUsd = raw.amountUsd;
  if (isCost(raw.usedUsd)) s.usedUsd = raw.usedUsd;
  s.lowNotified = raw.lowNotified === true;
  s.needsConfirm = raw.needsConfirm === true;
  s.spent = raw.spent === true;
  if (NOTICES.includes(raw.notice)) s.notice = raw.notice;
  const off = raw.lastAutoOff;
  if (isObject(off) && AUTO_OFF_REASONS.includes(off.reason) && Number.isFinite(Date.parse(off.at))) {
    s.lastAutoOff = { at: new Date(off.at).toISOString(), reason: off.reason };
  }
  return s;
}

function createClaudeCredit({
  file, onChange, log = defaultLog, now = Date.now, crypt = createDpapi(), write = writeJsonAtomic, saveDelayMs = SAVE_DELAY_MS,
} = {}) {
  let state = emptyState();
  let key = null;
  let gen = 0;
  let plan = null;
  let lastApiError = null;
  let keyNoticePending = false;
  let keyNoticeGen = null;
  let dirty = false;
  let timer = null;
  let writing = Promise.resolve();
  let ops = Promise.resolve();
  let closed = false;
  let lowTaken = 0;

  const active = () => state.enabled && key !== null;
  const iso = () => new Date(now()).toISOString();

  function save() {
    clearTimeout(timer);
    timer = null;
    dirty = true;
    const p = writing.then(async () => {
      if (!dirty) return;
      dirty = false;
      try { await write(file, state); } catch { dirty = true; throw new CreditError('SAVE_FAILED'); }
    });
    writing = p.catch(() => { });
    return p;
  }
  const saveQuietly = () => save().catch(() => { log.warn(`[yakuru] ${ts()} API 額度的狀態寫檔失敗`); });
  function saveSoon() {
    dirty = true;
    if (timer || closed) return;
    timer = setTimeout(saveQuietly, saveDelayMs);
    if (timer.unref) timer.unref();
  }

  function changed(type) {
    gen += 1;
    keyNoticePending = false;
    if (typeof onChange === 'function') { try { onChange({ type }); } catch { } }
  }
  function serialize(fn) {
    const p = ops.then(fn);
    ops = p.catch(() => { });
    return p;
  }

  const planNames = () => (plan ? [plan.planTier, plan.subscriptionType] : []);
  function planStatus() {
    const type = plan && plan.subscriptionType;
    if (INELIGIBLE_PLANS.has(type)) return 'ineligible';
    return ELIGIBLE_PLANS.has(type) ? 'eligible' : 'unknown';
  }
  function amount() {
    if (state.amountUsd !== null) return { usd: state.amountUsd, source: 'user' };
    const name = planNames().find((n) => typeof n === 'string' && Object.hasOwn(PLAN_AMOUNT_USD, n));
    return name ? { usd: PLAN_AMOUNT_USD[name], source: 'plan' } : { usd: null, source: null };
  }
  const remaining = () => { const { usd } = amount(); return usd === null ? null : Math.max(0, roundUsd(usd - state.usedUsd)); };

  function rollPeriod() {
    const today = localDay(now());
    if (state.expiresOn === null || today <= state.expiresOn) return;
    let last = state.expiresOn;
    let next = nextExpiry(last, state.anchorDay);
    while (next < today) { last = next; next = nextExpiry(last, state.anchorDay); }
    Object.assign(state, { expiresOn: next, periodStart: nextDay(last), usedUsd: 0, amountUsd: null, lowNotified: false, needsConfirm: true, spent: false });
    if (state.notice === 'credit-low') state.notice = null;
    saveSoon();
  }

  function isLow() {
    const left = remaining();
    return left !== null && left <= amount().usd * LOW_RATIO;
  }

  function checkLow() {
    if (!active() || state.lowNotified || !isLow()) return;
    state.lowNotified = true;
    if (state.notice === null) state.notice = 'credit-low';
    saveSoon();
  }

  async function load() {
    let text;
    try { text = await fs.promises.readFile(file, 'utf8'); } catch (e) {
      if (e.code !== 'ENOENT') log.warn(`[yakuru] ${ts()} 讀不到 API 額度的狀態檔，當成沒有設定`);
      return;
    }
    try { state = readState(JSON.parse(text)); } catch {
      log.warn(`[yakuru] ${ts()} API 額度的狀態檔不是合法的 JSON，當成沒有設定`);
      return;
    }
    if (state.keyCipher === null) return;
    let plain = null;
    try { plain = await crypt.decrypt(state.keyCipher); } catch { plain = null; }
    if (isKey(plain)) { key = plain; state.last4 = plain.slice(-4); gen += 1; return; }
    log.warn(`[yakuru] ${ts()} 存著的 API 金鑰解不開（換過電腦或 Windows 帳號？），當成沒有金鑰`);
    if (!state.enabled) return;
    state.enabled = false;
    state.lastAutoOff = { at: iso(), reason: 'key-unreadable' };
    await saveQuietly();
  }

  function lease({ subscriptionOnly = false } = {}) {
    if (key === null) return null;
    if (subscriptionOnly || !active()) return { source: 'subscription', gen: null, env: subscriptionEnv() };
    return { source: 'credit', gen, env: { ANTHROPIC_API_KEY: key, CLAUDE_CODE_MAX_RETRIES: '1' } };
  }

  function addCost(g, usd) {
    if (!Number.isInteger(g) || g < 1 || g > gen || !isCost(usd) || usd === 0) return;
    rollPeriod();
    state.usedUsd = roundUsd(state.usedUsd + usd);
    saveSoon();
    checkLow();
  }

  function exhausted(g, reason) {
    if (g !== gen || !active()) return false;
    rollPeriod();
    state.enabled = false;
    state.spent = true;
    state.lastAutoOff = { at: iso(), reason: AUTO_OFF_REASONS.includes(reason) ? reason : 'credit-exhausted' };
    state.notice = 'credit-exhausted';
    log.info(`[yakuru] ${ts()} Claude API 額度用完，已取消勾選、改用月費`);
    changed('exhausted');
    saveQuietly();
    return true;
  }

  function noteApiError(g, code) {
    if (g !== gen) return;
    lastApiError = { at: iso(), code: Object.hasOwn(CREDIT_ERROR_MESSAGES, code) ? code : 'other' };
    if (code !== 'auth' || keyNoticeGen === g || !active()) return;
    keyNoticeGen = g;
    keyNoticePending = true;
  }

  function view() {
    rollPeriod();
    const { usd, source } = amount();
    return {
      enabled: active(), hasKey: key !== null, last4: key === null ? null : state.last4,
      usedUsd: state.usedUsd, amountUsd: usd, amountSource: source, remainingUsd: remaining(),
      periodStart: state.periodStart, expiresOn: state.expiresOn, needsConfirm: state.needsConfirm,
      planStatus: planStatus(), spent: state.spent, lastAutoOff: state.lastAutoOff && { ...state.lastAutoOff }, lastApiError: lastApiError && { ...lastApiError },
    };
  }

  function setKey(input) {
    const next = typeof input === 'string' ? input.trim() : '';
    if (!isKey(next)) return Promise.reject(new CreditError('INVALID_KEY'));
    return serialize(async () => {
      let cipher;
      try { cipher = await crypt.encrypt(next); } catch (e) {
        throw new CreditError(e instanceof CreditError ? e.code : 'ENCRYPT_FAILED');
      }
      if (typeof cipher !== 'string' || cipher.length > MAX_CIPHER_CHARS || !CIPHER_RE.test(cipher)) throw new CreditError('ENCRYPT_FAILED');
      const before = { keyCipher: state.keyCipher, last4: state.last4, spent: state.spent };
      const oldKey = key;
      Object.assign(state, { keyCipher: cipher, last4: next.slice(-4), enabled: false, notice: null, spent: false });
      key = next;
      lastApiError = null;
      changed('key');
      try { await save(); } catch (e) {
        Object.assign(state, before);
        key = oldKey;
        changed('key');
        throw e;
      }
      return view();
    });
  }

  function turnOff() {
    if (!state.enabled) return;
    state.enabled = false;
    state.notice = null;
    changed('disabled');
  }

  function clearKey() {
    turnOff();
    return serialize(async () => {
      Object.assign(state, { keyCipher: null, last4: null, enabled: false, notice: null, spent: false });
      key = null;
      lastApiError = null;
      changed('cleared');
      await save();
      return view();
    });
  }

  function enable(input) {
    if (!isObject(input) || input.confirmed !== true) return Promise.reject(new CreditError('NOT_CONFIRMED'));
    return serialize(async () => {
      if (key === null) throw new CreditError('NO_KEY');
      if (planStatus() === 'ineligible') throw new CreditError('PLAN_NOT_ELIGIBLE');
      if (active()) return view();
      rollPeriod();
      if (state.periodStart === null) state.periodStart = localDay(now());
      const wasSpent = state.spent;
      state.enabled = true;
      state.spent = false;
      state.notice = null;
      lastApiError = null;
      changed('enabled');
      const mine = gen;
      try { await save(); } catch (e) {
        if (gen === mine) { Object.assign(state, { enabled: false, spent: wasSpent }); changed('disabled'); }
        throw e;
      }
      return view();
    });
  }

  function disable() {
    turnOff();
    return serialize(async () => {
      turnOff();
      await save();
      return view();
    });
  }

  function setPeriod(input) {
    const invalid = () => Promise.reject(new CreditError('INVALID_PERIOD'));
    if (!isObject(input)) return invalid();
    const names = Object.keys(input);
    if (names.length === 0 || names.some((n) => !PERIOD_FIELDS.has(n))) return invalid();
    const { amountUsd, expiresOn, restart, confirm } = input;
    if (amountUsd !== undefined && amountUsd !== null && !isAmount(amountUsd)) return invalid();
    if (restart !== undefined && typeof restart !== 'boolean') return invalid();
    if (confirm !== undefined && typeof confirm !== 'boolean') return invalid();
    const today = localDay(now());
    const expiry = parseDay(expiresOn);
    if (expiresOn !== undefined && expiresOn !== null && (!expiry || expiresOn < today)) return invalid();
    return serialize(async () => {
      rollPeriod();
      const before = { ...state };
      if (expiresOn === null) Object.assign(state, { expiresOn: null, anchorDay: null });
      else if (expiry && expiresOn !== state.expiresOn) Object.assign(state, { expiresOn, anchorDay: expiry.d });
      if (amountUsd !== undefined) state.amountUsd = amountUsd;
      if (amountUsd !== undefined || confirm === true) state.needsConfirm = false;
      if (restart === true) Object.assign(state, { usedUsd: 0, periodStart: today, lowNotified: false });
      if (restart === true || (amountUsd !== undefined && amountUsd !== null)) state.spent = false;
      if (restart === true || amountUsd !== undefined) {
        if (state.notice === 'credit-low') Object.assign(state, { notice: null, lowNotified: false });
        else if (!isLow()) state.lowNotified = false;
      }
      checkLow();
      const mine = { ...state };
      const mineGen = gen;
      const takenBefore = lowTaken;
      try { await save(); } catch (e) {
        restorePeriod(before, mine, mineGen, lowTaken !== takenBefore);
        throw e;
      }
      return view();
    });
  }

  /* 存檔期間可能換期、加費用、拿走通知、用完或取消勾選，那些結果不能蓋掉（plans/yakuru-api-credit.md「做法」7、8） */
  function restorePeriod(before, mine, mineGen, told) {
    if (state.expiresOn !== mine.expiresOn) return;
    const { expiresOn, anchorDay, amountUsd, needsConfirm, periodStart } = before;
    const usedUsd = roundUsd(before.usedUsd + state.usedUsd - mine.usedUsd);
    Object.assign(state, { expiresOn, anchorDay, amountUsd, needsConfirm, periodStart, usedUsd });
    if (state.spent === mine.spent) state.spent = before.spent;
    state.lowNotified = before.lowNotified || (told && isLow());
    if (gen === mineGen && (state.notice === mine.notice || state.notice === 'credit-low')) {
      state.notice = told && before.notice === 'credit-low' ? null : before.notice;
    }
    checkLow();
  }

  function setPlan(next) {
    plan = isObject(next) ? { subscriptionType: next.subscriptionType || null, planTier: next.planTier || null } : null;
    checkLow();
  }

  function takeNotice() {
    const n = state.notice;
    if (n !== null) {
      if (n === 'credit-low') lowTaken += 1;
      state.notice = null;
      saveSoon();
      return n;
    }
    if (!keyNoticePending) return null;
    keyNoticePending = false;
    return KEY_INVALID_NOTICE;
  }

  async function flush() {
    await ops;
    if (dirty || timer) await saveQuietly();
    await writing;
  }

  async function close() {
    closed = true;
    await flush();
  }

  return { load, lease, addCost, exhausted, noteApiError, setKey, clearKey, enable, disable, setPeriod, setPlan, view, takeNotice, active, flush, close };
}

module.exports = { createClaudeCredit, createDpapi, CreditError, NOTICES: Object.freeze([...NOTICES, KEY_INVALID_NOTICE]) };
