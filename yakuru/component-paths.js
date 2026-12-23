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
// - 漫畫本機翻譯（plans/yakuru-manga-local.md 第 6 節）：<根目錄>\models\manga-local\ 與 <根目錄>\models\manga-ocr-vl\，
//   components.js（安裝、狀態）與 manga-local-host.js（啟動 worker）共用；規則見下面「漫畫本機翻譯」一節。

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

// 受管模型資料夾完整：installed.json 的認領記號（model）相符、檔案清單有 required 的每一個檔，而且清單上每個檔都在、大小相符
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

// 資料夾裡有 installed.json、認領記號相符（＝引擎放的，不是使用者的；檔案齊不齊另外看 modelDirComplete）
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
// 兩個元件各擁有一個頂層模型資料夾、各寫自己的 installed.json（認領記號＝元件代號）：
//   manga-local：<根>\models\manga-local\{detector,manga-ocr,lama}\（找字 ogkalu、讀字 manga-ocr、擦字兩個 LaMa 權重）
//   manga-ocr-vl：<根>\models\manga-ocr-vl\（PaddleOCR-VL 1.5，只在有 NVIDIA 顯示卡時用）
// worker（manga-local-host.js）用 mangaLocalPaths 給命令列參數、用 *Complete 判斷能不能用（只看檔案，不跑 Python）。
// 檔案清單＝實測過「少一個就載不起來或結果不同」的最小集合（C:\…\compfacts 的查證；manga-ocr 上游沒有 safetensors，用 pytorch_model.bin）
const MANGA_LOCAL_MODEL = 'manga-local';
const MANGA_LOCAL_FILES = Object.freeze([
  'detector/config.json', 'detector/preprocessor_config.json', 'detector/model.safetensors',
  'manga-ocr/config.json', 'manga-ocr/preprocessor_config.json', 'manga-ocr/pytorch_model.bin', 'manga-ocr/vocab.txt', 'manga-ocr/tokenizer_config.json',
  'lama/big-lama.pt', 'lama/lama_large_512px.ckpt',
]);
const MANGA_OCR_VL_MODEL = 'manga-ocr-vl';
const MANGA_OCR_VL_FILES = Object.freeze([
  'config.json', 'generation_config.json', 'preprocessor_config.json', 'chat_template.jinja', 'tokenizer.json', 'tokenizer_config.json', 'model.safetensors',
]);

function mangaLocalDir(root) { return under(root, 'models', 'manga-local'); }
function mangaOcrVlDir(root) { return under(root, 'models', 'manga-ocr-vl'); }
// worker 的命令列參數（--detector-dir --ocr-dir --lama-pt --lama-ckpt）；沒有根目錄 → null
function mangaLocalPaths(root) {
  const d = mangaLocalDir(root);
  if (!d) return null;
  return {
    detectorDir: path.join(d, 'detector'),
    ocrDir: path.join(d, 'manga-ocr'),
    lamaPt: path.join(d, 'lama', 'big-lama.pt'),
    lamaCkpt: path.join(d, 'lama', 'lama_large_512px.ckpt'),
  };
}
function mangaLocalComplete(root) { return modelDirComplete(mangaLocalDir(root), MANGA_LOCAL_MODEL, MANGA_LOCAL_FILES); }
function mangaOcrVlComplete(root) { return modelDirComplete(mangaOcrVlDir(root), MANGA_OCR_VL_MODEL, MANGA_OCR_VL_FILES); }

// components.js 用：有受管模型資料夾的元件 → { dir(root), marker, files（必要的檔） }
const MANAGED_MODELS = Object.freeze({
  asr: Object.freeze({ dir: whisperModelDir, marker: WHISPER_MODEL, files: WHISPER_MODEL_FILES }),
  'manga-local': Object.freeze({ dir: mangaLocalDir, marker: MANGA_LOCAL_MODEL, files: MANGA_LOCAL_FILES }),
  'manga-ocr-vl': Object.freeze({ dir: mangaOcrVlDir, marker: MANGA_OCR_VL_MODEL, files: MANGA_OCR_VL_FILES }),
});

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
