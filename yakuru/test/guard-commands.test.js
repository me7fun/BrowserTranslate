'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..');
const HOOK = path.join(ROOT, '.claude', 'hooks', 'guard-commands.js');
const { decide, parseListeners } = require(HOOK);

const MAIN = 'C:\\proj';
const WORKTREE = 'C:\\proj\\.claude\\worktrees\\w1';
const OTHER = 'C:\\other';
const EXISTING_DIRS = [MAIN, `${MAIN}\\yakuru`, `${MAIN}\\my dir`, WORKTREE, `${WORKTREE}\\yakuru`, OTHER, 'C:\\Users\\me'];

const CLAUDE_PID = 100;
const SERVER_PID = 500;
const PROCESSES = [
  { pid: 50, ppid: 1, name: 'explorer.exe', commandLine: 'explorer.exe' },
  { pid: CLAUDE_PID, ppid: 50, name: 'claude.exe', commandLine: 'claude.exe' },
  { pid: 110, ppid: CLAUDE_PID, name: 'bash.exe', commandLine: 'bash -c x' },
  { pid: 111, ppid: 110, name: 'node.exe', commandLine: 'node my-test-server.js' },
  { pid: 400, ppid: 50, name: 'tray.exe', commandLine: 'tray.exe' },
  { pid: SERVER_PID, ppid: 400, name: 'node.exe', commandLine: 'node server.js' },
  { pid: 501, ppid: SERVER_PID, name: 'claude.exe', commandLine: 'claude -p' },
  { pid: 502, ppid: 501, name: 'python.exe', commandLine: 'python worker.py' },
  { pid: 600, ppid: 50, name: 'node.exe', commandLine: 'node C:\\someone\\dev-server.js' },
  { pid: 700, ppid: 50, name: 'python.exe', commandLine: 'python train.py' },
];

function fakeEnv(overrides = {}) {
  return {
    home: 'C:\\Users\\me',
    tmp: 'C:\\Users\\me\\Temp',
    mainRoot: MAIN,
    claudePid: CLAUDE_PID,
    isDir: (dir) => EXISTING_DIRS.some((d) => d.toLowerCase() === dir.toLowerCase()),
    repoOf: (dir) => {
      const lower = dir.toLowerCase();
      if (lower.startsWith(WORKTREE.toLowerCase())) return 'worktree';
      return lower.startsWith(MAIN.toLowerCase()) ? 'main' : 'other';
    },
    localTags: () => ['v1.0.0', 'v2.0.0'],
    listeners: () => [SERVER_PID],
    processes: () => PROCESSES,
    ...overrides,
  };
}

function check(command, { tool = 'Bash', cwd = MAIN, background = false, env } = {}) {
  return decide({ tool_name: tool, cwd, tool_input: { command, run_in_background: background } }, fakeEnv(env));
}

function expectAll(commands, decision, options = {}) {
  for (const command of commands) {
    const result = check(command, options);
    assert.equal(result ? result.decision : 'pass', decision, `${options.tool || 'Bash'}：${command}${result ? `\n${result.reason}` : ''}`);
  }
}
const PS = { tool: 'PowerShell' };

test('背景執行：從標準輸入餵 python、或單獨執行 python 會擋', () => {
  const background = true;
  expectAll([
    "python - <<'EOF'\nprint(1)\nEOF",
    'python3 <<EOF\nprint(1)\nEOF',
    'cd yakuru && python - "$x" <<EOF\nprint(1)\nEOF',
    'cat a.py | python -',
    'echo hi; python -',
    'python', 'python3', 'py', 'py -3', 'python -u', 'python -X utf8', 'python3.13 -i',
    'PYTHONUTF8=1 python - <<EOF\nEOF',
    'timeout 60 python - <<EOF\nEOF',
    '"/c/Program Files/Python/python.exe" -',
    '.venv/Scripts/python.exe - <<EOF\nEOF',
  ], 'deny', { background });
  expectAll(["@'\nprint(1)\n'@ | python -", 'python', 'py -3', "& 'C:\\Python\\python.exe' -"], 'deny', { ...PS, background });
  assert.match(check('python -', { background }).reason, /背景.*先.*寫成檔/s);
});

test('背景執行：有腳本、-c、-m、--version 的 python 不擋；前景不管', () => {
  const background = true;
  expectAll([
    'python run.py', 'python -u run.py --x 1', 'python -X utf8 run.py', 'python run.py <<EOF\ndata\nEOF', 'python run.py - ',
    'python -c "print(1)"', 'python -uc "print(1)"', 'python -m http.server', 'python -Im pip list', 'python --version', 'python -V', 'py -3.13 run.py', 'py --list', 'py -0p',
    'python "$SCRIPT"', "cat > a.py <<'EOF'\npython -\nEOF\npython a.py", 'echo "python -"', 'which python', 'uv run python run.py',
    'command -v python', 'PY=$(command -v python3 || command -v python); "$PY" run.py', 'command -V py',
  ], 'pass', { background });
  expectAll(['python run.py', "Write-Output 'python -'", '& $py run.py', '(python --version)'], 'pass', { ...PS, background });
  expectAll(["python <<'EOF'\nprint(1)\nEOF", 'python'], 'pass');
});

test('python -（從標準輸入讀程式）前景、背景都擋', () => {
  for (const background of [false, true]) {
    expectAll([
      'python -', 'python3 -', 'python3.13 -', 'py -', 'py -3 -', 'py -V:3.13 -', 'python.exe -', '.venv/Scripts/python -', '"C:/Python313/python.exe" -', "'/c/Python313/python' -",
      "python - <<'PY'\nprint(1)\nPY", "python -<<'PY'\nprint(1)\nPY", 'echo x | python -', 'python - < a.py', 'python - a b <<EOF\nEOF', "python -X utf8 - <<'PY' < /dev/null\nPY",
      'python -u -', 'python -I -B -', 'python -W ignore -', 'python -Xutf8 -', 'python -Xpycache_prefix=c - ', 'python "-"', 'python - 2>&1',
      'echo hi\npython -', 'cd yakuru && python -', 'echo "$(python -)"', 'X=1 timeout 60 python -', 'if true; then python -; fi',
    ], 'deny', { background });
    expectAll([
      'python -', 'py -3 -', 'python3.13 -X utf8 -', '.venv\\Scripts\\python.exe -', '.\\.venv\\Scripts\\python -', "& 'C:\\Python313\\python.exe' -", '& "C:\\Python313\\python.exe" -u -',
      "@'\nprint(1)\n'@ | python -", "'x' | python -", '$out = python -', 'git status; python - 2>&1', 'if ($x) { python - }',
    ], 'deny', { ...PS, background });
  }
  const { reason } = check('python -');
  assert.match(reason, /python -.*標準輸入.*python -c.*寫成檔/s);
  assert.equal(check('python -', { background: true }).reason, reason, '背景執行只回報一個原因');
});

test('python -：腳本參數、-c、-m、不在指令位置的字樣不擋', () => {
  for (const background of [false, true]) {
    expectAll([
      'python -c "print(1)"', 'python -c "print(1)" -', 'python -m http.server', 'python -m json.tool -', 'python run.py', 'python -X utf8 run.py', 'python run.py -', 'python -u run.py -',
      'python -V', 'python --version', 'python -V -', 'echo "python -"', "echo 'x; python -'", 'echo python -', 'git commit -m "docs: python - 會卡住"', 'grep "python -" a.md', 'ls # python -',
      "cat > a.md <<'EOF'\n不要用 python -\npython -\nEOF",
      'claude --bg -- "$(cat <<\'BRIEF\'\n不要用 python -（括號) 不成對、引號 " 也是\npython - <<EOF\nBRIEF\n)"',
    ], 'pass', { background, cwd: WORKTREE });
    expectAll([
      'python -c "print(1)"', 'python -m http.server', 'python run.py -', 'python -X utf8 run.py', 'python --version', 'Write-Output "python -"', "Write-Output 'x; python -'",
      'git commit -m "python - 會卡住"', 'Select-String "python -" a.md', '# python -', '<# python - #> git status', "$x = @'\npython -\n'@", "claude --bg -- @'\n不要用 python -\npython -\n'@", '$x = @"\npython -\n"@',
    ], 'pass', { ...PS, background, cwd: WORKTREE });
  }
});

test('主資料夾：會改工作區、索引或分支的 git 指令會擋', () => {
  expectAll([
    'git commit -m x', 'git merge main', 'git checkout -b x', 'git switch main', 'git restore a', 'git reset --hard', 'git rebase main', 'git cherry-pick abc',
    'git revert abc', 'git am x.patch', 'git stash', 'git stash push -u', 'git stash pop', 'git clean -fd', 'git add .', 'git apply x.patch', 'git rm a', 'git mv a b',
    'git pull', 'git pull --rebase', 'git pull origin main',
    'git status && git commit -m x', 'git fetch; git reset --hard origin/main', 'git -c user.name=x commit -m x', 'git --no-pager stash', '(cd yakuru && git add .)',
    'if true; then git add .; fi', 'X=1 git add .', 'git.exe add .', "git commit -F - <<'EOF'\nmsg\nEOF", 'echo "$(git stash)"', 'git add . &&\\\n git commit -m x',
  ], 'deny');
  expectAll([
    'cd /c/proj && git commit -m x', 'cd "C:/proj" && git add .', "cd '/c/proj/my dir' && git add .", 'git -C /c/proj add .', 'git -C C:/proj/yakuru add .', 'git -C "/c/proj" pull',
    'cd /c/other && git add . && cd /c/proj && git add .', 'git -C .. -C ../../ stash', 'git --git-dir=/c/proj/.git commit -m x', 'pushd /c/proj; git add .',
  ], 'deny', { cwd: WORKTREE });
  expectAll(['git commit -m x', "git commit -m @'\nmsg\n'@", '& git add .', 'if ($?) { git commit -m x }', '$out = git stash', 'git add .; git commit -m x'], 'deny', PS);
  expectAll([
    'Set-Location C:\\proj; git add .', "cd 'C:\\proj\\my dir'; git add .", 'Set-Location -LiteralPath "C:\\proj"; git commit -m x', 'git -C C:\\proj add .', 'Push-Location C:\\proj; git stash',
  ], 'deny', { ...PS, cwd: WORKTREE });
  const { reason } = check('git commit -m x');
  assert.match(reason, /git commit/);
  assert.match(reason, /pull --ff-only/);
  assert.match(reason, /\.claude\/worktrees/);
});

test('主資料夾：唯讀指令、允許的指令、worktree、別的 repo 不擋', () => {
  expectAll([
    'git status', 'git log --oneline -5', 'git diff', 'git show HEAD', 'git fetch', 'git branch -a', 'git branch x', 'git push origin main', 'git push', 'git pull --ff-only', 'git pull --ff-only origin main',
    'git worktree add .claude/worktrees/x -b x origin/main', 'git worktree remove .claude/worktrees/x', 'git merge-base a b', 'git ls-files', 'git rev-parse HEAD', 'git config -l',
    'git clean -n', 'git clean -nd', 'git clean -fdn', 'git clean --dry-run', 'git stash list', 'git stash show -p', 'git apply --check x.patch', 'git apply --stat x.patch', 'git add -n .', 'git commit --dry-run',
    'git commit --help', 'git help commit', 'git', 'git --version', 'git log --grep "git commit"', 'echo git commit -m x', 'echo "git reset --hard"', "grep -n 'git stash' a.md", '# git commit -m x',
    'cat > note.md <<EOF\ngit commit -m x\ngit reset --hard\nEOF', "cat <<-'X'\n\tgit add .\n\tX\necho ok", 'cat <<< "git add ."', '$GIT commit -m x', 'git "$SUB"',
    'cd "$WT" && git commit -m x', 'cd /c/proj/.claude/worktrees/not-yet && git commit -m x', 'git worktree add .claude/worktrees/n -b n && git -C .claude/worktrees/n commit -m x', 'cd /c/other && git commit -m x', 'cd .claude/worktrees/w1 && git add . && git commit -m x',
    'git -C .claude/worktrees/w1 commit -m "git reset"', '(cd .claude/worktrees/w1 && git add .)', 'git -C "$(pwd)/x" add .', 'GIT_DIR=/c/other/.git git add .',
  ], 'pass');
  expectAll([
    'git commit -m x', 'git reset --hard', 'git pull', 'cd yakuru && git add .', 'cd /c/other; git add .', '(cd /c/proj && git status); git add .', 'git -C /c/proj pull --ff-only',
    'git commit -m "$(cat <<\'EOF\'\ngit reset 的說明（括號) 不成對\nEOF\n)"',
  ], 'pass', { cwd: WORKTREE });
  expectAll([
    'git status', 'git pull --ff-only', "Write-Output 'git commit'", 'git log | Select-String "git add"', "$x = @'\ngit commit -m x\n'@", '# git add .', '<# git add . #> git status', '& $git add .', 'Set-Location $wt; git add .',
    'Set-Location C:\\proj\\.claude\\worktrees\\w1; git commit -m "a`"b; git reset"', 'git -C C:\\other add .',
  ], 'pass', PS);
});

test('依名稱結束 node 會擋', () => {
  const env = { listeners: () => { throw new Error('依名稱的不該查行程'); }, processes: () => { throw new Error('依名稱的不該查行程'); } };
  expectAll([
    'taskkill /IM node.exe /F', 'taskkill //F //IM node.exe', 'taskkill -im node.exe', 'taskkill /im "node*"', 'taskkill //FI "IMAGENAME eq node.exe"', 'cmd; TASKKILL.exe /F /IM NODE.EXE', 'pkill node', 'pkill -9 -f "node server.js"', 'killall node',
    'kill $(lsof -ti:8787)', 'netstat -ano | grep 8787 | awk "{print $5}" | xargs taskkill //F //PID',
  ], 'deny', { env });
  expectAll([
    'taskkill /IM node.exe /F', 'Stop-Process -Name node', 'Stop-Process -Force -Name "node"', 'Stop-Process -Name python,node', 'spps -n node', 'kill -Name node',
    'Get-Process node | Stop-Process', 'Get-Process -Name node -ErrorAction SilentlyContinue | Stop-Process -Force', 'gps node* | kill', 'Get-Process | Where-Object { $_.ProcessName -eq \'node\' } | Stop-Process',
    'Get-Process | ? Name -eq node | Stop-Process', 'Get-Process node | ForEach-Object { Stop-Process -Id $_.Id }', 'Stop-Process -Id (Get-Process node).Id', '(Get-Process node).Kill()',
    'Stop-Process -Id (Get-NetTCPConnection -LocalPort 8787).OwningProcess -Force', 'Get-NetTCPConnection -LocalPort 8787 | ForEach-Object { Stop-Process -Id $_.OwningProcess }',
  ], 'deny', { ...PS, env });
  assert.match(check('taskkill /IM node.exe').reason, /8787/);
});

test('taskkill /T 一律擋，不用查行程', () => {
  const env = { listeners: () => { throw new Error('不該查行程'); }, processes: () => { throw new Error('不該查行程'); } };
  expectAll(['taskkill /PID 111 /T /F', 'taskkill //PID 700 //T', 'taskkill /t /im foo.exe', 'taskkill -PID 400 -T'], 'deny', { env });
  expectAll(['taskkill /PID 111 /T'], 'deny', { ...PS, env });
  assert.match(check('taskkill /PID 1 /T').reason, /父行程編號/);
});

test('給編號的：8787 伺服器與它的子孫擋，別人的 node 要確認，自己啟動的與不是 node 的放行', () => {
  for (const pid of [SERVER_PID, 501, 502]) {
    expectAll([`taskkill /PID ${pid} /F`, `taskkill //F //PID ${pid}`, `kill ${pid}`, `kill -9 ${pid}`, `kill -s TERM ${pid}`, `kill 111 ${pid}`], 'deny');
    expectAll([`Stop-Process -Id ${pid}`, `Stop-Process ${pid} -Force`, `Stop-Process -Id 111, ${pid}`, `Stop-Process -Id 111,${pid}`, `kill ${pid}`, `spps -Id:${pid}`], 'deny', PS);
  }
  expectAll(['taskkill /PID 600 /F', 'kill 600', 'kill 111 600'], 'ask');
  expectAll(['Stop-Process -Id 600'], 'ask', PS);
  assert.match(check('kill 600').reason, /600.*dev-server\.js/s);
  expectAll(['taskkill /PID 111 /F', 'kill 111', 'kill 700', 'kill 99999', 'kill 400', 'kill $!', 'kill %1', 'kill -l', 'kill -0 500', 'kill "$PID"', 'echo kill 500', 'taskkill /?', 'taskkill /IM python.exe', 'pkill -f my-server', 'pkill -f "vite node"'], 'pass');
  expectAll(['Stop-Process -Id 111', 'Stop-Process -Id $p.Id', 'Stop-Process -Name notepad', 'Get-Process node', 'Get-Process node | Select-Object Id', 'Get-Process notepad | Stop-Process', 'Get-Process node | Where-Object { $_.Id -eq $mine } | Stop-Process', 'Stop-Process -Id 500 -WhatIf'], 'pass', PS);
});

test('查行程：查不到或逾時就放行；只知道監聽編號時仍擋得下伺服器本身', () => {
  const fail = () => { throw new Error('逾時'); };
  expectAll(['kill 500', 'kill 600'], 'pass', { env: { listeners: fail, processes: fail } });
  expectAll(['kill 500'], 'deny', { env: { processes: fail } });
  expectAll(['kill 501', 'kill 600'], 'pass', { env: { processes: fail } });
  expectAll(['kill 600'], 'ask', { env: { listeners: fail } });
  expectAll(['kill 600'], 'ask', { env: { listeners: () => [] } });
  expectAll(['kill 600'], 'pass', { env: { claudePid: null } });
  const loop = [{ pid: 1, ppid: 2, name: 'node.exe', commandLine: 'a' }, { pid: 2, ppid: 1, name: 'x.exe', commandLine: 'b' }];
  expectAll(['kill 1'], 'ask', { env: { processes: () => loop } });
  const reused = [
    { pid: SERVER_PID, ppid: 1, name: 'node.exe', commandLine: 'node server.js', startedAt: 2000 },
    { pid: 800, ppid: SERVER_PID, name: 'python.exe', commandLine: 'python', startedAt: 1000 },
  ];
  expectAll(['kill 800'], 'pass', { env: { processes: () => reused } });
});

test('一行有多個 kill 時，行程只查一次，失敗也不重查', () => {
  const count = { listeners: 0, processes: 0 };
  const counted = (name, value) => () => { count[name] += 1; if (value instanceof Error) throw value; return value; };
  const command = 'kill 111; kill 700; taskkill //PID 99999 //F; kill 501';
  expectAll([command], 'deny', { env: { listeners: counted('listeners', [SERVER_PID]), processes: counted('processes', PROCESSES) } });
  assert.deepEqual(count, { listeners: 1, processes: 1 });
  expectAll([command], 'pass', { env: { listeners: counted('listeners', new Error('逾時')), processes: counted('processes', new Error('逾時')) } });
  assert.deepEqual(count, { listeners: 2, processes: 2 });
});

test('netstat 輸出只取 8787 的監聽行程', () => {
  const text = [
    '  TCP    127.0.0.1:8787         0.0.0.0:0              LISTENING       24940',
    '  TCP    [::1]:8787             [::]:0                 LISTENING       24941',
    '  TCP    127.0.0.1:8787         127.0.0.1:51063        TIME_WAIT       0',
    '  TCP    127.0.0.1:64376        127.0.0.1:8787         ESTABLISHED     48164',
    '  TCP    0.0.0.0:18787          0.0.0.0:0              LISTENING       7',
  ].join('\r\n');
  assert.deepEqual(parseListeners(text), [24940, 24941]);
});

test('tag 與 Release：建立、刪除、推送要使用者按確認', () => {
  const commands = [
    'git tag v3', 'git tag -a v3 -m "x"', 'git tag -d v1.0.0', 'git tag --delete v1.0.0', 'git tag -f v3 HEAD', 'git tag "v$V"',
    'git push --tags', 'git push origin --follow-tags', 'git push origin refs/tags/v3', 'git push origin HEAD:refs/tags/v3', 'git push origin tag v3', 'git push origin v1.0.0', 'git push origin main v1.0.0',
    'git push origin :v1.0.0', 'git push --delete origin v1.0.0', 'git push -o ci.skip origin v1.0.0', 'gh release create v3', 'gh release delete v1.0.0 -y', 'gh release edit v1.0.0 --draft', 'gh release upload v1.0.0 a.zip', 'gh -R me/x release create v3', 'cd yakuru && gh release create v3',
  ];
  expectAll(commands, 'ask', { cwd: WORKTREE });
  expectAll(['git tag v3', 'git push origin v1.0.0', 'gh release create v3 --notes "x"', "gh release create v3 --notes @'\nx\n'@"], 'ask', PS);
  assert.match(check('git tag v3').reason, /使用者/);
  expectAll(['git add . && git tag v3'], 'deny');
});

test('tag 與 Release：查詢與一般推送不問', () => {
  expectAll([
    'git tag', 'git tag -l', "git tag -l 'v1*'", 'git tag --list v1', 'git tag -n', 'git tag -n3', 'git tag --sort=-creatordate', 'git tag --sort -v:refname', 'git tag --contains HEAD', 'git tag --points-at HEAD', 'git tag -v v1.0.0', 'git tag --merged main',
    'git push', 'git push origin main', 'git push -u origin HEAD', 'git push origin HEAD:main', 'git push --dry-run --tags', 'git push origin "$BRANCH"', 'git describe --tags', 'git fetch --tags', 'git show-ref --tags',
    'gh release list', 'gh release view v1.0.0', 'gh release download v1.0.0', 'gh pr create --title "gh release create"', 'gh', 'cd /c/other && git tag v3', 'cd /c/other && gh release create v3', 'cd "$X" && git tag v3',
  ], 'pass', { cwd: WORKTREE });
  expectAll(['git push origin v1.0.0'], 'pass', { env: { localTags: () => { throw new Error('查不到'); } } });
});

test('用 Get-Process -Id 挑出行程再結束，照編號檢查', () => {
  const kills = (id) => [
    `Get-Process -Id ${id} | Stop-Process`, `Get-Process -Id ${id} -ErrorAction SilentlyContinue | Stop-Process -Force`, `Stop-Process -InputObject (Get-Process -Id ${id})`,
    `Stop-Process -Id (Get-Process -Id ${id}).Id`, `(Get-Process -Id ${id}).Kill()`, `Get-Process -Id ${id} | ForEach-Object { Stop-Process -Id $_.Id }`, `gps -Id ${id} | % { $_.Kill() }`,
  ];
  expectAll([...kills(500), ...kills('111,500'), ...kills(502)], 'deny', PS);
  expectAll(kills(600), 'ask', PS);
  expectAll([
    ...kills(111), ...kills('$mine'), 'Get-Process -Id 500', 'Get-Process -Id 500 | Select-Object Id, Path', '(Get-Process -Id 500).Path', 'Get-Process -Id 500 | ForEach-Object { $_.Id }',
    'Get-Process -Id 500 | ForEach-Object { Stop-Process -Id 111 }', 'Get-Process -Id 111,500 | Where-Object { $_.Id -eq $mine } | Stop-Process', 'Get-Process -Id 500; Stop-Process -Id 111',
    'Stop-Process -Id (Get-Process -Id 500).Parent.Id', 'if (Get-Process -Id 500) { Stop-Process -Id 111 }',
  ], 'pass', PS);
});

test('Stop-Process -WhatIf 只是預演，不擋；-WhatIf:$false 會真的執行', () => {
  expectAll(['Stop-Process -Id 500 -WhatIf:$false', 'Stop-Process -Name node -WhatIf:$False', 'Get-Process node | Stop-Process -WhatIf:$false', 'Get-Process node | ForEach-Object { Stop-Process -Id $_.Id -WhatIf:$false }'], 'deny', PS);
  expectAll([
    'Stop-Process -Id 500 -WhatIf:$true', 'Stop-Process -WhatIf -Id 500', 'Get-Process node | Stop-Process -WhatIf', 'Get-Process -Id 500 | Stop-Process -WhatIf',
    'Get-Process node | ForEach-Object { Stop-Process -Id $_.Id -WhatIf }',
  ], 'pass', PS);
});

test('冒號綁定的參數值（-InputObject:(…)）照樣看裡面挑了哪個行程', () => {
  for (const command of ['Stop-Process -InputObject:(Get-Process -Id 500)', 'Stop-Process -InputObject:$(Get-Process -Id 500)', 'Stop-Process -Id:(Get-Process -Id 500).Id']) expectAll([command], 'deny', PS);
  expectAll(['Stop-Process -InputObject:(Get-Process node)'], 'deny', PS);
  expectAll(['Stop-Process -InputObject:(Get-Process -Id 111)', 'Stop-Process -InputObject:(Get-Process notepad)'], 'pass', PS);
});

test('呼叫函式時帶 global:、script:、local:、private: 也找得到定義', () => {
  for (const prefix of ['global:', 'script:', 'local:', 'private:', 'GLOBAL:']) {
    expectAll([`function ${prefix}Stop-Test { Stop-Process -Id 500 }; ${prefix}Stop-Test`], 'deny', PS);
  }
  for (const command of ['function Stop-Test { Stop-Process -Id 500 }; script:Stop-Test', 'function global:Stop-Test { Stop-Process -Id 500 }; & global:Stop-Test',
    'function global:F { global:F; Stop-Process -Id 500 }; global:F']) expectAll([command], 'deny', PS);
  expectAll(['function global:Stop-Test { Stop-Process -Id 500 }; Write-Output ready', 'function global:Stop-Test { Stop-Process -Id 111 }; global:Stop-Test'], 'pass', PS);
});

test('-WhatIf 的冒號值只有明確是 $true 或 1 才算預演', () => {
  for (const value of [':0', ':($false)', ': $false', ':(0)', ':$($false)', ': ($false)', ':$dryRun']) {
    expectAll([`Stop-Process -Id 500 -WhatIf${value}`], 'deny', PS);
    expectAll([`Get-Process -Id 500 | Stop-Process -WhatIf${value}`], 'deny', PS);
    expectAll([`Get-Process node | ForEach-Object { Stop-Process -Id $_.Id -WhatIf${value} }`], 'deny', PS);
  }
  for (const value of ['', ':$true', ':$TRUE', ':1', ':($true)', ':(1)', ':$($true)', ': $true', ': ($true)']) {
    expectAll([`Stop-Process -Id 500 -WhatIf${value}`, `Get-Process -Id 500 | Stop-Process -WhatIf${value}`, `Stop-Process -WhatIf${value} -Id 500`], 'pass', PS);
  }
  expectAll(['Stop-Process -Id 111 -WhatIf:0', 'Stop-Process -Id 111 -WhatIf: $false'], 'pass', PS);
});

test('重新導向目標裡的 $(…) 會執行，照樣檢查；heredoc 的分隔字不會', () => {
  expectAll(['cat > /tmp/out-$(git tag v3) <<EOF\nx\nEOF', 'echo x >> "$(git tag v3)"', '> $(git tag v3)', '(echo x) 2> $(git tag v3)', 'cat < <(git tag v3)', 'cat <<< "$(git tag v3)"'], 'ask', { cwd: WORKTREE });
  expectAll(['"x" > "out-$(git tag v3)"'], 'ask', { ...PS, cwd: WORKTREE });
  expectAll(['cat > "/tmp/$(date +%s).txt" <<EOF\ngit tag v3\nEOF', 'git log > "$(git rev-parse --show-toplevel)/log.txt"', 'echo x > /tmp/git-tag 2>&1', "cat <<'$(git tag v3)'\nx\n$(git tag v3)"], 'pass', { cwd: WORKTREE });
  expectAll(['git log > "$(git rev-parse --show-toplevel)\\log.txt"', 'git status 2>$null'], 'pass', { ...PS, cwd: WORKTREE });
});

test('PowerShell 只定義函式不算執行，呼叫了才檢查；其他區塊照樣檢查', () => {
  const options = { ...PS, cwd: WORKTREE };
  expectAll([
    'function Stop-Test { Stop-Process -Id 500 }; Write-Output ready', 'function Stop-Test($id) { Stop-Process -Id 500 }', 'function Stop-Test ($id) { Stop-Process -Id 500 }\nWrite-Output ready',
    'function Stop-Test\n{\n  Stop-Process -Id 500\n}\nWrite-Output ready', 'filter Stop-Test { Stop-Process -Id 500 }', 'function Go { cd C:\\proj }; git add .', 'function Go { cd C:\\proj; Go }; Write-Output git',
  ], 'pass', options);
  expectAll([
    'function Stop-Test { Stop-Process -Id 500 }; Stop-Test', 'function global:Stop-Test\n{ Stop-Process -Id 500 }\n& Stop-Test', 'function Go { cd C:\\proj; Go }; Go; git add .', 'function F { 1 }\nStop-Process -Id 500', 'function F { 1 } Stop-Process -Id 500', 'function F { 1 }#c\nStop-Process -Id 500',
    'function F\n{\n  param($a = { 1 })\n  if ($a) { Write-Output 1 }\n}\nStop-Process -Id 500', 'function F($a) {\n  git status\n}\nF 1\ncd C:\\proj\ngit commit -m x',
    '& { Stop-Process -Id 500 }', '1 | ForEach-Object { Stop-Process -Id 500 }', 'if ($x) { Stop-Process -Id 500 }', 'foreach ($p in 1) { Stop-Process -Id 500 }', '& { cd C:\\proj; git add . }', "Write-Output 'function'; Stop-Process -Id 500",
  ], 'deny', options);
});

test('git push --repo 之後的第一個位置參數仍是遠端，不是要推的 tag', () => {
  expectAll(['git push --repo=origin v1.0.0', 'git push --repo origin v1.0.0'], 'pass', { cwd: WORKTREE });
  expectAll(['git push --repo=up origin v1.0.0', 'git push --repo up origin v1.0.0'], 'ask', { cwd: WORKTREE });
});

test('解析不了或輸入不完整就放行', () => {
  expectAll(['git add "沒有收尾', "git add 'x", 'echo $(git add .', 'git add `x', '', ';;; git', ')))', '((((', '<<', 'git commit <<EOF'], 'pass', { cwd: WORKTREE });
  expectAll(['git add "沒有收尾', "@'\ngit add .", 'if (1) { git add .'], 'pass', PS);
  for (const input of [null, {}, { tool_name: 'Bash' }, { tool_name: 'Bash', tool_input: {} }, { tool_name: 'Bash', tool_input: { command: 5 } }, { tool_name: 'Bash', tool_input: { command: 'git add .' } }]) {
    assert.equal(decide(input, fakeEnv()), null, JSON.stringify(input));
  }
});

function git(cwd, ...args) {
  return execFileSync('git', args, {
    cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' },
  });
}

function makeRepo(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'guard commands-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const main = path.join(base, 'main');
  const other = path.join(base, 'other');
  const worktree = path.join(main, '.claude', 'worktrees', 'w1');
  fs.mkdirSync(path.join(main, '.claude', 'hooks'), { recursive: true });
  fs.mkdirSync(path.join(main, 'sub'));
  fs.mkdirSync(other);
  fs.copyFileSync(HOOK, path.join(main, '.claude', 'hooks', 'guard-commands.js'));
  git(main, 'init', '-q');
  git(main, 'add', '.');
  git(main, 'commit', '-q', '-m', 'init');
  git(main, 'tag', 'v1');
  git(main, 'worktree', 'add', '-q', worktree, '-b', 'w1');
  git(other, 'init', '-q');
  return { main, other, worktree };
}

function runHook(projectDir, stdin) {
  const r = spawnSync(process.execPath, [path.join(projectDir, '.claude', 'hooks', 'guard-commands.js')], {
    input: typeof stdin === 'string' ? stdin : JSON.stringify(stdin), encoding: 'utf8', windowsHide: true, timeout: 30000,
  });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : null;
}

test('整支 hook：真的 repo 與 worktree，分得出主資料夾、worktree、別的 repo', (t) => {
  const { main, other, worktree } = makeRepo(t);
  const run = (command, cwd, from = main) => {
    const out = runHook(from, { hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, tool_input: { command } });
    if (out) assert.equal(out.hookEventName, 'PreToolUse');
    return out ? out.permissionDecision : 'pass';
  };
  const slash = (p) => p.replace(/\\/g, '/');
  assert.equal(run('git commit -m x', main), 'deny');
  assert.equal(run('git add .', path.join(main, 'sub')), 'deny');
  assert.equal(run('git commit -m x', main.toUpperCase()), process.platform === 'win32' ? 'deny' : 'pass');
  assert.equal(run('git commit -m x', worktree), 'pass');
  assert.equal(run(`cd "${slash(main)}" && git add .`, worktree), 'deny');
  assert.equal(run(`git -C "${slash(main)}" add .`, worktree, worktree), 'deny', '從 worktree 開的對話也要認得主資料夾');
  assert.equal(run('git add .', other), 'pass');
  assert.equal(run('git pull --ff-only', main), 'pass');
  assert.equal(run('git push origin v1', worktree), 'ask');
  assert.equal(run('git push origin w1', worktree), 'pass');
  assert.equal(run('git tag v2', worktree), 'ask');
  assert.equal(run('git tag v2', other), 'pass');
});

test('整支 hook：壞的輸入一律放行、不輸出', (t) => {
  const { main } = makeRepo(t);
  for (const stdin of ['', '{', 'null', '[]', '"x"', '{"tool_name":"Bash"}']) assert.equal(runHook(main, stdin), null, stdin);
});

test('專案設定有登記這支 hook、關掉署名，收工驗證的測試檔都在', () => {
  const settings = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude', 'settings.json'), 'utf8'));
  const entry = settings.hooks.PreToolUse.find((h) => JSON.stringify(h).includes('guard-commands.js'));
  assert.equal(entry.matcher, 'Bash|PowerShell');
  assert.match(entry.hooks[0].command, /^node "\$\{CLAUDE_PROJECT_DIR\}\/\.claude\/hooks\/guard-commands\.js"$/);
  assert.deepEqual(settings.attribution, { commit: '', pr: '' });
  const { verify } = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude', 'engineering-discipline.config.json'), 'utf8'));
  const patterns = [...verify.command.matchAll(/"([^"]+\.test\.js)"/g)].map((m) => m[1]);
  assert.ok(patterns.length >= 8, verify.command);
  for (const pattern of patterns) assert.ok(fs.globSync(pattern, { cwd: ROOT }).length > 0, `verify.command 的 ${pattern} 沒有對到任何檔案`);
});
