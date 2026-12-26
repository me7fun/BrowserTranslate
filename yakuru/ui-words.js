'use strict';
// 常見介面短字對照表（plans/imt-lite-ui-words.md）：Google 引擎翻網頁時，單獨的介面短字沒有上下文常翻錯
// - 限定 kind 的字（UI_WORDS_BY_KIND，plans/imt-lite-short-words.md）：只在那個 kind 才用（run 只在 button 是「執行」）。
// - 頭尾的箭頭（UI_ARROWS，plans/imt-lite-short-words.md）：整段查不到時，剝掉頭尾連續的箭頭與空白再查一次核心詞，命中後箭頭原樣接回。

const UI_WORD_KINDS = Object.freeze(['nav', 'button', 'label']);
const UI_KIND_SET = new Set(UI_WORD_KINDS);

const UI_NAMES_EXACT = new Set(['LINE']);
const UI_NAMES = new Set(['youtube', 'discord', 'github', 'instagram', 'tiktok', 'premium']);

const EN_WORDS = {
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

const JA_WORDS = {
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
  'カート': '購物車',
  'カートに入れる': '加入購物車',
  'カートを見る': '查看購物車',
  'レジに進む': '前往結帳',
  'お気に入り': '我的最愛',
  'マイページ': '我的頁面',
  '注文履歴': '訂單紀錄',
  '数量': '數量',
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

const UI_WORDS = Object.freeze(Object.assign(Object.create(null), EN_WORDS, JA_WORDS));

const byKind = (words) => Object.freeze(Object.assign(Object.create(null), words));
const UI_WORDS_BY_KIND = Object.freeze(Object.assign(Object.create(null), {
  button: byKind({ run: '執行' }),
}));

const UI_ARROWS = Object.freeze(['❯', '❮', '›', '‹', '»', '«', '→', '←', '▶', '◀', '▸', '◂', '➜', '➔', '⟩', '⟨', '>', '<']);
const ARROW_CLASS = `[\\s${UI_ARROWS.join('')}]`;
const ARROW_SPLIT_RE = new RegExp(`^(${ARROW_CLASS}*)([\\s\\S]*?)(${ARROW_CLASS}*)$`);

function normalizeUiWord(text, { lower = true } = {}) {
  if (typeof text !== 'string') return '';
  const s = text.normalize('NFKC').trim().replace(/\s+/g, ' ');
  return lower ? s.toLowerCase() : s;
}

const keepText = (text) => text.trim().replace(/\s+/g, ' ');

function splitUiArrows(s) {
  if (typeof s !== 'string') return null;
  const m = ARROW_SPLIT_RE.exec(s);
  if (!m) return null;
  const [, lead, core, trail] = m;
  if (core === '' || (lead === '' && trail === '')) return null;
  return { lead, core, trail };
}

const NAME = Symbol('name');
function findUiWord(text, kind) {
  const exact = normalizeUiWord(text, { lower: false });
  if (!exact) return null;
  if (UI_NAMES_EXACT.has(exact)) return NAME;
  const key = exact.toLowerCase();
  if (UI_NAMES.has(key)) return NAME;
  if (key in UI_WORDS) return UI_WORDS[key];
  const words = UI_WORDS_BY_KIND[kind];
  return words && key in words ? words[key] : null;
}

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

function keepCapsWord(text, targetLang) {
  if (targetLang !== 'zh-TW' || typeof text !== 'string') return null;
  return /^[A-Z]{2,10}$/.test(text.normalize('NFKC').trim()) ? keepText(text) : null;
}

module.exports = {
  UI_WORD_KINDS, UI_WORDS, UI_WORDS_BY_KIND, UI_NAMES_EXACT, UI_NAMES, UI_ARROWS,
  normalizeUiWord, splitUiArrows, lookupUiWord, keepCapsWord,
};
