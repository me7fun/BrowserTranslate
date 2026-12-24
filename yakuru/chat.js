'use strict';
// YouTube 聊天室翻譯（plans/yakuru-youtube-chat.md）

const { translateWebpage } = require('./webpage');
const { withChatPhrases } = require('./chat-phrases');
const { PLAMO_MODEL, GOOGLE_MODEL } = require('./config');
const { plamoGlossaryOf } = require('./plamo-translate');
const { HttpError } = require('./security');

const NO_CACHE = Object.freeze({ get: async () => null, set: async () => {} });
const NO_HISTORY = Object.freeze({ add() {} });

function chatEngine(settings) {
  return settings?.chat?.engine === PLAMO_MODEL ? PLAMO_MODEL : GOOGLE_MODEL;
}

function translateChat(body, deps) {
  const settings = deps.store.get();
  if (settings?.chat?.enabled !== true) throw new HttpError(403, 'FEATURE_DISABLED', 'YouTube 聊天室翻譯已在設定裡關閉');
  return withChatPhrases(body, translateWebpage(body, { ...deps, engine: chatEngine(settings), cache: NO_CACHE, history: NO_HISTORY, keepCaps: false }), chatEngine(settings) === PLAMO_MODEL ? plamoGlossaryOf(settings) : []);
}

module.exports = { chatEngine, translateChat };
