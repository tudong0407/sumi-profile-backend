using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace SuMiSyncAll
{
    class NodeResult
    {
        public string Name;
        public int HttpStatus;
        public string Summary;
        public bool Restarted;
    }

    class Program
    {
        static string ComputeSyncToken(string supabaseKey)
        {
            using (var sha = SHA256.Create())
            {
                byte[] bytes = sha.ComputeHash(Encoding.UTF8.GetBytes("sumi-sync:" + supabaseKey.Trim()));
                var sb = new StringBuilder(bytes.Length * 2);
                for (int i = 0; i < bytes.Length; i++) sb.Append(bytes[i].ToString("x2"));
                return sb.ToString();
            }
        }

        static Dictionary<string, string> LoadEnv(string filePath)
        {
            var map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            if (!File.Exists(filePath)) return map;
            foreach (string raw in File.ReadAllLines(filePath, Encoding.UTF8))
            {
                string line = raw.Trim();
                if (line.Length == 0 || line.StartsWith("#")) continue;
                int eq = line.IndexOf('=');
                if (eq <= 0) continue;
                string k = line.Substring(0, eq).Trim();
                string v = line.Substring(eq + 1).Trim().Trim('"', '\'');
                map[k] = v;
            }
            return map;
        }

        static string FindRepoRoot()
        {
            string exeDir = AppDomain.CurrentDomain.BaseDirectory;
            string[] candidates = new string[]
            {
                exeDir,
                Path.GetFullPath(Path.Combine(exeDir, "..")),
                Path.GetFullPath(Path.Combine(exeDir, "..", "..")),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".gemini", "antigravity", "scratch", "sumi-profile-backend"),
                @"D:\sumi-server\sumi-profile-backend"
            };
            foreach (string dir in candidates)
            {
                if (File.Exists(Path.Combine(dir, ".env")) && File.Exists(Path.Combine(dir, "package.json")))
                {
                    return dir;
                }
            }
            return null;
        }

        static string ExtractJsonStr(string json, string key)
        {
            var m = Regex.Match(json ?? "", "\"" + Regex.Escape(key) + "\"\\s*:\\s*\"([^\"]*)\"");
            return m.Success ? m.Groups[1].Value : "";
        }

        static bool ExtractJsonBool(string json, string key)
        {
            var m = Regex.Match(json ?? "", "\"" + Regex.Escape(key) + "\"\\s*:\\s*(true|false)");
            return m.Success && m.Groups[1].Value == "true";
        }

        static string HttpCall(string method, string url, string syncToken, int timeoutMs, out int statusCode)
        {
            statusCode = 0;
            try
            {
                var req = (HttpWebRequest)WebRequest.Create(url);
                req.Method = method;
                req.Timeout = timeoutMs;
                req.ReadWriteTimeout = timeoutMs;
                if (!string.IsNullOrEmpty(syncToken)) req.Headers["x-sync-key"] = syncToken;
                if (method == "POST")
                {
                    byte[] payload = Encoding.UTF8.GetBytes("{\"reason\":\"SuMi_Sync_All.exe\"}");
                    req.ContentType = "application/json";
                    req.ContentLength = payload.Length;
                    using (var s = req.GetRequestStream()) s.Write(payload, 0, payload.Length);
                }
                using (var resp = (HttpWebResponse)req.GetResponse())
                {
                    statusCode = (int)resp.StatusCode;
                    using (var reader = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
                    {
                        return reader.ReadToEnd();
                    }
                }
            }
            catch (WebException ex)
            {
                if (ex.Response is HttpWebResponse)
                {
                    var errResp = (HttpWebResponse)ex.Response;
                    statusCode = (int)errResp.StatusCode;
                    try
                    {
                        using (var reader = new StreamReader(errResp.GetResponseStream(), Encoding.UTF8))
                        {
                            return reader.ReadToEnd();
                        }
                    }
                    catch { return ex.Message; }
                }
                return ex.Message;
            }
            catch (Exception ex)
            {
                return ex.Message;
            }
        }

        static NodeResult TriggerUpdate(string name, string url, string syncToken)
        {
            int status;
            string body = HttpCall("POST", url, syncToken, 20000, out status);
            bool ok = status == 200 && ExtractJsonBool(body, "ok");
            bool updated = ExtractJsonBool(body, "updated");
            string beforeSha = ExtractJsonStr(body, "before_sha");
            string afterSha = ExtractJsonStr(body, "after_sha");
            string msg = ExtractJsonStr(body, "message");
            string summary;
            if (ok && updated)
            {
                summary = string.Format("CAP NHAT {0} -> {1} (dang restart)", beforeSha, afterSha);
            }
            else if (ok)
            {
                summary = string.Format("Da o ban moi nhat ({0})", afterSha);
            }
            else
            {
                summary = string.Format("HTTP {0}: {1}", status, string.IsNullOrEmpty(msg) ? body : msg);
            }
            return new NodeResult
            {
                Name = name,
                HttpStatus = status,
                Summary = summary,
                Restarted = ok && updated
            };
        }

        static string CheckHealthLine(string label, string url, int maxAttempts = 1)
        {
            for (int attempt = 1; attempt <= maxAttempts; attempt++)
            {
                var sw = Stopwatch.StartNew();
                int status;
                string body = HttpCall("GET", url, null, 8000, out status);
                sw.Stop();
                if (status == 200)
                {
                    string st = ExtractJsonStr(body, "status");
                    string ver = ExtractJsonStr(body, "update_version");
                    string sha = ExtractJsonStr(body, "git_sha");
                    string mode = ExtractJsonStr(body, "mode");
                    if (!string.IsNullOrEmpty(mode))
                    {
                        return string.Format("  [OK] {0,-10} | HTTP 200 | {1,4}ms | mode={2}", label, sw.ElapsedMilliseconds, mode);
                    }
                    return string.Format("  [OK] {0,-10} | HTTP 200 | {1,4}ms | ver={2} | sha={3} | {4}", label, sw.ElapsedMilliseconds, ver, string.IsNullOrEmpty(sha) ? "-" : sha, st);
                }
                if (attempt < maxAttempts)
                {
                    Thread.Sleep(2500);
                    continue;
                }
                return string.Format("  [!!] {0,-10} | HTTP {1} | {2,4}ms | {3}", label, status, sw.ElapsedMilliseconds, (body ?? "").Length > 90 ? body.Substring(0, 90) : body);
            }
            return string.Format("  [!!] {0,-10} | Khong co phan hoi", label);
        }

        static void Main(string[] args)
        {
            Console.OutputEncoding = Encoding.UTF8;
            ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072 | SecurityProtocolType.Tls12;

            Console.WriteLine("============================================================");
            Console.WriteLine("  SUMI FAMILY — DONG BO CODE & RESTART TU DONG (TUF + LEGACY)");
            Console.WriteLine("============================================================");

            string repoRoot = FindRepoRoot();
            string syncToken = "";
            if (repoRoot != null)
            {
                var env = LoadEnv(Path.Combine(repoRoot, ".env"));
                if (env.ContainsKey("ADMIN_SYNC_SECRET") && !string.IsNullOrEmpty(env["ADMIN_SYNC_SECRET"]))
                {
                    syncToken = env["ADMIN_SYNC_SECRET"];
                }
                else if (env.ContainsKey("BACKEND_API_KEY") && !string.IsNullOrEmpty(env["BACKEND_API_KEY"]))
                {
                    syncToken = env["BACKEND_API_KEY"];
                }
                else if (env.ContainsKey("SUPABASE_KEY") && !string.IsNullOrEmpty(env["SUPABASE_KEY"]))
                {
                    syncToken = ComputeSyncToken(env["SUPABASE_KEY"]);
                }
            }
            else
            {
                string exeKeyFile = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "sync.key");
                if (File.Exists(exeKeyFile)) syncToken = File.ReadAllText(exeKeyFile, Encoding.UTF8).Trim();
            }

            if (string.IsNullOrEmpty(syncToken))
            {
                Console.ForegroundColor = ConsoleColor.Red;
                Console.WriteLine("[LOI] Khong tim thay .env (SUPABASE_KEY / ADMIN_SYNC_SECRET) de xac thuc.");
                Console.WriteLine("Hay dat file .exe trong thu muc sumi-profile-backend/dist hoac dat file sync.key ben canh.");
                Console.ResetColor();
                WaitExit(1);
                return;
            }

            Console.WriteLine("[1/3] Dang gui lenh git pull + restart toi TUF & Legacy...");
            NodeResult tufRes = null;
            NodeResult legacyRes = null;
            var t1 = new Thread(() => { tufRes = TriggerUpdate("TUF", "https://tuf.thodong.com/api/admin/self-update", syncToken); });
            var t2 = new Thread(() => { legacyRes = TriggerUpdate("Legacy", "https://legacy.thodong.com/api/admin/self-update", syncToken); });
            t1.Start();
            t2.Start();
            t1.Join();
            t2.Join();

            Console.WriteLine("  - TUF   : " + tufRes.Summary);
            Console.WriteLine("  - Legacy: " + legacyRes.Summary);

            if (tufRes.Restarted || legacyRes.Restarted)
            {
                Console.WriteLine("[2/3] Doi 5 giay cho PM2 (TUF) & run_backend.ps1 (Legacy) khoi dong lai...");
                Thread.Sleep(5000);
            }
            else
            {
                Console.WriteLine("[2/3] Khong co may nao can restart.");
            }

            Console.WriteLine("[3/3] Kiem tra suc khoe toan he thong:");
            Console.WriteLine(CheckHealthLine("TUF", "https://tuf.thodong.com/health", 3));
            Console.WriteLine(CheckHealthLine("Legacy", "https://legacy.thodong.com/health", 3));
            Console.WriteLine(CheckHealthLine("Render", "https://sumi-profile-backend.onrender.com/health", 2));
            Console.WriteLine(CheckHealthLine("Router", "https://api.thodong.com/_router/health", 2));

            Console.WriteLine("============================================================");
            WaitExit(0);
        }

        static void WaitExit(int code)
        {
            if (Environment.GetEnvironmentVariable("SUMI_SYNC_NO_PAUSE") == "1")
            {
                Environment.ExitCode = code;
                return;
            }
            Console.WriteLine("Nhan phim bat ky de dong cua so...");
            try { Console.ReadKey(true); } catch { }
            Environment.ExitCode = code;
        }
    }
}
