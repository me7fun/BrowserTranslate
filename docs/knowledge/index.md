# 知识库索引

本目录是专案知识库（OKF 格式：markdown + frontmatter）。两层索引：**本档只列主题**；查某主题下有哪些页，读对应的 `index-<slug>.md`。

维护规则、frontmatter 规格、写入政策见 wiki plugin 手册（`plugins/wiki/skills/review/reference.md`）；页面历史用 `git log` 查，无变更日志档。

## type 分类（每页 frontmatter 的 `type` 字段）

`type` 回答「这是什么**种类**的文件」；`tags` 回答「关于什么**主题**」——两个轴不可混用。

| type | 主述长什么样 | 例 |
|---|---|---|
| `Pitfall` | 「做 X 会踩到 Y」 | 坑与根因 |
| `Guide` | 「怎么做 X」步骤式 | SOP、流程 |
| `Reference` | 「X 是怎么运作的 / 在哪里」 | 系统说明、工具位置 |
| `Decision` | 「为什么这样做、为什么不用 Y」 | 设计决策纪录 |

## 主题

<!-- 预置 4 个通用主题，可直接开工；按专案需要改名/增删（步骤见手册 §六）。 -->

| 主题 | 页数 | 子索引 | 关键字 |
|---|---|---|---|
| 架构 | 0 | [index-architecture.md](index-architecture.md) | 架构, architecture, 分层, 模块, 依赖, 初始化, 启动 |
| 对接与整合 | 1 | [index-integrations.md](index-integrations.md) | api, server, 对接, 第三方, sdk, 协议, 栏位, claude-cli, 思考, 耗时, 输出格式, json-schema, 程式检查, 圖片輸入, 讀圖, 提示快取, 啟動時間, 預熱, effort, Haiku, API 金鑰, ANTHROPIC_API_KEY, auth status, 登入狀態, 額度, 計費, 費用, 花費, 重試 |
| 坑与排错 | 32 | [index-pitfalls.md](index-pitfalls.md) | 坑, pitfall, bug, 根因, 排错, debug, 陷阱, 测试盲区, 跳过参数, 没测到, 替身, 安装脚本, 油猴, 并行, 排队, 模型输出, 后处理, 沙箱, 隔离, 载入器, 自动更新, 译文样式, 字色, 对比, 深色网站, 输入框, 元素被换, 每格必填, 拆词, 对位, 虚词, 验收, 真实网站, 自制测试页, 先查原文, 短字串, 惯用说法, 改变原意, 符号遗漏, 片段, 问题类型, 回归清单, 图示字型, 连字, 略过, 快取验证, 填错格, 储存值, 跨框架, 时好时坏, 规则式判断, 启发式, 对抗式审查, 收敛, 已知不处理, 安全方向, 显示卡, GPU, CUDA, 第一次执行, 运算核心编译, 驱动快取, ComputeCache, 载入逾时, 暖机, llama.cpp, captureStream, 跨网域, 输入法, IME, 连按, CRLF, autocrlf, .gitattributes, 疊圖, 背景圖, CSP, canvas, 对话框, 小视窗, 点外面关闭, popover, 浮动按钮, 测试埠, Element Capture, restrictTo, 分享分頁, getDisplayMedia, captureTime, 影格, 跟讀, 捲動, 落後, 慢一拍, 疊層, 收樣本, 本機伺服器, 127.0.0.1, 表單送出, 頂層導航, 算分工具, 評測, 分母, 缺頁, 參考答案, 滿分測試, heredoc, 互動模式, REPL, 背景執行, 標準輸入, stdin, Git Bash, WinError 123, JSON.parse, 錯誤訊息, 外洩, 重試提示, 提示注入, PowerShell, cmd, 編碼, 字碼頁, 亂碼, UTF-8, chcp, transformers, PyTorch, kernels, llama-server, stderr, 管線塞住, CUDA_VISIBLE_DEVICES, device_count, mem_get_info, NVML, 顯示記憶體, 顯存, OpenCV, GaussianBlur, 高斯模糊, 記憶體, 焦點陷阱, Esc, 三連點, user-select, worktree, 空資料夾, 刪不掉, app-server-broker, Codex, 背景對話, SendMessage, 傳話, resume, 沒有 pid |
| 流程與發版 | 2 | [index-workflow.md](index-workflow.md) | 流程, SOP, 發版, 升版, 版本號, 打包, 安裝檔, make-release, Inno Setup, ISCC, tar, MIN_SCRIPT_VERSION, 推主線, 測試伺服器, 隔離, 測試埠, IMT_TEST_MODE, 沒登入, 沒裝元件, 只用處理器, 轉接檔, stop.flag |
| 决策 | 31 | [index-decisions.md](index-decisions.md) | 决策, decision, 为什么, 取舍, 方案, 弃用, 圖片翻譯, OCR, 本機找字, 本機讀字, 讀字模型, manga-ocr, PaddleOCR-VL, mit48px, 振假名, 直排, 混用, RapidOCR, 擦字重畫, 漫畫, 兩段式, 找字模型, comic-text-detector, RT-DETR, 框外字, 收緊框, 切塊, 擦字模型, inpainting, LaMa, 網點, 遮罩, 權重授權, manga-image-translator, 即時字幕, Whisper, 伺服器代抓, 安全邊界, 寫作面板, 元件安裝, Google翻譯, 端點, 頁面標題, 長段落, 切句, 廣告跳轉, seek, iframe, 測試圖, 授權, 微調, LoRA, 訓練, PLaMo, 分享分頁, 跟讀, Element Capture, cropTo, 藏譯圖, 閃回, 漫畫本機翻譯, 不靠 Claude, 常駐行程, 快取鍵, 擬聲, 不翻的字, Windows 警告, SmartScreen, 簽章, 下載標記, Zone.Identifier, 安裝檔, 信譽, SignPath, 作品譯名, 專有名詞, 上網查, 整條驗收, 前後文, 模型授權, 訓練資料, Manga109, codex, agy, Antigravity, GPT, Gemini, 其他 AI, API 金鑰, 長圖, 切段, 圖片太大, 條漫, 設定, 存檔, 即時套用, 重翻, 用量, 翻譯引擎, 分流, 一般圖片, 整頁一次翻, 分塊, 格線, 貼字, 標音, 注音, ruby, 手寫, 漏翻, Manga109-s, 放大上限, 換欄, 沒登入, 影片字幕, 字幕檔, 併格, 拆格, 反白, 選取, 僅譯文, 讀回原文, 韓漫, webtoon, 韓文, 跨圖對話框, 接圖, 漸層, 漏擦, 固定說明, 縮短提示詞, 省花費, 遊戲翻譯, Steam, Unity, XUnity, BepInEx, 譯文檔, 對照檔, 字型包, TextMesh Pro, 截遊戲視窗, 外掛端點, 專用碼, Sec-Fetch-Site, 第二個讀字器, 微調權重, 收樣本, robots, 使用條款, 自動收集 |
