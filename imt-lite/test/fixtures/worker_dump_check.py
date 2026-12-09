# 測試用：載入真的 live/whisper_worker.py，檢查開發用存檔開關（IMT_ASR_DUMP_DIR）。不載入模型、不需 numpy。
# 引數：whisper_worker.py 的路徑、一個已存在的暫存資料夾。結果以一行 JSON 印到 stdout。
import importlib.util
import json
import os
import sys
import wave

spec = importlib.util.spec_from_file_location('whisper_worker', sys.argv[1])
ww = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ww)
ww.warn = lambda msg: None
tmp = sys.argv[2]
out = {
    'unset': ww.make_dumper({}) is None,
    'empty': ww.make_dumper({ww.DUMP_ENV: ''}) is None,
    'relative': ww.make_dumper({ww.DUMP_ENV: 'dump'}) is None,
    'missing': ww.make_dumper({ww.DUMP_ENV: os.path.join(tmp, 'nope')}) is None,
    'missingCreated': os.path.exists(os.path.join(tmp, 'nope')),
}
d = ww.make_dumper({ww.DUMP_ENV: tmp})
d.save([0.0, 0.5, -0.5, 2.0] * 4000, 3, 7, {'text': 'こんにちは', 'language': 'ja', 'whisperMs': 123})
files = sorted(f for f in os.listdir(tmp) if f.endswith('.wav'))
with wave.open(os.path.join(tmp, files[0]), 'rb') as f:
    out['wav'] = [f.getnchannels(), f.getsampwidth(), f.getframerate(), f.getnframes()]
with open(os.path.join(tmp, 'segments.jsonl'), encoding='utf-8') as f:
    rows = [json.loads(line) for line in f]
out['rows'] = rows
out['nameOk'] = files[0].endswith('-3-7.wav') and rows[0]['file'] == files[0]
ww.DUMP_MAX_FILES = 2
d.save([0.0] * 160, 3, 8, {'text': 'a'})
d.save([0.0] * 160, 3, 9, {'text': 'b'})
out['capped'] = len([f for f in os.listdir(tmp) if f.endswith('.wav')])
print(json.dumps(out, ensure_ascii=False))
