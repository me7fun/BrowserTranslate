---
type: Decision
title: 分享分頁跟讀：只拍閱讀器容器（Element Capture），不再一動就藏譯圖
description: 分享分頁時譯圖會被拍進串流、看不到底下有沒有換頁，舊做法一有點擊、按鍵、滾輪就先藏譯圖再比，譯圖會閃回原圖；改成跟讀開著時只拍閱讀器容器、每半秒直接比底下的畫面。學網站 DOM 變動、Region Capture 的 cropTo 都沒採用。
tags: [element-capture, getdisplaymedia, screen-capture, page-follow, overlay, manga, image-translation]
status: stable
sources:
  - plans/yakuru-tab-element-capture.md
  - plans/yakuru-page-follow.md
  - plans/done/yakuru-tab-capture.md
  - plans/yakuru-follow-tab-quiet.md（學 DOM 變動那條路線的計畫與否決理由；沒進 git，只在本機 worktree manga-two-stage）
  - main 上這條路線的第一筆與最後一筆 commit：11e800c、f459eb3
  - 實機驗收：少年ジャンプ＋閱讀器，自己啟動的 Edge 159，腳本注入頁面主世界、假伺服器回假譯圖，Windows 視窗截圖逐張看
  - 使用者在自己的 Edge＋Tampermonkey 實際使用的回報
---

# 分享分頁跟讀：只拍閱讀器容器

名詞：
- **分享分頁**：網站把漫畫頁畫在讀不到像素的 canvas 上時，請瀏覽器「分享這個分頁」，從畫面串流裁出那一頁送去翻譯。整頁分享本身的做法與坑見 [overlay-on-third-party-images](/pitfalls/overlay-on-third-party-images.md) 第 4 節。
- **跟讀**：按一次 Alt+P 之後，翻頁就自動翻新的一頁，再按一次結束。
- **Element Capture**：讓分享串流只拍指定的元素，蓋在它上面的東西拍不進去。API 的坑見 [element-capture-frames](/pitfalls/element-capture-frames.md)，本頁不重寫。

## 問題

譯圖疊在頁面上，分享串流會把譯圖一起拍進去，所以看不到底下有沒有換頁。舊做法用「使用者動了」代替「畫面可能換了」：點擊、按鍵、滾輪一發生就先藏起譯圖，從串流比對，藏滿約 3 秒都沒換才顯示回來。結果是只要一動，譯圖就閃回原圖；沒換頁也一樣。

## 試了什麼

1. **每次使用者動作都藏起譯圖再拍**（舊路）：會閃，而且會多收。
2. **學網站的 DOM 變動來判斷翻頁**（翻過頁時看到容器 DOM 或方框有變，就認定「這個閱讀器翻頁會改 DOM」，之後只在 DOM 有變時才藏）：計畫審查時否決，沒實作。審查找到的反例都會讓舊譯圖留在新頁上（選單列蓋到頁面也改畫面、一次巧合就永久信任、原地重畫的閱讀器學不到）。這是用規則猜持續狀態，補條件不會收斂，見 [heuristic-rules-under-adversarial-review](/pitfalls/heuristic-rules-under-adversarial-review.md)〈猜「持續的狀態」要用週期檢查〉。
3. **Region Capture 的 `cropTo`**：只把串流裁成某個區域，疊在區域上面的東西照樣拍進去，解決不了譯圖被拍進去。讀規格判斷，沒實作。
4. **Element Capture 只拍閱讀器容器**（採用）：限制後譯圖不在串流裡，每約 0.5 秒一輪直接比底下的畫面，換了就收、沒換就留著。使用者動作不再觸發藏譯圖。

## 結果

實機驗收（少年ジャンプ＋、自己啟動的 Edge，腳本注入頁面、假譯圖，Windows 視窗截圖逐張看）：

- 點擊、按鍵、滾輪，譯圖都不閃；靜止 30 秒也沒有誤藏。
- 翻頁時舊譯圖跟著舊頁一起滑出（約 0.2 秒內），沒有任何一張截圖是舊譯圖蓋在新頁上。
- 頁面捲到只露出一部分時，可見四成以上照樣比對、譯圖不藏；低於四成才藏，捲回來約 0.4 秒內顯示回來、不重翻。
- 使用者在自己的 Edge＋Tampermonkey 實際用過，回報正常；沒有另外看診斷紀錄，確認限制真的建立成功。

## 有什麼限制

- 只在跟讀開著、瀏覽器支援時生效。不支援、建立失敗、中途退回時整條走舊路，行為和以前一樣。每條串流失敗次數有上限（5 次），用完就不再試。
- 沒開跟讀時維持「一動就收」：這是決定只在跟讀開著時才啟用的結果，要擴到沒開跟讀是另外加做。
- 為了讓限制生效，會在網站的一個元素（閱讀器容器）上寫 `isolation`，結束時還原。其他站會不會因此改壞疊放順序沒驗過。
- 版面連續在動超過約 3 秒（例如一直慢慢捲）時拿不到判定，會先藏起譯圖；一直比不成就退回舊路。
- 捲動的瞬間譯圖比頁面慢一拍，會短暫壓到閱讀器外的工具列。原因與量到的數字見 [overlay-on-third-party-images](/pitfalls/overlay-on-third-party-images.md) 第 5 節。
- 頁面捲動過後才翻頁時，新的一頁只露出一部分，不會自動翻；要捲回頂端才翻。擷取送翻譯仍要整頁看得到，只有比對可以只看一部分。

## 下次從哪接

- 計畫 `plans/yakuru-tab-element-capture.md`（設計、常數依據、審查與驗收紀錄）；程式 `yakuru/userscript/translate.user.js` 的 `lim*`、`tab*`、`follow*` 段。
- 還沒驗的：同一套閱讀器的其他站（comic-days、comic-action）、全畫面模式時閱讀器自己的選單會不會被當成換頁、分頁真的停畫（最小化、鎖螢幕）時的處理、要不要擴到沒開跟讀的情況。
- 失敗上限等常數是起點，之後有實際的退回分布再調。
