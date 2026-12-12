'use strict';
// 常見介面短字對照表（plans/imt-lite-ui-words.md）：Google 引擎翻網頁時，單獨的介面短字沒有上下文常翻錯
// （Auto→汽車、Home→家、LIVE→居住、Save→節省、カート→大車）。webpage.js 的 translateWebpageGoogle 在讀快取之前先查這張表，
// 命中的直接用表的譯文（不讀快取、不送 Google、不寫快取）。
// - 只在目標繁體中文（zh-TW）、位置類別（kind）是 nav／button／label、整段剛好是表裡的字時才用；
//   帶 units／marks／frag 的段落由呼叫端排除（這裡只看文字、kind、目標語言）
// - 比對鍵：NFKC（全形英數、全形空白、半形片假名統一）＋去頭尾空白＋連續空白壓成一個；一般表與不分大小寫的專有名稱再轉小寫
// - 專有名稱（YouTube、LINE…）回傳送來的原文本身（只去頭尾空白、壓連續空白），不改大小寫、不改全形半形；
//   LINE 只認全大寫（Line／line 在圖表、地址表單、行號是「折線／行」）
// - 不收一詞多義的字（apply、post、watch、order、view、top、contact、account、open、new…，原因見計畫）；
//   要調整就改這個檔，不開放設定、不讓使用者編輯
// - 限定 kind 的字（UI_WORDS_BY_KIND，plans/imt-lite-short-words.md）：只在那個 kind 才用（run 只在 button 是「執行」；
//   nav 的 Run 可能是運動分類）
// - 頭尾的箭頭（UI_ARROWS，plans/imt-lite-short-words.md）：整段查不到時，剝掉頭尾連續的箭頭與空白再查一次核心詞，
//   命中後箭頭原樣接回（Run ❯ → 執行 ❯；名稱回整段原文）。只剝頭尾、只剝箭頭（Save:、More...、+ Add、Home > Docs 照舊查不到）
// - 全大寫單字（keepCapsWord）：webpage.js 在查這張表之後、讀快取之前呼叫，2–10 個 A–Z 的單字原樣回傳（NASA 這類縮寫、機構名）
// - 安全方向：寧可不翻（留原文），不要翻錯——名稱翻錯資訊就沒了（NASA→在），英文短字沒翻讀者還看得懂。規則有疑義一律往不翻定

const UI_WORD_KINDS = Object.freeze(['nav', 'button', 'label']);
const UI_KIND_SET = new Set(UI_WORD_KINDS);

// 區分大小寫的專有名稱（比對 NFKC＋空白正規化後的原文，不轉小寫）
const UI_NAMES_EXACT = new Set(['LINE']);
// 不分大小寫的專有名稱（鍵為小寫；premium：X 側欄等處的方案／服務名，定價頁的方案名也因此留英文——已知取捨）
const UI_NAMES = new Set(['youtube', 'discord', 'github', 'instagram', 'tiktok', 'premium']);

// 英文介面字（鍵為小寫）
const EN_WORDS = {
  // 導覽與分頁
  read: '閱讀',
  home: '首頁',
  menu: '選單',
  'contact us': '聯絡我們',
  help: '說明',
  faq: '常見問題',
  docs: '文件',
  documentation: '文件',
  contents: '目錄',
  more: '更多',
  previous: '上一個',
  prev: '上一個',
  next: '下一個',
  back: '返回',
  'back to top': '回到頂端',
  // 外觀、主題與尺寸
  appearance: '外觀',
  theme: '主題',
  auto: '自動',
  automatic: '自動',
  light: '淺色',
  dark: '深色',
  'light mode': '淺色模式',
  'dark mode': '深色模式',
  small: '小',
  large: '大',
  standard: '標準',
  wide: '寬',
  // 操作與顯示控制
  default: '預設',
  show: '顯示',
  hide: '隱藏',
  'show more': '顯示更多',
  'show less': '顯示較少',
  expand: '展開',
  collapse: '收合',
  save: '儲存',
  close: '關閉',
  reset: '重設',
  refresh: '重新整理',
  search: '搜尋',
  filter: '篩選',
  sort: '排序',
  copy: '複製',
  print: '列印',
  submit: '送出',
  'load more': '載入更多',
  // 互動、帳號與購物（talk、live：使用者實際看到翻成「演講」「居住」；演講活動、音樂網站上可能不完全貼切，已知取捨）
  talk: '討論',
  live: '直播',
  follow: '追蹤',
  following: '追蹤中',
  settings: '設定',
  preferences: '偏好設定',
  language: '語言',
  profile: '個人檔案',
  'sign in': '登入',
  'log in': '登入',
  login: '登入',
  'sign out': '登出',
  'log out': '登出',
  logout: '登出',
  'sign up': '註冊',
  cart: '購物車',
  'add to cart': '加入購物車',
  checkout: '結帳',
  bookmarks: '書籤',
};

// 日文介面字（NFKC 正規化後的寫法）
const JA_WORDS = {
  // 導覽與分頁
  'ホーム': '首頁',
  'トップページ': '首頁',
  'トップへ戻る': '回到頂端',
  'メニュー': '選單',
  'ヘルプ': '說明',
  'よくある質問': '常見問題',
  'お問い合わせ': '聯絡我們',
  '目次': '目錄',
  '前へ': '上一個',
  '次へ': '下一個',
  '戻る': '返回',
  'もっと見る': '查看更多',
  'すべて見る': '查看全部',
  // 購物與電商
  'カート': '購物車',
  'カートに入れる': '加入購物車',
  'カートを見る': '查看購物車',
  'レジに進む': '前往結帳',
  'お気に入り': '我的最愛',
  'マイページ': '我的頁面',
  '注文履歴': '訂單紀錄',
  '数量': '數量',
  // 帳號與操作
  'ログイン': '登入',
  'ログアウト': '登出',
  '新規登録': '註冊',
  '設定': '設定',
  '検索': '搜尋',
  '絞り込み': '篩選',
  '並び替え': '排序',
  '保存': '儲存',
  '共有': '分享',
  'フォロー': '追蹤',
  'フォロー中': '追蹤中',
  '閉じる': '關閉',
};

// 無原型（toString、constructor 之類不會誤命中）、凍結
const UI_WORDS = Object.freeze(Object.assign(Object.create(null), EN_WORDS, JA_WORDS));

// 限定 kind 的介面字（鍵為小寫）：只在該 kind 命中；不進一般表。無原型、凍結（內層也是）
const byKind = (words) => Object.freeze(Object.assign(Object.create(null), words));
const UI_WORDS_BY_KIND = Object.freeze(Object.assign(Object.create(null), {
  button: byKind({ run: '執行' }),
}));

// 頭尾可剝的箭頭（最後兩個是 ASCII 的 > <）。不含 : . … + × - | / · 等其他符號
const UI_ARROWS = Object.freeze(['❯', '❮', '›', '‹', '»', '«', '→', '←', '▶', '◀', '▸', '◂', '➜', '➔', '⟩', '⟨', '>', '<']);
const ARROW_CLASS = `[\\s${UI_ARROWS.join('')}]`;   // 都是不必跳脫的單一 BMP 字元
const ARROW_SPLIT_RE = new RegExp(`^(${ARROW_CLASS}*)([\\s\\S]*?)(${ARROW_CLASS}*)$`);

// 比對鍵：非字串回 ''；NFKC＋去頭尾空白＋連續空白壓成一個，lower 為真時再轉小寫
function normalizeUiWord(text, { lower = true } = {}) {
  if (typeof text !== 'string') return '';
  const s = text.normalize('NFKC').trim().replace(/\s+/g, ' ');
  return lower ? s.toLowerCase() : s;
}

// 專有名稱回傳的原文：只去頭尾空白、壓連續空白（不改大小寫、不改全形半形）
const keepText = (text) => text.trim().replace(/\s+/g, ' ');

// 拆出頭尾的箭頭（s＝已經 keepText 過的字串）：回 { lead, core, trail }——lead／trail＝開頭／結尾連續的「箭頭或空白」（原樣保留，含空白），
// core＝中間。核心是空的（整段只有箭頭與空白）或頭尾都沒有箭頭（不用走這條路；箭頭在中間的 Home > Docs 也是這樣）→ null。
// 安全方向：寧可不翻——只剝頭尾、只剝 UI_ARROWS，剝完的核心詞還要整段命中表才算數，其餘一律照舊查不到（交給快取／Google）
function splitUiArrows(s) {
  if (typeof s !== 'string') return null;
  const m = ARROW_SPLIT_RE.exec(s);
  if (!m) return null;
  const [, lead, core, trail] = m;
  if (core === '' || (lead === '' && trail === '')) return null;
  return { lead, core, trail };
}

// 整段查表（名稱集 → 一般表 → 限定 kind 的表）：沒命中回 null；名稱回 NAME（由呼叫端回原文）；其餘回譯文
const NAME = Symbol('name');
function findUiWord(text, kind) {
  const exact = normalizeUiWord(text, { lower: false });
  if (!exact) return null;
  if (UI_NAMES_EXACT.has(exact)) return NAME;   // LINE：只認全大寫（全形 ＬＩＮＥ 的 NFKC 也是 LINE）
  const key = exact.toLowerCase();
  if (UI_NAMES.has(key)) return NAME;
  if (key in UI_WORDS) return UI_WORDS[key];
  const words = UI_WORDS_BY_KIND[kind];
  return words && key in words ? words[key] : null;
}

// 查表：條件不符或沒命中回 null；命中回譯文（專有名稱回原文）。
// 先查整段（結果和加箭頭規則之前相同）；查不到才剝頭尾箭頭查核心詞：名稱 → 整段原文；譯名 → 箭頭原樣接回（lead＋譯文＋trail）
function lookupUiWord(text, kind, targetLang) {
  if (targetLang !== 'zh-TW' || !UI_KIND_SET.has(kind) || typeof text !== 'string') return null;
  const whole = findUiWord(text, kind);
  if (whole === NAME) return keepText(text);
  if (whole !== null) return whole;
  const parts = splitUiArrows(keepText(text));
  if (!parts) return null;
  const core = findUiWord(parts.core, kind);
  if (core === NAME) return keepText(text);
  return core === null ? null : parts.lead + core + parts.trail;
}

// 全大寫單字原樣回傳（NASA、UNESCO 這類縮寫、機構名；Google 單獨翻常翻錯，NASA→在）：目標 zh-TW、NFKC＋去頭尾空白後
// 整段是 2–10 個 A–Z → 回原文（keepText：不改全形半形）；否則 null。kind 不限；帶 units／marks／frag 的段由呼叫端排除。
// 安全方向：寧可不翻（留原文），不要翻錯。已知不處理——
// - 往安全方向錯（該翻沒翻）：網頁原始碼本來就寫成全大寫的一般字（SALE、NEWS、ABOUT、NOTE、WARNING、OK、YES、NO…）留英文；
//   heading 或沒帶 kind 的 HOME、MENU、FAQ（對照表只套 nav／button／label，表優先）留英文。CSS 轉的大寫不受影響（腳本送原始碼的字）
// - 往危險方向錯（照樣交給 Google、和修改前一樣）：帶數字或符號的大寫字（AT&T、COVID-19、F1、3D）、單一字母（X）、
//   超過 10 個字母的全大寫字、小寫或首字大寫的名稱（Grok、jawed）、多字名稱（NASA TV）
// - 其他目標語言不套（那些語言沒有對照表優先，HOME／MENU 會從翻對變成不翻）
function keepCapsWord(text, targetLang) {
  if (targetLang !== 'zh-TW' || typeof text !== 'string') return null;
  return /^[A-Z]{2,10}$/.test(text.normalize('NFKC').trim()) ? keepText(text) : null;
}

module.exports = {
  UI_WORD_KINDS, UI_WORDS, UI_WORDS_BY_KIND, UI_NAMES_EXACT, UI_NAMES, UI_ARROWS,
  normalizeUiWord, splitUiArrows, lookupUiWord, keepCapsWord,
};
