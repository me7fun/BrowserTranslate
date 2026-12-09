# 測試用：載入真的 live/whisper_worker.py，檢查 Haas 引擎（HaasEngine、位址驗證、失敗分類）。不載入任何模型、不連外：
# 假的 Haas 服務與假的代理都開在 127.0.0.1 的隨機埠。需要 numpy（venv 裡有）。
# 引數：whisper_worker.py 的路徑、一個已存在的暫存資料夾。結果以一行 JSON 印到 stdout。
import importlib.util
import io
import json
import os
import socket
import sys
import threading
import time
import urllib.request
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np

spec = importlib.util.spec_from_file_location('whisper_worker', sys.argv[1])
ww = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ww)
tmp = sys.argv[2]
ww.warn = lambda msg: None
emitted = []
ww.emit = lambda o: emitted.append(o)
for k in ('HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy', 'ALL_PROXY', 'all_proxy', 'NO_PROXY', 'no_proxy'):
    os.environ.pop(k, None)

MODEL = 'Haas-ja-v1.0'
SECRET = 'SECRETBODY-do-not-leak'
OK_MODELS = {'object': 'list', 'data': [{'id': 'other-model'}, {'id': MODEL}]}
B = {}        # 假服務的行為：models＝(狀態碼, 內容)；tr＝轉文字端點的模式；delay＝轉文字端點先等幾秒
reqs = []     # 假服務收到的請求
proxied = []  # 假代理收到的請求


def reset(**kw):
    B.clear()
    B.update({'models': (200, OK_MODELS), 'tr': ('json', {'text': 'こんにちは'}), 'delay': 0})
    B.update(kw)
    del reqs[:]
    del emitted[:]


class Quiet(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request, client_address):
        pass   # 用戶端逾時先斷線時寫回應會失敗：不印


class Haas(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.0'

    def log_message(self, *a):
        pass

    def reply(self, status, body, headers=None):
        if not isinstance(body, bytes):
            body = json.dumps(body, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        reqs.append({'m': 'GET', 'p': self.path})
        if self.path == '/v1/models':
            self.reply(*B['models'])
        else:
            self.reply(200, {'text': 'FOLLOWED-REDIRECT'})

    def do_POST(self):
        body = self.rfile.read(int(self.headers.get('Content-Length') or 0))
        reqs.append({'m': 'POST', 'p': self.path, 'ct': self.headers.get('Content-Type') or '', 'body': body})
        if self.path != '/v1/audio/transcriptions':
            self.reply(200, {'text': 'FOLLOWED-REDIRECT'})
            return
        if B['delay']:
            time.sleep(B['delay'])
        mode = B['tr']
        if mode[0] == 'json':
            self.reply(200, mode[1])
        elif mode[0] == 'status':
            self.reply(mode[1], SECRET.encode())
        elif mode[0] == 'raw':
            self.reply(200, mode[1])
        elif mode[0] == 'redirect':
            self.reply(mode[1], b'', {'Location': '/other'})


class Proxy(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def any(self):
        proxied.append(self.path)
        if self.command == 'POST':
            self.rfile.read(int(self.headers.get('Content-Length') or 0))
        body = b'{"data":[],"text":"VIA-PROXY"}'
        self.send_response(200)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    do_GET = do_POST = any


haas_srv = Quiet(('127.0.0.1', 0), Haas)
proxy_srv = Quiet(('127.0.0.1', 0), Proxy)
for srv in (haas_srv, proxy_srv):
    threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = 'http://127.0.0.1:%d' % haas_srv.server_address[1]
PROXY = 'http://127.0.0.1:%d' % proxy_srv.server_address[1]
tone = (0.3 * np.sin(2 * np.pi * 440 * np.arange(16000) / 16000)).astype(np.float32)


def multipart(req):
    """把收到的 multipart 內容拆成 {欄位: 值}（file 欄位留位元組）。"""
    boundary = req['ct'].split('boundary=')[1].encode()
    out = {}
    for part in req['body'].split(b'--' + boundary):
        if b'\r\n\r\n' not in part:
            continue
        head, _, value = part.partition(b'\r\n\r\n')
        name = head.split(b'name="')[1].split(b'"')[0].decode()
        value = value[:-2] if value.endswith(b'\r\n') else value
        out[name] = value if name == 'file' else value.decode()
    return out


def wav_info(data):
    with wave.open(io.BytesIO(data), 'rb') as f:
        return [f.getnchannels(), f.getsampwidth(), f.getframerate(), f.getnframes()]


def attempt(fn):
    """跑一次，回 ['ok', 結果] ／ ['raise', 例外類別, 訊息] ／ ['exit', 結束碼, 最後一則 fatal]。"""
    try:
        return ['ok', fn()]
    except SystemExit as e:
        fatals = [m for m in emitted if m.get('type') == 'fatal']
        return ['exit', e.code, fatals[-1] if fatals else None]
    except Exception as e:
        return ['raise', type(e).__name__, str(e)]


out = {}

# 1. 位址與模型名的規則（和 live-haas.js 同一張表，Node 那邊拿同樣的輸入比對）
with open(sys.argv[3], encoding='utf-8') as f:   # test/fixtures/haas-url-cases.json：[[輸入, 預期（正規化後的位址或 null）], ...]
    URLS = [c[0] for c in json.load(f)]


def norm(u):
    res = attempt(lambda: ww.validate_haas_url(u))
    return res[1] if res[0] == 'ok' else None


out['urls'] = [norm(u) for u in URLS]
out['models'] = [attempt(lambda m=m: ww.validate_haas_model(m))[0] == 'ok' for m in ['Haas-ja-v1.0', 'a', 'x' * 64, 'x' * 65, '', 'bad model', 'a/b', 'a\n', None, 5]]

# 2. 非回送位址：建構就丟錯，一個請求都沒送
reset()
out['ctorReject'] = [attempt(lambda u=u: ww.HaasEngine(np, u, MODEL))[:2] for u in ['http://192.168.1.5:8080', 'https://127.0.0.1:8080', 'http://example.com:8080', None]]
out['ctorRejectModel'] = attempt(lambda: ww.HaasEngine(np, BASE, 'bad model'))[:2]
out['ctorRequests'] = len(reqs)

# 3. 啟動檢查通過：GET /v1/models → POST 暖機（multipart、16 kHz 單聲道 16-bit WAV）
reset()
eng = ww.HaasEngine(np, BASE.replace('127.0.0.1', 'localhost') + '/', MODEL)
out['base'] = eng.base == BASE
out['load'] = attempt(eng.load)[0]
out['loadPaths'] = [[r['m'], r['p']] for r in reqs]
warm = multipart(reqs[1])
out['warmFields'] = {k: v for k, v in warm.items() if k != 'file'}
out['warmWav'] = wav_info(warm['file'])
out['warmCt'] = reqs[1]['ct'].startswith('multipart/form-data; boundary=')
out['loadEmitted'] = list(emitted)
out['engineAttrs'] = [eng.device, eng.compute, sorted(eng.supported()), eng.name]

# 4. 轉一段：language 參數忽略（送出去的永遠是 ja）、結果固定 ja／1.0；transcribe_segment 的結果帶 engine:'haas'、不重轉
reset(tr=('json', {'text': '  ニュースです \n'}))
out['transcribe'] = attempt(lambda: list(eng.transcribe(tone, 'en')))
seg_fields = multipart(reqs[0])
out['segFields'] = {k: v for k, v in seg_fields.items() if k != 'file'}
out['segWav'] = wav_info(seg_fields['file'])
r = ww.transcribe_segment(eng, tone, None, ['zh', 'en'], clock=iter([10.0, 10.25, 10.25]).__next__)
out['segment'] = r
out['segmentRequests'] = len(reqs)


class FakeWhisper:
    device = 'cuda'

    def transcribe(self, audio, language=None):
        return ('hello', 'en', 0.95, None, -0.1)

    def supported(self):
        return None


out['whisperKeys'] = sorted(ww.transcribe_segment(FakeWhisper(), tone, None, [], clock=iter([1.0, 1.1, 1.1]).__next__).keys())


def one(**kw):
    """換一個全新的引擎（失敗計數從 0 開始）轉一段。"""
    reset(**kw)
    e = ww.HaasEngine(np, BASE, MODEL)
    res = attempt(lambda: e.transcribe(tone)[0])
    return res + [[[q['m'], q['p']] for q in reqs]]


# 5. 單段失敗的分類；回應內容不出現在訊息裡
out['fail'] = {
    'http500': one(tr=('status', 500)),
    'http404': one(tr=('status', 404)),
    'redirect302': one(tr=('redirect', 302)),
    'redirect307': one(tr=('redirect', 307)),
    'notJson': one(tr=('raw', b'<html>not json</html>')),
    'noText': one(tr=('json', {'result': 'x'})),
    'textNotString': one(tr=('json', {'text': 5})),
    'array': one(tr=('json', ['x'])),
    'tooLarge': one(tr=('json', {'text': 'あ' * 30000})),          # UTF-8 約 90 KB
    'timeout': None,
}
old = ww.HAAS_TIMEOUT_S
ww.HAAS_TIMEOUT_S = 0.3
out['fail']['timeout'] = one(delay=1.2)[:2]
ww.HAAS_TIMEOUT_S = old
out['okEdge'] = {
    'empty': one(tr=('json', {'text': ''}))[:2],
    'blank': one(tr=('json', {'text': '   '}))[:2],
    'long': len(one(tr=('json', {'text': 'x' * 3000}))[1]),
    'justUnder': len(one(tr=('json', {'text': 'y' * 60000}))[1]),    # 回應不到 64 KB：收，文字截到上限
}

# 6. 不走代理：環境變數設了代理，請求還是直接到假服務；對照——同一個環境下 urllib 的預設行為會走代理
reset()
for k in ('HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy'):
    os.environ[k] = PROXY
e = ww.HaasEngine(np, BASE, MODEL)
out['proxyLoad'] = attempt(e.load)[0]
out['proxyTranscribe'] = attempt(lambda: e.transcribe(tone)[0])
out['proxySeen'] = len(proxied)
out['proxyDirect'] = len(reqs)
try:
    with urllib.request.urlopen(BASE + '/v1/models', timeout=3) as resp:
        resp.read()
except Exception:
    pass
out['proxyControl'] = len(proxied)   # 對照組：預設的 urlopen 真的會走代理（≥ 1），上面的 0 才有意義
for k in ('HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy'):
    os.environ.pop(k, None)

# 7. 連續失敗：2 次失敗 → 成功一次（歸零）→ 再 2 次失敗都只是這段失敗；連續第 3 次 → fatal HAAS_UNAVAILABLE 後結束
reset()
e = ww.HaasEngine(np, BASE, MODEL)
streak = []
for mode in ['bad', 'bad', 'ok', 'bad', 'bad', 'bad']:
    B['tr'] = ('status', 500) if mode == 'bad' else ('json', {'text': 'はい'})
    streak.append(attempt(lambda: e.transcribe(tone)[0]))
out['streak'] = streak

# 8. 啟動檢查失敗：每一種都是 Haas 自己的 fatal、結束碼 1
def boot(base=None, model=MODEL, **kw):
    reset(**kw)
    res = attempt(ww.HaasEngine(np, base or BASE, model).load)
    return res + [[[q['m'], q['p']] for q in reqs], [m.get('type') for m in emitted]]


s = socket.socket()
s.bind(('127.0.0.1', 0))
closed_port = s.getsockname()[1]
s.close()
ww.HAAS_WARMUP_TIMEOUT_S = 0.3
out['boot'] = {
    'down': boot(base='http://127.0.0.1:%d' % closed_port),
    'models500': boot(models=(500, SECRET.encode())),
    'modelsNotJson': boot(models=(200, b'hello')),
    'modelMissing': boot(models=(200, {'data': [{'id': 'other'}]})),
    'modelCase': boot(models=(200, {'data': [{'id': MODEL.lower()}]})),
    'warmup500': boot(tr=('status', 500)),
    'warmupNotJson': boot(tr=('raw', b'not json')),
    'warmupNoText': boot(tr=('json', {'ok': True})),
    'warmupRedirect': boot(tr=('redirect', 302)),
    'warmupTimeout': boot(delay=1.2)[:3],
    'okModelsKey': boot(models=(200, {'models': [{'name': MODEL}]}))[:1],
    'okArray': boot(models=(200, [MODEL]))[:1],
}
out['leak'] = SECRET in json.dumps(out, ensure_ascii=False)

# 9. 開發用存檔：只有 Haas 的那一行多 engine
d = ww.make_dumper({ww.DUMP_ENV: tmp})
d.save([0.0, 0.5] * 800, 1, 2, {'text': 'あ', 'language': 'ja', 'whisperMs': 5, 'engine': 'haas'})
d.save([0.0, 0.5] * 800, 1, 3, {'text': 'b', 'language': 'en', 'whisperMs': 6})
with open(os.path.join(tmp, 'segments.jsonl'), encoding='utf-8') as f:
    out['dumpKeys'] = [sorted(json.loads(line).keys()) for line in f]
out['tmpFiles'] = sorted(x.split('.')[-1] for x in os.listdir(tmp))

# 10. 啟動參數
out['args'] = [ww.parse_args([]), ww.parse_args(['--model', 'small', '--device', 'cpu']),
               ww.parse_args(['--model', 'small', '--device', 'auto', '--engine', 'haas', '--haas-url', 'http://127.0.0.1:8080', '--haas-model', MODEL]),
               ww.parse_args(['--engine'])]
print(json.dumps(out, ensure_ascii=False))
