---
type: Decision
title: 沒有 Claude 的人改用 GPT、Gemini：接已登入的 codex 與 agy，隔離各做各的
description: 決定讓沒有 Claude 的使用者用自己已登入的 codex（GPT）或 agy（Gemini）翻譯，比 Claude 慢也接、預設不啟用；兩支 CLI 關工具的方法不同，agy 的 init 工具清單不能當依據，要在工具執行前擋下。
tags: [codex, agy, antigravity, gpt, gemini, cli, isolation, translation-engine, api-key]
status: stable
sources:
  - plans/yakuru-other-ai.md
  - 分支 dispatch/p9-other-ai（3903a0e、3d05f16）
  - https://antigravity.google/terms
  - https://learn.chatgpt.com/docs/non-interactive-mode
---

# 沒有 Claude 的人改用 GPT、Gemini：接已登入的 codex 與 agy，隔離各做各的

## 決定

- 要接，給**沒有 Claude 的人**用，不是 Claude 額度用完的備用。使用者用自己電腦上已登入的 codex（ChatGPT 帳號）或 agy（Antigravity，Google 帳號）。
- 每個用途各自選模型，慢的、較不準的也列出來：影片要快、文章要準，由使用者自己取捨。
- 預設不啟用；第一次啟用前告知內容送到哪裡、條款不明、工具無法自動確認全部關好、會留對話紀錄。
- 不在各家 AI 之間自動切換；設定不合時停用那個用途，不默默把內容送到另一家。

## 試驗結果

codex 0.153.2、agy 1.6.3，自寫短文，整批翻完的中位數（秒）；每格只有 2～4 次，會隨網路與內容變：

| 模型 | 網頁 | 字幕 | 反白 | 日文字幕人名 |
|---|---|---|---|---|
| Claude Sonnet（對照） | 3.0 | 2.7 | 1.8 | 對 |
| GPT 5.6 Luna（low） | 8.3 | 5.8 | 4.1 | 會搞混 |
| GPT 6 Astra（low） | 8.3 | 6.6 | 4.4 | 對 |
| Gemini Helium（low） | 6.4 | 5.6 | 5.3 | 對 |
| Gemini Carbon（low） | 8.7 | 8.5 | 8.0 | 對 |
| Gemini Neon（low） | 13.5 | 13.1 | 10.1 | 對 |

- 其他樣本都通順，沒看出 GPT、Gemini 比 Sonnet 好。
- 慢的原因不同：agy 啟動就要約 3 秒；codex 啟動不到 1 秒，慢在等模型回覆，先開好行程幫助不大。
- `codex exec --json` 整批完成才給文字，不能邊翻邊顯示；agy 的 `stream-json` 會逐段給。

## 關工具：兩支不一樣，都不能只看設定有沒有寫

- **codex**：只帶 `--ignore-user-config` 仍留著執行指令等一堆工具。要整組旗標，再加一份拿掉工具欄位的自製型號表（`model_catalog_json`）。檢查方法：讓它連本機的假伺服器，看送出的請求列了哪些工具，只准剩 `request_user_input`；不花額度。
  - 使用者的全域 `~/.codex/AGENTS.md`（或 `AGENTS.override.md`）會跟著每次請求送出，上面的旗標關不掉。同一個假伺服器檢查要連送出的說明文字一起看，有帶到就不讓這個人用 GPT，並說明原因。
  - 要讓它上網查（作品譯名）時，除了 `web_search="live"`，自製型號表的 `use_responses_lite` 也要設 `false`，不然請求裡沒有搜尋工具。開了搜尋的旗標是另一組，要另外檢查一次：只准多出 `web_search`。
- **agy**：預設不問就會讀檔。`init` 的工具清單**永遠列全部**，不能拿來判斷有沒有關好。三層一起用：
  1. 工作資料夾 `.agents/hooks.json` 的 `PreToolUse` 一律回 deny（官方文件說 hook 自己出錯時會放行，所以不能只靠它）。
  2. `--settings` 的 `permissions.deny`。
  3. 自訂角色設 `tools: []` 與 `excludeDefaultComponents: true`，讓模型看不到讀檔工具。
- 檢查 agy 的擋法時，要**看到工具被呼叫而且被擋下**才算數。模型沒去呼叫、所以沒讀出內容，不等於關好了。
- 前兩層各自實測都擋得住讀檔與執行指令；清單外的新工具沒有保證，所以仍要告知使用者。
- 兩者都靠版本特定的行為，CLI 版本變了要重新檢查。

## 限制

- **對話紀錄**：codex 帶 `--ephemeral` 不留；agy 每次都留、沒有關閉的設定，只能記下自己的對話編號，事後用 `agy conversations clean --yes <編號>` 刪（`--yes` 要放在編號前面，放後面會失敗）。不可用範圍刪除，會刪到使用者自己的對話。指令只刪對話檔，原文還在 `brain/<編號>`，要再刪同編號的那一個資料夾（只刪名稱完全相同的真資料夾，是連結就不碰）。兩樣都刪完後，agy 1.6.3 實測在 `.gemini` 裡找不到原文，只剩編號、時間、工作資料夾路徑和固定的提示開頭；啟用前照這個程度告知，不寫成全刪乾淨。**不能只信結束碼**：對話還開著時，clean 回結束碼 0 但略過不刪，要看 `conversations/` 裡那個編號的檔真的不在了，才能刪資料夾。沒清成、後來又被使用者接著用的，整筆留給使用者。
- **條款**：Antigravity 准許無介面執行，但禁止當成「raw model proxy」，翻譯算不算沒有明寫，違反可能被停用；OpenAI 沒讀到明文准或禁。公開發佈時由每個使用者各自承擔。
- **可用型號隨帳號而異**：同一支 codex 換帳號可能少型號，對不到就明講，不偷換。
- 樣本都是短文，整集字幕與長網頁沒試；額度用完的實際錯誤訊息沒看過。

## 先不做：使用者自己貼 API 金鑰

直連官方 API 可以邊翻邊顯示、沒有本機工具要關，但先不做，等 codex／agy 這條做完再看。只查過文件，沒有實測速度。OpenAI 要先付費儲值；Gemini 有免費額度，但免費時內容會被用來改進產品，條款寫明不是給一般消費者用；兩家都沒寫明使用者把自己的金鑰貼給本機程式行不行。

## 下次從哪接

實作照計畫 `plans/yakuru-other-ai.md`。要再接別家的命令列 AI，先過三關：工具能不能在執行前擋下並驗得到、對話紀錄能不能不留或只刪自己的、條款准不准。Claude 自己的隔離見 [claude-cli-headless-isolation](/integrations/claude-cli-headless-isolation.md)。
