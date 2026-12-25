# -*- coding: utf-8 -*-
"""漫畫本機翻譯 worker：哪些塊不翻（只用標準庫）。條漫的兩處不同（strip、korean）見 plans/yakuru-webtoon.md。

職責：讀完字之後，就地替每塊寫 block['skip']：None＝要翻；其餘是不翻的原因（不擦不寫、原樣留著）。
介面：classify(blocks, W, H, reader=None, strip=None, korean=False, talk_font=None) -> None。吃 block 的 'src'（沒有當空字串）、'hitLimit'、'kind'、'bubble'、'font'、'box'、
      'conf'（沒有就不套擬聲 ⓓ 與「沒有字」㋐㋒）、'score'（找字分數；沒有就不套「沒有字」㋐㋑）、'parts'（算面積；沒有用 box）。
      reader＝實際用的讀字器（'paddle'｜'manga-ocr'）；沒給就不套「沒有字」㋐（那條的信心門檻分讀字器）。
      strip＝條漫（高過寬的 2 倍，只有一段的也算）的段高，一般頁＝None。條漫的「頁面」不是一頁：上下緣的帶子照寬度的比例算，字級中位數只看上下各一個段高內的塊。
      korean＝這張圖是韓文（is_korean_page）：韓文算有字，含韓文的塊不套下面 sfx 的 ⓐ～ⓔ，信心低的塊不翻（unread）。
      另一個原因 edge（字碰到圖的上下緣）要看圖，由 worker 在這之後標。
規則（計畫 plans/yakuru-manga-local.md 第 2 節「分類」；**第一版、P3-6 看 40 頁實際效果再調**，門檻都在下面的常數）：
  依序判，先中先算：
  - empty  ：讀出空字串、或去掉標點空白後沒有字（只有「……」「！？」這類符號的塊也算）；
             或有字、但假名、漢字、英文字母、數字一個都沒有（把花紋、頁緣細條讀成藏文之類）。
  - runaway：生成到上限（hitLimit），或同一小段重複太多次（見 RUN_*；整段都是同一個字的，只在連續 ≥8 次而且整串 ≥20 字時算）；
             或讀字器在沒有字的地方自己編的：整串就是英文打字範例句或固定的回絕句（is_canned），或框外、信心很低的一長串拉丁字母（is_gibberish）。
  - pageno ：框外、只有數字（≤4 位）、整塊在頁面外緣 8% 內。
  - margin ：框外、字級 < 頁面字級中位數 × 0.6、整塊在頁面外緣 5% 內。
  - sfx    ：框外，或標成框內字卻沒對到對話框（bubble 是 None：多半是炸開的小框裡的擬聲），下面任一條（使用者拍板：擬聲詞不翻）：
             ⓐ 全是假名（含長音、促音、濁點、驚嘆問號）、字數 ≤8，而且（字級 ≥ 頁面對話字級中位數 × 1.5，或同一個假名連續 ≥3 個）；
             ⓑ 短的（手寫小擬聲「スタ」「スッ」字級不大，ⓐ 擋不到）：全是片假名、去掉符號後 ≤3 個字、而且字級和對話差很多
                （≥ 1.2 倍或 ≤ 0.91 倍）；或促音結尾：全是片假名 ≤4 個字（ガシャッ），有平假名的只算 ≤2 個字（はっ、すっ）；
             ⓒ 全是假名、去掉符號後整串是同一個單位重複：1 個假名重複 ≥3 次（ゴゴゴ），2～3 個假名重複 ≥2 次且整串 ≥4 個假名
                （スタスタ、そわそわ、ドキドキ）；常見應答詞與疊字副詞（はいはい、そろそろ…，見 SFX_REPLIES）放行。
             ⓓ 大字而且讀不準（手寫擬聲「コホン」被讀成「山はい」、「カッ」讀成「中心」，看字面擋不到）：字級 ≥ 對話字級中位數 × 1.5、
                去掉符號後 ≤4 個字、信心 < 0.6、沒有刪節號，全中才算。各門檻替哪個狀態代打、怎麼量的見 SFX_UNSURE_*。
             ⓔ 整串就是固定詞表裡的擬聲（SFX_WORDS、SFX_WORDS_FREE）。真的在對話框裡的字只套這條，而且只用 SFX_WORDS。
             整串就是常見台詞的（TALK_WORDS：だから、なんで…）ⓐⓑⓒⓔ 都不擋；ⓓ 讀不準的照擋，放行了會翻成怪字。
             韓文圖另有一條：框外、整塊只有一兩個韓文音節或完全沒有韓文（is_odd_korean），翻了多半是怪字，也算 sfx；
             同時讀出假名或信心 < UNREAD_CONF 的算 unread；例外：沒有韓文的塊照舊套 ⓐ～ⓔ，先被那幾條擋下又沒有假名的仍是 sfx。
             ⓑⓒ 是 Fix3 依複核收窄的版本（舊版誤擋框外的「パパ」「コーヒー」「テスト」「はいはい」…）；
             和對話字級差很多的 3 字以內片假名（例如大字的「アリス」）仍會擋。
  - empty（框外、上面都沒中）：有讀出字，但那裡其實沒有字——找字把樹幹、花蕊、書背筆畫、效果線當成字，讀字器硬讀出句子。
             下面任一條（見 is_no_text）：
             ㋐ 找字分數 < 0.4，而且讀字器也沒把握（信心門檻分讀字器：paddle 0.4、manga-ocr 0.6）、沒有刪節號；
             ㋑ 找字分數 < 0.4，而且讀出的字照量到的字級要用掉框面積的 4 倍以上（字塞不進去）。讀字器對花紋吐例句時信心不低
                （0.70～0.93），㋐ 擋不到；
             ㋒ 字級 < 頁面對話字級中位數 × 0.6、框的短邊也小，而且信心 < 0.6、沒有刪節號：畫面裡的裝飾小字（書背、雜誌封面），本來就讀不出。
             放在最後判、不重算字級中位數：頁碼、小註、擬聲的結果不因此改變。
  - unread ：有字但讀不出來，翻了會是怪字；和 edge 一樣要提示使用者。最後判，不影響字級中位數：
             韓文圖上要翻而信心 < UNREAD_CONF 的塊；韓文圖上讀出假名的塊（原本判成擬聲、「沒有字」的也改成這個，要提示）；
             或對話框裡讀出空字串，但找字有把握、框也裝得下字的（is_blank_talk）。
  對話框裡的字只會被空字串、只有符號、runaway、擬聲 ⓔ、unread 擋。沒對到對話框的也可能只是漏找了框，所以頁碼、小註、「沒有字」不套。
  日文的信心分數不單獨拿來擋（兩個讀字器尺度不同，試驗裡擋不乾淨還會誤擋；韓文只有 PaddleOCR-VL 讀得出來，分得開），
  只和別的條件一起用（ⓓ 字級、字數；㋐ 找字分數；㋒ 字級；亂碼 只看長串拉丁字母）。
  招牌、書名、手機畫面第一版不另判（讀得出就翻）。
  「頁面字級中位數」＝這頁沒被 empty／runaway 擋的塊的 font 中位數；「頁面對話字級中位數」＝其中有對到對話框的塊
  （沒有就用全部；沒對到的常是擬聲，算進去會把中位數帶偏）。
"""
import re
import statistics
import unicodedata

# 以下門檻：第一版、P3-6 再調
PAGENO_EDGE = 0.08        # 頁碼：整塊在頁面外緣 8% 內
PAGENO_DIGITS = 4         # 頁碼：最多 4 位數字
MARGIN_EDGE = 0.05        # 頁邊小註：整塊在頁面外緣 5% 內
MARGIN_FONT = 0.6         # 頁邊小註：字級 < 頁面字級中位數 × 0.6
SFX_MAX_CHARS = 8         # 擬聲：字數 ≤ 8
SFX_FONT = 1.5            # 擬聲：字級 ≥ 頁面對話字級中位數 × 1.5
SFX_REPEAT = 3            # 擬聲：同一個假名連續 ≥ 3 個
SFX_KATA_MAX = 3          # 擬聲 ⓑ：全片假名、去掉符號後 ≤ 3 個字（0＝這條關掉）……
SFX_KATA_BIG = 1.2        #   ……而且字級 ≥ 對話字級中位數 × 1.2
SFX_KATA_SMALL = 0.91     #   或 ≤ × 0.91（使用者定案 0.8；cw-kingyo-p07 手寫小字「スタ」量到 20／22＝0.909，
                          #   調到剛好涵蓋它；56 頁兩個讀字器都沒有因此多出誤擋）
SFX_TSU_MAX = 4           # 擬聲 ⓑ：全片假名、≤ 4 個字、促音 ッ 結尾（スッ、ザッ、ガシャッ；字級不限）
SFX_TSU_HIRA_MAX = 2      # 擬聲 ⓑ：有平假名時促音結尾只算 ≤ 2 個字（はっ、すっ）；3 個字以上多半是喊出來的話（だめっ、やめてっ）。
                          #   「えっ」「あっ」也是 2 個字，字面上和「はっ」分不出來，一樣會擋（使用者定案）
SFX_UNIT_MAX = 3          # 擬聲 ⓒ：1～3 個假名的單位（0＝這條關掉）
SFX_UNIT1_REPEAT = 3      # 擬聲 ⓒ：單位 1 個假名要重複 ≥ 3 次（ゴゴゴ；「パパ」「ああ」不算）
SFX_UNIT_REPEAT = 2       # 擬聲 ⓒ：單位 2～3 個假名重複 ≥ 2 次
SFX_UNIT_MIN_LEN = 4      #   而且整串 ≥ 4 個假名
# 擬聲 ⓒ 放行的常見應答詞與一般疊字副詞（平假名寫；片假名寫法轉成平假名再比）。「どんどん」本身也是擬聲（敲打聲），不放
SFX_REPLIES = frozenset(('はいはい', 'そうそう', 'うんうん', 'まあまあ', 'おいおい', 'ねえねえ', 'いやいや', 'ほらほら',
                         'よしよし', 'もしもし', 'どうどう',
                         'そろそろ', 'まだまだ', 'いよいよ', 'なかなか', 'いろいろ', 'わざわざ', 'たまたま', 'ますます',
                         'そもそも', 'ぼちぼち'))
# 擬聲 ⓓ：框外大字、短、讀字器自己沒把握。我們沒有「這塊是不是手寫擬聲」的狀態，用下面幾個數字代打。
#   門檻是用同一批 56 頁（兩個讀字器）定的，沒有另一批頁驗過。
#   字級 ≥ 對話字級中位數 × SFX_FONT（1.5）：代打「畫上去的大字，不是台詞」；沿用擬聲 ⓐ 的既有門檻，沒有另外調。
SFX_UNSURE_CONF = 0.6     # 信心 < 0.6（0＝這條關掉）：代打「讀字器自己沒把握、讀出來的多半不是原字」。樣本上擋到的最高 0.560，
                          #   最近的該翻塊 0.662（「第1話」，manga-ocr 讀成「第七話」）
SFX_UNSURE_MAX = 4        # 去掉符號後 ≤ 4 個字：代打「一個擬聲詞的長度」。上限 3 會漏掉擬聲，放到 8 會誤擋讀不準的標題與台詞
                          # 有刪節號的不算：代打「信心低是因為點的數量不確定，不是字讀錯」——manga-ocr 讀「くそ……」這類短句，
                          #   字讀對了信心也只有 0.33～0.53
# 擬聲 ⓔ：去掉符號、連續長音收成一個後「完全相同」才算，不看字級與信心。對話框裡也擋，所以只收絕不會是台詞的片假名寫法；
#   可能是人說的（ハッ、ダメッ、ハハハ、ギクッ、ペコリ）或另有意思的（ガチャ、クスリ）不收。ニャリ 是讀字器對小寫 ヤ 的寫法
SFX_WORDS = frozenset((
    'ハーッ', 'ヒュッ', 'ビュッ', 'シュッ', 'ニヤリ', 'ニャリ', 'ニヤッ', 'クスッ', 'チラッ', 'ビクッ', 'ピクッ', 'ゴクッ', 'ゴクリ',
    'ゴホッ', 'ゲホッ', 'コホン', 'バキッ', 'ボキッ', 'メキッ', 'ミシッ', 'ギシッ', 'ガシャッ', 'ガシャン', 'ガチャッ', 'ガチャン',
    'カチッ', 'カチャッ', 'ガタッ', 'ガタン', 'ガサッ', 'バサッ', 'ドサッ', 'ドスン', 'ドカッ', 'ボテッ', 'バタッ', 'バタン', 'パタッ', 'パタン',
    'バシッ', 'ビシッ', 'パシッ', 'ゴツン', 'ガツン', 'コツン', 'ポタッ', 'ブワッ', 'チリン'))
# 只在框外擋：平假名寫法，或嘴裡發出、放在對話框裡就可能是台詞的
SFX_WORDS_FREE = SFX_WORDS | frozenset(('はわわ', 'あわわ', 'ぐるん', 'にやり', 'ちりん'))
# 框外的大字、短字裡整串就是這些的是台詞（平假名寫；片假名寫法轉成平假名再比，結尾的長音不計）。
#   只收不會拿來當擬聲的；「えっ」「あっ」「はっ」照使用者定案仍算擬聲
TALK_WORDS = frozenset((
    'だから', 'だけど', 'だって', 'でも', 'それで', 'それに', 'そして', 'しかし', 'つまり', 'まさか', 'もちろん',
    'なに', 'なんで', 'なんだ', 'なんだと', 'なぜ', 'どうして', 'どうした', 'やだ', 'いや', 'いやだ', 'うそ', 'ほんと', 'ほんとに',
    'だめ', 'ばか', 'すごい', 'こわい', 'やめて', 'やめろ', 'まって', 'たすけて', 'やった', 'はい', 'いいえ',
    'そうか', 'そうだ', 'そうです', 'そうでしょうか', 'ちがう', 'わかった', 'ごめん', 'すみません', 'おねがい', 'ありがとう', 'おはよう',
    'やだっ', 'いやっ', 'うそっ', 'だめっ', 'ばかっ', 'やめてっ', 'まってっ', 'まさかっ'))
# 「沒有字」（框外；is_no_text）。毛病是在另外 30 頁新頁看到的，門檻值用 56 頁定（NOTEXT_TINY_SIDE 是看新頁誤擋才加的），再用 35 張別的圖驗。
NOTEXT_SCORE = 0.4        # 找字分數 < 0.4：代打「整頁看的時候沒認出是字，切塊放大才勉強有」。就是 detect.PAGE_THR，不是另外調的
NOTEXT_CONF = {'paddle': 0.4, 'manga-ocr': 0.6}   # ㋐ 信心門檻，分讀字器（沒列的讀字器不套）。56 頁裡找字分數 < 0.4 的框外塊：
                          #   paddle 沒有字的 ≤ 0.366、該翻的最低 0.423（「なんだあーっ」），餘裕很小；
                          #   manga-ocr 沒有字的 ≤ 0.596、該翻的最低 0.672
NOTEXT_CROWD = 4.0        # ㋑ 讀出的字要用掉的面積（字數 × 字級²，半形字算半個）> 框面積 × 4（＝字級要估大 2 倍以上才說得通）。
                          #   96 頁裡只靠這條擋下的只有一塊（cw-daija-p03 樹幹，5.6 倍）；同樣範圍裡真字最高 2.5 倍（「to drink -wine」）。
                          #   只能和找字分數一起用：找字有把握的真字，字級也常被估大（見 boxes.font_by_text），單看這個比值有到 19 的
NOTEXT_TINY = 0.6         # ㋒ 字級 < 對話字級中位數 × 0.6（和頁邊小註同一個倍數）……
NOTEXT_TINY_SIDE = 2.0    #   ……而且框的短邊 ≤ 對話字級中位數 × 2：代打「真的是小字，不是大字量錯」。粗黑大字的筆畫斷成小塊時，58×57 的
                          #   一個字會量成 8（cw-kancolle4-p06 標題「説」，短邊 2.9 倍）；書背、雜誌小字短邊 ≤ 1.7 倍
NOTEXT_TINY_CONF = 0.6    #   ……而且信心 < 0.6（同 ⓓ；兩個讀字器在 56 頁都沒有該翻的塊落在這裡）
RUN_UNIT_MAX = 10         # 失控：2～10 字的同一小段連續重複 ≥ RUN_REPEAT 次
RUN_REPEAT = 8            # 原為 4：56 頁兩個讀字器裡，真的失控都已由 hitLimit 擋下；沒到上限、重複 4～5 次的
                          # 都是台詞（「ゲロゲロゲロゲロゲロ！！」照原文；「イヤだ」原文 3 次、PaddleOCR-VL 讀成 5 次）
RUN_SINGLE = 8            # 失控：同一個字連續 ≥ 8 次……
RUN_SINGLE_MIN_LEN = 20   #   ……只在整串 ≥ 20 字時才用（「ハハハハハハハハ」是正常台詞；到上限的已由 hitLimit 擋）
# 失控：讀字器對空白、花紋、效果線會吐出英文打字範例句，信心可到 0.9、找字分數也不一定低，只能認字面
CANNED = ('thequickbrownfoxjumpsoverthelazydog',
          'theimageistooblurrytorecognizeanytextcontent')   # PaddleOCR-VL 對沒有字的花紋吐的固定回絕句，信心 0.70～0.77
UNREAD_CONF = 0.65        # 韓文圖：信心 < 這個值的不翻。12 張裡信心 < 0.7 的 15 塊全部讀錯三成以上，0.7 以上的 153 塊只有 5 塊（plans/yakuru-webtoon.md）
ODD_SYLLABLES = 2         # 韓文圖、框外：只有這麼多個以內的音節，多半是拆開的美術字、擬聲，或讀錯的大字，單獨翻出來是怪字；翻對的也會一起擋掉
ODD_SIGNS = frozenset('+=×÷%&')   #   夾著這些的是標示（「+」接一個詞），照翻
BLANK_AREA = 2.0          # 對話框裡讀成空字串：框面積 ≥ 2 個對話字才算真的有字。94 張裡對話框內讀成空字串的只有一塊，就是漏翻的台詞
GIBBER_CONF = {'paddle': 0.35}   # 失控：框外、幾乎全是拉丁字母的長串，信心低於這個值就是花紋被硬讀成字。分讀字器，沒列的不套（manga-ocr 真英文也低到 0.34）。
                          #   60 頁裡 paddle 的亂碼 0.285、0.287，真英文最低 0.450（手機畫面小字）、其次 0.833；亂碼樣本只有一頁兩塊
GIBBER_MIN = 12           #   ……而且至少 12 個拉丁字母：短的招牌、縮寫讀不準時仍可能是真字
GIBBER_SHARE = 0.9        #   ……而且佔全部字的 90% 以上

SKIPS = ('empty', 'runaway', 'pageno', 'margin', 'sfx', 'edge', 'unread')

_SFX_EXTRA = set('ー゛゜゙゚！？!?')
# 有「字」但一個都不是日文會用到的：看 Unicode 名稱開頭（NFKC 之後；々〆〇 的名稱是 IDEOGRAPHIC）
_KANJI_NAMES = ('CJK UNIFIED', 'CJK COMPATIBILITY', 'IDEOGRAPHIC')
_JP_NAMES = ('HIRAGANA', 'KATAKANA', *_KANJI_NAMES, 'LATIN', 'DIGIT')
# 擬聲 ⓑⓒ 容許的符號（NFKC 之後：！？→!?、…→...、～→~；〜 U+301C 不變）
_SFX_PUNCT = set('ー゛゜゙゚！？!?…〜~.・')
_RE_DIGITS = re.compile(r'[0-9]{1,%d}' % PAGENO_DIGITS)
# 開頭的排除：從這裡起同一個字連續 ≥ 2×RUN_REPEAT 個＝單位整段是同一個字（ハハ×8），歸 _RE_SINGLE 管，這裡不算
_RE_UNIT = re.compile(r'(?!(.)\1{%d})(.{2,%d}?)\2{%d,}' % (2 * RUN_REPEAT - 1, RUN_UNIT_MAX, RUN_REPEAT - 1), re.S)
_RE_SINGLE = re.compile(r'(.)\1{%d,}' % (RUN_SINGLE - 1), re.S)


def norm(s):
    """NFKC（全形數字、半形片假名歸一）＋去掉所有空白。"""
    return ''.join(ch for ch in unicodedata.normalize('NFKC', s or '') if not ch.isspace())


def letters(s):
    """去掉標點、符號、空白後剩下的「字」（Unicode 類別 L*／N*；長音 ー 是 Lm，算字）。"""
    return ''.join(ch for ch in s if unicodedata.category(ch)[0] in 'LN')


def is_kana(ch):
    """平假名、片假名（含長音 ー、小寫假名、濁點符號）；不含中點 ・ 與 ゠。"""
    o = ord(ch)
    return 0x3041 <= o <= 0x309F or (0x30A1 <= o <= 0x30FF and o != 0x30FB) or 0x31F0 <= o <= 0x31FF


def has_hangul(src):
    return any(unicodedata.name(c, '').startswith('HANGUL') for c in letters(norm(src)))


def has_kana(src):
    """有假名；只有長音不算，韓文拉長音、破折號也會讀成「ー」。"""
    return any(is_kana(c) and c != 'ー' for c in norm(src))


def is_figure(src):
    """數字、價格、日期、時間：數字開頭、帶貨幣符號，或數字比別的字多。"""
    s = norm(src)
    k = letters(s)
    digits = sum(c.isdigit() for c in k)
    return digits > 0 and (k[0].isdigit() or 2 * digits > len(k) or any(unicodedata.category(c) == 'Sc' for c in s))


def is_odd_korean(src):
    """韓文圖框外的塊，翻了多半是怪字（當擬聲，不翻、不提示）：整塊只有 ODD_SYLLABLES 個以內的韓文音節（標點不算），或完全沒有韓文（數字、價格、日期除外）。"""
    s = norm(src)
    k = letters(s)
    if not has_hangul(s):
        return not is_figure(s)
    return len(k) <= ODD_SYLLABLES and all('가' <= c <= '힣' for c in k) and not ODD_SIGNS & set(s)


def starts_mid_word(src):
    """以長音開頭：前一個字不在這塊裡。連兩個的是破折號。"""
    s = norm(src)
    return s[:1] == 'ー' and s[1:2] != 'ー'


def is_korean_page(blocks):
    """整張的韓文字數 ≥ 假名加漢字的字數（平手算韓文）。日漫頁上偶爾有花紋被讀成韓文，所以看整張；用字數不用塊數，
    因為網站切好的圖常只有 1～4 塊。數字、英文兩邊都不算；失控的塊不算，花紋可能被讀成一長串韓文。"""
    hangul = japanese = 0
    for b in blocks:
        if is_runaway(b.get('src'), bool(b.get('hitLimit'))):
            continue
        for c in letters(norm(b.get('src'))):
            hangul += has_hangul(c)
            japanese += is_kana(c) or unicodedata.name(c, '').startswith(_KANJI_NAMES)
    return hangul > 0 and hangul >= japanese


def is_empty(src, korean=False):
    """沒有可翻的字：去掉標點、符號後是空的，或剩下的字裡假名、漢字、英文字母、數字（korean 時加韓文）一個都沒有。"""
    if korean and has_hangul(src):
        return False
    return not any(is_kana(c) or unicodedata.name(c, '').startswith(_JP_NAMES) for c in letters(norm(src)))


def is_runaway(src, hit_limit=False):
    if hit_limit:
        return True
    s = norm(src)
    return bool(_RE_UNIT.search(s) or (len(s) >= RUN_SINGLE_MIN_LEN and _RE_SINGLE.search(s)))


def is_canned(src):
    """去掉標點、空白、不分大小寫後，整串就是 CANNED 的其中一句（可重複、最後一次可截尾；至少完整一次）。"""
    s = letters(norm(src)).lower()
    return any(len(s) >= len(c) and s == (c * (len(s) // len(c) + 1))[:len(s)] for c in CANNED)


def is_gibberish(src, conf, reader):
    """花紋被讀成一長串沒意義的拉丁字母：見 GIBBER_*。只給框外的塊用。"""
    if conf is None or conf >= GIBBER_CONF.get(reader, 0):
        return False
    s = letters(norm(src))
    n = sum(c.isascii() and c.isalpha() for c in s)
    return n >= GIBBER_MIN and n >= GIBBER_SHARE * len(s)


def is_digits(src):
    return bool(_RE_DIGITS.fullmatch(norm(src)))


def in_edge(box, W, H, frac, strip=None):
    """整塊落在頁面外緣 frac 的帶子裡（上、下、左、右任一邊）。"""
    x1, y1, x2, y2 = box
    if strip:
        return x2 <= frac * W or x1 >= (1 - frac) * W or y2 <= frac * W or y1 >= H - frac * W
    return x2 <= frac * W or x1 >= (1 - frac) * W or y2 <= frac * H or y1 >= (1 - frac) * H


def kana_only(src):
    """全是假名（含長音、促音、濁點、驚嘆問號），至少一個假名。"""
    s = norm(src)
    return bool(s) and any(is_kana(c) for c in s) and all(is_kana(c) or c in _SFX_EXTRA for c in s)


def kana_repeat(src, n=SFX_REPEAT):
    """同一個假名（不算長音）連續 ≥ n 個。"""
    s = norm(src)
    run, prev = 0, None
    for c in s:
        if is_kana(c) and c != 'ー' and c == prev:
            run += 1
        else:
            run = 1 if (is_kana(c) and c != 'ー') else 0
        prev = c
        if run >= n:
            return True
    return False


def is_katakana(ch):
    """片假名（含長音 ー、小寫、濁點符號、片假名音標擴充）；不含中點 ・。"""
    o = ord(ch)
    return (0x30A1 <= o <= 0x30FF and o != 0x30FB) or 0x31F0 <= o <= 0x31FF or ch in '゛゜゙゚'


def _kana_letters(s):
    """去掉符號後的字（長音 ー 算字、濁點符號不算）；s 已 norm。"""
    return ''.join(c for c in s if is_kana(c) and c not in '゛゜゙゚')


def katakana_short(src, font, talk_font):
    """擬聲 ⓑ（使用者定案）：符號只容許 _SFX_PUNCT，而且下面任一條：
      ・全是片假名、去掉符號後 ≤ SFX_KATA_MAX 個字，字級 ≥ 對話字級中位數 × SFX_KATA_BIG 或 ≤ × SFX_KATA_SMALL
        （和對話一樣大的短片假名多半是一般詞：アリス、テスト、ダメ、バカ）；
      ・最後一個字是促音 ッ／っ，而且去掉符號後全是片假名、≤ SFX_TSU_MAX 個字（スッ、ザッ、ガシャッ），
        或有平假名、≤ SFX_TSU_HIRA_MAX 個字（はっ）。"""
    s = norm(src)
    if not s or not all(is_kana(c) or c in _SFX_PUNCT for c in s):
        return False
    k = _kana_letters(s)
    if not any(c != 'ー' for c in k):
        return False
    kata = all(is_katakana(c) for c in k)
    if k[-1] in 'ッっ' and len(k) <= (SFX_TSU_MAX if kata else SFX_TSU_HIRA_MAX):
        return True
    if not SFX_KATA_MAX or len(k) > SFX_KATA_MAX or not kata:
        return False
    if talk_font is None or talk_font <= 0:
        return False
    return font >= SFX_KATA_BIG * talk_font or font <= SFX_KATA_SMALL * talk_font


def unit_repeat(src):
    """擬聲 ⓒ（使用者定案）：全是假名（符號只容許 _SFX_PUNCT），去掉符號後整串是同一個單位重複——
    單位 1 個假名要重複 ≥ SFX_UNIT1_REPEAT 次（ゴゴゴ、ドドド；「パパ」「ああ」「いい」不算）；
    單位 2～SFX_UNIT_MAX 個假名重複 ≥ SFX_UNIT_REPEAT 次、整串 ≥ SFX_UNIT_MIN_LEN 個假名（スタスタ、そわそわ、ドキドキ）。
    常見的應答詞與疊字副詞（SFX_REPLIES：はいはい、そろそろ…，片假名寫法同樣）放行。"""
    s = norm(src)
    if not SFX_UNIT_MAX or not s or not all(is_kana(c) or c in _SFX_PUNCT for c in s):
        return False
    k = _kana_letters(s)
    if not any(c != 'ー' for c in k):
        return False
    if _hira(k) in SFX_REPLIES:
        return False
    for n in range(1, SFX_UNIT_MAX + 1):
        rep = len(k) // n
        if len(k) % n or k != k[:n] * rep:
            continue
        if n == 1 and rep >= SFX_UNIT1_REPEAT:
            return True
        if n >= 2 and rep >= SFX_UNIT_REPEAT and len(k) >= SFX_UNIT_MIN_LEN:
            return True
    return False


def _hira(s):
    """片假名轉平假名（ー 照留），比對應答詞表用。"""
    return ''.join(chr(ord(c) - 0x60) if 0x30A1 <= ord(c) <= 0x30F6 else c for c in s)


def bare_word(src):
    """整串都是假名時，去掉符號、連續長音收成一個；不是就回空字串。和詞表比對用。"""
    s = norm(src)
    if not all(is_kana(c) or c in _SFX_PUNCT for c in s):
        return ''
    return re.sub('ー+', 'ー', _kana_letters(s))


def unsure_big(src, font, talk_font, conf):
    """擬聲 ⓓ：大字、短、讀字器自己也沒把握——多半是手寫擬聲被讀成別的字，翻出來也是錯的。
    有刪節號的不算：manga-ocr 讀「くそ……」這類字讀對了信心也低（點的數量不確定），56 頁裡短字讀對而 < 0.6 的都是這種。"""
    if conf is None or talk_font is None or conf >= SFX_UNSURE_CONF or font < SFX_FONT * talk_font:
        return False
    s = norm(src)
    return '..' not in s.replace('・', '.') and len(letters(s)) <= SFX_UNSURE_MAX


def is_sfx(src, font, talk_font, conf=None):
    s = norm(src)
    if unsure_big(s, font, talk_font, conf):
        return True
    w = bare_word(s)
    if _hira(w).rstrip('ー') in TALK_WORDS:
        return False
    if w in SFX_WORDS_FREE:
        return True
    if unit_repeat(s) or katakana_short(s, font, talk_font):
        return True
    if not kana_only(s) or len(s) > SFX_MAX_CHARS:
        return False
    big = talk_font is not None and font >= SFX_FONT * talk_font
    return big or kana_repeat(s)


def text_em(src):
    """讀出的字排起來要幾個全形字的面積：全形字 1、半形字（英文、數字）0.5；標點不算。"""
    return sum(1.0 if unicodedata.east_asian_width(c) in 'WF' else 0.5 for c in letters(norm(src)))


def is_no_text(b, talk_font, reader):
    """框外的塊讀得出字，但那裡其實沒有字（或小到讀不出）：㋐㋑㋒，見檔頭與 NOTEXT_*。"""
    src, font, conf, score = b.get('src') or '', b['font'], b.get('conf'), b.get('score')
    dots = '..' in norm(src).replace('・', '.')   # 刪節號多的短句字讀對了信心也低，同 unsure_big
    if score is not None and score < NOTEXT_SCORE:
        if conf is not None and conf < NOTEXT_CONF.get(reader, 0) and not dots:
            return True
        area = sum((p[2] - p[0]) * (p[3] - p[1]) for p in (b.get('parts') or [b['box']]))
        if text_em(src) * font * font > NOTEXT_CROWD * area:
            return True
    if conf is None or conf >= NOTEXT_TINY_CONF or dots or talk_font is None:
        return False
    x1, y1, x2, y2 = b['box']
    return font < NOTEXT_TINY * talk_font and min(x2 - x1, y2 - y1) <= NOTEXT_TINY_SIDE * talk_font


def ends_with_dots(src):
    return norm(src).replace('・', '.').endswith('..')


def is_blank_talk(b, talk_font):
    """對話框裡明明有字卻讀出空字串：找字有把握，框也裝得下字。只有標點的不算，那是讀對了。"""
    x1, y1, x2, y2 = b['box']
    return (b.get('kind') == 'bubble' and bool(b.get('bubble')) and not norm(b.get('src')) and (b.get('score') or 0) >= NOTEXT_SCORE
            and (x2 - x1) * (y2 - y1) >= BLANK_AREA * (talk_font or b['font']) ** 2)


def _fonts(live):
    """回 (字級中位數, 對話字級中位數)。"""
    page_font = statistics.median([b['font'] for b in live]) if live else None
    talk = [b['font'] for b in live if b.get('kind') == 'bubble' and b.get('bubble')]
    return page_font, statistics.median(talk) if talk else page_font


def _within(b, target, strip):
    return b['box'][3] >= target['box'][1] - strip and b['box'][1] <= target['box'][3] + strip


def classify(blocks, W, H, reader=None, strip=None, korean=False, talk_font=None):
    """就地寫每塊的 block['skip']。talk_font：台詞的字級另外知道時給（接縫只有幾塊字，自己算不出來）。"""
    known = talk_font
    for b in blocks:
        src = b.get('src') or ''
        if is_empty(src, korean):
            b['skip'] = 'empty'
        elif (is_runaway(src, bool(b.get('hitLimit'))) or is_canned(src)
              or (b.get('kind') == 'free' and is_gibberish(src, b.get('conf'), reader))):
            b['skip'] = 'runaway'
        else:
            b['skip'] = None
    live = [b for b in blocks if b['skip'] is None]
    page_font, talk_font = _fonts(live) if known is None else (known, known)
    for b in live:
        src = b.get('src') or ''
        if strip and known is None:
            page_font, talk_font = _fonts([o for o in live if _within(o, b, strip)])
        sfx_rules = not (korean and has_hangul(src))
        if b.get('kind') != 'free':
            if sfx_rules and (bare_word(src) in SFX_WORDS if b.get('bubble') else is_sfx(src, b['font'], talk_font, b.get('conf'))):
                b['skip'] = 'sfx'
            continue
        if is_digits(src) and in_edge(b['box'], W, H, PAGENO_EDGE, strip):
            b['skip'] = 'pageno'
        elif page_font is not None and b['font'] < MARGIN_FONT * page_font and in_edge(b['box'], W, H, MARGIN_EDGE, strip):
            b['skip'] = 'margin'
        elif sfx_rules and is_sfx(src, b['font'], talk_font, b.get('conf')):
            b['skip'] = 'sfx'
        elif is_no_text(b, talk_font, reader):
            b['skip'] = 'empty'
    for b in blocks:
        if strip and known is None:
            talk_font = _fonts([o for o in live if _within(o, b, strip)])[1]
        src = b.get('src') or ''
        odd = korean and ((b['skip'] in (None, 'sfx', 'empty') and has_kana(src))
                          or (b['skip'] is None and b.get('conf') is not None and b['conf'] < UNREAD_CONF))
        if odd or (b['skip'] == 'empty' and is_blank_talk(b, talk_font)):
            b['skip'] = 'unread'
        elif korean and b['skip'] is None and b.get('kind') == 'free' and is_odd_korean(src):
            b['skip'] = 'sfx'       # 多半是擬聲或招牌：不翻、不提示；上面的 unread 先判（可能是真台詞讀壞了）
