# 測試用：載入真的 live/whisper_worker.py，檢查 --model-dir（受管的模型資料夾，plans/imt-lite-dist-stage2.md 2c）的參數解析與
# 「模型從哪裡載入」的判斷。不載入模型、不需 numpy：download_model 換成假的（記下有沒有被叫到）。
# 引數：whisper_worker.py 的路徑、一個已存在的暫存資料夾。結果以一行 JSON 印到 stdout。
import importlib.util
import json
import os
import sys

spec = importlib.util.spec_from_file_location('whisper_worker', sys.argv[1])
ww = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ww)
tmp = sys.argv[2]

good = os.path.join(tmp, 'good')
os.makedirs(good)
with open(os.path.join(good, 'model.bin'), 'wb') as f:
    f.write(b'x')
empty = os.path.join(tmp, 'empty')
os.makedirs(empty)

calls = []


def fake_download(name, local_files_only=False):
    calls.append([name, local_files_only])
    return 'HF:' + name


def resolve(model, model_dir):
    del calls[:]
    try:
        r = ['ok', ww.resolve_model_path(model, model_dir, fake_download)]
    except Exception as e:
        r = ['raise', type(e).__name__]
    return r + [list(calls)]


out = {
    'args': [
        ww.parse_args([]),
        ww.parse_args(['--model', 'large-v3-turbo', '--device', 'auto']),
        ww.parse_args(['--model-dir', good, '--model', 'large-v3-turbo', '--device', 'auto']),
        ww.parse_args(['--model-dir']),
    ],
    'good': good,
    'managed': resolve('large-v3-turbo', good),          # 用資料夾，不找 HF 快取
    'none': resolve('large-v3-turbo', None),             # 沒帶 → 照舊找 HF 快取
    'otherSize': resolve('small', good),                 # 別的大小 → 忽略 --model-dir
    'noModelBin': resolve('large-v3-turbo', empty),      # 資料夾沒有 model.bin → 例外（main 回 WHISPER_MODEL_MISSING）
    'missingDir': resolve('large-v3-turbo', os.path.join(tmp, 'nope')),
    'relative': resolve('large-v3-turbo', 'good'),
    'managedModel': ww.MANAGED_MODEL,
}
print(json.dumps(out, ensure_ascii=False))
