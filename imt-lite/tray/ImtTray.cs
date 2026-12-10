// imt-lite 系統匣啟動器的核心（plans/imt-lite-distribution.md 階段 1）。由 imt-tray.ps1 以 Add-Type 編譯載入。
// Windows PowerShell 5.1 的 Add-Type 用 C# 5：不能用字串內插、?.、=> 成員。
//
// - Logic：純函式（狀態判斷、自動重啟上限），test/tray.test.js 直接呼叫。
// - Supervisor：啟動器是伺服器的父行程。啟動 node server.js（IMT_TRAY_CONTROL=1）、把輸出寫進紀錄檔（有上限、輪替）、
//   帶通行碼查既有的 /api/status 當健康檢查、經標準輸入送 stop 優雅關閉（逾時才結束這一個 node 行程，不砍樹）、
//   異常結束時先跑 node instance.js --cleanup 確認殘留清乾淨，才在上限內自動重啟。
// - 子行程不另外處理：Windows 上 node 的非 detached 子行程（含 venv 的孫行程）在 node 結束時由系統一起結束；
//   萬一留下，由 instance.js 依實例 marker 清。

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

        // ---- 資料位置（config.json 與快取放哪裡）：和 imt-lite/data-dir.js 同一條規則，兩份用同一張案例表測
        // （test/fixtures/data-dir-cases.json；改規則時兩邊與案例表一起改）----
        // 1. IMT_DATA_DIR 是絕對路徑 → 照原樣用；2. 程式目錄有 release.json → %LOCALAPPDATA%\imt-lite\data（沒有 LOCALAPPDATA → 程式目錄）；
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
                    return localAppData.TrimEnd('\\', '/') + "\\imt-lite\\data";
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
        public const string ReleaseMutexName = "Local\\imt-lite-tray-release";
        public const string ReleaseLogFileName = "server-release.log";
        public const string ReleaseRunName = "imt-lite-tray";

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
            id.MutexName = "Local\\imt-lite-tray-" + hash;
            id.LogFileName = "server-" + hash + ".log";
            id.RunName = "imt-lite-tray-" + hash;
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
        public string LogFileName;    // %LOCALAPPDATA%\imt-lite\logs\ 底下的伺服器紀錄檔名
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
        // 位置照資料位置規則（Logic.ConfigPathFor）：公開版在 %LOCALAPPDATA%\imt-lite\data，開發環境在程式目錄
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
}
