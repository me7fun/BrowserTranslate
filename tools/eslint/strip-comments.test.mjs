import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { firstDifference, groupForList, parse, stripText } from "./strip-comments.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TOOL = path.join(HERE, "strip-comments.mjs");

const strip = (text, opts = {}) => stripText(text, parse(text, "commonjs").comments, opts).text;
const same = (a, b) => firstDifference(parse(a, "commonjs"), parse(b, "commonjs"));

function check(name, before, after) {
  test(name, () => {
    assert.equal(strip(before), after);
    assert.equal(same(before, after), null);
  });
}

check("整行註解整行刪", "a();\n  // x\n  // y\nb();\n", "a();\nb();\n");
check("行尾註解去尾端空白", "a();   // x\nb(); /* y */  \n", "a();\nb();\n");
check("行內區塊註解不黏字", "typeof/* x */a;\nb = c +/* y */+ d;\n", "typeof a;\nb = c + + d;\n");
check("行內區塊註解不留多餘空白", "f(/* x */a, /* y */ b, c /* z */);\n", "f(a, b, c);\n");
check("同一行多個註解", "/* a */ /* b */\nf(/* c */ 1 /* d */); // e\n", "f(1);\n");
check("行首區塊註解保留縮排", "{\n  /* x */ a();\n}\n", "{\n  a();\n}\n");
check("跨行區塊註解夾在程式中間留一個換行", "let a = 1 /* x\n y */ let b;\n", "let a = 1\nlet b;\n");
check("跨行區塊註解前後各有註解", "a() /* x\n y */ /* z\n w */ b()\n", "a()\nb()\n");
check("刪除造成的連續空行縮成一行", "a();\n\n// x\n\nb();\n", "a();\n\nb();\n");
check("原本就有的連續空行不動", "a();\n\n\nb();\n// x\nc();\n\n\nd();\n", "a();\n\n\nb();\nc();\n\n\nd();\n");
check("檔頭註解連後面的空行一起刪", "// x\n\n'use strict';\n", "'use strict';\n");
check("檔尾註解不留空行", "a();\n\n// x\n", "a();\n");
check("檔尾沒有換行照樣沒有", "a();\n// x\nb(); // y", "a();\nb();");
check("CRLF 保留", "a(); // x\r\n\r\n// y\r\n\r\nb /* p\r\n q */ ()\r\n", "a();\r\n\r\nb\r\n()\r\n");
check("樣板、正規式、字串裡的 // 不動", "const s = `// a\n\n// b ${/* x */ c} `;\nconst r = /[/]\\/\\/*/; const t = '// d'; // y\n",
  "const s = `// a\n\n// b ${c} `;\nconst r = /[/]\\/\\/*/; const t = '// d';\n");

test("範圍與 keep：只刪起始行在範圍內的，keep 原樣留或換字", () => {
  const text = "// 1\na();\n// 3\n// 4\nb(); // 5\nc();\n// 7\n";
  assert.equal(strip(text, { range: [3, 5] }), "// 1\na();\nb();\nc();\n// 7\n");
  assert.equal(strip(text, { keep: [{ line: 3, replaceWith: "// 換" }, { line: 5 }] }), "a();\n// 換\nb(); // 5\nc();\n");
  assert.throws(() => strip(text, { keep: [{ line: 2 }] }), /第 2 行/);
  assert.equal(strip(text, { range: [3, 5], keep: [{ line: 7 }] }), "// 1\na();\nb();\nc();\n// 7\n");
});

test("範圍邊界兩側的改動太近時回報", () => {
  const text = "// 1\n// 2\na();\nb();\nc();\n// 6\n";
  const comments = parse(text, "commonjs").comments;
  assert.equal(stripText(text, comments, { range: [1, 1] }).tightBoundary, true);
  assert.equal(stripText(text, comments, { range: [1, 4] }).tightBoundary, false);
});

test("比對抓得到程式變了與自動分號變了", () => {
  assert.match(same("a(1);\n", "a(2);\n"), /1.*2/s);
  assert.match(same("a();\nb();\n", "a();\n"), /b/);
  assert.ok(same("function f() { return /*\n*/ x }\n", "function f() { return x }\n"));
  assert.equal(same("a = 10n; // x\n", "a = 10n;\n"), null);
});

test("list 分組：連續 // 合成一組，獨立註解配下一行程式、行尾註解配同行", () => {
  const text = "// a\n// b\n\nfoo(); // c\n// d\nbar();\n";
  const groups = groupForList(text, parse(text, "commonjs").comments, parse(text, "commonjs").comments);
  assert.deepEqual(groups.map((g) => [g.start, g.end, g.code]), [[1, 2, "foo();"], [4, 4, "foo();"], [5, 5, "bar();"]]);
});

test("命令列：strip 可重跑、拒絕蓋掉改過的程式、check 抓差異", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "strip-comments-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "core.autocrlf=false", ...a], { cwd: dir, encoding: "utf8", stdio: "pipe" });
  const run = (...a) => spawnSync(process.execPath, [TOOL, ...a], { cwd: dir, encoding: "utf8" });
  const file = path.join(dir, "yakuru", "a.js");
  const read = () => fs.readFileSync(file, "utf8");
  fs.mkdirSync(path.join(dir, "tools", "eslint"), { recursive: true });
  fs.mkdirSync(path.join(dir, "yakuru"));
  fs.copyFileSync(path.join(HERE, "..", "..", "eslint.config.mjs"), path.join(dir, "eslint.config.mjs"));
  fs.copyFileSync(path.join(HERE, "agent-rules.mjs"), path.join(dir, "tools", "eslint", "agent-rules.mjs"));
  fs.writeFileSync(file, "// 說明\na();\nb();\nc();\n// https://example.com 留\nd(); // 尾\n");
  git("init", "-q");
  git("add", ".");
  git("commit", "-qm", "x");
  git("update-ref", "refs/remotes/origin/main", "HEAD");

  const list = run("list", "yakuru/a.js");
  assert.equal(list.status, 0, list.stderr);
  assert.match(list.stdout, /說明/);
  assert.doesNotMatch(list.stdout, /example\.com/);

  assert.equal(run("strip", "yakuru/a.js", "--range", "1-2").status, 0);
  assert.equal(read(), "a();\nb();\nc();\n// https://example.com 留\nd(); // 尾\n");
  for (let i = 0; i < 2; i++) {
    const r = run("strip", "yakuru/a.js");
    assert.equal(r.status, 0, r.stderr);
    assert.equal(read(), "a();\nb();\nc();\n// https://example.com 留\nd();\n");
  }
  const ok = run("check");
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /1 檔相同、剩 0 條還會報/);

  const keep = path.join(dir, "keep.json");
  fs.writeFileSync(keep, JSON.stringify([{ file: "yakuru/a.js", line: 1 }]));
  assert.equal(run("strip", "yakuru/a.js", "--keep", keep).status, 0);
  assert.match(read(), /^\/\/ 說明\n/);

  fs.writeFileSync(file, "a(1);\n");
  const refused = run("strip", "yakuru/a.js");
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /拒絕/);
  assert.equal(read(), "a(1);\n");
  const bad = run("check");
  assert.notEqual(bad.status, 0);
  assert.match(bad.stdout, /yakuru\/a\.js/);
});
