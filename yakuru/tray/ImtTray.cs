// Yakuru 系統匣啟動器的核心（plans/imt-lite-distribution.md 階段 1）。由 imt-tray.ps1 以 Add-Type 編譯載入。
// Windows PowerShell 5.1 的 Add-Type 用 C# 5：不能用字串內插、?.、=> 成員。
//
// - Logic：純函式（狀態判斷、自動重啟上限），test/tray.test.js 直接呼叫。
// - Supervisor：啟動器是伺服器的父行程。啟動 node server.js（IMT_TRAY_CONTROL=1）、把輸出寫進紀錄檔（有上限、輪替）、
//   帶通行碼查既有的 /api/status 當健康檢查、經標準輸入送 stop 優雅關閉（逾時才結束這一個 node 行程，不砍樹）、
//   異常結束時先跑 node instance.js --cleanup 確認殘留清乾淨，才在上限內自動重啟。
// - 子行程不另外處理：Windows 上 node 的非 detached 子行程（含 venv 的孫行程）在 node 結束時由系統一起結束；
//   萬一留下，由 instance.js 依實例 marker 清。
// - 檢查更新與更新（plans/imt-lite-dist-stage3.md 3d）：UpdateLogic、Stager、HttpFetcher、Updater（交易）、UpdateController（給 imt-tray.ps1 用），
//   在檔案後半。編譯要參考 System.Web.Extensions 與 System.IO.Compression。

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace ImtTray
{
    public enum TrayState { Starting, Running, Unresponsive, Stopped, Crashed, External }

    public static class Logic
    {
        public const int StartTimeoutMs = 60000;   // 啟動中最多 60 秒，超過還沒健康過 → 無回應
        public const int MaxFails = 3;             // 健康檢查連續失敗 3 次 → 無回應
        public const int RestartLimit = 3;         // 自動重啟最多 3 次／10 分鐘
        public static readonly TimeSpan RestartWindow = TimeSpan.FromMinutes(10);

        // alive：行程活著；userStopped：使用者按了停止（或還沒啟動過）；everHealthy：這次啟動後健康檢查成功過；
        // external：連接埠被別的（不是本啟動器啟動的）伺服器占用
        public static TrayState Compute(bool alive, bool userStopped, bool everHealthy, double msSinceStart, int consecutiveFails, bool external)
        {
            if (!alive)
            {
                if (external) return TrayState.External;
                return userStopped ? TrayState.Stopped : TrayState.Crashed;
            }
            if (!everHealthy) return msSinceStart < StartTimeoutMs ? TrayState.Starting : TrayState.Unresponsive;
            return consecutiveFails >= MaxFails ? TrayState.Unresponsive : TrayState.Running;
        }

        // ---- 資料位置（config.json 與快取放哪裡）：和 yakuru/data-dir.js 同一條規則，兩份用同一張案例表測
        // （test/fixtures/data-dir-cases.json；改規則時兩邊與案例表一起改）----
        // 1. IMT_DATA_DIR 是絕對路徑 → 照原樣用；2. 程式目錄有 release.json → %LOCALAPPDATA%\Yakuru\data（沒有 LOCALAPPDATA → 程式目錄）；
        // 3. 都沒有（git clone 的開發環境）→ 程式目錄
        // 「絕對路徑」只認磁碟代號＋斜線（C:\、C:/）與網路路徑（\\主機、//主機）；C:data、\data 不算（Path.IsPathRooted 會算，所以不用它）。
        // 另外不認 \\?\、\\.\ 前綴（PowerShell 5.1 的 .NET 會丟例外）與某一段名稱以 . 或空白結尾的路徑（.NET 會正規化掉、Node 不會）；
        // 剛好是 . 或 .. 的段不算（兩邊解析成同一個路徑）
        public static bool IsAbsoluteDataDir(string p)
        {
            if (string.IsNullOrEmpty(p)) return false;
            bool drive = p.Length >= 3 && IsAsciiLetter(p[0]) && p[1] == ':' && IsSlash(p[2]);
            bool unc = p.Length >= 3 && IsSlash(p[0]) && IsSlash(p[1]) && !IsSlash(p[2]);
            if (!drive && !unc) return false;
            if (unc && p.Length >= 4 && (p[2] == '?' || p[2] == '.') && IsSlash(p[3])) return false;
            foreach (string seg in p.Split('\\', '/'))
            {
                if (seg.Length == 0 || seg == "." || seg == "..") continue;
                if (seg[seg.Length - 1] == '.' || seg[seg.Length - 1] == ' ') return false;
            }
            return true;
        }

        // IMT_DATA_DIR 有設（不是空字串）但不認 → true（啟動時記一行警告；和 data-dir.js 的 envDataDirRejected 相同）
        public static bool EnvDataDirRejected(string v)
        {
            return !string.IsNullOrEmpty(v) && !IsAbsoluteDataDir(v);
        }

        static bool IsAsciiLetter(char c) { return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z'); }
        static bool IsSlash(char c) { return c == '\\' || c == '/'; }

        // source：env｜release｜release-no-localappdata｜program（和 data-dir.js 的 resolveDataDir 相同）
        public static string ResolveDataDir(string programDir, string envDataDir, bool releaseExists, string localAppData, out string source)
        {
            if (IsAbsoluteDataDir(envDataDir)) { source = "env"; return envDataDir; }
            if (releaseExists)
            {
                if (!string.IsNullOrEmpty(localAppData))
                {
                    source = "release";
                    return localAppData.TrimEnd('\\', '/') + "\\Yakuru\\data";
                }
                source = "release-no-localappdata";
                return programDir;
            }
            source = "program";
            return programDir;
        }

        // 照目前的環境變數與程式目錄算出設定檔的位置
        public static string ConfigPathFor(string programDir)
        {
            string source;
            string dir = ResolveDataDir(programDir,
                Environment.GetEnvironmentVariable("IMT_DATA_DIR"),
                File.Exists(Path.Combine(programDir, "release.json")),
                Environment.GetEnvironmentVariable("LOCALAPPDATA"),
                out source);
            return Path.Combine(dir, "config.json");
        }

        // 設定檔裡的連接埠：和伺服器一樣只收 1024–65535 的整數，不合就用 8787（伺服器載入時也改用預設值 8787）。
        // JSON 的 9000.0、9e3 在 Node 是整數 9000，在 JavaScriptSerializer 是 Decimal／Double：整數值的 long／decimal／double 都收
        public static int PortFromConfig(object v)
        {
            double d;
            if (v is int) d = (int)v;
            else if (v is long) d = (long)v;
            else if (v is decimal)
            {
                decimal m = (decimal)v;
                if (m != decimal.Truncate(m)) return 8787;
                if (m < 1024m || m > 65535m) return 8787;
                return (int)m;
            }
            else if (v is double) d = (double)v;
            else return 8787;
            if (double.IsNaN(d) || double.IsInfinity(d) || d != Math.Floor(d) || d < 1024 || d > 65535) return 8787;
            return (int)d;
        }

        // ---- 啟動器的身分（plans/imt-lite-dist-stage3.md 3b）----
        // git clone（程式目錄沒有 release.json）：mutex、紀錄檔名、開機啟動的名稱都帶程式目錄的雜湊（不同資料夾各自一個圖示），
        //   開機啟動的指令是 wscript.exe "<tray\imt-tray.vbs>" "<程式目錄>"——和階段 1 一字不差（已經寫進登錄的項目繼續有效）。
        // 公開版（有 release.json）：版本資料夾每次更新都換，所以 mutex 與紀錄檔名用固定字串；
        //   開機啟動指向版本資料夾外面的固定入口 app\launch.vbs（launcher；更新後才不會指到舊資料夾）。
        //   沒有 launch.vbs（解開 zip 直接跑 tray\imt-tray.vbs）時退回 git clone 的指令寫法，名稱照樣用固定的。
        public const string ReleaseMutexName = "Local\\yakuru-tray-release";
        public const string ReleaseLogFileName = "server-release.log";
        public const string ReleaseRunName = "yakuru-tray";

        // 程式目錄轉小寫後 UTF-8 的 SHA1 前 6 個位元組（12 個十六進位字）
        public static string DirHash(string serverDir)
        {
            using (System.Security.Cryptography.SHA1 sha = System.Security.Cryptography.SHA1.Create())
            {
                byte[] h = sha.ComputeHash(Encoding.UTF8.GetBytes(serverDir.ToLowerInvariant()));
                StringBuilder sb = new StringBuilder();
                for (int i = 0; i < 6; i++) sb.Append(h[i].ToString("x2"));
                return sb.ToString();
            }
        }

        public static TrayIdentity Identity(string serverDir, bool releaseExists, string trayVbs, string launcher)
        {
            TrayIdentity id = new TrayIdentity();
            id.Release = releaseExists;
            string fallbackCmd = "wscript.exe \"" + trayVbs + "\" \"" + serverDir + "\"";
            if (releaseExists)
            {
                id.MutexName = ReleaseMutexName;
                id.LogFileName = ReleaseLogFileName;
                id.RunName = ReleaseRunName;
                id.RunCommand = string.IsNullOrEmpty(launcher) ? fallbackCmd : "wscript.exe \"" + launcher + "\"";
                return id;
            }
            string hash = DirHash(serverDir);
            id.MutexName = "Local\\yakuru-tray-" + hash;
            id.LogFileName = "server-" + hash + ".log";
            id.RunName = "yakuru-tray-" + hash;
            id.RunCommand = fallbackCmd;
            return id;
        }

        // node 的找法：參數指定（launch.vbs 傳來的 app\node\node.exe）而且檔案在 → 用它；否則 PATH 上的；都沒有 → null
        public static string PickNode(string paramNode, bool paramExists, string pathNode)
        {
            if (!string.IsNullOrEmpty(paramNode) && paramExists) return paramNode;
            if (!string.IsNullOrEmpty(pathNode)) return pathNode;
            return null;
        }

        public static bool CanAutoRestart(IList<DateTime> history, DateTime now)
        {
            int n = 0;
            foreach (DateTime t in history) if (now - t < RestartWindow) n++;
            return n < RestartLimit;
        }

        // 健康檢查失敗的原因分類（狀態列顯示用）
        public static string ClassifyFailure(Exception e)
        {
            WebException we = e as WebException;
            if (we != null)
            {
                if (we.Status == WebExceptionStatus.Timeout) return "逾時";
                if (we.Status == WebExceptionStatus.ConnectFailure) return "連不上";
                HttpWebResponse r = we.Response as HttpWebResponse;
                if (r != null)
                {
                    int code = (int)r.StatusCode;
                    if (code == 401 || code == 403) return "通行碼不合";
                    return "HTTP " + code;
                }
            }
            return "其他錯誤";
        }

        // 伺服器這次沒有實例（/api/status 的 instance.ok=false）時選單上的說明：本機模型與語音辨識這次不會啟動，要重新啟動伺服器。
        // hasInstance：回應裡有 instance 這一欄（舊伺服器沒有）；實例正常、沒有這一欄 → null（不顯示）
        public static string InstanceNotice(bool hasInstance, bool ok, string reasonCode)
        {
            if (!hasInstance || ok) return null;
            if (reasonCode == "CLEANUP_INCOMPLETE") return "本機模型與語音辨識這次沒啟動：上次的模型行程沒清乾淨，請按「重新啟動」；還是一樣請按「看紀錄」";
            return "本機模型與語音辨識這次沒啟動：寫不了執行紀錄檔，排除後請按「重新啟動」";
        }
    }

    public class TrayIdentity
    {
        public bool Release;          // 程式目錄有 release.json（公開版）
        public string MutexName;      // 單一實例的具名 mutex
        public string LogFileName;    // %LOCALAPPDATA%\Yakuru\logs\ 底下的伺服器紀錄檔名
        public string RunName;        // HKCU\…\Run 的值名稱
        public string RunCommand;     // HKCU\…\Run 的值（開機時執行的指令）
    }

    public class Snapshot
    {
        public TrayState State;
        public bool Stopping;
        public int Port;
        public string ScriptVersion;
        public string Plamo;
        public string Whisper;
        public string InstanceNotice;    // 伺服器這次沒有實例時的說明（有值 → 選單多一列）
        public string LastFailReason;
        public DateTime? LastOk;
        public int? LastExitCode;
        public DateTime? LastExitAt;
        public bool ForcedKill;
        public string Leftover;          // 異常結束後殘留沒清乾淨的說明（有值 → 不自動重啟）
        public bool RestartLimited;      // 自動重啟次數用完
        public int ExitSerial;           // 每次異常結束 +1（介面據此只跳一次氣泡通知）
        public string LogPath;
        public string[] Tail;
    }

    public class Supervisor
    {
        const int StopWaitMs = 15000;
        const long LogMaxBytes = 2 * 1024 * 1024;
        const int TailLines = 200;

        readonly object lk = new object();
        readonly object logLk = new object();   // 寫紀錄檔另一把鎖：寫檔慢時不卡住 Snap（介面每秒呼叫）
        readonly ManualResetEvent stopDone = new ManualResetEvent(true);
        readonly string nodePath;
        readonly string serverDir;
        readonly string logPath;
        readonly Queue<string> tail = new Queue<string>();
        readonly List<DateTime> restarts = new List<DateTime>();
        Process proc;
        bool userStopped = true;
        bool stopping;
        bool external;
        bool everHealthy;
        DateTime startedAt;
        int fails;
        string lastFailReason;
        DateTime? lastOk;
        int? lastExitCode;
        DateTime? lastExitAt;
        bool forcedKill;
        string leftover;
        bool restartLimited;
        int exitSerial;
        string plamo;
        string whisper;
        string instanceNotice;
        int port = 8787;
        Timer health;
        int gen;

        public Supervisor(string nodePath, string serverDir, string logPath)
        {
            this.nodePath = nodePath;
            this.serverDir = serverDir;
            this.logPath = logPath;
            Directory.CreateDirectory(Path.GetDirectoryName(logPath));
            health = new Timer(HealthTick, null, Timeout.Infinite, Timeout.Infinite);
        }

        // ---- 設定（每次用時重讀：第一次啟動時 config.json 由伺服器建立；使用者可能改 port）----
        // 位置照資料位置規則（Logic.ConfigPathFor）：公開版在 %LOCALAPPDATA%\Yakuru\data，開發環境在程式目錄
        Dictionary<string, object> ReadConfig()
        {
            try
            {
                string json = File.ReadAllText(Logic.ConfigPathFor(serverDir), Encoding.UTF8);
                return new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(json);
            }
            catch { return null; }
        }

        int ConfiguredPort()
        {
            Dictionary<string, object> c = ReadConfig();
            object v;
            if (c != null && c.TryGetValue("port", out v)) return Logic.PortFromConfig(v);
            return 8787;
        }

        string Token()
        {
            Dictionary<string, object> c = ReadConfig();
            object v;
            if (c != null && c.TryGetValue("token", out v) && v is string) return (string)v;
            return null;
        }

        public string ScriptVersion()
        {
            try
            {
                string p = Path.Combine(serverDir, "userscript", "translate.user.js");
                using (StreamReader r = new StreamReader(p, Encoding.UTF8))
                {
                    for (int i = 0; i < 40; i++)
                    {
                        string line = r.ReadLine();
                        if (line == null) break;
                        int k = line.IndexOf("@version");
                        if (k >= 0) return line.Substring(k + 8).Trim();
                    }
                }
            }
            catch { }
            return null;
        }

        // 程式（發佈）版本（plans/imt-lite-version-split.md 包 3）：程式目錄的 release.json 是檔案 → 公開版，讀它的 version；
        // 不是（git clone）→ 讀 package.json 的 version。不合 x.y.z、讀不到都回 null，不退回腳本的 @version。
        // 規則和伺服器的 readCurrentVersion() 相同（release.json 在但無效 → null，不改讀 package.json）
        public string AppVersion()
        {
            return UpdateLogic.ReadAppVersion(serverDir, File.Exists(Path.Combine(serverDir, "release.json")));
        }

        static bool PortInUse(int p)
        {
            try
            {
                using (TcpClient c = new TcpClient())
                {
                    IAsyncResult ar = c.BeginConnect("127.0.0.1", p, null, null);
                    if (!ar.AsyncWaitHandle.WaitOne(500)) return false;
                    c.EndConnect(ar);
                    return true;
                }
            }
            catch { return false; }
        }

        // ---- 紀錄檔 ----
        void Log(string line)
        {
            lock (lk)
            {
                tail.Enqueue(line);
                while (tail.Count > TailLines) tail.Dequeue();
            }
            lock (logLk)
            {
                try
                {
                    FileInfo fi = new FileInfo(logPath);
                    if (fi.Exists && fi.Length > LogMaxBytes)
                    {
                        string old = logPath + ".1";
                        if (File.Exists(old)) File.Delete(old);
                        File.Move(logPath, old);
                    }
                    File.AppendAllText(logPath, line + Environment.NewLine, Encoding.UTF8);
                }
                catch { }
            }
        }

        void TrayLogLocked(string msg) { TrayLog(msg); }   // lock 可重入：拿著 lk 時呼叫也安全

        void TrayLog(string msg)
        {
            Log("[tray] " + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " " + msg);
        }

        // 啟動器啟動的一律是正式伺服器：測試用的環境變數（server.js 的 IMT_TEST_*、instance.js 的 IMT_RUN_DIR）不往下傳，
        // 啟動器自己的環境裡就算殘留這些變數，也不會把設定檔、快取、連接埠、實例檔帶到別處。
        // IMT_DATA_DIR 不在這張表裡、照樣往下傳：它是正式的資料位置規則（啟動器自己讀設定檔也照它找，兩邊才會讀同一份）
        static readonly string[] TestEnvNames = { "IMT_TEST_MODE", "IMT_TEST_CONFIG", "IMT_TEST_CACHE", "IMT_TEST_PORT", "IMT_RUN_DIR" };

        static void DropTestEnv(ProcessStartInfo psi)
        {
            foreach (string name in TestEnvNames) psi.EnvironmentVariables.Remove(name);
        }

        // ---- 啟動 ----
        // 回 false：已在跑、或連接埠被別的伺服器占用（狀態變「已有另一個伺服器」）
        public bool Start()
        {
            lock (lk) { if (proc != null || stopping) return false; }
            int cfgPort = ConfiguredPort();
            bool inUse = PortInUse(cfgPort);   // 連線測試最多 0.5 秒：不拿著鎖做
            lock (lk)
            {
                if (proc != null || stopping) return false;
                port = cfgPort;
                if (inUse)
                {
                    external = true;
                    userStopped = true;
                    TrayLog("連接埠 " + port + " 已被占用（不是由圖示啟動的伺服器），不重複啟動");
                    return false;
                }
                external = false;
                string envDataDir = Environment.GetEnvironmentVariable("IMT_DATA_DIR");
                if (Logic.EnvDataDirRejected(envDataDir))
                    TrayLog("IMT_DATA_DIR 不是可用的絕對路徑，已忽略（照下一條規則找設定與快取）：" + envDataDir);
                ProcessStartInfo psi = new ProcessStartInfo(nodePath, "server.js");
                psi.WorkingDirectory = serverDir;
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                psi.RedirectStandardInput = true;
                psi.RedirectStandardOutput = true;
                psi.RedirectStandardError = true;
                psi.StandardOutputEncoding = Encoding.UTF8;
                psi.StandardErrorEncoding = Encoding.UTF8;
                psi.EnvironmentVariables["IMT_TRAY_CONTROL"] = "1";
                DropTestEnv(psi);
                Process p = new Process();
                p.StartInfo = psi;
                p.EnableRaisingEvents = true;
                p.OutputDataReceived += delegate(object s, DataReceivedEventArgs e) { if (e.Data != null) Log(e.Data); };
                p.ErrorDataReceived += delegate(object s, DataReceivedEventArgs e) { if (e.Data != null) Log(e.Data); };
                int myGen = ++gen;
                p.Exited += delegate(object s, EventArgs e) { OnExited(p, myGen); };
                try
                {
                    p.Start();
                }
                catch (Exception e)
                {
                    TrayLog("無法啟動 node：" + e.Message);
                    userStopped = false;
                    lastExitCode = null;
                    lastExitAt = DateTime.Now;
                    exitSerial++;
                    return false;
                }
                proc = p;
                p.StandardInput.AutoFlush = true;
                p.BeginOutputReadLine();
                p.BeginErrorReadLine();
                userStopped = false;
                everHealthy = false;
                fails = 0;
                lastFailReason = null;
                forcedKill = false;
                leftover = null;
                plamo = null;
                whisper = null;
                instanceNotice = null;
                startedAt = DateTime.Now;
                TrayLog("已啟動伺服器 pid=" + p.Id + "（" + serverDir + "）");
                health.Change(2000, Timeout.Infinite);
                return true;
            }
        }

        void OnExited(Process p, int myGen)
        {
            bool crashed;
            lock (lk)
            {
                crashed = FinishExitLocked(p, myGen);
            }
            if (crashed) ThreadPool.QueueUserWorkItem(delegate { AutoRestart(); });
        }

        // 記下結束（OnExited 與 Stop 都會呼叫，先到的算；回 true＝異常結束）。呼叫端要拿著 lk
        bool FinishExitLocked(Process p, int myGen)
        {
            bool crashed;
            {
                if (myGen != gen || proc != p) return false;
                int code = -1;
                try { code = p.ExitCode; } catch { }
                lastExitCode = code;
                lastExitAt = DateTime.Now;
                proc = null;
                health.Change(Timeout.Infinite, Timeout.Infinite);
                crashed = !userStopped && !stopping;
                TrayLogLocked("伺服器已結束，代碼 " + code + (crashed ? "（異常結束）" : ""));
                if (crashed) exitSerial++;
            }
            return crashed;
        }

        void AutoRestart()
        {
            if (autoRestartSuspended)
            {
                TrayLog("更新進行中，不自動重啟（由更新流程決定接下來啟動哪一版）");
                return;
            }
            lock (lk)
            {
                if (!Logic.CanAutoRestart(restarts, DateTime.Now))
                {
                    restartLimited = true;
                    TrayLog("10 分鐘內已自動重啟 " + Logic.RestartLimit + " 次，不再自動重啟");
                    return;
                }
            }
            string err;
            if (!Cleanup(out err))
            {
                lock (lk) { leftover = err; }
                TrayLog("殘留子行程沒清乾淨，不自動重啟：" + err);
                return;
            }
            lock (lk)
            {
                if (proc != null || userStopped) return;   // 清理期間使用者自己按了啟動或停止
                restarts.Add(DateTime.Now);
                restartLimited = false;
            }
            TrayLog("自動重啟");
            Start();
        }

        // node instance.js --cleanup：結束代碼 0＝確認清乾淨
        bool Cleanup(out string err)
        {
            err = null;
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo(nodePath, "instance.js --cleanup");
                psi.WorkingDirectory = serverDir;
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                psi.RedirectStandardOutput = true;
                psi.StandardOutputEncoding = Encoding.UTF8;
                DropTestEnv(psi);
                StringBuilder sb = new StringBuilder();
                using (Process p = new Process())
                {
                    p.StartInfo = psi;
                    p.OutputDataReceived += delegate(object s, DataReceivedEventArgs e) { if (e.Data != null) lock (sb) { sb.AppendLine(e.Data); } };
                    p.Start();
                    p.BeginOutputReadLine();
                    if (!p.WaitForExit(60000)) { try { p.Kill(); } catch { } err = "清理逾時"; return false; }
                    p.WaitForExit();   // 讓非同步讀取讀完
                    if (p.ExitCode == 0) return true;
                    lock (sb) { err = sb.ToString().Trim(); }
                    if (err.Length > 300) err = err.Substring(0, 300);
                    return false;
                }
            }
            catch (Exception e)
            {
                err = e.Message;
                return false;
            }
        }

        // ---- 停止（優雅）：stop 指令 → 等 15 秒 → 只結束這一個 node 行程 ----
        public void Stop()
        {
            Process p;
            int myGen;
            bool waitOther = false;
            lock (lk)
            {
                userStopped = true;
                external = false;
                p = proc;
                myGen = gen;
                if (stopping) waitOther = true;
                else if (p == null) return;
                else { stopping = true; stopDone.Reset(); }
            }
            if (waitOther)
            {
                // 另一個停止正在進行（例如按了停止又按結束）：等它做完（含 15 秒後的強制結束），不要直接回去
                stopDone.WaitOne(StopWaitMs + 10000);
                return;
            }
            try { StopCore(p, myGen); }
            finally
            {
                lock (lk) { stopping = false; }
                stopDone.Set();
            }
        }

        void StopCore(Process p, int myGen)
        {
            TrayLog("送出停止指令");
            try { p.StandardInput.WriteLine("stop"); } catch { }
            bool exited = false;
            try { exited = p.WaitForExit(StopWaitMs); } catch { exited = true; }
            if (!exited)
            {
                TrayLog("15 秒內沒有結束，強制結束 node（只結束這一個行程，可能留下子行程）");
                try { p.Kill(); } catch { }
                try { exited = p.WaitForExit(5000); } catch { exited = true; }
                lock (lk) { forcedKill = true; }
            }
            // 確定結束了就在這裡記下（Exited 事件可能還沒跑完，不等它，Restart 才能立刻再啟動）
            if (exited) lock (lk) { FinishExitLocked(p, myGen); }
        }

        public void Restart()
        {
            Stop();
            lock (lk) { restartLimited = false; leftover = null; }
            if (!Start()) TrayLog("重新啟動失敗（伺服器還沒結束，或連接埠被占用）");
        }

        // ---- 更新流程用（plans/imt-lite-dist-stage3.md 3d；UpdateHost.ForSupervisor 接上）----
        volatile bool autoRestartSuspended;

        // 更新進行中暫停自動重啟（新版或舊版的伺服器異常結束時，由更新流程決定接下來怎麼做）
        public void SuspendAutoRestart(bool on) { autoRestartSuspended = on; }

        public string ServerDir { get { return serverDir; } }

        public void Note(string msg) { TrayLog(msg); }

        // 停伺服器並確認子行程都不在：優雅停止（逾時才結束那一個 node）→ 行程確定結束 → node instance.js --cleanup 回 0。
        // 伺服器本來就沒在跑時只做清理（上一個啟動器留下的伺服器讀到標準輸入結束會自己收尾；殘留的子行程由清理依實例 marker 結束）
        public bool StopConfirmed(out string err)
        {
            Stop();
            lock (lk)
            {
                if (proc != null)
                {
                    int pid = -1;
                    try { pid = proc.Id; } catch { }
                    err = "伺服器停不下來（pid " + pid + "）";
                    TrayLog(err);
                    return false;
                }
            }
            string cerr;
            if (!Cleanup(out cerr))
            {
                err = "伺服器的子行程沒清乾淨：" + cerr;
                TrayLog(err);
                return false;
            }
            err = null;
            return true;
        }

        // 啟動這一版的伺服器、等健康檢查（/api/status 帶通行碼回 200）。逾時、異常結束、連接埠被別人占用都回 false
        public bool StartAndWaitHealthy(int timeoutMs, out string err)
        {
            lock (lk) { restartLimited = false; leftover = null; }
            bool started = Start();
            DateTime t0 = DateTime.Now;
            if (!started)
            {
                Snapshot s0 = Snap();
                if (s0.State == TrayState.External) { err = "連接埠 " + s0.Port + " 被另一個伺服器占用"; return false; }
                if (s0.State != TrayState.Starting && s0.State != TrayState.Running) { err = "伺服器沒能啟動"; return false; }
            }
            while ((DateTime.Now - t0).TotalMilliseconds < timeoutMs)
            {
                Snapshot s = Snap();
                if (s.State == TrayState.Running) { err = null; return true; }
                if (s.State == TrayState.Crashed || s.State == TrayState.Stopped || s.State == TrayState.External)
                {
                    err = "伺服器啟動後結束了（代碼 " + (s.LastExitCode.HasValue ? s.LastExitCode.Value.ToString() : "?") + "）";
                    return false;
                }
                if (s.State == TrayState.Unresponsive) { err = "伺服器沒有回應健康檢查（" + (s.LastFailReason ?? "還在啟動") + "）"; return false; }
                Thread.Sleep(200);
            }
            err = "等健康檢查逾時";
            return false;
        }

        internal static void DropTestEnvFor(ProcessStartInfo psi) { DropTestEnv(psi); }

        // ---- 健康檢查：帶通行碼查 /api/status（每次逾時 3 秒；啟動中每 2 秒、之後每 10 秒）----
        void HealthTick(object state)
        {
            int myGen;
            int p;
            lock (lk)
            {
                if (proc == null) return;
                myGen = gen;
                p = port;
            }
            bool ok = false;
            string reason = null;
            string pl = null, wh = null, notice = null;
            try
            {
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + p + "/api/status");
                req.Proxy = null;
                req.Timeout = 3000;
                req.ReadWriteTimeout = 3000;
                string token = Token();
                if (token != null) req.Headers["X-Token"] = token;
                using (HttpWebResponse res = (HttpWebResponse)req.GetResponse())
                using (StreamReader r = new StreamReader(res.GetResponseStream(), Encoding.UTF8))
                {
                    string body = r.ReadToEnd();
                    ok = res.StatusCode == HttpStatusCode.OK;
                    try
                    {
                        Dictionary<string, object> d = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(body);
                        pl = StateOf(d, "plamo");
                        wh = StateOf(d, "whisper");
                        notice = NoticeOf(d);
                    }
                    catch { }
                }
            }
            catch (Exception e)
            {
                reason = Logic.ClassifyFailure(e);
            }
            lock (lk)
            {
                if (myGen != gen || proc == null) return;
                if (ok)
                {
                    everHealthy = true;
                    fails = 0;
                    lastOk = DateTime.Now;
                    plamo = pl;
                    whisper = wh;
                    instanceNotice = notice;
                }
                else
                {
                    fails++;
                    lastFailReason = reason;
                }
                health.Change(everHealthy ? 10000 : 2000, Timeout.Infinite);
            }
        }

        static string StateOf(Dictionary<string, object> d, string key)
        {
            object v;
            if (d == null || !d.TryGetValue(key, out v)) return null;
            Dictionary<string, object> o = v as Dictionary<string, object>;
            object s;
            if (o != null && o.TryGetValue("state", out s)) return s as string;
            return null;
        }

        // /api/status 的 instance：{ ok, reasonCode, reason }
        static string NoticeOf(Dictionary<string, object> d)
        {
            object v;
            if (d == null || !d.TryGetValue("instance", out v)) return null;
            Dictionary<string, object> o = v as Dictionary<string, object>;
            if (o == null) return null;
            object ok, code;
            bool isOk = !(o.TryGetValue("ok", out ok) && ok is bool && !(bool)ok);   // 只有明確的 false 才算沒有實例
            o.TryGetValue("reasonCode", out code);
            return Logic.InstanceNotice(true, isOk, code as string);
        }

        public Snapshot Snap()
        {
            lock (lk)
            {
                Snapshot s = new Snapshot();
                bool alive = proc != null;
                s.State = Logic.Compute(alive, userStopped, everHealthy, (DateTime.Now - startedAt).TotalMilliseconds, fails, external);
                s.Stopping = stopping;
                s.Port = port;
                s.Plamo = plamo;
                s.Whisper = whisper;
                s.InstanceNotice = instanceNotice;
                s.LastFailReason = lastFailReason;
                s.LastOk = lastOk;
                s.LastExitCode = lastExitCode;
                s.LastExitAt = lastExitAt;
                s.ForcedKill = forcedKill;
                s.Leftover = leftover;
                s.RestartLimited = restartLimited;
                s.ExitSerial = exitSerial;
                s.LogPath = logPath;
                s.Tail = tail.ToArray();
                return s;
            }
        }
    }

    // =====================================================================
    // 檢查更新與更新（plans/imt-lite-dist-stage3.md 3d；更新流程的十點見 plans/imt-lite-distribution.md 階段 3，第 9 點以 3d 的「啟動器交接」為準）
    // =====================================================================
    // 公開版的目錄：%LOCALAPPDATA%\Yakuru\app\{ launch.vbs, current.json, update.lock, update.json, versions\<dir>\ }
    // 交易紀錄 update.json 的階段（每進一步先改紀錄再動手；先寫暫存檔再改名）：
    //   staged（新版已放好、照 release.json 核對完整）→ switching（舊版伺服器已停並確認子行程都不在、正在改 current.json 與交接啟動器）
    //   → verifying（新版的啟動器已接手、新版伺服器啟動中）→ committed｜rolledback；
    //   回復時舊版讀不進現在的設定 → rollback-needs-restore（伺服器不啟動，等使用者在選單同意還原更新前的設定備份）。
    // 啟動器交接（伺服器一定是停著的；現有的啟動器持有伺服器的標準輸入，不能換一個啟動器接手正在跑的伺服器）：
    //   舊啟動器寫 switching、改 current.json → 放掉單一實例 → launch.vbs -ResumeUpdate（照 current.json 啟動新版的啟動器）→
    //   不退出，等新啟動器在紀錄寫下「已接手」（handoff.pid＋時間；上限 HandoffTimeoutMs＝30 秒）才退出；等不到 → 自己回復。
    //   新啟動器拿到單一實例 → 寫「已接手」→ verifying → 啟動新版伺服器、等健康檢查 → committed；
    //   失敗 → 停新版並確認 → current.json 改回去 → 同樣交接給舊版的啟動器 → 舊版過 --check-config 與健康檢查 → rolledback。
    //   任何啟動器拿到單一實例後、啟動伺服器之前都先看紀錄（Updater.Resume）：沒收尾就照階段接著做（-ResumeUpdate 與一般啟動同一條路）。
    // 更新鎖 app\update.lock（獨占開啟）：安裝、移除腳本與這裡共用；使用者按的更新拿不到就略過（不等待：移除腳本問使用者時一直拿著）。
    // 測試：UpdateHost 的每個委派（停／啟動伺服器、--check-config、單一實例、launch.vbs、每一步的中斷點）都可以換掉（test/tray-update.test.js）。
    // committed 收尾（Finalize）時把開始功能表、固定移除入口、Windows 的登記同步成新版（UpdateHost.SyncRegistration → 新版的 register.ps1；
    // plans/imt-lite-startmenu-register.md 包 2）：失敗只記紀錄、不影響交易結果；回復不同步（登記只在確定成功時才改）。
    // 這次交易走到 committed、Finalize 返回之後，新版附的腳本版本和更新前不同、而且伺服器還有回應 → 開設定頁（UpdateHost.OpenSettings；
    // plans/imt-lite-version-split.md 包 4）。Finalize 本身不開：committed 後中斷、重開補做收尾時不開。

    public class UpdateError : Exception
    {
        public readonly string Code;
        public UpdateError(string code, string message) : base(message) { Code = code; }
    }

    // 測試用：UpdateHost.Step 回 true 時在那一步「行程死掉」——不做任何收尾（只有 finally 放掉檔案控制代碼，和行程結束一樣）
    public class SimulatedCrash : Exception
    {
        public SimulatedCrash(string step) : base("模擬在這一步中斷：" + step) { }
    }

    public class ReleaseInfo
    {
        public string Version;
        public string ZipName;
        public string ZipUrl;
        public string SumsUrl;
    }

    public class VersionRef
    {
        public string Version;
        public string Dir;      // versions 底下的資料夾名（同版修復是 <版本>-<時間戳>）
        public VersionRef() { }
        public VersionRef(string version, string dir) { Version = version; Dir = dir; }
    }

    public static class UpdateLogic
    {
        // 公開儲存庫（git remote get-url origin）；只有使用者按「檢查更新」時才連
        public const string Repo = "me7fun/BrowserTranslate";
        public const string LatestUrl = "https://api.github.com/repos/" + Repo + "/releases/latest";
        public const string DownloadPathPrefix = "/" + Repo + "/releases/download/";
        public const string SumsName = "SHA256SUMS.txt";
        public const int MaxRedirects = 5;
        static readonly string[] AssetHosts = { "github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com", "github-releases.githubusercontent.com" };
        static readonly System.Text.RegularExpressions.Regex VersionRe = new System.Text.RegularExpressions.Regex(@"^(\d{1,6})\.(\d{1,6})\.(\d{1,6})$");
        static readonly System.Text.RegularExpressions.Regex SegRe = new System.Text.RegularExpressions.Regex(@"^[A-Za-z0-9_][A-Za-z0-9._+-]{0,127}$");
        static readonly System.Text.RegularExpressions.Regex DirRe = new System.Text.RegularExpressions.Regex(@"^[A-Za-z0-9][A-Za-z0-9._+-]*$");
        static readonly System.Text.RegularExpressions.Regex SumRe = new System.Text.RegularExpressions.Regex(@"^([0-9A-Fa-f]{64})\s+\*?(.+)$");

        public static bool IsVersion(string v) { return v != null && VersionRe.IsMatch(v); }

        // 數字逐段比（1.10.0 比 1.9.0 新）；格式不對丟 ArgumentException
        public static int CompareVersions(string a, string b)
        {
            System.Text.RegularExpressions.Match ma = a == null ? null : VersionRe.Match(a);
            System.Text.RegularExpressions.Match mb = b == null ? null : VersionRe.Match(b);
            if (ma == null || !ma.Success) throw new ArgumentException("版本格式不對：" + a);
            if (mb == null || !mb.Success) throw new ArgumentException("版本格式不對：" + b);
            for (int i = 1; i <= 3; i++)
            {
                int x = int.Parse(ma.Groups[i].Value), y = int.Parse(mb.Groups[i].Value);
                if (x != y) return x < y ? -1 : 1;
            }
            return 0;
        }

        // GitHub 的 tag（v0.15.47 或 0.15.47）→ 版本號；看不懂回 null
        public static string VersionFromTag(string tag)
        {
            if (tag == null) return null;
            string t = tag.Trim();
            if (t.StartsWith("v") || t.StartsWith("V")) t = t.Substring(1);
            return IsVersion(t) ? t : null;
        }

        // 網址規則。kind：api（查新版）｜download（下載與轉址後的每一跳）。
        // 正式：一律 https、沒有帳密、預設連接埠；api 只認 api.github.com，download 只認 github.com 與它的發佈檔主機。
        // 測試來源（只有啟動器帶 -UpdateTest 才會用）：只認 http(s)://127.0.0.1 與 localhost
        public static bool UrlAllowed(string url, string kind, bool test)
        {
            Uri u;
            if (string.IsNullOrEmpty(url) || !Uri.TryCreate(url, UriKind.Absolute, out u)) return false;
            if (!string.IsNullOrEmpty(u.UserInfo)) return false;
            string host = u.Host.ToLowerInvariant();
            if (test) return (u.Scheme == "http" || u.Scheme == "https") && (host == "127.0.0.1" || host == "localhost");
            if (u.Scheme != "https" || !u.IsDefaultPort) return false;
            if (kind == "api") return host == "api.github.com";
            return Array.IndexOf(AssetHosts, host) >= 0;
        }

        // releases/latest 的回應 → 版本號、zip 與 SHA256SUMS.txt 的網址（其他欄位一律不讀）
        public static ReleaseInfo ParseLatest(string json, bool test)
        {
            Dictionary<string, object> d = null;
            try { d = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(json); } catch { }
            if (d == null) throw new UpdateError("UPDATE_BAD_RESPONSE", "GitHub 的回應看不懂");
            object tag;
            d.TryGetValue("tag_name", out tag);
            string v = VersionFromTag(tag as string);
            if (v == null) throw new UpdateError("UPDATE_BAD_RESPONSE", "GitHub 上最新一版的版本號看不懂：" + Clip(tag as string));
            ReleaseInfo info = new ReleaseInfo();
            info.Version = v;
            info.ZipName = "yakuru-" + v + ".zip";
            object assets;
            d.TryGetValue("assets", out assets);
            System.Collections.IEnumerable list = assets as System.Collections.IEnumerable;
            if (list != null && !(assets is string))
            {
                foreach (object o in list)
                {
                    Dictionary<string, object> a = o as Dictionary<string, object>;
                    if (a == null) continue;
                    object n, u;
                    a.TryGetValue("name", out n);
                    a.TryGetValue("browser_download_url", out u);
                    if ((n as string) == info.ZipName) info.ZipUrl = u as string;
                    else if ((n as string) == SumsName) info.SumsUrl = u as string;
                }
            }
            if (info.ZipUrl == null || info.SumsUrl == null) throw new UpdateError("UPDATE_BAD_RESPONSE", v + " 這一版沒有附 " + info.ZipName + " 或 " + SumsName);
            foreach (string u in new string[] { info.ZipUrl, info.SumsUrl })
            {
                if (!UrlAllowed(u, "download", test)) throw new UpdateError("UPDATE_UNEXPECTED_HOST", "下載網址不是 GitHub 的發佈檔，已拒絕：" + Clip(u));
                if (!test)
                {
                    Uri x = new Uri(u);
                    if (x.Host.ToLowerInvariant() == "github.com" && !x.AbsolutePath.StartsWith(DownloadPathPrefix, StringComparison.Ordinal))
                        throw new UpdateError("UPDATE_UNEXPECTED_HOST", "下載網址不在這個專案的發佈檔底下，已拒絕：" + Clip(u));
                }
            }
            return info;
        }

        // SHA256SUMS.txt 裡同一個檔名那一行的雜湊（小寫）；沒有回 null
        public static string FindSha256(string sums, string fileName)
        {
            if (sums == null) return null;
            foreach (string raw in sums.Split('\n'))
            {
                System.Text.RegularExpressions.Match m = SumRe.Match(raw.Trim());
                if (m.Success && m.Groups[2].Value.Trim() == fileName) return m.Groups[1].Value.ToLowerInvariant();
            }
            return null;
        }

        // 相對路徑：/ 分隔、每一段是一般檔名（和 install.ps1 的 Test-SafeRelPath 相同：不含 ..、.、反斜線、冒號，不以 / 開頭）
        public static bool IsSafeRelPath(string p)
        {
            if (string.IsNullOrEmpty(p) || p.Length > 200) return false;
            if (p.IndexOf('\\') >= 0 || p.IndexOf(':') >= 0 || p.StartsWith("/")) return false;
            foreach (string seg in p.Split('/'))
                if (seg == "." || seg == ".." || !SegRe.IsMatch(seg)) return false;
            return true;
        }

        // versions 底下的資料夾名（和 launch.vbs 的檢查相同）
        public static bool IsSafeDirName(string d) { return d != null && DirRe.IsMatch(d) && d.IndexOf("..") < 0; }

        // 和 install.ps1 的 Select-VersionDir 相同：不在 → 版本號；已經有了（不原地覆蓋）→ 版本號-時間戳，再撞到加 -2、-3…
        public static string SelectVersionDir(string versionsDir, string version, DateTime now)
        {
            if (!Directory.Exists(Path.Combine(versionsDir, version)) && !File.Exists(Path.Combine(versionsDir, version))) return version;
            string bas = version + "-" + now.ToString("yyyyMMddHHmmss");
            string name = bas;
            int n = 2;
            while (Directory.Exists(Path.Combine(versionsDir, name)) || File.Exists(Path.Combine(versionsDir, name))) { name = bas + "-" + n; n++; }
            return name;
        }

        public static string NewToken() { return Guid.NewGuid().ToString("N").Substring(0, 12); }

        public static string Clip(string s)
        {
            if (s == null) return "（空）";
            return s.Length > 120 ? s.Substring(0, 120) + "…" : s;
        }

        public static string Sha256File(string path)
        {
            using (System.Security.Cryptography.SHA256 sha = System.Security.Cryptography.SHA256.Create())
            using (FileStream fs = File.OpenRead(path))
            {
                byte[] h = sha.ComputeHash(fs);
                StringBuilder sb = new StringBuilder();
                foreach (byte b in h) sb.Append(b.ToString("x2"));
                return sb.ToString();
            }
        }

        internal static Dictionary<string, object> ReadJsonFile(string path)
        {
            return new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(File.ReadAllText(path, Encoding.UTF8));
        }

        internal static string Str(Dictionary<string, object> d, string key)
        {
            object v;
            return d != null && d.TryGetValue(key, out v) ? v as string : null;
        }

        internal static long? Long(object v)
        {
            if (v is int) return (int)v;
            if (v is long) return (long)v;
            if (v is decimal) { decimal m = (decimal)v; if (m == decimal.Truncate(m)) return (long)m; }
            return null;
        }

        // ---- 程式版本與腳本版本（plans/imt-lite-version-split.md 包 3、包 4）：兩個各自獨立，不互相代替 ----

        // 程式（發佈）版本：isRelease → dir\release.json 的 version；否則 dir\package.json 的 version。不是 x.y.z、讀不到 → null
        public static string ReadAppVersion(string dir, bool isRelease)
        {
            try
            {
                string v = Str(ReadJsonFile(Path.Combine(dir, isRelease ? "release.json" : "package.json")), "version");
                return IsVersion(v) ? v : null;
            }
            catch { return null; }
        }

        // 瀏覽器腳本標頭（// ==UserScript== … // ==/UserScript==）裡第一個 @version（和 server.js 的 parseUserscriptVersion 同樣的找法），
        // 不是 x.y.z、沒有標頭、讀不到 → null
        static readonly System.Text.RegularExpressions.Regex HeaderStartRe = new System.Text.RegularExpressions.Regex(@"^//[ \t]*==UserScript==[ \t]*$");
        static readonly System.Text.RegularExpressions.Regex HeaderEndRe = new System.Text.RegularExpressions.Regex(@"^//[ \t]*==/UserScript==");
        static readonly System.Text.RegularExpressions.Regex HeaderVersionRe = new System.Text.RegularExpressions.Regex(@"^//[ \t]*@version[ \t]+([0-9A-Za-z][0-9A-Za-z.+-]{0,63})[ \t]*$");

        public static string ReadScriptVersionFromFile(string userscriptPath)
        {
            try
            {
                using (StreamReader r = new StreamReader(userscriptPath, Encoding.UTF8))
                {
                    bool inHeader = false;
                    for (int i = 0; i < 500; i++)
                    {
                        string line = r.ReadLine();
                        if (line == null) break;
                        if (!inHeader) { inHeader = HeaderStartRe.IsMatch(line); continue; }
                        if (HeaderEndRe.IsMatch(line)) break;
                        System.Text.RegularExpressions.Match m = HeaderVersionRe.Match(line);
                        if (m.Success) return IsVersion(m.Groups[1].Value) ? m.Groups[1].Value : null;
                    }
                }
            }
            catch { }
            return null;
        }

        // 某個版本資料夾附的腳本版本：先看 dir\release.json 的 scriptVersion（新的打包才有）；沒有或不是 x.y.z
        // → dir\userscript\translate.user.js 標頭的 @version（舊版的 release.json 沒有這個欄位，每一版的 zip 都有這個檔）；都不行 → null
        public static string ReadScriptVersionFromDir(string dir)
        {
            try
            {
                string v = Str(ReadJsonFile(Path.Combine(dir, "release.json")), "scriptVersion");
                if (IsVersion(v)) return v;
            }
            catch { }
            return ReadScriptVersionFromFile(Path.Combine(Path.Combine(dir, "userscript"), "translate.user.js"));
        }

        // 兩邊都讀得到合法的 x.y.z 而且不同才算有變；任一邊讀不到 → false（保守：不開設定頁）
        public static bool ScriptVersionChanged(string fromDir, string toDir)
        {
            return ScriptVersionsDiffer(ReadScriptVersionFromDir(fromDir), ReadScriptVersionFromDir(toDir));
        }

        internal static bool ScriptVersionsDiffer(string a, string b)
        {
            return IsVersion(a) && IsVersion(b) && CompareVersions(a, b) != 0;
        }
    }

    // 先寫暫存檔再改名（UTF-8 沒有 BOM）。暫存檔名 <檔名>.tmp-<隨機>（install.ps1 的 Remove-Leftovers 會清）
    public static class AtomicFile
    {
        public static void WriteAllText(string path, string text)
        {
            string tmp = path + ".tmp-" + UpdateLogic.NewToken();
            File.WriteAllText(tmp, text, new UTF8Encoding(false));
            try
            {
                if (File.Exists(path)) File.Replace(tmp, path, null);
                else File.Move(tmp, path);
            }
            catch
            {
                try { File.Delete(tmp); } catch { }
                throw;
            }
        }
    }

    // current.json：{ "version": "1.2.3", "dir": "1.2.3" }（和 install.ps1、launch.vbs 同一個格式）
    public static class CurrentStore
    {
        public static VersionRef Read(string path)
        {
            try
            {
                Dictionary<string, object> d = UpdateLogic.ReadJsonFile(path);
                string v = UpdateLogic.Str(d, "version"), dir = UpdateLogic.Str(d, "dir");
                if (!UpdateLogic.IsVersion(v) || !UpdateLogic.IsSafeDirName(dir)) return null;
                return new VersionRef(v, dir);
            }
            catch { return null; }
        }

        public static void Write(string path, VersionRef r)
        {
            AtomicFile.WriteAllText(path, "{ \"version\": \"" + r.Version + "\", \"dir\": \"" + r.Dir + "\" }\n");
        }
    }

    // update.json。不寫通行碼與設定值（備份只記檔名）
    public class UpdateTxn
    {
        public const string Staged = "staged";
        public const string Switching = "switching";
        public const string Verifying = "verifying";
        public const string Committed = "committed";
        public const string RolledBack = "rolledback";
        public const string NeedsRestore = "rollback-needs-restore";
        static readonly string[] Phases = { Staged, Switching, Verifying, Committed, RolledBack, NeedsRestore };

        public string Id;
        public string Source;          // install｜tray
        public string Phase;
        public VersionRef From;
        public VersionRef To;
        public string Backup;          // 資料位置裡的設定備份檔名（更新前備份；沒有 config.json 時 null）
        public bool RollingBack;       // 正在回到 From
        public string HandoffToken;    // 交接：交出去的一方寫 token（pid=0），接手的一方寫 pid 與時間
        public int HandoffPid;
        public string HandoffAt;
        public string FailReason;      // 為什麼要回復
        public string RecoverError;    // 回復沒做完的原因（沒能回復）
        public string UpdatedAt;

        public bool Terminal { get { return Phase == Committed || Phase == RolledBack; } }

        // 不在 → null；讀不懂 → UpdateError TXN_UNREADABLE
        public static UpdateTxn Read(string path)
        {
            if (!File.Exists(path)) return null;
            Dictionary<string, object> d = null;
            try { d = UpdateLogic.ReadJsonFile(path); }
            catch (FileNotFoundException) { return null; }
            catch (DirectoryNotFoundException) { return null; }
            catch { }
            if (d == null) throw new UpdateError("TXN_UNREADABLE", "update.json 讀不懂");
            UpdateTxn t = new UpdateTxn();
            t.Id = UpdateLogic.Str(d, "id");
            t.Source = UpdateLogic.Str(d, "source");
            t.Phase = UpdateLogic.Str(d, "phase");
            t.From = RefOf(d, "from");
            t.To = RefOf(d, "to");
            t.Backup = UpdateLogic.Str(d, "backup");
            object rb;
            t.RollingBack = d.TryGetValue("rollingBack", out rb) && rb is bool && (bool)rb;
            object ho;
            Dictionary<string, object> h = d.TryGetValue("handoff", out ho) ? ho as Dictionary<string, object> : null;
            if (h != null)
            {
                t.HandoffToken = UpdateLogic.Str(h, "token");
                object pid;
                long? pv = h.TryGetValue("pid", out pid) ? UpdateLogic.Long(pid) : null;
                t.HandoffPid = pv.HasValue ? (int)pv.Value : 0;
                t.HandoffAt = UpdateLogic.Str(h, "at");
            }
            t.FailReason = UpdateLogic.Str(d, "failReason");
            t.RecoverError = UpdateLogic.Str(d, "recoverError");
            t.UpdatedAt = UpdateLogic.Str(d, "updatedAt");
            if (Array.IndexOf(Phases, t.Phase) < 0 || t.From == null || t.To == null)
                throw new UpdateError("TXN_UNREADABLE", "update.json 的內容不完整");
            return t;
        }

        static VersionRef RefOf(Dictionary<string, object> d, string key)
        {
            object o;
            Dictionary<string, object> r = d.TryGetValue(key, out o) ? o as Dictionary<string, object> : null;
            if (r == null) return null;
            string v = UpdateLogic.Str(r, "version"), dir = UpdateLogic.Str(r, "dir");
            if (!UpdateLogic.IsVersion(v) || !UpdateLogic.IsSafeDirName(dir)) return null;
            return new VersionRef(v, dir);
        }

        static Dictionary<string, object> RefDict(VersionRef r)
        {
            if (r == null) return null;
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["version"] = r.Version;
            d["dir"] = r.Dir;
            return d;
        }

        public string ToJson()
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["schema"] = 1;
            d["id"] = Id;
            d["source"] = Source;
            d["phase"] = Phase;
            d["from"] = RefDict(From);
            d["to"] = RefDict(To);
            d["backup"] = Backup;
            d["rollingBack"] = RollingBack;
            if (HandoffToken == null) d["handoff"] = null;
            else
            {
                Dictionary<string, object> h = new Dictionary<string, object>();
                h["token"] = HandoffToken;
                h["pid"] = HandoffPid;
                h["at"] = HandoffAt;
                d["handoff"] = h;
            }
            d["failReason"] = FailReason;
            d["recoverError"] = RecoverError;
            d["updatedAt"] = UpdatedAt;
            return new JavaScriptSerializer().Serialize(d) + "\n";
        }

        public void Write(string path, DateTime now)
        {
            UpdatedAt = now.ToString("o");
            AtomicFile.WriteAllText(path, ToJson());
        }
    }

    // 更新鎖 app\update.lock：獨占開啟（和 install.ps1 的 Open-UpdateLock、uninstall.ps1 的 Open-UninstallLock 同一個檔）
    public sealed class UpdateLock : IDisposable
    {
        FileStream fs;
        UpdateLock(FileStream f) { fs = f; }

        public static UpdateLock TryOpen(string path)
        {
            try { return new UpdateLock(new FileStream(path, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None)); }
            catch (IOException) { return null; }
            catch (UnauthorizedAccessException) { return null; }
        }

        public static UpdateLock Wait(string path, int timeoutMs, int pollMs)
        {
            DateTime t0 = DateTime.Now;
            for (;;)
            {
                UpdateLock l = TryOpen(path);
                if (l != null) return l;
                if ((DateTime.Now - t0).TotalMilliseconds >= timeoutMs) return null;
                Thread.Sleep(pollMs > 0 ? pollMs : 100);
            }
        }

        public void Dispose()
        {
            if (fs != null) { fs.Dispose(); fs = null; }
        }
    }

    // 單一實例（具名 mutex）。mutex 屬於拿到它的執行緒，更新卻在背景執行緒做（要放掉、再拿回來），
    // 所以由一條專用的執行緒持有，TryAcquire／Release 從哪個執行緒呼叫都可以
    public sealed class InstanceLock : IDisposable
    {
        readonly string name;
        readonly Queue<Action> work = new Queue<Action>();
        readonly object qlk = new object();
        Mutex mutex;
        volatile bool owned;
        bool disposed;

        public InstanceLock(string name)
        {
            this.name = name;
            Thread t = new Thread(Loop);
            t.IsBackground = true;
            t.Start();
        }

        public bool Owned { get { return owned; } }

        void Loop()
        {
            for (;;)
            {
                Action a;
                lock (qlk)
                {
                    while (work.Count == 0) Monitor.Wait(qlk);
                    a = work.Dequeue();
                }
                if (a == null) return;
                a();
            }
        }

        bool Run(Func<bool> f)
        {
            bool result = false;
            Exception err = null;
            using (ManualResetEvent done = new ManualResetEvent(false))
            {
                lock (qlk)
                {
                    work.Enqueue(delegate { try { result = f(); } catch (Exception e) { err = e; } done.Set(); });
                    Monitor.Pulse(qlk);
                }
                done.WaitOne();
            }
            if (err != null) throw new InvalidOperationException(err.Message, err);
            return result;
        }

        // 已經拿著 → true；上一個擁有者沒放就結束了（abandoned）也算拿到
        public bool TryAcquire(int timeoutMs)
        {
            return Run(delegate
            {
                if (owned) return true;
                if (mutex == null) mutex = new Mutex(false, name);
                bool got;
                try { got = mutex.WaitOne(timeoutMs); }
                catch (AbandonedMutexException) { got = true; }
                owned = got;
                return got;
            });
        }

        public void Release()
        {
            if (disposed) return;
            Run(delegate
            {
                if (owned) { try { mutex.ReleaseMutex(); } catch { } owned = false; }
                return true;
            });
        }

        public void Dispose()
        {
            if (disposed) return;
            Release();
            disposed = true;
            lock (qlk) { work.Enqueue(null); Monitor.Pulse(qlk); }
        }
    }

    public class UpdatePaths
    {
        public string App;       // %LOCALAPPDATA%\Yakuru\app
        public string Versions;
        public string Current;   // current.json
        public string Lock;      // update.lock
        public string Txn;       // update.json
        public string Launch;    // launch.vbs
        public string DataDir;   // 資料位置（config.json 與設定備份）

        public static UpdatePaths For(string app, string dataDir)
        {
            UpdatePaths p = new UpdatePaths();
            p.App = app.TrimEnd('\\', '/');
            p.Versions = Path.Combine(p.App, "versions");
            p.Current = Path.Combine(p.App, "current.json");
            p.Lock = Path.Combine(p.App, "update.lock");
            p.Txn = Path.Combine(p.App, "update.json");
            p.Launch = Path.Combine(p.App, "launch.vbs");
            p.DataDir = dataDir;
            return p;
        }
    }

    // zip → versions\.staging-<隨機>\ → 照 release.json 核對 → 改名成 versions\<版本>（或 <版本>-<時間戳>）
    public static class Stager
    {
        public const long MaxEntryBytes = 200L * 1024 * 1024;

        // 先檢查全部項目：任何一個路徑不安全（..、.、絕對路徑、磁碟代號、反斜線）或重複就整個拒絕，一個檔都不寫
        public static void ExtractZip(string zipPath, string destDir)
        {
            string root = Path.GetFullPath(destDir).TrimEnd('\\') + "\\";
            using (FileStream fs = File.OpenRead(zipPath))
            using (System.IO.Compression.ZipArchive z = new System.IO.Compression.ZipArchive(fs, System.IO.Compression.ZipArchiveMode.Read))
            {
                HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                List<System.IO.Compression.ZipArchiveEntry> files = new List<System.IO.Compression.ZipArchiveEntry>();
                foreach (System.IO.Compression.ZipArchiveEntry e in z.Entries)
                {
                    string name = e.FullName;
                    bool isDir = name.EndsWith("/");
                    string rel = isDir ? name.Substring(0, name.Length - 1) : name;
                    if (!UpdateLogic.IsSafeRelPath(rel)) throw new UpdateError("UPDATE_UNSAFE_ZIP", "下載的 zip 裡有不安全的路徑，已拒絕：" + UpdateLogic.Clip(name));
                    string full = Path.GetFullPath(Path.Combine(root, rel.Replace('/', '\\')));
                    if (!full.StartsWith(root, StringComparison.OrdinalIgnoreCase)) throw new UpdateError("UPDATE_UNSAFE_ZIP", "下載的 zip 裡有不安全的路徑，已拒絕：" + UpdateLogic.Clip(name));
                    if (isDir) continue;
                    if (!seen.Add(rel)) throw new UpdateError("UPDATE_UNSAFE_ZIP", "下載的 zip 裡有重複的檔名，已拒絕：" + UpdateLogic.Clip(name));
                    if (e.Length < 0 || e.Length > MaxEntryBytes) throw new UpdateError("UPDATE_UNSAFE_ZIP", "下載的 zip 裡有過大的檔案，已拒絕：" + UpdateLogic.Clip(name));
                    files.Add(e);
                }
                foreach (System.IO.Compression.ZipArchiveEntry e in files)
                {
                    string full = Path.Combine(root, e.FullName.Replace('/', '\\'));
                    Directory.CreateDirectory(Path.GetDirectoryName(full));
                    using (Stream s = e.Open())
                    using (FileStream o = new FileStream(full, FileMode.CreateNew, FileAccess.Write))
                        s.CopyTo(o);
                }
            }
        }

        // release.json 的版本要是預期的、清單上的每個檔都在而且大小一樣（和 install.ps1 的 Test-ReleaseFiles 相同）；不合丟 UPDATE_INCOMPLETE
        public static void VerifyRelease(string dir, string expectedVersion)
        {
            Dictionary<string, object> d = null;
            try { d = UpdateLogic.ReadJsonFile(Path.Combine(dir, "release.json")); } catch { }
            if (d == null) throw new UpdateError("UPDATE_INCOMPLETE", "新版裡找不到或讀不懂 release.json");
            string v = UpdateLogic.Str(d, "version");
            if (v != expectedVersion) throw new UpdateError("UPDATE_INCOMPLETE", "新版 release.json 的版本（" + UpdateLogic.Clip(v) + "）和預期的 " + expectedVersion + " 不同");
            object fo;
            System.Collections.IEnumerable list = d.TryGetValue("files", out fo) ? fo as System.Collections.IEnumerable : null;
            List<string> problems = new List<string>();
            int count = 0;
            if (list != null && !(fo is string))
            {
                foreach (object o in list)
                {
                    Dictionary<string, object> e = o as Dictionary<string, object>;
                    string rel = UpdateLogic.Str(e, "path");
                    object so = null;
                    long? size = e != null && e.TryGetValue("size", out so) ? UpdateLogic.Long(so) : null;
                    if (!UpdateLogic.IsSafeRelPath(rel) || rel == "release.json" || !size.HasValue || size.Value < 0) { problems.Add("清單有不合的項目"); continue; }
                    count++;
                    FileInfo fi = new FileInfo(Path.Combine(dir, rel.Replace('/', '\\')));
                    if (!fi.Exists) problems.Add("少了 " + rel);
                    else if (fi.Length != size.Value) problems.Add("大小不符 " + rel);
                }
            }
            if (count == 0) problems.Add("release.json 的檔案清單是空的");
            if (problems.Count > 0)
            {
                if (problems.Count > 3) problems = problems.GetRange(0, 3);
                throw new UpdateError("UPDATE_INCOMPLETE", "新版的檔案不完整：" + string.Join("；", problems.ToArray()));
            }
        }

        // 回放好的資料夾名；任何失敗都刪掉暫存（模擬中斷除外：和行程死掉一樣留下 .staging-*，下次更新前清）
        public static string Stage(UpdatePaths p, string zipPath, string expectedVersion, DateTime now, Func<string, bool> step)
        {
            Directory.CreateDirectory(p.Versions);
            string staging = Path.Combine(p.Versions, ".staging-" + UpdateLogic.NewToken());
            Directory.CreateDirectory(staging);
            try
            {
                ExtractZip(zipPath, staging);
                if (step != null && step("extracted")) throw new SimulatedCrash("extracted");
                VerifyRelease(staging, expectedVersion);
                string name = UpdateLogic.SelectVersionDir(p.Versions, expectedVersion, now);
                Directory.Move(staging, Path.Combine(p.Versions, name));
                return name;
            }
            catch (SimulatedCrash) { throw; }
            catch
            {
                try { if (Directory.Exists(staging)) Directory.Delete(staging, true); } catch { }
                throw;
            }
        }
    }

    // HTTP：手動跟轉址，每一跳（含第一跳）都要過 UpdateLogic.UrlAllowed；轉址最多 MaxRedirects 次；內容有大小上限
    public class HttpFetcher
    {
        public bool Test;                  // 只有啟動器帶 -UpdateTest 時才是 true（只認本機網址）
        public int TimeoutMs = 20000;
        public int MaxRedirects = UpdateLogic.MaxRedirects;

        static HttpFetcher()
        {
            try { ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12; } catch { }
        }

        public string GetText(string url, string kind, long maxBytes)
        {
            using (MemoryStream ms = new MemoryStream())
            {
                Fetch(url, kind, ms, maxBytes);
                return Encoding.UTF8.GetString(ms.ToArray());
            }
        }

        public void Download(string url, string dest, long maxBytes)
        {
            using (FileStream fs = new FileStream(dest, FileMode.CreateNew, FileAccess.Write))
                Fetch(url, "download", fs, maxBytes);
        }

        void Fetch(string url, string kind, Stream output, long maxBytes)
        {
            string failCode = kind == "api" ? "UPDATE_CHECK_FAILED" : "UPDATE_DOWNLOAD_FAILED";
            string current = url;
            for (int hop = 0; ; hop++)
            {
                if (!UpdateLogic.UrlAllowed(current, kind, Test)) throw new UpdateError("UPDATE_UNEXPECTED_HOST", "網址的主機不在允許的清單裡，已拒絕：" + UpdateLogic.Clip(current));
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create(current);
                req.AllowAutoRedirect = false;
                if (Test) req.Proxy = null;
                req.Timeout = TimeoutMs;
                req.ReadWriteTimeout = TimeoutMs;
                req.UserAgent = "yakuru-tray";
                if (kind == "api") req.Accept = "application/vnd.github+json";
                HttpWebResponse res;
                try { res = (HttpWebResponse)req.GetResponse(); }
                catch (WebException e)
                {
                    HttpWebResponse er = e.Response as HttpWebResponse;
                    if (er != null)
                    {
                        int code = (int)er.StatusCode;
                        er.Close();
                        if (kind == "api" && code == 404) throw new UpdateError("UPDATE_NO_RELEASE", "GitHub 上還沒有發佈任何版本");
                        throw new UpdateError(failCode, "伺服器回應 HTTP " + code);
                    }
                    if (e.Status == WebExceptionStatus.Timeout) throw new UpdateError(kind == "api" ? "UPDATE_CHECK_TIMEOUT" : failCode, "連線逾時");
                    throw new UpdateError("UPDATE_NETWORK", "連不上：" + e.Message);
                }
                using (res)
                {
                    int code = (int)res.StatusCode;
                    if (code >= 300 && code < 400)
                    {
                        string loc = res.Headers["Location"];
                        if (string.IsNullOrEmpty(loc) || hop >= MaxRedirects) throw new UpdateError(failCode, "轉址太多次或沒有目的地");
                        Uri next;
                        if (!Uri.TryCreate(new Uri(current), loc, out next)) throw new UpdateError(failCode, "轉址的目的地看不懂");
                        current = next.AbsoluteUri;
                        continue;
                    }
                    if (code != 200) throw new UpdateError(failCode, "伺服器回應 HTTP " + code);
                    if (res.ContentLength > maxBytes) throw new UpdateError("UPDATE_TOO_LARGE", "檔案比預期的大，已拒絕");
                    try
                    {
                        using (Stream s = res.GetResponseStream())
                        {
                            byte[] buf = new byte[65536];
                            long total = 0;
                            int n;
                            while ((n = s.Read(buf, 0, buf.Length)) > 0)
                            {
                                total += n;
                                if (total > maxBytes) throw new UpdateError("UPDATE_TOO_LARGE", "檔案比預期的大，已拒絕");
                                output.Write(buf, 0, n);
                            }
                        }
                    }
                    catch (UpdateError) { throw; }
                    catch (Exception e) { throw new UpdateError(failCode, "下載中斷：" + e.Message); }
                    return;
                }
            }
        }
    }

    // 選單與氣泡提示的文字（中文；測試與回報照這裡列）。不放通行碼與設定值
    public static class UpdateText
    {
        public const string Title = "Yakuru";
        public const string TitleUpdated = "Yakuru 已更新";
        public const string TitleFailed = "Yakuru 更新失敗";
        public const string TitleNotRecovered = "Yakuru 更新失敗，而且沒能回復";
        public const string MenuCheck = "檢查更新";
        public const string MenuChecking = "檢查更新中…";
        public static string MenuUpdateTo(string v) { return "更新到 " + v; }
        public static string MenuRestore(string from) { return "還原更新前的設定並啟動 " + from; }
        public static string MenuGitNotice(string v) { return "有新版 " + v + "，請用 git pull 更新"; }
        public static string MenuBusy(string step) { return "更新：" + step; }
        public static string MenuNeedsRestore(string from) { return "更新沒有完成：" + from + " 讀不進現在的設定，伺服器沒有啟動"; }
        public const string LockBusy = "另一個安裝、移除或更新正在進行，這次先不更新；等它結束再試一次。";
        public const string LockBusyLater = "另一個安裝、移除或更新正在進行，這次先不處理；等它結束後重新開啟圖示。";
        // 還原設定時拿不到更新鎖：圖示不退出、選單的還原項目還在
        public const string LockBusyRestore = "另一個安裝、移除或更新正在進行，這次先不還原設定；等它結束後再按一次「還原更新前的設定並啟動…」。";
        public const string Pending = "上一次的更新還沒收尾，這次先不更新；請結束圖示再重新開啟，它會先把上一次的更新處理完。";
        public const string ExternalServer = "連接埠被另一個伺服器（不是這個圖示啟動的）占用，沒辦法確認新版能不能正常啟動；請先關掉它";
        public static string UpToDate(string cur) { return "已經是最新版（" + (cur ?? "版本不明") + "）。"; }
        public static string Available(string v) { return "有新版 " + v + "：在右下角的 Yakuru 圖示選單選「" + MenuUpdateTo(v) + "」。"; }
        public static string GitAvailable(string v) { return "有新版 " + v + "：這份是用 git clone 安裝的，請在專案資料夾執行 git pull 更新，再重新啟動伺服器。"; }
        public static string ZipAvailable(string v) { return "有新版 " + v + "：這份不是用安裝腳本裝的，請下載新版的 zip，執行裡面的 install.ps1。"; }
        public static string CheckFailed(string reason) { return "檢查更新失敗：" + reason; }
        // GitHub 回 404（UPDATE_NO_RELEASE）：當成「沒有新版」，不是失敗
        public static string NoRelease(string cur) { return "目前沒有新版：GitHub 上還沒有發佈任何版本（目前是 " + (cur ?? "版本不明") + "）。"; }
        // 選單上「上一次檢查更新的結果」：安裝版有新版時的短句（下面另有「更新到 x.y.z」）
        public static string MenuAvailable(string v) { return "有新版 " + v; }
        // 選單那一行接上檢查的時間（本機時間），連按兩次看得出是新的結果；句尾的「。」拿掉
        public static string MenuChecked(string text, DateTime at)
        {
            string t = text ?? "";
            if (t.EndsWith("。")) t = t.Substring(0, t.Length - 1);
            return t + "（" + at.ToString("HH:mm", System.Globalization.CultureInfo.InvariantCulture) + " 檢查）";
        }
        public static string Committed(string v) { return "已更新到 " + v + "。"; }
        public static string RolledBack(string from, string reason) { return "更新失敗，已回到 " + from + (string.IsNullOrEmpty(reason) ? "" : "（" + reason + "）") + "。"; }
        public static string NotRecovered(string reason) { return "更新失敗，而且沒能回復：" + reason + "。請按右鍵選「看紀錄」查看原因；或結束圖示後從開始功能表重新開啟 Yakuru，它會照紀錄再回復一次。"; }
        public static string Aborted(string reason) { return "更新沒有進行：" + reason + "。目前的版本照常使用。"; }
        public static string NeedsRestore(string from, string backup)
        {
            return "更新失敗，已回到 " + from + "，但 " + from + " 讀不進現在的設定，伺服器沒有啟動。在圖示選單選「" + MenuRestore(from) + "」會換回更新前備份的設定"
                + (backup == null ? "" : "（" + backup + "）") + "，更新之後改的設定會不見（現在的設定另存一份 config.after-update-….json）。";
        }
        public static string NoBackup(string from) { return "找不到更新前的設定備份，沒辦法自動還原；請參考 README 手動處理設定檔，再重新開啟圖示（" + from + "）。"; }
        public static string RestoreStillBad(string from) { return "還原的設定 " + from + " 也讀不進去，伺服器沒有啟動；請看紀錄。"; }
        public static string Restored(string from) { return "已還原更新前的設定並回到 " + from + "。"; }
    }

    public enum UpdateOutcome { NoTransaction, UpToDate, Skipped, Aborted, HandedOff, Committed, RolledBack, NotRecovered, NeedsRestore }

    public class UpdateResult
    {
        public UpdateOutcome Outcome;
        public string Message;
        public string Version;      // Committed：新版；RolledBack／NeedsRestore：回到的版本
        public bool StartServer;    // 呼叫端要照常啟動這一版的伺服器
        public bool Exit;           // 呼叫端（舊啟動器）要退出：已交給另一個啟動器

        public static UpdateResult Of(UpdateOutcome o, string message, string version, bool start, bool exit)
        {
            UpdateResult r = new UpdateResult();
            r.Outcome = o;
            r.Message = message;
            r.Version = version;
            r.StartServer = start;
            r.Exit = exit;
            return r;
        }
    }

    // 更新流程用到的外部動作（每一個都可以換掉；正式的接到 Supervisor、InstanceLock、launch.vbs：ForSupervisor）
    public class UpdateHost
    {
        public Func<bool> StopServer;            // 停伺服器並確認子行程都不在
        public Func<bool> StartAndWaitHealthy;   // 啟動這個啟動器那一版的伺服器、等健康檢查
        public Func<string, int> CheckConfig;    // 參數＝版本資料夾的完整路徑；回 node server.js --check-config 的結束碼（跑不起來 -1）
        public Func<int, bool> AcquireInstance;  // 拿單一實例（等幾毫秒）
        public Action ReleaseInstance;
        public Action LaunchResume;              // wscript.exe launch.vbs -ResumeUpdate（照 current.json 啟動那一版的啟動器）
        public Func<string> Precheck;            // 套用前的檢查：回 null＝可以，否則是不能更新的原因
        public Func<string, bool> Step;          // 測試：回 true＝在這一步模擬行程死掉
        public Action<string> Log;
        public Action<string> Status;            // 進度（選單顯示）
        public int Pid;
        public int HandoffTimeoutMs = 30000;     // 交接：等對方寫「已接手」的上限（＝「新啟動器連起都起不來」的判定）
        public int LockWaitMs = 30000;           // 接手的一方等更新鎖的上限
        public int PollMs = 200;
        public int HealthTimeoutMs = Logic.StartTimeoutMs + 5000;
        // committed 收尾時呼叫（參數＝確定成功的那一版）：同步開始功能表、固定移除入口、Windows 的登記。null＝不同步（git clone 的圖示、模擬的啟動器）
        public Action<VersionRef> SyncRegistration;
        public int RegisterTimeoutMs = 60000;    // register.ps1 的上限：逾時結束它（只結束本體）並等它確實結束才返回
        // 測試開關：ForSupervisor 帶了測試來源（-UpdateTest）時是 true。測試模式下 register.ps1 只在明確給了暫存的開始功能表位置
        // （RegisterStartMenuDir，不可以是真的開始功能表）與登錄路徑（RegisterUninstallKey，要在 HKCU:\Software\yakuru-test-… 底下）時才執行
        public bool TestMode;
        public string RegisterStartMenuDir;      // 只給測試用：register.ps1 的 -StartMenuDir（沒給＝不帶，register.ps1 用真的「程式集」）
        public string RegisterUninstallKey;      // 只給測試用：register.ps1 的 -UninstallKey（沒給＝不帶，register.ps1 用真的解除安裝登記）
        public const string TestKeyPrefix = "HKCU:\\Software\\yakuru-test-";
        // 更新成功而且新版附的腳本版本和更新前不同時開設定頁（plans/imt-lite-version-split.md 包 4；只有 Updater.Forward 在 Finalize 返回後呼叫）：
        // ServerHealthy＝伺服器現在有沒有回應（只看狀態，不啟動任何東西；null＝沒辦法確認 → 不開）；
        // OpenSettings＝開設定頁（參數＝新版的腳本版本；null＝不開：git clone 的圖示、模擬的啟動器）；
        // OpenBrowser＝只給測試用：換掉真的開瀏覽器（參數＝網址）。測試模式（TestMode）沒注入 OpenBrowser 時只記紀錄，絕不開真的瀏覽器
        public Func<bool> ServerHealthy;
        public Action<string> OpenSettings;
        public Action<string> OpenBrowser;

        // 更新後開的網址：和第一次安裝一樣落在「開始使用」（「安裝／更新腳本」按鈕不用捲動就看得到）
        public static string SettingsUrl(int port) { return "http://127.0.0.1:" + port + "/settings#start"; }

        public static UpdateHost ForSupervisor(Supervisor sup, InstanceLock inst, string launcher, string nodeExe)
        {
            return ForSupervisor(sup, inst, launcher, nodeExe, null);
        }

        // resumeExtraArgs：交接時多帶給 launch.vbs 的參數（只有測試來源：-UpdateTest -UpdateTestSource "<網址>"，讓交接後的啟動器也用同一個來源）
        public static UpdateHost ForSupervisor(Supervisor sup, InstanceLock inst, string launcher, string nodeExe, string resumeExtraArgs)
        {
            UpdateHost h = new UpdateHost();
            h.StopServer = delegate
            {
                sup.SuspendAutoRestart(true);
                string err;
                return sup.StopConfirmed(out err);
            };
            h.StartAndWaitHealthy = delegate
            {
                sup.SuspendAutoRestart(true);
                string err;
                bool ok = sup.StartAndWaitHealthy(h.HealthTimeoutMs, out err);
                if (ok) sup.SuspendAutoRestart(false);
                else sup.Note("[更新] 健康檢查沒過：" + err);
                return ok;
            };
            h.CheckConfig = delegate(string dir) { return RunCheckConfig(nodeExe, dir); };
            h.AcquireInstance = delegate(int ms) { return inst != null && inst.TryAcquire(ms); };
            h.ReleaseInstance = delegate { if (inst != null) inst.Release(); };
            h.LaunchResume = delegate
            {
                if (string.IsNullOrEmpty(launcher)) throw new InvalidOperationException("找不到 launch.vbs");
                ProcessStartInfo psi = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "wscript.exe"), "\"" + launcher + "\" -ResumeUpdate" + (resumeExtraArgs ?? ""));
                psi.UseShellExecute = false;
                using (Process.Start(psi)) { }
            };
            h.Precheck = delegate { return sup.Snap().State == TrayState.External ? UpdateText.ExternalServer : null; };
            h.Log = delegate(string m) { sup.Note("[更新] " + m); };
            h.Pid = Process.GetCurrentProcess().Id;
            h.TestMode = !string.IsNullOrEmpty(resumeExtraArgs);
            // 伺服器現在有沒有回應：看 Supervisor 的狀態（它定時帶通行碼查 /api/status；行程結束時立刻變成不是執行中）。
            // 不用 StartAndWaitHealthy：伺服器不在時它會再啟動一次（連異常結束後子行程沒清乾淨、本來不自動重啟的情況也會）
            h.ServerHealthy = delegate { return sup.Snap().State == TrayState.Running; };
            // 只有安裝版（有 launch.vbs＝app\ 的固定入口）才同步登記、更新後才開設定頁；沒有 launcher（git clone 的圖示）→ 不設，完全不呼叫
            if (!string.IsNullOrEmpty(launcher))
            {
                string app = Path.GetDirectoryName(Path.GetFullPath(launcher));
                h.SyncRegistration = delegate(VersionRef v) { RunRegister(h, app, v); };
                // 連接埠和選單的「開設定頁」一樣用 Snap().Port（這次啟動伺服器時從設定讀到的）
                h.OpenSettings = delegate(string scriptVer) { RunOpenSettings(h, sup.Snap().Port, scriptVer); };
            }
            return h;
        }

        // 開設定頁的預設實作：注入了 OpenBrowser（測試）→ 交給它、不開真的瀏覽器；測試模式（TestMode）→ 只記紀錄；
        // 正式 → 用預設瀏覽器開（和選單的「開設定頁」、install.ps1 第一次安裝時一樣交給系統開網址）。例外往外丟，由 Updater 記紀錄
        static void RunOpenSettings(UpdateHost h, int port, string scriptVer)
        {
            Action<string> log = delegate(string m) { if (h.Log != null) { try { h.Log(m); } catch { } } };
            string url = SettingsUrl(port);
            if (h.OpenBrowser != null)
            {
                h.OpenBrowser(url);
                log("已交給注入的開頁動作：" + url);
                return;
            }
            if (h.TestMode) { log("測試模式：不開真的瀏覽器（本來要開 " + url + "）"); return; }
            ProcessStartInfo psi = new ProcessStartInfo(url);
            psi.UseShellExecute = true;
            using (Process.Start(psi)) { }
            log("已用預設瀏覽器開啟設定頁：" + url + "（腳本 " + (scriptVer ?? "版本不明") + "）");
        }

        // register.ps1 的命令列引數（powershell.exe 之後的部分）。-StartMenuDir／-UninstallKey 只有測試給了才帶
        public static string RegisterArguments(string script, string appDir, VersionRef v, int parentPid, string startMenuDir, string uninstallKey)
        {
            StringBuilder a = new StringBuilder("-NoProfile -NonInteractive -ExecutionPolicy Bypass -File ");
            a.Append(QuoteArg(script));
            a.Append(" -AppDir ").Append(QuoteArg(appDir));
            a.Append(" -VersionDir ").Append(QuoteArg(v.Dir));
            a.Append(" -Version ").Append(QuoteArg(v.Version));
            a.Append(" -ParentPid ").Append(parentPid);
            if (!string.IsNullOrEmpty(startMenuDir)) a.Append(" -StartMenuDir ").Append(QuoteArg(startMenuDir));
            if (!string.IsNullOrEmpty(uninstallKey)) a.Append(" -UninstallKey ").Append(QuoteArg(uninstallKey));
            return a.ToString();
        }

        // 加引號（Windows 的路徑不會有 "；結尾的 \ 要多一個，否則會把收尾的引號吃掉）
        static string QuoteArg(string s)
        {
            string x = (s ?? "").Replace("\"", "");
            if (x.EndsWith("\\")) x += "\\";
            return "\"" + x + "\"";
        }

        // 測試模式下 register.ps1 能不能執行：回 null＝可以，否則是不執行的原因
        public static string TestTargetProblem(string startMenuDir, string uninstallKey)
        {
            if (string.IsNullOrEmpty(startMenuDir) || string.IsNullOrEmpty(uninstallKey)) return "沒有指定暫存的開始功能表位置與登錄路徑";
            if (!uninstallKey.StartsWith(TestKeyPrefix, StringComparison.OrdinalIgnoreCase) || uninstallKey.Length <= TestKeyPrefix.Length)
                return "指定的登錄路徑不在 " + TestKeyPrefix + "… 底下";
            string sm;
            try { sm = Path.GetFullPath(startMenuDir).TrimEnd('\\') + "\\"; } catch { return "指定的開始功能表位置看不懂"; }
            Environment.SpecialFolder[] real = { Environment.SpecialFolder.Programs, Environment.SpecialFolder.CommonPrograms, Environment.SpecialFolder.StartMenu, Environment.SpecialFolder.CommonStartMenu };
            foreach (Environment.SpecialFolder f in real)
            {
                string r = Environment.GetFolderPath(f);
                if (string.IsNullOrEmpty(r)) continue;
                r = r.TrimEnd('\\') + "\\";
                if (sm.StartsWith(r, StringComparison.OrdinalIgnoreCase)) return "指定的開始功能表位置是真的開始功能表";
            }
            return null;
        }

        // committed 收尾：執行確定成功那一版的 versions\<dir>\register.ps1（plans/imt-lite-startmenu-register.md 包 2）。
        // 隱藏視窗、帶 -ParentPid＝這個圖示的行程編號（圖示被關掉後它不再改任何東西）；上限 RegisterTimeoutMs，逾時結束它（只結束本體，見 KillAndWait）並等它
        // 確實結束才返回（Finalize 返回之後才放更新鎖：登記的行程不會和之後的移除或下一次更新同時跑）。失敗只記紀錄，交易照樣算成功
        static void RunRegister(UpdateHost h, string app, VersionRef v)
        {
            Action<string> log = delegate(string m) { if (h.Log != null) { try { h.Log(m); } catch { } } };
            if (v == null || !UpdateLogic.IsSafeDirName(v.Dir) || !UpdateLogic.IsVersion(v.Version))
            {
                log("新版的版本資料不完整，沒有同步開始功能表與 Windows 的登記");
                return;
            }
            string script = Path.Combine(Path.Combine(Path.Combine(app, "versions"), v.Dir), "register.ps1");
            if (!File.Exists(script)) { log("找不到 " + script + "，沒有同步開始功能表與 Windows 的登記"); return; }
            string sm = h.RegisterStartMenuDir, key = h.RegisterUninstallKey;
            if (h.TestMode)
            {
                string why = TestTargetProblem(sm, key);
                if (why != null) { log("測試模式：" + why + "，不執行 register.ps1（不碰真的開始功能表與登錄）"); return; }
            }
            int me = Process.GetCurrentProcess().Id;
            ProcessStartInfo psi = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "WindowsPowerShell\\v1.0\\powershell.exe"),
                RegisterArguments(script, app, v, me, sm, key));
            psi.WorkingDirectory = Environment.SystemDirectory;   // 不放在 app\ 裡（不佔著要刪的資料夾）
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.WindowStyle = ProcessWindowStyle.Hidden;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            Encoding enc = ConsoleEncoding();
            psi.StandardOutputEncoding = enc;
            psi.StandardErrorEncoding = enc;
            Supervisor.DropTestEnvFor(psi);
            StringBuilder sb = new StringBuilder();
            int open = 2;
            using (ManualResetEvent eof = new ManualResetEvent(false))
            using (Process p = new Process())
            {
                DataReceivedEventHandler onData = delegate(object s, DataReceivedEventArgs e)
                {
                    lock (sb)
                    {
                        if (e.Data == null) { if (--open == 0) { try { eof.Set(); } catch { } } return; }
                        if (sb.Length < 8000 && e.Data.Trim().Length > 0) sb.Append(e.Data.Trim()).Append(' ');
                    }
                };
                p.StartInfo = psi;
                p.OutputDataReceived += onData;
                p.ErrorDataReceived += onData;
                p.Start();
                p.BeginOutputReadLine();
                p.BeginErrorReadLine();
                if (!p.WaitForExit(h.RegisterTimeoutMs))
                {
                    int pid = -1;
                    try { pid = p.Id; } catch { }
                    bool gone = KillAndWait(p);
                    log("同步開始功能表與 Windows 的登記：register.ps1 超過 " + Seconds(h.RegisterTimeoutMs) + " 秒沒有結束，"
                        + (gone ? "已結束它" : "結束它之後仍然沒有結束（行程 " + pid + "）")
                        + "；可能只做了一部分，下次更新成功時會再做一次");
                    return;
                }
                eof.WaitOne(2000);   // 讓非同步讀取讀完（不用沒有上限的 WaitForExit()：萬一有別的行程拿著輸出會等不完）
                int code = p.ExitCode;
                string outText;
                lock (sb) { outText = sb.ToString().Trim(); }
                if (outText.Length > 600) outText = "…" + outText.Substring(outText.Length - 600);
                if (code == 0) log("已同步開始功能表、固定移除入口與 Windows 的登記（" + v.Version + "）");
                else log("同步開始功能表與 Windows 的登記沒有全部完成（register.ps1 結束代碼 " + code + "）" + (outText.Length > 0 ? "：" + outText : ""));
            }
        }

        static int Seconds(int ms) { return Math.Max(1, (ms + 500) / 1000); }

        // powershell.exe 的輸出被導向時用新主控台的字碼頁（系統的 OEM 字碼頁）寫出。要問系統（GetOEMCP）：
        // 「Unicode UTF-8 全球語言支援」打開時是 65001，CultureInfo 的 OEMCodePage 只是那個語系名義上的字碼頁（例如 932），會解成亂碼
        [System.Runtime.InteropServices.DllImport("kernel32.dll")]
        static extern uint GetOEMCP();

        static Encoding ConsoleEncoding()
        {
            try { return Encoding.GetEncoding((int)GetOEMCP()); }
            catch { return Encoding.Default; }
        }

        // 逾時：只結束 register.ps1 那個 powershell 本體——用啟動它的 Process 物件 Kill()（握有控制代碼，不會認錯對象），
        // 再等它確實結束（回 false＝30 秒內等不到）。register.ps1 自己不啟動任何子行程（捷徑用同一個行程裡的 WScript.Shell、
        // 登錄與檔案都是 PowerShell 本身做），所以不處理後代。不用 taskkill /T：它只憑父行程編號認後代，編號被重用時會結束
        // 無關的行程，自動測試也測不出來（docs/knowledge/pitfalls/windows-taskkill-tree.md）
        static bool KillAndWait(Process p)
        {
            try { p.Kill(); } catch { }
            try { return p.WaitForExit(30000); } catch { return true; }
        }

        // node server.js --check-config（plans/imt-lite-dist-stage3.md 3a）：0＝讀得進去、1＝讀不進去、2＝找不到設定檔；跑不起來或 30 秒沒結束 → -1
        public static int RunCheckConfig(string nodeExe, string dir)
        {
            try
            {
                if (string.IsNullOrEmpty(nodeExe) || !File.Exists(Path.Combine(dir, "server.js"))) return -1;
                ProcessStartInfo psi = new ProcessStartInfo(nodeExe, "server.js --check-config");
                psi.WorkingDirectory = dir;
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                psi.RedirectStandardOutput = true;
                psi.RedirectStandardError = true;
                Supervisor.DropTestEnvFor(psi);
                using (Process p = new Process())
                {
                    p.StartInfo = psi;
                    p.OutputDataReceived += delegate { };
                    p.ErrorDataReceived += delegate { };
                    p.Start();
                    p.BeginOutputReadLine();
                    p.BeginErrorReadLine();
                    if (!p.WaitForExit(30000)) { try { p.Kill(); } catch { } return -1; }
                    p.WaitForExit();
                    return p.ExitCode;
                }
            }
            catch { return -1; }
        }
    }

    // 更新交易本身。一個啟動器一個 Updater（myDir＝這個啟動器的版本資料夾名）。
    // 公開的方法：UpdateFrom（使用者按「更新到 x.y.z」）、ApplyStagedNow（套用安裝腳本放好的）、Resume（啟動時）、RestoreConfig（使用者同意還原設定）
    public class Updater
    {
        readonly UpdatePaths p;
        readonly string myDir;
        readonly UpdateHost h;
        UpdateLock held;

        public const long MaxZipBytes = 300L * 1024 * 1024;
        public const long MaxSumsBytes = 64 * 1024;

        public Updater(UpdatePaths paths, string myDirName, UpdateHost host)
        {
            p = paths;
            myDir = myDirName;
            h = host;
        }

        // ---- 小工具 ----
        void Step(string name) { if (h.Step != null && h.Step(name)) throw new SimulatedCrash(name); }
        void Log(string m) { if (h.Log != null) { try { h.Log(m); } catch { } } }
        void Status(string m) { if (h.Status != null) { try { h.Status(m); } catch { } } Log(m); }
        DateTime Now() { return DateTime.Now; }
        void Save(UpdateTxn t) { t.Write(p.Txn, Now()); }
        static bool Same(string a, string b) { return a != null && b != null && string.Equals(a, b, StringComparison.OrdinalIgnoreCase); }
        bool IsMine(VersionRef v) { return v != null && Same(v.Dir, myDir); }
        string DirPath(string dir) { return Path.Combine(p.Versions, dir); }

        UpdateTxn Load()
        {
            try { return UpdateTxn.Read(p.Txn); }
            catch (UpdateError e)
            {
                string aside = p.Txn + ".bad-" + Now().ToString("yyyyMMddHHmmss");
                try { File.Move(p.Txn, aside); } catch { }
                Log("update.json 讀不懂，改名成 " + Path.GetFileName(aside) + "，照沒有交易處理：" + e.Message);
                return null;
            }
        }

        bool TakeLockNow()
        {
            if (held == null) held = UpdateLock.TryOpen(p.Lock);
            return held != null;
        }

        // 等更新鎖（上限 LockWaitMs）。回 false＝安裝或移除拿著：呼叫端這一輪不可以改任何檔（交易紀錄、current.json、設定、版本資料夾），
        // 回 LockBusyResult，下次開啟圖示再照紀錄接著做
        bool TakeLockWait()
        {
            if (held == null) held = UpdateLock.Wait(p.Lock, h.LockWaitMs, h.PollMs);
            if (held == null) Log("等不到更新鎖（安裝或移除在進行），這次先不處理，紀錄留著");
            return held != null;
        }

        // exit：圖示要退出（放掉單一實例，等安裝或移除結束後重新開啟時接著做）；伺服器不啟動
        static UpdateResult LockBusyResult(bool exit)
        {
            return UpdateResult.Of(UpdateOutcome.Skipped, UpdateText.LockBusyLater, null, false, exit);
        }

        void DropLock()
        {
            if (held != null) { held.Dispose(); held = null; }
        }

        // 外部動作出錯一律當成失敗（不讓交易停在半途）
        bool Try(Func<bool> f, string what)
        {
            try { return f != null && f(); }
            catch (Exception e) { Log(what + " 出錯：" + e.Message); return false; }
        }

        void TryDo(Action a, string what)
        {
            try { if (a != null) a(); }
            catch (Exception e) { Log(what + " 出錯：" + e.Message); }
        }

        int CheckConfig(string dir)
        {
            try { return h.CheckConfig != null ? h.CheckConfig(DirPath(dir)) : -1; }
            catch (Exception e) { Log("--check-config 出錯：" + e.Message); return -1; }
        }

        static void TryDeleteDir(string path, Action<string> log)
        {
            try { if (Directory.Exists(path)) Directory.Delete(path, true); }
            catch (Exception e) { if (log != null) log("刪不掉 " + path + "：" + e.Message + "（下次更新成功後再清）"); }
        }

        void TryDeleteFile(string path)
        {
            try { if (File.Exists(path)) File.Delete(path); } catch (Exception e) { Log("刪不掉 " + path + "：" + e.Message); }
        }

        // 上次中斷留下的 versions\.staging-* 與 app\.download-*
        void CleanLeftovers()
        {
            try
            {
                if (Directory.Exists(p.Versions))
                    foreach (string d in Directory.GetDirectories(p.Versions, ".staging-*")) TryDeleteDir(d, Log);
                foreach (string d in Directory.GetDirectories(p.App, ".download-*")) TryDeleteDir(d, Log);
            }
            catch (Exception e) { Log("清暫存出錯：" + e.Message); }
        }

        // committed 之後：留目前版與前一版，其他版本資料夾（含安裝腳本中斷留下、沒人指到的）都清掉
        void Prune(string keepA, string keepB)
        {
            CleanLeftovers();
            try
            {
                foreach (string d in Directory.GetDirectories(p.Versions))
                {
                    string name = Path.GetFileName(d);
                    if (name.StartsWith(".") || Same(name, keepA) || Same(name, keepB)) continue;
                    Log("清掉更舊的版本：" + name);
                    TryDeleteDir(d, Log);
                }
            }
            catch (Exception e) { Log("清舊版出錯：" + e.Message); }
        }

        // 收尾：committed → 清舊版、同步開始功能表與 Windows 的登記；rolledback → 清掉失敗的新版；最後刪紀錄
        // （committed 寫完、收尾之前被關掉：下次開啟時 Resume 看到 committed 會再走這裡，同步跟著補做；register.ps1 可以重複執行）
        void Finalize(UpdateTxn t)
        {
            if (t.Phase == UpdateTxn.Committed)
            {
                Prune(t.To.Dir, t.From.Dir);
                SyncRegistration(t.To);
            }
            else
            {
                VersionRef cur = CurrentStore.Read(p.Current);
                if (!Same(t.To.Dir, t.From.Dir) && (cur == null || !Same(cur.Dir, t.To.Dir))) TryDeleteDir(DirPath(t.To.Dir), Log);
                CleanLeftovers();
            }
            TryDeleteFile(p.Txn);
        }

        // 同步登記（UpdateHost.SyncRegistration）：出錯只記一行，不影響交易結果
        void SyncRegistration(VersionRef v)
        {
            if (h.SyncRegistration == null) return;
            try { h.SyncRegistration(v); }
            catch (SimulatedCrash) { throw; }
            catch (Exception e) { Log("同步開始功能表與 Windows 的登記出錯（更新照樣算成功）：" + e.Message); }
        }

        // 還沒開始切換的 staged：丟掉（刪新版資料夾與紀錄）
        void Discard(UpdateTxn t)
        {
            VersionRef cur = CurrentStore.Read(p.Current);
            if (t.To != null && !Same(t.To.Dir, t.From.Dir) && (cur == null || !Same(cur.Dir, t.To.Dir))) TryDeleteDir(DirPath(t.To.Dir), Log);
            TryDeleteFile(p.Txn);
        }

        // 每次更新、啟動新版之前備份 config.json（檔名帶 from 版本）；沒有設定檔回 null
        string BackupConfig(string fromVersion)
        {
            string cfg = Path.Combine(p.DataDir, "config.json");
            if (!File.Exists(cfg)) { Log("資料位置沒有 config.json，不用備份"); return null; }
            string bas = "config.backup-" + fromVersion + "-" + Now().ToString("yyyyMMddHHmmss");
            string name = bas + ".json";
            int n = 2;
            while (File.Exists(Path.Combine(p.DataDir, name))) { name = bas + "-" + n + ".json"; n++; }
            File.Copy(cfg, Path.Combine(p.DataDir, name));
            Log("已備份設定：" + name);
            return name;
        }

        const int KeptConfigBackups = 5;
        static readonly System.Text.RegularExpressions.Regex ConfigBackupRe = new System.Text.RegularExpressions.Regex(@"\Aconfig\.backup-\d{1,6}\.\d{1,6}\.\d{1,6}-(\d{14})\.json\z");

        void PruneConfigBackups(string keepName)
        {
            try
            {
                List<KeyValuePair<string, string>> old = new List<KeyValuePair<string, string>>();
                int keep = KeptConfigBackups;
                foreach (string file in Directory.GetFiles(p.DataDir))
                {
                    string name = Path.GetFileName(file);
                    System.Text.RegularExpressions.Match m = ConfigBackupRe.Match(name);
                    if (!m.Success) continue;
                    if (Same(name, keepName)) keep--;
                    else old.Add(new KeyValuePair<string, string>(m.Groups[1].Value, name));
                }
                old.Sort(delegate(KeyValuePair<string, string> a, KeyValuePair<string, string> b)
                {
                    int byTime = string.CompareOrdinal(b.Key, a.Key);
                    return byTime != 0 ? byTime : string.CompareOrdinal(b.Value, a.Value);
                });
                int deleted = 0;
                for (int i = keep; i < old.Count; i++)
                {
                    try { File.Delete(Path.Combine(p.DataDir, old[i].Value)); deleted++; }
                    catch (SimulatedCrash) { throw; }
                    catch (Exception e) { Log("刪不掉舊的設定備份 " + old[i].Value + "：" + e.GetType().Name); }
                }
                if (deleted > 0) Log("清掉 " + deleted + " 份舊的設定備份");
            }
            catch (SimulatedCrash) { throw; }
            catch (Exception e) { Log("清舊的設定備份出錯：" + e.GetType().Name); }
        }

        // 交接：等對方寫「已接手」（或紀錄已經被別人往下推進／收尾）
        bool WaitHandoff(string token)
        {
            DateTime t0 = DateTime.Now;
            while ((DateTime.Now - t0).TotalMilliseconds < h.HandoffTimeoutMs)
            {
                UpdateTxn t = null;
                try { t = UpdateTxn.Read(p.Txn); } catch { }
                if (t == null) { if (!File.Exists(p.Txn)) return true; }
                else if (t.HandoffToken != token) return true;
                else if (t.HandoffPid != 0 && t.HandoffPid != h.Pid) return true;
                Thread.Sleep(h.PollMs > 0 ? h.PollMs : 50);
            }
            return false;
        }

        // 接手：紀錄上有交出來、還沒人接的 token → 寫自己的 pid 與時間
        void AckHandoff(UpdateTxn t)
        {
            if (t.HandoffToken == null || t.HandoffPid != 0) return;
            t.HandoffPid = h.Pid;
            t.HandoffAt = Now().ToString("o");
            Save(t);
            Log("已接手更新（" + t.Phase + "）");
        }

        static UpdateResult Abort(string reason, bool start) { return UpdateResult.Of(UpdateOutcome.Aborted, UpdateText.Aborted(reason), null, start, false); }
        static UpdateResult Skip(string message, bool start) { return UpdateResult.Of(UpdateOutcome.Skipped, message, null, start, false); }
        static UpdateResult Handed() { return UpdateResult.Of(UpdateOutcome.HandedOff, "已交給另一個圖示", null, false, true); }
        static UpdateResult Nothing(bool start) { return UpdateResult.Of(UpdateOutcome.NoTransaction, null, null, start, false); }

        UpdateResult NotRecovered(UpdateTxn t, bool exit)
        {
            Save(t);
            return UpdateResult.Of(UpdateOutcome.NotRecovered, UpdateText.NotRecovered(t.RecoverError), t.From.Version, false, exit);
        }

        UpdateResult NeedsRestoreResult(UpdateTxn t)
        {
            return UpdateResult.Of(UpdateOutcome.NeedsRestore, UpdateText.NeedsRestore(t.From.Version, t.Backup), t.From.Version, false, false);
        }

        // ================= 使用者按「更新到 x.y.z」（舊啟動器）=================
        public UpdateResult UpdateFrom(ReleaseInfo info, HttpFetcher fetcher)
        {
            try
            {
                if (!TakeLockNow()) return Skip(UpdateText.LockBusy, false);
                UpdateTxn t = Load();
                if (t != null && !t.Terminal) return Skip(UpdateText.Pending, false);
                if (t != null) Finalize(t);
                VersionRef cur = CurrentStore.Read(p.Current);
                if (cur == null || !IsMine(cur)) return Skip("目前的版本指標（current.json）不是這個圖示的版本，請結束圖示再重新開啟。", false);
                if (UpdateLogic.CompareVersions(info.Version, cur.Version) <= 0) return UpdateResult.Of(UpdateOutcome.UpToDate, UpdateText.UpToDate(cur.Version), cur.Version, false, false);
                CleanLeftovers();
                string dl = Path.Combine(p.App, ".download-" + UpdateLogic.NewToken());
                string dirName;
                try
                {
                    Directory.CreateDirectory(dl);
                    Status("下載 " + UpdateLogic.SumsName);
                    string sums = fetcher.GetText(info.SumsUrl, "download", MaxSumsBytes);
                    string want = UpdateLogic.FindSha256(sums, info.ZipName);
                    if (want == null) throw new UpdateError("UPDATE_BAD_SUMS", UpdateLogic.SumsName + " 裡沒有 " + info.ZipName + " 的雜湊");
                    Status("下載 " + info.ZipName);
                    string zip = Path.Combine(dl, info.ZipName);
                    fetcher.Download(info.ZipUrl, zip, MaxZipBytes);
                    Step("downloaded");
                    if (UpdateLogic.Sha256File(zip) != want) throw new UpdateError("UPDATE_HASH_MISMATCH", "下載的 zip 和 " + UpdateLogic.SumsName + " 的雜湊不符，沒有解壓");
                    Status("解壓並核對檔案");
                    dirName = Stager.Stage(p, zip, info.Version, Now(), h.Step);
                }
                catch (SimulatedCrash) { throw; }
                catch (UpdateError e) { TryDeleteDir(dl, Log); return Abort(e.Message, false); }
                catch (Exception e) { TryDeleteDir(dl, Log); return Abort("下載或解壓失敗：" + e.Message, false); }
                TryDeleteDir(dl, Log);
                t = new UpdateTxn();
                t.Id = UpdateLogic.NewToken();
                t.Source = "tray";
                t.Phase = UpdateTxn.Staged;
                t.From = cur;
                t.To = new VersionRef(info.Version, dirName);
                Save(t);
                Step("staged");
                return ApplyLocked(t);
            }
            finally { DropLock(); }
        }

        // ================= 套用安裝腳本放好的 staged（圖示在跑時收到 -ApplyStaged 的通知）=================
        public UpdateResult ApplyStagedNow()
        {
            try
            {
                if (!TakeLockNow()) return Skip(UpdateText.LockBusy, false);
                UpdateTxn t = Load();
                if (t == null || t.Phase != UpdateTxn.Staged) return Nothing(false);
                return ApplyLocked(t);
            }
            finally { DropLock(); }
        }

        // staged → 備份設定 → 停伺服器並確認 → switching、改 current.json → 交接給新版的啟動器（拿著更新鎖進來）
        UpdateResult ApplyLocked(UpdateTxn t)
        {
            VersionRef cur = CurrentStore.Read(p.Current);
            if (cur == null || !IsMine(cur) || !Same(cur.Dir, t.From.Dir))
            {
                Discard(t);
                return Abort("準備好的新版和目前的版本對不上（目前是 " + (cur == null ? "不明" : cur.Dir) + "，準備時是 " + t.From.Dir + "）", true);
            }
            try { Stager.VerifyRelease(DirPath(t.To.Dir), t.To.Version); }
            catch (UpdateError e) { Discard(t); return Abort(e.Message, true); }
            string pre = null;
            try { pre = h.Precheck != null ? h.Precheck() : null; } catch (Exception e) { pre = e.Message; }
            if (pre != null) { Discard(t); return Abort(pre, true); }

            Status("備份設定");
            t.Backup = BackupConfig(t.From.Version);
            Save(t);
            Step("backed-up");
            Status("停止伺服器");
            if (!Try(h.StopServer, "停止伺服器"))
            {
                t.FailReason = "停不掉目前的伺服器（或它的子行程沒清乾淨）";
                t.Phase = UpdateTxn.RolledBack;
                Save(t);
                Finalize(t);
                return Abort(t.FailReason, true);
            }
            Step("stopped");
            t.Phase = UpdateTxn.Switching;
            t.HandoffToken = UpdateLogic.NewToken();
            t.HandoffPid = 0;
            t.HandoffAt = null;
            Save(t);
            Step("switching");
            CurrentStore.Write(p.Current, t.To);
            Step("current-switched");
            Status("交給 " + t.To.Version + " 的圖示");
            DropLock();   // 接手的一方要拿更新鎖；這段期間別的安裝看到沒收尾的紀錄會停下
            TryDo(h.ReleaseInstance, "放掉單一實例");
            TryDo(h.LaunchResume, "啟動新版的圖示");
            Step("launched");
            if (WaitHandoff(t.HandoffToken)) return Handed();

            Log("新版的圖示 " + Seconds(h.HandoffTimeoutMs) + " 秒內沒有接手，自己回復");
            if (!Try(delegate { return h.AcquireInstance(5000); }, "拿回單一實例")) return Handed();
            if (!TakeLockWait()) return LockBusyResult(true);   // current.json 留在交接時的樣子，下次開啟照紀錄回復
            UpdateTxn now = Load();
            if (now == null) return Handed();
            return RollbackOwned(now, "新版的圖示 " + Seconds(h.HandoffTimeoutMs) + " 秒內沒有接手");
        }

        static int Seconds(int ms) { return Math.Max(1, (ms + 500) / 1000); }

        // ================= 啟動時：照紀錄接著做（拿到單一實例之後、啟動伺服器之前）=================
        // resumeFlag：launch.vbs -ResumeUpdate（被交接的一方）；applyStaged：-ApplyStaged（安裝腳本叫的）
        public UpdateResult Resume(bool resumeFlag, bool applyStaged)
        {
            try
            {
                UpdateTxn t = Load();
                if (t == null) return Nothing(true);
                if (t.Terminal)
                {
                    if (TakeLockNow()) Finalize(t);
                    return Nothing(true);
                }
                if (t.Phase == UpdateTxn.Staged)
                {
                    if (!TakeLockNow()) return Skip(UpdateText.LockBusy, true);
                    t = Load();
                    if (t == null || t.Phase != UpdateTxn.Staged) return Nothing(true);
                    // 安裝腳本放的（或帶 -ApplyStaged）：使用者要更新 → 套用；系統匣自己放的、還沒開始切換：當作沒更新過
                    if (applyStaged || t.Source == "install") return ApplyLocked(t);
                    Log("上一次的更新停在 staged（還沒切換），當作沒更新過");
                    Discard(t);
                    return Nothing(true);
                }
                // 拿到更新鎖才寫「已接手」、才動任何檔；拿不到 → 紀錄原樣留著、伺服器不啟動、圖示退出（交出來的一方等不到接手會自己退出）
                if (!TakeLockWait()) return LockBusyResult(true);
                t = Load();
                if (t == null) return Nothing(true);
                AckHandoff(t);
                if (t.Terminal) { Finalize(t); return Nothing(true); }
                if (t.Phase == UpdateTxn.Switching && resumeFlag && !t.RollingBack && IsMine(t.To)) return Forward(t);
                if (t.Phase == UpdateTxn.NeedsRestore && IsMine(t.From))
                {
                    VersionRef cur = CurrentStore.Read(p.Current);
                    if (cur == null || !Same(cur.Dir, t.From.Dir)) CurrentStore.Write(p.Current, t.From);
                    return NeedsRestoreResult(t);
                }
                string reason = t.Phase == UpdateTxn.Switching ? "切換途中中斷" : t.Phase == UpdateTxn.Verifying ? "新版驗證途中中斷" : null;
                return RollbackOwned(t, reason);
            }
            finally { DropLock(); }
        }

        // 新版的啟動器：verifying → 啟動新版伺服器、等健康檢查 → committed；失敗就回復
        UpdateResult Forward(UpdateTxn t)
        {
            t.Phase = UpdateTxn.Verifying;
            Save(t);
            Step("verifying");
            Status("啟動 " + t.To.Version + " 的伺服器並等健康檢查");
            bool ok = Try(h.StartAndWaitHealthy, "啟動新版的伺服器");
            Step("health-checked");
            if (ok)
            {
                // 新舊兩版附的腳本版本（寫 committed 之前讀：這時兩個版本資料夾都還在）
                string fromScript = UpdateLogic.ReadScriptVersionFromDir(DirPath(t.From.Dir));
                string toScript = UpdateLogic.ReadScriptVersionFromDir(DirPath(t.To.Dir));
                t.Phase = UpdateTxn.Committed;
                Save(t);
                Step("committed");
                Finalize(t);
                PruneConfigBackups(t.Backup);
                OpenSettingsAfterCommit(fromScript, toScript);
                return UpdateResult.Of(UpdateOutcome.Committed, UpdateText.Committed(t.To.Version), t.To.Version, false, false);
            }
            return RollbackOwned(t, "新版的伺服器沒有通過健康檢查");
        }

        // 這次交易走到 committed、Finalize 返回之後（plans/imt-lite-version-split.md 包 4）：腳本版本有變，而且開之前再查一次伺服器有回應，
        // 才開設定頁（UpdateHost.OpenSettings）。Finalize 本身不開：committed 後中斷、重開由 Resume 補做收尾的那一次不開（不重複開）。
        // 不看收尾的清舊版、同步登記、刪 update.json 有沒有成功。任何失敗只記紀錄，交易結果照樣是成功
        void OpenSettingsAfterCommit(string fromScript, string toScript)
        {
            if (h.OpenSettings == null) return;
            if (fromScript == null || toScript == null)
            {
                Log("讀不到" + (fromScript == null ? "更新前" : "新版") + "附的腳本版本，不開設定頁");
                return;
            }
            if (!UpdateLogic.ScriptVersionsDiffer(fromScript, toScript)) return;
            if (!Try(h.ServerHealthy, "確認伺服器有回應"))
            {
                Log("腳本有新版（" + fromScript + " → " + toScript + "），但伺服器現在沒有回應，不開設定頁");
                return;
            }
            try
            {
                Log("腳本有新版（" + fromScript + " → " + toScript + "），開設定頁");
                h.OpenSettings(toScript);
            }
            catch (SimulatedCrash) { throw; }
            catch (Exception e) { Log("開設定頁出錯（更新照樣算成功）：" + e.Message); }
        }

        // 回復到 From：停（這個啟動器的）伺服器並確認 → current.json 改回 From → 不是 From 的啟動器就交接給它；
        // 是的話 → --check-config（讀不進去 → rollback-needs-restore）→ 啟動、等健康檢查 → rolledback
        UpdateResult RollbackOwned(UpdateTxn t, string reason)
        {
            if (t.FailReason == null && reason != null) t.FailReason = reason;
            t.RollingBack = true;
            t.RecoverError = null;
            Save(t);
            Step("rollback");
            Status("回復：停止伺服器");
            if (!Try(h.StopServer, "停止伺服器"))
            {
                t.RecoverError = IsMine(t.To) ? "停不掉新版的伺服器（或它的子行程沒清乾淨）" : "停不掉伺服器（或它的子行程沒清乾淨）";
                return NotRecovered(t, false);
            }
            Step("rollback-stopped");
            VersionRef cur = CurrentStore.Read(p.Current);
            if (cur == null || !Same(cur.Dir, t.From.Dir)) CurrentStore.Write(p.Current, t.From);
            Step("rollback-pointer");
            if (!IsMine(t.From))
            {
                t.HandoffToken = UpdateLogic.NewToken();
                t.HandoffPid = 0;
                t.HandoffAt = null;
                Save(t);
                DropLock();
                Status("回復：交給 " + t.From.Version + " 的圖示");
                TryDo(h.ReleaseInstance, "放掉單一實例");
                TryDo(h.LaunchResume, "啟動舊版的圖示");
                Step("rollback-launched");
                if (WaitHandoff(t.HandoffToken)) return Handed();
                if (!Try(delegate { return h.AcquireInstance(5000); }, "拿回單一實例")) return Handed();
                string why = t.From.Version + " 的圖示 " + Seconds(h.HandoffTimeoutMs) + " 秒內沒有起來";
                // 放掉單一實例讓下次開啟的（current.json 已經指回 From）接著回復；拿不到更新鎖就不寫紀錄，只回報
                if (!TakeLockWait()) return UpdateResult.Of(UpdateOutcome.NotRecovered, UpdateText.NotRecovered(why), t.From.Version, false, true);
                UpdateTxn now = Load();
                if (now == null) return Handed();
                now.RecoverError = why;
                return NotRecovered(now, true);
            }
            Status("回復：檢查 " + t.From.Version + " 讀不讀得進現在的設定");
            int code = CheckConfig(t.From.Dir);
            if (code != 0 && code != 2)
            {
                Log(t.From.Version + " 的 --check-config 結束碼 " + code + "：停在 rollback-needs-restore");
                t.Phase = UpdateTxn.NeedsRestore;
                Save(t);
                return NeedsRestoreResult(t);
            }
            Step("rollback-config-ok");
            Status("回復：啟動 " + t.From.Version + " 的伺服器");
            if (!Try(h.StartAndWaitHealthy, "啟動舊版的伺服器"))
            {
                t.RecoverError = t.From.Version + " 的伺服器也沒有通過健康檢查";
                return NotRecovered(t, false);
            }
            t.Phase = UpdateTxn.RolledBack;
            Save(t);
            Step("rolledback");
            Finalize(t);
            return UpdateResult.Of(UpdateOutcome.RolledBack, UpdateText.RolledBack(t.From.Version, t.FailReason), t.From.Version, false, false);
        }

        // ================= rollback-needs-restore：使用者同意還原更新前的設定 =================
        public UpdateResult RestoreConfig()
        {
            try
            {
                // 設定與紀錄都不動；圖示不退出、選單的「還原…」還在，稍後可以再按
                if (!TakeLockWait()) return UpdateResult.Of(UpdateOutcome.Skipped, UpdateText.LockBusyRestore, null, false, false);
                UpdateTxn t = Load();
                if (t == null || t.Phase != UpdateTxn.NeedsRestore || !IsMine(t.From)) return Nothing(false);
                string backup = t.Backup == null ? null : Path.Combine(p.DataDir, t.Backup);
                if (backup == null || !File.Exists(backup))
                    return UpdateResult.Of(UpdateOutcome.NeedsRestore, UpdateText.NoBackup(t.From.Version), t.From.Version, false, false);
                string cfg = Path.Combine(p.DataDir, "config.json");
                if (File.Exists(cfg))
                {
                    string keep = Path.Combine(p.DataDir, "config.after-update-" + Now().ToString("yyyyMMddHHmmss") + ".json");
                    if (!File.Exists(keep)) File.Copy(cfg, keep);
                    Log("更新後的設定另存為 " + Path.GetFileName(keep));
                }
                string tmp = cfg + ".tmp-" + UpdateLogic.NewToken();
                File.Copy(backup, tmp);
                if (File.Exists(cfg)) File.Replace(tmp, cfg, null); else File.Move(tmp, cfg);
                Log("已換回更新前的設定 " + t.Backup);
                int code = CheckConfig(t.From.Dir);
                if (code != 0 && code != 2)
                    return UpdateResult.Of(UpdateOutcome.NeedsRestore, UpdateText.RestoreStillBad(t.From.Version), t.From.Version, false, false);
                if (!Try(h.StartAndWaitHealthy, "啟動舊版的伺服器"))
                {
                    t.RecoverError = t.From.Version + " 的伺服器沒有通過健康檢查";
                    return NotRecovered(t, false);
                }
                t.Phase = UpdateTxn.RolledBack;
                Save(t);
                Finalize(t);
                return UpdateResult.Of(UpdateOutcome.RolledBack, UpdateText.Restored(t.From.Version), t.From.Version, false, false);
            }
            finally { DropLock(); }
        }
    }

    // imt-tray.ps1 用的介面層：背景執行、狀態快照（介面每秒讀）、氣泡提示佇列、-ApplyStaged 的通知
    public class UpdateController
    {
        public const string ApplyEventName = "Local\\yakuru-tray-release-apply";

        readonly Supervisor sup;
        readonly bool isRelease;
        readonly bool installed;
        readonly bool test;
        readonly string latestUrl;
        readonly string currentVersion;
        readonly Updater updater;
        readonly object lk = new object();
        readonly Queue<string[]> balloons = new Queue<string[]>();
        bool busy;
        string statusText;
        ReleaseInfo latest;
        string gitNotice;
        string checkNote;   // 上一次「檢查更新」的結果（選單顯示；含檢查時間）；沒有＝null
        string needsRestoreFrom;
        bool exitRequested;
        string exitMessage;
        EventWaitHandle applyEvent;

        // launcher：launch.vbs（公開版的固定入口；沒有＝沒用安裝腳本裝）；appVersion：程式（發佈）版本（imt-tray.ps1 傳 Supervisor.AppVersion()）；
        // testSource：只有 imt-tray.ps1 帶 -UpdateTest 時才給（本機的 latest.json 網址），其他時候 null。
        // 目前版本（檢查更新的比較基準）只用程式版本、不用腳本的 @version（plans/imt-lite-version-split.md 包 3）：
        // 公開版 → release.json 的 version（讀不到才用合法的 appVersion）；git clone → 合法的 appVersion，沒有再讀 package.json 的 version；都沒有 → null（版本不明）
        public UpdateController(Supervisor sup, InstanceLock inst, string launcher, string nodeExe, bool isRelease, string appVersion, string testSource)
        {
            this.sup = sup;
            this.isRelease = isRelease;
            test = !string.IsNullOrEmpty(testSource);
            latestUrl = test ? testSource : UpdateLogic.LatestUrl;
            string dir = sup.ServerDir;
            string given = UpdateLogic.IsVersion(appVersion) ? appVersion : null;
            currentVersion = isRelease
                ? (UpdateLogic.ReadAppVersion(dir, true) ?? given)
                : (given ?? UpdateLogic.ReadAppVersion(dir, false));
            string versions = Path.GetDirectoryName(dir);
            string app = versions == null ? null : Path.GetDirectoryName(versions);
            installed = isRelease && !string.IsNullOrEmpty(launcher) && app != null
                && string.Equals(Path.GetFileName(versions), "versions", StringComparison.OrdinalIgnoreCase)
                && string.Equals(Path.GetDirectoryName(Path.GetFullPath(launcher)).TrimEnd('\\'), app.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase)
                && File.Exists(Path.Combine(app, "current.json"));
            if (installed)
            {
                UpdatePaths paths = UpdatePaths.For(app, Path.GetDirectoryName(Logic.ConfigPathFor(dir)));
                UpdateHost host = UpdateHost.ForSupervisor(sup, inst, launcher, nodeExe, test ? " -UpdateTest -UpdateTestSource \"" + testSource.Replace("\"", "") + "\"" : null);
                host.Status = delegate(string s) { lock (lk) { statusText = UpdateText.MenuBusy(s); } };
                updater = new Updater(paths, Path.GetFileName(dir), host);
            }
        }

        // ---- 介面讀的快照 ----
        public bool Busy { get { lock (lk) return busy; } }
        public bool Installed { get { return installed; } }
        public bool IsRelease { get { return isRelease; } }
        public string CurrentVersion { get { return currentVersion; } }
        public string StatusText { get { lock (lk) return statusText; } }
        public string UpdateVersion { get { lock (lk) return latest == null ? null : latest.Version; } }   // 有新版而且可以由圖示更新時才有值
        public string GitNotice { get { lock (lk) return gitNotice; } }
        public string CheckNote { get { lock (lk) return checkNote; } }   // 選單顯示上一次檢查更新的結果（Windows 開著勿擾時氣泡不會跳出來）
        // 選單那一行（imt-tray.ps1 的 $miUpdStatus）：進行中 → 需要還原設定 → 最近一次檢查的結果 → 之前留下的 git 新版提示；沒有字回 ""
        public string MenuLine
        {
            get
            {
                lock (lk)
                {
                    if (busy && !string.IsNullOrEmpty(statusText)) return statusText;
                    if (!string.IsNullOrEmpty(needsRestoreFrom)) return UpdateText.MenuNeedsRestore(needsRestoreFrom);
                    if (!string.IsNullOrEmpty(checkNote)) return checkNote;
                    if (!string.IsNullOrEmpty(gitNotice)) return gitNotice;
                    return "";
                }
            }
        }
        public string NeedsRestoreFrom { get { lock (lk) return needsRestoreFrom; } }
        public bool ExitRequested { get { lock (lk) return exitRequested; } }
        public string ExitMessage { get { lock (lk) return exitMessage; } }

        // { 標題, 內文, Info|Warning|Error }；沒有回 null
        public string[] TakeBalloon() { lock (lk) return balloons.Count == 0 ? null : balloons.Dequeue(); }

        void Balloon(string title, string text, string level)
        {
            lock (lk) balloons.Enqueue(new string[] { title, text, level });
        }

        bool Run(string label, Action work)
        {
            lock (lk)
            {
                if (busy || exitRequested) return false;
                busy = true;
                statusText = label;
            }
            ThreadPool.QueueUserWorkItem(delegate
            {
                try { work(); }
                catch (Exception e)
                {
                    sup.Note("[更新] 程式出錯：" + e);
                    Balloon(UpdateText.TitleFailed, "更新的程式出錯：" + e.Message + "（紀錄裡有細節）", "Error");
                }
                finally
                {
                    sup.SuspendAutoRestart(false);
                    lock (lk) { busy = false; statusText = null; }
                }
            });
            return true;
        }

        void Handle(UpdateResult r)
        {
            if (r == null) return;
            if (r.Message != null) sup.Note("[更新] " + r.Outcome + "：" + r.Message);
            switch (r.Outcome)
            {
                case UpdateOutcome.UpToDate: Balloon(UpdateText.Title, r.Message, "Info"); break;
                case UpdateOutcome.Skipped: Balloon(UpdateText.Title, r.Message, "Warning"); break;
                case UpdateOutcome.Aborted: Balloon(UpdateText.TitleFailed, r.Message, "Warning"); break;
                case UpdateOutcome.HandedOff: break;
                case UpdateOutcome.Committed:
                    lock (lk) { latest = null; needsRestoreFrom = null; }
                    Balloon(UpdateText.TitleUpdated, r.Message, "Info");
                    break;
                case UpdateOutcome.RolledBack:
                    lock (lk) needsRestoreFrom = null;
                    Balloon(UpdateText.TitleFailed, r.Message, "Warning");
                    break;
                case UpdateOutcome.NotRecovered:
                    Balloon(UpdateText.TitleNotRecovered, r.Message, "Error");
                    break;
                case UpdateOutcome.NeedsRestore:
                    lock (lk) needsRestoreFrom = r.Version;
                    Balloon(UpdateText.TitleFailed, r.Message, "Error");
                    break;
            }
            // 要退出：交給了另一個圖示（不用說明），或要讓下次開啟的接著做（拿不到更新鎖、交接失敗：退出前跳說明）
            if (r.Exit) lock (lk) { exitRequested = true; if (r.Outcome != UpdateOutcome.HandedOff) exitMessage = r.Message; }
            if (r.StartServer)
            {
                sup.SuspendAutoRestart(false);
                sup.Start();
            }
        }

        // 啟動：公開版先照交易紀錄接著做（Updater.Resume），沒有交易才照常啟動伺服器；不是安裝版直接啟動
        public void BeginStartup(bool applyStaged, bool resume)
        {
            if (!installed) { sup.Start(); return; }
            StartApplyListener();
            if (!Run(UpdateText.MenuBusy("檢查上一次的更新"), delegate { sup.SuspendAutoRestart(true); Handle(updater.Resume(resume, applyStaged)); }))
                sup.Start();
        }

        // 「檢查更新」：只在使用者按的時候連一次
        public bool BeginCheck()
        {
            return Run(UpdateText.MenuChecking, delegate
            {
                lock (lk) checkNote = null;
                HttpFetcher f = new HttpFetcher();
                f.Test = test;
                ReleaseInfo info;
                try { info = UpdateLogic.ParseLatest(f.GetText(latestUrl, "api", 1024 * 1024), test); }
                catch (UpdateError e)
                {
                    // GitHub 上還沒有發佈任何版本（404）＝沒有新版，不算失敗
                    if (e.Code == "UPDATE_NO_RELEASE")
                    {
                        string none = UpdateText.NoRelease(currentVersion);
                        lock (lk) { latest = null; gitNotice = null; }
                        CheckResult(none, none);
                        Balloon(UpdateText.Title, none, "Info");
                        return;
                    }
                    string failed = UpdateText.CheckFailed(e.Message);
                    CheckResult(failed, failed);
                    Balloon(UpdateText.Title, failed, "Warning");
                    return;
                }
                bool newer = !UpdateLogic.IsVersion(currentVersion) || UpdateLogic.CompareVersions(info.Version, currentVersion) > 0;
                if (!newer)
                {
                    string same = UpdateText.UpToDate(currentVersion);
                    lock (lk) { latest = null; gitNotice = null; }
                    CheckResult(same, same);
                    Balloon(UpdateText.Title, same, "Info");
                    return;
                }
                if (installed)
                {
                    lock (lk) latest = info;
                    CheckResult(UpdateText.Available(info.Version), UpdateText.MenuAvailable(info.Version));
                    Balloon(UpdateText.Title, UpdateText.Available(info.Version), "Info");
                }
                else if (isRelease)
                {
                    string zip = UpdateText.ZipAvailable(info.Version);
                    CheckResult(zip, zip);
                    Balloon(UpdateText.Title, zip, "Info");
                }
                else
                {
                    // git clone：選單那一行已經有 gitNotice，CheckNote 不設
                    lock (lk) gitNotice = UpdateText.MenuGitNotice(info.Version);
                    CheckResult(UpdateText.GitAvailable(info.Version), null);
                    Balloon(UpdateText.Title, UpdateText.GitAvailable(info.Version), "Info");
                }
            });
        }

        // 檢查更新的結果：記一行紀錄（logText），選單那一行（menuText＋檢查時間；null＝不設）
        void CheckResult(string logText, string menuText)
        {
            sup.Note("[更新] 檢查更新：" + logText);
            string note = menuText == null ? null : UpdateText.MenuChecked(menuText, DateTime.Now);
            lock (lk) checkNote = note;
        }

        // 「更新到 x.y.z」
        public bool BeginUpdate()
        {
            ReleaseInfo info;
            lock (lk) info = latest;
            if (!installed || info == null) return false;
            if (sup.Snap().State == TrayState.External)
            {
                Balloon(UpdateText.TitleFailed, UpdateText.Aborted(UpdateText.ExternalServer), "Warning");
                return false;
            }
            return Run(UpdateText.MenuBusy("準備中"), delegate
            {
                lock (lk) checkNote = null;   // 更新中與更新後不留舊的「有新版」
                sup.SuspendAutoRestart(true);
                HttpFetcher f = new HttpFetcher();
                f.Test = test;
                Handle(updater.UpdateFrom(info, f));
            });
        }

        // 「還原更新前的設定並啟動 x.y.z」（imt-tray.ps1 先問過使用者）
        public bool BeginRestore()
        {
            if (!installed) return false;
            return Run(UpdateText.MenuBusy("還原設定"), delegate { sup.SuspendAutoRestart(true); Handle(updater.RestoreConfig()); });
        }

        // 安裝腳本放好 staged 後執行 launch.vbs -ApplyStaged：圖示已經在跑時，新開的那一個只負責通知這裡（SignalApply）
        void StartApplyListener()
        {
            if (applyEvent != null) return;
            try
            {
                bool created;
                applyEvent = new EventWaitHandle(false, EventResetMode.AutoReset, ApplyEventName, out created);
            }
            catch (Exception e) { sup.Note("[更新] 沒辦法建立套用更新的通知：" + e.Message); return; }
            Thread t = new Thread(delegate()
            {
                for (;;)
                {
                    applyEvent.WaitOne();
                    // 正在做別的事（檢查更新、啟動時的收尾）就等它做完再套用
                    while (!Run(UpdateText.MenuBusy("套用準備好的新版"), delegate { sup.SuspendAutoRestart(true); Handle(updater.ApplyStagedNow()); }))
                    {
                        if (ExitRequested) return;
                        Thread.Sleep(500);
                    }
                }
            });
            t.IsBackground = true;
            t.Start();
        }

        public static bool SignalApply()
        {
            EventWaitHandle ev;
            try { if (!EventWaitHandle.TryOpenExisting(ApplyEventName, out ev)) return false; }
            catch { return false; }
            using (ev) return ev.Set();
        }
    }
}
