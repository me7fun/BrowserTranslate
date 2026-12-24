'use strict';
// 可選元件的「有沒有／安裝／移除」（plans/imt-lite-dist-stage2.md 第 1 包「2a 引擎與 API」）。
//
// - 元件（代號固定，安裝位置寫死在 %LOCALAPPDATA%\Yakuru\ 底下，就是現有程式預設會找的位置）：
//   python-env（官方 Python 的 NuGet 套件解到 python\＋用它建的 whisper-venv；不跑安裝程式、不寫登錄檔、不碰使用者自己的 Python）、
//   image-render（譯圖的 pip 套件）、asr（語音辨識的 pip 套件＋Whisper 模型資料夾）、
//   llama-server（plamo\llama\）、plamo-2b／plamo-8b／plamo-31b（plamo\models\ 的 GGUF）、
//   haas-ja（speech.cpp 的 speech.exe＋speech.dll 放 haas\speech\、Haas-ja 的 GGUF 放 haas\models\；plans/yakuru-components-memory.md）。
// - 不換掉、不刪除沒有紀錄的東西：python\、whisper-venv\、plamo\llama\、受管 Whisper 模型資料夾已經在（後三者要非空）、
//   state.json 沒有這個元件的紀錄、也不是 external 可用的狀態 → blocked TARGET_EXISTS。引擎只換掉／刪除自己有紀錄的資料夾
//  （Whisper 模型資料夾另認引擎自己寫的 installed.json：Python 環境重裝時語音辨識的紀錄作廢，模型資料夾仍是這裡放的）。
// - 清單（components-manifest.json）：伺服器啟動時讀一次並驗證（https、主機在寫死的允許清單、SHA-256 格式、相對路徑不含 ..、
//   未知欄位拒絕）；驗不過 → 整個元件功能停用（describe() 回 manifestError），其他功能照常。API 不收網址、路徑、版本。
// - 狀態：missing｜installed（state.json 有紀錄）｜external（檔案在、不是這裡裝的）｜installing｜removing｜failed（errorCode）｜
//   unavailable（清單沒有或 available:false）｜blocked（blockers：NEEDS_<依賴>、NO_NVIDIA_GPU、LOW_VRAM、LOW_DISK、EXTERNAL_ENV、TARGET_EXISTS）。
//   「有沒有」看實際檔案＋最小自檢（venv 的 python 能 import、llama-server --version 結束碼 0、模型檔大小）；自檢結果快取到下一次
//   工作結束或 describe({ recheck: true })。effective：設定檔的自訂路徑（live.pythonPath 等，仍然不經 API）有沒有蓋過受管位置。
// - 工作：同時只一個（COMPONENT_BUSY）。交易紀錄 components\job.json（先寫暫存檔再改名）：每進一個階段先改紀錄再動手；
//   正常結束（成功或已還原）才刪。階段：stopping → download → pip-download → python-install（解 NuGet 套件）→ venv → pip-install →
//   place → extract → swap → selftest → committing → cleanup →（本機翻譯）warmup（安裝）；stopping → removing → committing（移除）；
//   失敗時 rollback。只有 stopping／download／pip-download／waiting（換環境）可以取消；其他階段收到取消先記下，到下一個安全點才停並還原
//  （暖機在提交之後：取消只停暖機，元件維持已安裝）。
// - 換資料夾的暫存與備份用引擎專用的名稱（<目標>.imt-new-／.imt-old-<工作代號>），只動交易紀錄記下的；使用者的 .new／.old 不碰。
// - 下載的保留：失敗（不是取消）時大小與 SHA-256 都驗過的下載檔、pip 的 wheels 資料夾留在 downloads\，下次裝同一個元件時
//   大小與雜湊相符就直接沿用；沒下載完的 .part 刪掉。取消、安裝成功、移除時清掉；開始新工作時不屬於這次清單項目的清掉。
// - pip download 不設總時限：連續 pipDownloadIdleMs 沒有任何進度（子行程沒有輸出、wheels 與 pip 暫存資料夾大小沒變）才算逾時。
// - 本機翻譯的暖機（llama-server、PLaMo 模型的安裝）：提交之後（已經是「已安裝」），受管位置同時有 llama-server.exe 和模型時，
//   用和產品相同的命令列啟動一次、等 /health、送一次短的 /completion 再結束（第一次載入時顯示卡驅動要編譯運算核心，
//   不先跑一次的話第一次使用會超過產品的載入與推論期限）。暖機失敗、取消、伺服器關閉都不影響已裝好的元件，只寫一行紀錄；
//   暖機行程收不掉 → 交易紀錄留著（待收尾），下一個工作或下次啟動時用 settleChild 收掉。
// - pip 元件共用一個 venv，還原只解除安裝新增的套件、不會換回被替換的版本，所以「不替換既有套件的版本」是動手前的檢查：
//   清單驗證時任兩份鎖定檔把同一套件釘在不同版本 → 清單錯誤；安裝前（stopping 之後、download 之前）venv 裡已有同名
//   （照 pip 正規化）但版本不同的套件 → COMPONENT_PIN_CONFLICT，不下載、不裝、不寫交易紀錄。
// - 啟動時的復原（start()）：有 job.json 才做；建構時就同步鎖住它的資源（功能啟動子行程前一定先問鎖），復原完才放。
//   安裝：committing／cleanup／warmup（已提交）→ 補寫狀態（不會變成 external）、收掉暖機行程；其他階段 → 還原。移除：把移除做完。做不完 → failed RECOVERY_INCOMPLETE，
//   紀錄留著（下次啟動或使用者按安裝／移除時再試）。
// - 維護鎖（createMaintenance）：資源 venv、whisper-model、plamo。順序：上鎖 → 檢查使用中（hooks.inUse；使用中就放鎖回 409
//   COMPONENT_IN_USE）→ 停掉閒置的常駐行程（hooks.stopIdle）→ 才改檔 → 工作結束（含還原）放鎖。被鎖擋下的功能回 503 COMPONENT_MAINTENANCE。
// - 全部外部相依可注入（根目錄、清單、https.get、spawn、時鐘、nvidia-smi、磁碟空間、行程列表）；測試用暫存資料夾與假執行檔。
// - log 只寫代號、階段、大小、錯誤碼。
// - 2c（真實清單）：鎖定檔由 tools/gen-pylock.js 產生；清單的 installedSize 是估計值（裝好後大約佔多少，只用來顯示與算磁碟空間）。
//   一個元件可以另外列出多個來源與授權（extraSources：例如語音辨識的 Whisper 模型與 NVIDIA 執行庫），只顯示成連結。
//   根目錄與受管 Whisper 模型資料夾的位置、「完整」的判斷在 component-paths.js，和 live-whisper.js 的 --model-dir 共用；
//   asr 的自檢直接問 live-whisper.js 的 managedModelDirFor（預設設定下會不會帶這個資料夾）。
//   llama.cpp 的兩個 zip（主程式＋CUDA 執行庫）內容都在 zip 根目錄、檔名不重疊，照原本的做法解到同一個 plamo\llama\。
// - haas-ja（kind haas）：一個 speech.cpp 的 zip＋一個 GGUF。zip 解到暫存資料夾後，只接受「根目錄」或「唯一一層子資料夾」裡同時有
//   speech.exe 與 speech.dll（其他結構 → COMPONENT_BAD_ARCHIVE），只把這兩個檔搬進 haas\speech\（.h、.lib 等不要）；
//   GGUF 換上 haas\models\Haas-616M-ja-v1.0-Q8_0.gguf。自檢＝speech.exe --version 的輸出以「speech.cpp <清單版本>」開頭＋模型檔大小相符。
//   兩個目標各自走既有的暫存→換上→提交／還原；資源 haas（伺服器自己開的 speech serve 由 haas-host.js 管，工作前停掉）。
// - 漫畫本機翻譯（plans/yakuru-manga-local.md 第 6 節）：
//   manga-local（kind pip＋模型資料夾）：鎖定檔 requirements-manga.txt（CUDA 版 torch／torchvision 從 pipExtraIndex 的 PyTorch 索引下載，
//   其餘從 PyPI；pip install 一樣只用下載好的 wheels）＋找字、讀字、擦字的模型檔放 models\manga-local\{detector,manga-ocr,lama}\。
//   擦字的網路程式在 repo 裡（render/mangalocal/lama_net.py），只下載權重。以前的清單多一個 lama\big-lama.pt：那時裝的仍算「已安裝」、
//   照常能用（引擎不比對清單版本），多的檔留到移除時跟著整個資料夾刪掉。
//   manga-ocr-vl（kind models：只有模型檔，放 models\manga-ocr-vl\；依賴 manga-local）。兩者的模型資料夾都照 Whisper 的做法：
//   引擎寫 installed.json（{model, files}）當認領記號，Python 環境重建時紀錄作廢、資料夾憑記號認回（可以重裝，不會卡在 TARGET_EXISTS）；
//   受管模型資料夾的位置、必要檔與「完整」的判斷在 component-paths.js 的 MANAGED_MODELS，和 worker 共用。
//   沒有 NVIDIA 顯示卡：manga-local 只提示（gpuHint，CPU 很慢但能跑）、manga-ocr-vl 擋（gpu）。
//   自檢：狀態查詢只做輕量的 find_spec（不載入 torch）；安裝時另跑一次真的 import torch, torchvision, transformers 的 heavySelftest
//  （期限 heavySelftestMs，版本要等於鎖定檔裡的 torch，記下 torch.cuda.is_available()；離線、不用 Hub kernels）。
// - 換環境（action takeover，只收 python-env；plans/yakuru-env-takeover.md）：沒有紀錄的 whisper-venv\（F）換成這裡裝的，舊的改名保留。
//   新環境整套裝在 whisper-venv.imt-new-<代號>（N）並自檢，這段不鎖 venv；waiting 才上鎖（使用中就放鎖再等），
//   swap：F 改名成 whisper-venv.old-<日期>-<代號>（K，不符合引擎的暫存規則，不會被清）→ N 改名成 F → 再自檢 → 提交三筆紀錄。
//   還沒提交的還原（restoreOldEnv）照磁碟上 F／N／K 在不在決定，先確認舊的回到 F 才刪 N 與 python\；F 是不是新的看 newId（資料夾識別碼）。
//   還原不了而且舊的不在 F → venv 鎖留著（takeoverHoldsLock），下次啟動或再按一次時重試。
//   工作期間各元件的「有沒有」用開工時的快照（job.snapshot，也寫進交易紀錄）。
// - 進度（plans/yakuru-component-progress.md）：publicJob 的 progress＝{ done, total, unit: 'bytes'｜'packages' }（total 是 null＝總量未知）、
//   step／steps（JOB_STEPS）、elapsedMs（這個階段經過多久）。只在記憶體裡、每 progressPollMs 從磁碟重算，不進交易紀錄、不影響逾時。
//   asr 的紀錄帶 modelExternal＝模型不是這裡放的（HF 快取）：移除只動套件；設定的模型離線找不到時算 missing，可以安裝受管的模型。

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const https = require('node:https');
const childProcess = require('node:child_process');
const { Transform, pipeline } = require('node:stream');

const claude = require('./claude');
const { HttpError } = require('./security');
const {
  PLAMO_MODEL_FILES, STOP: PLAMO_STOP, resolvePlamoPaths, plamoSizeOf, defaultServerCommand, buildPlamoPrompt,
  requestJson: plamoRequestJson, freePort: defaultFreePort,
} = require('./live-plamo');
const { resolvePythonPath, managedModelDirFor } = require('./live-whisper');
// 根目錄與受管 Whisper 模型資料夾的規則：和 live-whisper.js（--model-dir）共用同一份
const {
  WHISPER_MODEL, WHISPER_MODEL_FILES, NAME_RE, relPathOk, defaultRoot,
  HAAS_SPEECH_FILES, haasSpeechDir, haasModelFile,
  MANAGED_MODELS, modelDirComplete, modelDirMarked,
} = require('./component-paths');

const COMPONENT_IDS = Object.freeze(['python-env', 'image-render', 'asr', 'llama-server', 'plamo-2b', 'plamo-8b', 'plamo-31b', 'haas-ja', 'manga-local', 'manga-ocr-vl']);
const RESOURCES = Object.freeze(['venv', 'whisper-model', 'plamo', 'haas']);
const HF_REPO_DIR = 'models--mobiuslabsgmbh--faster-whisper-large-v3-turbo';
const MAINTENANCE_MESSAGE = '正在安裝或移除元件，請稍後再試';

// 下載與轉址允許的主機（寫死在程式裡；清單與轉址都要在這裡面）。pypi.org／files.pythonhosted.org 由 pip 自己連，不在這裡
const ALLOWED_HOSTS = Object.freeze([
  'api.nuget.org',
  'github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com', 'github-releases.githubusercontent.com',
  'huggingface.co',
]);
const ALLOWED_HOST_SUFFIXES = Object.freeze(['.huggingface.co', '.hf.co']);
const MAX_REDIRECTS = 5;
const DISK_MARGIN_BYTES = 1024 ** 3;

const SHA_RE = /^[0-9a-fA-F]{64}$/;
const VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,39}$/;
const REQ_FILE_RE = /^requirements-[a-z0-9-]{1,40}\.txt$/;

// 元件的固定定義（不在清單裡：清單只給網址、版本、大小、雜湊、授權頁）
//   kind：python（官方 NuGet 套件解壓＋venv）｜pip（鎖定檔）｜zip（解壓成資料夾）｜file（單一檔）｜haas（speech.cpp 的 zip 取兩個檔＋一個 GGUF）｜
//         models（多個模型檔放進這個元件自己的模型資料夾，可含子資料夾）
//   model（pip 元件另外放模型資料夾）與 kind models 的資料夾、認領記號、必要的檔在 component-paths.js 的 MANAGED_MODELS
//   resources：工作期間鎖住的資源；features：用到它的功能；gpu：沒有 NVIDIA 顯示卡就 blocked；gpuHint：只提示
//   imports：自檢跑的 Python（涵蓋功能真的會用到的匯入：語音辨識的 worker 載入 faster_whisper，它的 VAD 要 onnxruntime、推論要 ctranslate2）
const DEFS = Object.freeze({
  'python-env': { kind: 'python', deps: [], resources: ['venv'], features: ['image', 'live'] },
  'image-render': { kind: 'pip', deps: ['python-env'], resources: ['venv'], features: ['image'], imports: 'import numpy, cv2, PIL' },
  asr: {
    kind: 'pip', deps: ['python-env'], resources: ['venv', 'whisper-model'], features: ['live'],
    imports: 'import faster_whisper, onnxruntime, ctranslate2; from faster_whisper.vad import get_speech_timestamps', model: true, gpuHint: true,
  },
  'llama-server': { kind: 'zip', deps: [], resources: ['plamo'], features: ['plamo'], gpu: true },
  'plamo-2b': { kind: 'file', deps: ['llama-server'], resources: ['plamo'], features: ['plamo'], gpu: true, size: '2b' },
  'plamo-8b': { kind: 'file', deps: ['llama-server'], resources: ['plamo'], features: ['plamo'], gpu: true, size: '8b' },
  // 31B：llama-server 一律 -ngl 99 全部放顯示卡；清單的 minVramMb（約 21 GB）擋掉小顯卡（LOW_VRAM），這次不做部分卸載到 CPU
  'plamo-31b': { kind: 'file', deps: ['llama-server'], resources: ['plamo'], features: ['plamo'], gpu: true, size: '31b' },
  // Haas-ja：speech.cpp 用 Vulkan（不限 NVIDIA），沒有 NVIDIA 只提示、不擋。直播字幕本身另外要 python-env＋asr（切句的套件），
  // 這裡不設依賴（設定頁另外提醒）
  'haas-ja': { kind: 'haas', deps: [], resources: ['haas'], features: ['live'], gpuHint: true },
  // 漫畫本機翻譯（plans/yakuru-manga-local.md 第 6 節）：torch（CUDA 12.8 版，沒有 NVIDIA 顯示卡也裝同一版、用 CPU 跑，所以只提示）、
  // transformers＋模型資料夾 models\manga-local\。用到它的只有漫畫 worker（venv 的使用者），資源只鎖 venv。
  //   imports：狀態查詢用的輕量檢查（find_spec 只找套件、不真的 import torch：設定頁每次讀環境頁都會跑）；
  //   heavyImports：安裝 selftest 才跑的真匯入，印 torch 版本與 CUDA 可不可用（期限另用 heavySelftestMs）；
  //   pipExtraIndex：torch／torchvision 的 CUDA 版不在 PyPI，pip download 另帶這個索引（雜湊照樣釘在鎖定檔；tools/gen-pylock.js 同一個網址）
  'manga-local': {
    kind: 'pip', deps: ['python-env', 'image-render'], resources: ['venv'], features: ['image'], model: true, gpuHint: true,
    imports: "import importlib.util as u, sys; sys.exit(0 if all(u.find_spec(m) for m in ('torch', 'torchvision', 'transformers', 'safetensors', 'tokenizers', 'huggingface_hub')) else 1)",
    heavyImports: 'import torch, torchvision, transformers; print(torch.__version__, torch.cuda.is_available())',
    pipExtraIndex: 'https://download.pytorch.org/whl/cu128',
  },
  // 漫畫讀字加強（PaddleOCR-VL 1.5）：只有模型檔（kind models：多個檔放進一個資料夾，可含子資料夾），套件用 manga-local 裝的。
  // 要 NVIDIA 顯示卡（沒有就擋）；worker 也是 venv 的使用者，資源同樣只鎖 venv
  'manga-ocr-vl': { kind: 'models', deps: ['manga-local'], resources: ['venv'], features: ['image'], gpu: true },
});
// 依賴它的元件：還有這些元件的紀錄時不能移除它；python-env 的 venv 重建時，這裡列的 pip 元件紀錄作廢（套件跟著舊 venv 沒了），
// 往下遞迴到相依的相依（manga-local → manga-ocr-vl）
const DEPENDENTS = Object.freeze({
  'python-env': ['image-render', 'asr', 'manga-local'],
  'image-render': ['manga-local'],
  'manga-local': ['manga-ocr-vl'],
  'llama-server': ['plamo-2b', 'plamo-8b', 'plamo-31b'],
});

// 只有這幾個階段可以中途取消（下載類）；其他階段的取消延到下一個安全點（暖機另外可以取消：job.warmingUp）
const CANCELLABLE = new Set(['stopping', 'download', 'pip-download', 'waiting']);
const COMMITTED_PHASES = new Set(['committing', 'cleanup', 'warmup']);
const TAKEOVER_ID = 'python-env';
const TAKEOVER_RESTORES = Object.freeze(['image-render', 'asr']);
const KEPT_ENV_RE = /^whisper-venv\.old-\d{8}-([0-9a-f]{8})$/;
const FINAL_STEP = ['selftest', 'committing', 'cleanup'];
const JOB_STEPS = Object.freeze({
  takeover: [['download'], ['python-install'], ['venv'], ['pip-download'], ['pip-install'], ['selftest'], ['waiting'], ['swap', 'committing', 'cleanup']],
  python: [['stopping'], ['download'], ['python-install'], ['swap'], ['venv'], FINAL_STEP],
  pip: [['stopping', 'download'], ['pip-download'], ['pip-install'], FINAL_STEP],
  'pip-model': [['stopping'], ['download'], ['pip-download'], ['pip-install'], ['place'], ['swap'], FINAL_STEP],
  models: [['stopping'], ['download'], ['place'], ['swap'], FINAL_STEP],
  file: [['stopping'], ['download'], ['place'], ['swap'], FINAL_STEP],
  zip: [['stopping'], ['download'], ['extract'], ['swap'], FINAL_STEP],
  haas: [['stopping'], ['download'], ['extract'], ['place'], ['swap'], FINAL_STEP],
});
const PRESENCES = new Set(['installed', 'external', 'missing', 'damaged', 'external-env', 'occupied']);
const MODEL_PROBE = [
  'import json, os, sys',
  'from faster_whisper.utils import download_model',
  'try:',
  '    p = download_model(sys.argv[1], local_files_only=True)',
  'except Exception:',
  '    p = None',
  'ok = isinstance(p, str) and os.path.isdir(p)',
  "print(json.dumps({'path': os.path.normcase(os.path.realpath(p)) if ok else None}))",
].join('\n');
const whisperFilesPresent = (model, dir) => WHISPER_MODEL_FILES.every((n) => isFile(path.join(dir, n))
  || (n === 'vocabulary.json' && isFile(path.join(dir, 'vocabulary.txt')))
  || (n === 'preprocessor_config.json' && !model.startsWith('large-v3')));
// Python 的 NuGet 套件：只取 zip 裡 tools/ 底下（python.exe、Lib（含 pip、venv、ensurepip）…），去掉這一層解到 python\
const PYTHON_PKG_PREFIX = 'tools/';
// 元件代號 → 暖機用哪個大小的模型（PLaMo 模型的安裝優先用剛裝的那個）
const WARMUP_IDS = new Set(['llama-server', 'plamo-2b', 'plamo-8b', 'plamo-31b']);
const WARMUP_TEXT = 'Hello.';
const WARMUP_LANG = 'ja';

const DEFAULT_LIMITS = Object.freeze({
  downloadIdleMs: 60000,
  venvMs: 5 * 60 * 1000,
  pipDownloadIdleMs: 10 * 60 * 1000, // pip download：連續這麼久沒有任何進度才算逾時（沒有總時限）
  progressPollMs: 2000,              // 多久看一次 pip download 的進度（暫存資料夾大小）
  pipInstallMs: 30 * 60 * 1000,
  pipListMs: 2 * 60 * 1000,
  selftestMs: 60000,
  // 安裝 selftest 的真匯入（漫畫本機翻譯：import torch 冷啟動要十幾到五十秒，剛裝完防毒第一次掃描更慢）
  heavySelftestMs: 5 * 60 * 1000,
  tarMs: 10 * 60 * 1000,
  gpuMs: 10000,
  recoveryWaitMs: 60000,
  recoveryPollMs: 1000,
  warmupHealthMs: 180000,   // 暖機：等 /health 200 的上限（第一次載入要編譯運算核心）
  warmupInferMs: 120000,    // 暖機：那一次 /completion 的上限
  warmupPollMs: 500,
  warmupHealthRequestMs: 2000,
  warmupKillWaitMs: 15000,  // 暖機結束後等行程收掉的上限
  takeoverPollMs: 2000,
  renameRetryMs: 3000,
});

const ts = () => new Date().toISOString();
const defaultLog = { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isInt = (v) => Number.isSafeInteger(v) && v >= 0;
const normName = (n) => String(n).toLowerCase().replace(/[-_.]+/g, '-');
// 版本只比字串（不分大小寫）；不做 PEP 440 的完整正規化，寫法不同（1.0／1.0.0）會被當成不同版本（寧可擋下）
const sameVersion = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

class ComponentError extends Error {
  constructor(code, detail) {
    super(code);
    this.name = 'ComponentError';
    this.code = code;
    if (detail) this.detail = String(detail).slice(0, 80);
  }
}
// 測試用的「行程在這裡死掉」：不還原、不刪交易紀錄、不放鎖
const CRASH = Symbol('yakuru.components.crash');

// ---------------------------------------------------------------------------
// 清單驗證
// ---------------------------------------------------------------------------

function hostAllowed(host) {
  const h = String(host || '').toLowerCase();
  return ALLOWED_HOSTS.includes(h) || ALLOWED_HOST_SUFFIXES.some((s) => h.endsWith(s) && h.length > s.length);
}

// 下載網址：https、主機在允許清單、沒有帳密、沒有自訂連接埠
function downloadUrlOk(s) {
  let u;
  try { u = new URL(s); } catch { return false; }
  return u.protocol === 'https:' && !u.username && !u.password && (u.port === '' || u.port === '443') && hostAllowed(u.hostname);
}
// 來源頁、授權頁（只顯示成連結、不下載）：https、沒有帳密
function pageUrlOk(s) {
  if (typeof s !== 'string' || s.length > 500) return false;
  let u;
  try { u = new URL(s); } catch { return false; }
  return u.protocol === 'https:' && !u.username && !u.password;
}

// 鎖定檔：每個套件一行（可用 \ 續行）「名稱==版本 --hash=sha256:<64 位十六進位> …」；其他寫法（選項、網址、-e、-r）一律拒絕
function parseRequirements(text) {
  if (typeof text !== 'string') return { ok: false, error: 'not-text' };
  const logical = [];
  let cur = '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/(^|\s)#.*$/, '');
    if (/\\\s*$/.test(line)) { cur += `${line.replace(/\\\s*$/, '')} `; continue; }
    cur += line;
    if (cur.trim()) logical.push(cur.trim());
    cur = '';
  }
  if (cur.trim()) logical.push(cur.trim());
  const packages = [];
  const seen = new Set();
  for (const l of logical) {
    const m = /^([A-Za-z0-9][A-Za-z0-9._-]*)==([A-Za-z0-9.!+_-]+)((?:\s+--hash=sha256:[0-9a-f]{64})+)$/.exec(l);
    if (!m) return { ok: false, error: 'bad-line' };
    const name = normName(m[1]);
    if (seen.has(name)) return { ok: false, error: 'duplicate' };
    seen.add(name);
    packages.push({ name, version: m[2] });
  }
  if (!packages.length) return { ok: false, error: 'empty' };
  return { ok: true, packages };
}

function wheelNameOf(file) {
  const m = /^([^-]+)-([^-]+)-.+\.whl$/i.exec(file);
  return m ? { name: normName(m[1]), version: m[2] } : null;
}
const sameWheelPackage = (w, p) => Boolean(w) && w.name === p.name && sameVersion(w.version, p.version);
function lockedWheels(text, packages) {
  const notes = new Map();
  for (const m of String(text).matchAll(/^# (\S+) (\S+)：(\S+)（(\d+) bytes）\r?$/gm)) {
    notes.set(normName(m[1]), { version: m[2], file: m[3], size: Number(m[4]) });
  }
  return packages.map((p) => {
    const n = notes.get(p.name);
    const good = n && sameVersion(n.version, p.version) && sameWheelPackage(wheelNameOf(n.file), p) && Number.isSafeInteger(n.size) && n.size > 0;
    return { ...p, file: good ? n.file : null, size: good ? n.size : null };
  });
}

// license：授權名稱（選填，只顯示；例如 speech.cpp 的 MIT）
const ENTRY_KEYS = new Set(['available', 'version', 'sourcePage', 'licensePage', 'license', 'downloadSize', 'installedSize', 'minVramMb', 'files', 'requirements', 'extraSources']);
const FILE_KEYS = new Set(['url', 'sha256', 'size', 'name', 'target']);
// 額外的來源與授權（只顯示成連結）：name、url 必填；license（授權名稱）、licenseUrl 選填。網址只收 https
const EXTRA_SOURCE_KEYS = new Set(['name', 'url', 'license', 'licenseUrl']);
const MAX_EXTRA_SOURCES = 10;
const shortText = (v, max) => typeof v === 'string' && v.trim() !== '' && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);

// raw：清單 JSON 解析後的值。readRequirements(name) → 文字（讀鎖定檔；只有 available 的 pip 元件會讀）。
// 回 { ok: true, manifest: { components: { id: entry } }, requirements: { id: [{ name, version }] }, wheels: { id: [{ name, version, file, size }] } }｜{ ok: false, errors: [{ path, message }] }
function validateManifest(raw, { readRequirements } = {}) {
  const errors = [];
  const err = (p, message) => { if (errors.length < 50) errors.push({ path: p, message }); };
  if (!isPlainObject(raw)) return { ok: false, errors: [{ path: '', message: '清單必須是 JSON 物件' }] };
  for (const k of Object.keys(raw)) if (k !== 'schema' && k !== 'components') err(k, '不認得的欄位');
  if (raw.schema !== 1) err('schema', '必須是 1');
  if (!isPlainObject(raw.components)) err('components', '必須是物件');
  const out = {};
  const requirements = {};
  const wheels = {};
  for (const [id, e] of Object.entries(isPlainObject(raw.components) ? raw.components : {})) {
    const p = `components.${id}`;
    const def = Object.prototype.hasOwnProperty.call(DEFS, id) ? DEFS[id] : null;
    if (!def) { err(p, '不認得的元件代號'); continue; }
    if (!isPlainObject(e)) { err(p, '必須是物件'); continue; }
    for (const k of Object.keys(e)) if (!ENTRY_KEYS.has(k)) err(`${p}.${k}`, '不認得的欄位');
    if (typeof e.available !== 'boolean') err(`${p}.available`, '必須是布林值');
    if (e.version !== undefined && (typeof e.version !== 'string' || !VERSION_RE.test(e.version))) err(`${p}.version`, '版本格式不對');
    for (const k of ['sourcePage', 'licensePage']) if (e[k] !== undefined && !pageUrlOk(e[k])) err(`${p}.${k}`, '必須是 https 網址');
    for (const k of ['downloadSize', 'installedSize', 'minVramMb']) if (e[k] !== undefined && !isInt(e[k])) err(`${p}.${k}`, '必須是 0 以上的整數');
    if (e.license !== undefined && !shortText(e.license, 80)) err(`${p}.license`, '必須是 1 到 80 字的授權名稱');
    if (e.requirements !== undefined && (typeof e.requirements !== 'string' || !REQ_FILE_RE.test(e.requirements))) err(`${p}.requirements`, '鎖定檔名稱不對');
    const extraSources = [];
    if (e.extraSources !== undefined) {
      if (!Array.isArray(e.extraSources) || e.extraSources.length > MAX_EXTRA_SOURCES) err(`${p}.extraSources`, `必須是陣列（最多 ${MAX_EXTRA_SOURCES} 個）`);
      else {
        e.extraSources.forEach((s, i) => {
          const sp = `${p}.extraSources[${i}]`;
          if (!isPlainObject(s)) { err(sp, '必須是物件'); return; }
          for (const k of Object.keys(s)) if (!EXTRA_SOURCE_KEYS.has(k)) err(`${sp}.${k}`, '不認得的欄位');
          if (!shortText(s.name, 80)) err(`${sp}.name`, '必須是 1 到 80 字的名稱');
          if (!pageUrlOk(s.url)) err(`${sp}.url`, '必須是 https 網址');
          if (s.license !== undefined && !shortText(s.license, 80)) err(`${sp}.license`, '必須是 1 到 80 字的授權名稱');
          if (s.licenseUrl !== undefined && !pageUrlOk(s.licenseUrl)) err(`${sp}.licenseUrl`, '必須是 https 網址');
          extraSources.push({
            name: s.name, url: s.url,
            ...(s.license !== undefined ? { license: s.license } : {}),
            ...(s.licenseUrl !== undefined ? { licenseUrl: s.licenseUrl } : {}),
          });
        });
      }
    }
    const files = [];
    if (e.files !== undefined) {
      if (!Array.isArray(e.files) || e.files.length > 32) err(`${p}.files`, '必須是陣列（最多 32 個）');
      else {
        const names = new Set();
        const targets = new Set();
        e.files.forEach((f, i) => {
          const fp = `${p}.files[${i}]`;
          if (!isPlainObject(f)) { err(fp, '必須是物件'); return; }
          for (const k of Object.keys(f)) if (!FILE_KEYS.has(k)) err(`${fp}.${k}`, '不認得的欄位');
          if (!downloadUrlOk(f.url)) err(`${fp}.url`, '必須是 https 網址、主機在允許清單內');
          if (typeof f.sha256 !== 'string' || !SHA_RE.test(f.sha256)) err(`${fp}.sha256`, '必須是 64 個十六進位字元');
          if (!Number.isSafeInteger(f.size) || f.size <= 0) err(`${fp}.size`, '必須是正整數');
          if (typeof f.name !== 'string' || !NAME_RE.test(f.name)) err(`${fp}.name`, '檔名格式不對');
          else if (names.has(f.name)) err(`${fp}.name`, '檔名重複');
          else names.add(f.name);
          if (f.target !== undefined) {
            if (!relPathOk(f.target)) err(`${fp}.target`, '必須是相對路徑、不含 ..');
            else if (targets.has(f.target.toLowerCase())) err(`${fp}.target`, '目標重複');
            else targets.add(f.target.toLowerCase());
          }
          files.push({ url: f.url, sha256: String(f.sha256 || '').toLowerCase(), size: f.size, name: f.name, ...(f.target !== undefined ? { target: f.target } : {}) });
        });
      }
    }
    if (e.available === true) {
      // 可以安裝的元件：顯示與執行需要的欄位都要有
      for (const k of ['version', 'sourcePage', 'licensePage', 'installedSize']) if (e[k] === undefined) err(`${p}.${k}`, '可安裝的元件必須有這一欄');
      if (def.kind === 'python' && !(files.length === 1 && /\.nupkg$/i.test(files[0].name || ''))) err(`${p}.files`, 'Python 必須正好一個 .nupkg（官方 NuGet 套件）');
      if (def.kind === 'zip' && !(files.length >= 1 && files.every((f) => /\.zip$/i.test(f.name || '')))) err(`${p}.files`, '必須是一個以上的 .zip');
      if (def.kind === 'file' && files.length !== 1) err(`${p}.files`, '必須正好一個檔案');
      if (def.kind === 'haas' && !(files.length === 2 && files.filter((f) => /\.zip$/i.test(f.name || '')).length === 1
        && files.filter((f) => /\.gguf$/i.test(f.name || '')).length === 1)) err(`${p}.files`, '必須正好一個 .zip（speech.cpp）和一個 .gguf（模型）');
      // 有模型資料夾的元件（pip＋model、kind models）：每個檔都要有 target（最終放在資料夾裡的相對路徑），
      // 而且 worker 載入要的檔一個都不能少（少了就算裝完，自檢與「完整」的判斷也永遠不過）
      if (def.model || def.kind === 'models') {
        if (!(files.length >= 1 && files.every((f) => f.target !== undefined))) err(`${p}.files`, '模型檔都要有 target');
        else {
          const targets = new Set(files.map((f) => f.target));
          const missing = MANAGED_MODELS[id].files.filter((n) => !targets.has(n));
          if (missing.length) err(`${p}.files`, `模型檔缺 ${missing.join('、')}`);
          if (files.some((f) => f.target === 'installed.json')) err(`${p}.files`, 'installed.json 是引擎自己寫的認領記號，不能當模型檔');
        }
      }
      if (def.kind === 'pip') {
        if (e.requirements === undefined) err(`${p}.requirements`, 'pip 元件必須有鎖定檔');
        if (e.downloadSize === undefined) err(`${p}.downloadSize`, 'pip 元件必須寫下載大小');
        if (!def.model && files.length) err(`${p}.files`, '這個元件沒有額外檔案');
        if (typeof e.requirements === 'string' && REQ_FILE_RE.test(e.requirements)) {
          let text = null;
          try { text = readRequirements ? readRequirements(e.requirements) : null; } catch { text = null; }
          const r = parseRequirements(text);
          if (!r.ok) err(`${p}.requirements`, `鎖定檔讀不到或格式不對（${r.error}）`);
          else {
            requirements[id] = r.packages;
            wheels[id] = lockedWheels(text, r.packages);
          }
        }
      }
      if (def.kind !== 'pip' && def.kind !== 'python' && def.kind !== 'models' && files.some((f) => f.target !== undefined)) err(`${p}.files`, '這個元件的檔案不用 target');
    }
    out[id] = {
      available: e.available === true,
      ...(e.version !== undefined ? { version: e.version } : {}),
      ...(e.sourcePage !== undefined ? { sourcePage: e.sourcePage } : {}),
      ...(e.licensePage !== undefined ? { licensePage: e.licensePage } : {}),
      ...(e.license !== undefined ? { license: e.license } : {}),
      ...(e.downloadSize !== undefined ? { downloadSize: e.downloadSize } : {}),
      ...(e.installedSize !== undefined ? { installedSize: e.installedSize } : {}),
      ...(e.minVramMb !== undefined ? { minVramMb: e.minVramMb } : {}),
      ...(e.requirements !== undefined ? { requirements: e.requirements } : {}),
      extraSources,
      files,
    };
  }
  // pip 元件共用同一個 venv：同一個套件在不同鎖定檔裡必須是同一個版本（否則裝後一個會換掉前一個的版本，還原也換不回來）
  const pinned = new Map(); // 套件（已正規化）→ { id, version }
  for (const [id, pkgs] of Object.entries(requirements)) {
    for (const p of pkgs) {
      const seen = pinned.get(p.name);
      if (!seen) pinned.set(p.name, { id, version: p.version });
      else if (!sameVersion(seen.version, p.version)) err(`components.${id}.requirements`, `套件 ${p.name} 的版本和 ${seen.id} 的鎖定檔不同`);
    }
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, manifest: { components: out }, requirements, wheels };
}

// tar -tf 的一行：絕對路徑、磁碟代號、..、任何冒號都拒絕
function badArchiveEntry(e) {
  if (/^[\\/]/.test(e)) return true;
  if (e.includes(':')) return true;
  return e.split(/[\\/]+/).some((s) => s === '..');
}

// ---------------------------------------------------------------------------
// 維護鎖
// ---------------------------------------------------------------------------

function createMaintenance() {
  const held = new Map(); // 資源 → 擁有者（元件代號或 'recovery'）
  const listeners = new Set();
  return {
    locked: (r) => held.has(r),
    anyLocked: (rs) => rs.some((r) => held.has(r)),
    // 全部都沒被鎖才一起鎖上（同步，和「檢查使用中」之間沒有空窗）
    acquire(rs, owner) {
      if (rs.some((r) => held.has(r))) return false;
      for (const r of rs) held.set(r, owner);
      return true;
    },
    // silent：剛鎖上就放（使用中）——沒有改過任何東西，不通知
    release(rs, { silent = false } = {}) {
      const freed = rs.filter((r) => held.has(r));
      for (const r of freed) held.delete(r);
      if (freed.length && !silent) for (const fn of listeners) { try { fn(freed); } catch { /* 通知失敗不影響放鎖 */ } }
    },
    onRelease(fn) { listeners.add(fn); },
    held: () => [...held.keys()],
  };
}

// ---------------------------------------------------------------------------
// 預設的外部相依
// ---------------------------------------------------------------------------

// nvidia-smi：找不到指令或失敗 → null（＝沒有 NVIDIA 顯示卡）
function defaultExecGpu({ timeoutMs = DEFAULT_LIMITS.gpuMs } = {}) {
  return new Promise((resolve) => {
    childProcess.execFile('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'],
      { windowsHide: true, timeout: timeoutMs, maxBuffer: 64 * 1024 }, (err, stdout) => resolve(err ? null : String(stdout)));
  });
}
function parseGpu(text) {
  if (typeof text !== 'string') return null;
  const line = text.split(/\r?\n/).map((l) => l.trim()).find(Boolean);
  if (!line) return null;
  const i = line.lastIndexOf(',');
  if (i <= 0) return null;
  const name = line.slice(0, i).trim().slice(0, 80);
  const mb = parseInt(line.slice(i + 1).trim(), 10);
  return name ? { name, vramMb: Number.isFinite(mb) ? mb : null } : null;
}

function defaultDiskFree(dir) {
  let p = dir;
  for (let i = 0; i < 20 && p; i++) {
    try {
      const s = fs.statfsSync(p);
      return Number(s.bavail) * Number(s.bsize);
    } catch {
      const up = path.dirname(p);
      if (up === p) break;
      p = up;
    }
  }
  return null;
}

function defaultTarCommand(env = process.env) {
  return process.platform === 'win32' ? path.join(env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
}

// ---------------------------------------------------------------------------
// 檔案小工具（同步、失敗丟錯；rm 不在乎不存在）
// ---------------------------------------------------------------------------

const exists = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const fileSize = (p) => { try { const s = fs.statSync(p); return s.isFile() ? s.size : null; } catch { return null; } };
const rm = (p) => fs.rmSync(p, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
// 資料夾在而且不是空的（檔案、讀不到都算 false）
const nonEmptyDir = (p) => { try { return fs.readdirSync(p).length > 0; } catch { return false; } };
const emptyDir = (p) => { try { return fs.readdirSync(p).length === 0; } catch { return false; } };
const dirId = (p) => { try { const s = fs.lstatSync(p, { bigint: true }); return `${s.dev}:${s.ino}`; } catch { return null; } };
// 資料夾裡所有檔案的大小合計（pip download 的進度判斷用；讀不到的略過）
function dirSize(dir, depth = 0) {
  let total = 0;
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return 0; }
  for (const ent of ents) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) { if (depth < 8) total += dirSize(p, depth + 1); } else if (ent.isFile()) {
      try { total += fs.statSync(p).size; } catch { /* 剛被刪掉 */ }
    }
  }
  return total;
}
function collectWheels(dir, found) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) {
    if (e && e.code === 'ENOENT') return;
    throw e;
  }
  for (const ent of ents) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) { collectWheels(p, found); continue; }
    if (!ent.isFile() || !wheelNameOf(ent.name)) continue;
    const key = ent.name.toLowerCase();
    found.set(key, Math.max(found.get(key) || 0, fileSize(p) || 0));
  }
}
function pipDownloadProgress(sets) {
  let done = 0;
  let total = 0;
  for (const { wheels, dirs } of sets) {
    const found = new Map();
    for (const dir of dirs) collectWheels(dir, found);
    const files = [...found].map(([file, size]) => ({ file, size, wheel: wheelNameOf(file) }));
    for (const w of wheels) {
      let bytes = 0;
      let full = w.size;
      for (const x of files.filter((y) => sameWheelPackage(y.wheel, w))) {
        const expected = w.file !== null && x.file === w.file.toLowerCase();
        if (!expected) full = null;
        bytes = Math.max(bytes, expected ? Math.min(x.size, w.size) : x.size);
      }
      done += bytes;
      total = total === null || full === null ? null : total + full;
    }
  }
  return { done, total };
}
function pipInstallProgress(packages, names) {
  const key = (name, version) => `${normName(name)}==${version.toLowerCase()}`;
  const want = new Set(packages.map((p) => key(p.name, p.version)));
  const have = new Set();
  for (const n of names) {
    const m = /^(.+)-([^-]+)\.dist-info$/i.exec(n);
    if (m && want.has(key(m[1], m[2]))) have.add(key(m[1], m[2]));
  }
  return { done: have.size, total: want.size };
}
function sha256File(p) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(p).on('error', reject).on('data', (c) => h.update(c)).on('end', () => resolve(h.digest('hex')));
  });
}
function atomicWrite(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}
// 資料夾裡有沒有連結（解壓後檢查；有就當壞壓縮檔）
function hasLink(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.isSymbolicLink()) return true;
    if (ent.isDirectory() && hasLink(path.join(dir, ent.name))) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// 主體
// ---------------------------------------------------------------------------

// opts：
//   root（預設 %LOCALAPPDATA%\Yakuru；沒有 → 元件功能停用）、manifest（物件，只供測試；預設讀 manifestPath）、manifestPath、
//   requirementsDir（鎖定檔所在，預設 yakuru/components）、spawn、httpsGet、now、execGpu、diskFree、listProcesses、killProcess、
//   killTree、hfHubDir、tarCommand、limits、log、maintenance（createMaintenance() 的結果；server 也拿它給各功能問鎖）、
//   getConfig（目前設定：只用來看三個路徑鍵蓋過受管位置沒有，不回傳路徑）、childMarker（instance.js 的 marker：pip 命令列帶 -X imt_instance=）、
//   hooks：{ inUse(resource) → bool、stopIdle(resource) → Promise<bool>（停掉閒置的常駐行程並確認退出）、claudeInfo() → { found, version } }、
//   warmupHttp({ port, method, pathname, body, timeoutMs, signal }) → Promise<{ status, json }>（暖機打 llama-server 用；預設 live-plamo.js 的 requestJson）、
//   freePort() → Promise<埠>（暖機的空閒埠；預設 live-plamo.js 的 freePort）、
//   testHooks：{ onPhase(phase, job) }（只供測試：丟 CRASH 模擬行程死在這裡）
function createComponents(opts = {}) {
  const {
    root = defaultRoot(), manifestPath = path.join(__dirname, 'components-manifest.json'),
    requirementsDir = path.join(__dirname, 'components'),
    spawn: spawnFn = childProcess.spawn, httpsGet = https.get, now = Date.now,
    warmupHttp = plamoRequestJson, freePort = defaultFreePort,
    execGpu = defaultExecGpu, diskFree = defaultDiskFree,
    listProcesses = null, killProcess = null, killTree: killTreeFn = claude.killTree,
    hfHubDir = null, tarCommand = defaultTarCommand(), log = defaultLog,
    maintenance = createMaintenance(), getConfig = () => ({}), childMarker = null,
    hooks = {}, testHooks = {}, env = process.env,
  } = opts;
  const L = { ...DEFAULT_LIMITS, ...(opts.limits || {}) };
  const rootDir = root ? path.resolve(root) : null;
  const info = (msg) => log.info(`[yakuru] ${ts()} 元件 ${msg}`);
  const warn = (msg) => log.warn(`[yakuru] ${ts()} 元件 ${msg}`);

  // ---- 清單 ----
  let manifest = null;
  let requirements = {};
  let lockWheels = {};
  let manifestError = null;
  if (!rootDir) {
    manifestError = { code: 'NO_ROOT', details: [] };
  } else {
    let raw = opts.manifest;
    if (raw === undefined) {
      try { raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); } catch { raw = null; manifestError = { code: 'MANIFEST_UNREADABLE', details: [] }; }
    }
    if (!manifestError) {
      const v = validateManifest(raw, { readRequirements: (name) => fs.readFileSync(path.join(requirementsDir, name), 'utf8') });
      if (v.ok) { manifest = v.manifest; requirements = v.requirements; lockWheels = v.wheels; } else manifestError = { code: 'MANIFEST_INVALID', details: v.errors };
    }
  }
  if (manifestError) warn(`event=manifest-error code=${manifestError.code} errors=${manifestError.details.length}`);
  const entry = (id) => (manifest && manifest.components[id]) || null;

  // ---- 固定路徑 ----
  const win = process.platform === 'win32';
  const P = rootDir ? {
    compDir: path.join(rootDir, 'components'),
    state: path.join(rootDir, 'components', 'state.json'),
    job: path.join(rootDir, 'components', 'job.json'),
    downloads: path.join(rootDir, 'downloads'),
    pythonDir: path.join(rootDir, 'python'),
    pythonExe: win ? path.join(rootDir, 'python', 'python.exe') : path.join(rootDir, 'python', 'bin', 'python3'),
    venv: path.join(rootDir, 'whisper-venv'),
    venvPython: win ? path.join(rootDir, 'whisper-venv', 'Scripts', 'python.exe') : path.join(rootDir, 'whisper-venv', 'bin', 'python'),
    modelDir: MANAGED_MODELS.asr.dir(rootDir),
    // 有受管模型資料夾的元件 → 資料夾（asr＝上面的 modelDir）
    modelDirs: Object.fromEntries(Object.entries(MANAGED_MODELS).map(([id, s]) => [id, s.dir(rootDir)])),
    llamaDir: path.join(rootDir, 'plamo', 'llama'),
    llamaExe: path.join(rootDir, 'plamo', 'llama', win ? 'llama-server.exe' : 'llama-server'),
    plamoFile: (size) => path.join(rootDir, 'plamo', 'models', PLAMO_MODEL_FILES[size]),
    haasDir: haasSpeechDir(rootDir),
    haasExe: path.join(haasSpeechDir(rootDir), HAAS_SPEECH_FILES[0]),
    haasModel: haasModelFile(rootDir),
  } : null;
  const rel = (a) => path.relative(rootDir, a);
  const abs = (r) => {
    const a = path.resolve(rootDir, r);
    // 交易紀錄裡的路徑一律在根目錄底下（紀錄被改壞也不會動到別處）
    if (a !== rootDir && !a.startsWith(rootDir + path.sep)) throw new ComponentError('RECOVERY_INCOMPLETE', 'path');
    return a;
  };

  // ---- state.json ----
  let stateError = false;
  function readState() {
    if (!P) return { v: 1, components: {} };
    let text;
    try { text = fs.readFileSync(P.state, 'utf8'); } catch (e) {
      if (e && e.code === 'ENOENT') return { v: 1, components: {} };
      stateError = true;
      return { v: 1, components: {} };
    }
    try {
      const v = JSON.parse(text);
      if (isPlainObject(v) && isPlainObject(v.components)) {
        const comps = {};
        for (const [id, r] of Object.entries(v.components)) if (DEFS[id] && isPlainObject(r)) comps[id] = r;
        return { v: 1, components: comps };
      }
    } catch { /* 下面 */ }
    stateError = true; // 內容壞了：不當成「沒裝」，安裝／移除先停用（避免把自己裝的誤認成 external 再疊裝）
    return { v: 1, components: {} };
  }
  let state = readState();
  if (stateError) warn('event=state-unreadable');
  function writeState() { atomicWrite(P.state, JSON.stringify(state, null, 2)); }

  // ---- job.json ----
  function readJob() {
    if (!P) return null;
    let text;
    try { text = fs.readFileSync(P.job, 'utf8'); } catch (e) {
      if (e && e.code === 'ENOENT') return null;
      return { bad: true };
    }
    try {
      const j = JSON.parse(text);
      if (isPlainObject(j) && DEFS[j.id] && (j.action === 'install' || j.action === 'remove' || (j.action === 'takeover' && j.id === TAKEOVER_ID && isPlainObject(j.takeover))) && typeof j.phase === 'string') return j;
    } catch { /* 下面 */ }
    return { bad: true };
  }
  const removeJobFile = () => { try { fs.unlinkSync(P.job); } catch (e) { if (!e || e.code !== 'ENOENT') throw e; } };

  // ---- 執行狀態 ----
  let job = null;            // 進行中的工作（含啟動時的復原）
  let pending = null;        // 復原做不完、留在磁碟上的交易紀錄（{ bad:true } ＝讀不懂）
  let leftover = null;       // 已提交、但暖機行程沒收掉的交易紀錄（待收尾，見 settleLeftover）
  let closing = false;
  const lastError = new Map(); // 代號 → { code, action }
  const selfCache = new Map(); // 自檢結果
  const selfInflight = new Map();
  let gpuCache;              // undefined＝還沒查
  let gpuInflight = null;

  // 建構時就同步讀交易紀錄並鎖住它的資源：伺服器的各功能在這之後才可能啟動子行程
  const startupJob = readJob();
  if (startupJob && !startupJob.bad) maintenance.acquire(DEFS[startupJob.id].resources, 'recovery');
  if (startupJob && startupJob.bad) { pending = { bad: true }; warn('event=job-unreadable'); }

  // ---- 子行程 ----
  function workDir() {
    const d = path.join(os.tmpdir(), 'yakuru-components-cwd');
    try { fs.mkdirSync(d, { recursive: true }); } catch { /* spawn 會回錯 */ }
    return d;
  }
  // 回 { kind: 'exit'|'timeout'|'abort'|'spawn-error', code, stdout }
  //   timeoutMs：總時限；idleMs：連續這麼久「沒有進度」就算逾時——進度＝子行程有輸出（stdout／stderr），或 probe() 的值變了
  //  （每 progressPollMs 看一次）；env：額外的環境變數；onTick：每 progressPollMs 叫一次（只更新顯示的進度，和逾時無關）
  function runTool(command, args, { timeoutMs, idleMs, probe, onTick, env: extraEnv, signal, onChild, maxOutput = 4 * 1024 * 1024 } = {}) {
    return new Promise((resolve) => {
      if (signal && signal.aborted) { resolve({ kind: 'abort', code: null, stdout: '' }); return; }
      let child;
      const spawnedAt = Date.now();
      try {
        child = spawnFn(command, args, { cwd: workDir(), env: claude.childEnv(extraEnv), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, shell: false });
      } catch {
        resolve({ kind: 'spawn-error', code: null, stdout: '' });
        return;
      }
      if (onChild && child.pid) onChild({ pid: child.pid, startedAt: now() });
      const out = [];
      let size = 0;
      let done = false;
      let kind = 'exit';
      let lastProgress = Date.now();
      const readProbe = () => { try { return probe(); } catch { return null; } };
      let lastProbe = probe ? readProbe() : null;
      child.stdout.on('data', (c) => { lastProgress = Date.now(); if (size < maxOutput) { out.push(c); size += c.length; } });
      child.stderr.on('data', () => { lastProgress = Date.now(); /* 內容丟棄（可能含路徑） */ });
      const kill = (k) => {
        if (done || kind !== 'exit') return;
        kind = k;
        Promise.resolve().then(() => killTreeFn(child, { log, spawnedAt })).catch(() => { /* killTree 自己記警告 */ });
      };
      const timer = timeoutMs ? setTimeout(() => kill('timeout'), timeoutMs) : null;
      if (timer && timer.unref) timer.unref();
      const idleTimer = idleMs ? setInterval(() => {
        if (probe) {
          const v = readProbe();
          if (v !== lastProbe) { lastProbe = v; lastProgress = Date.now(); }
        }
        if (Date.now() - lastProgress >= idleMs) kill('timeout');
      }, Math.max(10, Math.min(L.progressPollMs, idleMs))) : null;
      if (idleTimer && idleTimer.unref) idleTimer.unref();
      const tickTimer = onTick ? setInterval(onTick, Math.max(10, L.progressPollMs)) : null;
      if (tickTimer && tickTimer.unref) tickTimer.unref();
      const onAbort = () => kill('abort');
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      const finish = (k, code) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        clearInterval(idleTimer);
        clearInterval(tickTimer);
        if (signal) signal.removeEventListener('abort', onAbort);
        if (onChild) onChild(null);
        resolve({ kind: k, code, stdout: Buffer.concat(out).toString('utf8') });
      };
      child.once('error', () => { if (!child.pid) finish('spawn-error', null); });
      child.once('close', (code) => finish(kind, code));
    });
  }
  const ok = (r) => r.kind === 'exit' && r.code === 0;
  function toolError(r, code) {
    if (r.kind === 'abort') return new ComponentError('CANCELLED');
    return new ComponentError(code, r.kind === 'exit' ? `exit-${r.code}` : r.kind);
  }

  // ---- pip ----
  function pipArgs(sub) {
    const marker = typeof childMarker === 'function' ? childMarker() : null;
    return ['-I', ...(marker ? ['-X', `imt_instance=${marker}`] : []), '-m', 'pip', ...sub, '--isolated', '--disable-pip-version-check', '--no-input'];
  }
  async function pipList(py = P.venvPython) {
    const r = await runTool(py, pipArgs(['list', '--format=json']), { timeoutMs: L.pipListMs });
    if (!ok(r)) throw toolError(r, 'COMPONENT_PIP_FAILED');
    let v;
    try { v = JSON.parse(r.stdout.trim().split(/\r?\n/).pop()); } catch { throw new ComponentError('COMPONENT_PIP_FAILED', 'list-json'); }
    if (!Array.isArray(v)) throw new ComponentError('COMPONENT_PIP_FAILED', 'list-json');
    return v.filter((p) => p && typeof p.name === 'string').map((p) => ({ name: normName(p.name), version: String(p.version || '') }));
  }
  async function pipUninstall(names) {
    if (!names.length) return;
    const r = await runTool(P.venvPython, pipArgs(['uninstall', '-y', ...names]), { timeoutMs: L.pipInstallMs, onChild: recordChild });
    if (!ok(r)) throw toolError(r, 'COMPONENT_PIP_FAILED');
  }
  // 其他已安裝元件名下記的套件（還原、移除都不能動它們）
  function packagesOfOthers(id) {
    const out = new Set();
    for (const [other, r] of Object.entries(state.components)) {
      if (other === id || !Array.isArray(r.packages)) continue;
      for (const p of r.packages) if (p && typeof p.name === 'string') out.add(normName(p.name));
    }
    return out;
  }
  // 其他已安裝元件的鎖定檔裡有的套件
  function lockedByOthers(id) {
    const out = new Set();
    for (const other of Object.keys(state.components)) {
      if (other === id) continue;
      for (const p of requirements[other] || []) out.add(p.name);
    }
    return out;
  }

  // ---- 交易紀錄的寫入 ----
  let J = null; // 目前工作的交易紀錄（記憶體裡的那份；persist 寫到磁碟）
  function persist() { if (J && J.written) atomicWrite(P.job, JSON.stringify(J, null, 2)); }
  function recordChild(c) { if (J) { J.child = c; persist(); } }

  // ---- 自檢 ----
  // 自檢跑的東西屬於哪個資源（被鎖時不跑）：llama-server → plamo、haas-ja → haas、其他（venv 的 Python；manga-local 也是）→ venv
  function resourceOf(key) { return key === 'llama-server' ? 'plamo' : key === 'haas-ja' ? 'haas' : 'venv'; }
  // speech.cpp 自檢的版本：有紀錄用紀錄的版本，沒有用清單的
  function haasVersion() {
    const rec = state.components['haas-ja'];
    const m = entry('haas-ja');
    return (rec && typeof rec.version === 'string' && rec.version) || (m && m.version) || '';
  }
  async function runSelftest(key, py = P.venvPython) {
    if (key === 'llama-server') return ok(await runTool(P.llamaExe, ['--version'], { timeoutMs: L.selftestMs }));
    if (key === 'haas-ja') {
      // speech.exe --version 印「speech.cpp 0.17.0, C API …」：開頭要是這個版本（版本號後面接逗號、空白或結尾，0.17.0 不會配到 0.17.01）
      const v = haasVersion();
      const r = await runTool(P.haasExe, ['--version'], { timeoutMs: L.selftestMs });
      const out = r.stdout.trim();
      const want = `speech.cpp ${v}`;
      return ok(r) && !!v && out.startsWith(want) && !/[0-9A-Za-z.+_-]/.test(out.charAt(want.length));
    }
    if (!isFile(py)) return false;
    const code = key === 'python-env' ? 'import sys' : DEFS[key].imports;
    return ok(await runTool(py, ['-I', '-c', code], { timeoutMs: L.selftestMs }));
  }
  // 安裝 selftest 的真匯入（DEFS.heavyImports；漫畫本機翻譯）：最後一行是「torch 版本 CUDA 可不可用」，版本要和鎖定檔釘的相同。
  // 不連網（HF_HUB_OFFLINE）、期限另計（heavySelftestMs）。log 只記 CUDA 可不可用（True／False）
  async function runHeavySelftest(key) {
    if (!isFile(P.venvPython)) return false;
    const r = await runTool(P.venvPython, ['-I', '-c', DEFS[key].heavyImports], {
      timeoutMs: L.heavySelftestMs, env: { HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1', USE_HUB_KERNELS: 'NO' }, onChild: recordChild,
    });
    if (!ok(r)) { info(`id=${key} event=heavy-selftest ok=false ${r.kind === 'exit' ? `exit=${r.code}` : r.kind}`); return false; }
    const last = r.stdout.trim().split(/\r?\n/).pop() || '';
    const m = /^(\S+) (True|False)$/.exec(last.trim());
    const want = (requirements[key] || []).find((p) => p.name === 'torch');
    const good = Boolean(m && want && sameVersion(m[1], want.version));
    info(`id=${key} event=heavy-selftest ok=${good} cuda=${m ? m[2] : 'unknown'}`);
    return good;
  }
  // 快取：同一輪 describe 的並行呼叫共用；資源被鎖（工作進行中）時不跑，用舊的快取（沒有就 null）
  function selftest(key, run = () => runSelftest(key).catch(() => false)) {
    if (selfCache.has(key)) return Promise.resolve(selfCache.get(key));
    if (maintenance.locked(resourceOf(key))) return Promise.resolve(null);
    if (selfInflight.has(key)) return selfInflight.get(key);
    const p = run().then((v) => {
      selfInflight.delete(key);
      selfCache.set(key, v);
      return v;
    });
    selfInflight.set(key, p);
    return p;
  }

  function pyvenvHomeOk(venv = P.venv) {
    try {
      const text = fs.readFileSync(path.join(venv, 'pyvenv.cfg'), 'utf8');
      const m = /^\s*home\s*=\s*(.+?)\s*$/m.exec(text);
      if (!m) return false;
      const a = path.resolve(m[1]);
      const b = path.resolve(win ? P.pythonDir : path.join(P.pythonDir, 'bin'));
      return win ? a.toLowerCase() === b.toLowerCase() : a === b;
    } catch { return false; }
  }

  // 受管模型資料夾完整（component-paths.js；Whisper 的和 live-whisper.js 決定帶不帶 --model-dir 用的是同一個判斷，
  // 漫畫的和 manga-local-host.js 判斷能不能用的是同一個）。id＝有模型資料夾的元件（預設 asr）
  const modelComplete = (id = 'asr') => modelDirComplete(P.modelDirs[id], MANAGED_MODELS[id].marker, MANAGED_MODELS[id].files);
  // 受管模型資料夾裡有引擎自己寫的 installed.json、認領記號是這個元件的（＝這裡放的，不是使用者的）
  const modelMarked = (id = 'asr') => modelDirMarked(P.modelDirs[id], MANAGED_MODELS[id].marker);
  // HF 快取裡的模型（手動裝的現況：external）
  function hfModelPresent() {
    let hub = hfHubDir;
    if (!hub) {
      if (env.HF_HUB_CACHE) hub = env.HF_HUB_CACHE;
      else if (env.HF_HOME) hub = path.join(env.HF_HOME, 'hub');
      else { const home = env.USERPROFILE || env.HOME; hub = home ? path.join(home, '.cache', 'huggingface', 'hub') : null; }
    }
    if (!hub) return false;
    try {
      const snaps = path.join(hub, HF_REPO_DIR, 'snapshots');
      return fs.readdirSync(snaps).some((s) => exists(path.join(snaps, s, 'model.bin')));
    } catch { return false; }
  }

  async function gpuInfo() {
    if (gpuCache !== undefined) return gpuCache;
    if (!gpuInflight) {
      gpuInflight = Promise.resolve().then(() => execGpu({ timeoutMs: L.gpuMs })).catch(() => null).then((t) => {
        gpuCache = parseGpu(t);
        gpuInflight = null;
        return gpuCache;
      });
    }
    return gpuInflight;
  }

  // ---- 狀態判斷 ----
  async function gatherFacts() {
    const f = {
      venv: isFile(P.venvPython),
      pythonDir: exists(P.pythonDir),
      pythonDirUsed: exists(P.pythonDir) && !emptyDir(P.pythonDir),
      // 換上時會被換掉的資料夾已經有東西（沒有紀錄時 → TARGET_EXISTS；空資料夾不算）
      venvDirUsed: nonEmptyDir(P.venv),
      llamaDirUsed: nonEmptyDir(P.llamaDir),
      modelDirForeign: nonEmptyDir(P.modelDir) && !modelMarked(),
      llama: isFile(P.llamaExe),
      plamo: Object.fromEntries(Object.keys(PLAMO_MODEL_FILES).map((s) => [s, fileSize(P.plamoFile(s))])),
      // Haas-ja：兩個執行檔都在、模型檔的大小（沒有＝null）、受管的 speech 資料夾已經有東西（沒有紀錄時 → TARGET_EXISTS）
      haasSpeech: HAAS_SPEECH_FILES.every((n) => isFile(path.join(P.haasDir, n))),
      haasModel: fileSize(P.haasModel),
      haasDirUsed: nonEmptyDir(P.haasDir),
      managedModel: modelComplete(),
      hfModel: hfModelPresent(),
      // 其他受管模型資料夾（漫畫）：完整、非空但不是這裡放的（沒有紀錄時 → TARGET_EXISTS）
      models: Object.fromEntries(Object.keys(MANAGED_MODELS).filter((id) => id !== 'asr').map((id) => [id, {
        complete: modelComplete(id), foreign: nonEmptyDir(P.modelDirs[id]) && !modelMarked(id),
      }])),
      self: {},
    };
    const tasks = [];
    if (f.venv) for (const k of ['python-env', 'image-render', 'asr', 'manga-local']) tasks.push(selftest(k).then((v) => { f.self[k] = v; }));
    if (f.llama && state.components['llama-server']) tasks.push(selftest('llama-server').then((v) => { f.self['llama-server'] = v; }));
    if (f.haasSpeech && state.components['haas-ja']) tasks.push(selftest('haas-ja').then((v) => { f.self['haas-ja'] = v; }));
    const asr = state.components.asr;
    if (f.venv && asr && asr.modelExternal === true && !f.managedModel) {
      const model = currentWhisperModel();
      tasks.push(selftest(`asr-model:${model}`, () => locateModel(P.venvPython, model).then(Boolean, () => null)).then((v) => { f.externalModel = v; }));
    }
    const gpuP = gpuInfo();
    await Promise.all(tasks);
    f.gpu = await gpuP;
    let free = null;
    try { free = diskFree(rootDir); } catch { free = null; }
    f.diskFree = Number.isFinite(free) ? free : null;
    return f;
  }

  // 只看檔案：installed｜external｜missing｜damaged（有紀錄但檔案不完整）｜external-env（別人的 venv 缺套件）｜
  //   occupied（沒有紀錄、要換上的位置已經有東西：python\ 在、whisper-venv\ 非空但不能用、plamo\llama\ 非空但沒有 llama-server.exe、
  //   Whisper 模型資料夾非空但不是這裡放的）——引擎不換掉、不刪除沒有紀錄的東西
  function presenceOf(id, f, memo) {
    if (memo[id]) return memo[id];
    const rec = state.components[id] || null;
    let p;
    if (job && job.snapshot && !job.committed && PRESENCES.has(job.snapshot[id])) { memo[id] = job.snapshot[id]; return memo[id]; }
    // 這個元件正在安裝（或啟動復原）而且還沒有紀錄：檔案是工作做到一半的樣子（例如 venv 剛建好），不當成 external／occupied——
    // 照工作開始前的「沒有」算，依賴它的元件也就顯示成缺依賴，而不是「已經有了」
    if (!rec && job && job.id === id && job.action !== 'takeover') { memo[id] = 'missing'; return 'missing'; }
    switch (DEFS[id].kind) {
      case 'python':
        if (f.venv) p = rec ? (f.self['python-env'] === false ? 'damaged' : 'installed') : 'external';
        else if (rec) p = 'damaged';
        else p = f.pythonDir || f.venvDirUsed ? 'occupied' : 'missing';
        break;
      case 'pip': {
        const envP = presenceOf('python-env', f, memo);
        // 自檢結果不明（工作進行中、資源被鎖）：有紀錄就當作還在，沒紀錄當作沒有
        const pkgs = f.self[id] === true || (f.self[id] === null && Boolean(rec));
        // Whisper 另認 HF 快取裡手動下載的模型（external）；漫畫的模型只認受管資料夾
        let model = null;
        if (DEFS[id].model) {
          model = id === 'asr' ? { managed: f.managedModel, any: f.managedModel || f.hfModel, foreign: f.modelDirForeign }
            : { managed: f.models[id].complete, any: f.models[id].complete, foreign: f.models[id].foreign };
        }
        if (envP === 'external') p = pkgs && (!model || model.any) ? 'external' : 'external-env';
        else if (envP === 'installed') {
          if (rec && pkgs && model && !model.managed && rec.modelExternal === true) p = f.externalModel === false ? 'missing' : 'installed';
          else if (rec) p = pkgs && (!model || model.managed) ? 'installed' : 'damaged';
          else p = pkgs && (!model || model.any) ? 'external' : 'missing';
        } else p = rec ? 'damaged' : 'missing';
        if (p === 'missing' && model && model.foreign) p = 'occupied';
        break;
      }
      case 'models': {
        // 只有模型檔（manga-ocr-vl）：有紀錄 → 資料夾完整＝installed、不完整＝damaged；沒有紀錄 → 資料夾被別人占了＝occupied，
        // 否則 missing（引擎自己放的、認領記號相符的資料夾＝上次裝的，可以重裝蓋掉，不當成 external 或 occupied）
        const m = f.models[id];
        if (rec) p = m.complete ? 'installed' : 'damaged';
        else p = m.foreign ? 'occupied' : 'missing';
        break;
      }
      case 'zip':
        if (f.llama) p = rec ? (f.self['llama-server'] === false ? 'damaged' : 'installed') : 'external';
        else p = rec ? 'damaged' : (f.llamaDirUsed ? 'occupied' : 'missing');
        break;
      case 'haas':
        // 有紀錄：兩個執行檔都在、模型大小和紀錄相同、自檢沒失敗才算裝好；沒紀錄：都在＝external，只有一部分（或資料夾被占）＝occupied
        if (f.haasSpeech && f.haasModel !== null) {
          p = rec ? ((Number.isSafeInteger(rec.size) && rec.size !== f.haasModel) || f.self['haas-ja'] === false ? 'damaged' : 'installed') : 'external';
        } else if (rec) p = 'damaged';
        else p = f.haasDirUsed || f.haasModel !== null ? 'occupied' : 'missing';
        break;
      default: {
        const size = f.plamo[DEFS[id].size];
        if (size !== null) p = rec ? (Number.isSafeInteger(rec.size) && rec.size !== size ? 'damaged' : 'installed') : 'external';
        else p = rec ? 'damaged' : 'missing';
      }
    }
    memo[id] = p;
    return p;
  }

  // 上次失敗留下、這次會沿用的下載（名稱與大小相符的檔＋wheels 資料夾，wheels 最多算到清單寫的 pip 下載大小）：磁碟需求扣掉它們
  function retainedBytes(id, m) {
    let n = 0;
    for (const x of m.files) if (fileSize(downloadPath(id, x.name)) === x.size) n += x.size;
    if (DEFS[id].kind === 'pip') n += Math.min(dirSize(downloadPath(id, 'wheels')), m.downloadSize || 0);
    return n;
  }

  function totalDownload(m) {
    if (!m) return null;
    return (m.downloadSize || 0) + m.files.reduce((s, x) => s + x.size, 0);
  }

  function takeoverSizes(restores) {
    const ids = [TAKEOVER_ID, ...restores];
    const m = ids.map(entry);
    const filesSize = (e) => e.files.reduce((n, x) => n + x.size, 0);
    const downloadSize = filesSize(m[0]) + m.slice(1).reduce((n, e) => n + (e.downloadSize || 0), 0);
    const installedSize = m.reduce((n, e, i) => n + Math.max(0, (e.installedSize || 0) - (i ? filesSize(e) : 0)), 0);
    const retained = retainedBytes(TAKEOVER_ID, m[0])
      + restores.reduce((n, id, i) => n + Math.min(dirSize(downloadPath(id, 'wheels')), m[i + 1].downloadSize || 0), 0);
    return { downloadSize, installedSize, retained };
  }
  const takeoverPending = () => Boolean(pending && pending.action === 'takeover');
  function takeoverInfo(f) {
    const planned = job && job.action === 'takeover' ? job.restores : takeoverPending() ? takeoverRestores(pending) : null;
    if (!planned && (job || (pending && pending.id === TAKEOVER_ID))) return null;
    if (!planned && (state.components[TAKEOVER_ID] || !f.venvDirUsed || f.pythonDirUsed)) return null;
    const usable = f.venv && f.self[TAKEOVER_ID] !== false;
    const restores = planned || TAKEOVER_RESTORES.filter((id) => !usable || f.self[id] === true);
    if (![TAKEOVER_ID, ...restores].every((id) => { const m = entry(id); return m && m.available; })) return null;
    const { downloadSize, installedSize, retained } = takeoverSizes(restores);
    const blockers = [];
    if (!planned && f.diskFree !== null
      && f.diskFree + prunableBytes([TAKEOVER_ID, ...TAKEOVER_RESTORES]) < downloadSize - retained + installedSize + DISK_MARGIN_BYTES) blockers.push('LOW_DISK');
    return { available: !job && !pendingElsewhere(TAKEOVER_ID) && !stateError && blockers.length === 0, downloadSize, installedSize, restores: [...restores], blockers };
  }
  const pendingElsewhere = (id) => Boolean(pending && (pending.bad || pending.id !== id));
  function keptOldEnv() {
    const rec = state.components[TAKEOVER_ID];
    const n = rec && rec.keptOldEnv;
    return typeof n === 'string' && KEPT_ENV_RE.test(n) && exists(path.join(rootDir, n)) ? n : null;
  }

  // 設定檔的三個路徑鍵有沒有蓋過受管位置（只回旗標，不回路徑）
  function effectiveOf(id) {
    let cfg = {};
    try { cfg = getConfig() || {}; } catch { cfg = {}; }
    const lv = cfg.live && typeof cfg.live === 'object' ? cfg.live : {};
    const set = (k) => typeof lv[k] === 'string' && lv[k].trim() !== '';
    if (id === 'python-env' || id === 'asr') {
      if (!set('pythonPath')) return { using: 'managed' };
      return { using: 'custom', customFound: isFile(resolvePythonPath(cfg)) };
    }
    if (id === 'llama-server') {
      if (!set('plamoServerPath')) return { using: 'managed' };
      return { using: 'custom', customFound: isFile(resolvePlamoPaths(cfg).serverPath) };
    }
    if (DEFS[id].kind === 'file') { // plamo-2b／8b／31b
      if (!set('plamoModelPath')) return { using: 'managed' };
      return { using: 'custom', customFound: isFile(resolvePlamoPaths(cfg).modelPath) };
    }
    return { using: 'managed' }; // image-render：譯圖一律用受管的 venv；haas-ja：伺服器只開受管位置的 speech.exe
  }

  // 一個元件的完整狀態（給 describe 與請求檢查共用）
  function derive(id, f, memo) {
    const def = DEFS[id];
    const m = entry(id);
    const rec = state.components[id] || null;
    const available = Boolean(m && m.available);
    const presence = presenceOf(id, f, memo);
    const blockers = [];
    const warnings = [];
    if (def.gpuHint && !f.gpu) warnings.push('NO_NVIDIA_GPU');
    const err = lastError.get(id) || null;
    const isPending = Boolean(pending && !pending.bad && pending.id === id);
    let status;
    let errorCode = err ? err.code : null;
    if (job && job.id === id) {
      status = job.action === 'remove' || (job.action === 'recover' && job.recoverAction === 'remove') ? 'removing' : 'installing';
    } else if (isPending) {
      status = 'failed';
      errorCode = errorCode || 'RECOVERY_INCOMPLETE';
    } else if (presence === 'installed' || presence === 'external') {
      status = presence;
    } else {
      if (presence === 'external-env') blockers.push('EXTERNAL_ENV');
      if (presence === 'occupied' || (presence === 'damaged' && rec && rec.modelExternal === true && f.modelDirForeign)) blockers.push('TARGET_EXISTS');
      for (const d of def.deps) {
        const dp = presenceOf(d, f, memo);
        if (def.kind === 'pip' && dp === 'external') continue; // 已經由 EXTERNAL_ENV 表示
        if (dp !== 'installed' && !(def.kind !== 'pip' && dp === 'external')) blockers.push(`NEEDS_${d.toUpperCase().replace(/-/g, '_')}`);
      }
      if (def.gpu && !f.gpu) blockers.push('NO_NVIDIA_GPU');
      else if (def.gpu && m && m.minVramMb && f.gpu && Number.isFinite(f.gpu.vramMb) && f.gpu.vramMb < m.minVramMb) blockers.push('LOW_VRAM');
      if (available && f.diskFree !== null && f.diskFree + prunableBytes([id]) < totalDownload(m) - retainedBytes(id, m) + (m.installedSize || 0) + DISK_MARGIN_BYTES) blockers.push('LOW_DISK');
      if (presence === 'damaged') { status = 'failed'; errorCode = errorCode || 'COMPONENT_DAMAGED'; }
      else if (!available) status = 'unavailable';
      else if (err && err.action === 'install' && err.code !== 'CANCELLED') status = 'failed';
      else status = blockers.length ? 'blocked' : 'missing';
    }
    const hasDependents = (DEPENDENTS[id] || []).some((d) => state.components[d]);
    const busy = Boolean(job) || pendingElsewhere(id);
    const canInstall = !busy && !takeoverPending() && !stateError && available && blockers.length === 0
      && (status === 'missing' || status === 'failed');
    const canRemove = !busy && !stateError && Boolean(rec) && !hasDependents;
    return {
      id, status, presence, available, rec, blockers, warnings, errorCode, hasDependents, canInstall, canRemove,
    };
  }

  function publicComponent(d, f) {
    const m = entry(d.id);
    const out = {
      id: d.id,
      status: d.status,
      version: d.rec && typeof d.rec.version === 'string' ? d.rec.version : (m && m.version) || null,
      availableVersion: (m && m.version) || null,
      downloadSize: totalDownload(m),
      installedSize: m && Number.isSafeInteger(m.installedSize) ? m.installedSize : null,
      sourcePage: (m && m.sourcePage) || null,
      licensePage: (m && m.licensePage) || null,
      ...(m && m.license ? { license: m.license } : {}),
      extraSources: m && Array.isArray(m.extraSources) ? m.extraSources.map((s) => ({ ...s })) : [],
      features: [...DEFS[d.id].features],
      deps: [...DEFS[d.id].deps],
      blockers: d.blockers,
      warnings: d.warnings,
      errorCode: d.errorCode,
      effective: effectiveOf(d.id),
      actions: { install: d.canInstall, remove: d.canRemove, cancel: Boolean(job && job.id === d.id && isInstalling(job) && !job.cancelRequested && !job.committed) },
      job: job && job.id === d.id ? publicJob() : null,
    };
    if (d.id === TAKEOVER_ID) {
      out.takeover = takeoverInfo(f);
      const kept = keptOldEnv();
      if (kept) out.keptOldEnv = kept;
    }
    return out;
  }

  const isInstalling = (jb) => jb.action === 'install' || jb.action === 'takeover';
  function stepOf(jb) {
    const def = DEFS[jb.id];
    const table = jb.action === 'takeover' ? JOB_STEPS.takeover : jb.action === 'install' ? JOB_STEPS[def.kind === 'pip' && def.model ? 'pip-model' : def.kind] : [];
    const i = table.findIndex((phases) => phases.includes(jb.phase));
    return i < 0 ? { step: null, steps: null } : { step: i + 1, steps: table.length };
  }
  function enterPhase(jb, phase) {
    jb.phase = phase;
    jb.phaseAt = now();
    jb.progress = null;
  }
  function publicJob() {
    if (!job) return null;
    return {
      id: job.id,
      action: job.action === 'recover' ? 'recover' : job.action,
      phase: job.phase,
      ...stepOf(job),
      elapsedMs: Math.max(0, now() - job.phaseAt),
      progress: job.progress ? { ...job.progress } : null,
      cancelRequested: job.cancelRequested,
      cancellable: isInstalling(job) && cancellableNow(),
    };
  }
  // 現在收到取消會不會立刻停（下載類階段、暖機中）
  const cancellableNow = () => Boolean(job) && !job.committed && CANCELLABLE.has(job.phase);

  async function envInfo() {
    let claudeInfo = null;
    try { claudeInfo = typeof hooks.claudeInfo === 'function' ? await hooks.claudeInfo() : null; } catch { claudeInfo = null; }
    let free = null;
    try { free = rootDir ? diskFree(rootDir) : null; } catch { free = null; }
    return {
      node: process.version,
      claude: claudeInfo ? { found: claudeInfo.found === true, version: typeof claudeInfo.version === 'string' ? claudeInfo.version : null } : null,
      gpu: rootDir ? await gpuInfo() : null,
      diskFreeBytes: Number.isFinite(free) ? free : null,
    };
  }

  // GET /api/components 的內容
  async function describe({ recheck = false } = {}) {
    if (recheck) { selfCache.clear(); gpuCache = undefined; }
    const envOut = await envInfo();
    if (manifestError) return { manifestError: { code: manifestError.code, details: manifestError.details }, env: envOut, job: null, recovery: null, components: [] };
    const f = await gatherFacts();
    const memo = {};
    const comps = COMPONENT_IDS.map((id) => publicComponent(derive(id, f, memo), f));
    return {
      manifestError: null,
      env: envOut,
      job: publicJob(),
      recovery: pending ? { id: pending.bad ? null : pending.id } : null,
      stateUnreadable: stateError,
      components: comps,
    };
  }

  // ---------------------------------------------------------------------------
  // 工作
  // ---------------------------------------------------------------------------

  const httpErr = (status, code, message, details) => new HttpError(status, code, message, details);
  const busyError = () => httpErr(409, 'COMPONENT_BUSY', '已經有一個安裝或移除在進行，請等它結束');

  function validateBody(action, body) {
    if (!isPlainObject(body)) throw httpErr(400, 'INVALID_REQUEST', '請求內容必須是 JSON 物件');
    const allowed = action === 'cancel' ? ['id'] : ['id', 'confirm'];
    for (const k of Object.keys(body)) {
      if (!allowed.includes(k)) throw httpErr(400, 'INVALID_REQUEST', action === 'cancel' ? '只接受 id' : '只接受 id 與 confirm');
    }
    if (typeof body.id !== 'string' || !COMPONENT_IDS.includes(body.id)) throw httpErr(400, 'COMPONENT_UNKNOWN', '不認得的元件代號');
    if (action !== 'cancel' && body.confirm !== true) throw httpErr(400, 'CONFIRM_REQUIRED', '需要 confirm: true');
    if (action === 'takeover' && body.id !== TAKEOVER_ID) throw httpErr(400, 'INVALID_REQUEST', '只有 Python 環境可以換成新的');
    return body.id;
  }

  // POST install／remove／takeover／cancel。成功回 202 的內容；不行就丟 HttpError
  async function request(action, body) {
    if (!['install', 'remove', 'takeover', 'cancel'].includes(action)) throw httpErr(400, 'INVALID_REQUEST', '不認得的動作');
    const id = validateBody(action, body);
    if (manifestError) throw httpErr(503, 'COMPONENTS_DISABLED', '元件清單無效或找不到安裝位置，安裝與移除停用');
    if (closing) throw httpErr(503, 'SHUTTING_DOWN', '伺服器正在關閉');
    if (action === 'cancel') return cancel(id);
    if (stateError) throw httpErr(409, 'COMPONENT_STATE_UNREADABLE', '元件的安裝紀錄讀不懂，安裝與移除停用');
    if (job) throw busyError();
    if (pending && (pending.bad || pending.id !== id)) throw httpErr(409, 'COMPONENT_RECOVERY_PENDING', '另一個元件上次的工作沒有收完，請先處理它');
    const f = await gatherFacts();
    if (job) throw busyError(); // 等自檢期間別的請求已經開始
    if (closing) throw httpErr(503, 'SHUTTING_DOWN', '伺服器正在關閉');
    if (action === 'takeover') return requestTakeover(id, f);
    const d = derive(id, f, {});
    if (action === 'install' && !d.canInstall) {
      if (d.status === 'installed' || d.status === 'external') throw httpErr(409, 'COMPONENT_ALREADY_PRESENT', '這個元件已經有了');
      if (d.status === 'unavailable') throw httpErr(409, 'COMPONENT_UNAVAILABLE', '這個元件還不能自動安裝');
      if (d.blockers.length) throw httpErr(409, 'COMPONENT_BLOCKED', '前置條件不符', d.blockers.map((b) => ({ path: 'blockers', message: b })));
      throw httpErr(409, 'COMPONENT_NOT_INSTALLABLE', '這個元件現在不能安裝');
    }
    if (action === 'remove' && !d.canRemove) {
      if (d.status === 'external') throw httpErr(409, 'COMPONENT_EXTERNAL', '這個元件不是由這裡安裝的，不能在這裡移除');
      if (d.hasDependents) throw httpErr(409, 'COMPONENT_HAS_DEPENDENTS', '還有依賴它的元件，請先移除那些');
      throw httpErr(409, 'COMPONENT_NOT_INSTALLED', '這個元件沒有由這裡安裝');
    }
    const resources = DEFS[id].resources;
    if (!maintenance.acquire(resources, id)) throw busyError();
    // 上鎖後才檢查使用中：檢查完到開始改檔之間進來的啟動請求都會被鎖擋下
    let inUse = false;
    try { inUse = resources.some((r) => typeof hooks.inUse === 'function' && hooks.inUse(r)); } catch { inUse = true; }
    if (inUse) {
      maintenance.release(resources, { silent: true });
      throw httpErr(409, 'COMPONENT_IN_USE', '相關功能正在使用中（直播字幕、本機翻譯或譯圖），結束後再試');
    }
    lastError.delete(id);
    job = { id, action, phase: 'stopping', phaseAt: now(), progress: null, cancelRequested: false, ctl: new AbortController(), resources };
    info(`id=${id} action=${action} event=start`);
    job.promise = runJob(job);
    return { ok: true, id, action, phase: job.phase };
  }

  function requestTakeover(id, f) {
    if (!takeoverPending()) assertTakeover(f);
    const plan = takeoverInfo(f);
    if (!plan) throw httpErr(409, 'COMPONENT_UNAVAILABLE', '這個元件還不能自動安裝');
    lastError.delete(id);
    const held = takeoverPending() && takeoverHoldsLock(pending);
    job = {
      id, action: 'takeover', phase: 'download', phaseAt: now(), progress: null, cancelRequested: false, ctl: new AbortController(), resources: held ? ['venv'] : [],
      restores: plan.restores, snapshot: snapshotOf(f),
    };
    info(`id=${id} action=takeover event=start`);
    job.promise = runJob(job);
    return { ok: true, id, action: 'takeover', phase: job.phase };
  }
  function assertTakeover(f) {
    const t = takeoverInfo(f);
    if (t && t.available) return;
    if (state.components[TAKEOVER_ID]) throw httpErr(409, 'COMPONENT_ALREADY_PRESENT', 'Python 環境已經是這裡安裝的');
    if (t && t.blockers.length) throw httpErr(409, 'COMPONENT_BLOCKED', '前置條件不符', t.blockers.map((b) => ({ path: 'blockers', message: b })));
    throw httpErr(409, 'COMPONENT_NOT_INSTALLABLE', '現在沒有可以換的 Python 環境');
  }
  function snapshotOf(f) {
    const memo = {};
    return Object.fromEntries(COMPONENT_IDS.map((id) => [id, presenceOf(id, f, memo)]));
  }

  function cancel(id) {
    if (!job || job.id !== id || job.action === 'recover') throw httpErr(409, 'COMPONENT_NO_JOB', '這個元件沒有進行中的安裝');
    if (!isInstalling(job)) throw httpErr(409, 'COMPONENT_NOT_CANCELLABLE', '移除不能取消');
    // 已經提交（committing 之後，含暖機）：元件已經裝好，不收取消、也不記下延後取消
    if (job.committed) throw httpErr(409, 'COMPONENT_NOT_CANCELLABLE', '已經裝好，正在收尾，不能取消');
    job.cancelRequested = true;
    const immediate = cancellableNow();
    if (immediate) job.ctl.abort();
    info(`id=${id} event=cancel-requested phase=${job.phase} deferred=${!immediate}`);
    return { ok: true, id, cancelRequested: true, deferred: !immediate };
  }

  async function setPhase(phase) {
    enterPhase(job, phase);
    if (J) {
      J.phase = phase;
      if (!J.written && phase !== 'stopping') J.written = true;
      persist();
    }
    info(`id=${job.id} action=${job.action} phase=${phase}`);
    if (typeof testHooks.onPhase === 'function') await testHooks.onPhase(phase, { id: job.id, action: job.action });
  }
  // 安全點：記下的取消在這裡生效
  function checkpoint() { if (job.cancelRequested) throw new ComponentError('CANCELLED'); }

  async function stopIdle(resources) {
    for (const r of resources) {
      let okStop = true;
      try { okStop = typeof hooks.stopIdle === 'function' ? await hooks.stopIdle(r) : true; } catch { okStop = false; }
      if (!okStop) throw new ComponentError('COMPONENT_IN_USE', r);
    }
  }

  // 丟出來的錯 → 對外的錯誤碼：ComponentError 照原碼；檔案系統的錯（EPERM 等，檔案被占用或沒有權限）→ COMPONENT_FILE_LOCKED；
  // 其他 → COMPONENT_INTERNAL（原始碼只寫進 log）
  function failureCode(e) {
    if (e instanceof ComponentError) return e.code;
    const c = e && typeof e.code === 'string' ? e.code : '';
    if (['EPERM', 'EBUSY', 'EACCES', 'ENOTEMPTY', 'EEXIST'].includes(c)) return 'COMPONENT_FILE_LOCKED';
    return 'COMPONENT_INTERNAL';
  }

  // 暖機行程在收尾期限內沒結束時留下的交易紀錄（元件已提交；紀錄裡有行程的 pid 與啟動時間）。
  // 下一個工作開始前、或下次啟動的復原，用 settleChild 收掉它再刪紀錄
  async function settleLeftover() {
    const j = leftover;
    try { await settleChild(j); } catch { throw new ComponentError('RECOVERY_INCOMPLETE', 'warmup-child'); }
    leftover = null;
    const onDisk = readJob();
    if (onDisk && !onDisk.bad && onDisk.tag === j.tag) removeJobFile();
    info(`id=${j.id} event=warmup-child-settled`);
  }

  async function runJob(jb) {
    const t0 = now();
    J = { v: 1, id: jb.id, action: jb.action, phase: jb.phase, tag: newTag(), startedAt: new Date(now()).toISOString(), written: false, child: null };
    let crashed = false;
    let failCode = null;
    try {
      // 上一個安裝的暖機行程沒收掉（待收尾）：先收掉它（等、等不到就結束）才開始這次的工作
      if (leftover) await settleLeftover();
      if (pending && !pending.bad && pending.id === jb.id) {
        // 上次沒收完的同一個元件：先把它收完（復原），再做這次的動作
        await recover(pending);
        pending = null;
        if (jb.action === 'takeover' && !(await resumeTakeover(jb))) return;
        J = { v: 1, id: jb.id, action: jb.action, phase: jb.phase, tag: newTag(), startedAt: new Date(now()).toISOString(), written: false, child: null };
      }
      if (jb.action === 'takeover') await runTakeover(jb);
      else {
        await setPhase('stopping');
        await stopIdle(jb.resources);
        checkpoint();
        // 上次失敗留下的下載：只留這次要用的（安裝同一個元件時沿用），其他的清掉；移除工作一個都不留
        pruneDownloads(jb.action === 'install' ? [jb.id] : []);
        if (jb.action === 'install') await runInstall(jb);
        else if (jb.action === 'remove') await runRemove(jb);
        else throw new ComponentError('COMPONENT_INTERNAL', 'action');
      }
      info(`id=${jb.id} action=${jb.action} result=ok ms=${now() - t0}`);
    } catch (e) {
      if (e === CRASH) { crashed = true; return; }
      failCode = failureCode(e);
      if (!(e instanceof ComponentError)) warn(`id=${jb.id} event=unexpected-error ${e && e.name ? e.name : typeof e}${e && typeof e.code === 'string' ? ` errno=${e.code}` : ''}`);
      warn(`id=${jb.id} action=${jb.action} result=error code=${failCode}${e && e.detail ? ` detail=${e.detail}` : ''} phase=${J.phase}`);
      try {
        await handleFailure(jb, failCode);
      } catch (e2) {
        if (e2 === CRASH) { crashed = true; return; }
        throw e2;
      }
    } finally {
      if (!crashed) {
        J = null;
        selfCache.clear();
        job = null;
        releaseAfter(jb.resources);
      }
    }
  }

  function releaseAfter(resources) {
    if (takeoverPending() && takeoverHoldsLock(pending)) maintenance.acquire(['venv'], 'recovery');
    else maintenance.release(resources);
  }

  async function handleFailure(jb, code) {
    const ids = jb.action === 'takeover' ? [jb.id, ...TAKEOVER_RESTORES] : [jb.id];
    if (!J.written) { // 還沒動到磁碟（停常駐行程失敗、取消在最前面）
      if (code !== 'CANCELLED') lastError.set(jb.id, { code, action: jb.action });
      else { try { ids.forEach(clearDownloads); } catch { /* 下次開始工作時再清 */ } } // 取消：上次留下的下載也不留
      return;
    }
    if (isInstalling(jb) && !COMMITTED_PHASES.has(J.phase)) {
      try {
        await setPhase('rollback');
        // 失敗（不是取消）：驗過的下載與 wheels 留著，下次重試沿用；取消：全部清掉
        const undo = jb.action === 'takeover' ? rollbackTakeover : rollback;
        await undo(J, { keepDownloads: code !== 'CANCELLED' });
        removeJobFile();
        if (code !== 'CANCELLED') lastError.set(jb.id, { code, action: jb.action });
        info(`id=${jb.id} event=rolled-back`);
        return;
      } catch (e) {
        if (e === CRASH) throw e;
        warn(`id=${jb.id} event=rollback-failed code=${e && e.code ? e.code : 'ERROR'}${e && e.detail ? ` detail=${e.detail}` : ''}`);
      }
    }
    // 收不完（還原失敗、移除到一半、狀態寫不進去）：紀錄留在磁碟上，之後再試
    pending = { ...J };
    lastError.set(jb.id, { code: code === 'CANCELLED' || jb.action === 'takeover' ? 'RECOVERY_INCOMPLETE' : code, action: jb.action });
  }

  // ---- 下載 ----
  function requestOnce(url, signal) {
    return new Promise((resolve, reject) => {
      let req;
      const onAbort = () => { if (req) req.destroy(new ComponentError('CANCELLED')); };
      try {
        req = httpsGet(url, { headers: { 'User-Agent': 'yakuru', 'Accept-Encoding': 'identity' } }, (res) => {
          if (signal) signal.removeEventListener('abort', onAbort);
          resolve({ req, res });
        });
      } catch { reject(new ComponentError('COMPONENT_DOWNLOAD_FAILED', 'request')); return; }
      req.setTimeout(L.downloadIdleMs, () => req.destroy(new ComponentError('COMPONENT_DOWNLOAD_FAILED', 'timeout')));
      req.on('error', (e) => {
        if (signal) signal.removeEventListener('abort', onAbort);
        reject(e instanceof ComponentError ? e : new ComponentError('COMPONENT_DOWNLOAD_FAILED', e && e.code ? e.code : 'network'));
      });
      if (signal) {
        if (signal.aborted) { onAbort(); return; }
        signal.addEventListener('abort', onAbort, { once: true });
      }
    });
  }

  // 下載一個檔到 dest（.part 寫完、大小與雜湊都對才改名成 dest）；任何失敗都刪 .part。
  // dest 已經在（上次失敗留下的）而且大小與 SHA-256 都相符 → 直接沿用、不連線（進度照樣算進去），回 true
  async function download(file, dest, { signal, onBytes }) {
    const part = `${dest}.part`;
    rm(part);
    if (fileSize(dest) === file.size) {
      let same = false;
      try { same = (await sha256File(dest)) === file.sha256; } catch { same = false; }
      if (signal && signal.aborted) throw new ComponentError('CANCELLED');
      if (same) { if (onBytes) onBytes(file.size); return true; }
    }
    rm(dest);
    try {
      let url = file.url;
      for (let hop = 0; ; hop++) {
        if (!downloadUrlOk(url)) throw new ComponentError('COMPONENT_REDIRECT_BLOCKED', 'host');
        if (signal && signal.aborted) throw new ComponentError('CANCELLED');
        const { req, res } = await requestOnce(url, signal);
        const status = res.statusCode;
        if ([301, 302, 303, 307, 308].includes(status)) {
          res.resume();
          const loc = res.headers.location;
          if (!loc || hop >= MAX_REDIRECTS) throw new ComponentError('COMPONENT_DOWNLOAD_FAILED', 'redirect');
          let next;
          try { next = new URL(loc, url).href; } catch { throw new ComponentError('COMPONENT_DOWNLOAD_FAILED', 'redirect'); }
          if (!downloadUrlOk(next)) throw new ComponentError('COMPONENT_REDIRECT_BLOCKED', 'host');
          url = next;
          continue;
        }
        if (status !== 200) { res.resume(); throw new ComponentError('COMPONENT_DOWNLOAD_FAILED', `status-${status}`); }
        const declared = Number(res.headers['content-length']);
        if (res.headers['content-length'] !== undefined && Number.isFinite(declared) && declared !== file.size) {
          res.resume();
          throw new ComponentError('COMPONENT_HASH_MISMATCH', 'length');
        }
        const hash = crypto.createHash('sha256');
        let bytes = 0;
        const meter = new Transform({
          transform(chunk, _enc, cb) {
            bytes += chunk.length;
            if (bytes > file.size) { cb(new ComponentError('COMPONENT_HASH_MISMATCH', 'size')); return; }
            hash.update(chunk);
            if (onBytes) onBytes(chunk.length);
            cb(null, chunk);
          },
        });
        fs.mkdirSync(path.dirname(part), { recursive: true });
        await new Promise((resolve, reject) => {
          const onAbort = () => req.destroy(new ComponentError('CANCELLED'));
          if (signal) signal.addEventListener('abort', onAbort, { once: true });
          pipeline(res, meter, fs.createWriteStream(part), (e) => {
            if (signal) signal.removeEventListener('abort', onAbort);
            if (!e) { resolve(); return; }
            if (signal && signal.aborted) { reject(new ComponentError('CANCELLED')); return; }
            reject(e instanceof ComponentError ? e : new ComponentError('COMPONENT_DOWNLOAD_FAILED', e && e.code ? e.code : 'stream'));
          });
        });
        if (bytes !== file.size || hash.digest('hex') !== file.sha256) throw new ComponentError('COMPONENT_HASH_MISMATCH', bytes !== file.size ? 'size' : 'sha256');
        fs.renameSync(part, dest);
        return false;
      }
    } catch (e) {
      try { rm(part); } catch { /* 下面照樣丟原本的錯 */ }
      throw e;
    }
  }

  const downloadPath = (id, name) => path.join(P.downloads, `${id}-${name}`);
  async function downloadAll(id, files) {
    const total = files.reduce((s, f) => s + f.size, 0);
    if (files.length) job.progress = { done: 0, total, unit: 'bytes' };
    const out = {};
    for (const f of files) {
      checkpoint();
      const dest = downloadPath(id, f.name);
      const reused = await download(f, dest, { signal: job.ctl.signal, onBytes: (n) => { job.progress.done += n; } });
      info(`id=${id} event=downloaded bytes=${f.size}${reused ? ' reused=true' : ''}`);
      out[f.name] = dest;
    }
    job.progress = null;
    return out;
  }
  function downloadNames() { try { return fs.readdirSync(P.downloads); } catch { return []; } }
  function clearDownloads(id) {
    for (const n of downloadNames()) if (n.startsWith(`${id}-`)) rm(path.join(P.downloads, n));
  }
  // 失敗後：驗過的下載檔與 wheels 留著，只刪沒下載完的 .part 與 pip 的暫存
  function clearPartialDownloads(id) {
    for (const n of downloadNames()) {
      if (n.startsWith(`${id}-`) && (n.endsWith('.part') || n === `${id}-piptmp`)) rm(path.join(P.downloads, n));
    }
  }
  // 開始新工作：downloads\ 裡不屬於這次清單項目（keepIds 各元件的檔案與 wheels）的都清掉；keepIds 是空的 → 全清
  function keepNames(keepIds) {
    const keep = new Set();
    for (const keepId of keepIds) {
      const m = entry(keepId);
      if (!m) continue;
      for (const f of m.files) keep.add(`${keepId}-${f.name}`);
      if (DEFS[keepId].kind === 'pip') keep.add(`${keepId}-wheels`);
    }
    return keep;
  }
  // 安裝 ids 時 pruneDownloads 會清掉的位元組（磁碟空間的判斷把它算回可用空間）
  function prunableBytes(ids) {
    const keep = keepNames(ids);
    let n = 0;
    for (const x of downloadNames()) if (!keep.has(x)) { const p = path.join(P.downloads, x); n += fileSize(p) ?? dirSize(p); }
    return n;
  }
  function pruneDownloads(keepIds) {
    const keep = keepNames(keepIds);
    for (const n of downloadNames()) {
      if (keep.has(n)) continue;
      try { rm(path.join(P.downloads, n)); } catch { /* 被占用：下次再清 */ }
    }
  }

  // ---- 換資料夾／換檔 ----
  // 暫存（新的先解／放到這裡）與備份（舊的先改名成這個，提交後才刪）用引擎專用的名稱：<目標>.imt-new-<工作代號>／.imt-old-<工作代號>，
  // 記在交易紀錄裡（t.tmp、t.bak）；只動紀錄裡記下的這兩個。使用者自己的 <目標>.old／.new 和引擎無關，不刪、不搬
  const ENGINE_TEMP_RE = /\.imt-(new|old)-[0-9a-f]{8}$/;
  const newTag = () => crypto.randomBytes(4).toString('hex');
  function swapIn(t) {
    const a = abs(t.path);
    // 換上的當下再確認：加入目標時不存在、現在卻冒出東西（檔案或非空資料夾）→ 不是這次工作的，不換、不動
    if (!t.existed && exists(a) && (t.kind === 'file' || nonEmptyDir(a) || !fs.statSync(a).isDirectory())) throw new ComponentError('COMPONENT_BLOCKED', 'target-exists');
    t.swapped = true;
    persist();
    if (exists(a)) fs.renameSync(a, abs(t.bak));
    if (typeof testHooks.afterOldRenamed === 'function') testHooks.afterOldRenamed(t.path);
    fs.renameSync(abs(t.tmp), a);
  }
  // 還原一個目標：刪暫存；有備份 → 目標換回舊的；沒有備份、目標原本不存在而且已經換上 → 刪掉
  function revertTarget(t) {
    const a = abs(t.path);
    rm(abs(t.tmp));
    if (exists(abs(t.bak))) {
      if (exists(a)) rm(a);
      fs.renameSync(abs(t.bak), a);
    } else if (t.swapped && !t.existed && exists(a)) {
      rm(a);
    }
    // 還原完成：目標裡已經是工作開始前的樣子，之後重跑（復原）不再把它當成這次換上的來源
    t.swapped = false;
    delete t.placed;
    persist();
  }
  // 沒有紀錄、卻已經有東西在要換上的位置（請求時檢查過，之後才冒出來的）→ 不換、不刪（規則同 presenceOf 的 occupied）
  function foreignTarget(id, a) {
    const rec = state.components[id];
    if (rec && !(a === P.modelDir && rec.modelExternal === true)) return false;
    if (a === P.modelDir) return nonEmptyDir(a) && !modelMarked();
    // 漫畫的模型資料夾：只認自己的認領記號（manga-local 的資料夾裡放著 manga-ocr-vl 的記號也算別人的）
    const mid = Object.keys(P.modelDirs).find((k) => k !== 'asr' && P.modelDirs[k] === a);
    if (mid) return nonEmptyDir(a) && !modelMarked(mid);
    if (a === P.llamaDir || a === P.venv || a === P.haasDir) return nonEmptyDir(a);
    if (a === P.pythonDir && J.action === 'takeover') return exists(a) && !emptyDir(a);
    return exists(a); // python、PLaMo 模型檔
  }
  function addTarget(absPath, kind) {
    if (foreignTarget(J.id, absPath)) throw new ComponentError('COMPONENT_BLOCKED', 'target-exists');
    const t = {
      path: rel(absPath), kind, existed: exists(absPath), swapped: false,
      tmp: rel(`${absPath}.imt-new-${J.tag}`), bak: rel(`${absPath}.imt-old-${J.tag}`),
    };
    J.targets = [...(J.targets || []), t];
    persist();
    return t;
  }
  // 放進目標的下載檔（模型檔、PLaMo 模型）：失敗而要保留下載時，還原前先搬回 downloads\（下次沿用時照樣驗大小與 SHA-256）
  function restorePlaced(j) {
    for (const t of j.targets || []) {
      if (!Array.isArray(t.placed)) continue;
      const bases = [abs(t.tmp), ...(t.swapped ? [abs(t.path)] : [])];
      for (const pl of t.placed) {
        // 盡力而為：搬不回來只少一份可沿用的下載，不讓整個還原失敗
        try {
          const dest = downloadPath(j.id, pl.name);
          if (exists(dest)) continue;
          const src = bases.map((b) => (pl.sub ? path.join(b, ...pl.sub.split('/')) : b)).find(isFile);
          if (!src) continue;
          fs.mkdirSync(P.downloads, { recursive: true });
          fs.renameSync(src, dest);
        } catch (e) {
          warn(`id=${j.id} event=restore-download-failed${e && typeof e.code === 'string' ? ` errno=${e.code}` : ''}`);
        }
      }
    }
  }

  // ---- 安裝 ----
  async function runInstall(jb) {
    const id = jb.id;
    const def = DEFS[id];
    const m = entry(id);
    // pip 元件：venv 裡已經有、但版本和鎖定檔不同的套件 → 什麼都不下載、不裝就失敗（交易紀錄還沒寫，不用還原）
    if (def.kind === 'pip') checkPins(id, await pipList());
    checkpoint();
    await setPhase('download');
    fs.mkdirSync(P.downloads, { recursive: true });
    const files = await downloadAll(id, m.files);
    if (def.kind === 'pip') {
      checkpoint();
      await setPhase('pip-download');
      await pipDownload(id, m, downloadMeter([id]));
    }
    checkpoint();
    if (def.kind === 'python') await installPython(m, files);
    else if (def.kind === 'pip') {
      await pipInstall(id, m);
      if (def.model) { checkpoint(); await placeModel(id, m, files); }
    } else if (def.kind === 'models') await placeModel(id, m, files);
    else if (def.kind === 'zip') await extractZips(m, files);
    else if (def.kind === 'haas') await installHaas(m, files);
    else await placeFile(id, files[m.files[0].name]);
    checkpoint();
    await setPhase('selftest');
    if (!(await installSelftest(id, m))) throw new ComponentError('COMPONENT_SELFTEST_FAILED');
    checkpoint();
    J.commit = buildRecord(id, m);
    job.committed = true; // 從這裡起不能取消（cancel() 回 COMPONENT_NOT_CANCELLABLE）
    await setPhase('committing');
    commitInstall(id, J.commit, J);
    await setPhase('cleanup');
    cleanupAfter(J);
    // 本機翻譯：已經提交（是「已安裝」）之後才暖機；暖機的取消、伺服器關閉只收掉暖機行程，不動已裝好的元件。
    // 暖機行程收不掉 → 交易紀錄（含行程的 pid）留著、工作以「待收尾」結束（leftover），下一個工作或下次啟動時收掉
    if (WARMUP_IDS.has(id) && (await warmup(id)) === 'left-running') {
      leftover = { ...J };
      warn(`id=${id} event=warmup-child-left-running`);
      return;
    }
    removeJobFile();
  }

  function progressMeter(unit, read) {
    let best = 0;
    let unknown = false;
    return () => {
      try {
        const p = read();
        best = Math.max(best, p.done);
        unknown = unknown || p.total === null;
        job.progress = { done: best, total: unknown ? null : p.total, unit };
      } catch { job.progress = null; }
    };
  }
  const downloadMeter = (ids) => progressMeter('bytes', () => pipDownloadProgress(ids.map((id) => ({
    wheels: lockWheels[id], dirs: [downloadPath(id, 'wheels'), downloadPath(id, 'piptmp')],
  }))));
  const installMeter = (ids, py) => progressMeter('packages', () => pipInstallProgress(
    ids.flatMap((id) => requirements[id]), fs.readdirSync(path.join(path.dirname(path.dirname(py)), 'Lib', 'site-packages'))));

  // wheels 資料夾沿用上次失敗留下的（pip 對已經在 -d 裡的檔會先驗雜湊，相符才沿用）。
  // pip 下載大檔時先寫到暫存資料夾、整個檔下載完才搬進 -d，所以暫存資料夾指到 downloads\ 底下，兩邊的大小都算進度
  async function pipDownload(id, m, onTick, py = P.venvPython) {
    const wheels = downloadPath(id, 'wheels');
    const tmp = downloadPath(id, 'piptmp');
    fs.mkdirSync(wheels, { recursive: true });
    rm(tmp);
    fs.mkdirSync(tmp, { recursive: true });
    onTick();
    const req = path.join(requirementsDir, m.requirements);
    // 不在 PyPI 的 wheel（漫畫的 CUDA 版 torch）：另加一個寫死在 DEFS 的索引；每個套件的雜湊照樣由鎖定檔釘住（--require-hashes）
    const extraIndex = DEFS[id].pipExtraIndex ? ['--extra-index-url', DEFS[id].pipExtraIndex] : [];
    let r;
    try {
      r = await runTool(py, pipArgs(['download', '--no-cache-dir', '--require-hashes', '--only-binary=:all:', '--no-deps', ...extraIndex, '-r', req, '-d', wheels]), {
        idleMs: L.pipDownloadIdleMs, probe: () => dirSize(wheels) + dirSize(tmp), onTick, env: { TEMP: tmp, TMP: tmp, TMPDIR: tmp },
        signal: job.ctl.signal, onChild: recordChild,
      });
    } finally {
      try { rm(tmp); } catch { /* 下次開始工作時再清 */ }
    }
    if (!ok(r)) throw toolError(r, 'COMPONENT_PIP_FAILED');
    onTick();
  }

  // 還原只會解除安裝「新增」的套件、不會把換掉的版本換回來，所以安裝絕不能替換既有套件的版本：
  // venv 裡已經有、版本和這個元件鎖定檔不同的套件（不管是哪個元件裝的、還是本來就在）→ COMPONENT_PIN_CONFLICT
  function checkPins(id, installed) {
    const have = new Map(installed.map((p) => [normName(p.name), p.version]));
    const conflict = (requirements[id] || []).find((p) => have.has(p.name) && !sameVersion(have.get(p.name), p.version));
    if (conflict) throw new ComponentError('COMPONENT_PIN_CONFLICT', conflict.name);
  }

  async function pipInstallWheels(id, m, onTick, py = P.venvPython) {
    onTick();
    const req = path.join(requirementsDir, m.requirements);
    // --no-cache-dir：--isolated 不會關掉 pip 的 HTTP 快取（不關的話每次都在使用者的 %LOCALAPPDATA%\pip\Cache 多留一份）
    const r = await runTool(py, pipArgs(['install', '--no-index', '--no-cache-dir', '--find-links', downloadPath(id, 'wheels'), '--require-hashes', '--no-deps', '-r', req]),
      { timeoutMs: L.pipInstallMs, onTick, onChild: recordChild });
    if (!ok(r)) throw toolError(r, 'COMPONENT_PIP_FAILED');
    onTick();
  }

  async function pipInstall(id, m) {
    // 安裝前的套件清單先寫進紀錄，才開始改環境（中斷時復原照它解除安裝新增的套件）
    J.pipBefore = await pipList();
    checkPins(id, J.pipBefore); // 下載前檢查過；venv 在工作期間被鎖住，這裡只是保險（擋下時還沒改環境，還原不會動任何套件）
    await setPhase('pip-install');
    await pipInstallWheels(id, m, installMeter([id], P.venvPython));
    const after = await pipList();
    const before = new Set(J.pipBefore.map((p) => p.name));
    const prev = state.components[id] && Array.isArray(state.components[id].packages) ? state.components[id].packages : [];
    const added = after.filter((p) => !before.has(p.name));
    const merged = new Map(prev.map((p) => [normName(p.name), { name: normName(p.name), version: String(p.version || '') }]));
    for (const p of added) merged.set(p.name, p);
    J.added = [...merged.values()];
    persist();
  }

  // 官方 Python 的 NuGet 套件（zip 格式）：只取 tools/ 底下解到 python\（先解到 python.new、全部成功才換上），
  // 再用它建 whisper-venv。不跑安裝程式、不寫登錄檔，同一個次版本的使用者自己的 Python 完全不受影響；移除＝刪資料夾
  async function unpackPython(m, files, t) {
    await extractArchives([files[m.files[0].name]], abs(t.tmp), { prefix: PYTHON_PKG_PREFIX });
    if (!isFile(path.join(abs(t.tmp), win ? 'python.exe' : path.join('bin', 'python3')))) throw new ComponentError('COMPONENT_BAD_ARCHIVE', 'no-python');
  }
  async function createVenv(dir) {
    const r = await runTool(P.pythonExe, ['-I', '-m', 'venv', dir], { timeoutMs: L.venvMs, onChild: recordChild });
    if (!ok(r) || !isFile(venvPythonOf(dir))) throw toolError(r.kind === 'exit' && r.code === 0 ? { kind: 'exit', code: 'no-venv' } : r, 'COMPONENT_VENV_FAILED');
  }
  const venvPythonOf = (dir) => path.join(dir, path.relative(P.venv, P.venvPython));
  async function installPython(m, files) {
    const t = addTarget(P.pythonDir, 'dir');
    J.python = { venvCreated: false };
    persist();
    await setPhase('python-install');
    await unpackPython(m, files, t);
    await setPhase('swap');
    swapIn(t);
    checkpoint();
    // 非空的 whisper-venv 只有在有紀錄（修復）時才可能在；空的資料夾算「這次建的」（和佔用檢查一致），還原時整個拿掉
    if (foreignTarget('python-env', P.venv)) throw new ComponentError('COMPONENT_BLOCKED', 'target-exists');
    J.python.venvCreated = !nonEmptyDir(P.venv);
    await setPhase('venv');
    await createVenv(P.venv);
  }

  // 模型檔放進這個元件自己的模型資料夾（asr：models\whisper\large-v3-turbo；漫畫：models\manga-local、models\manga-ocr-vl）：
  // 先全部搬進暫存資料夾（target 可含子資料夾）、寫認領記號 installed.json（{ model: 記號, files: [{ path, size }] }），再整個換上
  async function placeModel(id, m, files) {
    const spec = MANAGED_MODELS[id];
    const t = addTarget(P.modelDirs[id], 'dir');
    t.placed = m.files.map((f) => ({ name: f.name, sub: f.target }));
    persist();
    await setPhase('place');
    const nw = abs(t.tmp);
    rm(nw);
    fs.mkdirSync(nw, { recursive: true });
    const list = [];
    for (const f of m.files) {
      const dest = path.join(nw, ...f.target.split('/'));
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.renameSync(files[f.name], dest);
      list.push({ path: f.target, size: f.size });
    }
    fs.writeFileSync(path.join(nw, 'installed.json'), JSON.stringify({ model: spec.marker, files: list }, null, 2));
    await setPhase('swap');
    swapIn(t);
  }

  async function tarList(zip) {
    const r = await runTool(tarCommand, ['-tf', zip], { timeoutMs: L.tarMs, maxOutput: 16 * 1024 * 1024 });
    if (!ok(r)) throw toolError(r, 'COMPONENT_BAD_ARCHIVE');
    return r.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  }

  // 把幾個 zip 解到 nw（先刪掉舊的 nw）。prefix（例如 'tools/'）：只取 zip 裡這個資料夾底下的東西、去掉這一層。
  // 先全部列一次：任何一個壓縮檔有逃逸的路徑（或沒有 prefix 底下的東西）就整個拒絕，還沒解任何東西；解完有連結也拒絕
  async function extractArchives(zips, nw, { prefix } = {}) {
    rm(nw);
    const strip = prefix ? prefix.split('/').filter(Boolean).length : 0;
    for (const zip of zips) {
      const entries = await tarList(zip);
      if (!entries.length || entries.some(badArchiveEntry)) throw new ComponentError('COMPONENT_BAD_ARCHIVE', 'entry');
      if (prefix && !entries.some((e) => e.replace(/\\/g, '/').startsWith(prefix) && e.length > prefix.length)) throw new ComponentError('COMPONENT_BAD_ARCHIVE', 'prefix');
    }
    fs.mkdirSync(nw, { recursive: true });
    for (const zip of zips) {
      const args = ['-xf', zip, '-C', nw, ...(prefix ? ['--strip-components', String(strip), prefix] : [])];
      const r = await runTool(tarCommand, args, { timeoutMs: L.tarMs, onChild: recordChild });
      if (!ok(r)) throw toolError(r, 'COMPONENT_EXTRACT_FAILED');
    }
    if (hasLink(nw)) throw new ComponentError('COMPONENT_BAD_ARCHIVE', 'link');
  }

  async function extractZips(m, files) {
    const t = addTarget(P.llamaDir, 'dir');
    await setPhase('extract');
    await extractArchives(m.files.map((f) => files[f.name]), abs(t.tmp));
    await setPhase('swap');
    swapIn(t);
  }

  // Haas-ja：zip 解到 speech 暫存資料夾底下的 _x，找出 speech.exe＋speech.dll（根目錄或唯一一層子資料夾），只搬這兩個到暫存資料夾、
  // 刪掉 _x；GGUF 放到模型檔的暫存名。兩個目標都準備好才依序換上（失敗時 rollback 依 targets 換回原樣）
  async function installHaas(m, files) {
    const zip = m.files.find((f) => /\.zip$/i.test(f.name));
    const gguf = m.files.find((f) => /\.gguf$/i.test(f.name));
    const tDir = addTarget(P.haasDir, 'dir');
    const tModel = addTarget(P.haasModel, 'file');
    tModel.placed = [{ name: gguf.name, sub: '' }];
    persist();
    await setPhase('extract');
    const nw = abs(tDir.tmp);
    rm(nw);
    const x = path.join(nw, '_x');
    await extractArchives([files[zip.name]], x);
    const has = (d) => HAAS_SPEECH_FILES.every((n) => isFile(path.join(d, n)));
    let src = has(x) ? x : null;
    if (!src) {
      const subs = fs.readdirSync(x, { withFileTypes: true });
      if (subs.length === 1 && subs[0].isDirectory() && has(path.join(x, subs[0].name))) src = path.join(x, subs[0].name);
    }
    if (!src) throw new ComponentError('COMPONENT_BAD_ARCHIVE', 'no-speech');
    for (const n of HAAS_SPEECH_FILES) fs.renameSync(path.join(src, n), path.join(nw, n));
    rm(x);
    checkpoint();
    await setPhase('place');
    fs.mkdirSync(path.dirname(P.haasModel), { recursive: true });
    rm(abs(tModel.tmp));
    fs.renameSync(files[gguf.name], abs(tModel.tmp));
    await setPhase('swap');
    swapIn(tDir);
    swapIn(tModel);
  }

  async function placeFile(id, downloaded) {
    const target = P.plamoFile(DEFS[id].size);
    const t = addTarget(target, 'file');
    t.placed = [{ name: entry(id).files[0].name, sub: '' }];
    persist();
    await setPhase('place');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    rm(abs(t.tmp));
    fs.renameSync(downloaded, abs(t.tmp));
    await setPhase('swap');
    swapIn(t);
  }

  async function installSelftest(id, m) {
    switch (id) {
      case 'python-env': return (await runSelftest('python-env')) && pyvenvHomeOk();
      case 'image-render': return runSelftest('image-render');
      // 套件 import 得到＋模型資料夾「worker 會用」：用 live-whisper.js 決定 --model-dir 的同一個函式，
      // 以預設設定（Whisper、large-v3-turbo）問它會不會帶這個資料夾（只檢查 import 與檔案大小會漏掉「裝了卻用不到」）
      case 'asr': return (await runSelftest('asr'))
        && managedModelDirFor({ live: { asrEngine: 'whisper', whisperModel: WHISPER_MODEL } }, rootDir) === P.modelDir;
      case 'llama-server': return runSelftest('llama-server');
      case 'haas-ja': return (await runSelftest('haas-ja')) && fileSize(P.haasModel) === m.files.find((f) => /\.gguf$/i.test(f.name)).size;
      // 漫畫：模型資料夾完整（和 worker 判斷能不能用的是同一個函式）＋真的 import torch／torchvision／transformers（狀態查詢只做輕量檢查）
      case 'manga-local': return modelComplete('manga-local') && (await runSelftest('manga-local')) && runHeavySelftest('manga-local');
      case 'manga-ocr-vl': return modelComplete('manga-ocr-vl');
      default: return fileSize(P.plamoFile(DEFS[id].size)) === m.files[0].size;
    }
  }

  function takeoverRestores(j) {
    const r = j.takeover && j.takeover.restores;
    return TAKEOVER_RESTORES.filter((id) => Array.isArray(r) && r.includes(id));
  }
  function takeoverDirs(j) {
    const t = j.takeover;
    const m = KEPT_ENV_RE.exec(typeof t.kept === 'string' ? t.kept : '');
    if (!m || m[1] !== j.tag || t.temp !== `whisper-venv.imt-new-${j.tag}`) throw new ComponentError('RECOVERY_INCOMPLETE', 'takeover-path');
    return { fresh: path.join(rootDir, t.temp), kept: path.join(rootDir, t.kept) };
  }
  const isNewEnv = (j, dir) => typeof j.takeover.newId === 'string' && dirId(dir) === j.takeover.newId;
  function takeoverHoldsLock(j) {
    if (COMMITTED_PHASES.has(j.phase) && isPlainObject(j.commit)) return false;
    try { return exists(takeoverDirs(j).kept) || !nonEmptyDir(P.venv) || isNewEnv(j, P.venv); } catch { return true; }
  }
  async function renameDir(from, to) {
    const end = Date.now() + L.renameRetryMs;
    for (;;) {
      try { fs.renameSync(from, to); return; } catch (e) {
        if (!['EPERM', 'EBUSY', 'EACCES'].includes(e && e.code) || Date.now() >= end) throw e;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  const onRestore = (step) => { if (typeof testHooks.onRestore === 'function') testHooks.onRestore(step); };

  async function restoreOldEnv(j) {
    const { fresh, kept } = takeoverDirs(j);
    if (exists(kept)) {
      if (exists(P.venv)) {
        if (exists(fresh) || !isNewEnv(j, P.venv)) throw new ComponentError('RECOVERY_INCOMPLETE', 'takeover-unexpected');
        await renameDir(P.venv, fresh);
        onRestore('new-aside');
      }
      await renameDir(kept, P.venv);
      onRestore('old-back');
    }
    if (!nonEmptyDir(P.venv) || isNewEnv(j, P.venv)) throw new ComponentError('RECOVERY_INCOMPLETE', 'takeover-old-missing');
    return fresh;
  }
  async function rollbackTakeover(j, { keepDownloads = false } = {}) {
    const fresh = await restoreOldEnv(j);
    await fs.promises.rm(fresh, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    onRestore('new-removed');
    for (const t of j.targets || []) revertTarget(t);
    onRestore('python-removed');
    for (const id of [TAKEOVER_ID, ...TAKEOVER_RESTORES]) (keepDownloads ? clearPartialDownloads : clearDownloads)(id);
  }
  async function resumeTakeover(jb) {
    maintenance.release(jb.resources);
    jb.resources = [];
    selfCache.clear();
    if (state.components[TAKEOVER_ID]) return false;
    checkpoint();
    jb.snapshot = null;
    const f = await gatherFacts();
    jb.snapshot = snapshotOf(f);
    job = null;
    let t;
    try { t = takeoverInfo(f); } finally { job = jb; }
    if (!t || !t.available) throw new ComponentError('COMPONENT_BLOCKED', t ? t.blockers.join(',') : 'takeover');
    jb.restores = t.restores;
    return true;
  }

  function currentWhisperModel() {
    let cfg = {};
    try { cfg = getConfig() || {}; } catch { cfg = {}; }
    const m = isPlainObject(cfg.live) ? cfg.live.whisperModel : null;
    return typeof m === 'string' && NAME_RE.test(m) ? m : WHISPER_MODEL;
  }
  async function locateModel(py, model) {
    const r = await runTool(py, ['-I', '-B', '-c', MODEL_PROBE, model], { timeoutMs: L.selftestMs, env: { HF_HUB_OFFLINE: '1', HF_HUB_DISABLE_TELEMETRY: '1' } });
    if (!ok(r)) throw toolError(r, 'COMPONENT_SELFTEST_FAILED');
    let found;
    try { found = JSON.parse(r.stdout.trim().split(/\r?\n/).pop()).path; } catch { throw new ComponentError('COMPONENT_SELFTEST_FAILED', 'model-probe'); }
    return typeof found === 'string' && whisperFilesPresent(model, found) ? found : null;
  }
  async function takeoverSelftest(dir, restores, model) {
    const py = venvPythonOf(dir);
    for (const id of [TAKEOVER_ID, ...restores]) {
      if (!(await runSelftest(id, py))) throw new ComponentError('COMPONENT_SELFTEST_FAILED', id);
    }
    if (!pyvenvHomeOk(dir)) throw new ComponentError('COMPONENT_SELFTEST_FAILED', 'home');
    if (model && (await locateModel(py, model.name)) !== model.path) throw new ComponentError('COMPONENT_SELFTEST_FAILED', 'model');
  }
  async function modelOfOldEnv(restores, usable) {
    const name = currentWhisperModel();
    if (!usable || !restores.includes('asr') || managedModelDirFor({ live: { asrEngine: 'whisper', whisperModel: name } }, rootDir)) return null;
    const found = await locateModel(P.venvPython, name);
    return found ? { name, path: found } : null;
  }

  async function waitForVenv(jb) {
    for (;;) {
      checkpoint();
      if (maintenance.acquire(['venv'], jb.id)) {
        let inUse = false;
        try { inUse = typeof hooks.inUse === 'function' && Boolean(hooks.inUse('venv')); } catch { inUse = true; }
        if (!inUse) { jb.resources = ['venv']; return; }
        maintenance.release(['venv'], { silent: true });
      }
      await new Promise((resolve) => {
        const { signal } = jb.ctl;
        const done = () => { clearTimeout(timer); signal.removeEventListener('abort', done); resolve(); };
        const timer = setTimeout(done, L.takeoverPollMs);
        signal.addEventListener('abort', done, { once: true });
        if (signal.aborted) done();
      });
    }
  }

  async function runTakeover(jb) {
    const id = jb.id;
    const { restores } = jb;
    const m = entry(id);
    const day = new Date(now());
    const ymd = `${day.getFullYear()}${String(day.getMonth() + 1).padStart(2, '0')}${String(day.getDate()).padStart(2, '0')}`;
    checkpoint();
    pruneDownloads([id, ...TAKEOVER_RESTORES]);
    J.takeover = { restores, temp: `whisper-venv.imt-new-${J.tag}`, kept: `whisper-venv.old-${ymd}-${J.tag}`, snapshot: jb.snapshot };
    const { fresh, kept } = takeoverDirs(J);
    const py = venvPythonOf(fresh);
    await setPhase('download');
    fs.mkdirSync(P.downloads, { recursive: true });
    const files = await downloadAll(id, m.files);
    checkpoint();
    const t = addTarget(P.pythonDir, 'dir');
    await setPhase('python-install');
    await unpackPython(m, files, t);
    checkpoint();
    if (foreignTarget(id, P.pythonDir)) throw new ComponentError('COMPONENT_BLOCKED', 'target-exists');
    swapIn(t);
    await setPhase('venv');
    await createVenv(fresh);
    J.takeover.newId = dirId(fresh);
    persist();
    checkpoint();
    await setPhase('pip-download');
    const downloaded = downloadMeter(restores);
    for (const r of restores) { checkpoint(); await pipDownload(r, entry(r), downloaded, py); }
    checkpoint();
    await setPhase('pip-install');
    const added = {};
    const installed = installMeter(restores, py);
    let before = await pipList(py);
    for (const r of restores) {
      checkpoint();
      await pipInstallWheels(r, entry(r), installed, py);
      const after = await pipList(py);
      const had = new Set(before.map((p) => p.name));
      added[r] = after.filter((p) => !had.has(p.name));
      before = after;
    }
    checkpoint();
    await setPhase('selftest');
    const model = await modelOfOldEnv(restores, await runSelftest(id));
    await takeoverSelftest(fresh, restores, model);
    checkpoint();
    await setPhase('waiting');
    await waitForVenv(jb);
    await setPhase('swap');
    await stopIdle(jb.resources);
    await Promise.all(selfInflight.values());
    checkpoint();
    if (exists(kept)) throw new ComponentError('COMPONENT_BLOCKED', 'target-exists');
    await renameDir(P.venv, kept);
    if (typeof testHooks.afterOldRenamed === 'function') testHooks.afterOldRenamed(rel(P.venv));
    await renameDir(fresh, P.venv);
    if (typeof testHooks.afterNewPlaced === 'function') testHooks.afterNewPlaced(rel(P.venv));
    await takeoverSelftest(P.venv, restores, model);
    checkpoint();
    J.commit = takeoverRecords(restores, added, path.basename(kept));
    job.committed = true;
    await setPhase('committing');
    commitTakeover(J);
    await setPhase('cleanup');
    cleanupTakeover(J);
    removeJobFile();
  }
  function takeoverRecords(restores, added, kept) {
    const installedAt = new Date(now()).toISOString();
    const out = { [TAKEOVER_ID]: { version: entry(TAKEOVER_ID).version, installedAt, keptOldEnv: kept } };
    for (const r of restores) out[r] = { version: entry(r).version, installedAt, packages: added[r] };
    if (out.asr && !modelComplete()) out.asr.modelExternal = true;
    return out;
  }
  function commitTakeover(j) {
    const prev = state;
    state = { ...state, components: { ...state.components } };
    dropVenvRecords();
    for (const id of [TAKEOVER_ID, ...TAKEOVER_RESTORES]) if (isPlainObject(j.commit[id])) state.components[id] = j.commit[id];
    try { writeState(); } catch (e) { state = prev; throw e; }
  }
  function cleanupTakeover(j) {
    for (const id of [TAKEOVER_ID, ...TAKEOVER_RESTORES]) cleanupAfter({ ...j, id });
  }

  // ---- 本機翻譯的暖機 ----
  // 受管位置同時有 llama-server.exe 和模型才做（PLaMo 模型的安裝用剛裝的那個；llama-server 的安裝用設定選的大小，沒有就用另一個）。
  // 命令列和產品相同（live-plamo.js 的 defaultServerCommand，格數照設定），只是執行檔與模型指到受管位置。
  // 等 /health 200 → 送一次短的 /completion → 結束行程。在提交之後才做：結果只寫一行紀錄，不影響已裝好的元件
  function warmupModelSize(id) {
    if (DEFS[id].size) return isFile(P.plamoFile(DEFS[id].size)) ? DEFS[id].size : null;
    let cfg = {};
    try { cfg = getConfig() || {}; } catch { cfg = {}; }
    const want = plamoSizeOf(cfg);
    return [want, ...Object.keys(PLAMO_MODEL_FILES).filter((s) => s !== want)].find((s) => isFile(P.plamoFile(s))) || null;
  }

  // 回 'done'｜'left-running'（行程在收尾期限內沒結束：行程紀錄保留在交易紀錄裡）。不丟錯：結果（含取消）只寫一行紀錄
  async function warmup(id) {
    // 只有一邊（只有 llama-server.exe 或只有模型）→ 不暖機
    const size = isFile(P.llamaExe) ? warmupModelSize(id) : null;
    if (!size) { info(`id=${id} event=component-warmup skipped=true`); return 'done'; }
    const t0 = Date.now();
    const result = (fields) => info(`id=${id} component-warmup ${fields} ms=${Date.now() - t0}`);
    // 已提交：顯示的階段沿用 selftest（工作仍在進行），交易紀錄記 warmup（中斷後的復原只收掉行程、不還原）
    enterPhase(job, 'selftest');
    J.phase = 'warmup';
    persist();
    if (typeof testHooks.onPhase === 'function') await testHooks.onPhase('warmup', { id: job.id, action: job.action });
    // 暖機期間收到取消（或伺服器關閉）：立刻停暖機（cancel() 看 job.warmingUp 決定要不要中止）；之前就記下的取消＝不暖機
    job.warmingUp = true;
    const signal = job.ctl.signal;
    const cancelled = () => signal.aborted || job.cancelRequested;
    if (cancelled()) { job.warmingUp = false; result('ok=false reason=cancelled'); return 'done'; }
    let marker = null;
    if (typeof childMarker === 'function') {
      marker = childMarker();
      // 沒有實例 marker：啟動的 llama-server 之後認不出來、清不掉，不啟動（和產品的規則相同）
      if (!marker) { job.warmingUp = false; result('ok=false reason=no-instance'); return 'done'; }
    }
    let cfg = {};
    try { cfg = getConfig() || {}; } catch { cfg = {}; }
    const lv = isPlainObject(cfg.live) ? cfg.live : {};
    let child = null;
    let spawnedAt = 0;
    let exited = false;
    let exitedP = null;
    let outcome = 'ok=false reason=unknown';
    try {
      let port;
      try { port = await freePort(); } catch { port = 0; }
      if (cancelled()) { outcome = 'ok=false reason=cancelled'; return 'done'; }
      if (!port) { outcome = 'ok=false reason=no-port'; return 'done'; }
      const cmd = defaultServerCommand({ ...cfg, live: { ...lv, plamoServerPath: P.llamaExe, plamoModelPath: P.plamoFile(size) } }, port);
      const args = [...cmd.args, ...(marker ? ['--alias', marker] : [])];
      try {
        spawnedAt = Date.now();
        child = spawnFn(cmd.command, args, {
          cwd: workDir(), env: claude.childEnv(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: !win, shell: false,
        });
      } catch { child = null; outcome = 'ok=false reason=spawn'; return 'done'; }
      exitedP = new Promise((r) => {
        child.once('close', () => { exited = true; r(); });
        child.once('error', () => { if (!child.pid) { exited = true; r(); } });
      });
      if (child.stdout) child.stdout.on('data', () => { /* 讀掉丟棄 */ });
      if (child.stderr) child.stderr.on('data', () => { /* 讀掉丟棄：llama-server 的 log 很多，不讀會塞住管線 */ });
      if (child.pid) recordChild({ pid: child.pid, startedAt: now() });
      const sleep = (ms) => new Promise((r) => {
        const tm = setTimeout(done, ms);
        function done() { signal.removeEventListener('abort', done); clearTimeout(tm); r(); }
        signal.addEventListener('abort', done, { once: true });
      });
      // 等 /health 200
      const healthEnd = Date.now() + L.warmupHealthMs;
      let healthy = false;
      for (;;) {
        if (cancelled()) { outcome = 'ok=false reason=cancelled'; break; }
        if (exited) { outcome = 'ok=false reason=exited'; break; }
        if (Date.now() >= healthEnd) { outcome = 'ok=false reason=health-timeout'; break; }
        try {
          const r = await warmupHttp({ port, method: 'GET', pathname: '/health', timeoutMs: Math.min(L.warmupHealthRequestMs, L.warmupHealthMs), signal });
          if (r && r.status === 200) { healthy = true; break; }
        } catch { /* 還在載入：再等 */ }
        await sleep(L.warmupPollMs);
      }
      if (healthy) {
        const loadMs = Date.now() - t0;
        const t1 = Date.now();
        let r = null;
        let why = null;
        try {
          r = await warmupHttp({
            port, method: 'POST', pathname: '/completion', timeoutMs: L.warmupInferMs, signal,
            body: { prompt: buildPlamoPrompt({ text: WARMUP_TEXT, lang: WARMUP_LANG }), temperature: 0, n_predict: 16, stop: PLAMO_STOP, cache_prompt: false },
          });
        } catch (e) {
          why = e && e.code === 'TIMEOUT' ? 'infer-timeout' : 'infer-error';
        }
        const inferMs = Date.now() - t1;
        if (cancelled()) why = 'cancelled';
        else if (!why && !(r && r.status === 200)) why = `infer-status-${r ? r.status : 'none'}`;
        outcome = why ? `ok=false reason=${why} loadMs=${loadMs} inferMs=${inferMs}` : `ok=true loadMs=${loadMs} inferMs=${inferMs}`;
      }
      return 'done';
    } finally {
      job.warmingUp = false;
      // 暖機行程一律收掉（成功、失敗、取消都一樣），等它真的結束（有上限）才往下走。
      // 期限內沒結束：行程紀錄留在交易紀錄裡（之後由 settleChild 收），不當成乾淨結束
      let left = false;
      if (child && !exited) {
        Promise.resolve().then(() => killTreeFn(child, { log, spawnedAt })).catch(() => { /* killTree 自己記警告 */ });
        let tm;
        await Promise.race([exitedP, new Promise((r) => { tm = setTimeout(r, L.warmupKillWaitMs); })]);
        clearTimeout(tm);
        left = !exited;
      }
      if (child && !left) recordChild(null);
      result(left ? `${outcome} left-running=true` : outcome);
      if (left) return 'left-running'; // eslint-disable-line no-unsafe-finally
    }
  }

  function buildRecord(id, m) {
    const r = { version: m.version, installedAt: new Date(now()).toISOString() };
    if (DEFS[id].kind === 'pip') r.packages = J.added || [];
    if (id === TAKEOVER_ID && keptOldEnv()) r.keptOldEnv = keptOldEnv();
    if (DEFS[id].kind === 'file') r.size = m.files[0].size;
    if (DEFS[id].kind === 'haas') r.size = m.files.find((f) => /\.gguf$/i.test(f.name)).size; // 模型檔的大小（狀態判斷比對用）
    return r;
  }

  function dropVenvRecords() {
    const stale = [...DEPENDENTS['python-env']];
    for (let i = 0; i < stale.length; i++) {
      for (const d of DEPENDENTS[stale[i]] || []) if (!stale.includes(d)) stale.push(d);
    }
    for (const k of stale) delete state.components[k];
  }
  function commitInstall(id, record, j) {
    state.components[id] = record;
    // 新建的 venv 是空的：舊的套件紀錄（venv 被刪掉後留下的）作廢，連同相依的相依（manga-local → manga-ocr-vl：
    // 它只有模型檔，但依賴的元件沒了；資料夾有自己的認領記號，之後可以重裝）
    if (id === 'python-env' && j && j.python && j.python.venvCreated) dropVenvRecords();
    writeState();
  }

  function cleanupAfter(j) {
    for (const t of j.targets || []) { rm(abs(t.bak)); rm(abs(t.tmp)); } // 只刪紀錄裡記下、這次自己建立的暫存與備份
    clearDownloads(j.id);
  }

  // ---- 還原（安裝失敗、取消、啟動時的復原共用）----
  // keepDownloads：失敗（不是取消）時驗過的下載與 wheels 留著給下次重試
  async function rollback(j, { keepDownloads = false } = {}) {
    const fails = [];
    const step = async (name, fn) => {
      try { await fn(); } catch (e) { if (e === CRASH) throw e; fails.push(name); }
    };
    await step('downloads', () => (keepDownloads ? clearPartialDownloads(j.id) : clearDownloads(j.id)));
    if (Array.isArray(j.pipBefore)) await step('pip', () => revertPip(j));
    if (j.python) await step('python', () => revertPython(j));
    if (keepDownloads) restorePlaced(j);
    for (const t of j.targets || []) await step('target', () => revertTarget(t));
    if (fails.length) throw new ComponentError('RECOVERY_INCOMPLETE', fails.join(','));
  }

  // 解除安裝「現在有、安裝前沒有、也沒記在其他元件名下」的套件
  async function revertPip(j) {
    if (!isFile(P.venvPython)) return;
    const before = new Set(j.pipBefore.map((p) => normName(p.name)));
    const others = packagesOfOthers(j.id);
    const nowList = await pipList();
    const extra = nowList.map((p) => p.name).filter((n) => !before.has(n) && !others.has(n));
    await pipUninstall(extra);
    const left = (await pipList()).map((p) => p.name).filter((n) => extra.includes(n));
    if (left.length) throw new ComponentError('COMPONENT_PIP_FAILED', 'left');
  }

  // python\ 由 targets 還原（換上前的樣子）；這次新建的 venv 刪掉
  async function revertPython(j) {
    if (j.python.venvCreated) rm(P.venv);
  }

  // ---- 移除 ----
  async function runRemove(jb) {
    const id = jb.id;
    const def = DEFS[id];
    const rec = state.components[id] || {};
    const plan = { kind: def.kind };
    if (rec.modelExternal === true) plan.modelExternal = true;
    if (def.kind === 'pip') {
      // 只移除這個元件獨有、而且其他已安裝元件的紀錄與鎖定檔裡都沒有的套件。
      // 因為別的已安裝元件的鎖定檔要它而留下、卻沒記在任何人名下的套件 → 擁有權轉給那個元件（之後移除它時才會一起拿掉）
      const others = packagesOfOthers(id);
      const locked = lockedByOthers(id);
      const mine = (Array.isArray(rec.packages) ? rec.packages : []).filter((p) => p && typeof p.name === 'string')
        .map((p) => ({ name: normName(p.name), version: String(p.version || '') }));
      plan.packages = mine.map((p) => p.name).filter((n) => !others.has(n) && !locked.has(n));
      plan.transfer = {};
      for (const p of mine) {
        if (others.has(p.name) || !locked.has(p.name)) continue;
        const heir = Object.keys(state.components).find((o) => o !== id && (requirements[o] || []).some((x) => x.name === p.name));
        if (heir) (plan.transfer[heir] = plan.transfer[heir] || []).push(p);
      }
    }
    J.remove = plan;
    await setPhase('removing');
    await doRemove(J);
    await setPhase('committing');
    commitRemove(J);
    removeJobFile();
  }

  // 刪紀錄（＋把留下的共用套件記到接手的元件名下）並寫入 state.json；中斷後的復原也走這裡（冪等）
  function commitRemove(j) {
    const transfer = j.remove && isPlainObject(j.remove.transfer) ? j.remove.transfer : {};
    for (const [heir, pkgs] of Object.entries(transfer)) {
      const r = state.components[heir];
      if (!r || !Array.isArray(pkgs)) continue;
      const list = Array.isArray(r.packages) ? r.packages : [];
      const have = new Set(list.map((p) => normName(p.name)));
      r.packages = [...list, ...pkgs.filter((p) => p && typeof p.name === 'string' && !have.has(normName(p.name)))];
    }
    delete state.components[j.id];
    writeState();
  }

  // 先改名成這次工作專用的名稱再刪（中斷後重跑照同一個名稱收尾；不會撞到使用者自己的 <目標>.old）
  function removeTarget(a) {
    const b = abs(rel(`${a}.imt-old-${J.tag}`));
    if (exists(a)) fs.renameSync(a, b);
    rm(b);
  }

  // 冪等：中斷後重跑會把剩下的做完。上次失敗留下的下載也一起清掉
  async function doRemove(j) {
    const plan = j.remove || {};
    clearDownloads(j.id);
    switch (DEFS[j.id].kind) {
      case 'python':
        removeTarget(P.venv);
        removeTarget(P.pythonDir);
        break;
      case 'pip':
        if (isFile(P.venvPython) && Array.isArray(plan.packages) && plan.packages.length) {
          const present = new Set((await pipList()).map((p) => p.name));
          await pipUninstall(plan.packages.filter((n) => present.has(n)));
        }
        if (DEFS[j.id].model && plan.modelExternal !== true) removeTarget(P.modelDirs[j.id]);
        break;
      case 'models':
        removeTarget(P.modelDirs[j.id]); // 只刪自己的模型資料夾
        break;
      case 'zip':
        removeTarget(P.llamaDir);
        break;
      case 'haas':
        removeTarget(P.haasDir);
        removeTarget(P.haasModel);
        break;
      default:
        removeTarget(P.plamoFile(DEFS[j.id].size));
    }
  }

  // ---- 復原 ----
  async function processAlive(c) {
    if (!c || !Number.isInteger(c.pid)) return false;
    const list = listProcesses || require('./instance').defaultListProcesses;
    if (typeof list !== 'function') {
      try { process.kill(c.pid, 0); return true; } catch { return false; }
    }
    let procs;
    try { procs = await list(); } catch { return true; } // 列不出來：當成還活著（等、再結束），不冒險
    const p = procs.find((x) => x.pid === c.pid);
    if (!p) return false;
    if (!Number.isFinite(p.createdAt) || !Number.isFinite(c.startedAt)) return true;
    return Math.abs(p.createdAt - c.startedAt) <= 5000;
  }
  // 紀錄裡的子行程還活著（pid＋啟動時間相符）→ 先等它結束，等不到就結束它
  async function settleChild(j) {
    if (!j.child) return;
    const end = now() + L.recoveryWaitMs;
    while (await processAlive(j.child)) {
      if (now() >= end) {
        const kill = killProcess || ((pid) => new Promise((r) => {
          if (process.platform === 'win32') childProcess.execFile('taskkill', ['/PID', String(pid), '/F'], { windowsHide: true, timeout: 10000 }, () => r());
          else { try { process.kill(pid, 'SIGKILL'); } catch { /* 已不在 */ } r(); }
        }));
        await kill(j.child.pid);
        await new Promise((r) => setTimeout(r, L.recoveryPollMs));
        if (await processAlive(j.child)) throw new ComponentError('RECOVERY_INCOMPLETE', 'child');
        break;
      }
      await new Promise((r) => setTimeout(r, L.recoveryPollMs));
    }
    j.child = null;
  }

  async function recover(j) {
    info(`id=${j.id} action=${j.action} event=recover phase=${j.phase}`);
    const prevJ = J;
    // 正規化：tag 只收 8 位十六進位（拿來組路徑，紀錄被改壞也不會指到別處）；舊格式的 targets 沒有 tmp／bak →
    // 補成那份紀錄自己認領的 <目標>.new／.old（換上與還原都只用這兩個，而且一律過 abs()）
    const tag = typeof j.tag === 'string' && /^[0-9a-f]{8}$/.test(j.tag) ? j.tag : newTag();
    const targets = Array.isArray(j.targets) ? j.targets.filter((t) => isPlainObject(t) && typeof t.path === 'string').map((t) => ({
      ...t,
      tmp: typeof t.tmp === 'string' ? t.tmp : `${t.path}.new`,
      bak: typeof t.bak === 'string' ? t.bak : `${t.path}.old`,
    })) : undefined;
    J = { ...j, written: true, tag, ...(targets ? { targets } : {}) };
    try {
      await settleChild(J);
      if (J.action === 'takeover') {
        if (COMMITTED_PHASES.has(J.phase) && isPlainObject(J.commit)) {
          commitTakeover(J);
          cleanupTakeover(J);
        } else {
          await rollbackTakeover(J, { keepDownloads: true });
        }
      } else if (J.action === 'install') {
        if (COMMITTED_PHASES.has(J.phase) && J.commit) {
          commitInstall(J.id, J.commit, J);
          cleanupAfter(J);
        } else {
          await rollback(J, { keepDownloads: true }); // 行程中途死掉＝失敗，不是取消：驗過的下載留著
        }
      } else if (J.action === 'remove') {
        await doRemove(J);
        commitRemove(J);
      } else throw new ComponentError('RECOVERY_INCOMPLETE', 'action');
      removeJobFile();
      info(`id=${j.id} event=recovered`);
    } finally {
      J = prevJ;
    }
  }

  // 沒有交易紀錄時：上次留下的 .part、pip 的暫存、.new 都是半成品，刪掉。
  // 驗過的下載檔與 wheels（失敗時刻意留下的）不刪：下次安裝同一個元件時沿用，開始別的工作時才清
  function cleanupStray() {
    for (const n of downloadNames()) {
      if (n.endsWith('.part') || n.endsWith('-piptmp')) { try { rm(path.join(P.downloads, n)); } catch { /* 下次再清 */ } }
    }
    // 引擎專用名稱的暫存／備份（<目標>.imt-new-／.imt-old-<工作代號>）；使用者自己的 .new／.old 不碰
    for (const a of [P.pythonDir, P.venv, P.modelDir, P.llamaDir, ...Object.keys(PLAMO_MODEL_FILES).map((s) => P.plamoFile(s)), P.haasDir, P.haasModel,
      ...Object.keys(P.modelDirs).filter((k) => k !== 'asr').map((k) => P.modelDirs[k])]) {
      const base = path.basename(a);
      let names = [];
      try { names = fs.readdirSync(path.dirname(a)); } catch { continue; }
      for (const n of names) {
        if (n.startsWith(`${base}.`) && ENGINE_TEMP_RE.test(n) && n.length === base.length + ENGINE_TEMP_RE.exec(n)[0].length) {
          try { rm(path.join(path.dirname(a), n)); } catch { /* 下次再清 */ }
        }
      }
    }
  }

  // 伺服器啟動時呼叫一次：復原（有交易紀錄時）或清殘留
  let startPromise = null;
  function start() {
    if (startPromise) return startPromise;
    startPromise = (async () => {
      if (!P) return;
      if (!startupJob) { cleanupStray(); return; }
      if (startupJob.bad) return;
      const resources = DEFS[startupJob.id].resources;
      job = { id: startupJob.id, action: 'recover', recoverAction: startupJob.action, phase: 'recovering', phaseAt: now(), progress: null, cancelRequested: false, ctl: new AbortController(), resources };
      if (startupJob.action === 'takeover' && isPlainObject(startupJob.takeover.snapshot)) job.snapshot = startupJob.takeover.snapshot;
      try {
        await recover(startupJob);
      } catch (e) {
        if (e === CRASH) return;
        pending = { ...startupJob };
        lastError.set(startupJob.id, { code: 'RECOVERY_INCOMPLETE', action: startupJob.action });
        warn(`id=${startupJob.id} event=recover-failed code=${e && e.code ? e.code : 'ERROR'}${e && e.detail ? ` detail=${e.detail}` : ''}`);
      } finally {
        job = null;
        selfCache.clear();
        releaseAfter(resources);
      }
    })();
    return startPromise;
  }

  // 伺服器關機：取消進行中的安裝（不能取消的階段等到安全點）；回傳的 promise 在工作結束時完成
  function close() {
    closing = true;
    if (job && isInstalling(job)) {
      // 關機：已提交的工作只收掉暖機（warmup 看到中止就停、元件維持已安裝）；還沒提交的照舊取消
      job.cancelRequested = true;
      if (cancellableNow() || job.warmingUp) job.ctl.abort();
    }
    return Promise.allSettled([job && job.promise, startPromise].filter(Boolean)).then(() => undefined);
  }

  return {
    describe, request, start, close,
    maintenance,
    manifestError: () => manifestError,
    _job: () => job,
    _state: () => state,
    _paths: () => P,
    _jobPromise: () => (job && job.promise) || null,
  };
}

module.exports = {
  COMPONENT_IDS,
  RESOURCES,
  DEFS,
  ALLOWED_HOSTS,
  ALLOWED_HOST_SUFFIXES,
  MAINTENANCE_MESSAGE,
  WHISPER_MODEL,
  CANCELLABLE,
  CRASH,
  WHISPER_MODEL_FILES,
  hostAllowed,
  downloadUrlOk,
  relPathOk,
  parseRequirements,
  lockedWheels,
  pipDownloadProgress,
  pipInstallProgress,
  JOB_STEPS,
  validateManifest,
  badArchiveEntry,
  parseGpu,
  defaultRoot,
  createMaintenance,
  createComponents,
};
