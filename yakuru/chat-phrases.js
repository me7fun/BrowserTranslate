'use strict';

const { normalizeTargetLang } = require('./subtitles');

const CHAT_PHRASES = Object.freeze({
  'me too': '我也是',
  same: '我也是',
  'same here': '我也一樣',
  l: '遜',
  gg: 'GG',
  ggs: 'GG',
  'gg wp': 'GG，打得好',
  wp: '打得好',
  gj: '幹得好',
  glhf: '祝好運，玩得開心',
  ez: '太輕鬆了',
  lol: '笑死',
  lmao: '笑死',
  omg: '天啊',
  'oh my god': '我的天啊',
  wtf: '什麼鬼',
  'no way': '不會吧',
  "let's go": '衝啊',
  'lets go': '衝啊',
  "i'm down": '算我一個',
  'im down': '算我一個',
  'he cooked': '他太神了',
  'she cooked': '她太神了',
  'let him cook': '讓他發揮',
  "he's the goat": '他是神',
  'so hype': '超嗨',
  'so cute': '好可愛',
  'so true': '真的',
  'so real': '太真實了',
  'no cap': '不唬爛',
  'skill issue': '太菜了',
  'wait what': '等等，什麼',
  yikes: '傻眼',
  pog: '太神啦',
  poggers: '太神啦',
  idk: '我不知道',
  brb: '馬上回來',
  ty: '謝啦',
  thx: '謝啦',
  tysm: '太感謝了',
  np: '不客氣',
  gn: '晚安',
  'good night': '晚安',
  'good morning': '早安',
  おはよう: '早安',
  こんにちは: '你好',
  こんばんは: '晚安',
  おやすみ: '晚安',
  おつ: '辛苦啦',
  おつかれ: '辛苦了',
  おつかれさま: '辛苦了',
  ありがとう: '謝謝',
  おめでとう: '恭喜',
  かわいい: '好可愛',
  なるほど: '原來如此',
  がんばれ: '加油',
});

function normalizeChatPhrase(text) {
  const s = text.normalize('NFKC').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();
  const tail = /[ .!。]*$/.exec(s)[0];
  return { key: s.slice(0, s.length - tail.length), bangs: '！'.repeat(tail.split('!').length - 1) };
}

function chatPhraseOf(text) {
  const { key, bangs } = normalizeChatPhrase(text);
  return Object.hasOwn(CHAT_PHRASES, key) ? CHAT_PHRASES[key] + bangs : null;
}

function withChatPhrases(body, job, glossary = []) {
  if (normalizeTargetLang(body.targetLang) !== 'zh-TW') return job;
  const own = new Set(glossary.map((g) => normalizeChatPhrase(g.source).key));
  const fixed = new Map(body.items.map((it) => [it.id, own.has(normalizeChatPhrase(it.text).key) ? null : chatPhraseOf(it.text)]));
  const apply = (out) => ({ ...out, items: out.items.map((it) => (fixed.get(it.id) === null ? it : { id: it.id, text: fixed.get(it.id) })) });
  return { ...job, promise: job.promise.then(apply) };
}

module.exports = { CHAT_PHRASES, normalizeChatPhrase, chatPhraseOf, withChatPhrases };
