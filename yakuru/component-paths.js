'use strict';
// 可選元件的根目錄與「受管的 Whisper 模型資料夾」規則（plans/imt-lite-dist-stage2.md 第 3 包「2c」）。
// - 受管的 Haas-ja（plans/yakuru-components-memory.md）：<根目錄>\haas\speech\（speech.cpp 的 speech.exe＋speech.dll）與 <根目錄>\haas\models\（模型檔）。
// - 漫畫本機翻譯（plans/yakuru-manga-local.md 第 6 節）：<根目錄>\models\manga-local\ 與 <根目錄>\models\manga-ocr-vl\。

const fs = require('node:fs');
const path = require('node:path');

const WHISPER_MODEL = 'large-v3-turbo';
const WHISPER_MODEL_FILES = Object.freeze(['model.bin', 'config.json', 'preprocessor_config.json', 'tokenizer.json', 'vocabulary.json']);

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$/;
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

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

function modelDirComplete(dir, marker, required) {
  if (typeof dir !== 'string' || !dir) return false;
  try {
    const v = JSON.parse(fs.readFileSync(path.join(dir, 'installed.json'), 'utf8'));
    if (!isPlainObject(v) || v.model !== marker || !Array.isArray(v.files) || !v.files.length) return false;
    if (!v.files.every((f) => isPlainObject(f) && relPathOk(f.path) && Number.isSafeInteger(f.size))) return false;
    const listed = new Set(v.files.map((f) => f.path));
    if (!required.every((n) => listed.has(n))) return false;
    return v.files.every((f) => fileSize(path.join(dir, ...f.path.split('/'))) === f.size);
  } catch { return false; }
}

function modelDirMarked(dir, marker) {
  if (typeof dir !== 'string' || !dir) return false;
  try {
    const v = JSON.parse(fs.readFileSync(path.join(dir, 'installed.json'), 'utf8'));
    return isPlainObject(v) && v.model === marker;
  } catch { return false; }
}

function whisperModelComplete(dir) {
  return modelDirComplete(dir, WHISPER_MODEL, WHISPER_MODEL_FILES);
}

// ---- 漫畫本機翻譯（plans/yakuru-manga-local.md 第 6 節）----
const MANGA_LOCAL_MODEL = 'manga-local';
const MANGA_LOCAL_FILES = Object.freeze([
  'detector/config.json', 'detector/preprocessor_config.json', 'detector/model.safetensors',
  'manga-ocr/config.json', 'manga-ocr/preprocessor_config.json', 'manga-ocr/pytorch_model.bin', 'manga-ocr/vocab.txt', 'manga-ocr/tokenizer_config.json',
  'lama/lama_large_512px.ckpt',
]);
const MANGA_OCR_VL_MODEL = 'manga-ocr-vl';
const MANGA_OCR_VL_FILES = Object.freeze([
  'config.json', 'generation_config.json', 'preprocessor_config.json', 'chat_template.jinja', 'tokenizer.json', 'tokenizer_config.json', 'model.safetensors',
]);

function mangaLocalDir(root) { return under(root, 'models', 'manga-local'); }
function mangaOcrVlDir(root) { return under(root, 'models', 'manga-ocr-vl'); }
function mangaLocalPaths(root) {
  const d = mangaLocalDir(root);
  if (!d) return null;
  return {
    detectorDir: path.join(d, 'detector'),
    ocrDir: path.join(d, 'manga-ocr'),
    lamaCkpt: path.join(d, 'lama', 'lama_large_512px.ckpt'),
  };
}
function mangaLocalComplete(root) { return modelDirComplete(mangaLocalDir(root), MANGA_LOCAL_MODEL, MANGA_LOCAL_FILES); }
function mangaOcrVlComplete(root) { return modelDirComplete(mangaOcrVlDir(root), MANGA_OCR_VL_MODEL, MANGA_OCR_VL_FILES); }

const MANAGED_MODELS = Object.freeze({
  asr: Object.freeze({ dir: whisperModelDir, marker: WHISPER_MODEL, files: WHISPER_MODEL_FILES }),
  'manga-local': Object.freeze({ dir: mangaLocalDir, marker: MANGA_LOCAL_MODEL, files: MANGA_LOCAL_FILES }),
  'manga-ocr-vl': Object.freeze({ dir: mangaOcrVlDir, marker: MANGA_OCR_VL_MODEL, files: MANGA_OCR_VL_FILES }),
});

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
  modelDirComplete,
  modelDirMarked,
  MANGA_LOCAL_MODEL,
  MANGA_LOCAL_FILES,
  MANGA_OCR_VL_MODEL,
  MANGA_OCR_VL_FILES,
  MANAGED_MODELS,
  mangaLocalDir,
  mangaLocalPaths,
  mangaOcrVlDir,
  mangaLocalComplete,
  mangaOcrVlComplete,
};
