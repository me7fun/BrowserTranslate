'use strict';
// 設定管理：預設值、首次建檔、驗證、深層合併、序列化原子寫檔。
// 本模組被 require 時不做任何 I/O。

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { DEFAULT_HAAS_URL, DEFAULT_HAAS_MODEL, validateHaasUrl, validateHaasModel } = require('./live-haas'); // 只有常數與純函式，載入時不做 I/O

const ALLOWED_MODELS = Object.freeze(['opus', 'sonnet', 'haiku']);   // 順序＝設定頁模型選單的順序（由強到弱）；只有 Claude 模型
// 本機 PLaMo 3（llama-server）：只有這幾個用途的 models.<用途> 可以設成 'plamo'（plans/imt-lite-plamo-all.md）。
// 寫作輔助（要改寫潤飾）、圖片翻譯（要讀圖）不提供；直播字幕另用 live.engine 選引擎（models.live 仍是 Claude 模型）
const PLAMO_MODEL = 'plamo';
const PLAMO_TASKS = Object.freeze(['webpage', 'selection', 'input', 'subtitles']);
// Google 翻譯引擎（網頁翻譯元件的端點＋非官方免費端點當退路，plans/imt-lite-google.md、plans/imt-lite-google-pa.md）：這幾個用途的
// models.<用途> 可以設成 'google'（plans/yakuru-google-all-tasks.md）。寫作輔助只有「翻譯」能用（潤飾、照要點寫要 Claude，write.js 擋）；
// 圖片翻譯（要讀圖）不提供；直播字幕另用 live.engine 選（models.live 仍是 Claude 模型）
const GOOGLE_MODEL = 'google';
const GOOGLE_TASKS = Object.freeze(['webpage', 'selection', 'input', 'subtitles', 'write']);
const CHAT_ENGINES = Object.freeze([GOOGLE_MODEL, PLAMO_MODEL]); // plans/yakuru-youtube-chat.md
const CHAT_DISPLAYS = Object.freeze(['follow', 'dual', 'translation']);

// 改用別家 AI（plans/yakuru-other-ai.md「設定」）：models.<用途> 仍是「現在實際用的模型」，只有 AI_TASKS 能用 GPT／Gemini。
// ALLOWED_MODELS 不含這些值（claude.js 靠它擋不是 Claude 的型號）
const AI_PROVIDERS = Object.freeze(['claude', 'gpt', 'gemini']);
const AI_TASKS = Object.freeze(['webpage', 'selection', 'input', 'write', 'subtitles']);
const AI_MODELS = Object.freeze({
  gpt: Object.freeze(['gpt-luna', 'gpt-astra']),
  gemini: Object.freeze(['gemini-helium', 'gemini-carbon', 'gemini-neon']),
});
const AI_DEFAULT_MODEL = Object.freeze({ gpt: 'gpt-astra', gemini: 'gemini-helium' });
// 停用的用途在記憶體裡的 models.<用途>：任何引擎都不認得，所以直接讀 models 的程式也送不出去。
// 檔案上的原值由 preserved 保留；PUT 不收這個值（sanitizePatch）
const AI_DISABLED_MODEL = 'ai-disabled';

function providerOfModel(v) {
  if (ALLOWED_MODELS.includes(v)) return 'claude';
  return Object.keys(AI_MODELS).find((p) => AI_MODELS[p].includes(v)) || null;
}

// ai 區塊缺少或不合的欄位一律當成沒選（claude）、沒同意
function aiProviderOf(config) {
  const p = config && config.ai && config.ai.provider;
  return AI_PROVIDERS.includes(p) ? p : 'claude';
}
function aiAccepted(config, provider) {
  return provider === 'claude' || !!(config && config.ai && config.ai.accepted && config.ai.accepted[provider] === true);
}

// 某個用途現在能不能送、送給誰：{ provider, model, disabled, reason }。google／plamo 的 provider 是 null；
// 停用時 model 是 null，provider 是現在選的 AI，reason 是 'AI_NOT_ACCEPTED'（沒同意）或 'AI_MODEL_MISMATCH'（模型和選的 AI 不合）
function aiTaskState(config, task) {
  const model = config && config.models ? config.models[task] : undefined;
  if (model === GOOGLE_MODEL || model === PLAMO_MODEL) return { provider: null, model, disabled: false, reason: null };
  const owner = providerOfModel(model);
  const selected = AI_TASKS.includes(task) ? aiProviderOf(config) : 'claude';
  if (owner === selected && aiAccepted(config, selected)) return { provider: owner, model, disabled: false, reason: null };
  return { provider: selected, model: null, disabled: true, reason: aiAccepted(config, selected) ? 'AI_MODEL_MISMATCH' : 'AI_NOT_ACCEPTED' };
}

// models.<用途> 可以設的值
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
const SELECTION_TRIGGERS = Object.freeze(['click', 'hover', 'direct']); // 反白翻譯的觸發方式
// 輸入框翻譯的快捷鍵（'off'＝不用快捷鍵）。刻意不含網頁翻譯已占用的 Alt+A
const INPUT_SHORTCUTS = Object.freeze(['Alt+I', 'Alt+K', 'Alt+U', 'Alt+Shift+I', 'Ctrl+Shift+I', 'off']);
// 寫作輔助面板的快捷鍵（'off'＝不用快捷鍵）。避開網頁翻譯的 Alt+A、INPUT_SHORTCUTS、
// 瀏覽器關視窗的 Ctrl+Shift+W，以及 Edge 自己攔走、網頁收不到的 Alt+E
const WRITE_SHORTCUTS = Object.freeze(['Alt+W', 'Alt+J', 'Alt+Shift+W', 'off']);
// 寫作輔助的輸出語言：'auto'＝照動作決定（定義見 prompts/write-v1.md），其餘同 TARGET_LANGS
const WRITE_TARGET_LANGS = Object.freeze(['auto', ...TARGET_LANGS]);
const WRITE_TONES = Object.freeze(['neutral', 'formal', 'casual']); // 寫作輔助的語氣
const UI_LANGS = Object.freeze(['zh-TW', 'en', 'ja']); // 設定頁的介面語言
// 介面語言「跟著預設目標語言」（general.uiLangFollow，plans/yakuru-ui-lang-follow.md）：目標語言有字典就用同一種，其他（zh-CN、ko）用 English。
// settings.html 有一份同規則的副本（settings-i18n.test.js 核對兩邊結果一致）
function uiLangForTarget(targetLang) {
  return UI_LANGS.includes(targetLang) ? targetLang : 'en';
}
// 直播字幕（Twitch 即時語音翻譯）的快捷鍵（'off'＝不用快捷鍵）與 Whisper 模型白名單（只讀本機快取、不下載）
const LIVE_SHORTCUTS = Object.freeze(['Alt+L', 'Alt+Shift+L', 'off']);
const WHISPER_MODELS = Object.freeze(['large-v3-turbo', 'large-v3', 'medium', 'small']);
const MAX_PYTHON_PATH = 512;
// 直播字幕的翻譯引擎：claude（常駐隔離 claude）｜plamo（快速模式：本機 PLaMo 3 Translate 2B，llama-server）｜
// google（Google 翻譯，plans/yakuru-google-all-tasks.md）
const LIVE_ENGINES = Object.freeze(['claude', 'plamo', 'google']);
// 直播字幕的「語音辨識」引擎（和上面的翻譯引擎 live.engine 無關）：whisper＝內建的 faster-whisper；
// haas＝speech.cpp 的 Haas-ja（只有日文）：裝了 haas-ja 元件就由伺服器自己開關（haas-host.js），否則用使用者自己開的
const LIVE_ASR_ENGINES = Object.freeze(['whisper', 'haas']);
// 圖片翻譯的翻譯引擎（image.translator，plans/yakuru-image-one-pipeline.md 第 1 節）
const IMAGE_TRANSLATORS = Object.freeze(['google', 'plamo', 'claude']);
// 本機 PLaMo 的模型大小（plamo.size）：只選 live-plamo.js 的固定檔名（PLAMO_MODEL_FILES），不收任意路徑；2b 是預設（8b 較慢、約 5.4 GB 顯存；
// 31b 約 20 GB，全部放顯示卡，元件安裝要求約 21 GB 顯示卡記憶體，小顯卡裝不了）
const PLAMO_SIZES = Object.freeze(['2b', '8b', '31b']);
// 本機 PLaMo 同時翻幾段（plamo.parallel）＝llama-server 的格數（-np）。只在 llama-server 啟動時讀一次（live-plamo.js），
// 模型常駐中改了會重新載入（格數只能在 llama-server 啟動時給）；每多一格多佔一點顯示卡記憶體（plans/imt-lite-speed.md G）
const PLAMO_PARALLEL_MIN = 1;
const PLAMO_PARALLEL_MAX = 4;
const DEFAULT_PLAMO_PARALLEL = 3;
const MAX_RELEASE_AFTER_SEC = 600;
// 快速模式的使用者詞彙表：最多這麼多條，原文／譯文各最多這麼多字（去頭尾空白後非空、不含控制字元與 PLaMo 標記 <|）
const MAX_PLAMO_GLOSSARY = 200;
const MAX_PLAMO_TERM_CHARS = 40;

// config.json 的預設內容（token 於建檔時另外產生）
function defaultConfig() {
  return {
    port: 8787,
    token: '',
    // 同時跑幾個 claude（plans/imt-lite-speed.md 項目 C：網頁改成小批多送；腳本號碼牌的在飛上限是 4）
    concurrency: 4,
    // 字幕「交件／取件」端點的總開關（只在 config.json 或 PUT /api/settings 改，設定頁不顯示）。
    // false 時兩個端點回 404，新腳本自動退回同步送法。
    ticketMode: false,
    // write：實測 Sonnet 每次約 3.5–8 秒（思考開或關都在這個範圍），60 秒留足餘裕
    timeouts: { webpage: 60, selection: 30, input: 30, write: 60, subtitles: 180, image: 120, live: 60 },
    models: { webpage: 'haiku', selection: 'haiku', input: 'haiku', write: 'sonnet', subtitles: 'sonnet', image: 'opus', live: 'haiku' },
    general: {
      targetLang: 'zh-TW',
      uiLang: 'zh-TW',
      // true：uiLang 由伺服器照 targetLang 算（uiLangForTarget），uiLang 仍存實際語言（舊腳本、舊設定頁照常讀得懂）。
      // 檔案沒有這個布林時載入當下遷移一次（settleConfig 的 settleUiLang）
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
      // 字幕翻譯前要不要讓模型先思考：true＝不干預（照 claude -p 的預設）；false＝子行程帶 MAX_THINKING_TOKENS=0（Haiku 另帶 --effort low）
      thinking: true,
      offsetMs: 0,
      bottomPercent: 10,
      translation: { fontPercent: 100, color: '#ffffff', bgOpacity: 60 },
      source: { fontPercent: 80, color: '#d0d0d0', bgOpacity: 60 },
    },
    // 網頁文字翻譯（懸浮球觸發）
    webpage: {
      scope: 'main',             // 翻譯範圍：main（主要內容）｜main-and-sidebar｜all
      continuous: true,          // 觸發後同網站換頁自動接著翻
      autoTranslate: false,      // 總是自動翻譯
      minChars: 2,               // 短於這個字元數的段落不翻
      immediateChars: 4999,      // 一開始就翻（不等捲動）的頁首字元額度
      translateToBottom: false,  // 進入翻譯後不等捲動、一路翻到底
      // 翻譯前要不要讓模型先思考：false＝子行程帶 MAX_THINKING_TOKENS=0（Haiku 另帶 --effort low）；true＝不干預（照 claude -p 的預設）
      thinking: false,
      // 行內重排（plans/imt-lite-web-inline-reorder.md）：腳本看它決定要不要送新格式（帶 units 的段落）；關著時伺服器也不收
      //（回 fallback＋noInline）。設定頁不顯示，只在 config.json 或 PUT /api/settings 改——出狀況時不用改版就能整個關掉
      inlineReorder: true,
      // 總是自動翻譯的網站（網站清單；比對規則同其他清單：清單網域涵蓋其子網域）。
      // 設定頁整組改（PUT /api/settings）；腳本面板只能經 PATCH /api/settings/quick 單項新增／移除
      autoTranslateSites: [],
    },
    floatingBall: {
      enabled: true,
      side: 'right',             // left｜right
      opacity: 85,               // 平時的不透明度（%），下限 10 避免找不到
      hiddenSites: [],           // 不顯示懸浮球的網站（快捷鍵仍可用）
    },
    // 反白翻譯（選取文字後翻譯）
    selection: {
      enabled: true,
      trigger: 'click',          // click（點圖示才送）｜hover（移到圖示上才送）｜direct（一選取就送）
      blockedSites: [],          // 不使用反白翻譯的網站
      translateSameLang: false,  // 選取文字已是目標語言時也翻譯
      thinking: false,           // 翻譯前要不要讓模型先思考（同 webpage.thinking）
    },
    // 輸入框翻譯（在輸入框打的字原地換成譯文；伺服器不寫快取、不記翻譯紀錄）
    input: {
      enabled: true,
      targetLang: 'en',          // 沒寫 /lang 時翻成這個語言
      shortcut: 'Alt+I',         // INPUT_SHORTCUTS 其中之一；'off'＝不用快捷鍵（目前唯一的觸發方式）
      blockedSites: [],          // 不使用輸入框翻譯的網站
    },
    // 寫作輔助（快捷鍵叫出面板：潤飾／照要點寫或回覆／翻譯並潤飾；伺服器不寫快取、不記翻譯紀錄）
    write: {
      enabled: true,             // false 時 POST /write 回 403 FEATURE_DISABLED
      shortcut: 'Alt+W',         // WRITE_SHORTCUTS 其中之一；'off'＝不用快捷鍵
      targetLang: 'auto',        // 請求沒寫 targetLang 時用這個（WRITE_TARGET_LANGS 其中之一）
      tone: 'neutral',           // 請求沒寫 tone 時用這個（WRITE_TONES 其中之一）
      // 寫之前要不要讓模型先思考：true＝不干預（照 claude -p 的預設）；false＝子行程帶 MAX_THINKING_TOKENS=0（Haiku 另帶 --effort low）。
      // 預設開：實測 Sonnet 開著 3.5–8 秒、關著 3.5–5.4 秒，差很小，寫作重品質
      thinking: true,
      blockedSites: [],          // 不使用寫作輔助的網站
    },
    // 圖片翻譯（滑鼠移到圖片上按「譯」：伺服器照網址下載那一張，交給 claude 辨識與翻譯）。
    // 模型與時限沿用 models.image、timeouts.image
    image: {
      enabled: true,             // false 時 POST /translate/image/submit 回 403 FEATURE_DISABLED
      minSize: 100,              // 腳本顯示按鈕的最小圖片尺寸（CSS 像素，寬或高小於它就不顯示；32–1000）
      thinking: false,           // 翻譯前要不要讓模型先思考：false＝子行程帶 MAX_THINKING_TOKENS=0（Haiku 另帶 --effort low）；true＝不干預
      follow: true,              // 按 Alt+P 翻了畫面上的圖之後，換頁自動翻新的一頁（腳本讀；每一頁用掉一次圖片翻譯）
      translator: 'claude',      // IMAGE_TRANSLATORS 其中之一（plans/yakuru-image-one-pipeline.md）
    },
    // YouTube 聊天室翻譯（plans/yakuru-youtube-chat.md）：engine＝CHAT_ENGINES 其中之一，刻意沒有 Claude
    chat: { enabled: true, engine: 'google', display: 'follow' },
    // 直播字幕（Twitch 即時語音翻譯；模型與時限沿用 models.live、timeouts.live）。
    // pythonPath 只能手動改 config.json：/api/settings 不回傳也不接受它（不讓持有通行碼的程式指定伺服器要執行的檔案）。
    // 空字串＝%LOCALAPPDATA%\Yakuru\whisper-venv\Scripts\python.exe
    live: {
      enabled: true,             // false 時 /translate/live/start｜chunk｜poll 回 403 FEATURE_DISABLED
      pythonPath: '',
      whisperModel: 'large-v3-turbo', // WHISPER_MODELS 其中之一
      displayLines: 3,           // 畫面保留最近幾句（1–4）
      // 0.14.1 起腳本不讀：直播字幕的原文顯示跟 general.displayMode（閱讀方式）。鍵保留給還沒更新的舊腳本（0.13.x／0.14.0）：
      // displayMode 一改就同步寫成 displayMode === 'dual'（createConfigStore），回應也照 displayMode 補（toResponseSettings）；
      // 設定頁已拿掉開關
      bilingual: true,
      shortcut: 'Alt+L',         // LIVE_SHORTCUTS 其中之一
      engine: 'claude',          // LIVE_ENGINES 其中之一；會話開始時讀一次並固定在會話上
      // Whisper（語音辨識）沒有會話在用之後幾秒釋放顯示卡記憶體（0–600；0＝會話一結束立即釋放）。
      // 快速模式的 llama-server 不看這個：選了 plamo 就常駐、改回 claude 60 秒後釋放（plamo-host.js）
      releaseAfterSec: 300,
      plamoGlossary: [],         // 快速模式的使用者詞彙表 [{ source, target }]（加在內建詞彙表後面，同原文以使用者的為準）
      // llama-server 與模型檔路徑：同 pythonPath，只能手動改 config.json（/api/settings 不回傳也不接受）。
      // 空字串＝%LOCALAPPDATA%\Yakuru\plamo\llama\llama-server.exe 與 ...\plamo\models\plamo-3-translate-2b-Q4_K_M.gguf
      plamoServerPath: '',
      plamoModelPath: '',
      // 語音辨識引擎（LIVE_ASR_ENGINES 其中之一）。haas＝把切好的段落送給 speech.cpp（Haas-ja）：裝了 haas-ja 元件時由伺服器自己開關
      // （haas-host.js：選了就開、沒在用 60 秒後關），沒裝就送給使用者自己開著的 speech serve Haas-ja-v1.0（同一個 live.haasUrl）。
      // 只有日文。連不上、找不到模型、連續失敗 → 直播字幕停在錯誤狀態（HAAS_UNAVAILABLE／HAAS_MODEL_MISSING），不會自動改用 Whisper。
      asrEngine: 'whisper',
      // Haas 服務的位址與模型名：只能手動改 config.json（/api/settings 不回傳也不接受，任何更新都保留原值；設定頁只顯示）。
      // 為什麼不開放設定頁改（使用者決定，2026-12-09）：設定頁的寫入端點（PUT /api/settings）只要有通行碼就能呼叫。位址若能從那裡改，
      // 任何拿到通行碼的程式（或被誘導的腳本）都能把直播的聲音改送到這台電腦上別的連接埠——即使只收本機位址，本機上搶聽某個埠的
      // 程式就能收到音訊。只能改檔案的話，要改位址得先有這台電腦的檔案寫入權，門檻高一級。
      // 以後若要改成設定頁可改，至少要先做到：改位址時在設定頁另外確認一次、啟動時核對 /v1/models 的模型名，並重新評估本機搶埠的風險。
      // 位址規則見 live-haas.js 的 validateHaasUrl（只收 http://127.0.0.1｜[::1]｜localhost:<埠>；localhost 會改寫成 127.0.0.1）
      haasUrl: DEFAULT_HAAS_URL,
      haasModel: DEFAULT_HAAS_MODEL, // 名稱分大小寫（speech.cpp 的 /v1/models 回什麼就要寫什麼）
      // 暫定字幕（plans/imt-lite-live-interim.md）：講話中先顯示還沒講完的那句（辨識原文；快速模式另有暫定譯文），講完由定稿取代。
      // 預設開（使用者決定：實機量過首字中位數約 3.5 秒→0.8 秒、定稿幾乎不變慢）；講話中會反覆辨識，顯示卡負擔變重，不需要可以關。
      // 設定檔沒有這個鍵（升級前的設定檔）→ 補成開；值不合 → 退到保守值（關，CONSERVATIVE_KEYS）。
      // 會話開始時讀一次（腳本也要宣告支援才會啟用；舊腳本不送 interim 就不會收到暫定），下次開啟直播字幕生效
      interim: true,
      // 字幕字級（%，50–200；100＝原本的大小；plans/imt-lite-live-caption-ux.md）。新版腳本不再使用（A132，plans/yakuru-live-sub-style.md：
      // 直播字幕外觀改跟 subtitles.translation／source），設定頁也不再顯示；保留給舊腳本相容（舊腳本照讀它縮放譯文、原文與暫定列），
      // 預設與驗證都不動，帶這個鍵的舊設定檔照樣通過。設定檔沒有這個鍵 → 補 100；值不合 → 退回預設 100（外觀類，不在 CONSERVATIVE_KEYS）
      fontPercent: 100,
    },
    // 本機 PLaMo（所有選它的功能共用同一個 llama-server）：size＝PLAMO_SIZES 其中之一，決定載入哪個模型檔
    //（live.plamoModelPath 手動覆寫時以覆寫為準）。常駐中改大小 → 先停舊行程再以新模型載入（plamo-host.js）
    // parallel＝同時翻幾段（PLAMO_PARALLEL_MIN–MAX；模型常駐中改了會重新載入）
    plamo: { size: '2b', parallel: DEFAULT_PLAMO_PARALLEL },
    claude: { command: 'auto', argsPrefix: [] },
    // 油猴腳本載入器：允不允許 GET /userscript/latest 把磁碟上的新版腳本交給已配對的腳本（預設開；
    // 打開＝信任能拿到通行碼的本機程式在影片頁執行程式）。設定頁不放開關，只能改 config.json 或 PUT /api/settings。
    userscriptAutoUpdate: true,
    // 用哪個 AI：只能經 createConfigStore 的 switchAi 改（PUT /api/settings 不收）。accepted：使用者按過啟用前的確認框；
    // saved：各 AI 上次用的模型 { <用途>: <模型> }
    ai: { provider: 'claude', accepted: { gpt: false, gemini: false }, saved: { claude: {}, gpt: {}, gemini: {} } },
  };
}

function generateToken() {
  return crypto.randomBytes(32).toString('hex');
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

// 深層合併：物件逐層合併、陣列與純值整個取代。回傳新物件，不改動輸入。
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

// 只能手動改 config.json 的 live 路徑鍵（指定伺服器要執行或載入的檔案）：不回傳、不接受、任何更新都保留原值
const LIVE_LOCAL_PATH_KEYS = Object.freeze(['pythonPath', 'plamoServerPath', 'plamoModelPath']);
// 只能手動改 config.json 的 live 鍵（全部）：上面的路徑鍵＋Haas 服務的位址與模型名（理由見 defaultConfig 的 live.haasUrl）
const LIVE_LOCAL_KEYS = Object.freeze([...LIVE_LOCAL_PATH_KEYS, 'haasUrl', 'haasModel']);

// 已退役，換成 image.translator（plans/yakuru-image-one-pipeline.md 第 4 節）
const RETIRED_IMAGE_KEYS = Object.freeze(['manga', 'mangaEngine', 'mangaTranslator']);

// 設定頁看得到的部分：去掉 claude 整塊與 live 的路徑鍵（含 token）。
// sanitizePatch 用它當白名單模板，所以這裡拿掉的欄位 PUT 送來一律是「不認得的欄位」（已退役的 google 例外，見 sanitizePatch）。
// google（已退役的使用者自填 Google 官方金鑰，plans/imt-lite-google-pa.md）：validateSettings 已經丟掉，這裡再防一次（不回傳舊金鑰）
function toPublicSettings(config) {
  const { claude, codex, agy, ...rest } = config; // eslint-disable-line no-unused-vars
  const out = clone(rest);
  if (isPlainObject(out.live)) for (const k of LIVE_LOCAL_KEYS) delete out.live[k];
  delete out.google;
  return out;
}

// 給設定頁與腳本的設定回應（GET／PUT /api/settings、PATCH /api/settings/quick）：toPublicSettings 再補相容欄位。
// input.triggerSpaces 已退役（0.9.6），固定回 false：瀏覽器裡還沒更新的舊腳本讀不到這個鍵會當成 true，補 false 讓它立刻停用三下空白。
// 只在輸出時補：不存檔、不能改、不在 defaultConfig()、不經驗證。所有分頁都換成 0.9.6 以後可以拿掉。
// live.bilingual 照閱讀方式補（0.14.1）：舊腳本讀它決定直播要不要顯示原文；升級前留下的不一致也不必等使用者再改一次閱讀方式。
function toResponseSettings(config) {
  const out = toPublicSettings(config);
  if (isPlainObject(out.input)) out.input.triggerSpaces = false;
  if (isPlainObject(out.live) && isPlainObject(out.general) && DISPLAY_MODES.includes(out.general.displayMode)) {
    out.live.bilingual = out.general.displayMode === 'dual';
  }
  return out;
}

// ---------------------------------------------------------------------------
// 驗證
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

// 字幕外觀（譯文／原文各一組）。color 合法時正規化成小寫寫回 obj。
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

// 網站清單的一筆 → 主機名（小寫）；不像主機名回 ''。清單是設定頁原樣存的「網址或網域」（可能帶協定、路徑、連接埠、大小寫）。
// 必須和油猴腳本 userscript/translate.user.js 的 siteHostOf() 逐行一致（test/config.test.js 用同一組例子比對兩邊）。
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

// 已經正規化的主機名稱（PATCH /api/settings/quick 的 autoTranslateSite.host 只收這種）：
// 字串、長度 ≤ 256、正規化後與原值相同（所以小寫、沒有協定／路徑／埠／空白／開頭或結尾的點）
function isSiteHost(v) {
  return typeof v === 'string' && v.length > 0 && v.length <= 256 && siteHostOf(v) === v;
}

// 網站清單（general.disabledSites、floatingBall.hiddenSites、selection.blockedSites、input.blockedSites、write.blockedSites、webpage.autoTranslateSites 共用）：每筆去頭尾空白後非空、
// 不超過 256 字元，去重後最多 500 筆。陣列本身合法時回傳正規化後的清單（個別項目有錯也回傳，
// 錯誤已記進 errors、整份設定不會被採用）；不是陣列回 null。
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

// 快速模式的使用者詞彙表：[{ source, target }]，兩欄去頭尾空白後非空、各最多 MAX_PLAMO_TERM_CHARS 字、
// 不含控制字元與 PLaMo 標記開頭 <|（防止詞條改寫提示結構）；同原文（不分大小寫）只留第一筆；最多 MAX_PLAMO_GLOSSARY 條。
// 陣列本身合法時回傳正規化後的清單；不是陣列回 null。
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

// ai 區塊：provider 與 accepted 不合就報錯（載入時換成預設）；saved 裡不合的項目直接丟掉、不報錯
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

// 驗證完整設定（含 claude 區塊）。回傳 { errors, value }，value 為正規化後的設定。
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

  checkAi(errors, value); // 要在 models 之前：載入時的替代值看修好的 ai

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
    delete inp.triggerSpaces;   // 已退役（0.9.6 拿掉三下空白）：舊 config.json 帶著也安靜丟掉，不報錯、不為此寫檔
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
    // Haas 服務的位址：通過就存正規化後的寫法（localhost → 127.0.0.1、去掉結尾的 /）。
    // 「埠不可等於伺服器自己的埠」只在選了 Haas 時才擋：沒選的人（含舊設定檔補進來的預設 8080）伺服器剛好開在同一個埠也要能啟動、能改埠；
    // 真的要用 Haas 時（切換引擎、啟動 worker）會再擋一次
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
  // 不報錯、不為此寫檔；下一次存設定時就從磁碟清掉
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

// 檢查 PUT 送來的部分設定：只能出現已知欄位、物件層級要是物件。
// token 與 claude 一律忽略（剔除）。回傳 { errors, patch }。
function sanitizePatch(input) {
  if (!isPlainObject(input)) {
    return { errors: [{ path: '', message: '請求內容必須是 JSON 物件' }], patch: null };
  }
  const template = toPublicSettings(defaultConfig());
  delete template.token;
  delete template.ai; // 換 AI 與同意只能經 switchAi
  const errors = [];

  function walk(obj, tmpl, prefix) {
    const out = {};
    for (const key of Object.keys(obj)) {
      const p = prefix ? `${prefix}.${key}` : key;
      if (!prefix && (key === 'token' || key === 'claude')) continue; // 唯讀欄位：忽略
      if (prefix === 'image' && RETIRED_IMAGE_KEYS.includes(key)) continue; // 還開著的舊設定頁送來時安靜忽略（plans/yakuru-image-one-pipeline.md）
      if (prefix === 'input' && key === 'triggerSpaces') continue; // 已退役欄位（0.9.6）：還開著的舊設定頁送來時安靜忽略
      if (!prefix && key === 'google') continue;   // 已退役（Google 官方金鑰）：還開著的舊設定頁送來 apiKey／apiKeySet 時安靜忽略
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
// 檔案存取
// ---------------------------------------------------------------------------

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// 原子寫檔：先寫同資料夾的暫存檔（config.json.<隨機>.tmp）再 rename。
// Windows 上 rename 偶發 EPERM/EBUSY（防毒掃描），短暫重試幾次。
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
    try { await fsp.unlink(tmp); } catch { /* 暫存檔可能本來就不存在 */ }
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

// 錯誤明細的 path（例 general.disabledSites[3]、subtitles.translation.color）→ 鍵路徑（陣列項目算整個清單）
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

// 值不合時「退到保守的那一邊」的鍵（審查 S2）：預設值是「開」或「放行」，換成預設等於把使用者關掉的東西打開。
// 開關 → false（不啟動那個功能／不自動翻／不自動換腳本）；快捷鍵 → 'off'（不搶網站的按鍵）。
// 網站清單（排除、封鎖、隱藏懸浮球、總是自動翻譯）另外處理：只丟掉不合的那幾筆（LIST_KEYS）
const CONSERVATIVE_KEYS = Object.freeze({
  userscriptAutoUpdate: false,
  'general.workTerms': false,      // 會多花額度、把作品名拿去上網搜尋（plans/yakuru-work-terms.md）
  'floatingBall.enabled': false,
  'selection.enabled': false,
  'input.enabled': false,
  'write.enabled': false,
  'image.enabled': false,
  'image.follow': false,           // 翻頁後自動翻譯（每一頁都用掉一次圖片翻譯：壞值不該自己打開）
  'chat.enabled': false,
  'live.enabled': false,
  'live.interim': false,           // 暫定字幕（預設開，但壞值不該把顯示卡負擔較重的功能打開）
  'subtitles.primeVideo': false,
  'webpage.autoTranslate': false,
  'webpage.continuous': false,     // 同網站換頁自動接著翻
  'webpage.inlineReorder': false,  // 行內重排（出狀況時整個關掉用的開關）
  'input.shortcut': 'off',
  'write.shortcut': 'off',
  'live.shortcut': 'off',
});

// 清單型的鍵：值不合時只丟掉不合的項目，其餘照用；超過上限留前面的。
// 網站清單寫成單一字串（"bank.example"）→ 那個字串當成一筆檢查（通過就是一筆的清單）；其他不是陣列的值 → 空清單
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
// - 缺的欄位以預設值補上（記憶體）
// - 不認得的鍵：不檢查、原樣留著（存設定時一起寫回，不刪）；已退役的 google、input.triggerSpaces 照舊安靜丟掉
// - 值不合：記憶體裡用替代值，每個鍵記一筆 { path, message, fallback }（不含值；呼叫端寫進 log）。替代值：
//     清單型（網站清單、詞彙表）→ 只丟掉不合的項目（fallback 'items'）；CONSERVATIVE_KEYS → 保守值（'conservative'）；
//     其餘（外觀、調校類）→ 預設值（'default'）。整塊換掉時，裡面的 CONSERVATIVE_KEYS 也用保守值
//     （有開關因此被關掉 → 'default+conservative'）
// - 用了替代值的鍵，檔案上的原值記在 preserved（[{ keys, value }]）：createConfigStore 存檔時寫回原值，
//   除非那次存檔改到那個鍵（審查 S1：退回舊版的伺服器不會因為一次不相關的存檔，把新版寫的值換成舊版的預設）
// - 通行碼缺或格式不對：仍然算錯（丟 ConfigError），不自動產生新的——換了通行碼，配對過的腳本全都會失效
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
    const seen = new Set();   // 同一個鍵一輪只處理一次（清單有好幾筆不合時會有好幾個錯誤）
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
      // 選了別家 AI：回到同一家的預設，沒同意就停用。選 claude 卻是別家的模型（手改或 ai 壞掉）：停用，不改送 Claude
      if (aiTask && (provider !== 'claude' || AI_MODELS.gpt.includes(cur) || AI_MODELS.gemini.includes(cur))) {
        const usable = provider !== 'claude' && aiAccepted(merged, provider);
        next = usable ? AI_DEFAULT_MODEL[provider] : AI_DISABLED_MODEL;
        fallback = usable ? 'ai-default' : 'ai-disabled';
      } else if (isListKey(p)) {
        next = keepValidItems(p, cur);
        fallback = 'items';
        // 已經是只留合格項目的結果還是不合（不該發生）→ 預設值
        if (JSON.stringify(next) === JSON.stringify(cur)) { next = clone(def.value); fallback = 'default'; }
      } else if (Object.prototype.hasOwnProperty.call(CONSERVATIVE_KEYS, p) && cur !== CONSERVATIVE_KEYS[p]) {
        next = CONSERVATIVE_KEYS[p];
        fallback = 'conservative';
      } else {
        next = clone(def.value);
        fallback = 'default';
        // 整塊換掉：裡面「關掉」性質的開關用保守值（有開關因此被關掉 → default+conservative，說明裡寫清楚）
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
  // 換回替代值還是不合（例：選了 Haas 而預設位址的埠剛好等於伺服器的埠）→ 照舊算錯
  const { errors } = validateSettings(merged);
  const lines = errors.map((e) => `${e.path}：${e.message}`).join('；');
  throw new ConfigError(`config.json 有不正確的設定值（${configPath}）：${lines}`, errors);
}

// 介面語言跟著預設目標語言（只改記憶體，載入不寫檔；下一次任何存檔一起寫進去）：
// - 檔案的 general 沒有布林 uiLangFollow（沒有這個鍵，或值不合、已記警告）→ 遷移一次：介面繁中＋目標繁中才算跟著
//   （用換過替代值後的結果）。其他組合升級後保持固定：介面 en／ja 一定是手動選的（舊預設是 zh-TW），
//   介面繁中＋目標非繁中改成跟著會當場換語言
// - 跟著開著 → uiLang 一律照 targetLang 重算（手改設定檔時以 uiLangFollow 為準）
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

// 一筆替代值紀錄 → 給人看的說明（log 與 --check-config 共用；只有鍵名、原因與用了哪一種替代值，不含值）
function describeFallback(w) {
  const how = w.fallback === 'conservative' ? '退到保守值（關掉／不用快捷鍵）'
    : w.fallback === 'default+conservative' ? '整塊改用預設值，其中的開關已關閉（退到保守值）'
      : w.fallback === 'items' ? '只丟掉清單裡不合的項目、其餘照用'
        : w.fallback === 'ai-default' ? '改用目前所選 AI 的預設模型'
          : w.fallback === 'ai-disabled' ? '停用這個用途（不送給任何 AI）' : '改用預設值';
  return `${w.path} 不正確（${w.message}），這次${how}；檔案裡的原值不會被改掉`;
}

// patch（物件）→ 改到的鍵路徑（逐層展開到不是物件的值）
function patchLeafPaths(patch, prefix = []) {
  const out = [];
  for (const k of Object.keys(patch)) {
    const keys = [...prefix, k];
    if (isPlainObject(patch[k])) out.push(...patchLeafPaths(patch[k], keys));   // 空物件＝沒改到什麼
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
    // 不附 JSON.parse 的原始訊息：V8 會夾帶出錯位置附近的原文，可能含通行碼片段
    throw new ConfigError(`config.json 不是合法的 JSON，請檢查語法（逗號、引號、括號）或刪掉它讓伺服器重新建立：${configPath}`);
  }
  if (!isPlainObject(parsed)) throw new ConfigError(`config.json 內容必須是物件（${configPath}）`);
  return parsed;
}

// 只讀不寫（node server.js --check-config 用）：回 { config, warnings }。
// 檔案不存在 → ConfigError（code CONFIG_NOT_FOUND、missing=true），不建立；其他讀檔錯誤原樣丟出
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

// 讀取 config.json；不存在就建立（含新 token）。讀既有的檔不會寫檔。
// 回傳 { config, created, warnings, preserved }（warnings：用了替代值的鍵；preserved：那些鍵在檔案上的原值，
// 交給 createConfigStore 的 preserved 選項。見 settleConfig）。內容有誤時丟 ConfigError（訊息不含 token）。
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

// 設定儲存器：記憶體中的設定與「讀→合併→驗證→寫→換」整段序列化的更新。
// preserved（選填，loadOrCreateConfig 的回傳）：載入時用了替代值的鍵與它們在檔案上的原值。存檔時這些鍵寫原值
// （記憶體照用替代值），直到某一次存檔改到那個鍵（寫新值，之後不再保留）
function createConfigStore(configPath, initialConfig, { fsp = fs.promises, preserved: initialPreserved = [] } = {}) {
  let current = deepFreeze(clone(initialConfig));
  let chain = Promise.resolve();
  let preserved = Array.isArray(initialPreserved) ? initialPreserved.map((x) => ({ keys: x.keys.slice(), value: clone(x.value) })) : [];

  // 要寫進檔案的內容：驗證過的設定，再把還保留著的原值放回去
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

  // 排隊執行一筆更新：輪到自己時才用 getPatch(目前設定) 取得 patch，再「合併→驗證→寫→換」。
  // patch 應已經過 sanitizePatch 或伺服器層的白名單；這裡再次保護 token／claude
  function enqueue(getPatch, { allowAi = false } = {}) {
    const run = async () => {
      const base = current; // 排到自己時才讀最新設定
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
      // live 的路徑鍵（pythonPath、plamoServerPath、plamoModelPath）與 Haas 的位址、模型名同 token／claude：只從 config.json 讀，任何更新都保留原值
      if (isPlainObject(base.live) && isPlainObject(merged.live)) for (const k of LIVE_LOCAL_KEYS) merged.live[k] = base.live[k];
      // 閱讀方式改了：live.bilingual 跟著寫（還沒更新的舊腳本靠它決定直播字幕要不要顯示原文）
      const mode = isPlainObject(merged.general) ? merged.general.displayMode : undefined;
      const touched = patchLeafPaths(safePatch);
      if (isPlainObject(merged.live) && DISPLAY_MODES.includes(mode) && !(isPlainObject(base.general) && base.general.displayMode === mode)) {
        merged.live.bilingual = mode === 'dual';
        touched.push(['live', 'bilingual']);
      }
      // 介面語言跟著預設目標語言（plans/yakuru-ui-lang-follow.md D1）：
      // ① 只送 uiLang（沒帶 uiLangFollow）且值和目前不同＝手動選了固定語言（舊設定頁）→ 關掉跟著；
      //    值相同不動（整份送回的客戶端不會誤關）
      // ② 存完跟著是開的 → uiLang 照 targetLang 重算（③ 同時送 uiLangFollow:true 與 uiLang 時以跟著為準）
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
        preserved = keep; // 沒寫成：保留清單照舊
        throw err;
      }
      current = deepFreeze(value);
      return { previous: base, settings: current };
    };
    const p = chain.then(run, run);
    chain = p.then(() => undefined, () => undefined); // 鏈不能因單筆失敗而斷
    return p;
  }

  // 部分更新（物件）
  function update(patch) {
    return enqueue(() => patch);
  }

  // 讀了再改：fn(目前設定，已凍結) 同步回傳要套用的 patch；整段「讀→算→驗證→寫檔」都在同一個佇列裡跑完，
  // 不會和其他 update／mutate 交錯。fn 丟錯 → 原樣傳出；回傳的不是物件（含 Promise）或驗證不過 → ConfigError。
  // 兩種失敗都不落盤、記憶體不變。
  function mutate(fn) {
    return enqueue((base) => {
      const patch = fn(base);
      if (patch && typeof patch.then === 'function') {
        Promise.resolve(patch).catch(() => {}); // 不用它的結果，也別留下未處理的 rejection
        throw new ConfigError('設定必須是物件', [{ path: '', message: 'mutate 的 fn 必須同步回傳 patch' }]);
      }
      return patch;
    });
  }

  // 換 AI（同一次寫檔）：五個用途現在的模型記進 saved[舊 AI]，換上 saved[新 AI]（沒存過用預設）；google／plamo 的用途不動。
  // gpt／gemini 沒同意過要帶 accept: true，否則丟 ConfigError、什麼都不改。回傳同 update
  function switchAi(provider, { accept } = {}) {
    return enqueue((base) => {
      const fail = (p, message) => { throw new ConfigError('設定值不正確', [{ path: p, message }]); };
      if (!AI_PROVIDERS.includes(provider)) fail('ai.provider', `必須是下列其中之一：${AI_PROVIDERS.join('、')}`);
      if (accept !== true && !aiAccepted(base, provider)) fail(`ai.accepted.${provider}`, '要先同意才能使用這個 AI');
      const prev = aiProviderOf(base);
      const saved = clone(base.ai.saved);
      // 停用中的用途：檔案上的原選擇記回它那一家，之後同意或換回去時還在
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
