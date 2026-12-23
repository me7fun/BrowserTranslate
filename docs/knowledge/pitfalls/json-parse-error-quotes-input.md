---
type: Pitfall
title: JSON.parse 的錯誤訊息會夾帶輸入的原文
description: 讀 JSON 失敗時，V8 的部分錯誤訊息會引用出錯位置前後各約 10 個字元；把它放進回應、紀錄檔或給模型的重試提示，就可能外洩秘密或把網頁文字帶進指示。改用固定文字；測外洩的標記要短、放在出錯處。
tags: [json, error-message, privacy, log, prompt-injection, testing, node, v8]
status: stable
sources:
  - yakuru/claude.js（模型輸出解析失敗的重試提示用固定文字）
  - yakuru/config.js（設定檔語法錯誤的訊息）
  - yakuru/test/selection.test.js、webpage.test.js、write.test.js、input.test.js（標記字串的長度與位置）
  - Node v24.11.1 實測引用範圍
---

# JSON.parse 的錯誤訊息會夾帶輸入的原文

## 規則

1. **把 `JSON.parse` 丟出的 `e.message` 當成「含有輸入內容」的字串。** V8（Node、Chrome、Edge）的部分錯誤訊息會引用出錯位置前後各約 10 個字元；輸入很短時整段引用。有些錯誤只寫位置、不帶內容，所以試一次沒看到不代表安全。
2. **輸入可能含秘密、使用者文字或不可信內容時，`e.message` 不要放進三個地方**：對外的回應、紀錄檔、給模型的重試提示。改用固定文字；要診斷就只記位置、長度、錯誤類別。
3. **重試提示尤其要注意。** 模型的壞輸出可能照抄網頁文字；把錯誤訊息接到提示的指示區，等於把網頁文字從「資料」搬到「指示」，成了提示注入的路。網頁文字一律不可信的整體規則見 [input-panel-security-boundary](/decisions/input-panel-security-boundary.md)。
4. **測「錯誤不外洩內容」時，標記字串要短（10 個 ASCII 字元以內），並放在會出錯的位置開頭。** 太長會被截斷，用「不包含完整標記」來斷言就會假通過。另外先確認原始的 `e.message` 真的含有這個標記，證明測試抓得到外洩。

例：設定檔少一個引號時，若把原始訊息印出來，可能帶出旁邊的通行碼片段；改成固定寫「不是合法的 JSON，請檢查語法」加檔案路徑。

## 限制

引用的長度與格式是引擎的實作細節，不是標準，升級 Node 後可能改變。
