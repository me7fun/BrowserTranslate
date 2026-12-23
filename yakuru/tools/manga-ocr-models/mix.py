# -*- coding: utf-8 -*-
"""讀字混用（P3-3）：純後處理，吃兩個以上「同一個輸入框 run」跑出的讀字 run，逐塊挑一個的 text。

開發用：不進產品路徑。只用標準庫。三個子指令：

  rules   試規則：主 run（--main）＋副 run（--sub，可換成任何模型）逐條試「不看參考答案」的規則，
          有門檻的在「可計分頁依 id 排序、奇偶分兩半」上一半定門檻、另一半報數字，再對調；另算上限（看參考答案）。
          印表並寫 <樣本根>/out/<--out>/mix-rules.json。
  make    依一條規則寫成新的讀字 run（runs/p33-mix-<名稱>/），run.json 寫明規則。
  oracle  上限：每個計分群組挑「和參考最接近的那個 run」（要看參考答案，只當上限），寫成 run。

  python -I -B mix.py rules  --set <p33-root> --groups <analyze 的 out 名> --main p33-mangaocr-tight --sub p33-mit48px-tight --out p33-mix-tight-mit
  python -I -B mix.py make   --set <p33-root> --main p33-mangaocr-tight --sub p33-rapidocr-tight --rule "a,c:k=1.5" --run p33-mix-tight-rapid-ac
  python -I -B mix.py oracle --set <p33-root> --groups <out 名> --runs p33-mangaocr-tight,p33-mit48px-tight,p33-rapidocr-tight --run p33-mix-oracle-tight

--groups：先跑 `node analyze.js --set <p33-root> --runs <main>,<sub>[,…] --out <名>`，它寫的 out/<名>/groups.json
（每個 run 所有計分群組：參考塊、框 id 依閱讀順序、正規化後的參考字、cls）。同一個輸入框 run 的群組結構只看框，
所以各 run 相同；本工具會檢查。群組內各框的字照 detIds 順序接起來、照 manga-compare 的規則正規化後和參考比編輯距離——
本工具用 Python 重算（normalize_text／edit_distance 照 score.js），載入時會把每個 run 重算的距離和 groups.json 逐群組核對，
不同就停下（表示 Python 版正規化和 score.js 不一致）。最後的正式數字仍以 `analyze.js` 對 make 寫出的 run 為準。

規則（換成副 run 的條件；--rule 用逗號接多條＝任一條成立就換，條件寫法 名稱[:參數=值]…）：
  a        副 run 自己判的方向（modelDir）是橫書 h
  asp:r=R  框的寬 ÷ 高 ≥ R（不靠模型判方向）
  b        輸入框的 kind 是 text_free（找字模型判的框外字；p33-in-ref 的 kind 是參考的 kind，這條不會成立）
  e        主 run 讀出空字串、副 run 不是空的
  c:k=K    主 run 讀出的字數 > K × 框裡依字級估的字數。字級＝副 run 各行的行粗（直排取行框寬、橫排取高）中位數，
           副 run 沒有行資訊就用框的短邊；估的字數＝框面積 ÷ 字級²（至少 1）。也含 e
  l:k=K    主 run 的字數 > K × 副 run 的字數 ＋ 2（字數都是正規化後）
  d:tm=T:ts=S  主 run 的 conf < T 且副 run 的 conf ≥ S（conf 是 null 當 0）
  ad       --dir-run 那個 run 判的方向（modelDir）是橫書 h（主副都沒有自判方向時借別的模型的；那個模型也得跑）
  x        主 run 生成到上限（block 的 hitLimit 為真；PaddleOCR-VL 失控重複）
  g        主 run 的字含日文以外的字元（GARBAGE_OK 以外：藏文、諺文、西里爾等；PaddleOCR-VL 的亂碼）
  w:n=N    主 run 的字含連續 N 個以上半形／全形拉丁字母（亂編的英文句子）
  cf:m=M   兩個 run 讀的字不同（正規化後），且副 run 的 conf ≥ 主 run 的 conf ＋ M
  cq:m=M   同上，但 conf 先各自換成「在自己 run 全部塊裡的分位數」（0–1；兩個模型的 conf 尺度不同），副 ≥ 主 ＋ M

dedupe 子指令（找字框互相套疊的去重；讀字是逐框獨立的，拿掉某些框＝沒框到它重跑）：
  python -I -B mix.py dedupe --set <p33-root> --src p33-mangaocr-best --mode in|out|rule --run p33-mangaocr-best-ddin [--inside 0.7]
  套疊＝小框面積 ≥ --inside 落在大框裡（面積相同取 id 小的當大框）。in＝拿掉所有當過小框的框；out＝拿掉所有當過大框的框；
  rule＝不看參考答案的規則：大框裡「最外層的小框」（不在另一個小框裡的）有 ≥ 2 個 → 大框是把幾塊併在一起，拿掉大框；
  只有 1 個 → 小框是只框到一部分，拿掉它裡面所有的小框。run.json 寫套疊清單與拿掉了哪些。
"""
import argparse
import bisect
import json
import math
import re
import statistics
import sys
import unicodedata
from pathlib import Path

NAME_RE = re.compile(r'^[A-Za-z0-9][A-Za-z0-9._-]*$')

# ---------------------------------------------------------------- score.js 的正規化與編輯距離（照抄行為）
_WS = re.compile(r'[\s\u200B-\u200D\u2060\uFEFF\u00AD]+')
_DOTS = re.compile(r'[.・]{2,}')
_TILDE = re.compile(r'[〜~]')
_DASH = re.compile(r'[―—–─\u2010\u2212\-]')


def normalize_text(s):
    if not isinstance(s, str):
        return ''
    s = unicodedata.normalize('NFKC', s)
    s = _WS.sub('', s)
    s = _DOTS.sub('…', s)
    s = _TILDE.sub('〜', s)
    return _DASH.sub('ー', s)


def edit_distance(a, b):
    if not a:
        return len(b)
    if not b:
        return len(a)
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


# ---------------------------------------------------------------- 讀資料

def read_json(p):
    return json.loads(Path(p).read_text(encoding='utf-8-sig'))


def write_json(p, obj, indent=None):
    Path(p).parent.mkdir(parents=True, exist_ok=True)
    Path(p).write_text(json.dumps(obj, ensure_ascii=False, indent=indent) + '\n', encoding='utf-8')


def die(msg, code=2):
    print(f'錯誤：{msg}', file=sys.stderr)
    sys.exit(code)


def load_run(root, name):
    """{page: {id(str): block}}，另回 run.json。"""
    d = Path(root) / 'runs' / name
    if not d.is_dir():
        die(f'run 不存在：{d}')
    pages = {}
    for f in sorted(d.glob('*.json')):
        if f.name == 'run.json' or f.name.startswith('_'):
            continue
        doc = read_json(f)
        pages[doc.get('page', f.stem)] = {str(b['id']): b for b in doc.get('blocks', [])}
    rj = read_json(d / 'run.json') if (d / 'run.json').is_file() else {}
    return pages, rj


def load_groups(root, out_name, need):
    f = Path(root) / 'out' / out_name / 'groups.json'
    if not f.is_file():
        die(f'找不到 {f}（先跑 analyze.js --runs … --out {out_name}）')
    doc = read_json(f)
    have = doc.get('runs', [])
    miss = [n for n in need if n not in have]
    if miss:
        die(f'{f} 沒有這些 run 的群組：{", ".join(miss)}（analyze.js 的 --runs 要包含它們）')
    base = doc['groups'][need[0]]
    sig = [(g['page'], tuple(map(str, g['refIds'])), tuple(map(str, g['detIds']))) for g in base]
    for n in need[1:]:
        s2 = [(g['page'], tuple(map(str, g['refIds'])), tuple(map(str, g['detIds']))) for g in doc['groups'][n]]
        if s2 != sig:
            die(f'{need[0]} 和 {n} 的群組結構不同（不是同一個輸入框 run？）')
    return doc


class Data:
    """主 run＋其他 run 的每塊資料與群組結構；可對任一「每塊選哪個 run」算 CER。"""

    def __init__(self, root, groups_doc, names, dir_run=None):
        self.names = names
        self.runs = {n: load_run(root, n)[0] for n in names}
        annotate(self.runs, names[0], load_run(root, dir_run)[0] if dir_run else None)
        self.groups = []
        for g in groups_doc['groups'][names[0]]:
            self.groups.append({'page': g['page'], 'refIds': g['refIds'], 'detIds': [str(x) for x in g['detIds']],
                                'ref': g['ref'], 'len': g['len'], 'missing': g['missing'], 'cls': g['cls']})
        self._cache = {}
        # 核對：Python 重算的距離＝groups.json 的距離
        bad = []
        for n in names:
            for g, gj in zip(self.groups, groups_doc['groups'][n]):
                d = self.dist(g, {k: n for k in g['detIds']})
                if d != gj['dist']:
                    bad.append(f'{n} {g["page"]} 參考塊 {g["refIds"]}：Python {d} ≠ analyze {gj["dist"]}（got {gj["got"]!r}）')
        if bad:
            die('Python 重算的編輯距離和 analyze.js 不同（正規化不一致）：\n  ' + '\n  '.join(bad[:20]), 1)
        pages = sorted({g['page'] for g in self.groups})
        self.half = {p: i % 2 for i, p in enumerate(pages)}
        self.pages = pages

    def block(self, run, page, bid):
        return self.runs[run].get(page, {}).get(bid)

    def text(self, run, page, bid):
        b = self.block(run, page, bid)
        return b.get('text', '') if b and isinstance(b.get('text'), str) else ''

    def dist(self, g, choice):
        """choice：{detId: run}；沒列的用主 run。"""
        if g['missing']:
            return g['len']
        got = normalize_text(''.join(self.text(choice.get(k, self.names[0]), g['page'], k) for k in g['detIds']))
        key = (g['page'], tuple(g['refIds']), got)
        if key not in self._cache:
            self._cache[key] = edit_distance(g['ref'], got)
        return self._cache[key]

    def evaluate(self, pick, half=None):
        """pick：{(page, detId): run}。回彙總（全體、排版字）、和主 run 比的變好／變壞／不變群組數、改了幾塊。"""
        main = self.names[0]
        agg = {'all': [0, 0, 0, 0], 'typeset': [0, 0, 0, 0]}     # chars, errors, groups, exact
        better = worse = same = 0
        changed = 0
        for g in self.groups:
            if half is not None and self.half[g['page']] != half:
                continue
            choice = {k: pick.get((g['page'], k), main) for k in g['detIds']}
            d = self.dist(g, choice)
            d0 = self.dist(g, {})
            ch = [k for k, r in choice.items() if r != main and normalize_text(self.text(r, g['page'], k))
                  != normalize_text(self.text(main, g['page'], k))]
            changed += len(ch)
            if ch:
                if d < d0:
                    better += 1
                elif d > d0:
                    worse += 1
                else:
                    same += 1
            for key in ('all', 'typeset'):
                if key == 'typeset' and g['cls'].get('font') != 'typeset':
                    continue
                a = agg[key]
                a[0] += g['len']; a[1] += d; a[2] += 1; a[3] += (0 if g['missing'] or d else 1)
        out = {k: {'chars': v[0], 'errors': v[1], 'groups': v[2], 'cer': (v[1] / v[0]) if v[0] else None,
                   'exactRate': (v[3] / v[2]) if v[2] else None} for k, v in agg.items()}
        out.update({'changedBlocks': changed, 'groupsBetter': better, 'groupsWorse': worse, 'groupsSame': same})
        return out


# ---------------------------------------------------------------- 規則

def parse_rule(spec):
    """'a,c:k=1.5,d:tm=0.7:ts=0.8' → [('a', {}), ('c', {'k': 1.5}), ('d', {...})]"""
    out = []
    for part in [p.strip() for p in spec.split(',') if p.strip()]:
        bits = part.split(':')
        name, params = bits[0], {}
        for b in bits[1:]:
            k, _, v = b.partition('=')
            params[k] = float(v)
        if name not in RULES:
            die(f'不認得的規則：{name}（可用：{", ".join(RULES)}）')
        need = RULE_PARAMS[name]
        if set(params) != set(need):
            die(f'規則 {name} 要給參數 {need}，拿到 {sorted(params)}')
        out.append((name, params))
    return out


def rule_str(rule):
    return ','.join(n + ''.join(f':{k}={v:g}' for k, v in p.items()) for n, p in rule)


def _box_wh(b):
    x0, y0, x1, y1 = b['box']
    return max(1.0, float(x1) - float(x0)), max(1.0, float(y1) - float(y0))


def char_size(sb, mb):
    """副 run 各行行粗中位數；沒有行資訊用框短邊。"""
    w, h = _box_wh(mb)
    th = []
    if sb:
        d = sb.get('modelDir') or 'v'
        for l in sb.get('lines') or []:
            if l.get('ruby') or l.get('dup') or not (l.get('text') or '').strip() or 'box' not in l:
                continue
            x0, y0, x1, y1 = l['box']
            th.append((x1 - x0) if d == 'v' else (y1 - y0))
    s = statistics.median(th) if th else min(w, h)
    return max(1.0, float(s))


def r_a(mb, sb, p):
    return bool(sb) and sb.get('modelDir') == 'h'


def r_asp(mb, sb, p):
    w, h = _box_wh(mb)
    return w / h >= p['r']


def r_b(mb, sb, p):
    return mb.get('kind') == 'text_free'


def r_e(mb, sb, p):
    return not normalize_text(mb.get('text')) and bool(sb) and bool(normalize_text(sb.get('text')))


def r_c(mb, sb, p):
    if r_e(mb, sb, p):
        return True
    w, h = _box_wh(mb)
    s = char_size(sb, mb)
    cap = max(1.0, w * h / (s * s))
    return len(normalize_text(mb.get('text'))) > p['k'] * cap


def r_l(mb, sb, p):
    if not sb:
        return False
    return len(normalize_text(mb.get('text'))) > p['k'] * len(normalize_text(sb.get('text'))) + 2


def r_d(mb, sb, p):
    if not sb:
        return False
    cm = mb.get('conf') or 0.0
    cs = sb.get('conf') or 0.0
    return cm < p['tm'] and cs >= p['ts']


def r_ad(mb, sb, p):
    return mb.get('_dir') == 'h'


def r_x(mb, sb, p):
    return bool(mb.get('hitLimit'))


# 日文漫畫裡會出現的字元：假名、漢字、日文標點、全形、ASCII、Latin-1、常見符號（♡♪★、箭頭、圈數字、框線）
GARBAGE_OK = re.compile(
    '[\u3040-\u30FF\u31F0-\u31FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u3000-\u303F\u3200-\u33FF\uFF00-\uFFEF'
    '\u0020-\u007E\u00A0-\u00FF\u2000-\u206F\u2100-\u214F\u2190-\u22FF\u2460-\u24FF\u2500-\u27BF]')


def r_g(mb, sb, p):
    t = mb.get('text') or ''
    return any(not GARBAGE_OK.match(ch) for ch in t)


def r_w(mb, sb, p):
    t = unicodedata.normalize('NFKC', mb.get('text') or '')
    return re.search('[A-Za-z]{%d,}' % int(p['n']), t) is not None


def _differ(mb, sb):
    return bool(sb) and normalize_text(mb.get('text')) != normalize_text(sb.get('text'))


def r_cf(mb, sb, p):
    return _differ(mb, sb) and (sb.get('conf') or 0.0) >= (mb.get('conf') or 0.0) + p['m']


def r_cq(mb, sb, p):
    return _differ(mb, sb) and sb.get('_pct', 0.0) >= mb.get('_pct', 0.0) + p['m']


RULES = {'a': r_a, 'asp': r_asp, 'b': r_b, 'e': r_e, 'c': r_c, 'l': r_l, 'd': r_d,
         'ad': r_ad, 'x': r_x, 'g': r_g, 'w': r_w, 'cf': r_cf, 'cq': r_cq}
RULE_PARAMS = {'a': [], 'asp': ['r'], 'b': [], 'e': [], 'c': ['k'], 'l': ['k'], 'd': ['tm', 'ts'],
               'ad': [], 'x': [], 'g': [], 'w': ['n'], 'cf': ['m'], 'cq': ['m']}
GRID = {
    'asp': [{'r': r} for r in (1.2, 1.5, 2.0, 3.0)],
    'c': [{'k': k} for k in (1.25, 1.5, 2.0, 2.5, 3.0, 4.0)],
    'l': [{'k': k} for k in (1.2, 1.3, 1.5, 2.0, 3.0)],
    'd': [{'tm': tm, 'ts': ts} for tm in (0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95)
          for ts in (0.0, 0.5, 0.7, 0.8, 0.9, 0.95, 0.98)],
    'w': [{'n': n} for n in (4, 6, 10, 20)],
    'cf': [{'m': m} for m in (-0.2, -0.1, -0.05, 0.0, 0.02, 0.05, 0.1, 0.2)],
    'cq': [{'m': m} for m in (-0.2, -0.1, 0.0, 0.1, 0.2, 0.3, 0.4)],
}


def annotate(runs, main=None, dir_blocks=None):
    """規則要用的衍生欄位（只在記憶體裡的 block，不寫回檔）：_pct＝conf 在自己 run 全部塊（全部頁）裡的分位數
    （比它小的比例＋相同的一半；null 當 0）；給 dir_blocks（--dir-run 的 {page:{id:block}}）時主 run 每塊帶 _dir＝那個 run 同一塊的 modelDir。"""
    for blocks_by_page in runs.values():
        allb = [b for bl in blocks_by_page.values() for b in bl.values()]
        confs = sorted((b.get('conf') or 0.0) for b in allb)
        n = len(confs)
        for b in allb:
            c = b.get('conf') or 0.0
            lo = bisect.bisect_left(confs, c)
            hi = bisect.bisect_right(confs, c)
            b['_pct'] = (lo + (hi - lo) / 2) / n if n else 0.0
    if dir_blocks is not None:
        for page, bl in runs[main].items():
            for bid, b in bl.items():
                o = dir_blocks.get(page, {}).get(bid)
                b['_dir'] = o.get('modelDir') if o else None


def picks_for(data, rule, main, sub):
    """每塊是否換成副 run → {(page, id): sub}。對所有在主 run 裡的塊（不只計分群組）。"""
    pick = {}
    for page, blocks in data.runs[main].items():
        sblocks = data.runs[sub].get(page, {})
        for bid, mb in blocks.items():
            sb = sblocks.get(bid)
            if sb is None:
                continue
            if any(RULES[n](mb, sb, p) for n, p in rule):
                pick[(page, bid)] = sub
    return pick


def combos(names):
    """一組規則名稱 → 所有參數組合（沒參數的規則固定）。"""
    lists = [[(n, p) for p in GRID[n]] if RULE_PARAMS[n] else [(n, {})] for n in names]
    out = [[]]
    for l in lists:
        out = [o + [x] for o in out for x in l]
    return out


def pct(x):
    return '—' if x is None else f'{x * 100:.2f}%'


def pp(x):
    return '—' if x is None else f'{x * 100:+.2f}'


# ---------------------------------------------------------------- rules 子指令

RULE_SETS = [['a'], ['asp'], ['b'], ['e'], ['c'], ['l'], ['d'],
             ['a', 'e'], ['a', 'c'], ['a', 'd'], ['b', 'c'], ['a', 'b'], ['a', 'c', 'd'], ['a', 'b', 'c'],
             ['asp', 'c'], ['asp', 'c', 'd'], ['a', 'b', 'c', 'd']]


def parse_rule_sets(spec):
    """'asp;b;d;x+g' → [['asp'], ['b'], ['d'], ['x', 'g']]"""
    out = []
    for part in [p.strip() for p in spec.split(';') if p.strip()]:
        rs = [x.strip() for x in part.split('+') if x.strip()]
        for n in rs:
            if n not in RULES:
                die(f'--rule-sets 有不認得的規則：{n}（可用：{", ".join(RULES)}）')
        out.append(rs)
    return out


def cmd_rules(a):
    root = a.set
    main = a.main
    subs = [s for s in a.sub.split(',') if s]
    oracle_sets = [[x for x in s.split('+') if x] for s in (a.oracle_sets or '').split(';') if s.strip()]
    extras = []
    for s in oracle_sets:
        for n in s:
            if n not in [main] + subs + extras:
                extras.append(n)
    names = [main] + subs + extras
    for n in names + ([a.dir_run] if a.dir_run else []):
        if not NAME_RE.match(n):
            die(f'名稱只能用英數字與 . _ -：{n}')
    gdoc = load_groups(root, a.groups, names)
    data = Data(root, gdoc, names, dir_run=a.dir_run)
    rule_sets = parse_rule_sets(a.rule_sets) if a.rule_sets else RULE_SETS
    base = data.evaluate({})
    base_h = [data.evaluate({}, 0), data.evaluate({}, 1)]
    print(f'頁 {len(data.pages)}（兩半：{sum(1 for v in data.half.values() if v == 0)}／{sum(1 for v in data.half.values() if v == 1)}）；'
          f'群組 {base["all"]["groups"]}（排版字 {base["typeset"]["groups"]}）')
    print(f'單用 {main}：排版字 {pct(base["typeset"]["cer"])}、全體 {pct(base["all"]["cer"])}'
          f'（前半排版字 {pct(base_h[0]["typeset"]["cer"])}、後半 {pct(base_h[1]["typeset"]["cer"])}）')
    single = {}
    for n in names[1:]:
        e = data.evaluate({(p, k): n for p, bl in data.runs[main].items() for k in bl})
        single[n] = e
        print(f'單用 {n}：排版字 {pct(e["typeset"]["cer"])}、全體 {pct(e["all"]["cer"])}')
    report = {'main': main, 'subs': subs, 'extras': extras, 'dirRun': a.dir_run, 'groups': a.groups, 'pages': data.pages,
              'halves': {'0': [p for p in data.pages if data.half[p] == 0], '1': [p for p in data.pages if data.half[p] == 1]},
              'base': base, 'baseHalves': base_h, 'single': single, 'oracle': {}, 'rules': []}

    # 上限：每個群組挑最接近參考的 run（看參考答案）
    subsets = oracle_sets or ([names] + [[main, s] for s in names[1:]] if len(names) > 2 else [names])
    for subset in subsets:
        pick = oracle_pick(data, subset)
        e = data.evaluate(pick)
        report['oracle']['+'.join(subset)] = e
        print(f'上限（{"＋".join(subset)}，每群挑最接近參考的）：排版字 {pct(e["typeset"]["cer"])}（{pp(e["typeset"]["cer"] - base["typeset"]["cer"])} pp）、'
              f'全體 {pct(e["all"]["cer"])}（{pp(e["all"]["cer"] - base["all"]["cer"])} pp）；改了 {e["changedBlocks"]} 塊')

    def halves(e0, e1):
        d0 = e0['typeset']['cer'] - base_h[0]['typeset']['cer']
        d1 = e1['typeset']['cer'] - base_h[1]['typeset']['cer']
        return {'half0TypesetDiff': d0, 'half1TypesetDiff': d1, 'stable': d0 < 0 and d1 < 0}

    for sub in subs:
        print(f'\n== 副 run：{sub} ==')
        head = ['規則', '門檻（定在）', '改塊', '好/壞/同', '排版字 CER', '差 pp', '全體 CER', '差 pp', '前半 pp', '後半 pp', '兩半都好']
        rows = [head]
        for rs in rule_sets:
            cands = combos(rs)
            if len(cands) == 1:
                rule = cands[0]
                pick = picks_for(data, rule, main, sub)
                e = data.evaluate(pick)
                hv = halves(data.evaluate(pick, 0), data.evaluate(pick, 1))
                rows.append(_row(rule_str(rule), '（無門檻）', e, base, hv))
                report['rules'].append({'sub': sub, 'rule': rule_str(rule), 'tuned': False, 'all': e, **hv})
                continue
            # 有門檻：一半定、另一半報；再對調
            res = {}
            evals = []
            for rule in cands:
                pick = picks_for(data, rule, main, sub)
                evals.append((rule, pick, data.evaluate(pick, 0), data.evaluate(pick, 1), data.evaluate(pick)))
            def best(h):
                k = 2 + h
                return min(evals, key=lambda t: (t[k]['typeset']['cer'], t[k]['all']['cer']))
            b0, b1 = best(0), best(1)
            # 交叉：half1 用 half0 定的門檻、half0 用 half1 定的
            cross_pick = {}
            for (pg, bid), r in b0[1].items():
                if data.half.get(pg, 0) == 1:
                    cross_pick[(pg, bid)] = r
            for (pg, bid), r in b1[1].items():
                if data.half.get(pg, 1) == 0:
                    cross_pick[(pg, bid)] = r
            ce = data.evaluate(cross_pick)
            ball = min(evals, key=lambda t: (t[4]['typeset']['cer'], t[4]['all']['cer']))
            hv = halves(b1[2], b0[3])          # 前半用後半定的門檻、後半用前半定的
            hall = halves(ball[2], ball[3])
            rows.append(_row('+'.join(rs) + '（交叉）', f'前半→{rule_str(b0[0])}；後半→{rule_str(b1[0])}', ce, base, hv))
            rows.append(_row('+'.join(rs) + '（全體定）', rule_str(ball[0]) + '＊', ball[4], base, hall))
            res = {'sub': sub, 'rule': '+'.join(rs), 'tuned': True,
                   'tunedOnHalf0': rule_str(b0[0]), 'tunedOnHalf1': rule_str(b1[0]),
                   'half1WithHalf0Thr': b0[3], 'half0WithHalf1Thr': b1[2], 'cross': ce, **hv,
                   'bestOnAll': rule_str(ball[0]), 'bestOnAllEval': ball[4], 'bestOnAllHalves': hall}
            report['rules'].append(res)
        print(table(rows))
        print('（交叉）＝後半用前半定的門檻、前半用後半定的門檻，兩半合計；＊全體定＝在全部頁上挑最好的門檻再在同一批報數字（偏樂觀，只參考）')
        print('好/壞/同＝有改到字的群組，和單用主 run 比編輯距離變小／變大／不變；前半／後半 pp＝該半排版字 CER 和單用主 run 的差（交叉列：該半用另一半定的門檻）')
    out_dir = Path(root) / 'out' / a.out
    write_json(out_dir / 'mix-rules.json', report, indent=1)
    print(f'\n寫 {out_dir / "mix-rules.json"}')
    return 0


def _row(label, thr, e, base, hv):
    return [label, thr, e['changedBlocks'], f'{e["groupsBetter"]}/{e["groupsWorse"]}/{e["groupsSame"]}',
            pct(e['typeset']['cer']), pp(e['typeset']['cer'] - base['typeset']['cer']),
            pct(e['all']['cer']), pp(e['all']['cer'] - base['all']['cer']),
            pp(hv['half0TypesetDiff']), pp(hv['half1TypesetDiff']), '是' if hv['stable'] else '否']


def _w(s):
    return sum(2 if ord(ch) > 0x10FF else 1 for ch in str(s))


def table(rows):
    widths = [max(_w(r[i]) for r in rows) for i in range(len(rows[0]))]
    return '\n'.join('  '.join(str(c) + ' ' * (widths[i] - _w(c)) for i, c in enumerate(r)) for r in rows)


def oracle_pick(data, subset):
    """每個計分群組挑編輯距離最小的 run（同分取 subset 裡排前面的，主 run 最優先）；不在計分群組的塊用主 run。"""
    main = data.names[0]
    pick = {}
    for g in data.groups:
        if g['missing']:
            continue
        best = min(subset, key=lambda n: (data.dist(g, {k: n for k in g['detIds']}), subset.index(n)))
        if best != main:
            for k in g['detIds']:
                pick[(g['page'], k)] = best
    return pick


# ---------------------------------------------------------------- 寫 run

def write_mix_run(root, run, main, pick, note, model):
    if not NAME_RE.match(run) or not run.startswith('p33-mix-'):
        die('--run 要以 p33-mix- 開頭、只用英數字與 . _ -')
    mains, rj = load_run(root, main)
    others = {}
    for r in sorted(set(pick.values())):
        others[r] = load_run(root, r)[0]
    out_dir = Path(root) / 'runs' / run
    out_dir.mkdir(parents=True, exist_ok=True)
    for old in out_dir.glob('*.json'):          # 只清這個 p33-mix- run 自己的舊結果檔
        old.unlink()
    n_switch = 0
    for page, blocks in sorted(mains.items()):
        src_doc = read_json(Path(root) / 'runs' / main / f'{page}.json')
        out_blocks = []
        for b in src_doc['blocks']:
            bid = str(b['id'])
            r = pick.get((page, bid))
            ob = {k: b[k] for k in ('id', 'box', 'kind', 'score', 'dir') if b.get(k) is not None}
            if r is None:
                ob['text'] = b.get('text', '')
                ob['from'] = main
                ob['conf'] = b.get('conf')
            else:
                sb = others[r].get(page, {}).get(bid)
                if sb is None:
                    die(f'{r} 沒有 {page} 的塊 {bid}')
                ob['text'] = sb.get('text', '')
                ob['from'] = r
                ob['conf'] = sb.get('conf')
                ob['mainText'] = b.get('text', '')
                n_switch += 1
            out_blocks.append(ob)
        write_json(out_dir / f'{page}.json', {'page': page, 'run': run, 'step': 'ocr', 'model': model,
                                              'ms': None, 'blocks': out_blocks, 'note': note})
    write_json(out_dir / 'run.json', {'model': model, 'msNote': '混用是後處理，ms 不適用（各模型的時間見來源 run）',
                                      'note': note}, indent=2)
    print(f'寫 {len(mains)} 頁到 {out_dir}；換成副 run 的塊 {n_switch}')


def cmd_make(a):
    rule = parse_rule(a.rule)
    names = [a.main, a.sub]
    data_runs = {n: load_run(a.set, n)[0] for n in names}
    annotate(data_runs, a.main, load_run(a.set, a.dir_run)[0] if a.dir_run else None)

    class D:
        runs = data_runs
    pick = picks_for(D, rule, a.main, a.sub)
    dir_note = f'方向借 {a.dir_run} 的 modelDir。' if a.dir_run else ''
    note = (f'混用（mix.py make）：主 {a.main}，副 {a.sub}；規則 {rule_str(rule)}（任一條成立就用副 run 的 text）。'
            f'{dir_note}規則定義見 mix.py 檔頭。{a.note or ""}')
    write_mix_run(a.set, a.run, a.main, pick, note, f'mix({a.main} | {a.sub}; {rule_str(rule)})')
    return 0


def cmd_oracle(a):
    names = [s for s in a.runs.split(',') if s]
    gdoc = load_groups(a.set, a.groups, names)
    data = Data(a.set, gdoc, names)
    pick = oracle_pick(data, names)
    e = data.evaluate(pick)
    print(f'上限：排版字 {pct(e["typeset"]["cer"])}、全體 {pct(e["all"]["cer"])}；改了 {e["changedBlocks"]} 塊')
    note = (f'上限（mix.py oracle，看參考答案，不是可用的做法）：每個計分群組挑和參考編輯距離最小的 run'
            f'（同分取前面的；{"、".join(names)}），不在計分群組的塊用 {names[0]}')
    write_mix_run(a.set, a.run, names[0], pick, note, f'oracle({"|".join(names)})')
    return 0


# ---------------------------------------------------------------- dedupe：找字框互相套疊的去重

def _area(b):
    return max(0.0, float(b[2]) - float(b[0])) * max(0.0, float(b[3]) - float(b[1]))


def _inter(a, b):
    return _area([max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])])


def _id_key(x):
    s = str(x)
    return (0, int(s), s) if s.isdigit() else (1, 0, s)


def overlap_pairs(blocks, inside):
    """一頁的框 → 套疊對 [(小, 大, 落在裡面的比例)]。小框面積 ≥ inside 落在大框裡；面積相同取 id 小的當大框。"""
    out = []
    for s in blocks:
        for l in blocks:
            if s is l:
                continue
            a_s, a_l = _area(s['box']), _area(l['box'])
            if a_s <= 0 or a_s > a_l or (a_s == a_l and _id_key(s['id']) < _id_key(l['id'])):
                continue
            f = _inter(s['box'], l['box']) / a_s
            if f + 1e-9 >= inside:
                out.append((s, l, f))
    return out


def dedupe_drop(blocks, inside, mode):
    """回 (要拿掉的 id 集合, 套疊清單)。規則見檔頭。"""
    pairs = overlap_pairs(blocks, inside)
    kids = {}
    for s, l, _ in pairs:
        kids.setdefault(str(l['id']), []).append(s)
    pairset = {(str(s['id']), str(l['id'])) for s, l, _ in pairs}

    def outer(lid):
        ks = kids.get(lid, [])
        return [k for k in ks if not any((str(k['id']), str(t['id'])) in pairset for t in ks if t is not k)]

    drop = set()
    decide = {}
    if mode == 'in':
        drop = {str(s['id']) for s, _, _ in pairs}
    elif mode == 'out':
        drop = {str(l['id']) for _, l, _ in pairs}
    else:
        for lid in kids:
            n = len(outer(lid))
            if n >= 2:
                drop.add(lid)
                decide[lid] = 'big'
            else:
                drop.update(str(k['id']) for k in kids[lid])
                decide[lid] = 'small'
    info = []
    for s, l, f in pairs:
        lid = str(l['id'])
        info.append({'small': {k: s.get(k) for k in ('id', 'box', 'kind', 'score')},
                     'big': {k: l.get(k) for k in ('id', 'box', 'kind', 'score')},
                     'inside': round(f, 4), 'areaRatio': round(_area(s['box']) / _area(l['box']), 4),
                     'bigOuterKids': len(outer(lid)), 'bigKids': len(kids[lid]),
                     'ruleDrops': decide.get(lid)})
    return drop, info


def cmd_dedupe(a):
    if not a.run.startswith('p33-') or '-dd' not in a.run or a.run == a.src:
        die('--run 要以 p33- 開頭、含 -dd，且不能和 --src 相同')
    src_dir = Path(a.set) / 'runs' / a.src
    if not src_dir.is_dir():
        die(f'run 不存在：{src_dir}')
    out_dir = Path(a.set) / 'runs' / a.run
    out_dir.mkdir(parents=True, exist_ok=True)
    for old in out_dir.glob('*.json'):          # 只清這個 -dd run 自己的舊檔
        old.unlink()
    all_pairs, dropped, n_in, n_out = [], {}, 0, 0
    for f in sorted(src_dir.glob('*.json')):
        if f.name == 'run.json' or f.name.startswith('_'):
            continue
        doc = read_json(f)
        page = doc.get('page', f.stem)
        blocks = doc.get('blocks', [])
        drop, info = dedupe_drop(blocks, a.inside, a.mode)
        for x in info:
            all_pairs.append({'page': page, **x})
        keep = [b for b in blocks if str(b['id']) not in drop]
        if drop:
            dropped[page] = sorted(drop, key=_id_key)
        n_in += len(blocks)
        n_out += len(keep)
        doc = dict(doc)
        doc['run'] = a.run
        doc['blocks'] = keep
        doc['note'] = (f'{doc.get("note") or ""}；dedupe（mix.py）mode={a.mode} inside={a.inside:g}：'
                       f'拿掉 {", ".join("#" + x for x in sorted(drop, key=_id_key)) or "（無）"}').lstrip('；')
        write_json(out_dir / f.name, doc)
    rj = read_json(src_dir / 'run.json') if (src_dir / 'run.json').is_file() else {}
    desc = {'in': '拿掉小框', 'out': '拿掉大框', 'rule': '大框裡最外層小框 ≥ 2 個拿掉大框，否則拿掉小框'}[a.mode]
    rj = dict(rj)
    rj['note'] = (f'套疊去重（mix.py dedupe）：來源 {a.src}；mode={a.mode}（{desc}）；inside={a.inside:g}'
                  f'（小框面積 ≥ 這個比例落在大框裡＝套疊）。讀字逐框獨立，拿掉框＝沒框到它；ms 照抄來源（沒扣掉拿掉的框）。'
                  f'來源 note：{rj.get("note") or ""}')
    rj['dedupe'] = {'src': a.src, 'mode': a.mode, 'inside': a.inside, 'pairs': all_pairs, 'dropped': dropped}
    write_json(out_dir / 'run.json', rj, indent=1)
    print(f'{a.src} → {a.run}：套疊 {len(all_pairs)} 對、拿掉 {n_in - n_out} 框（{n_in} → {n_out}）')
    for p in all_pairs:
        print(f'  {p["page"]} 小#{p["small"]["id"]}（{p["small"]["kind"]} {p["small"]["score"]}）在 大#{p["big"]["id"]}（{p["big"]["kind"]} {p["big"]["score"]}）'
              f'裡 {p["inside"]:.2f}、面積比 {p["areaRatio"]:.2f}、大框最外層小框 {p["bigOuterKids"]}'
              + (f'、規則拿掉{"大框" if p["ruleDrops"] == "big" else "小框"}' if p['ruleDrops'] else ''))
    return 0


def main(argv=None):
    ap = argparse.ArgumentParser(description='讀字混用（P3-3）：逐塊挑一個 run 的 text')
    sub = ap.add_subparsers(dest='cmd', required=True)
    r = sub.add_parser('rules')
    r.add_argument('--set', required=True)
    r.add_argument('--groups', required=True, help='analyze.js 的 --out 名稱（讀 out/<名>/groups.json）')
    r.add_argument('--main', required=True)
    r.add_argument('--sub', required=True, help='副 run（逗號分隔可給多個，各自和主 run 配對試）')
    r.add_argument('--out', required=True)
    r.add_argument('--rule-sets', default=None,
                   help='要試的規則組（分號分隔、組內用 + 接，例 "asp;b;d;x+g"）；預設 RULE_SETS')
    r.add_argument('--oracle-sets', default=None,
                   help='上限要算的組合（分號分隔、組內用 + 接 run 名；可含 --main／--sub 以外的 run，只用來算上限）；'
                        '預設：全部一起＋主 run 和每個副 run 各一組')
    r.add_argument('--dir-run', default=None, help='規則 ad 借這個 run 的 modelDir 當方向')
    m = sub.add_parser('make')
    m.add_argument('--set', required=True)
    m.add_argument('--main', required=True)
    m.add_argument('--sub', required=True)
    m.add_argument('--rule', required=True)
    m.add_argument('--run', required=True)
    m.add_argument('--note', default=None)
    m.add_argument('--dir-run', default=None)
    o = sub.add_parser('oracle')
    o.add_argument('--set', required=True)
    o.add_argument('--groups', required=True)
    o.add_argument('--runs', required=True, help='第一個是主 run')
    o.add_argument('--run', required=True)
    d = sub.add_parser('dedupe')
    d.add_argument('--set', required=True)
    d.add_argument('--src', required=True, help='來源讀字 run（例 p33-mangaocr-best）')
    d.add_argument('--mode', required=True, choices=['in', 'out', 'rule'])
    d.add_argument('--run', required=True, help='輸出 run，要以 p33- 開頭、含 -dd')
    d.add_argument('--inside', type=float, default=0.7, help='小框面積落在大框裡的比例門檻（預設 0.7）')
    a = ap.parse_args(argv)
    for n in [getattr(a, k, None) for k in ('main', 'out', 'run', 'groups', 'src', 'dir_run')]:
        if n is not None and not NAME_RE.match(n):
            die(f'名稱只能用英數字與 . _ -：{n}')
    if not (Path(a.set) / 'pages.json').is_file():
        die(f'找不到 {Path(a.set) / "pages.json"}')
    return {'rules': cmd_rules, 'make': cmd_make, 'oracle': cmd_oracle, 'dedupe': cmd_dedupe}[a.cmd](a)


if __name__ == '__main__':
    sys.exit(main())
