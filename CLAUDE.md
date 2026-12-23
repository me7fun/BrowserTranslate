<!-- codex-dispatch:start -->
## Codex 協作（codex-dispatch）
- 本專案啟用 codex-dispatch：Claude 規劃與實作，Codex 只審不寫。規則正本：Skill `codex-dispatch:dispatch`（動工前先讀）。
- 設定：`.claude/codex-dispatch.config.json`（門檻、輪數上限、失敗策略）；未審清單：`.claude/state/codex-dispatch.json`。
- Codex 失敗絕不阻塞或無限重試：審 diff 失敗→記入未審清單繼續做；審計畫/救援失敗→詢問使用者。收工前補審或逐項標記「未經 Codex 審查」。
- 使用者照常下指令即可，不需背 Codex 指令。
<!-- codex-dispatch:end -->

## Codex 補審（使用者指定）
- 已由獨立的 Claude 代理審過（自審）的改動，不用再補送 Codex，可以直接從未審清單清掉。未審清單只留「沒有任何人審過」的。
- 每週 Codex 額度恢復前不送 Codex，改開另一個代理審。
## 驗收方式（使用者指定）
- 會改網頁畫面的功能（網頁翻譯、反白、圖片翻譯、懸浮球、設定頁等），驗收要用 Claude in Chrome 在使用者的 Edge 實際操作、截圖逐張看畫面（頁首、正文、頁尾、選單都看）；畫面怪就算沒過。
- 自動測試、DOM 查詢、計數只當輔助，不能單靠它們說「通過」。回報分開寫「截圖看過的」和「只有程式驗的」。

## 長期規則（使用者指定）
- 只用繁體中文回覆，不要中途換成英文。
- 主資料夾（`C:\Work\SideProject\BrowserTranslate`）只允許 `git pull --ff-only` 跟上 origin/main；commit、merge、checkout、reset 等其他 git 寫入都在 `.claude/worktrees/` 的 worktree 裡做。
- 不准結束 8787 伺服器與它的子行程；其他 node 行程要先列出命令列給我確認。
- 每隻 agent 都寫明模型與思考量。
- commit 訊息不加署名行。
- 開 GitHub Release、打 tag 前要先得到使用者同意。
- 回覆結尾附一行 wiki 評估（這輪有沒有該進知識庫的、為什麼）。
- 要使用者決定的事一定列進報告的「待決策」，不能只寫在摘要或提案裡。

<!-- wiki-plugin:start -->
## 知识体系入口（常驻；规则细节在手册，不在本档）

- **专案知识库**＝`docs/knowledge/`（markdown＋frontmatter，两层索引）。入口：
  `docs/knowledge/index.md`（主题表）；查某主题的页读 `docs/knowledge/index-<slug>.md`。
- **记录规则手册**＝wiki plugin 的 `plugins/wiki/skills/review/reference.md`——什么该记/
  不该记、frontmatter 规格、写入政策（预设 require_approval：先提案经用户同意才写）、
  索引维护 checklist。
- **提案门槛**：大多数工作不产出知识。四问任一答「是」就不提——①只对这一处／这一个对象成立、
  改完不会再遇到（位置／颜色／尺寸／间距／文案调整预设都算）②读单一档就知道，或只是 git log 的
  何时／谁／改了什么（从历史拼出的「为什么」照样是候选）③只是既有规则的又一个例子④能做成自动检查（lint 规则、测试或 hook 能挡下同一个错——
  改提新增检查，错误讯息写清楚原因与正确做法，不进知识库）。每条提案带
  「通用性」行（为何不只对这一处成立）。页内每条规则最多一个例子，正文不写
  commit 编号、单号清单、日期、「哪几处已修」。
- **试验／路线结论一律记**：做完不论采用、放弃或带限制上线，删试验分支前先提案一页 Decision
  （问题／试了什么／结果／为何没采用或有什么限制／下次从哪接；分支与 commit 放 sources）。
- **知识库进 git 时，知识页一律并回主线**，不跟功能分支走——在分支上写的知识页，别的对话看不到。
- **提案前先查重**：过了门槛的候选 → 先跑 wiki plugin 的 `scripts/wiki-search.js <关键字...>`
  并读命中的小节（只看档名/索引不算查过）；已有页/小节涵盖 → 改提「扩写该页该节」（只收新规则，不收新例子）。
  每条「Wiki 建议」须带「查重」行（搜了什么 → 命中哪页哪节 → 结论）。
- **任务进度/待办**＝`.claude/state/`（不进 git、任务完结即删档）。一个任务一档，只写
  现况／下一步／待用户决定／相关路径，**整份覆写、不往下追加**，`stateMaxKB` 内（预设 10 KB）；不放长期规则
  （写进本档）、不叫人去读另一份进度档。接续某任务只读那一份。结论先提案进知识库再删档。
- **新计划书**先跑 `wiki-search.js` 查以前有没有试过、定过，结果写进计划书的「既有知识」段。
- **文件草稿**＝`docs/wip/`（不进 git、不受 lint 管）。定稿后走「Wiki 建议」提案进知识库，
  草稿即删。
- **memory 停用**：知识写 docs/knowledge/、进度写 .claude/state/，不写 memory（plugin
  闸门会挡）。
<!-- wiki-plugin:end -->
