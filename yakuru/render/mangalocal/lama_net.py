# -*- coding: utf-8 -*-
# 來源：LaMa 官方程式 https://github.com/advimman/lama
#   commit 786f5936b27fb3dacd2b1ad799e4de968ea697e7
#   原始檔 saicinpainting/training/modules/ffc.py（FourierUnit、SpectralTransform、FFC、FFC_BN_ACT、FFCResnetBlock、
#   ConcatTupleLayer、FFCResNetGenerator）；設定值來自 configs/training/big-lama.yaml
# Copyright [2021] Samsung Research
# Licensed under the Apache License, Version 2.0 (the "License"); you may not use this file except in compliance with the
# License. You may obtain a copy of the License at http://www.apache.org/licenses/LICENSE-2.0
# Unless required by applicable law or agreed to in writing, software distributed under the License is distributed on an
# "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied. See the License for the specific
# language governing permissions and limitations under the License.
#
# 原始檔的檔頭（照原文保留；該專案也是 Apache-2.0，Copyright 2022 Lu Chi）：
# Fast Fourier Convolution NeurIPS 2020
# original implementation https://github.com/pkumivision/FFC/blob/main/model_zoo/ffc.py
# paper https://proceedings.neurips.cc/paper/2020/file/2fd5d41ec6cfab47e32164d5624269b1-Paper.pdf
#
# 已修改（Yakuru 專案改過，和原始檔不同）：
#   - 只留推論用得到的類別；刪掉鑑別器、SE、空間變換、LFU、gated、groups、3D FFT、頻域位置編碼、縮放、inline、out_ffc 等
#     沒開的選項與分支，以及因此變成「＋0」「×1」的運算。
#   - 生成器的設定固定成 big-lama 的值（見下面的常數），不從參數傳。
#   - 新增 InpaintNet（外層：清洞、接遮罩、把洞外換回原圖）與 build_generator／build_net（建網路、載權重）。
#   - 註解改成繁體中文。
"""mangalocal/lama_net.py：漫畫本機翻譯擦字模型（LaMa）的網路定義，直接載入 lama_large_512px.ckpt 的 gen_state_dict。

介面：
  build_net(gen_state_dict, device) → InpaintNet（eval）。key 或形狀對不上就丟 RuntimeError（strict）。
    device 是 cpu 時直接沿用傳進來的張量、不複製，呼叫端之後不要改它們。
  InpaintNet(image, mask) → N×3×H×W 浮點 0–1；image：N×3×H×W 浮點 0–1；mask：N×1×H×W 浮點，1＝洞。
    H、W 要是 8 的倍數。洞裡原本的內容不影響結果；洞外原樣等於 image。

規則：
  - 屬性名與 Sequential 的編號就是權重檔的 key（989 個），不可以改名或調順序；沒有權重的層（Identity、ReLU…）也佔編號。
  - 運算的寫法與順序照原始檔：輸出要和 big-lama.pt（同一套網路的 TorchScript）逐像素相同
    （tools/manga-local-check/erase_check.py net）。
  - 本檔頂層就匯入 torch，所以只能由 erase.Inpainter 延後匯入，其他模組不要在頂層匯入本檔。
"""
import torch
import torch.nn as nn

# configs/training/big-lama.yaml 的 generator 段
INPUT_NC = 4            # RGB＋遮罩
OUTPUT_NC = 3
NGF = 64
N_DOWNSAMPLING = 3
N_BLOCKS = 18
RESNET_RATIO = 0.75     # 殘差塊的 global 比例；開頭與下採樣是 0（最後一層下採樣輸出 0.75，接殘差塊）


class FourierUnit(nn.Module):
    def __init__(self, in_channels, out_channels):
        super().__init__()
        self.conv_layer = nn.Conv2d(in_channels * 2, out_channels * 2, kernel_size=1, stride=1, padding=0, bias=False)
        self.bn = nn.BatchNorm2d(out_channels * 2)
        self.relu = nn.ReLU(inplace=True)

    def forward(self, x):
        batch = x.shape[0]
        ffted = torch.fft.rfftn(x, dim=(-2, -1), norm='ortho')
        ffted = torch.stack((ffted.real, ffted.imag), dim=-1)       # (batch, c, h, w/2+1, 2)
        ffted = ffted.permute(0, 1, 4, 2, 3).contiguous()           # (batch, c, 2, h, w/2+1)
        ffted = ffted.view((batch, -1,) + ffted.size()[3:])

        ffted = self.conv_layer(ffted)                              # (batch, c*2, h, w/2+1)
        ffted = self.relu(self.bn(ffted))

        ffted = ffted.view((batch, -1, 2,) + ffted.size()[2:]).permute(0, 1, 3, 4, 2).contiguous()
        ffted = torch.complex(ffted[..., 0], ffted[..., 1])         # (batch, c, h, w/2+1)
        return torch.fft.irfftn(ffted, s=x.shape[-2:], dim=(-2, -1), norm='ortho')


class SpectralTransform(nn.Module):
    def __init__(self, in_channels, out_channels):
        super().__init__()
        self.conv1 = nn.Sequential(
            nn.Conv2d(in_channels, out_channels // 2, kernel_size=1, bias=False),
            nn.BatchNorm2d(out_channels // 2),
            nn.ReLU(inplace=True)
        )
        self.fu = FourierUnit(out_channels // 2, out_channels // 2)
        self.conv2 = nn.Conv2d(out_channels // 2, out_channels, kernel_size=1, bias=False)

    def forward(self, x):
        x = self.conv1(x)
        output = self.fu(x)
        return self.conv2(x + output)


class FFC(nn.Module):
    """x 分成 local、global 兩份通道；沒有 global 那份時用 0 代替（同原始檔）。"""

    def __init__(self, in_channels, out_channels, kernel_size, ratio_gin, ratio_gout, stride=1, padding=0):
        super().__init__()
        in_cg = int(in_channels * ratio_gin)
        in_cl = in_channels - in_cg
        out_cg = int(out_channels * ratio_gout)
        out_cl = out_channels - out_cg

        def conv(cin, cout):
            if cin == 0 or cout == 0:
                return nn.Identity()
            return nn.Conv2d(cin, cout, kernel_size, stride, padding, bias=False, padding_mode='reflect')
        self.ratio_gout = ratio_gout
        self.convl2l = conv(in_cl, out_cl)
        self.convl2g = conv(in_cl, out_cg)
        self.convg2l = conv(in_cg, out_cl)
        self.convg2g = nn.Identity() if in_cg == 0 or out_cg == 0 else SpectralTransform(in_cg, out_cg)

    def forward(self, x):
        x_l, x_g = x if type(x) is tuple else (x, 0)
        out_xl = self.convl2l(x_l) + self.convg2l(x_g)
        out_xg = 0
        if self.ratio_gout != 0:
            out_xg = self.convl2g(x_l) + self.convg2g(x_g)
        return out_xl, out_xg


class FFC_BN_ACT(nn.Module):
    def __init__(self, in_channels, out_channels, kernel_size, ratio_gin, ratio_gout, stride=1, padding=0):
        super().__init__()
        self.ffc = FFC(in_channels, out_channels, kernel_size, ratio_gin, ratio_gout, stride, padding)
        global_channels = int(out_channels * ratio_gout)
        self.bn_l = nn.BatchNorm2d(out_channels - global_channels)
        self.bn_g = nn.Identity() if ratio_gout == 0 else nn.BatchNorm2d(global_channels)
        self.act_l = nn.ReLU(inplace=True)
        self.act_g = nn.Identity() if ratio_gout == 0 else nn.ReLU(inplace=True)

    def forward(self, x):
        x_l, x_g = self.ffc(x)
        x_l = self.act_l(self.bn_l(x_l))
        x_g = self.act_g(self.bn_g(x_g))
        return x_l, x_g


class FFCResnetBlock(nn.Module):
    def __init__(self, dim, ratio):
        super().__init__()
        self.conv1 = FFC_BN_ACT(dim, dim, kernel_size=3, ratio_gin=ratio, ratio_gout=ratio, padding=1)
        self.conv2 = FFC_BN_ACT(dim, dim, kernel_size=3, ratio_gin=ratio, ratio_gout=ratio, padding=1)

    def forward(self, x):
        id_l, id_g = x
        x_l, x_g = self.conv1(x)
        x_l, x_g = self.conv2((x_l, x_g))
        return id_l + x_l, id_g + x_g


class ConcatTupleLayer(nn.Module):
    def forward(self, x):
        return torch.cat(x, dim=1)


class FFCResNetGenerator(nn.Module):
    def __init__(self):
        super().__init__()
        model = [nn.ReflectionPad2d(3),
                 FFC_BN_ACT(INPUT_NC, NGF, kernel_size=7, ratio_gin=0, ratio_gout=0)]

        # 下採樣
        for i in range(N_DOWNSAMPLING):
            mult = 2 ** i
            model += [FFC_BN_ACT(NGF * mult, NGF * mult * 2, kernel_size=3, ratio_gin=0,
                                 ratio_gout=RESNET_RATIO if i == N_DOWNSAMPLING - 1 else 0, stride=2, padding=1)]

        # 殘差塊
        for _ in range(N_BLOCKS):
            model += [FFCResnetBlock(NGF * 2 ** N_DOWNSAMPLING, RESNET_RATIO)]
        model += [ConcatTupleLayer()]

        # 上採樣
        for i in range(N_DOWNSAMPLING):
            mult = 2 ** (N_DOWNSAMPLING - i)
            model += [nn.ConvTranspose2d(NGF * mult, NGF * mult // 2, kernel_size=3, stride=2, padding=1, output_padding=1),
                      nn.BatchNorm2d(NGF * mult // 2),
                      nn.ReLU(inplace=True)]

        model += [nn.ReflectionPad2d(3),
                  nn.Conv2d(NGF, OUTPUT_NC, kernel_size=7, padding=0),
                  nn.Sigmoid()]
        self.model = nn.Sequential(*model)

    def forward(self, x):
        return self.model(x)


class InpaintNet(nn.Module):
    """外層行為（和 big-lama.pt 的 forward(image, mask) 相同）：洞清 0、接上遮罩當第 4 通道、洞外換回原圖。"""

    def __init__(self, generator):
        super().__init__()
        self.generator = generator

    def forward(self, image, mask):
        masked_img = image * (1 - mask)
        pred = self.generator(torch.cat([masked_img, mask], dim=1))
        return mask * pred + (1 - mask) * image


def build_generator():
    """沒載權重的生成器（隨機初始值）。"""
    return FFCResNetGenerator()


def build_net(gen_state_dict, device):
    """gen_state_dict（lama_large_512px.ckpt 的同名項目，key 不用改）→ 載好權重、放到 device、eval 的 InpaintNet。"""
    with torch.device('meta'):      # 只建結構、不配置也不算隨機初始值（那要約 3 秒）；strict 保證每個張量都換成權重檔的
        generator = build_generator()
    generator.load_state_dict(gen_state_dict, strict=True, assign=True)
    return InpaintNet(generator).to(device).eval()
