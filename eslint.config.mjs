import { noUnlinkedComments } from "./tools/eslint/agent-rules.mjs";

const USERSCRIPT = "yakuru/userscript/translate.user.js";
const FROZEN_OLD_USERSCRIPT = "yakuru/test-fixtures/translate-0.15.18.user.js";

const NOT_CLEANED_YET = [
  "yakuru/component-paths.js",
  "yakuru/components.js",
  "yakuru/config.js",
  "yakuru/image.js",
  "yakuru/plamo-host.js",
  "yakuru/server.js",
  "yakuru/test-fixtures/components-harness.js",
  "yakuru/test-fixtures/fake-component-tool.js",
  "yakuru/test/components-route.test.js",
  "yakuru/test/components.test.js",
  "yakuru/test/config.test.js",
  "yakuru/test/gen-pylock.test.js",
  "yakuru/test/image-http.test.js",
  "yakuru/test/make-release.test.js",
  "yakuru/test/plamo-host.test.js",
  "yakuru/test/security-and-api.test.js",
  "yakuru/test/settings-i18n.test.js",
  "yakuru/tools/gen-pylock.js",
  "yakuru/tools/make-release.js",
];

const PROJECT_DOC_LINKS = [
  "(?<![\\w-])plans/(?:done/)?[\\w.-]+\\.md\\b",
  "(?<![\\w-])docs/knowledge/(?:[\\w-]+/)*[\\w-]+\\.md\\b",
  "(?<![\\w-])docs/knowledge/(?:[\\w-]+/)+[\\w-]+(?![\\w/*<-])",
];

const USERSCRIPT_HEADER = [
  "^ ==/?UserScript==$",
  "^ @(?:name(?::[\\w-]+)?|namespace|version|icon(?:64)?|match|include|run-at|grant|connect|downloadURL|updateURL)\\s",
];

const SECTION_MARKS_SEARCHED_BY_TESTS = [
  "^ \\[shell-(?:begin|end)\\]",
  "^ 純邏輯段",
  "^ 瀏覽器段",
  "^ 分流",
  "^ 載入器（外層啟動器）",
  "^ 快照的 input 區塊：",
  "^ 直播字幕（Twitch",
  "^ 圖片翻譯（游標移到圖上",
  "^ 寫作輔助面板（快速鍵叫出",
  "^ 網頁文字翻譯（懸浮球＋Alt\\+A",
  "^ 輸入框翻譯（輸入框打好字",
  "^ ---- 啟動（閒置）",
  "^ ---- 復原",
];

export default [
  { ignores: ["**/node_modules/", "dist/", ".claude/", FROZEN_OLD_USERSCRIPT] },
  { linterOptions: { reportUnusedDisableDirectives: "off" } },
  { files: ["yakuru/**/*.js"], languageOptions: { sourceType: "commonjs" } },
  { files: [USERSCRIPT], languageOptions: { sourceType: "script" } },
  noUnlinkedComments(["yakuru/**/*.js", "tools/**/*.mjs", "eslint.config.mjs"], { level: "error", allow: PROJECT_DOC_LINKS }),
  noUnlinkedComments(NOT_CLEANED_YET, { level: "warn", allow: PROJECT_DOC_LINKS }),
  noUnlinkedComments([USERSCRIPT], { level: "error", allow: [...PROJECT_DOC_LINKS, ...USERSCRIPT_HEADER, ...SECTION_MARKS_SEARCHED_BY_TESTS] }),
];
