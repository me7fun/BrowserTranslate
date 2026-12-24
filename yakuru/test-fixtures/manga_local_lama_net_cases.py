# -*- coding: utf-8 -*-
"""manga_local_lama_net_cases.py：render/mangalocal/lama_net.py（擦字模型的網路定義）的案例，給
test/manga-local-lama-net.test.js 跑：python -I -B manga_local_lama_net_cases.py <render 資料夾>
要 torch（只用 CPU）、不用模型檔：權重是隨機的，只查結構與外層行為。stdout 只印一行 JSON：沒有 torch 時 {ok, torch: false}，
有的話 {ok, torch: true, cases: {名稱: {數字…}}}；斷言在 Node 那邊做。
"""
import hashlib
import importlib.util
import json
import os
import sys

sys.path.insert(0, os.path.abspath(sys.argv[1]))


def case_lazy():
    from mangalocal import erase  # noqa: F401
    return {'torch': 'torch' in sys.modules, 'lamaNet': 'mangalocal.lama_net' in sys.modules}


def case_structure(state):
    lines = ['%s %s' % (k, 'x'.join(map(str, v.shape))) for k, v in sorted(state.items())]
    return {'keys': len(state), 'numel': sum(v.numel() for v in state.values()),
            'sha256': hashlib.sha256('\n'.join(lines).encode('utf-8')).hexdigest()}


def case_load(L, torch, state):
    net = L.build_net(state, 'cpu')
    loaded = net.generator.state_dict()
    r = {'training': any(m.training for m in net.modules()),
         'loadedAll': all(torch.equal(loaded[k], v) for k, v in state.items())}
    first = sorted(state)[0]
    for name, bad in (('missing', {k: v for k, v in state.items() if k != first}),
                      ('extra', dict(state, extra=torch.zeros(1))),
                      ('shape', dict(state, **{first: torch.zeros(1, 2, 3)}))):
        try:
            L.build_net(bad, 'cpu')
            r[name] = None
        except RuntimeError:
            r[name] = 'RuntimeError'
    return r


def case_forward(L, torch, state):
    net = L.build_net(state, 'cpu')
    g = torch.Generator().manual_seed(1)
    image = torch.rand(1, 3, 64, 48, generator=g)
    mask = torch.zeros(1, 1, 64, 48)
    mask[:, :, 20:40, 10:30] = 1
    hole = mask.bool().expand_as(image)
    other = torch.where(hole, 1 - image, image)     # 只有洞裡的內容不同
    before = image.clone()
    with torch.inference_mode():
        a = net(image, mask)
        b = net(other, mask)
        pred = net.generator(torch.cat([image * (1 - mask), mask], dim=1))
    return {'shape': list(a.shape), 'dtype': str(a.dtype), 'outsideSame': bool(torch.equal(a[~hole], image[~hole])),
            'holeIsPred': bool(torch.equal(a[hole], pred[hole])), 'holeIgnored': bool(torch.equal(a, b)),
            'holeChanged': bool((a[hole] != image[hole]).any()), 'min': float(a.min()), 'max': float(a.max()),
            'inputKept': bool(torch.equal(image, before))}


def main():
    if importlib.util.find_spec('torch') is None:
        print(json.dumps({'ok': True, 'torch': False}))
        return
    cases = {}

    def run(name, fn):
        try:
            cases[name] = fn()
        except Exception as e:        # 案例本身壞掉：把錯誤類別回給 Node（只是測試，訊息不含圖或使用者資料）
            cases[name] = {'error': '%s: %s' % (type(e).__name__, e)}
    run('lazy', case_lazy)            # 要第一個跑：後面會匯入 torch
    try:
        import torch
        from mangalocal import lama_net as L
        torch.manual_seed(0)
        state = L.build_generator().state_dict()
    except Exception as e:
        cases['import'] = {'error': '%s: %s' % (type(e).__name__, e)}
    else:
        run('structure', lambda: case_structure(state))
        run('load', lambda: case_load(L, torch, state))
        run('forward', lambda: case_forward(L, torch, state))
    print(json.dumps({'ok': True, 'torch': True, 'cases': cases}, ensure_ascii=False))


if __name__ == '__main__':
    main()
