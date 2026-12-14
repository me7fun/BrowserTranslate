---
type: Pitfall
title: 顯示日文的區塊要另外指定日文字體
description: 字體清單裡中文字體排在日文字體前面時，日文漢字會用中文字形顯示，不報錯、肉眼也不容易發現；顯示日文的區塊要標 lang="ja" 並把日文字體排前面。
tags: [css, font, i18n, japanese, cjk]
status: stable
sources:
  - plans/done/imt-lite-ui-language.md
---

# 顯示日文的區塊要另外指定日文字體

## 規則

凡是畫面上會顯示日文的區塊（介面文字、字幕原文、翻譯前的原文），都要做兩件事：

1. 該區塊標 `lang="ja"`。
2. 該區塊的 `font-family` 把日文字體排在任何中文字體前面，例如 `"Segoe UI", "Yu Gothic UI", "Meiryo", "Hiragino Sans", sans-serif`。

只做第 1 件不夠。日文和中文共用同一批漢字的編碼，但字形不同（例如「直」「骨」「海」）。瀏覽器是照 `font-family` 的順序逐一找「有這個字」的字體，中文字體也有這些漢字，所以只要清單裡有中文字體排在前面，就會用它畫，`lang` 屬性不會改變這個順序。`lang` 只影響清單裡都找不到、落到系統備用字體時挑哪一套。

例：頁面字體是 `system-ui, "Segoe UI", "Microsoft JhengHei", sans-serif`，介面切成日文後 `<html lang="ja">`，漢字實際仍由微軟正黑體畫出。

## 為什麼不容易發現

- 不報錯、版面尺寸幾乎不變、假名看起來正常，只有部分漢字的筆畫不同。
- 截圖用肉眼比對很容易漏。

## 怎麼驗

用 canvas 把同一串字形有差異的漢字各畫兩次：一次用該區塊實際的 `font-family`（`getComputedStyle` 取得），一次只指定某一套日文字體；再畫一次只指定中文字體。比對像素：應該和日文字體那張相同、和中文字體那張不同。

實作例在 `yakuru/settings.html` 的 `html[lang="ja"]` 規則。
