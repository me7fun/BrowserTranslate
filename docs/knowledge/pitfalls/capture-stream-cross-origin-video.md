---
type: Pitfall
title: 跨網域影片不能 captureStream，用 crossOrigin 重載會弄壞播放器，要改成整段下載成 blob
description: 跨網域的 video 呼叫 captureStream() 會丟 SecurityError；把 crossOrigin 設成 anonymous 再重載在有簽名的 CDN 上一律失敗，網站收到錯誤還會清掉影片；可行做法是 fetch 整段下載成 blob 再換掉 src。
tags: [capturestream, cors, video, blob, twitch, live-subtitle]
status: stable
sources:
  - plans/done/yakuru-twitch-vod.md
  - 實測：Twitch 精華片段，在 Edge 逐步截圖確認
---

# 跨網域影片不能 captureStream，用 crossOrigin 重載會弄壞播放器

## 規則

凡是要對網站的 `<video>` 呼叫 `captureStream()` 抓聲音，而影片來源跨網域（`currentSrc` 是別的網域的 `https:` 檔，不是 `blob:`），不要靠「把 `crossOrigin` 設成 `anonymous` 再重新載入」。要改成：自己把影片整段下載下來，換成 blob 再擷取。

## 為什麼

跨網域影片直接 `captureStream()` 會丟 `SecurityError`。看起來最省事的辦法是把 `video.crossOrigin = 'anonymous'`、重新指定同一個 `src`、回到原時間再播。但影片放在帶簽名參數的 CDN 網址上時，媒體元素的匿名請求會一律失敗（video error 的錯誤碼 4；換片段、首次載入、加快取破壞參數、離屏 video 都一樣）。更糟的是網站的播放器看到錯誤，會自己把 `src` 清空並顯示無法觀看的錯誤頁，播放器救不回來。這是我們自己改出來的壞掉，不是網站的問題。

同一個網址用 `fetch` 測得出伺服器有給 CORS，所以光看「有 CORS 標頭」會誤以為重載可行；一定要在真的播放器上試過。

## 可行的做法

1. `fetch(currentSrc, { mode: 'cors', credentials: 'omit' })` 把影片整段抓下來。不要帶 `Range`：它會觸發預檢請求而失敗。
2. 變成 blob，`src = URL.createObjectURL(blob)`，等 `loadedmetadata` 後還原播放時間與倍速，原本在播就續播，再 `captureStream()`。實測約 12 MB 不到 1 秒，換來源時網站只看到 abort、emptied、loadstart，不會重設播放器。
3. 下載失敗時完全不碰播放器，只提示聽不到聲音。下載中使用者關掉功能就中止下載。
4. 每個非同步回呼開頭都要檢查「還是同一個會話、同一個影片、`currentSrc` 還是剛設的那個」，不符就只清自己的監聽，不還原時間、不播放、不呼叫關閉。

## 副作用與限制

- 要先把整段下載完才開始，有逾時（20 秒）與大小上限（200 MB），超過就不做。
- 播放器換成別的來源時 blob 要收回；網站把持有 blob 的 video 整個移除而沒換來源時，要在下次切換或會話結束時檢查元素是否還在頁面上，不在就收回。
