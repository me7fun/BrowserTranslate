'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');

const { cleanupStale, createInstance, prepareInstance, hasMarker, splitArgs, ownerAlive, defaultRunDir } = require('../instance');

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-instance-test-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });
let n = 0;
const newDir = () => path.join(root, `run-${++n}`);

function writeRec(dir, id, rec) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `instance-${id}.json`);
  fs.writeFileSync(file, JSON.stringify({ marker: `imt-inst-${id}`, ...rec }));
  return file;
}

test('hasMarker：只認 --imt-instance=<marker> 與 --alias <marker> 兩種帶法，整個參數相等才算', () => {
  const m = 'imt-inst-0123456789ab';
  // 實際的兩種帶法（live-plamo.js、live-whisper.js 都加在命令列最後）
  assert.equal(hasMarker(`llama-server.exe -m x --alias ${m}`, m), true);
  assert.equal(hasMarker(`python.exe w.py --imt-instance=${m}`, m), true);
  assert.equal(hasMarker(`"C:\\Program Files\\py\\python.exe" -I -u "C:\\a b\\w.py" --model x "--imt-instance=${m}"`, m), true);
  assert.equal(hasMarker(`"C:\\a b\\llama-server.exe" -m "C:\\a b\\m.gguf" --alias "${m}"`, m), true);
  // 右邊沒有邊界
  assert.equal(hasMarker(`python.exe w.py --imt-instance=${m}c`, m), false);
  assert.equal(hasMarker(`llama-server.exe --alias ${m}0`, m), false);
  // 左邊沒有邊界、或只是別的參數值的一部分：別的程式命令列裡碰巧有這串字，不可當成我們的子行程
  assert.equal(hasMarker(`tool.exe --output=backup-${m}.txt`, m), false);
  assert.equal(hasMarker(`tool.exe --output=backup-${m}`, m), false);
  assert.equal(hasMarker(`tool.exe --x--imt-instance=${m}`, m), false);
  assert.equal(hasMarker(`notepad.exe C:\\logs\\${m}`, m), false);
  assert.equal(hasMarker(`tool.exe ${m}`, m), false);                       // 單獨一個參數但前面不是 --alias
  assert.equal(hasMarker(`tool.exe --aliases ${m}`, m), false);
  assert.equal(hasMarker(`tool.exe --alias x ${m}`, m), false);             // --alias 的下一個參數才算
  assert.equal(hasMarker(`tool.exe "--note --alias ${m}"`, m), false);      // 整段在同一個引號裡＝別人的一個參數
  assert.equal(hasMarker(`tool.exe "say \\"hi\\" --imt-instance=${m}"`, m), false);
  assert.equal(hasMarker(null, m), false);
  assert.equal(hasMarker(`x --alias ${m}`, 'imt-inst-bad'), false);   // marker 格式不對一律不比
});

test('hasMarker：speech serve 的 --cors-origin http://<marker>.invalid（haas-host.js）——下一個參數整個相等才算；別的來源、別的旗標不算；兩套拆法都要命中', () => {
  const m = 'imt-inst-0123456789ab';
  assert.equal(hasMarker(`speech.exe serve C:\\m.gguf --host 127.0.0.1 --port 8080 --cors-origin http://${m}.invalid`, m), true);
  assert.equal(hasMarker(`"C:\\a b\\speech.exe" serve "C:\\a b\\m.gguf" --cors-origin "http://${m}.invalid"`, m), true);
  assert.equal(hasMarker(`speech.exe serve --cors-origin http://example.com`, m), false);
  assert.equal(hasMarker(`speech.exe serve --cors-origin https://${m}.invalid`, m), false);
  assert.equal(hasMarker(`speech.exe serve --cors-origin http://${m}.invalid.evil`, m), false);
  assert.equal(hasMarker(`speech.exe serve --cors-origin http://x${m}.invalid`, m), false);
  assert.equal(hasMarker(`speech.exe serve --origin http://${m}.invalid`, m), false);
  assert.equal(hasMarker(`speech.exe serve http://${m}.invalid`, m), false);
  assert.equal(hasMarker(`tool.exe "--note --cors-origin http://${m}.invalid"`, m), false);
  assert.equal(hasMarker(`tool.exe "x""" --cors-origin http://${m}.invalid`, m), false, '兩套拆法有一套不認就不算');
});

// A93：Windows 有兩套拆命令列的規則，只差在「引號裡緊接著的第二個雙引號」——
//   程式自己的 C 執行階段（argv）：字面引號、仍在引號內；CommandLineToArgvW：字面引號、離開引號。
// 不知道別的程式用哪一套 → 兩套都拆得出 marker 參數才算是我們的子行程。
// 對照表 win-argv-truth.json 是在真的 Windows 上量的（下面有一項測試會在 Windows 上重量一次比對）
const TRUTH = JSON.parse(fs.readFileSync(path.join(__dirname, 'win-argv-truth.json'), 'utf8'));

test('splitArgs：兩套規則各自和 Windows 實測的結果一致（對照表）', () => {
  assert.ok(TRUTH.length >= 40);
  for (const row of TRUTH) {
    const line = `prog.exe ${row.tail}`;
    assert.deepEqual(splitArgs(line, 'crt'), ['prog.exe', ...row.crt], `crt: ${row.tail}`);
    assert.deepEqual(splitArgs(line, 'argvw'), ['prog.exe', ...row.argvw], `argvw: ${row.tail}`);
  }
  // 程式名（第一個參數）不處理反斜線跳脫；有空白的路徑要靠引號
  assert.deepEqual(splitArgs('"C:\\Program Files\\x\\tool.exe" a', 'crt'), ['C:\\Program Files\\x\\tool.exe', 'a']);
  assert.deepEqual(splitArgs('"C:\\Program Files\\x\\tool.exe" a', 'argvw'), ['C:\\Program Files\\x\\tool.exe', 'a']);
  assert.deepEqual(splitArgs('"C:\\dir\\" a', 'crt'), ['C:\\dir\\', 'a']);
  assert.deepEqual(splitArgs('"C:\\dir\\" a', 'argvw'), ['C:\\dir\\', 'a']);
  assert.deepEqual(splitArgs('', 'crt'), ['']);
  // 程式名中間有引號：兩套規則在這裡不同（下面「和這台 Windows 實際的拆法一致」那項會拿真的結果再比一次）
  assert.deepEqual(splitArgs('a"b c"d.exe r1 --alias m', 'crt'), ['ab cd.exe', 'r1', '--alias', 'm']);
  assert.deepEqual(splitArgs('a"b c"d.exe r1 --alias m', 'argvw'), ['a"b', 'cd.exe r1 --alias m']);
  assert.deepEqual(splitArgs('"a b""c d"e.exe r1', 'crt'), ['a bc de.exe', 'r1']);
  assert.deepEqual(splitArgs('"a b""c d"e.exe r1', 'argvw'), ['a b', 'c de.exe', 'r1']);
  assert.deepEqual(splitArgs('x\\"y z\\".exe r1', 'crt'), ['x\\y z\\.exe', 'r1']);
  assert.deepEqual(splitArgs('x\\"y z\\".exe r1', 'argvw'), ['x\\"y', 'z".exe', 'r1']);
});

test('hasMarker：引號裡的連續雙引號——兩套拆法有一套不認就不算（別的程式的命令列不可被當成我們的子行程）', () => {
  const m = 'imt-inst-0123456789ab';
  // 一套拆得開、另一套是同一個參數
  assert.equal(hasMarker(`tool.exe "x""" --alias ${m}`, m), false);
  assert.equal(hasMarker(`tool.exe "x"" --alias ${m}`, m), false);
  assert.equal(hasMarker(`tool.exe "q """ --alias ${m}`, m), false);
  assert.equal(hasMarker(`tool.exe "q """" --alias ${m}`, m), false);
  assert.equal(hasMarker(`tool.exe x" """ --alias ${m}`, m), false);
  assert.equal(hasMarker(`tool.exe x" "" --alias ${m}`, m), false);
  assert.equal(hasMarker(`tool.exe "q ""--alias" ${m}`, m), false);
  // 兩套都說這個參數帶著字面引號（不等於 marker）
  assert.equal(hasMarker(`tool.exe --alias """${m}"""`, m), false);
  // 結尾反斜線吃掉引號：後面整段是同一個參數
  assert.equal(hasMarker(`tool.exe "C:\\dir\\" --alias ${m}`, m), false);
  // 兩套都拆得出來的寫法照認
  assert.equal(hasMarker(`tool.exe "C:\\dir\\\\" --alias ${m}`, m), true);
  assert.equal(hasMarker(`tool.exe --alias ""${m}""`, m), true);
  assert.equal(hasMarker(`tool.exe "--alias" ${m}""`, m), true);
  assert.equal(hasMarker(`tool.exe "" --alias ${m}`, m), true);
  assert.equal(hasMarker(`tool.exe -m "C:\\a b\\m.gguf" --dir "C:\\a b\\dir\\\\" --alias ${m}`, m), true);
  assert.equal(hasMarker(`tool.exe -I -u "C:\\a b\\w.py" "" --imt-instance=${m}`, m), true);
});

// 在真的 Windows 上重量一次：CRT＝node 子行程實際收到的 argv（命令列原樣交給它）；CommandLineToArgvW＝PowerShell 直接呼叫系統函式
// 程式名的寫法（引號都有關上；子行程要靠它正常啟動）與只給系統函式比的寫法（引號沒關）
const PROG_TOKENS = ['plain.exe', 'a"b c"d.exe', '"a b"c.exe', '"a b""c d"e.exe', 'x\\"y z\\".exe', '"C:\\d e\\"', 'a""b.exe'];
const PROG_TAIL = 'r1 "r 2" --alias m';
const PROG_LINES = PROG_TOKENS.map((p) => `${p} ${PROG_TAIL}`);
const PROG_LINES_ARGVW_ONLY = ['ab"c d --alias m', '"ab c --alias m', '"" --alias m', ' lead.exe --alias m', 'a\\"b" c" --alias m'];

test('splitArgs 的對照表和這台 Windows 實際的拆法一致', { skip: process.platform !== 'win32', timeout: 120000 }, () => {
  const { spawnSync } = require('node:child_process');
  const quotedNode = `"${process.execPath}"`;
  for (const row of TRUTH) {
    const r = spawnSync(process.execPath, ['-e', '"process.stdout.write(JSON.stringify(process.argv.slice(1)))"', '--', row.tail],
      { argv0: quotedNode, windowsVerbatimArguments: true, encoding: 'utf8', windowsHide: true });
    assert.deepEqual(JSON.parse(r.stdout), row.crt, `crt: ${row.tail} ${r.stderr}`);
  }
  // 程式名那一段：讓子行程的命令列以這個寫法開頭，看它實際拿到的 argv[0]（process.argv0）與後面的參數
  for (const prog of PROG_TOKENS) {
    const r = spawnSync(process.execPath, ['-e', '"process.stdout.write(JSON.stringify([process.argv0].concat(process.argv.slice(1))))"', '--', PROG_TAIL],
      { argv0: prog, windowsVerbatimArguments: true, encoding: 'utf8', windowsHide: true, timeout: 20000 });
    const want = splitArgs(`${prog} ${PROG_TAIL}`, 'crt');
    assert.deepEqual(JSON.parse(r.stdout || 'null'), want, `crt 程式名: ${prog} ${r.stderr}`);
  }
  const casesFile = path.join(root, 'argv-cases.json');
  fs.writeFileSync(casesFile, JSON.stringify([...TRUTH.map((row) => `prog.exe ${row.tail}`), ...PROG_LINES, ...PROG_LINES_ARGVW_ONLY]));
  const script = [
    "$ErrorActionPreference = 'Stop'",
    "Add-Type @'",
    'using System; using System.Runtime.InteropServices;',
    'public static class ImtArgvW {',
    '  [DllImport("shell32.dll", SetLastError=true)] static extern IntPtr CommandLineToArgvW([MarshalAs(UnmanagedType.LPWStr)] string lpCmdLine, out int pNumArgs);',
    '  [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr h);',
    '  public static string[] Split(string s) {',
    '    int n; IntPtr p = CommandLineToArgvW(s, out n);',
    '    if (p == IntPtr.Zero) return null;',
    '    try { string[] r = new string[n]; for (int i = 0; i < n; i++) r[i] = Marshal.PtrToStringUni(Marshal.ReadIntPtr(p, i * IntPtr.Size)); return r; }',
    '    finally { LocalFree(p); }',
    '  }',
    '}',
    "'@",
    `$cases = Get-Content -LiteralPath '${casesFile.replace(/'/g, "''")}' -Raw -Encoding UTF8 | ConvertFrom-Json`,
    "$rows = foreach ($c in $cases) { '[' + ((@([ImtArgvW]::Split($c)) | ForEach-Object { ConvertTo-Json ([string]$_) -Compress }) -join ',') + ']' }",
    "[Console]::Out.Write('[' + ($rows -join ',') + ']')",
  ].join('\n');
  const pr = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true });
  const got = JSON.parse(pr.stdout);
  assert.deepEqual(got.slice(0, TRUTH.length), TRUTH.map((row) => ['prog.exe', ...row.argvw]), pr.stderr);
  // 程式名那一段（引號在中間、反斜線接引號、引號沒關）：整條命令列直接和系統函式的結果比
  const progLines = [...PROG_LINES, ...PROG_LINES_ARGVW_ONLY];
  progLines.forEach((line, i) => assert.deepEqual(splitArgs(line, 'argvw'), got[TRUTH.length + i], `argvw 程式名: ${line}`));
});

test('ownerAlive：pid 在而且建立時間相符才算活著；拿不到建立時間當活著', () => {
  const rec = { pid: 10, startedAt: 1_000_000 };
  assert.equal(ownerAlive(rec, []), false);
  assert.equal(ownerAlive(rec, [{ pid: 10, createdAt: 1_002_000 }]), true);
  assert.equal(ownerAlive(rec, [{ pid: 10, createdAt: 1_900_000 }]), false);   // pid 被別的行程重用
  assert.equal(ownerAlive(rec, [{ pid: 10, createdAt: null }]), true);
});

test('createInstance：寫好實例檔、marker 格式、remove 刪檔', () => {
  const dir = newDir();
  const inst = createInstance({ runDir: dir, port: 8787 });
  assert.match(inst.marker, /^imt-inst-[0-9a-f]{12}$/);
  const rec = JSON.parse(fs.readFileSync(inst.file, 'utf8'));
  assert.equal(rec.pid, process.pid);
  assert.equal(rec.marker, inst.marker);
  assert.equal(rec.port, 8787);
  assert.ok(Math.abs(rec.startedAt - (Date.now() - process.uptime() * 1000)) < 2000);
  assert.deepEqual(fs.readdirSync(dir), [path.basename(inst.file)]);   // 沒留暫存檔
  inst.remove();
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('createInstance：寫不進去 → 丟錯；prepareInstance 回 instance=null', async () => {
  const blocker = path.join(root, `blocker-${++n}`);
  fs.writeFileSync(blocker, 'x');   // 拿檔案當資料夾 → mkdir 失敗
  assert.throws(() => createInstance({ runDir: path.join(blocker, 'run') }));
  const r = await prepareInstance({ runDir: path.join(blocker, 'run'), listProcesses: async () => [] });
  assert.equal(r.instance, null);
  assert.ok(r.error);
});

test('cleanupStale：擁有者活著不碰；擁有者不在 → 殺帶 marker 的行程、刪檔；別人的 marker 不碰', async () => {
  const dir = newDir();
  const aliveFile = writeRec(dir, 'aaaaaaaaaaaa', { pid: 100, startedAt: 5000 });
  const deadFile = writeRec(dir, 'bbbbbbbbbbbb', { pid: 200, startedAt: 5000 });
  let procs = [
    { pid: 100, createdAt: 5500, commandLine: null },
    { pid: 101, createdAt: 6000, commandLine: 'llama-server --alias imt-inst-aaaaaaaaaaaa' },
    { pid: 201, createdAt: 6000, commandLine: 'llama-server --alias imt-inst-bbbbbbbbbbbb' },
    { pid: 202, createdAt: 6000, commandLine: 'python w.py --imt-instance=imt-inst-bbbbbbbbbbbb' },
  ];
  const killed = [];
  const r = await cleanupStale({
    runDir: dir,
    listProcesses: async () => procs,
    killProcess: async (pid) => { killed.push(pid); procs = procs.filter((p) => p.pid !== pid); },
    pollMs: 1,
  });
  assert.equal(r.ok, true);
  assert.deepEqual(killed.sort(), [201, 202]);
  assert.deepEqual(r.cleaned, [{ id: 'bbbbbbbbbbbb', killed: [201, 202] }]);
  assert.deepEqual(r.skipped, ['aaaaaaaaaaaa']);
  assert.ok(fs.existsSync(aliveFile));
  assert.ok(!fs.existsSync(deadFile));
});

test('cleanupStale：殺不掉 → ok=false、列出殘留、實例檔留著', async () => {
  const dir = newDir();
  const file = writeRec(dir, 'cccccccccccc', { pid: 300, startedAt: 5000 });
  const procs = [{ pid: 301, createdAt: 1, commandLine: 'x --alias imt-inst-cccccccccccc' }];
  const r = await cleanupStale({ runDir: dir, listProcesses: async () => procs, killProcess: async () => {}, killWaitMs: 20, pollMs: 5 });
  assert.equal(r.ok, false);
  assert.deepEqual(r.leftover, [{ id: 'cccccccccccc', pids: [301] }]);
  assert.ok(fs.existsSync(file));
});

test('cleanupStale：列不出行程 → ok=false、什麼都不刪；沒有實例檔時不列行程', async () => {
  const dir = newDir();
  const file = writeRec(dir, 'dddddddddddd', { pid: 400, startedAt: 5000 });
  const r = await cleanupStale({ runDir: dir, listProcesses: async () => { throw new Error('boom'); } });
  assert.equal(r.ok, false);
  assert.match(r.error, /LIST_PROCESSES/);
  assert.ok(fs.existsSync(file));
  let called = false;
  const r2 = await cleanupStale({ runDir: newDir(), listProcesses: async () => { called = true; return []; } });
  assert.equal(r2.ok, true);
  assert.equal(called, false);
});

test('cleanupStale：內容壞掉／marker 與檔名不符的檔——沒有帶它 marker 的行程才刪', async () => {
  const dir = newDir();
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'instance-eeeeeeeeeeee.json'), '{bad');
  writeRec(dir, 'ffffffffffff', { pid: 1, startedAt: 1, marker: 'imt-inst-000000000000' });
  fs.writeFileSync(path.join(dir, 'other.txt'), 'keep');
  const r = await cleanupStale({ runDir: dir, listProcesses: async () => [] });
  assert.equal(r.ok, true);
  assert.deepEqual(fs.readdirSync(dir), ['other.txt']);
});

test('cleanupStale：內容壞掉而帶它 marker（由檔名推得）的行程還在 → 不殺、不刪檔、ok=false 並列出殘留', async () => {
  const dir = newDir();
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'instance-eeeeeeeeeeee.json');
  fs.writeFileSync(file, '{bad');
  const killed = [];
  const r = await cleanupStale({
    runDir: dir,
    listProcesses: async () => [{ pid: 501, createdAt: 1, commandLine: 'llama-server --alias imt-inst-eeeeeeeeeeee' }],
    killProcess: async (pid) => { killed.push(pid); },
    killWaitMs: 20, pollMs: 5,
  });
  assert.equal(r.ok, false);
  assert.deepEqual(r.leftover, [{ id: 'eeeeeeeeeeee', pids: [501], reason: 'BAD_INSTANCE_FILE' }]);
  assert.deepEqual(killed, []);   // 不知道擁有者是誰、還在不在：不動手
  assert.ok(fs.existsSync(file));
});

test('cleanupStale：實例檔讀不到（沒權限、被鎖住）→ 不刪檔、ok=false 帶原因；其他實例照常清；檔案已不在 → 略過', async () => {
  const dir = newDir();
  const locked = writeRec(dir, 'aaaaaaaaaaaa', { pid: 100, startedAt: 5000 });
  const gone = writeRec(dir, 'bbbbbbbbbbbb', { pid: 200, startedAt: 5000 });
  const stale = writeRec(dir, 'cccccccccccc', { pid: 300, startedAt: 5000 });
  const readFile = (file, enc) => {
    if (file === locked) throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
    if (file === gone) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    return fs.readFileSync(file, enc);
  };
  let procs = [{ pid: 301, createdAt: 1, commandLine: 'x --alias imt-inst-cccccccccccc' }];
  const r = await cleanupStale({
    runDir: dir, readFile, pollMs: 1,
    listProcesses: async () => procs,
    killProcess: async (pid) => { procs = procs.filter((p) => p.pid !== pid); },
  });
  assert.equal(r.ok, false);
  assert.match(r.error, /^READ_INSTANCE: instance-aaaaaaaaaaaa\.json EBUSY$/);
  assert.ok(fs.existsSync(locked), '讀不到的檔不可刪');
  assert.ok(fs.existsSync(gone), 'ENOENT 的不動');
  assert.deepEqual(r.cleaned, [{ id: 'cccccccccccc', killed: [301] }]);
  assert.ok(!fs.existsSync(stale));

  // 只有讀不到的檔：一樣 ok=false（不可當成「沒東西要清」）
  const dir2 = newDir();
  const f2 = writeRec(dir2, 'dddddddddddd', { pid: 1, startedAt: 1 });
  const r2 = await cleanupStale({
    runDir: dir2, listProcesses: async () => [],
    readFile: () => { throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' }); },
  });
  assert.equal(r2.ok, false);
  assert.match(r2.error, /READ_INSTANCE: instance-dddddddddddd\.json EACCES/);
  assert.ok(fs.existsSync(f2));
});

test('cleanupStale：動手前重新確認是同一個行程——pid 已被別的行程重用（建立時間不同／不帶 marker）就跳過不殺', async () => {
  const dir = newDir();
  const file = writeRec(dir, 'bbbbbbbbbbbb', { pid: 200, startedAt: 5000 });
  const first = [
    { pid: 201, createdAt: 6000, commandLine: 'llama-server --alias imt-inst-bbbbbbbbbbbb' },
    { pid: 202, createdAt: 6000, commandLine: 'python w.py --imt-instance=imt-inst-bbbbbbbbbbbb' },
    { pid: 203, createdAt: 6000, commandLine: 'python w.py --imt-instance=imt-inst-bbbbbbbbbbbb' },
  ];
  // 第一次列表之後：201 結束、pid 被不相干的行程拿去用；202 的 pid 換成另一個行程（建立時間不同）；203 還是原來那個
  let later = [
    { pid: 201, createdAt: 9000, commandLine: null },
    { pid: 202, createdAt: 9500, commandLine: null },
    { pid: 203, createdAt: 6000, commandLine: 'python w.py --imt-instance=imt-inst-bbbbbbbbbbbb' },
  ];
  let calls = 0;
  const killed = [];
  const r = await cleanupStale({
    runDir: dir, pollMs: 1,
    listProcesses: async () => { calls += 1; return calls === 1 ? first : later; },
    killProcess: async (pid) => { killed.push(pid); later = later.filter((p) => p.pid !== pid); },
  });
  assert.deepEqual(killed, [203], '被重用的 pid 不可殺');
  assert.equal(r.ok, true);
  assert.deepEqual(r.cleaned, [{ id: 'bbbbbbbbbbbb', killed: [203] }]);
  assert.ok(!fs.existsSync(file));
});

test('cleanupStale：動手前的重新列表失敗 → 不殺、ok=false、實例檔留著', async () => {
  const dir = newDir();
  const file = writeRec(dir, 'bbbbbbbbbbbb', { pid: 200, startedAt: 5000 });
  let calls = 0;
  const killed = [];
  const r = await cleanupStale({
    runDir: dir, pollMs: 1,
    listProcesses: async () => {
      calls += 1;
      if (calls > 1) throw new Error('boom');
      return [{ pid: 201, createdAt: 6000, commandLine: 'llama-server --alias imt-inst-bbbbbbbbbbbb' }];
    },
    killProcess: async (pid) => { killed.push(pid); },
  });
  assert.deepEqual(killed, []);
  assert.equal(r.ok, false);
  assert.match(r.error, /LIST_PROCESSES/);
  assert.ok(fs.existsSync(file));
});

test('prepareInstance：殘留沒清乾淨 → 不建立新實例（instance=null、reasonCode=CLEANUP_INCOMPLETE、不寫實例檔）；清乾淨才建立', async () => {
  const dir = newDir();
  writeRec(dir, 'cccccccccccc', { pid: 300, startedAt: 5000 });
  const procs = [{ pid: 301, createdAt: 1, commandLine: 'x --alias imt-inst-cccccccccccc' }];
  const r = await prepareInstance({ runDir: dir, listProcesses: async () => procs, killProcess: async () => {}, killWaitMs: 20, pollMs: 5 });
  assert.equal(r.cleanup.ok, false);
  assert.equal(r.instance, null);
  assert.equal(r.reasonCode, 'CLEANUP_INCOMPLETE');
  assert.match(r.error, /cccccccccccc pid=301/);
  assert.deepEqual(fs.readdirSync(dir), ['instance-cccccccccccc.json']);

  const r2 = await prepareInstance({ runDir: dir, listProcesses: async () => [] });
  assert.equal(r2.cleanup.ok, true);
  assert.ok(r2.instance);
  assert.equal(r2.reasonCode, null);
  assert.deepEqual(fs.readdirSync(dir), [path.basename(r2.instance.file)]);
  r2.instance.remove();
});

test('defaultRunDir：IMT_RUN_DIR 要同時有測試總開關 IMT_TEST_MODE=1 才認', () => {
  const base = path.join('C:', 'Users', 'x', 'AppData', 'Local');
  assert.equal(defaultRunDir({ LOCALAPPDATA: base, IMT_RUN_DIR: 'D:\\elsewhere' }), path.join(base, 'Yakuru', 'run'));
  assert.equal(defaultRunDir({ LOCALAPPDATA: base, IMT_RUN_DIR: 'D:\\elsewhere', IMT_TEST_MODE: '0' }), path.join(base, 'Yakuru', 'run'));
  assert.equal(defaultRunDir({ LOCALAPPDATA: base, IMT_RUN_DIR: 'D:\\elsewhere', IMT_TEST_MODE: '1' }), 'D:\\elsewhere');
  assert.equal(defaultRunDir({ IMT_RUN_DIR: 'D:\\elsewhere' }), null);
});

// 真的行程：擁有者已不在的實例留下一個帶 marker 的行程（這裡用 detached 的 node 模擬「Node 死了、子行程還在」），清理要找得到並結束它
test('cleanupStale（真行程）：找到帶 marker 的行程並結束；不在清單上的行程不受影響', { timeout: 60000 }, async () => {
  const dir = newDir();
  const id = '0f0f0f0f0f0f';
  const marker = `imt-inst-${id}`;
  // live-whisper.js 的帶法（--imt-instance=<marker> 放最後），前面有帶空白的路徑與空字串參數
  const victim = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)', '--', 'C:\\a b\\worker.py', '', `--imt-instance=${marker}`], { detached: true, stdio: 'ignore', windowsHide: true, shell: false });
  const bystander = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)', '--', `--imt-instance=${marker}0`], { detached: true, stdio: 'ignore', windowsHide: true });
  // live-plamo.js 的帶法（--alias <marker> 放最後），前面的參數有空白、結尾反斜線、空字串——Node 幫忙加的引號與跳脫兩套拆法都要認得
  const victim2 = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)', '--', '-m', 'C:\\a b\\m.gguf', '--dir', 'C:\\a b\\dir\\', '', 'say "hi"', '--alias', marker], { detached: true, stdio: 'ignore', windowsHide: true, shell: false });
  victim.unref(); bystander.unref(); victim2.unref();
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  try {
    writeRec(dir, id, { pid: 999999, startedAt: 1 });   // 擁有者不存在
    const r = await cleanupStale({ runDir: dir });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(r.cleaned.map((c) => [...c.killed].sort((a, b) => a - b)), [[victim.pid, victim2.pid].sort((a, b) => a - b)]);
    assert.equal(alive(victim.pid), false);
    assert.equal(alive(victim2.pid), false);
    assert.equal(alive(bystander.pid), true);
    assert.deepEqual(fs.readdirSync(dir), []);
  } finally {
    for (const p of [victim, bystander, victim2]) {
      try { if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(p.pid), '/F'], { stdio: 'ignore' }); else process.kill(p.pid, 'SIGKILL'); } catch { /* 已不在 */ }
    }
  }
});
