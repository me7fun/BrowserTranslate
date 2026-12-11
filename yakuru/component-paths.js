'use strict';
// 可選元件的根目錄與「受管的 Whisper 模型資料夾」規則（plans/imt-lite-dist-stage2.md 第 3 包「2c」）。
// components.js（安裝、狀態、自檢）與 live-whisper.js（啟動 worker 時要不要帶 --model-dir）共用這一份，
// 不在兩處各寫一份路徑或「完整」的判斷——安裝後的自檢通過，就等於 worker 啟動時會用這個資料夾。
//
// - 根目錄：%LOCALAPPDATA%\Yakuru（沒有 LOCALAPPDATA → null＝元件功能停用、也不帶 --model-dir）。
// - 受管模型資料夾：<根目錄>\models\whisper\large-v3-turbo\（只提供這一個大小；其他大小、Haas-ja 照舊走 HF 快取／手動）。
// - 完整：installed.json 記的模型代號是 large-v3-turbo、檔案清單裡有 worker（faster-whisper）載入要的每一個檔，
//   而且清單上每個檔都在、大小相符。只讀幾個小檔與檔案大小，不讀模型內容。
// - 受管的 Haas-ja（plans/yakuru-components-memory.md）：<根目錄>\haas\speech\（speech.cpp 的 speech.exe＋speech.dll，
//   只從壓縮檔搬這兩個）與 <根目錄>\haas\models\Haas-616M-ja-v1.0-Q8_0.gguf。components.js（安裝、狀態）與
//   haas-host.js（伺服器自己開 speech serve）共用這一份；「能用」＝兩個執行檔都在、模型檔在。

const fs = require('node:fs');
const path = require('node:path');

const WHISPER_MODEL = 'large-v3-turbo';
// faster-whisper 從資料夾載入要的檔（model.bin＋CTranslate2 的 config／vocabulary＋tokenizer.json＋preprocessor_config.json；
// 少了 tokenizer.json 它會改去 Hugging Face 下載，離線時就載入失敗）
const WHISPER_MODEL_FILES = Object.freeze(['model.bin', 'config.json', 'preprocessor_config.json', 'tokenizer.json', 'vocabulary.json']);

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$/;
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// 相對路徑：/ 分隔，每段都是一般檔名（不含 ..、反斜線、冒號、磁碟代號，不以 / 開頭）
function relPathOk(s) {
  if (typeof s !== 'string' || s.length === 0 || s.length > 200) return false;
  if (/[\\:]/.test(s) || s.startsWith('/')) return false;
  return s.split('/').every((seg) => seg !== '.' && seg !== '..' && NAME_RE.test(seg));
}

function defaultRoot(env = process.env) {
  const base = env && env.LOCALAPPDATA;
  return typeof base === 'string' && base ? path.join(base, 'Yakuru') : null;
}

function whisperModelDir(root) {
  return typeof root === 'string' && root ? path.join(path.resolve(root), 'models', 'whisper', WHISPER_MODEL) : null;
}

// Haas-ja：speech.cpp 的執行檔（Windows 版壓縮檔只取這兩個檔）、受管模型檔名、模型在 /v1/models 的名稱（＝live-haas.js 的 DEFAULT_HAAS_MODEL）
const HAAS_SPEECH_FILES = Object.freeze(['speech.exe', 'speech.dll']);
const HAAS_MODEL_FILE = 'Haas-616M-ja-v1.0-Q8_0.gguf';
const HAAS_MODEL_NAME = 'Haas-ja-v1.0';

const under = (root, ...parts) => (typeof root === 'string' && root ? path.join(path.resolve(root), ...parts) : null);
function haasSpeechDir(root) { return under(root, 'haas', 'speech'); }
function haasSpeechExe(root) { return under(root, 'haas', 'speech', HAAS_SPEECH_FILES[0]); }
function haasModelDir(root) { return under(root, 'haas', 'models'); }
function haasModelFile(root) { return under(root, 'haas', 'models', HAAS_MODEL_FILE); }

function fileSize(p) {
  try { const s = fs.statSync(p); return s.isFile() ? s.size : null; } catch { return null; }
}

function whisperModelComplete(dir) {
  if (typeof dir !== 'string' || !dir) return false;
  try {
    const v = JSON.parse(fs.readFileSync(path.join(dir, 'installed.json'), 'utf8'));
    if (!isPlainObject(v) || v.model !== WHISPER_MODEL || !Array.isArray(v.files) || !v.files.length) return false;
    if (!v.files.every((f) => isPlainObject(f) && relPathOk(f.path) && Number.isSafeInteger(f.size))) return false;
    const listed = new Set(v.files.map((f) => f.path));
    if (!WHISPER_MODEL_FILES.every((n) => listed.has(n))) return false;
    return v.files.every((f) => fileSize(path.join(dir, ...f.path.split('/'))) === f.size);
  } catch { return false; }
}

// 受管的 Haas-ja 齊不齊（只看檔案在不在，不跑自檢）：{ speechFound, modelFound }
function haasFiles(root) {
  const dir = haasSpeechDir(root);
  const model = haasModelFile(root);
  return {
    speechFound: !!dir && HAAS_SPEECH_FILES.every((n) => fileSize(path.join(dir, n)) !== null),
    modelFound: !!model && fileSize(model) !== null,
  };
}

module.exports = {
  HAAS_SPEECH_FILES,
  HAAS_MODEL_FILE,
  HAAS_MODEL_NAME,
  haasSpeechDir,
  haasSpeechExe,
  haasModelDir,
  haasModelFile,
  haasFiles,
  WHISPER_MODEL,
  WHISPER_MODEL_FILES,
  NAME_RE,
  relPathOk,
  defaultRoot,
  whisperModelDir,
  whisperModelComplete,
};
