'use strict';
// PreToolUse hook：擋下違反協作規則的 Bash／PowerShell 指令（plans/claude-guard-checks.md）。
// 這是防手滑，不是防惡意繞過：判斷不了、自己出錯，一律放行。
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SERVER_PORT = 8787;
const GIT_TIMEOUT_MS = 2000;
const NETSTAT_TIMEOUT_MS = 2000;
const PROCESS_LIST_TIMEOUT_MS = 8000;
const WORTH_PARSING = /git|\bgh\b|\bpy|python|kill|stop-process|\bspps\b/i;

class Unparsable extends Error {}

// ---- 解析：把指令拆成「實際執行的指令」，引號與 heredoc 的內容不會被當成指令 ----
// 指令＝{ words, pipeline }；字＝{ text, quoted, dynamic, subs }，subs 是字裡面 $(…)、(…)、{…} 的指令清單

function newWord() {
  return { text: '', quoted: false, dynamic: false, subs: [] };
}

class CommandList {
  constructor() {
    this.commands = [];
    this.startCommand();
    this.pipeline = [];
  }

  startCommand() {
    this.current = { words: [], redirects: [], group: null, invoked: false };
  }

  endCommand({ piped = false } = {}) {
    if (this.current.words.length || this.current.group || this.current.redirects.length) {
      this.current.pipeline = this.pipeline;
      this.pipeline.push(this.current);
      this.commands.push(this.current);
    }
    this.startCommand();
    if (!piped) this.pipeline = [];
  }

  get isEmpty() {
    return !this.current.words.length && !this.current.group;
  }

  // 重新導向的目標不是參數，但裡面的 $(…) 照樣會執行
  addRedirect(target) {
    if (target.subs.length) this.current.redirects.push(target);
  }
}

class BashParser {
  constructor(src) {
    this.src = src;
    this.i = 0;
    this.heredocs = [];
  }

  at(text) {
    return this.src.startsWith(text, this.i);
  }

  parseList(closer) {
    const list = new CommandList();
    while (this.i < this.src.length) {
      const c = this.src[this.i];
      if (c === '\n') { this.i += 1; list.endCommand(); this.skipHeredocBodies(); continue; }
      if (/\s/.test(c)) { this.i += 1; continue; }
      if (this.at('\\\n') || this.at('\\\r\n')) { this.i = this.src.indexOf('\n', this.i) + 1; continue; }
      if (c === '#') { this.skipLine(); continue; }
      if (c === ')') {
        this.i += 1;
        list.endCommand();
        if (closer === ')') return list.commands;
        continue;
      }
      if (this.redirection(list)) continue;
      if (this.at('&&') || this.at('||')) { this.i += 2; list.endCommand(); continue; }
      if (c === '|') { this.i += this.at('|&') ? 2 : 1; list.endCommand({ piped: true }); continue; }
      if (c === ';' || c === '&') { this.i += 1; list.endCommand(); continue; }
      if (c === '(') { this.openParen(list); continue; }
      list.current.words.push(this.word());
    }
    if (closer) throw new Unparsable('括號沒有收尾');
    list.endCommand();
    return list.commands;
  }

  openParen(list) {
    if (this.at('((')) { this.skipBalanced('(', ')'); return; }
    this.i += 1;
    if (list.isEmpty) { list.current.group = this.parseList(')'); return; }
    if (/^\s*\)/.test(this.src.slice(this.i, this.i + 20))) {
      this.i = this.src.indexOf(')', this.i) + 1;
      list.startCommand();
      return;
    }
    throw new Unparsable('看不懂的括號');
  }

  skipLine() {
    const end = this.src.indexOf('\n', this.i);
    this.i = end < 0 ? this.src.length : end;
  }

  skipBalanced(open, close) {
    let depth = 0;
    for (; this.i < this.src.length; this.i += 1) {
      if (this.src[this.i] === open) depth += 1;
      else if (this.src[this.i] === close) {
        depth -= 1;
        if (depth === 0) { this.i += 1; return; }
      }
    }
    throw new Unparsable('括號沒有收尾');
  }

  redirection(list) {
    const m = /^(?:\d*(?:<<<|<<-|<<|<>|<&|>>|>&|>\||<(?!\()|>(?!\())|&>>|&>)/.exec(this.src.slice(this.i, this.i + 20));
    if (!m) return false;
    this.i += m[0].length;
    while (this.src[this.i] === ' ' || this.src[this.i] === '\t') this.i += 1;
    if (this.i >= this.src.length || /[\n;&|)]/.test(this.src[this.i])) return true;
    const target = this.word();
    if (/<<-?$/.test(m[0]) && !m[0].endsWith('<<<')) this.heredocs.push({ delimiter: target.text, stripTabs: m[0].endsWith('-') });
    else list.addRedirect(target);
    return true;
  }

  skipHeredocBodies() {
    for (const { delimiter, stripTabs } of this.heredocs.splice(0)) {
      while (this.i < this.src.length) {
        const start = this.i;
        this.skipLine();
        const line = this.src.slice(start, this.i).replace(/\r$/, '');
        this.i += 1;
        if ((stripTabs ? line.replace(/^\t+/, '') : line) === delimiter) break;
      }
    }
  }

  word() {
    const word = newWord();
    while (this.i < this.src.length) {
      const c = this.src[this.i];
      if (/[\s;&|)]/.test(c)) break;
      if (c === '<' || c === '>') {
        if (this.src[this.i + 1] !== '(') break;
        this.i += 2;
        word.dynamic = true;
        word.subs.push(this.parseList(')'));
      } else if (c === '(') {
        if (!word.text.endsWith('=')) break;
        this.skipBalanced('(', ')');
        word.dynamic = true;
      } else if (c === '\\') {
        if (!this.at('\\\n')) word.text += this.src[this.i + 1] || '';
        this.i += 2;
      } else if (c === "'") {
        word.quoted = true;
        word.text += this.until("'");
      } else if (c === '"') {
        this.doubleQuoted(word);
      } else if (!this.expansion(word)) {
        word.text += c;
        this.i += 1;
      }
    }
    return word;
  }

  until(quote) {
    const end = this.src.indexOf(quote, this.i + 1);
    if (end < 0) throw new Unparsable('引號沒有收尾');
    const text = this.src.slice(this.i + 1, end);
    this.i = end + 1;
    return text;
  }

  doubleQuoted(word) {
    word.quoted = true;
    this.i += 1;
    while (this.i < this.src.length) {
      const c = this.src[this.i];
      if (c === '"') { this.i += 1; return; }
      if (c === '\\') {
        const next = this.src[this.i + 1] || '';
        if (next !== '\n') word.text += /["\\$`]/.test(next) ? next : c + next;
        this.i += 2;
      } else if (!this.expansion(word, { inQuotes: true })) {
        word.text += c;
        this.i += 1;
      }
    }
    throw new Unparsable('引號沒有收尾');
  }

  expansion(word, { inQuotes = false } = {}) {
    if (this.src[this.i] === '`') {
      const m = /^`((?:[^`\\]|\\[\s\S])*)`/.exec(this.src.slice(this.i));
      if (!m) throw new Unparsable('反引號沒有收尾');
      this.i += m[0].length;
      word.dynamic = true;
      word.subs.push(new BashParser(m[1].replace(/\\([`\\$])/g, '$1')).parseList());
      return true;
    }
    if (this.src[this.i] !== '$') return false;
    const next = this.src[this.i + 1] || '';
    if (this.at('$((')) {
      this.i += 1;
      this.skipBalanced('(', ')');
    } else if (next === '(') {
      this.i += 2;
      word.subs.push(this.parseList(')'));
    } else if (next === '{') {
      this.i += 1;
      this.skipBalanced('{', '}');
    } else if (next === "'" && !inQuotes) {
      const m = /^\$'((?:[^'\\]|\\[\s\S])*)'/.exec(this.src.slice(this.i));
      if (!m) throw new Unparsable('引號沒有收尾');
      this.i += m[0].length;
      word.quoted = true;
    } else {
      const m = /^\$(?:\w+|[!@#?$*-])/.exec(this.src.slice(this.i, this.i + 200));
      if (!m) return false;
      this.i += m[0].length;
      word.text += m[0];
    }
    word.dynamic = true;
    return true;
  }
}

const definesFunction = ({ words }) => words.length > 0 && !words[0].quoted && /^(function|filter)$/i.test(words[0].text);

class PowerShellParser {
  constructor(src) {
    this.src = src.replace(/\r\n/g, '\n');
    this.i = 0;
  }

  at(text) {
    return this.src.startsWith(text, this.i);
  }

  parseList(closer) {
    const list = new CommandList();
    while (this.i < this.src.length) {
      const c = this.src[this.i];
      if (c === '\n' && definesFunction(list.current)) { this.i += 1; continue; }
      if (c === '\n' || c === ';') { this.i += 1; list.endCommand(); continue; }
      if (/\s/.test(c)) { this.i += 1; continue; }
      if (this.at('`\n')) { this.i += 2; continue; }
      if (this.at('<#')) { this.skipPast('#>'); continue; }
      if (c === '#') { this.skipLine(); continue; }
      if (c === ')' || c === '}') {
        this.i += 1;
        list.endCommand();
        if (closer === c) return list.commands;
        continue;
      }
      if (this.at('&&') || this.at('||')) { this.i += 2; list.endCommand(); continue; }
      if (c === '|') { this.i += 1; list.endCommand({ piped: true }); continue; }
      if (c === '&') {
        this.i += 1;
        if (list.isEmpty) list.current.invoked = true;
        else list.endCommand();
        continue;
      }
      const redirect = /^[\d*]?>>?(?:&\d)?[ \t]*/.exec(this.src.slice(this.i, this.i + 40));
      if (redirect) {
        this.i += redirect[0].length;
        if (!redirect[0].includes('&') && /[^\s;|)}]/.test(this.src[this.i] || ' ')) list.addRedirect(this.word());
        continue;
      }
      list.current.words.push(this.word());
      if (definesFunction(list.current) && list.current.words.at(-1).hasBlock) list.endCommand();
    }
    if (closer) throw new Unparsable('括號沒有收尾');
    list.endCommand();
    return list.commands;
  }

  skipLine() {
    const end = this.src.indexOf('\n', this.i);
    this.i = end < 0 ? this.src.length : end;
  }

  skipPast(text) {
    const end = this.src.indexOf(text, this.i);
    if (end < 0) throw new Unparsable(`找不到 ${text}`);
    this.i = end + text.length;
  }

  word() {
    const word = newWord();
    const start = this.i;
    while (this.i < this.src.length) {
      const c = this.src[this.i];
      if (/[\s;|&)}]/.test(c) || (c === '>' && this.i > start)) break;
      const hereString = /^@(['"])[ \t]*\n/.exec(this.src.slice(this.i, this.i + 80));
      if (hereString) {
        word.quoted = true;
        this.i += hereString[0].length - 1;
        this.skipPast(`\n${hereString[1]}@`);
      } else if (c === '`') {
        if (!this.at('`\n')) word.text += this.src[this.i + 1] || '';
        this.i += 2;
      } else if (c === "'") {
        const m = /^'((?:[^']|'')*)'/.exec(this.src.slice(this.i));
        if (!m) throw new Unparsable('引號沒有收尾');
        word.quoted = true;
        word.text += m[1].replace(/''/g, "'");
        this.i += m[0].length;
      } else if (c === '"') {
        this.doubleQuoted(word);
      } else if (c === '(' || c === '{') {
        this.nested(word);
      } else {
        if (c === '$') word.dynamic = true;
        if (this.at('${')) { this.skipPast('}'); continue; }
        word.text += c;
        this.i += 1;
      }
    }
    return word;
  }

  nested(word) {
    const closer = this.src[this.i] === '(' ? ')' : '}';
    this.i += 1;
    word.dynamic = true;
    if (closer === '}') word.hasBlock = true;
    word.subs.push(this.parseList(closer));
  }

  doubleQuoted(word) {
    word.quoted = true;
    this.i += 1;
    while (this.i < this.src.length) {
      const c = this.src[this.i];
      if (c === '"' && this.src[this.i + 1] !== '"') { this.i += 1; return; }
      if (c === '`' || c === '"') {
        word.text += this.src[this.i + 1] || '';
        this.i += 2;
      } else if (this.at('$(')) {
        this.i += 1;
        this.nested(word);
      } else {
        if (/^\$[\w{]/.test(this.src.slice(this.i, this.i + 2))) word.dynamic = true;
        word.text += c;
        this.i += 1;
      }
    }
    throw new Unparsable('引號沒有收尾');
  }
}

// ---- 共用 ----

const BASH_KEYWORDS = new Set(['then', 'do', 'else', 'if', 'elif', 'while', 'until', '!', '{', '}', 'time']);
const WRAPPERS = new Set(['command', 'builtin', 'exec', 'nohup', 'env', 'winpty', 'timeout']);
const ASSIGNMENT = /^[A-Za-z_]\w*=/;

function programName(text) {
  return text.split(/[\\/]/).pop().toLowerCase().replace(/\.(exe|cmd)$/, '');
}

function resolveBash(words) {
  const rest = [...words];
  const assigned = [];
  const dropAssignments = () => {
    while (rest.length && ASSIGNMENT.test(rest[0].text)) assigned.push(rest.shift().text.split('=')[0]);
  };
  while (rest.length && BASH_KEYWORDS.has(rest[0].text) && !rest[0].quoted) rest.shift();
  dropAssignments();
  while (rest.length && WRAPPERS.has(programName(rest[0].text))) {
    const wrapper = programName(rest.shift().text);
    while (rest.length && /^-/.test(rest[0].text)) {
      const option = rest.shift().text;
      if (wrapper === 'command' && /^-p?[vV]/.test(option)) return { rest: [], assigned };
      if (wrapper === 'timeout' && /^-[ks]$/.test(option)) rest.shift();
    }
    if (wrapper === 'timeout') rest.shift();
    dropAssignments();
  }
  return { rest, assigned };
}

function resolvePowerShell(words, invoked) {
  const rest = [...words];
  if (rest.length > 2 && /^(\[[^\]]+\])?\$/.test(rest[0].text) && /^[+]?=$/.test(rest[1].text)) rest.splice(0, 2);
  if (rest.length && rest[0].text === '.' && !rest[0].quoted) rest.shift();
  if (rest.length && rest[0].quoted && !invoked) rest.length = 0;
  return { rest, assigned: [] };
}

function resolveCommand(command, shell) {
  const { rest, assigned } = shell === 'bash' ? resolveBash(command.words) : resolvePowerShell(command.words, command.invoked);
  if (!rest.length || rest[0].dynamic) return { name: null, args: rest.slice(1), assigned };
  return { name: programName(rest[0].text), args: rest.slice(1), assigned };
}

function resolveDir(word, base, shell, env) {
  if (!word || word.dynamic) return null;
  let text = word.text;
  if (/^~(?=$|[\\/])/.test(text) && !word.quoted) text = env.home + text.slice(1);
  else if (shell === 'bash' && process.platform === 'win32' && text.startsWith('/')) {
    const drive = /^\/([a-zA-Z])(?=\/|$)/.exec(text);
    if (drive) text = `${drive[1]}:\\${text.slice(3)}`;
    else if (/^\/tmp(?=\/|$)/.test(text)) text = env.tmp + text.slice(4);
    else return null;
  }
  if (!base && !path.isAbsolute(text)) return null;
  return path.resolve(base || '', text);
}

const deny = (reason) => ({ decision: 'deny', reason });
const ask = (reason) => ({ decision: 'ask', reason });
const optionBefore = (args, pattern) => {
  for (const { text } of args) {
    if (text === '--') return false;
    if (pattern.test(text)) return true;
  }
  return false;
};

// ---- python 從標準輸入讀程式 ----

// 'dash'＝第一個非選項參數是 -；'bare'＝沒給要跑的東西；null＝有腳本、-c、-m 或只是查版本
function pythonStdin(args) {
  for (let i = 0; i < args.length; i += 1) {
    const { text } = args[i];
    if (text === '-') return 'dash';
    if (!text.startsWith('-')) return null;
    if (/^-[bBdEiIOPqRsStuvx]*[WX]./.test(text)) continue; // 值黏在 -W、-X 後面
    if (/^--(version|help|list)/.test(text) || /^-(V(?!:)|h|\?|0)/.test(text) || /^-[A-Za-z]*[cm]/.test(text)) return null;
    if (/^(-[A-Za-z]*[WX]|--check-hash-based-pycs)$/.test(text)) i += 1;
  }
  return 'bare';
}

function checkPython({ name, args }, { background }) {
  const stdin = /^(python[\d.]*|py)$/.test(name) && pythonStdin(args);
  if (stdin === 'dash') {
    return deny('擋下：`python -` 會讓 Python 從標準輸入讀程式；在這裡（Git Bash、背景執行）標準輸入常接不上，會變成互動模式、不結束又一直印錯誤。'
      + '請改用 python -c "…"，或先把程式寫成檔再執行（docs/knowledge/pitfalls/background-python-stdin-repl.md）。');
  }
  if (stdin !== 'bare' || !background) return null;
  return deny('背景執行的指令不要從標準輸入（heredoc、管線）餵程式給 python，也不要單獨執行 python：寫壞時會進互動模式，背景沒有主控台，會永遠不結束、輸出檔每小時長約 5 GB。'
    + '請先把程式寫成檔，再用 python <檔> 執行；一行的可以用 python -c "…"（docs/knowledge/pitfalls/background-python-stdin-repl.md）。');
}

// ---- git 與 gh ----

const GIT_WRITES = new Set(['commit', 'merge', 'checkout', 'switch', 'restore', 'reset', 'rebase', 'cherry-pick', 'revert', 'am', 'stash', 'clean', 'add', 'apply', 'rm', 'mv']);
const DRY_RUN = /^(--dry-run|-[a-zA-Z]*n[a-zA-Z]*)$/;
const GIT_READ_ONLY = {
  clean: (args) => optionBefore(args, DRY_RUN),
  add: (args) => optionBefore(args, DRY_RUN),
  rm: (args) => optionBefore(args, DRY_RUN),
  mv: (args) => optionBefore(args, DRY_RUN),
  commit: (args) => optionBefore(args, /^--dry-run$/),
  stash: (args) => /^(list|show)$/.test(args[0] ? args[0].text : ''),
  apply: (args) => optionBefore(args, /^--(check|stat|numstat|summary)$/) && !optionBefore(args, /^--apply$/),
};

function parseGit({ args, assigned }, scope, shell, env) {
  let dir = scope.cwd;
  let i = 0;
  for (; i < args.length && args[i].text.startsWith('-'); i += 1) {
    const { text } = args[i];
    if (text === '-C') {
      i += 1;
      dir = resolveDir(args[i], dir, shell, env);
    } else if (/^--git-dir(=|$)/.test(text)) {
      const value = text.includes('=') ? { ...args[i], text: text.slice('--git-dir='.length) } : args[i += 1];
      const gitDir = resolveDir(value, dir, shell, env);
      dir = gitDir && path.basename(gitDir) === '.git' ? path.dirname(gitDir) : null;
    } else if (/^(-c|--work-tree|--namespace|--config-env|--super-prefix)$/.test(text)) i += 1;
  }
  if (assigned.some((name) => /^GIT_(DIR|WORK_TREE)$/.test(name))) dir = null;
  const sub = args[i];
  if (!sub || sub.dynamic) return null;
  return { sub: sub.text, args: args.slice(i + 1), dir: dir && env.isDir(dir) ? dir : null };
}

function checkMainFolderWrite({ sub, args, dir }, env) {
  const isPull = sub === 'pull';
  if (!isPull && !GIT_WRITES.has(sub)) return null;
  if (isPull && optionBefore(args, /^--ff-only$/)) return null;
  if (GIT_READ_ONLY[sub] && GIT_READ_ONLY[sub](args)) return null;
  if (!dir || env.repoOf(dir) !== 'main') return null;
  const main = env.mainRoot.replace(/\\/g, '/');
  if (isPull) return deny(`主資料夾（${main}）只允許 git pull --ff-only：一般的 pull 會在主資料夾產生合併。請加上 --ff-only；合不起來時到 .claude/worktrees/ 的 worktree 處理。`);
  return deny(`git ${sub} 會改動主資料夾（${main}）的工作區、索引或分支，其他對話也在用它。主資料夾只允許 git pull --ff-only 跟上 origin/main；`
    + `請改在 .claude/worktrees/ 的 worktree 裡做：git -C "${main}/.claude/worktrees/<名稱>" ${sub} …（還沒有 worktree 就先 git worktree add）。`);
}

const TAG_REASON = (what) => ask(`${what}：打 tag、推 tag、開或改 GitHub Release 之前要先得到使用者同意。請使用者確認後再執行；沒有人能按確認的環境會等於擋下，請把這一步寫進回報交給使用者。`);

function changesTags(args) {
  let positional = false;
  for (let i = 0; i < args.length; i += 1) {
    const { text } = args[i];
    if (/^(-l|--list|-n\d*|-v|--verify|--contains|--no-contains|--points-at|--merged|--no-merged|--column)(=|$)/.test(text)) return false;
    if (/^(--sort|--format)$/.test(text)) i += 1;
    else if (/^(-d|--delete)$/.test(text) || !text.startsWith('-')) positional = true;
  }
  return positional;
}

function pushesTags(args, dir, env) {
  if (optionBefore(args, /^(--dry-run|-n)$/)) return false;
  if (optionBefore(args, /^(--tags|--follow-tags|--mirror)$/)) return true;
  const positional = [];
  for (let i = 0; i < args.length; i += 1) {
    if (/^(-o|--push-option|--receive-pack|--exec|--repo)$/.test(args[i].text)) i += 1;
    else if (!args[i].text.startsWith('-')) positional.push(args[i]);
  }
  const refspecs = positional.slice(1).filter((w) => !w.dynamic).map((w) => w.text);
  const names = refspecs.flatMap((r) => r.replace(/^\+/, '').split(':')).filter(Boolean);
  if (refspecs[0] === 'tag' || names.some((n) => n.startsWith('refs/tags/'))) return true;
  const candidates = names.filter((n) => n !== 'HEAD' && !n.startsWith('refs/'));
  if (!candidates.length) return false;
  const tags = attempt(() => env.localTags(dir)) || [];
  return candidates.some((n) => tags.includes(n));
}

function checkTags({ sub, args, dir }, env) {
  if ((sub !== 'tag' && sub !== 'push') || !dir || env.repoOf(dir) === 'other') return null;
  if (sub === 'tag') return changesTags(args) ? TAG_REASON('這個指令會建立、改動或刪除 tag') : null;
  return pushesTags(args, dir, env) ? TAG_REASON('這個指令會推送或刪除遠端的 tag') : null;
}

function checkGit(command, context) {
  if (command.name !== 'git') return null;
  const git = parseGit(command, context.scope, context.shell, context.env);
  if (!git || optionBefore(git.args, /^(--help|-h)$/)) return null;
  return checkMainFolderWrite(git, context.env) || checkTags(git, context.env);
}

function checkRelease({ name, args }, { scope, env }) {
  if (name !== 'gh') return null;
  const words = [];
  let otherRepo = false;
  for (let i = 0; i < args.length && words.length < 2; i += 1) {
    if (/^(-R|--repo)$/.test(args[i].text)) { otherRepo = true; i += 1; } else if (!args[i].text.startsWith('-')) words.push(args[i].text);
  }
  if (words[0] !== 'release' || !/^(create|delete|edit|upload)$/.test(words[1] || '')) return null;
  if (optionBefore(args, /^(--help|-h)$/)) return null;
  if (!otherRepo && (!scope.cwd || !env.isDir(scope.cwd) || env.repoOf(scope.cwd) === 'other')) return null;
  return TAG_REASON(`gh release ${words[1]} 會改動 GitHub Release`);
}

// ---- 結束行程 ----

const KILL_BY_NAME = '不要依名稱（或依 8787 埠）結束 node：會連使用者正在用的 8787 伺服器與別的對話的行程一起結束。'
  + '只結束自己啟動的那個行程：背景工作用停背景工作的工具，或給明確的行程編號；其他 node 要先把命令列列給使用者確認。';
const KILL_TREE = '不要用 taskkill /T：它只看父行程編號認後代，編號被重用時會結束無關的行程（包括使用者的 8787 伺服器）。'
  + '請只結束自己啟動的那個行程（taskkill /PID <編號> /F），後代逐一確認後再結束（docs/knowledge/pitfalls/windows-taskkill-tree.md）。';

const PS_KILL = /^(stop-process|spps|kill)$/;
const PS_FOREACH = /^(foreach-object|foreach|%)$/;
const PS_WHERE = /^(where-object|where|\?)$/;

function isNodeName(text) {
  const pattern = text.trim().replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  const re = new RegExp(`^${pattern}$`, 'i');
  return re.test('node') || re.test('node.exe');
}

const listItems = (word) => word.text.split(',').filter(Boolean);
const numbers = (words) => words.filter((w) => !w.dynamic).flatMap(listItems).filter((t) => /^\d+$/.test(t)).map(Number);

function psArguments(args) {
  const named = {};
  const positional = [];
  let current = null;
  let previousEndsWithComma = false;
  for (const word of args) {
    const m = word.quoted ? null : /^-([A-Za-z]+)(?::(.*))?$/.exec(word.text);
    if (m) {
      current = m[1].toLowerCase();
      named[current] = m[2] ? [{ ...word, text: m[2] }] : [];
    } else if (current && (!named[current].length || previousEndsWithComma || word.text.startsWith(','))) named[current].push(word);
    else { current = null; positional.push(word); }
    previousEndsWithComma = word.text.endsWith(',');
  }
  const SWITCHES = ['force', 'passthru', 'whatif'];
  for (const name of SWITCHES) if (named[name]) positional.push(...named[name]);
  return { named, positional, get: (pattern) => Object.keys(named).filter((k) => pattern.test(k)).flatMap((k) => named[k]) };
}

// 只有明寫的 $true、1（可包括號）算數；變數之類看不出值的不算
function isExplicitTrue(word) {
  if (!word) return false;
  if (!word.subs.length) return /^(\$true|1)$/i.test(word.text);
  const [sub] = word.subs;
  return word.subs.length === 1 && /^\$?$/.test(word.text) && sub.length === 1 && sub[0].words.length === 1 && isExplicitTrue(sub[0].words[0]);
}

// -WhatIf 沒帶冒號就是預演；帶冒號的值可能黏在後面、是括號，或隔著空白在下一個字
const isDryRun = (args) => {
  const values = args.flatMap((word, i) => {
    const m = word.quoted ? null : /^-whatif(:(.*))?$/i.exec(word.text);
    if (!m) return [];
    if (!m[1]) return [true];
    return [isExplicitTrue((m[2] || word.subs.length) ? { ...word, text: m[2] } : args[i + 1])];
  });
  return values.length > 0 && values.every(Boolean);
};

// Get-Process -Id 500 這種寫明編號的挑法；其他寫法、中間有篩選都當不知道
function pidsPickedBy(stages) {
  if (stages.length !== 1) return [];
  const { name, args } = resolveCommand(stages[0], 'powershell');
  return /^(get-process|gps|ps)$/.test(name || '') ? numbers(psArguments(args).get(/^(id|pid)$/)) : [];
}

// 管線走到某一段時，裡面是「依名稱挑出來的 node」還是「佔用 8787 的行程」；中間有看不懂的篩選就當不知道
function selectsForbidden(stages, shell) {
  let all = null;
  let forbidden = false;
  for (const stage of stages) {
    const { name, args } = resolveCommand(stage, shell);
    if (shell === 'bash') {
      if (/^(lsof|netstat|ss|fuser)$/.test(name || '')) all = 'port';
      if (all === 'port' && stage.words.some((w) => new RegExp(`(^|\\D)${SERVER_PORT}(\\D|$)`).test(w.text))) forbidden = true;
      continue;
    }
    if (/^(get-process|gps|ps)$/.test(name || '')) {
      const ps = psArguments(args);
      const names = [...ps.get(/^(n|name|processname)$/), ...ps.positional];
      all = 'name';
      forbidden = names.flatMap(listItems).some(isNodeName);
    } else if (name === 'get-nettcpconnection') {
      all = 'port';
      forbidden = numbers(psArguments(args).get(/^localport$/)).includes(SERVER_PORT);
    } else if (PS_WHERE.test(name || '')) {
      const block = args.length === 1 && args[0].subs.length === 1 && args[0].subs[0].length === 1 ? args[0].subs[0][0].words : args;
      const [field = '', operator = '', value = ''] = block.map((w) => w.text);
      const property = field.replace(/^\$_\./, '').toLowerCase();
      const comparesEqual = block.length === 3 && /^-i?(eq|like|match)$/i.test(operator);
      forbidden = comparesEqual && ((all === 'name' && /^(process)?name$/.test(property) && isNodeName(value))
        || (all === 'port' && property === 'localport' && Number(value) === SERVER_PORT));
    }
  }
  return forbidden;
}

function killsPipelineItems({ name, args }, shell) {
  if (shell === 'bash') return name === 'xargs' && args.some((w) => /^(kill|taskkill)$/.test(programName(w.text)));
  if (PS_KILL.test(name || '')) return !isDryRun(args);
  return PS_FOREACH.test(name || '') && args.some((w) => w.subs.some((sub) => sub.some((c) => {
    const { name: inner, args: innerArgs } = resolveCommand(c, shell);
    return (PS_KILL.test(inner || '') && !isDryRun(innerArgs)) || inner === 'taskkill' || c.words.some((x) => /^\$_\.Kill$/i.test(x.text));
  })));
}

// ForEach-Object 的區塊可能結束的是別的行程，要看到它用 $_ 才算
function killsCurrentItem({ name, args }) {
  if (!PS_FOREACH.test(name || '')) return true;
  return args.some((w) => w.subs.some((sub) => sub.some((c) => c.words.some((x) => /^\$_(\.(Id|Kill))?$/i.test(x.text)) && killsPipelineItems({ name, args: [{ subs: [[c]] }] }, 'powershell'))));
}

function killTarget({ name, args }, shell) {
  const texts = args.map((w) => w.text);
  if (name === 'taskkill') {
    const flags = texts.map((t) => t.replace(/^(\/\/|\/|-)/, '/').toLowerCase());
    const valuesOf = (flag) => args.filter((_, i) => i > 0 && flags[i - 1] === flag);
    return {
      tree: flags.includes('/t'),
      byName: valuesOf('/im').some((w) => isNodeName(w.text)) || valuesOf('/fi').some((w) => /^imagename\s+eq\s+/i.test(w.text) && isNodeName(w.text.replace(/^\S+\s+\S+\s+/, ''))),
      pids: numbers(valuesOf('/pid')),
    };
  }
  if (name === 'pkill' || name === 'killall') {
    return { byName: args.some((w) => !w.text.startsWith('-') && /^\^?node(\.exe)?(\s|\$|$)/i.test(w.text)), pids: [] };
  }
  if (shell === 'powershell' && PS_KILL.test(name)) {
    const ps = psArguments(args);
    if (isDryRun(args)) return null;
    return { byName: ps.get(/^(n|name|processname)$/).flatMap(listItems).some(isNodeName), pids: numbers([...ps.get(/^id?$/), ...ps.positional]) };
  }
  if (name === 'kill') {
    if (/^(-0|-l|-L|--list|--table)$/.test(texts[0] || '')) return null;
    const start = /^-[sn]$/.test(texts[0] || '') ? 2 : 0;
    return { byName: false, pids: numbers(args.slice(start)) };
  }
  return null;
}

function ancestorsOf(pid, byPid) {
  const chain = [];
  const seen = new Set();
  let current = byPid.get(pid);
  while (current && !seen.has(current.pid)) {
    seen.add(current.pid);
    chain.push(current.pid);
    const parent = byPid.get(current.ppid);
    const parentIsReusedPid = parent && parent.startedAt && current.startedAt && parent.startedAt > current.startedAt;
    current = parentIsReusedPid ? null : parent;
  }
  return chain;
}

function checkPids(pids, env) {
  const listeners = env.listeners() || [];
  const denyServer = (pid) => deny(`行程 ${pid} 是使用者正在用的 ${SERVER_PORT} 翻譯伺服器或它的子行程，不能結束。只結束自己啟動的行程；真的需要重啟伺服器時，請使用者自己操作。`);
  const direct = pids.find((pid) => listeners.includes(pid));
  if (direct) return denyServer(direct);
  const processes = env.processes();
  if (!processes) return null;
  const byPid = new Map(processes.map((p) => [p.pid, p]));
  const chains = new Map(pids.map((pid) => [pid, ancestorsOf(pid, byPid)]));
  const child = pids.find((pid) => chains.get(pid).some((a) => listeners.includes(a)));
  if (child) return denyServer(child);
  if (!env.claudePid) return null;
  const foreign = pids.filter((pid) => byPid.has(pid) && isNodeName(byPid.get(pid).name) && !chains.get(pid).includes(env.claudePid));
  if (!foreign.length) return null;
  const list = foreign.map((pid) => `- ${pid}：${byPid.get(pid).commandLine || byPid.get(pid).name}`).join('\n');
  return ask(`要結束的 node 行程不是這個對話啟動的，要先給使用者確認：\n${list}\n沒有人能按確認的環境會等於擋下，請把命令列寫進回報交給使用者。`);
}

function checkKill(command, { raw, shell, env }) {
  const stagesBefore = raw.pipeline.slice(0, raw.pipeline.indexOf(raw));
  const killsPiped = stagesBefore.length > 0 && killsPipelineItems(command, shell);
  if (killsPiped && selectsForbidden(stagesBefore, shell)) return deny(KILL_BY_NAME);
  const pids = shell === 'powershell' && killsPiped && killsCurrentItem(command) ? pidsPickedBy(stagesBefore) : [];
  const callsKillMethod = shell === 'powershell' && raw.words.length > 0 && /^\.Kill$/i.test(raw.words[0].text);
  const target = command.name ? killTarget(command, shell) : null;
  if (target || callsKillMethod) {
    const operands = callsKillMethod ? raw.words.slice(0, 1) : command.args;
    if (operands.some((w) => w.subs.some((sub) => selectsForbidden(sub, shell)))) return deny(KILL_BY_NAME);
    if (shell === 'powershell') pids.push(...operands.filter((w) => /^(-[A-Za-z]+:)?\$?(\.(Id|Kill))?$/i.test(w.text)).flatMap((w) => w.subs.flatMap(pidsPickedBy)));
  }
  if (target) {
    if (target.tree) return deny(KILL_TREE);
    if (target.byName) return deny(KILL_BY_NAME);
    pids.push(...target.pids);
  }
  return pids.length ? checkPids(pids, env) : null;
}

// ---- 走過每個指令，追蹤所在資料夾 ----

const BASH_CD = /^(cd|pushd)$/;
const PS_CD = /^(cd|chdir|sl|set-location|pushd|push-location)$/;
const LEAVES_TO_UNKNOWN = /^(popd|pop-location)$/;

function changeDirectory({ name, args }, scope, shell, env) {
  if (LEAVES_TO_UNKNOWN.test(name || '')) { scope.cwd = null; return true; }
  if (!(shell === 'bash' ? BASH_CD : PS_CD).test(name || '')) return false;
  const target = args.find((w) => w.quoted || !/^-./.test(w.text));
  if (!target) scope.cwd = shell === 'bash' && name === 'cd' ? env.home : null;
  else scope.cwd = target.text === '-' ? null : resolveDir(target, scope.cwd, shell, env);
  if (scope.cwd && !env.isDir(scope.cwd)) scope.cwd = null;
  return true;
}

const CHECKS = [checkPython, checkGit, checkRelease, checkKill];

// 定義與呼叫都可能帶作用域前綴，兩邊要用同一個名字查
const functionName = (name) => name.replace(/^(global|script|local|private):/i, '');

// PowerShell 的函式定義只記下內容，等被呼叫時才檢查（呼叫自己的不重複走）
function rememberFunction({ words }, functions) {
  const body = words.at(-1).subs.at(-1);
  if (words.length > 1 && body) functions.set(functionName(programName(words[1].text)), body);
}

function walkCalledFunction(called, scope, base, findings) {
  const name = functionName(called || '');
  const body = base.functions.get(name);
  if (!body) return;
  base.functions.delete(name);
  walk(body, scope, base, findings);
  base.functions.set(name, body);
}

function walk(commands, scope, base, findings) {
  const { shell, env } = base;
  const childScope = (current) => (shell === 'bash' ? { ...current } : current);
  for (const raw of commands) {
    const own = raw.pipeline.length > 1 ? childScope(scope) : scope;
    if (shell === 'powershell' && definesFunction(raw)) { rememberFunction(raw, base.functions); continue; }
    for (const word of raw.redirects) for (const sub of word.subs) walk(sub, childScope(own), base, findings);
    if (raw.group) { walk(raw.group, childScope(own), base, findings); continue; }
    for (const word of raw.words) for (const sub of word.subs) walk(sub, childScope(own), base, findings);
    const command = resolveCommand(raw, shell);
    if (changeDirectory(command, own, shell, env)) continue;
    walkCalledFunction(command.name, own, base, findings);
    const context = { ...base, scope: own, raw };
    for (const check of CHECKS) {
      if (!command.name && check !== checkKill) continue;
      const finding = check(command, context);
      if (finding) findings.push(finding);
    }
  }
}

function once(fn) {
  let result;
  return () => {
    result = result || { value: attempt(fn) };
    return result.value;
  };
}

function decide(input, baseEnv) {
  const { tool_name: tool, cwd, tool_input: toolInput } = input || {};
  const command = toolInput && toolInput.command;
  if (typeof command !== 'string' || !WORTH_PARSING.test(command)) return null;
  const shell = tool === 'PowerShell' ? 'powershell' : 'bash';
  const findings = [];
  const env = { ...baseEnv, listeners: once(baseEnv.listeners), processes: once(baseEnv.processes) };
  try {
    const parser = shell === 'bash' ? new BashParser(command) : new PowerShellParser(command);
    walk(parser.parseList(), { cwd: cwd || null }, { shell, env, functions: new Map(), background: toolInput.run_in_background === true }, findings);
  } catch (e) {
    if (e instanceof Unparsable) return null;
    throw e;
  }
  const decision = findings.some((f) => f.decision === 'deny') ? 'deny' : 'ask';
  const reasons = new Set(findings.filter((f) => f.decision === decision).map((f) => f.reason));
  return reasons.size ? { decision, reason: [...reasons].join('\n\n') } : null;
}

// ---- 外層：真的檔案系統、git、行程 ----

function attempt(fn) {
  try { return fn(); } catch { return null; }
}

function run(file, args, timeout, cwd) {
  const r = spawnSync(file, args, { cwd, timeout, encoding: 'utf8', windowsHide: true, maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${file} 結束碼 ${r.status}`);
  return r.stdout;
}

const samePath = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

// 往上找最近的 .git：是資料夾就是主資料夾本身，是檔案就是 worktree（內容指向 <主資料夾>/.git/worktrees/<名稱>）
function findRepo(dir) {
  for (let current = fs.realpathSync.native(dir); ; current = path.dirname(current)) {
    const dotGit = path.join(current, '.git');
    const stat = fs.statSync(dotGit, { throwIfNoEntry: false });
    if (stat && stat.isDirectory()) return { root: current, main: current };
    if (stat) {
      const m = /^gitdir:\s*(.+?)[\\/]\.git[\\/]worktrees[\\/][^\\/]+\s*$/.exec(fs.readFileSync(dotGit, 'utf8'));
      return { root: current, main: m ? attempt(() => fs.realpathSync.native(path.resolve(current, m[1]))) : null };
    }
    if (path.dirname(current) === current) return null;
  }
}

function parseListeners(netstat) {
  return [...new Set(netstat.split(/\r?\n/).map((line) => line.trim().split(/\s+/))
    .filter(([protocol, local = '', remote = '']) => /^TCP/i.test(protocol) && local.endsWith(`:${SERVER_PORT}`) && /^(0\.0\.0\.0|\[::\]):0$/.test(remote))
    .map((columns) => Number(columns.at(-1))))];
}

const PROCESS_QUERY = '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name,CommandLine,CreationDate | ForEach-Object { '
  + '[pscustomobject]@{ pid=$_.ProcessId; ppid=$_.ParentProcessId; name=$_.Name; commandLine=$_.CommandLine; '
  + 'startedAt=$(if ($_.CreationDate) { ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() } else { 0 }) } } | ConvertTo-Json -Compress';

function realEnv() {
  const system32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
  const project = findRepo(path.join(__dirname, '..', '..'));
  return {
    home: os.homedir(),
    tmp: os.tmpdir(),
    mainRoot: project && project.main,
    claudePid: Number(process.env.CLAUDE_PID) || null,
    isDir: (dir) => { const s = fs.statSync(dir, { throwIfNoEntry: false }); return Boolean(s && s.isDirectory()); },
    repoOf: (dir) => {
      const repo = findRepo(dir);
      if (!repo || !repo.main || !project || !project.main || !samePath(repo.main, project.main)) return 'other';
      return samePath(repo.root, project.main) ? 'main' : 'worktree';
    },
    localTags: (dir) => run('git', ['show-ref', '--tags'], GIT_TIMEOUT_MS, dir).split('\n').map((line) => line.trim().split(' refs/tags/')[1]).filter(Boolean),
    listeners: () => parseListeners(run(path.join(system32, 'netstat.exe'), ['-ano'], NETSTAT_TIMEOUT_MS)),
    processes: () => JSON.parse(run(path.join(system32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', PROCESS_QUERY], PROCESS_LIST_TIMEOUT_MS)),
  };
}

function main() {
  const input = JSON.parse(fs.readFileSync(0, 'utf8'));
  const result = decide(input, realEnv());
  if (!result) return;
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: result.decision, permissionDecisionReason: result.reason },
  }));
}

if (require.main === module) {
  attempt(main);
  process.exitCode = 0;
}

module.exports = { decide, parseListeners, realEnv };
