# 圖片按鈕、輸入框提示、寫作面板在網站小視窗裡能用（P13）

自己寫的計畫（沒有用 Antigravity 草案）。

## 既有知識
- `docs/knowledge/pitfalls/injected-ui-inside-site-dialogs.md`：搬進使用者剛操作的那個元素、避開可點的元素、搬進去期間擋冒泡、popover 放最上層、失敗退回最外層並記下不再試。沿用。
- `plans/yakuru-sel-dialog.md`：反白翻譯已照這套做（`dialogKind`、`dialogHomeOf`、`homeHost`、`homeFor`、`homeBack`、`homeEvicted`）。

## 真實網站重現（獨立 Edge，截圖看過）
- 寫作面板：Radix 點面板就關掉小視窗；Radix、GitHub 搜尋、jQuery UI、Bootstrap、MUI 的焦點陷阱把焦點搶回去，打不了字（Radix 會蓋掉原欄位內容、Bootstrap 按空白鍵就關）；按 Esc 關掉的是網站小視窗；原生 `showModal()`（Starlight）裡面板被壓住。
- 輸入框提示：Radix 點提示就關；原生 `showModal()` 看不到。
- 圖片「譯」：原生 `showModal()` 燈箱（Fancybox、react-medium-image-zoom）看不到也點不到；其他 8 站正常。

## 目標
三個功能在上述網站的小視窗裡看得到、點得到、打得了字，小視窗不會因此關掉；不在小視窗裡時行為與現在完全相同。

## 步驟
1. 把反白的搬家邏輯抽成共用的 `createDialogHome({ doc, computed, host, diag, name })`（放在 `startSelection` 之前，回傳 `homeFor(anchor)`、`back()`、`evicted()`、`inside()`），反白改用它，行為與診斷名稱不變（既有反白測試一條都不改）。
2. **輸入框提示**：`showTip(el)` 時 `homeFor(el)`；提示收起時 `back()`；搬進去期間擋點擊類事件冒泡；宿主被網站清掉時照反白退回。
3. **寫作面板**：`openPanel` 時以「開面板前的焦點元素」（`ctx.target` 的元素，沒有就用 `doc.activeElement`）呼叫 `homeFor`，先搬再 `focus()`；關面板、收提示時 `back()`。宿主在小視窗的子樹裡，焦點陷阱就會認成裡面。面板開著時 Esc 只關面板、不傳給網站（window 捕獲階段停掉，keydown 與對應的 keyup）；面板關著時 Esc 不碰。`closePanel` 的 `hadFocus` 改成看宿主所在的根（`getRootNode().activeElement`），宿主搬進網站的 open shadow root 時也判得出來；其餘插回與焦點還原照舊。小視窗在面板開著時被關掉或移除 → 面板搬回最外層、內容（草稿、結果）留著、插入目標失效照現有處理。
4. **圖片**：一個宿主管所有圖（按鈕、狀態、已翻好的疊圖），所以只在滑過的圖片位於「原生 modal dialog 或開著的 popover」（最上層）裡才搬，其他小視窗現在就正常、不動。滑過的圖或還有疊圖／狀態的圖離開那個 dialog、dialog 關掉時搬回；搬進去期間，dialog 外面的圖的疊圖不可蓋到 dialog 上面（隱藏到搬回為止）。頁面上下捲動、還原、下一張的行為不變。分享分頁擷取進行中或正要開始時不搬、已搬的先搬回（`tabTargetOf` 會把含宿主的容器排除，搬進去會讓擷取換路）。
5. 宿主從 `<html>` 搬走後，其他地方認宿主的判斷（id 比對、`isWriteHost`、`skipForContext`、網頁翻譯的 MutationObserver 略過自己的節點）要仍然成立；不可因搬家觸發網頁重翻。

## 不做什麼
- 沒有任何標記的自製彈窗不處理（同反白）；不改快捷鍵、面板外觀與位置；不改 iframe 跨框架；不改版本號。

## 測試方式
- 先寫會失敗的測試：輸入框提示與寫作各有「在 role=dialog／原生 dialog 裡 → 宿主搬進去、popover 開著、關掉後搬回」「不在小視窗裡 → 宿主仍在最外層、沒有 popover」「瀏覽器不支援 popover／被網站清掉 → 退回」；寫作另有「先搬再對焦」「Esc 只關面板」「小視窗被移除時草稿還在」「open shadow root 裡開、關、插入後焦點正確」；圖片：`showModal()` 與開著的 popover 裡搬；`role=dialog`、非 modal 的 `<dialog open>` 不搬；關掉後搬回；不支援 popover 時退回；外面的疊圖不蓋到 dialog 上；分享分頁擷取中不搬、開始擷取前搬回。
- 獨立 Edge 重跑重現過的網站，截圖看：Radix、GitHub 搜尋、jQuery UI、Bootstrap、MUI、Starlight、Fancybox、react-medium-image-zoom；另抽原本正常的 PhotoSwipe、shadcn/ui、react.dev 與一般頁面各一次。反白在 Bootstrap Modal 再看一次。

## 風險與未知
- 網站用 React 等框架重建小視窗內容時會把宿主清掉：退回最外層，草稿仍在記憶裡（宿主元素本身沒銷毀）。
- 宿主搬動時 textarea 的焦點與選取會掉：搬完再對焦。

## 審查紀錄
- Codex 審計畫 1 次：3 條（分享分頁擷取的容器、open shadow root 的焦點還原、圖片測試矛盾）都成立，已改進上面的步驟。

## 實作後補充
- 步驟 3：焦點不在小視窗裡時（落在小視窗的外層容器、`body` 或沒有焦點），另找看得見、擋住頁面的小視窗：`:modal`、佔到畫面中心的 `aria-modal=true`，或背後有整頁背景層的；cookie 橫幅這類不搬。從不能插入的欄位（email）叫出時，關面板也把焦點還給它。
- 步驟 4：搬進最上層後，「譯」會蓋過網站的工具列。預設角被可點的控制項擋住就換角（右上、右下、左上、左下），換過不搬回、下一張沿用；四角都被擋才用原位，之後每次檢查重新找。
- 反白：選取結尾落在 `user-select: none` 的字時跳過，定位與搬家都用修過結尾的範圍；送翻的文字與前後文不變。
