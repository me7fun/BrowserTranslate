'use strict';
const crypto = require('node:crypto');

const NEWLINE = /[\n\r\u2028\u2029]/;
const SPACE = /[\s\uFEFF]+/uy;
const LINE_COMMENT = /\/\/[^\n\r\u2028\u2029]*/uy;
const BLOCK_COMMENT = /\/\*[^]*?\*\//uy;
const WORD = /#?[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*/uy;
const NUMBER = /0[xX][\da-fA-F_]+n?|0[oO][0-7_]+n?|0[bB][01_]+n?|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?[\d_]+)?n?/uy;
const STRING = /'(?:[^'\\\n\r]|\\(?:\r\n|[^]))*'|"(?:[^"\\\n\r]|\\(?:\r\n|[^]))*"/uy;
const REGEX = /\/(?:[^/\\[\n\r\u2028\u2029]|\\[^\n\r\u2028\u2029]|\[(?:[^\]\\\n\r\u2028\u2029]|\\[^\n\r\u2028\u2029])*\])+\/[\p{ID_Continue}$]*/uy;
const TEMPLATE_PART = /[`}](?:[^`\\$]|\\[^]|\$(?!\{))*(?:`|\$\{)/uy;
const PUNCTUATOR = />>>=|\.\.\.|===|!==|\*\*=|<<=|>>=|>>>|&&=|\|\|=|\?\?=|\?\.(?!\d)|=>|==|!=|<=|>=|&&|\|\||\?\?|\+\+|--|\+=|-=|\*=|\/=|%=|&=|\|=|\^=|<<|>>|\*\*|[{}()[\];,<>+\-*/%&|^!~?:=.@]/uy;

const REGEX_AFTER_WORD = new Set(['return', 'typeof', 'instanceof', 'in', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else']);
const AMBIGUOUS_WORD = new Set(['of', 'yield', 'await']);
const HEAD_WORD = new Set(['if', 'while', 'for', 'with']);

function tokenize(text) {
  const tokens = [];
  const open = [];
  let at = 0;
  let newline = false;
  let closedHead = false;
  const fail = (why) => { throw new Error(`外殼雜湊：第 ${text.slice(0, at).split('\n').length} 行${why}：${text.slice(at, at + 40)}`); };
  const match = (re) => {
    re.lastIndex = at;
    const m = re.exec(text);
    return m && m[0];
  };
  const isKeyword = (i, words) => words.has(tokens[i]?.text) && !['.', '?.'].includes(tokens[i - 1]?.text);
  const slashStartsRegex = () => {
    const last = tokens.length - 1;
    if (last < 0) return true;
    const prev = tokens[last];
    if (prev.kind === 'word') {
      if (isKeyword(last, AMBIGUOUS_WORD)) fail('分不出 / 是除號還是正規式');
      return isKeyword(last, REGEX_AFTER_WORD);
    }
    if (prev.kind === 'template') return prev.text.endsWith('${');
    if (prev.kind !== 'punctuator') return false;
    if (prev.text === '}') fail('分不出 / 是除號還是正規式');
    if (prev.text === ')') return closedHead;
    return ![']', '++', '--'].includes(prev.text);
  };
  const push = (kind, value) => {
    tokens.push({ kind, text: value, newline: newline && tokens.length > 0 });
    newline = false;
    at += value.length;
  };

  while (at < text.length) {
    const gap = match(SPACE) || match(LINE_COMMENT) || match(BLOCK_COMMENT);
    if (gap) {
      newline ||= NEWLINE.test(gap);
      at += gap.length;
      continue;
    }
    const c = text[at];
    if (text.startsWith('/*', at)) fail('區塊註解沒有結尾');
    if (c === '`' || (c === '}' && open.at(-1) === '${')) {
      const part = match(TEMPLATE_PART) || fail('樣板字串沒有結尾');
      if (c === '}') open.pop();
      if (part.endsWith('${')) open.push('${');
      push('template', part);
    } else if (c === '"' || c === "'") push('string', match(STRING) || fail('字串沒有結尾'));
    else if (c === '/' && slashStartsRegex()) push('regex', match(REGEX) || fail('正規式沒有結尾'));
    else if (match(WORD)) push('word', match(WORD));
    else if (match(NUMBER)) push('number', match(NUMBER));
    else {
      const p = match(PUNCTUATOR) || fail('有看不懂的字元');
      if (p === '(') open.push(isKeyword(tokens.length - 1, HEAD_WORD) ? 'head(' : '(');
      else if (p === '[' || p === '{') open.push(p);
      else if (p === ')' || p === ']' || p === '}') {
        const opener = open.pop();
        if (opener?.at(-1) !== { ')': '(', ']': '[', '}': '{' }[p]) fail('括號對不起來');
        closedHead = opener === 'head(';
      }
      push('punctuator', p);
    }
  }
  if (open.length) fail('括號或樣板字串沒有結尾');
  return tokens;
}

function shellRegions(src) {
  const regions = [];
  let cur = null;
  for (const l of src.replace(/\r\n/g, '\n').split('\n')) {
    if (/^\/\/ \[shell-begin\]/.test(l)) {
      if (cur) throw new Error('外殼標記不可巢狀');
      cur = [];
    } else if (/^\/\/ \[shell-end\]/.test(l)) {
      if (!cur) throw new Error('多出來的外殼結束標記');
      regions.push(cur.join('\n'));
      cur = null;
    } else if (cur) cur.push(l);
  }
  if (cur) throw new Error('外殼標記有開頭沒結尾');
  return regions;
}

function shellHash(src) {
  const program = shellRegions(src).map((r) => tokenize(r).map((t) => [t.newline, t.text]));
  return crypto.createHash('sha256').update(JSON.stringify(program), 'utf8').digest('hex');
}

module.exports = { tokenize, shellRegions, shellHash };
