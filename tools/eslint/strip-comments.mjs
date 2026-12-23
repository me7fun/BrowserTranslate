import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";

const RULE = "agent-rules/no-unlinked-comment";
const espree = createRequire(createRequire(import.meta.url).resolve("eslint"))("espree");

const USAGE = `用法（在 repo 裡跑）：
  node tools/eslint/strip-comments.mjs list  <檔>    [--base <ref>] [--range a-b]
  node tools/eslint/strip-comments.mjs strip <檔...> [--base <ref>] [--range a-b] [--keep <json>]
  node tools/eslint/strip-comments.mjs check [檔...] [--base <ref>]
行號一律指 base（預設 git merge-base HEAD origin/main）的行號。`;

const BLANK = /^[ \t\r]*$/;
const NEWLINE = /[\n\r\u2028\u2029]/;
const WORD = /[\p{ID_Continue}$\u200c\u200d\\#]/u;
const OPERATOR = /[-+*/%<>=&|^!?.~]/;

export function parse(text, sourceType) {
  const ast = espree.parse(text.replace(/^\uFEFF/, " "), { ecmaVersion: "latest", sourceType, range: true, loc: true, comment: true, tokens: true });
  return { ast, tokens: ast.tokens, comments: ast.comments };
}

const POSITION_KEYS = new Set(["start", "end", "loc", "range", "tokens", "comments"]);

function astDifference(a, b, where) {
  if (a === b) return null;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) {
    return Object.is(a, b) ? null : where;
  }
  if (a instanceof RegExp && b instanceof RegExp) return String(a) === String(b) ? null : where;
  const here = a.type && a.loc ? `${a.type}（base 第 ${a.loc.start.line} 行）` : where;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    if (POSITION_KEYS.has(k)) continue;
    const d = astDifference(a[k], b[k], here);
    if (d) return d;
  }
  return null;
}

export function firstDifference(base, now) {
  const show = (t) => (t ? `第 ${t.loc.start.line} 行 ${t.type} ${t.value.slice(0, 80)}` : "（檔案結束）");
  const n = Math.max(base.tokens.length, now.tokens.length);
  for (let i = 0; i < n; i++) {
    const a = base.tokens[i];
    const b = now.tokens[i];
    if (!a || !b || a.type !== b.type || a.value !== b.value) return `token 不同：base ${show(a)}｜現在 ${show(b)}`;
  }
  const where = astDifference(base.ast, now.ast, "Program");
  return where && `token 相同但語法樹不同（多半是自動分號）：${where}`;
}

function removeOne(text, start, end, nl) {
  let before = text.slice(0, start);
  let after = text.slice(end);
  const headStart = before.lastIndexOf("\n") + 1;
  const tailEnd = after.includes("\n") ? after.indexOf("\n") : after.length;
  const headBlank = BLANK.test(before.slice(headStart));
  const tailBlank = BLANK.test(after.slice(0, tailEnd));
  if (headBlank && tailBlank) {
    before = before.slice(0, headStart);
    after = after.slice(tailEnd);
    if (after) return before + after.slice(1);
    return before ? before.slice(0, -1) : null;
  }
  if (tailBlank) return before.replace(/[ \t]+$/, "") + after.replace(/^[ \t]+/, "");
  if (headBlank) return before + after.replace(/^[ \t]+/, "");
  if (NEWLINE.test(text.slice(start, end))) {
    const indent = text.match(/^[ \t]*/)[0];
    return before.replace(/[ \t]+$/, "") + nl + indent + after.replace(/^[ \t]+/, "");
  }
  if (/(?:[ \t([]|\$\{)$/.test(before)) after = after.replace(/^[ \t]+/, "");
  if (/^[)\],;]/.test(after)) before = before.replace(/[ \t]+$/, "");
  const [p, n] = [before.at(-1), after[0]];
  const glued = (WORD.test(p) && WORD.test(n)) || (OPERATOR.test(p) && OPERATOR.test(n)) || (/\d/.test(p) && n === ".");
  return before + (glued ? " " : "") + after;
}

function lineStartsOf(lines) {
  const starts = [];
  let at = 0;
  for (const l of lines) {
    starts.push(at);
    at += l.length + 1;
  }
  return starts;
}

function applyEdits(text, targets, replacements) {
  const lines = text.split("\n");
  const starts = lineStartsOf(lines);
  const nl = text.includes("\r\n") ? "\r\n" : "\n";
  const touched = new Set();
  const out = [];
  let line = 0;
  let i = 0;
  const lastLineOf = (from, offset) => {
    let l = from;
    while (l + 1 < starts.length && starts[l + 1] < offset) l++;
    return l;
  };
  while (i < targets.length) {
    const first = lastLineOf(line, targets[i].range[0] + 1);
    while (line < first) out.push(lines[line++]);
    let last = lastLineOf(first, targets[i].range[1]);
    let j = i + 1;
    while (j < targets.length && targets[j].range[0] < starts[last] + lines[last].length) {
      last = lastLineOf(last, targets[j].range[1]);
      j++;
    }
    let region = lines.slice(first, last + 1).join("\n");
    for (let k = j - 1; k >= i; k--) {
      const [s, e] = targets[k].range.map((x) => x - starts[first]);
      const rep = replacements.get(targets[k]);
      if (rep === undefined) region = removeOne(region, s, e, nl);
      else {
        const indent = region.slice(region.lastIndexOf("\n", s - 1) + 1, s).match(/^[ \t]*/)[0];
        region = region.slice(0, s) + rep.split(/\r?\n/).join(nl + indent) + region.slice(e);
      }
      if (region === null) break;
    }
    line = last + 1;
    if (region !== null) out.push(...region.split("\n"));
    else {
      let above = 0;
      while (above < out.length && BLANK.test(out[out.length - 1 - above])) above++;
      if (above === out.length) above = Infinity;
      for (; above > 0 && line < lines.length && BLANK.test(lines[line]); above--) line++;
    }
    for (let l = first; l < line; l++) touched.add(l);
    i = j;
  }
  while (line < lines.length) out.push(lines[line++]);
  return { text: out.join("\n"), touched };
}

export function stripText(text, reported, { range, keep = [] } = {}) {
  const inRange = (l) => !range || (l >= range[0] && l <= range[1]);
  const kept = new Map(keep.filter((k) => inRange(k.line)).map((k) => [k.line, k]));
  const replacements = new Map();
  const targets = [];
  const outside = [];
  const matched = new Set();
  for (const c of reported) {
    const l = c.loc.start.line;
    if (!inRange(l)) {
      outside.push(c);
      continue;
    }
    const k = kept.get(l);
    if (k && k.replaceWith === undefined) {
      matched.add(l);
      continue;
    }
    if (k) {
      if (matched.has(l)) throw new Error(`keep 第 ${l} 行有兩條以上的註解，不能用 replaceWith`);
      matched.add(l);
      replacements.set(c, k.replaceWith);
    }
    targets.push(c);
  }
  for (const l of kept.keys()) if (!matched.has(l)) throw new Error(`keep 指的第 ${l} 行沒有規則會報的註解起頭（行號要用 base 的）`);
  const { text: result, touched } = applyEdits(text, targets, replacements);
  const others = outside.length ? applyEdits(text, outside, new Map()).touched : new Set();
  const tightBoundary = [...touched].some((l) => others.has(l - 1) || others.has(l) || others.has(l + 1));
  return { text: result, removed: targets.length - replacements.size, kept: matched.size, tightBoundary };
}

export function groupForList(text, reported, allComments) {
  let masked = "";
  let at = 0;
  for (const c of allComments) {
    masked += text.slice(at, c.range[0]) + text.slice(...c.range).replace(/[^\n]/g, " ");
    at = c.range[1];
  }
  const code = (masked + text.slice(at)).split("\n").map((l) => l.trim());
  const groups = [];
  for (const c of reported) {
    const [start, end] = [c.loc.start.line, c.loc.end.line];
    const own = code[start - 1] || code[end - 1];
    const prev = groups.at(-1);
    const body = text.slice(...c.range);
    if (!own && c.type === "Line" && prev?.mergeable && prev.end === start - 1) {
      prev.end = end;
      prev.comments.push(body);
      continue;
    }
    const target = own || code.slice(end).find(Boolean) || "（檔案結束）";
    groups.push({ start, end, code: target.slice(0, 120), comments: [body], mergeable: !own && c.type === "Line" });
  }
  return groups;
}

function gitIn(cwd) {
  return (...args) => execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] });
}

function parseArgs(argv) {
  const opts = { files: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) opts.files.push(a);
    else {
      const name = a.slice(2);
      if (!["base", "range", "keep"].includes(name) || argv[i + 1] === undefined) throw new Error(`看不懂的參數：${a}\n${USAGE}`);
      opts[name] = argv[++i];
    }
  }
  if (opts.range) {
    const m = /^(\d+)-(\d+)$/.exec(opts.range);
    if (!m || +m[1] > +m[2]) throw new Error(`--range 要寫成 起-迄，例如 1-5000：${opts.range}`);
    opts.range = [+m[1], +m[2]];
  }
  return opts;
}

async function main(argv) {
  const [command, ...rest] = argv;
  const opts = parseArgs(rest);
  const root = gitIn(process.cwd())("rev-parse", "--show-toplevel").trim();
  const prefix = gitIn(process.cwd())("rev-parse", "--show-prefix").trim();
  const git = gitIn(root);
  const base = opts.base || git("merge-base", "HEAD", "origin/main").trim();
  const eslint = new ESLint({ cwd: root });
  const relative = (f) => (path.isAbsolute(f) ? path.relative(root, f).replaceAll("\\", "/") : path.posix.normalize(prefix + f.replaceAll("\\", "/")));
  const files = [...new Set(opts.files.map(relative))];
  const abs = (f) => path.join(root, f);
  const baseText = (f) => {
    try {
      return git("show", `${base}:${f}`);
    } catch {
      throw new Error(`${f}：base（${base}）沒有這個檔`);
    }
  };
  const sourceTypeOf = async (f) => (await eslint.calculateConfigForFile(abs(f)))?.languageOptions?.sourceType || "commonjs";
  const reportedIn = async (f, text, comments) => {
    const [result] = await eslint.lintText(text, { filePath: abs(f) });
    const fatal = result.messages.find((m) => m.fatal && m.line);
    if (fatal) throw new Error(`${f}：ESLint 解析失敗（第 ${fatal.line} 行）${fatal.message}`);
    const at = new Set(result.messages.filter((m) => m.ruleId === RULE).map((m) => `${m.line}:${m.column - 1}`));
    const found = comments.filter((c) => at.has(`${c.loc.start.line}:${c.loc.start.column}`));
    if (found.length !== at.size) throw new Error(`${f}：ESLint 報了 ${at.size} 條，只對到 ${found.length} 條註解`);
    return found;
  };

  if (command === "list") {
    if (files.length !== 1) throw new Error(USAGE);
    const text = baseText(files[0]);
    const { comments } = parse(text, await sourceTypeOf(files[0]));
    const [from, to] = opts.range || [1, Infinity];
    const reported = (await reportedIn(files[0], text, comments)).filter((c) => c.loc.start.line >= from && c.loc.start.line <= to);
    const groups = groupForList(text, reported, comments);
    for (const g of groups) console.log(`${g.start}${g.end > g.start ? `-${g.end}` : ""} | ${g.code}\n${g.comments.map((c) => `  ${c}`).join("\n")}`);
    console.log(`共 ${reported.length} 條、${groups.length} 組（base ${base.slice(0, 9)}）`);
    return 0;
  }

  if (command === "strip") {
    if (!files.length) throw new Error(USAGE);
    const keep = (opts.keep ? JSON.parse(fs.readFileSync(opts.keep, "utf8").replace(/^\uFEFF/, "")) : []).map((k) => {
      if (typeof k.file !== "string" || !Number.isInteger(k.line)) throw new Error(`keep 每項要有 file 與 line：${JSON.stringify(k)}`);
      return { ...k, file: path.posix.normalize(k.file.replaceAll("\\", "/")) };
    });
    const writes = [];
    for (const f of files) {
      const text = baseText(f);
      const sourceType = await sourceTypeOf(f);
      const before = parse(text, sourceType);
      let changed;
      try {
        changed = firstDifference(before, parse(fs.readFileSync(abs(f), "utf8"), sourceType));
      } catch (e) {
        changed = e.message;
      }
      if (changed) throw new Error(`拒絕寫入 ${f}：工作區的內容改過程式，寫回會蓋掉它（${changed}）`);
      const reported = await reportedIn(f, text, before.comments);
      const r = stripText(text, reported, { range: opts.range, keep: keep.filter((k) => k.file === f) });
      const broken = firstDifference(before, parse(r.text, sourceType));
      if (broken) throw new Error(`${f}：刪完程式會變，沒有寫入（${broken}）`);
      writes.push({ f, ...r });
    }
    for (const w of writes) {
      fs.writeFileSync(abs(w.f), w.text);
      console.log(`${w.f}：刪 ${w.removed} 條、keep ${w.kept} 條`);
      if (w.tightBoundary) console.log(`  注意：--range 邊界緊鄰範圍外要刪的註解，和別段合併時會衝突；邊界請落在中間隔著沒註解程式行的地方`);
    }
    return 0;
  }

  if (command === "check") {
    const targets = files.length ? files : git("diff", "--name-only", "--no-renames", "-z", base, "--", "*.js").split("\0").filter(Boolean);
    let same = 0;
    let left = 0;
    for (const f of targets) {
      try {
        const sourceType = await sourceTypeOf(f);
        const text = fs.readFileSync(abs(f), "utf8");
        const now = parse(text, sourceType);
        left += (await reportedIn(f, text, now.comments)).length;
        const d = firstDifference(parse(baseText(f), sourceType), now);
        if (d) console.log(`不同 ${f}：${d}`);
        else same++;
      } catch (e) {
        console.log(`不同 ${f}：${e.message}`);
      }
    }
    const bad = targets.length - same;
    console.log(`${same} 檔相同、剩 ${left} 條還會報${bad ? `；${bad} 檔不同` : ""}`);
    return bad ? 1 : 0;
  }

  throw new Error(USAGE);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
