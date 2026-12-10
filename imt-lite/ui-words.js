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

const UI_WORD_KINDS = Object.freeze(['nav', 'button', 'label']);
const UI_KIND_SET = new Set(UI_WORD_KINDS);

// 區分大小寫的專有名稱（比對 NFKC＋空白正規化後的原文，不轉小寫）
const UI_NAMES_EXACT = new Set(['LINE']);
// 不分大小寫的專有名稱（鍵為小寫）
const UI_NAMES = new Set(['youtube', 'discord', 'github', 'instagram', 'tiktok']);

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

// 比對鍵：非字串回 ''；NFKC＋去頭尾空白＋連續空白壓成一個，lower 為真時再轉小寫
function normalizeUiWord(text, { lower = true } = {}) {
  if (typeof text !== 'string') return '';
  const s = text.normalize('NFKC').trim().replace(/\s+/g, ' ');
  return lower ? s.toLowerCase() : s;
}

// 專有名稱回傳的原文：只去頭尾空白、壓連續空白（不改大小寫、不改全形半形）
const keepText = (text) => text.trim().replace(/\s+/g, ' ');

// 查表：條件不符或沒命中回 null；命中回譯文（專有名稱回原文）
function lookupUiWord(text, kind, targetLang) {
  if (targetLang !== 'zh-TW' || !UI_KIND_SET.has(kind) || typeof text !== 'string') return null;
  const exact = normalizeUiWord(text, { lower: false });
  if (!exact) return null;
  if (UI_NAMES_EXACT.has(exact)) return keepText(text);   // LINE：只認全大寫（全形 ＬＩＮＥ 的 NFKC 也是 LINE）
  const key = exact.toLowerCase();
  if (UI_NAMES.has(key)) return keepText(text);
  return key in UI_WORDS ? UI_WORDS[key] : null;
}

module.exports = { UI_WORD_KINDS, UI_WORDS, UI_NAMES_EXACT, UI_NAMES, normalizeUiWord, lookupUiWord };
