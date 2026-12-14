---
type: Pitfall
title: 輸入法會讓「連按空白鍵」這類按鍵序列觸發永遠數不到
description: 開著注音等輸入法時，空白鍵的 keydown 是 key=Process、keyCode 229，preventDefault 擋不掉，compositionstart 又會打斷計數，所以「連按三下空白」數不到三；改看 compositionend 後實機仍壞，最後只留快捷鍵。
tags: [ime, keyboard, composition, userscript, input-field]
status: stable
sources:
  - plans/done/imt-lite-input-fixes.md
  - plans/done/imt-lite-remove-triple-space.md
  - 實測：Edge 加微軟注音，在搜尋框用頁面層記錄器錄事件順序
---

# 輸入法會讓「連按空白鍵」這類按鍵序列觸發永遠數不到

## 規則

凡是用一串鍵盤事件（連按三下空白、雙擊某鍵）當觸發，不能假設輸入法開著時事件和沒開時一樣。要觸發功能，用單一組合鍵（快捷鍵），不要用要連續計數的按鍵序列。

## 輸入法開著時實際的事件

在 Edge 加微軟注音，搜尋框每按一下空白，依序收到：

1. `keydown`：`key = 'Process'`、`keyCode = 229`、`isComposing = false`
2. `compositionstart`
3. `beforeinput`／`input`（`inputType = insertCompositionText`、內容是一個半形空白）
4. `compositionend`（`data` 是那個空白）
5. `keyup`

相鄰兩下約隔 160 毫秒。這造成兩個問題：

- 為了避免選字時誤算，`compositionstart` 會把空白計數歸零，所以每一下空白都把計數清掉，永遠數不到三。
- 輸入法送出的空白 `preventDefault` 擋不掉，第三下照樣進到欄位，使用者只會看到多了三個空格。

同一個欄位不開輸入法時三下空白完全正常，所以問題只在輸入法這條路徑，網站沒有被排除。

## 試過的修法與結果

改成「`compositionstart` 不歸零，在 `compositionend` 看這次只送出一個空白才保留計數，第三下等到組字結束、欄位尾端有三個空白後才翻譯」。自動測試全過，但實機注音仍然沒反應。最後決定拿掉三下空白觸發，只留快捷鍵。

## 為什麼測試測不出來

自動化工具送出的是合成的鍵盤事件，不經過輸入法，不會產生 `Process`、組字事件這一整串。所以這條路只有人親手打字才測得到；測試裡自己造的事件順序只能證明邏輯，不能證明輸入法真的照這個順序送。碰到任何跟輸入法有關的輸入功能，驗收請使用者實際打一次，並讓腳本記錄事件種類（不記內容）供判斷。
