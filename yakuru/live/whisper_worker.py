# Yakuru 直播字幕：常駐 Whisper 工作行程（由 live-whisper.js 啟動；一次只服務一個會話）。
#
# 協定：stdin／stdout 各一行一則 JSON（UTF-8）。
#   收：{"type":"audio","session":<整數>,"seq":<整數>,"sentAt":<毫秒>,"pcmBase64":"<16 kHz 單聲道 16-bit LE>","language"?:"ja"}
#       連續的短音訊塊（腳本約每 0.5–1 秒送一塊，不切句）；session 變了就換一份新的緩衝。
#       language（選填，^[a-z]{2,3}$）：切出來的段用最近一塊帶的語言轉（不帶＝自動偵測）；何時固定由 Node 端（live.js）決定。
#       languages（選填，最多 3 個語言代碼；頻道標籤推得的「這台可能說的語言」）：切出來的段以最近一塊帶的清單為準。
#         沒帶 language 時照舊自動偵測；偵測語言不在清單內且 language_probability < OVERRIDE_BELOW，而且清單語言在
#         all_language_probs 的機率 ≥ MIN_TAG_PROB，就改用其中（模型支援的）機率最高的語言重轉一次（只在 cuda 且第一次
#         < REDETECT_MAX_FIRST_MS）；重轉空、失敗、或 avg_logprob 比第一次差超過 LOGPROB_DELTA 就回第一次的結果。
#       interim（選填，只有 true 算數）：這個會話要暫定字幕（見下方「暫定字幕」）；不帶＝不做暫定辨識。
#       hant（選填，只有 true 算數）：這個會話的目標是繁體中文（plans/yakuru-live-hant-retry.md）。切出來的段與暫定以最近一塊帶的值為準：
#         轉完（含 languages 的重轉）結果語言是 zh、文字含簡體專用字（SIMPLIFIED_ONLY）、第一次轉寫回來時仍在 cuda（途中可能已降級）、
#         而且到這時已花不到 HANT_MAX_PRIOR_MS → 以 language='zh'＋initial_prompt=HANT_PROMPT 重轉一次（engine.run，不走降級）；
#         重轉合格（見 hant_retry）才換掉 text。不帶＝和以前逐字相同（模型呼叫的參數也一樣，不多 initial_prompt）。Haas 不重轉。
#       vod（選填，只有 true 算數）：一般影片的會話（plans/imt-lite-vod-speech.md）——這一塊不做 LAG_DROP_MS 的落後丟舊，
#         處理完回報 settled。seg（選填，非負整數）：這一塊屬於腳本的第幾段；和緩衝目前的段不同 → 先把緩衝裡進行中的語音
#         切成一段（flush_all）再放進新的這一塊，兩段的音訊不會接成一句。都不帶＝和以前逐字相同。
#       {"type":"flush","session":<整數>,"seg":<整數>}：一般影片的切斷（暫停、影片結束這類後面沒有下一塊的情況）——只在
#         「目前緩衝屬於這個會話的第 seg 段」時把進行中的語音切成一段送辨識並清空緩衝；已換段、會話不同就什麼都不做（重複、晚到都無害）。
#       {"type":"reset","session":<整數>}：丟掉這個（含更早）會話的緩衝與還沒處理的音訊。
#       {"type":"shutdown"}，或 stdin 結束：結束（結束碼 0）。
#   吐：{"type":"status","state":"loading","model":...}
#       {"type":"ready","device":"cuda"|"cpu","computeType":...,"loadMs":...}
#       {"type":"fatal","code":"WHISPER_DEPS_MISSING"|"WHISPER_MODEL_MISSING"|"WHISPER_LOAD_FAILED","reason":...}（之後以 1 結束）
#       {"type":"ack","session","seq"}：這一塊已處理（放進緩衝或丟掉）
#       {"type":"transcribing","session","seq"}：開始轉一段（Node 端以此計單段時限）
#       {"type":"result","session","seq","text","language","languageProbability","hint","audioMs","whisperMs","device",
#        "detectedLanguage","detectedProbability","redetected","uttId","waitedMs","firstSentAt"?,"lastSentAt"?}
#       （hint＝這段轉的時候用的語言提示，沒有是 null；指定了 language 時 languageProbability 是 1，不是獨立偵測；
#        language＝最終用來解碼的語言；detectedLanguage／detectedProbability＝第一次自動偵測的結果；
#        redetected＝因 languages 改用清單內語言重轉（此時 hint＝該語言）；whisperMs 含重轉時間；
#        uttId＝語段編號（行程內單調遞增、不重複；換會話、清緩衝都不重設，被清掉的進行中語段那個號碼作廢）；
#        waitedMs＝這段在佇列裡等暫定推論結束的毫秒數（沒等＝0）；
#        firstSentAt／lastSentAt＝這段第一個／最後一個語音樣本所在那一塊音訊的 sentAt（Node 的時鐘；音訊沒帶 sentAt 時不帶）。
#        這四個欄位一律都有（不看 interim），Node 端沒開暫定時不用它們）
#       result 與 interim 另可帶 "hantRetry"："used"＝依 hant 重轉並採用重轉的文字；"kept"＝重轉了但不合格或失敗、保留原本的文字。
#        沒重轉就沒有這個鍵。重轉只換 text：language、languageProbability、hint、detected*、redetected 都不動；whisperMs 含重轉時間。
#       transcribing／result／error 另帶 "span":{"startSeq","startMs","endSeq","endMs"}：這一段音訊（含前後留白）在輸入塊裡的位置——
#        第一個樣本在第 startSeq 塊的第 startMs 毫秒，結尾（不含）在最後一個樣本所在的第 endSeq 塊的第 endMs 毫秒（樣本數精確，
#        毫秒無條件捨去）。一律都有（不看 vod）；Node 端只在一般影片的會話轉給腳本。
#       {"type":"settled","session","pos":{"seq","ms"}}：只有 vod 會話——這個位置之前的音訊都已經切成段（結果、錯誤已在這一則之前
#        送出）或當靜音丟掉。每塊音訊處理完、flush、短段逾時送出之後各發一次
#       {"type":"error","session","seq","code":"WHISPER_TRANSCRIBE_ERROR","uttId","span"}
#       {"type":"dropped","session","seq","ms"}：落後太多，丟掉太舊的音訊
#       {"type":"device","device":"cpu","computeType":"int8"}：推論時 CUDA 出錯，已降級到 CPU（只會降一次）
#       暫定字幕（只有最近一塊音訊帶 interim:true 的會話才有；plans/imt-lite-live-interim.md）：
#       {"type":"transcribing","session","seq","interim":true,"attempt":N}：開始一次暫定辨識（attempt＝行程內遞增的嘗試編號）
#       {"type":"interim","session","seq","attempt","uttId","text","language","audioMs","whisperMs","device","firstSentAt"?,"lastSentAt"?,"startSeq"?}
#         （Haas 多 "engine":"haas"）：進行中語段到目前為止的辨識原文（同一個 uttId 之後由 result 取代）；startSeq＝語段第一塊的序號
#       {"type":"interim-done","session","attempt","ok"}：每一次暫定嘗試一定有這一則（成功、失敗、推論後發現會話過期而丟棄都有；
#         ok＝這次有送出 interim）。暫定失敗不送 error、不算進 Haas 的連續失敗
#       {"type":"interim-backoff","reason":"budget","pauseMs"}｜{"type":"interim-backoff","reason":"waited","minIntervalMs"}：
#         暫定辨識自動退避（連續超過耗時預算 → 暫停；定稿常被暫定拖慢 → 拉長間隔下限）。只供 Node 端記 log
#
# 暫定字幕（講話中先出字）：一塊音訊處理完、沒有切出定稿、收件匣是空的、不是 CPU、會話要暫定，而且節奏閘門允許（InterimPacer），
#   才把「進行中的語段」（Segmenter.peek_interim：不消耗緩衝；尾端已靜音、語音太短都不做）辨識一次、吐 interim。定稿優先：
#   有定稿要轉就先轉、收件匣有東西就不做；推論是同步的、無法中途搶占，所以擋到定稿的時間以耗時預算與退避控制，並以 waitedMs 量。
#   暫定不重轉（不走 languages 的重轉）、不存檔、不影響 Haas 的連續失敗計數（Haas 另用較短的逾時 HAAS_INTERIM_TIMEOUT_S）。
#
# 切句：faster-whisper 內建的 Silero VAD（faster_whisper.vad.get_speech_timestamps；模型檔隨套件安裝，不下載）。
#   一段語音後面接到 ≥ MIN_SILENCE_MS 靜音、或一段長過 MAX_UTTERANCE_S 秒（VadOptions.max_speech_duration_s），就把那一段切出來轉文字
#   （transcribe 用 vad_filter=False，不重複做 VAD），其餘留在緩衝；沒有語音時只留最後 0.6 秒當前置緩衝。
#   參數集中在 vad_kwargs()；到上限時 Silero 優先切在最近一個 ≥ 98 ms 的小停頓。
#   不到 1 秒的短段若與下一段間隔不到 1 秒就併進下一段一起轉；下一段遲遲不來時最晚 1.5 秒後單獨送（見 Segmenter）。
# 隱私：音訊只在記憶體（base64 → numpy），不建立任何檔案；stdout 只有協定訊息、stderr 不印辨識文字。
#   唯一例外（只供開發時比對辨識引擎，預設關閉）：啟動時環境變數 IMT_ASR_DUMP_DIR 指到一個「已存在」的資料夾，
#   才把每個切好的段落存成 16 kHz 單聲道 WAV，並在同資料夾的 segments.jsonl 記下檔名、辨識文字、語言、耗時；
#   最多 DUMP_MAX_FILES 個，啟動時在 stderr 提示一次。設定頁、config.json 都開不了這個開關。
# 模型只讀本機快取（HF_HUB_OFFLINE=1＋local_files_only=True），缺模型回 WHISPER_MODEL_MISSING、不下載。
#   --model-dir <絕對路徑>（只有 live-whisper.js 判斷設定頁「環境」裝的受管資料夾完整時才帶）：模型是 large-v3-turbo 時
#   直接用那個資料夾載入（WhisperModel(資料夾)），不找 HF 快取；資料夾不是絕對路徑或沒有 model.bin → WHISPER_MODEL_MISSING。
#   模型不是 large-v3-turbo 時忽略這個參數。沒帶 --model-dir 時一切照舊。
#
# 辨識引擎（plans/imt-lite-live-haas.md）：啟動參數 --engine whisper（預設；不帶這個參數時上面的一切照舊，一個位元組都不變）｜haas。
#   --engine haas --haas-url http://127.0.0.1:<埠> --haas-model <名稱>：切句照舊（Silero VAD），切好的每一段不交給 Whisper，
#   改以 HTTP 送給使用者自己執行的 speech.cpp（Haas-ja，只有日文；OpenAI 相容 API）。這個模式不載入 Whisper 模型、不碰顯示卡。
#   - 位址在這裡再驗一次（不相信呼叫端）：只收 http://127.0.0.1｜[::1]｜localhost:<埠>（localhost 改寫成 127.0.0.1，之後不做名稱解析），
#     不可帶帳密、路徑、查詢字串；不合格 → fatal HAAS_UNAVAILABLE，一個請求都不送。
#   - 請求明確不走任何代理（urllib 預設會讀環境變數與 Windows 的系統代理設定）、不跟隨轉址（3xx＝失敗）、回應最多讀 64 KB；
#     音訊在記憶體裡包成 16 kHz 單聲道 WAV，不建立任何檔案。
#   - 啟動：GET /v1/models 連不上 → fatal HAAS_UNAVAILABLE；清單裡沒有設定的模型名（大小寫要完全相同）→ fatal HAAS_MODEL_MISSING；
#     再送一次暖機音訊，失敗 → fatal HAAS_UNAVAILABLE（reason 以 warmup 開頭）。都過了才發 ready（device 是 "haas"、computeType 是 null）。
#   - ready 之後：單段失敗照舊吐 error；連續 HAAS_MAX_FAILS 段失敗 → fatal HAAS_UNAVAILABLE 後結束（成功一次就歸零）。
#     Node 端收到 HAAS_* 的 fatal 就停在錯誤狀態，不會改用 Whisper。
#   - 只有這個模式的 result 多一個欄位 "engine":"haas"（language 固定 "ja"、languageProbability 1；不重轉）；存檔開關的 segments.jsonl 同。
#   隱私（補充）：選 haas 時，切好的段落會以 HTTP 送到本機回送位址上使用者自己執行的服務；fatal 的 reason 只有分類與例外類別，不含回應內容。
#   殘餘風險：本機有別的程式搶先聽那個埠時音訊會送給它；/v1/models 的模型名核對擋得掉「剛好有別的服務」，擋不了刻意偽裝的本機程式。

import base64
import gc
import glob
import io
import json
import os
import queue
import re
import site
import sys
import threading
import time
import urllib.error
import urllib.request
import uuid
import wave
from array import array
from pathlib import Path

SAMPLE_RATE = 16000
MODELS = ('large-v3-turbo', 'large-v3', 'medium', 'small')
MANAGED_MODEL = 'large-v3-turbo'           # --model-dir 只對這個大小有效（受管資料夾只提供這一個）
MAX_BLOCK_BYTES = 2 * SAMPLE_RATE * 2      # 單塊最多 2 秒
PREROLL_SAMPLES = int(0.6 * SAMPLE_RATE)   # 沒有語音時保留的尾巴（語音開頭的前置緩衝）
# 切句的兩個門檻（0.14.1 縮短等待）。真機 38 句：段長中位數約 3 秒、處理中位數 1.26 秒，慢主要是「整句講完＋靜音」才開始處理：
#   MIN_SILENCE_MS：語音後接這麼久的靜音就算一句結束。500→350：句尾少等 150 ms；比句中換氣的小停頓長，
#     切出不到 1 秒的碎段時另有短段合併（SHORT_S／MERGE_GAP_S）接回去。
#   MAX_UTTERANCE_S：一段最長幾秒。8→5：長句不必講完才開始處理，第一段最晚 5 秒就送出；真機段長中位數 3 秒、最長 6.7 秒，
#     只有長句會被切。到上限時 Silero 先找最近一個 ≥ 98 ms 的小停頓切（不切在字中間），沒有才硬切；切開的兩段在緩衝裡
#     前後相接，切剩的短尾巴也不丟（Segmenter 自己做最短語音過濾、接續的不濾；test/live-worker.test.js 的切段測試）。
MIN_SILENCE_MS = 350
MAX_UTTERANCE_S = 5.0
SPEECH_PAD_MS = 200                         # 每段前後各留這麼多（Silero 的 speech_pad_ms）
CAP_SLACK_MS = 130                          # 到上限硬切的切點最多約落在句尾後這麼遠（98 ms 停頓門檻＋一個 32 ms 窗）
MAX_BUFFER_SAMPLES = 30 * SAMPLE_RATE
LAG_DROP_MS = 8000                          # 音訊塊從 Node 送出到這裡處理超過這麼久就丟（落後丟舊）
SHORT_S = 1.0                               # 短段：不到這麼長的段試著併進下一段
MERGE_GAP_S = 1.0                           # 與下一段（真實）間隔不到這麼久才合併
HOLD_MAX_S = 1.5                            # 下一段遲遲不來（音訊停了）時，短段最晚等這麼久就單獨送
LANG_RE = re.compile(r'^[a-z]{2,3}$')       # 協定裡的 language（Whisper 的語言代碼）
MAX_LANGUAGES = 3
OVERRIDE_BELOW = 0.8                        # 偵測語言不在 languages 內、且機率低於這個值才重轉（真機 log 調整）
REDETECT_MAX_FIRST_MS = 3000                # 第一次轉已經這麼慢就不重轉（避開 Node 端 15 秒單段時限）
MIN_TAG_PROB = 0.15                         # 重轉的正面證據 1：清單語言在第一次偵測的 all_language_probs 至少這麼高
LOGPROB_DELTA = 0.15                        # 重轉的正面證據 2：重轉的 avg_logprob（依 token 加權）不比第一次差超過這麼多
# 目標繁中的重轉（見檔頭 hant；plans/yakuru-live-hant-retry.md）
HANT_PROMPT = '以下是繁體中文的句子。'
HANT_LEAKS = ('繁體中文', '以下是')         # 提示詞片段：出現在重轉文字、卻不在原本文字裡 → 提示詞外洩，不採用
HANT_MAX_PRIOR_MS = 3000                    # 到要重轉時已花這麼久就不重轉（同 REDETECT_MAX_FIRST_MS：Node 端單段時限 15 秒）
# 只在簡體出現的常用字（兩岸共用的 后、里、台、干、系、只、准、志 不收）。和 google-html.js 的 SIMPLIFIED_ONLY 同一份：
# 改這裡要同步改那裡（test/live-worker.test.js 會比對兩份）
SIMPLIFIED_ONLY = frozenset('这们个过还进动从实现经种应开关头机带尽离让说国会对发为车来时刹么与样产业东两门问间题见观视觉认识议论语话谁读写书买卖钱银铁错长张场处学习体师举众优伤传价儿党军农冲决况几击刚创别则剧办务劳势区医华单卫历压厂厅厉县参双变叶号叹吗员听启响围园图团坏块坚备复够夺奋妈妇娱孙宁宝审宫宽导将尔尘层岁岛币帮广庆库庙废异弃弹归当录彻忆总恋恶惊惯态怀战户报担拥择挥换据损摄摆数断无旧显晋晓暂术杀权杂极构枪柜标栏树桥档梦检楼欢气汉汤沟没泽洁浅测济浓涂润涨渐温湾满滚滞灭灯灵灾炉点炼烟热爱爷牵犹独狮猎献环电画畅疗盖监盘瞒矿码础确礼祸积称稳穷笔筑签简类粮紧红约级纪纯纲纳线练组织终结给络绝统继绩续维综缓编缘网罗罚职联聪肠肤胜胶脑脏腾舰艺节芦苏苹荐药获萝营蓝虑虽补规览触计订讨训讯记讲许设访证评诉词译试诗诚询该详误请诸调课谈谋谢谨贝负贡财责贤败货质贩贪购贯贵费贴贸资赏赔赖赚赛赞赶趋跃践轨轮软轻载辆辈辉输辩边达迁运远违连迟适选递逻遗邮郑释针钟钢铜铺链销锁锅键闪闭闲闻阅队阳阴阶际陆陈险隐难雾须顶项顺顾顿预领频颜额风飞饭饮饰饱馆马驱驶驾验骑骗鱼鲜鸟鸡鸣麦黄齐齿龙')
DUMP_ENV = 'IMT_ASR_DUMP_DIR'               # 開發用：設了才把切好的段落存檔（見檔頭「隱私」）
DUMP_MAX_FILES = 300
CUDA_ERROR_RE = re.compile(r'cuda|cublas|cudnn|nvrtc|cufft|curand|gpu|out of memory', re.IGNORECASE)
# Haas（--engine haas；規則同 live-haas.js 的 validateHaasUrl／validateHaasModel）
HAAS_URL_RE = re.compile(r'http://(127\.0\.0\.1|\[::1\]|localhost):([1-9][0-9]{0,4})/?')   # 一律用 fullmatch
HAAS_MODEL_RE = re.compile(r'[A-Za-z0-9._-]{1,64}')
HAAS_MODELS_TIMEOUT_S = 2.0                 # 啟動時問模型清單
HAAS_WARMUP_TIMEOUT_S = 30.0                # 啟動時的暖機請求（第一次含載入模型）
HAAS_TIMEOUT_S = 5.0                        # 之後每一段（Node 端的單段時限 15 秒是最後一道）
HAAS_MAX_BODY = 64 * 1024                   # 回應最多讀這麼多位元組，超過算失敗
HAAS_MAX_TEXT = 2000                        # 辨識文字超過這麼多字就截斷
HAAS_MAX_FAILS = 3                          # ready 之後連續這麼多段失敗 → fatal HAAS_UNAVAILABLE
HAAS_INTERIM_TIMEOUT_S = 0.4                # 暫定辨識的 Haas 請求逾時（暫定擋住定稿的上限之一；Haas 實測一段 15–66 ms）
# 暫定字幕（見檔頭「暫定字幕」）。毫秒數是起點，真機量過再調：
MIN_INTERIM_SPEECH_MS = 400                 # 進行中語段的語音（未加留白）不到這麼長不做暫定：太短的片段容易幻聽
MIN_INTERIM_NEW_MS = 350                    # 同一個語段的緩衝比上一次暫定多出這麼多才再做：沒有新音訊就不重辨識
INTERIM_TAIL_SILENCE_MS = 100               # 狀態判斷：緩衝尾端已經靜音這麼久（以這個靜音門檻跑 VAD，最後一段語音已結束）
                                            #   ＝這句很可能馬上要定稿 → 不做暫定，免得同步推論擋住接下來的定稿
MIN_INTERIM_MS = 500                        # 兩次暫定開始的間隔下限（快的引擎也最多每秒 2 次）
MAX_INTERIM_MS = 1800                       # 間隔上限（慢的引擎、超過預算時最多拉到這麼長）
INTERIM_DUTY_FACTOR = 2.5                   # 間隔＝上一次暫定的實際耗時×這個倍數（暫定最多佔推論時間約 40%）
INTERIM_BUDGET_MS = {'whisper': 450, 'haas': 150}   # 單次暫定的耗時預算：超過＝那一次可能擋住定稿太久 → 下一次間隔加倍
INTERIM_OVER_PAUSE = 2                      # 連續這麼多次超過預算 → 暫停暫定
INTERIM_PAUSE_MS = 5000                     # 暫停多久
WAITED_SLOW_MS = 200                        # 一段定稿在佇列裡等暫定推論超過這麼久＝被暫定拖慢
WAITED_WINDOW = 10                          # 看最近幾段定稿
WAITED_MAX_SLOW = 2                         # 其中被拖慢的超過這麼多段 → 間隔下限提高到 RAISED_MIN_INTERIM_MS
RAISED_MIN_INTERIM_MS = 1000

# os.add_dll_directory 的回傳物件要一直留著：物件被回收時目錄就從搜尋路徑移除
_DLL_HANDLES = []
_proto = sys.stdout
_proto_lock = threading.Lock()


def emit(obj):
    line = json.dumps(obj, ensure_ascii=False)
    with _proto_lock:
        _proto.write(line + '\n')
        _proto.flush()


def warn(msg):
    # 只寫固定文字與例外類別／訊息，不寫辨識文字
    try:
        sys.stderr.write('[whisper_worker] ' + msg + '\n')
        sys.stderr.flush()
    except Exception:
        pass


def short_reason(e):
    return ('%s: %s' % (type(e).__name__, e))[:300]


def fatal(code, e):
    emit({'type': 'fatal', 'code': code, 'reason': short_reason(e) if e is not None else code})
    sys.exit(1)


def register_cuda_dlls():
    if sys.platform != 'win32':
        return
    roots = set()
    try:
        roots.update(site.getsitepackages())
    except Exception:
        pass
    roots.add(str(Path(sys.prefix) / 'Lib' / 'site-packages'))
    for root in sorted(roots):
        for d in glob.glob(os.path.join(root, 'nvidia', '*', 'bin')):
            if not os.path.isdir(d):
                continue
            try:
                _DLL_HANDLES.append(os.add_dll_directory(d))
            except OSError:
                pass
            os.environ['PATH'] = d + os.pathsep + os.environ.get('PATH', '')


class Dumper:
    """開發用：把切好的段落存成 WAV＋一行 JSON。存檔失敗只警告一次，不影響轉文字。"""

    def __init__(self, folder):
        self.folder = folder
        self.count = 0
        self.broken = False

    def save(self, audio, session, seq, result):
        if self.broken or self.count >= DUMP_MAX_FILES:
            return
        try:
            if hasattr(audio, 'astype'):
                pcm = (audio.clip(-1, 1) * 32767).astype('<i2').tobytes()
            else:
                pcm = array('h', (int(max(-1.0, min(1.0, x)) * 32767) for x in audio)).tobytes()
            name = '%d-%d-%d.wav' % (int(time.time() * 1000), session, seq)
            with wave.open(os.path.join(self.folder, name), 'wb') as f:
                f.setnchannels(1)
                f.setsampwidth(2)
                f.setframerate(SAMPLE_RATE)
                f.writeframes(pcm)
            row = {'file': name, 'text': result.get('text'), 'language': result.get('language'),
                   'audioMs': len(pcm) // 2 * 1000 // SAMPLE_RATE, 'whisperMs': result.get('whisperMs')}
            if result.get('engine'):   # 只有 Haas 產生的段才有（Whisper 的那一行不變）
                row['engine'] = result.get('engine')
            if result.get('hantRetry'):   # 只有依 hant 重轉過的段才有
                row['hantRetry'] = result.get('hantRetry')
            with open(os.path.join(self.folder, 'segments.jsonl'), 'a', encoding='utf-8') as f:
                f.write(json.dumps(row, ensure_ascii=False) + '\n')
            self.count += 1
        except Exception as e:
            self.broken = True
            warn('開發用存檔失敗，之後不再存：' + type(e).__name__)


def make_dumper(env=None):
    """IMT_ASR_DUMP_DIR 指到已存在的資料夾才回 Dumper；沒設、不是絕對路徑、資料夾不存在都回 None（不建立資料夾）。"""
    folder = (os.environ if env is None else env).get(DUMP_ENV) or ''
    if not folder or not os.path.isabs(folder) or not os.path.isdir(folder):
        return None
    return Dumper(folder)


def parse_args(argv):
    out = {'model': 'large-v3-turbo', 'device': 'auto', 'engine': 'whisper', 'haas_url': None, 'haas_model': None}
    keys = {'--model': 'model', '--device': 'device', '--engine': 'engine', '--haas-url': 'haas_url', '--haas-model': 'haas_model',
            '--model-dir': 'model_dir'}   # model_dir 只在有帶時才出現（沒帶時結果和以前一模一樣）
    i = 0
    while i < len(argv):
        if argv[i] in keys and i + 1 < len(argv):
            out[keys[argv[i]]] = argv[i + 1]
            i += 2
        else:
            i += 1
    return out


def resolve_model_path(model_name, model_dir, download_model):
    """模型要從哪裡載入。--model-dir 有帶而且模型是 large-v3-turbo → 就用那個資料夾（必須是絕對路徑、裡面有 model.bin，
    否則丟 FileNotFoundError）；其他情況照舊從 HF 快取找（local_files_only，找不到由 download_model 丟例外）。"""
    if model_dir is not None and model_name == MANAGED_MODEL:
        if not isinstance(model_dir, str) or not os.path.isabs(model_dir) or not os.path.isfile(os.path.join(model_dir, 'model.bin')):
            raise FileNotFoundError('受管的模型資料夾不完整')
        return model_dir
    return download_model(model_name, local_files_only=True)


def validate_haas_url(value):
    """--haas-url → 正規化後的位址（http://127.0.0.1:<埠> 或 http://[::1]:<埠>）；不合規則丟 ValueError（訊息不含輸入值）。
    規則同 live-haas.js：只收 http、主機只收字面的 127.0.0.1／[::1]／localhost（改寫成 127.0.0.1）、一定要寫埠、
    不可帶帳密、查詢字串、片段，路徑只能是空或一個「/」。"""
    m = HAAS_URL_RE.fullmatch(value) if isinstance(value, str) else None
    if not m or int(m.group(2)) > 65535:
        raise ValueError('haas-url 必須是本機回送位址（http://127.0.0.1:<埠>）')
    return 'http://%s:%d' % ('127.0.0.1' if m.group(1) == 'localhost' else m.group(1), int(m.group(2)))


def validate_haas_model(value):
    if not isinstance(value, str) or not HAAS_MODEL_RE.fullmatch(value):
        raise ValueError('haas-model 不合規則')
    return value


class HaasError(Exception):
    """Haas 請求失敗的分類（http-<狀態碼>、too-large、bad-json、no-text）；訊息只有分類，不含回應內容。"""


def haas_reason(kind, e):
    """fatal 的 reason：分類＋例外類別（HaasError 再加它自己的分類）；不含位址以外的任何內容、不含回應內容。"""
    if e is None:
        return kind
    return ('%s: %s' % (kind, e if isinstance(e, HaasError) else type(e).__name__))[:120]


def haas_fatal(code, kind, e=None):
    emit({'type': 'fatal', 'code': code, 'reason': haas_reason(kind, e)})
    sys.exit(1)


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None   # 不跟隨轉址：3xx 交給預設處理變成 HTTPError（＝失敗）


def haas_model_ids(body):
    """/v1/models 的回應 → 模型名清單（OpenAI 相容：{data:[{id}]}；也接受 {models:[...]}、直接是陣列、項目是字串）。看不懂＝空清單。"""
    items = body if isinstance(body, list) else []
    if isinstance(body, dict):
        for k in ('data', 'models'):
            if isinstance(body.get(k), list):
                items = body[k]
                break
    out = []
    for it in items[:1000]:
        if isinstance(it, str):
            out.append(it)
        elif isinstance(it, dict):
            out.extend(it[k] for k in ('id', 'name', 'model') if isinstance(it.get(k), str))
    return out


class HaasEngine:
    """Haas-ja（使用者自己執行的 speech.cpp）：和 Engine 同一個介面，每一段以 HTTP 送到本機回送位址。說明見檔頭「辨識引擎」。"""

    name = 'haas'
    device = 'haas'
    compute = None

    def __init__(self, np, base, model):
        self.np = np
        self.base = validate_haas_url(base)     # 建構時再驗一次：這個類別不會對回送位址以外的地方送請求
        self.model = validate_haas_model(model)
        self.fails = 0
        # ProxyHandler({})＝明確不走任何代理（不讀 HTTP_PROXY 等環境變數，也不讀 Windows 的系統代理設定）
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect())

    def supported(self):
        return {'ja'}

    def _fetch(self, path, timeout, data=None, headers=None):
        """送一個請求，回解析後的 JSON。非 200、超過 HAAS_MAX_BODY、不是 JSON → HaasError；連不上、逾時 → urllib／socket 的例外。"""
        req = urllib.request.Request(self.base + path, data=data, headers=headers or {})
        try:
            with self.opener.open(req, timeout=timeout) as r:
                status = getattr(r, 'status', None)
                body = r.read(HAAS_MAX_BODY + 1)
        except urllib.error.HTTPError as e:
            code = e.code
            e.close()
            raise HaasError('http-%d' % code) from None
        if status != 200:
            raise HaasError('http-%s' % status)
        if len(body) > HAAS_MAX_BODY:
            raise HaasError('too-large')
        try:
            return json.loads(body.decode('utf-8'))
        except Exception:
            raise HaasError('bad-json') from None

    def _wav(self, audio):
        if hasattr(audio, 'astype'):
            pcm = (audio.clip(-1, 1) * 32767).astype('<i2').tobytes()
        else:
            pcm = array('h', (int(max(-1.0, min(1.0, x)) * 32767) for x in audio)).tobytes()
        buf = io.BytesIO()   # 只在記憶體，不建立檔案
        with wave.open(buf, 'wb') as f:
            f.setnchannels(1)
            f.setsampwidth(2)
            f.setframerate(SAMPLE_RATE)
            f.writeframes(pcm)
        return buf.getvalue()

    def _recognize(self, audio, timeout):
        boundary = uuid.uuid4().hex
        parts = []
        for k, v in (('model', self.model), ('response_format', 'json'), ('language', 'ja')):
            parts.append(('--%s\r\nContent-Disposition: form-data; name="%s"\r\n\r\n%s\r\n' % (boundary, k, v)).encode('utf-8'))
        parts.append(('--%s\r\nContent-Disposition: form-data; name="file"; filename="a.wav"\r\nContent-Type: audio/wav\r\n\r\n' % boundary).encode('utf-8'))
        parts.append(self._wav(audio))
        parts.append(('\r\n--%s--\r\n' % boundary).encode('utf-8'))
        body = self._fetch('/v1/audio/transcriptions', timeout, data=b''.join(parts),
                           headers={'Content-Type': 'multipart/form-data; boundary=' + boundary})
        text = body.get('text') if isinstance(body, dict) else None
        if not isinstance(text, str):
            raise HaasError('no-text')
        return text.strip()[:HAAS_MAX_TEXT]

    def load(self):
        """啟動檢查：模型清單 → 暖機。任何一步失敗都是 Haas 自己的 fatal（不發 ready、不會變成 WHISPER_LOAD_FAILED）。"""
        try:
            ids = haas_model_ids(self._fetch('/v1/models', HAAS_MODELS_TIMEOUT_S))
        except Exception as e:
            haas_fatal('HAAS_UNAVAILABLE', 'models', e)
        if self.model not in ids:   # 大小寫要完全相同
            haas_fatal('HAAS_MODEL_MISSING', 'models')
        np = self.np
        tone = (0.3 * np.sin(2 * np.pi * 440 * np.arange(SAMPLE_RATE // 2) / SAMPLE_RATE)).astype(np.float32)
        try:
            self._recognize(tone, HAAS_WARMUP_TIMEOUT_S)
        except Exception as e:
            haas_fatal('HAAS_UNAVAILABLE', 'warmup', e)

    def transcribe(self, audio, language=None):
        """language 忽略（Haas 只有日文）。失敗往外丟（＝這段轉失敗）；連續 HAAS_MAX_FAILS 段失敗 → fatal 後結束。"""
        try:
            text = self._recognize(audio, HAAS_TIMEOUT_S)
        except Exception as e:
            self.fails += 1
            warn('Haas 請求失敗（連續 %d 次）：%s' % (self.fails, haas_reason('transcribe', e)))
            if self.fails >= HAAS_MAX_FAILS:
                haas_fatal('HAAS_UNAVAILABLE', 'transcribe', e)
            raise
        self.fails = 0
        return (text, 'ja', 1.0, None, None)

    def transcribe_interim(self, audio):
        """暫定辨識：較短的逾時（HAAS_INTERIM_TIMEOUT_S）；失敗直接往外丟，不動 self.fails（不會因為暫定失敗而 fatal）。"""
        return (self._recognize(audio, HAAS_INTERIM_TIMEOUT_S), 'ja', 1.0, None, None)

    run = transcribe


class Engine:
    """WhisperModel 外包：建構＋實際推論暖機才算就緒；推論時 CUDA 出錯只降級一次到 CPU int8。"""

    def __init__(self, np, WhisperModel, path):
        self.np = np
        self.WhisperModel = WhisperModel
        self.path = path
        self.model = None
        self.device = None
        self.compute = None
        self.degraded = False

    def build(self, device):
        compute = 'float16' if device == 'cuda' else 'int8'
        self.model = None
        gc.collect()
        self.model = self.WhisperModel(self.path, device=device, compute_type=compute, local_files_only=True)
        self.device = device
        self.compute = compute

    def run(self, audio, language=None, prompt=None):
        # prompt（目標繁中的重轉才帶）→ initial_prompt；沒帶時傳給模型的參數和以前一模一樣（不多一個 initial_prompt=None）
        extra = {'initial_prompt': prompt} if prompt is not None else {}
        segments, info = self.model.transcribe(
            audio, language=language, beam_size=1, vad_filter=False,
            condition_on_previous_text=False, no_speech_threshold=0.6, **extra,
        )
        # segments 是產生器：真正的推論（與 CUDA 錯誤）發生在這裡逐段取出時
        segs = list(segments)
        text = ''.join(s.text for s in segs).strip()
        n = sum(len(getattr(s, 'tokens', None) or ()) for s in segs)
        lp = sum(getattr(s, 'avg_logprob', 0.0) * len(getattr(s, 'tokens', None) or ()) for s in segs) / n if n else None
        return (text, getattr(info, 'language', None), getattr(info, 'language_probability', None),
                getattr(info, 'all_language_probs', None), lp)

    def supported(self):
        """模型支援的語言代碼（集合）；拿不到回 None（不限制）。"""
        try:
            langs = self.model.supported_languages
            return set(langs) if langs else None
        except Exception:
            return None

    def warmup(self):
        np = self.np
        tone = 0.3 * np.sin(2 * np.pi * 440 * np.arange(SAMPLE_RATE // 2) / SAMPLE_RATE)
        audio = np.concatenate([np.zeros(SAMPLE_RATE), tone]).astype(np.float32)
        self.run(audio)

    def load(self, pref):
        if pref in ('auto', 'cuda'):
            try:
                self.build('cuda')
                self.warmup()
                return
            except Exception as e:
                if pref == 'cuda':
                    raise
                warn('CUDA 無法使用，改用 CPU：' + short_reason(e))
                self.degraded = True
        self.build('cpu')
        self.warmup()

    def transcribe(self, audio, language=None):
        try:
            return self.run(audio, language)
        except Exception as e:
            if self.device != 'cuda' or self.degraded or not CUDA_ERROR_RE.search(str(e) + type(e).__name__):
                raise
            warn('推論時 CUDA 出錯，降級到 CPU：' + short_reason(e))
            self.degraded = True
            try:
                self.build('cpu')
            except Exception as e2:
                # CPU 也建不起來：不留一個 ready 但不能用的 worker，回報後結束，交給 Node 端處理
                fatal('WHISPER_LOAD_FAILED', e2)
            emit({'type': 'device', 'device': self.device, 'computeType': self.compute})
            return self.run(audio, language)


def parse_languages(value):
    """協定的 languages → 合法、去重、最多 MAX_LANGUAGES 個的清單（不合法的項目略過）。"""
    out = []
    if isinstance(value, list):
        for x in value:
            if isinstance(x, str) and LANG_RE.match(x) and x not in out:
                out.append(x)
    return out[:MAX_LANGUAGES]


def pick_redetect(lang, prob, probs, languages, supported):
    """第一次自動偵測（lang、prob、all_language_probs）→ 要改用哪個清單內語言重轉；不重轉回 None。
    偵測語言在清單內、或機率 ≥ OVERRIDE_BELOW（真的是別的語言）→ 不重轉；候選只取模型支援、且在 all_language_probs 裡
    機率 ≥ MIN_TAG_PROB 的語言（正面證據；拿不到分數＝沒有證據，不重轉），取其中機率最高的。"""
    if not languages or not lang or lang in languages:
        return None
    if isinstance(prob, (int, float)) and prob >= OVERRIDE_BELOW:
        return None
    cands = [x for x in languages if supported is None or x in supported]
    if not cands:
        return None
    scores = {}
    for item in probs or ():
        try:
            scores[str(item[0])] = float(item[1])
        except Exception:
            pass
    cands = [x for x in cands if scores.get(x, 0.0) >= MIN_TAG_PROB]
    if not cands:
        return None
    return max(cands, key=lambda x: scores[x])


def vad_kwargs():
    """切句用的 VadOptions 參數（門檻常數見上方 MIN_SILENCE_MS／MAX_UTTERANCE_S）。"""
    return dict(threshold=0.5, min_speech_duration_ms=250, max_speech_duration_s=MAX_UTTERANCE_S,
                min_silence_duration_ms=MIN_SILENCE_MS, speech_pad_ms=SPEECH_PAD_MS)


def _prob(v):
    return round(float(v), 3) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def count_simplified(text):
    """文字裡有幾個簡體專用字（SIMPLIFIED_ONLY）。"""
    return sum(1 for ch in text or '' if ch in SIMPLIFIED_ONLY)


def _word_chars(text):
    """字數（只數文字與英數：str.isalnum()；標點、空白不算）。"""
    return sum(1 for ch in text or '' if ch.isalnum())


def hant_retry(engine, audio, text, lang, t1, clock):
    """目標繁中：這段（或這次暫定）的結果語言是 zh、文字含簡體專用字 → 以 zh＋HANT_PROMPT 重轉一次。
    回 (採用的文字, 'used'|'kept')；不重轉回 None。不重轉的情況依序（前面都不花時間，最後才讀時鐘，沒觸發時不呼叫 clock）：
    Haas、語言不是 zh、文字是空的、沒有簡體專用字、裝置不是 cuda（第一次轉寫回來之後才看：Engine.transcribe 途中可能已降級到 CPU）、
    從 t1 到現在已花 ≥ HANT_MAX_PRIOR_MS。重轉用 engine.run（出錯不觸發降級；例外＝kept）。採用條件（全部成立才換）：
    重轉文字不是空的、簡體專用字比原本少、沒有原本沒有的提示詞片段（HANT_LEAKS）、字數（_word_chars）在 max(1, 原本 // 2)
    到 原本 × 2 ＋ 2 之間（只剩標點、只剩一兩個字、重複迴圈都不採用）。"""
    if getattr(engine, 'name', None) == 'haas' or lang != 'zh' or not text:
        return None
    n_simp = count_simplified(text)
    if not n_simp or getattr(engine, 'device', None) != 'cuda':
        return None
    if (clock() - t1) * 1000 >= HANT_MAX_PRIOR_MS:
        return None
    try:
        text2 = (engine.run(audio, 'zh', prompt=HANT_PROMPT)[0] or '').strip()
    except Exception as e:
        warn('繁體重轉失敗：' + type(e).__name__)
        return (text, 'kept')
    n0, n1 = _word_chars(text), _word_chars(text2)
    ok = (bool(text2) and count_simplified(text2) < n_simp
          and not any(k in text2 and k not in text for k in HANT_LEAKS)
          and max(1, n0 // 2) <= n1 <= n0 * 2 + 2)
    return (text2, 'used') if ok else (text, 'kept')


def transcribe_segment(engine, audio, language, languages, clock=time.time, hant=False):
    """轉一段，回 result 訊息的文字與語言欄位（含 whisperMs）。有 languages、沒帶 language 時套用重轉規則：
    只在 cuda 且第一次 < REDETECT_MAX_FIRST_MS；第一次是空字串不重轉（免得強制語言從雜訊生出句子）；
    重轉丟例外、回空字串、或 avg_logprob 比第一次差超過 LOGPROB_DELTA → 用第一次的結果（這段不消失）。
    第一次的例外照樣往外丟（＝這段轉失敗）。hant（目標繁中）：以上都做完、以最終的文字與語言套 hant_retry（只換 text，加 hantRetry）。"""
    t1 = clock()
    text, lang, prob, probs, lp = engine.transcribe(audio, language)
    first_ms = (clock() - t1) * 1000
    out = {'text': text, 'language': lang, 'languageProbability': _prob(prob), 'hint': language,
           'detectedLanguage': lang, 'detectedProbability': _prob(prob), 'redetected': False}
    if language is None and languages and text and engine.device == 'cuda' and first_ms < REDETECT_MAX_FIRST_MS:
        alt = pick_redetect(lang, prob, probs, languages, engine.supported())
        if alt:
            try:
                text2, _, prob2, _, lp2 = engine.run(audio, alt)   # 不走降級：重轉出錯就用第一次的結果
            except Exception as e:
                warn('重轉失敗：' + type(e).__name__)
                text2, lp2 = '', None
            if text2 and lp is not None and lp2 is not None and lp2 >= lp - LOGPROB_DELTA:
                out.update(text=text2, language=alt, languageProbability=_prob(prob2), hint=alt, redetected=True)
    if hant:
        h = hant_retry(engine, audio, out['text'], out['language'], t1, clock)
        if h:
            out['text'], out['hantRetry'] = h
    out['whisperMs'] = int((clock() - t1) * 1000)
    if getattr(engine, 'name', None) == 'haas':   # 只有 Haas 產生的結果帶這個欄位；Whisper 的結果和以前一模一樣
        out['engine'] = 'haas'
    return out


def transcribe_interim(engine, audio, language, clock=time.time, hant=False):
    """暫定辨識一次：不重轉（不走 languages 的重轉，免得耗時加倍）。Whisper 走 engine.transcribe（CUDA 出錯照樣降級，
    降級後主迴圈就不再做暫定）；Haas 走 transcribe_interim（較短逾時、失敗不算連續失敗）。例外往外丟。
    hant（目標繁中）：Whisper 的結果套 hant_retry（同定稿：轉寫回來時已降級到 CPU、或已花 ≥ HANT_MAX_PRIOR_MS 就不重轉）；
    whisperMs 含重轉時間。"""
    t1 = clock()
    haas = getattr(engine, 'name', None) == 'haas'
    text, lang, _, _, _ = engine.transcribe_interim(audio) if haas else engine.transcribe(audio, language)
    h = hant_retry(engine, audio, text, lang, t1, clock) if hant and not haas else None
    if h:
        text = h[0]
    out = {'text': text, 'language': lang, 'whisperMs': int((clock() - t1) * 1000)}
    if h:
        out['hantRetry'] = h[1]
    if haas:
        out['engine'] = 'haas'
    return out


class InterimPacer:
    """暫定辨識的節奏閘門（一個行程一份；時間單位：秒，間隔與預算：毫秒）。
    - 間隔：兩次暫定「開始」之間至少 interval_ms()＝上一次實際耗時×INTERIM_DUTY_FACTOR，夾在 floor（MIN_INTERIM_MS，
      定稿常被拖慢時提高到 RAISED_MIN_INTERIM_MS）與 MAX_INTERIM_MS 之間；上一次超過耗時預算時再加倍（上限照舊）。
    - 預算：連續 INTERIM_OVER_PAUSE 次超過 → 暫停 INTERIM_PAUSE_MS（done() 回 'pause'）。
    - 新音訊：同一個語段的緩衝比上一次多出 MIN_INTERIM_NEW_MS 才再做（fresh()）。
    - waited_ms(rx)：在 rx 讀進來的一塊音訊（切出定稿的那一塊）等最近一次暫定推論結束等了多久。
    - note_final(waitedMs)：最近 WAITED_WINDOW 段定稿裡等超過 WAITED_SLOW_MS 的多於 WAITED_MAX_SLOW 段 → 提高間隔下限（回 True 一次）。"""

    def __init__(self, engine_name):
        self.budget = INTERIM_BUDGET_MS['haas' if engine_name == 'haas' else 'whisper']
        self.floor = MIN_INTERIM_MS
        self.last_start = None
        self.last_ms = 0
        self.over = 0
        self.paused_until = 0.0
        self.busy = None          # (開始, 結束)：最近一次暫定推論的期間
        self.last_utt = None
        self.last_samples = 0
        self.waited = []

    def interval_ms(self):
        ms = min(MAX_INTERIM_MS, max(self.floor, self.last_ms * INTERIM_DUTY_FACTOR))
        if self.last_ms > self.budget:
            ms = min(MAX_INTERIM_MS, ms * 2)
        return int(round(ms))

    def ready(self, now):
        if now < self.paused_until:
            return False
        # 先四捨五入到 0.1 ms：避免 0.5 秒的間隔被浮點誤差算成 499.9999
        return self.last_start is None or round((now - self.last_start) * 1000, 1) >= self.interval_ms()

    def fresh(self, utt, samples):
        return utt != self.last_utt or samples - self.last_samples >= int(MIN_INTERIM_NEW_MS * SAMPLE_RATE / 1000)

    def done(self, start, end, utt=None, samples=0):
        self.last_start = start
        self.last_ms = (end - start) * 1000
        self.busy = (start, end)
        self.last_utt = utt
        self.last_samples = samples
        if self.last_ms <= self.budget:
            self.over = 0
            return None
        self.over += 1
        if self.over < INTERIM_OVER_PAUSE:
            return None
        self.over = 0
        self.paused_until = end + INTERIM_PAUSE_MS / 1000
        return 'pause'

    def waited_ms(self, rx):
        if self.busy is None or not isinstance(rx, (int, float)):
            return 0
        start, end = self.busy
        if rx >= end:
            return 0
        return int(round((end - max(rx, start)) * 1000))

    def note_final(self, waited):
        self.waited = (self.waited + [waited])[-WAITED_WINDOW:]
        if self.floor < RAISED_MIN_INTERIM_MS and sum(1 for w in self.waited if w > WAITED_SLOW_MS) > WAITED_MAX_SLOW:
            self.floor = RAISED_MIN_INTERIM_MS
            return True
        return False


class Piece(tuple):
    """切好的一段：照舊可以 `for audio, seq in pieces` 解包；另帶 utt（語段編號）、first_at／last_at
    （這段第一個／最後一個語音樣本所在那一塊音訊的 sentAt；音訊沒帶 sentAt 時是 None）、
    span（這段音訊在輸入塊裡的位置 {startSeq, startMs, endSeq, endMs}，見 Segmenter._span；算不出是 None）。"""

    def __new__(cls, audio, seq, utt=None, first_at=None, last_at=None, span=None):
        t = tuple.__new__(cls, (audio, seq))
        t.utt = utt
        t.first_at = first_at
        t.last_at = last_at
        t.span = span
        return t


class Segmenter:
    """一個會話的滾動緩衝＋Silero VAD 切句。push() 回傳切好的 [Piece(audio, seq)]（可解包成 (audio, seq)）。
    語段編號（utt，暫定字幕用）：一個 Segmenter 物件（＝一個 worker 行程）內單調遞增；正在累積的語段持有 self.utt，
    送出一段（_emit）或清掉緩衝（clear：換會話、落後丟舊、VAD 例外）都換下一個號碼——被清掉的進行中語段那個號碼作廢、不重用。
    短段合併等待中（hold）不換號：合併後的定稿和先前的暫定同號。peek_interim() 不消耗緩衝，看進行中的語段能不能做暫定。
    短段合併：不到 SHORT_S 秒的段，若和下一段（真實）間隔不到 MERGE_GAP_S 秒就併進下一段一起轉；
    確定沒有下一段（後面靜音已滿 MERGE_GAP_S）就單獨送；音訊停了（暫停）時 flush_stale() 最晚 HOLD_MAX_S 秒後單獨送。
    最短語音（min_speech_duration）與前後留白（speech_pad）不交給 Silero，自己在未加留白的語音邊界上做：
      Silero 只靠靜音（≥ min_silence）結束一段，所以和前一段（同一次 VAD 的前一段，或上一個送出的段）的未加留白
      間隔不到 min_silence 的語音＝到上限才被切開的接續（例如一句最後的一個短字），不論多短都保留；
      其他不到 min_speech 的才當雜訊丟掉。留白照 Silero 的規則加（間隔不到兩倍留白就各分一半）。
    Silero 到上限硬切時，切點可能已經落在句尾後的靜音裡（還沒滿 98 ms 停頓就到上限）：這種段的語音結尾往前
    算 CAP_SLACK_MS 再判斷接續，免得句尾後的孤立雜訊被當成接續送去辨識。
    逐塊記錄（self.marks）：每一塊音訊在緩衝裡的起點、送出時間與序號。暫定字幕的送出時間與一般影片的位置（span、
    base_pos）都從這一份算。一般影片（plans/imt-lite-vod-speech.md）另有：seg_id＝目前緩衝屬於腳本的第幾段（換段先
    flush_all）；flush_all() 把進行中的語音切成一段並清空緩衝；base_pos()＝緩衝裡最早還留著的位置（之前的音訊都已切出或丟掉）。"""

    def __init__(self, np, get_speech_timestamps, vad_options):
        self.np = np
        self.vad = get_speech_timestamps
        ms = lambda k: getattr(vad_options, k, 0) or 0
        self.pad = int(SAMPLE_RATE * ms('speech_pad_ms') / 1000)
        self.min_speech = SAMPLE_RATE * ms('min_speech_duration_ms') / 1000
        self.min_sil = SAMPLE_RATE * ms('min_silence_duration_ms') / 1000
        self.slack = int(SAMPLE_RATE * CAP_SLACK_MS / 1000)
        # 交給 Silero 的參數：不濾短、不加留白；上限扣掉兩邊留白（Silero 本來就這樣算段長上限）
        raw = dict(min_speech_duration_ms=0, speech_pad_ms=0,
                   max_speech_duration_s=getattr(vad_options, 'max_speech_duration_s', MAX_UTTERANCE_S) - 2 * ms('speech_pad_ms') / 1000)
        try:
            import dataclasses
            self.opts_raw = dataclasses.replace(vad_options, **raw) if dataclasses.is_dataclass(vad_options) else vad_options._replace(**raw)
        except Exception:
            self.opts_raw = vad_options
        # 暫定字幕看「尾端還在不在講」用的參數：同上，但靜音門檻改成 INTERIM_TAIL_SILENCE_MS（尾端靜音這麼久，最後一段就算結束）
        try:
            tail = dict(raw, min_silence_duration_ms=INTERIM_TAIL_SILENCE_MS)
            self.opts_tail = dataclasses.replace(vad_options, **tail) if dataclasses.is_dataclass(vad_options) else vad_options._replace(**tail)
        except Exception:
            self.opts_tail = self.opts_raw
        self.tail_sil = int(SAMPLE_RATE * INTERIM_TAIL_SILENCE_MS / 1000)
        self.utt_seq = 0
        self.utt = self._next_utt()
        self.marks = []          # [(buf 座標, sentAt, seq)]：每一塊音訊在緩衝裡的起點、送出時間與序號（第一個可為負＝涵蓋緩衝開頭）
        self.seg_id = None       # 一般影片：目前緩衝屬於腳本的第幾段（音訊帶 seg 才有；None＝沒帶）
        self.last_seq = None     # 最後一塊音訊的序號（flush_all 切出的段以它當觸發塊）
        self.end_pos = None      # 最後一塊音訊的結尾位置 (seq, ms)：緩衝空了時的 base_pos
        # Silero 的段長上限（未加留白；同 get_speech_timestamps 的 max_speech_samples）
        self.cap_raw = int(SAMPLE_RATE * raw['max_speech_duration_s']) - 512
        self.session = None
        self.buf = np.zeros(0, dtype=np.float32)
        self.hold_since = None   # 正在等「下一段」的短段從何時開始等（下一段已開始講時為 None，不逾時）
        self.hold_end = 0        # 等待中的短段在 buf 裡的結尾（buf 已裁到短段開頭）
        self.hold_raw = 0        # 等待中的短段未加留白的結尾
        self.hold_seq = None
        self.last_end = None     # 上一個送出的段未加留白的語音結尾（buf 座標；可為負）

    def _next_utt(self):
        self.utt_seq += 1
        return self.utt_seq

    def clear(self, session=None):
        self.session = session
        self.buf = self.np.zeros(0, dtype=self.np.float32)
        self.hold_since = None
        self.last_end = None
        self.marks = []
        self.seg_id = None
        self.last_seq = None
        self.end_pos = None
        self.utt = self._next_utt()   # 進行中的語段（若有）作廢：之後的音訊算新的一段

    def _drop(self, k):
        self.buf = self.buf[k:]
        if self.last_end is not None:
            self.last_end -= k
        if self.marks:
            m = [(o - k, t, q) for o, t, q in self.marks]
            i = 0
            while i + 1 < len(m) and m[i + 1][0] <= 0:   # 只留最後一個起點 ≤ 0 的（它涵蓋新的緩衝開頭）
                i += 1
            self.marks = m[i:]

    def _mark_of(self, i):
        """緩衝第 i 個樣本所在那一塊的紀錄 (起點, sentAt, seq)；不知道 → None。"""
        hit = None
        for mk in self.marks:
            if mk[0] > i:
                break
            hit = mk
        return hit

    def _sent_at(self, i):
        """緩衝第 i 個樣本所在那一塊音訊的 sentAt（不知道 → None）。"""
        mk = self._mark_of(i)
        return mk[1] if mk else None

    def _pos(self, i, end=False):
        """緩衝座標 i 在輸入塊裡的位置 (seq, 塊內毫秒，無條件捨去)。end＝i 是結尾（不含）：以第 i-1 個樣本所在的塊為準，
        毫秒可以等於那一塊的長度。樣本數是精確的，所以位置也是精確的（只有捨去到毫秒）。不知道 → None。"""
        mk = self._mark_of(i - 1 if end else i)
        if mk is None or not isinstance(mk[2], int):
            return None
        return (mk[2], (i - mk[0]) * 1000 // SAMPLE_RATE)

    def _span(self, a, b):
        """緩衝 [a, b) 這段音訊的位置：{startSeq, startMs}＝第一個樣本、{endSeq, endMs}＝結尾（最後一個樣本所在的塊）。"""
        s, e = self._pos(a), self._pos(b, end=True)
        if s is None or e is None:
            return None
        return {'startSeq': s[0], 'startMs': s[1], 'endSeq': e[0], 'endMs': e[1]}

    def base_pos(self):
        """緩衝裡最早還留著的位置 (seq, ms)：在它之前的音訊都已經切成段送出（或當靜音丟掉）。緩衝空了＝最後一塊的結尾。"""
        if len(self.buf):
            return self._pos(0)
        return self.end_pos

    def _emit(self, out, a, b, raw_end, seq):
        # 語段的第一個語音樣本≈開頭留白之後（a＋pad）；最後一個＝未加留白的結尾前一個樣本
        first = self._sent_at(max(a, min(a + self.pad, b - 1)))
        last = self._sent_at(max(a, min(int(raw_end), b) - 1))
        out.append(Piece(self.buf[a:b], seq, self.utt, first, last, self._span(a, b)))
        self.utt = self._next_utt()
        self.last_end = raw_end
        self._drop(b)

    def flush_all(self):
        """一般影片的切斷（暫停、影片結束、換段）：緩衝裡有語音 → 「第一個語音片段開頭到緩衝結尾」當成一段送出（用掉一個
        語段編號）；沒有語音 → 只清空（進行中的語段號碼作廢）。之後緩衝是空的；會話、地板、seg_id 由呼叫端決定。回 [Piece]。"""
        out = []
        n = len(self.buf)
        spans = self._spans() if n >= 512 else []
        if spans:
            self.hold_since = None
            self._emit(out, spans[0]['start'], n, min(spans[-1]['re'], n), self.last_seq)
        session, seg_id, last_seq, end_pos = self.session, self.seg_id, self.last_seq, self.end_pos
        if out:
            utt = self.utt
            self.clear(session)
            self.utt_seq -= 1     # clear 會再換一個號碼；_emit 已經換過了，不要再多用一號
            self.utt = utt
        else:
            self.clear(session)
        self.seg_id, self.last_seq, self.end_pos = seg_id, last_seq, end_pos
        return out

    def peek_interim(self):
        """進行中的語段能做暫定 → {'audio'（緩衝的複本）, 'utt', 'firstSentAt', 'lastSentAt', 'samples'}；否則 None。不改任何狀態。
        做的條件（都是看緩衝的狀態）：有語音；最後一段語音到緩衝結尾都還在講（以 INTERIM_TAIL_SILENCE_MS 的靜音門檻跑 VAD，
        尾端已經靜音＝這句很可能馬上要定稿 → 不做）；語音（未加留白）合計至少 MIN_INTERIM_SPEECH_MS。
        push() 之後緩衝的開頭就是進行中語段的開頭（含前置留白；短段合併等待中則從短段開頭），所以送整個緩衝。"""
        n = len(self.buf)
        if n < 512:
            return None
        spans = self.vad(self.buf, self.opts_tail)
        if not spans:
            return None
        if n - int(spans[-1]['end']) >= self.tail_sil:
            return None
        speech = sum(int(s['end']) - int(s['start']) for s in spans)
        if speech < SAMPLE_RATE * MIN_INTERIM_SPEECH_MS / 1000:
            return None
        start = self._pos(0)
        return {'audio': self.buf.copy(), 'utt': self.utt, 'samples': n,
                'firstSentAt': self._sent_at(min(int(spans[0]['start']), n - 1)), 'lastSentAt': self._sent_at(n - 1),
                'startSeq': start[0] if start else None}

    def _spans(self):
        """VAD → [{start, end（加了留白）, rs, re（未加留白）, last（判斷接續用的語音結尾）, joined（與前一段是接續）}]。"""
        n = len(self.buf)
        kept, prev = [], self.last_end
        for s in self.vad(self.buf, self.opts_raw):
            rs, re_ = int(s['start']), int(s['end'])
            joined = prev is not None and rs - prev < self.min_sil
            if joined or re_ - rs > self.min_speech:
                # 段長超過 cap_raw＝硬切（切在上限那一窗）；切在較早停頓（prev_end）的段比 cap_raw 短，結尾就是真的句尾
                last = re_ - self.slack if re_ < n and re_ - rs > self.cap_raw else re_
                kept.append({'rs': rs, 're': re_, 'last': last, 'joined': joined})
                prev = last
        p = self.pad
        for i, s in enumerate(kept):   # 留白：同 faster_whisper.vad.get_speech_timestamps
            if i == 0:
                s['start'] = max(0, s['rs'] - p)
            if i < len(kept) - 1:
                nx = kept[i + 1]
                gap = nx['rs'] - s['re']
                if gap < 2 * p:
                    s['end'] = s['re'] + gap // 2
                    nx['start'] = max(0, nx['rs'] - gap // 2)
                else:
                    s['end'] = min(n, s['re'] + p)
                    nx['start'] = max(0, nx['rs'] - p)
            else:
                s['end'] = min(n, s['re'] + p)
        return kept

    def flush_stale(self, now):
        """音訊停了太久時，把等待中的短段單獨送出。"""
        if self.hold_since is None or now - self.hold_since < HOLD_MAX_S:
            return []
        self.hold_since = None
        if not self.hold_end:
            return []
        out = []
        self._emit(out, 0, self.hold_end, self.hold_raw, self.hold_seq)
        return out

    def push(self, audio, seq, now=None, sent_at=None):
        np = self.np
        if now is None:
            now = time.time()
        self.marks.append((len(self.buf), sent_at if isinstance(sent_at, (int, float)) and not isinstance(sent_at, bool) else None,
                           seq if isinstance(seq, int) and not isinstance(seq, bool) else None))
        self.last_seq = seq
        self.end_pos = (seq, len(audio) * 1000 // SAMPLE_RATE) if isinstance(seq, int) else None
        self.buf = np.concatenate([self.buf, audio])
        out = []
        max_utt = int(MAX_UTTERANCE_S * SAMPLE_RATE)
        short = int(SHORT_S * SAMPLE_RATE)
        merge_gap = int(MERGE_GAP_S * SAMPLE_RATE)
        while len(self.buf) >= 512:
            n = len(self.buf)
            spans = self._spans()
            if not spans:
                self.hold_since = None
                if n > PREROLL_SAMPLES:
                    self._drop(n - PREROLL_SAMPLES)
                break
            s0 = spans[0]
            nxt = spans[1] if len(spans) > 1 else None
            start, end = s0['start'], s0['end']
            if end < n and end - start < short:   # 結束了但很短：看能不能併進下一段
                nend = nxt['end'] if nxt is not None else 0
                if nxt is not None and nxt['start'] - end + 2 * self.pad < merge_gap and (
                        (nend < n and nend - start <= max_utt) or (nend >= n and n - start < max_utt)):
                    self.hold_since = None
                    if nend < n:                  # 下一段也結束了、合起來不超過上限：一起送
                        self._emit(out, start, nend, nxt['last'], seq)
                        continue
                    self._drop(start)             # 下一段正在講：等它講完（不逾時）
                    break
                if nxt is None and n - end + self.pad < merge_gap and (
                        self.hold_since is None or now - self.hold_since < HOLD_MAX_S):
                    if self.hold_since is None:   # 還不確定有沒有下一段：先等
                        self.hold_since = now
                    self._drop(start)
                    self.hold_end = end - start
                    self.hold_raw = s0['last'] - start
                    self.hold_seq = seq
                    break
                # 間隔太大／合起來會超過單段上限（在兩段之間切開，不硬切句尾）／確定沒有下一段／等太久：單獨送
                self.hold_since = None
                self._emit(out, start, end, s0['last'], seq)
                continue
            if end < n:                       # 後面已接到足夠的靜音（或因長度上限被切開）：這段結束了
                self.hold_since = None
                if (nxt is not None and nxt['joined'] and nxt['end'] < n and nxt['end'] - nxt['start'] < short
                        and nxt['end'] - start <= max_utt):
                    self._emit(out, start, nxt['end'], nxt['last'], seq)   # 到上限切開、只剩一小截：併回同一段
                    continue
                self._emit(out, start, end, s0['last'], seq)
                continue
            if n - start >= max_utt:          # 還在講但已經太長：先切 MAX_UTTERANCE_S 秒（切點＝語音中間）
                self._emit(out, start, start + max_utt, start + max_utt - self.slack, seq)
                continue
            if start > 0:
                self._drop(start)             # 丟掉語音前的靜音（start 已含前置留白）
            break
        if len(self.buf) > MAX_BUFFER_SAMPLES:
            self._drop(len(self.buf) - MAX_BUFFER_SAMPLES)
        return out


def main():
    try:
        sys.stdin.reconfigure(encoding='utf-8')
        sys.stdout.reconfigure(encoding='utf-8', newline='\n')
    except Exception:
        pass
    global _proto
    _proto = sys.stdout
    sys.stdout = sys.stderr  # 第三方套件的 print 不准混進協定

    args = parse_args(sys.argv[1:])
    model_name = args['model']
    haas = args['engine'] == 'haas'   # 辨識引擎（見檔頭）；沒帶 --engine＝whisper，以下每一步都和以前一樣
    emit({'type': 'status', 'state': 'loading', 'model': model_name})
    if haas:
        # 位址與模型名先驗（不相信呼叫端）：不合格就結束，連相依套件都還沒載入、一個請求都不會送
        try:
            haas_url = validate_haas_url(args['haas_url'])
            haas_model = validate_haas_model(args['haas_model'])
        except ValueError:
            haas_fatal('HAAS_UNAVAILABLE', 'config')
    elif args['engine'] != 'whisper':
        fatal('WHISPER_LOAD_FAILED', ValueError('不支援的辨識引擎'))
    elif model_name not in MODELS:
        fatal('WHISPER_LOAD_FAILED', ValueError('不支援的模型'))

    os.environ['HF_HUB_OFFLINE'] = '1'
    os.environ['HF_HUB_DISABLE_TELEMETRY'] = '1'
    if not haas:
        register_cuda_dlls()
    try:
        import numpy as np
        if not haas:   # Haas 模式不載入 Whisper（不佔顯示卡記憶體）；切句用的 Silero VAD 照用同一個 venv
            from faster_whisper import WhisperModel
            from faster_whisper.utils import download_model
        from faster_whisper.vad import VadOptions, get_speech_timestamps
    except Exception as e:
        fatal('WHISPER_DEPS_MISSING', e)

    t0 = time.time()
    if not haas:
        try:
            model_path = resolve_model_path(model_name, args.get('model_dir'), download_model)
        except Exception as e:
            fatal('WHISPER_MODEL_MISSING', e)

    vad_options = VadOptions(**vad_kwargs())
    try:
        get_speech_timestamps(np.zeros(SAMPLE_RATE, dtype=np.float32), vad_options)  # 載入 Silero（需要 onnxruntime）
    except Exception as e:
        fatal('WHISPER_DEPS_MISSING', e)

    dumper = make_dumper()
    if dumper:
        warn('開發用開關已開：切好的段落會存檔（' + DUMP_ENV + '）')
    if haas:
        # 啟動檢查失敗一律是 Haas 自己的 fatal（HaasEngine.load 內已分類；這裡接住其餘意外，不讓它變成 WHISPER_LOAD_FAILED）
        try:
            engine = HaasEngine(np, haas_url, haas_model)
            engine.load()
        except Exception as e:
            haas_fatal('HAAS_UNAVAILABLE', 'load', e)
    else:
        engine = Engine(np, WhisperModel, model_path)
        try:
            engine.load(args['device'])
        except Exception as e:
            fatal('WHISPER_LOAD_FAILED', e)
    emit({'type': 'ready', 'device': engine.device, 'computeType': engine.compute,
          'loadMs': int((time.time() - t0) * 1000)})

    inbox = queue.Queue()
    floor = {'session': -1}   # session ≤ 這個值的音訊一律丟掉（reset 一到就生效，不必排隊）
    floor_lock = threading.Lock()

    def reader():
        try:
            for raw in sys.stdin:
                line = raw.strip()
                if not line:
                    continue
                try:
                    msg = json.loads(line)
                except Exception:
                    continue
                if not isinstance(msg, dict):
                    continue
                if msg.get('type') == 'reset' and isinstance(msg.get('session'), int):
                    with floor_lock:
                        floor['session'] = max(floor['session'], msg['session'])
                if msg.get('type') == 'audio':
                    msg['_rx'] = time.time()   # 讀進來的時間：切出的定稿等了暫定推論多久（waitedMs）由此算
                inbox.put(msg)
        finally:
            inbox.put({'type': 'eof'})

    threading.Thread(target=reader, daemon=True).start()

    def stale(session):
        with floor_lock:
            return session <= floor['session']

    seg = Segmenter(np, get_speech_timestamps, vad_options)
    run_loop(inbox, engine, seg, stale, dumper)
    sys.exit(0)


def run_loop(inbox, engine, seg, stale, dumper=None, clock=time.time):
    """main() 載入完、發 ready 之後的主迴圈（拆出來讓測試能用假時鐘、假收件匣、假引擎跑同一段程式）。
    inbox：get(timeout)／empty()；reader 在每則音訊訊息蓋上 '_rx'（讀進來的時間，算 waitedMs 用）。
    stale(session)：這個會話已被 reset。clock：秒（time.time）。收到 eof／shutdown 就回來。"""
    np = seg.np
    lagging = False
    cur_lang = None   # 這個會話最近一塊音訊帶的 language（None＝自動偵測）
    cur_langs = []    # 這個會話最近一塊音訊帶的 languages（[]＝不限定）
    cur_interim = False   # 這個會話最近一塊音訊有沒有帶 interim:true（要不要做暫定）
    cur_vod = False   # 這個會話最近一塊音訊有沒有帶 vod:true（一般影片：不丟舊、回報 settled）
    cur_hant = False  # 這個會話最近一塊音訊有沒有帶 hant:true（目標繁中：zh 而含簡體字的段重轉一次）
    cur_rx = None     # 正在處理的那塊音訊讀進來的時間（它切出的定稿算 waitedMs；等待中短段逾時送出的段是 None）
    pacer = InterimPacer(getattr(engine, 'name', 'whisper'))
    attempts = 0

    def transcribe_pieces(session, pieces, language, languages):
        waited = pacer.waited_ms(cur_rx)
        for p in pieces:
            piece, piece_seq = p
            if stale(session):
                break
            utt = getattr(p, 'utt', None)
            span = getattr(p, 'span', None)
            at = {'span': span} if span else {}
            emit({'type': 'transcribing', 'session': session, 'seq': piece_seq, **at})
            try:
                r = transcribe_segment(engine, piece, language, languages, hant=cur_hant)
            except Exception as e:
                warn('轉文字失敗：' + type(e).__name__)
                emit({'type': 'error', 'session': session, 'seq': piece_seq, 'code': 'WHISPER_TRANSCRIBE_ERROR', 'uttId': utt, **at})
                continue
            extra = {'uttId': utt, 'waitedMs': waited}
            for k, v in (('firstSentAt', getattr(p, 'first_at', None)), ('lastSentAt', getattr(p, 'last_at', None))):
                if v is not None:
                    extra[k] = v
            emit({'type': 'result', 'session': session, 'seq': piece_seq, **r,
                  'audioMs': int(len(piece) * 1000 / SAMPLE_RATE), 'device': engine.device, **extra, **at})
            if dumper:
                dumper.save(piece, session, piece_seq, r)
            if pacer.note_final(waited):
                warn('定稿常被暫定辨識拖慢：暫定間隔下限提高到 %d ms' % RAISED_MIN_INTERIM_MS)
                emit({'type': 'interim-backoff', 'reason': 'waited', 'minIntervalMs': RAISED_MIN_INTERIM_MS})

    def try_interim(session, seq):
        """暫定辨識一次（呼叫前已確認：沒有切出定稿、收件匣是空的、會話要暫定、不是 CPU）。"""
        nonlocal attempts
        start = clock()
        if not pacer.ready(start) or not pacer.fresh(seg.utt, len(seg.buf)):
            return
        try:
            peek = seg.peek_interim()
        except Exception as e:
            warn('暫定 VAD 失敗：' + type(e).__name__)
            return
        if peek is None:
            return
        attempts += 1
        n = attempts
        ok = False
        emit({'type': 'transcribing', 'session': session, 'seq': seq, 'interim': True, 'attempt': n})
        try:
            r = transcribe_interim(engine, peek['audio'], cur_lang, clock, hant=cur_hant)
            if r['text'] and not stale(session):
                msg = {'type': 'interim', 'session': session, 'seq': seq, 'attempt': n, 'uttId': peek['utt'],
                       'text': r['text'], 'language': r['language'], 'audioMs': int(peek['samples'] * 1000 / SAMPLE_RATE),
                       'whisperMs': r['whisperMs'], 'device': engine.device}
                for k in ('firstSentAt', 'lastSentAt', 'startSeq'):
                    if peek.get(k) is not None:
                        msg[k] = peek[k]
                if r.get('engine'):
                    msg['engine'] = r['engine']
                if r.get('hantRetry'):
                    msg['hantRetry'] = r['hantRetry']
                emit(msg)
                ok = True
        except Exception as e:
            warn('暫定辨識失敗：' + type(e).__name__)
        finally:
            if pacer.done(start, clock(), peek['utt'], peek['samples']) == 'pause':
                warn('暫定辨識連續超過耗時預算：暫停 %d ms' % INTERIM_PAUSE_MS)
                emit({'type': 'interim-backoff', 'reason': 'budget', 'pauseMs': INTERIM_PAUSE_MS})
            emit({'type': 'interim-done', 'session': session, 'attempt': n, 'ok': ok})

    def report_settled(session):
        """一般影片：這個位置之前的音訊都已經切出（結果已在上面送出）或當靜音丟掉 → settled（直播不發）。"""
        if not cur_vod or stale(session):
            return
        pos = seg.base_pos()
        if pos is not None:
            emit({'type': 'settled', 'session': session, 'pos': {'seq': pos[0], 'ms': pos[1]}})

    while True:
        try:
            msg = inbox.get(timeout=0.25)
        except queue.Empty:
            # 音訊停了：等待中的短段最晚 HOLD_MAX_S 秒後單獨送
            cur_rx = None
            if seg.session is not None and not stale(seg.session):
                pieces = seg.flush_stale(clock())
                transcribe_pieces(seg.session, pieces, cur_lang, cur_langs)
                if pieces:
                    report_settled(seg.session)
            continue
        kind = msg.get('type')
        if kind in ('eof', 'shutdown'):
            break
        if kind == 'reset':
            if seg.session is not None and stale(seg.session):
                seg.clear()
            continue
        if kind == 'flush':
            # 一般影片的切斷（暫停、影片結束）：只在「目前緩衝屬於這個會話的這一段」時切；已經換段、會話不同就什麼都不做
            fs, fseg = msg.get('session'), msg.get('seg')
            if (isinstance(fs, int) and isinstance(fseg, int) and fs == seg.session and seg.seg_id == fseg
                    and not stale(fs)):
                cur_rx = None
                transcribe_pieces(fs, seg.flush_all(), cur_lang, cur_langs)
                report_settled(fs)
            continue
        if kind != 'audio':
            continue
        session, seq = msg.get('session'), msg.get('seq')
        if not isinstance(session, int) or not isinstance(seq, int):
            continue
        if stale(session):
            emit({'type': 'ack', 'session': session, 'seq': seq})
            continue
        try:
            raw = base64.b64decode(msg.get('pcmBase64') or '', validate=True)
        except Exception:
            raw = b''
        if len(raw) == 0 or len(raw) % 2 or len(raw) > MAX_BLOCK_BYTES:
            emit({'type': 'ack', 'session': session, 'seq': seq})
            continue
        if seg.session != session:
            seg.clear(session)
            lagging = False
        lang = msg.get('language')
        cur_lang = lang if isinstance(lang, str) and LANG_RE.match(lang) else None
        cur_langs = parse_languages(msg.get('languages'))
        cur_interim = msg.get('interim') is True
        cur_vod = msg.get('vod') is True
        cur_hant = msg.get('hant') is True
        cur_rx = msg.get('_rx')
        sent_at = msg.get('sentAt')
        new_seg = msg.get('seg')
        new_seg = new_seg if isinstance(new_seg, int) and not isinstance(new_seg, bool) and new_seg >= 0 else None
        if new_seg is not None and seg.seg_id is not None and new_seg != seg.seg_id:
            # 一般影片換段（跳轉、恢復播放）：先把上一段進行中的語音切掉，兩段的音訊不會接成一句（不管切斷指令有沒有先到）
            transcribe_pieces(session, seg.flush_all(), cur_lang, cur_langs)
        if new_seg is not None:
            seg.seg_id = new_seg
        if not cur_vod and isinstance(sent_at, (int, float)) and clock() * 1000 - sent_at > LAG_DROP_MS:
            # （一般影片不丟舊：使用者可以暫停讓它追上，丟掉的段落回看時會是空白；上限由 Node 端的未確認音訊上限把關）
            # 落後丟舊：太舊的音訊直接丟，緩衝也清掉（接不起來了）
            emit({'type': 'dropped', 'session': session, 'seq': seq, 'ms': len(raw) // 2 * 1000 // SAMPLE_RATE})
            if not lagging:
                seg.clear(session)
                lagging = True
            emit({'type': 'ack', 'session': session, 'seq': seq})
            continue
        lagging = False
        audio = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
        try:
            pieces = seg.push(audio, seq, now=clock(), sent_at=sent_at)
        except Exception as e:
            warn('VAD 失敗：' + short_reason(e))
            seg.clear(session)
            pieces = []
        emit({'type': 'ack', 'session': session, 'seq': seq})
        transcribe_pieces(session, pieces, cur_lang, cur_langs)
        report_settled(session)
        # 暫定（定稿優先）：這一塊沒切出定稿、後面沒有排隊的訊息、會話要暫定、不是 CPU（CPU 推論太慢，會直接拖垮定稿）
        if not pieces and cur_interim and getattr(engine, 'device', None) != 'cpu' and inbox.empty() and not stale(session):
            try_interim(session, seq)

if __name__ == '__main__':
    main()
