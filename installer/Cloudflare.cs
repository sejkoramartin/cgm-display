// Runs Cloudflare's own tool (wrangler). The sign-in stays inside that tool:
// this program never reads or stores the user's Cloudflare password or token.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

class Result
{
    public int Code;
    public string Out = "";
    public string All = "";
}

class StepFailed : Exception
{
    public StepFailed(string step, string detail) : base(step + ": " + Tail(detail)) { }
    static string Tail(string s)
    {
        s = Regex.Replace(s ?? "", @"\x1b\[[0-9;]*m", "").Trim();
        return s.Length > 600 ? "…" + s.Substring(s.Length - 600) : s;
    }
}

class Cloudflare
{
    public const string App = "cgm-display";
    const string NodeVersion = "v22.24.0";
    const string WranglerVersion = "4.177.0";
    const string Scopes = "account:read user:read workers:write workers_scripts:write d1:write";

    readonly string work = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "cgm-display-installer");
    readonly Dictionary<string, string> env = new Dictionary<string, string>();
    readonly JavaScriptSerializer json = new JavaScriptSerializer();
    string node, wrangler;
    Process running;
    public bool SignedInHere;

    public Cloudflare()
    {
        env["NO_COLOR"] = "1";
        env["WRANGLER_HIDE_BANNER"] = "true";
    }

    // --- Tools: a private copy of Node.js and wrangler, removed at the end ---

    public async Task Prepare(Action<string, int> progress)
    {
        if (wrangler != null) return;
        await Task.Run(() => DeleteWork());
        Directory.CreateDirectory(work);
        string name = "node-" + NodeVersion + "-win-x64";
        string site = "https://nodejs.org/dist/" + NodeVersion + "/";
#if TEST
        site = Environment.GetEnvironmentVariable("TEST_SITE");
#endif
        string zip = Path.Combine(work, "node.zip");
        string sums;
        using (var web = new WebClient())
        {
            web.DownloadProgressChanged += (s, e) => progress(T.Get("tools1"), e.ProgressPercentage);
            await web.DownloadFileTaskAsync(new Uri(site + name + ".zip"), zip);
            sums = await web.DownloadStringTaskAsync(new Uri(site + "SHASUMS256.txt"));
        }
        progress(T.Get("tools2"), -1);
        string root = Path.Combine(work, "node");
        await Task.Run(() =>
        {
            string hash;
            using (var sha = SHA256.Create())
            using (var file = File.OpenRead(zip))
                hash = BitConverter.ToString(sha.ComputeHash(file)).Replace("-", "").ToLowerInvariant();
            if (!sums.Split(new[] { '\n' }).Any(l => l.Trim() == hash + "  " + name + ".zip")) throw new StepFailed("node", T.Get("damaged"));
            using (var archive = ZipFile.OpenRead(zip))
                foreach (var entry in archive.Entries)
                {
                    string path = entry.FullName.Substring(name.Length + 1);
                    if (path != "node.exe" && !path.StartsWith("node_modules/npm/") || path.EndsWith("/")) continue;
                    string target = Path.GetFullPath(Path.Combine(root, path));
                    if (!target.StartsWith(root + Path.DirectorySeparatorChar)) continue;
                    Directory.CreateDirectory(Path.GetDirectoryName(target));
                    entry.ExtractToFile(target);
                }
            File.Delete(zip);
        });
        node = Path.Combine(root, "node.exe");
#if TEST
        Process.Start("chmod", "+x " + node).WaitForExit();
#endif
        env["PATH"] = root + Path.PathSeparator + Environment.GetEnvironmentVariable("PATH");
        File.WriteAllText(Path.Combine(work, "package.json"), "{\"private\":true}");
        var npm = await Run(Quote(Path.Combine(root, "node_modules", "npm", "bin", "npm-cli.js")) +
            " install wrangler@" + WranglerVersion + " --no-audit --no-fund --loglevel=error");
        if (npm.Code != 0) throw new StepFailed("npm", npm.All);
        string tool = Path.Combine(work, "node_modules", "wrangler", "bin", "wrangler.js");
        if (!File.Exists(tool)) throw new StepFailed("wrangler", tool);
#if TEST
        tool = Environment.GetEnvironmentVariable("TEST_WRANGLER");
#endif
        using (var from = Assembly.GetExecutingAssembly().GetManifestResourceStream("worker.js"))
        using (var to = File.Create(Path.Combine(work, "worker.js")))
            await from.CopyToAsync(to);
        wrangler = tool;
    }

    // --- Account ---

    /// Signed-in user, or null. Fields: email, accounts[{id, name}].
    public async Task<Dictionary<string, object>> WhoAmI()
    {
        return Json(await Tool("whoami --json")) as Dictionary<string, object>;
    }

    public static List<KeyValuePair<string, string>> Accounts(Dictionary<string, object> me)
    {
        object list;
        var found = new List<KeyValuePair<string, string>>();
        if (me != null && me.TryGetValue("accounts", out list))
            foreach (var a in Items(list)) found.Add(new KeyValuePair<string, string>(Text(a, "id"), Text(a, "name")));
        return found;
    }

    public void UseAccount(string id) { env["CLOUDFLARE_ACCOUNT_ID"] = id; }

    public async Task<bool> Login()
    {
        var start = DateTime.UtcNow;
        int code = await InConsole("login --scopes " + Scopes, true);
        // An instant failure means that a permission name has changed. Ask for the default ones.
        if (code != 0 && !stopped && DateTime.UtcNow - start < TimeSpan.FromSeconds(6)) code = await InConsole("login", true);
        if (code == 0) SignedInHere = true;
        return code == 0;
    }

    public async Task Logout()
    {
        await Tool("logout");
        SignedInHere = false;
    }

    // --- App ---

    /// Names of the app's secrets, or null when the app doesn't exist yet.
    public async Task<List<string>> Secrets()
    {
        var res = await Tool("secret list --format json --name " + App);
        if (res.Code != 0) return null;
        return Items(Json(res)).Select(s => Text(s, "name")).ToList();
    }

    public async Task WriteConfig()
    {
        // A database left from an earlier installation is used again, with its settings.
        var res = await Tool("d1 list --json");
        if (res.Code != 0) throw new StepFailed("d1", res.All);
        var binding = new Dictionary<string, object> { { "binding", "DB" }, { "database_name", App } };
        foreach (var db in Items(Json(res)))
            if (Text(db, "name") == App) binding["database_id"] = Text(db, "uuid");
        var config = new Dictionary<string, object>
        {
            { "name", App }, { "main", "worker.js" }, { "compatibility_date", "2026-05-01" }, { "workers_dev", true },
            { "d1_databases", new[] { binding } },
        };
        File.WriteAllText(Path.Combine(work, "wrangler.json"), json.Serialize(config));
    }

    string Report { get { return Path.Combine(work, "result.ndjson"); } }

    public async Task<Result> Deploy()
    {
        env["WRANGLER_OUTPUT_FILE_PATH"] = Report;
        try { return await Tool("deploy"); }
        finally { env.Remove("WRANGLER_OUTPUT_FILE_PATH"); }
    }

    /// The same upload in a visible window, where the tool can ask for the workers.dev name.
    public async Task<bool> DeployAsking()
    {
        env["WRANGLER_OUTPUT_FILE_PATH"] = Report;
        try { return await InConsole("deploy", false) == 0; }
        finally { env.Remove("WRANGLER_OUTPUT_FILE_PATH"); }
    }

    /// Made here, sent straight to Cloudflare, never shown or saved.
    public async Task CreateKey()
    {
        var bytes = new byte[32];
        using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(bytes);
        var res = await Tool("secret put APP_SECRET --name " + App, BitConverter.ToString(bytes).Replace("-", "").ToLowerInvariant());
        if (res.Code != 0) throw new StepFailed("secret", res.All);
    }

    public string Address(string output)
    {
        string text = output + (File.Exists(Report) ? File.ReadAllText(Report) : "");
        var match = Regex.Match(text, "https://" + App + @"\.[a-z0-9-]+\.workers\.dev");
        return match.Success ? match.Value : null;
    }

    /// Returns true when the app already has a password, kept from an earlier installation.
    public static async Task<bool> WaitUntilRunning(string url)
    {
        for (int i = 0; i < 60; i++)
        {
            try
            {
                using (var web = new WebClient())
                {
                    string status = await web.DownloadStringTaskAsync(url + "/api/auth/status");
                    if (status.Contains("\"setup\"")) return status.Contains("\"setup\":false");
                }
            }
            catch (WebException) { }
#if TEST
            return Environment.GetEnvironmentVariable("TEST_HAS_PASSWORD") == "1";
#else
            await Task.Delay(5000);
#endif
        }
        return false;
    }

    // --- Processes ---

    Task<Result> Tool(string arguments, string input = null) { return Run(Quote(wrangler) + " " + arguments, input); }
    static string Quote(string path) { return "\"" + path + "\""; }

    async Task<Result> Run(string arguments, string input = null)
    {
        var info = new ProcessStartInfo(node, arguments)
        {
            WorkingDirectory = work, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardOutput = true, RedirectStandardError = true, RedirectStandardInput = true,
            StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8,
        };
        foreach (var pair in env) info.EnvironmentVariables[pair.Key] = pair.Value;
        using (var p = Process.Start(info))
        {
            running = p;
            var stdout = p.StandardOutput.ReadToEndAsync();
            var stderr = p.StandardError.ReadToEndAsync();
            if (input != null) await p.StandardInput.WriteAsync(input);
            p.StandardInput.Close();
            var res = new Result { Out = await stdout };
            res.All = await stderr + "\n" + res.Out;
            await Task.Run(() => p.WaitForExit());
            res.Code = p.ExitCode;
            running = null;
            return res;
        }
    }

    bool stopped;

    /// Runs in a real console, hidden or visible, because these commands talk to the user.
    async Task<int> InConsole(string arguments, bool hidden)
    {
        stopped = false;
        var info = new ProcessStartInfo(node, Quote(wrangler) + " " + arguments)
        {
            WorkingDirectory = work, UseShellExecute = false, CreateNoWindow = false,
        };
#if !TEST
        // A program with a window has no console, so Windows makes a new one for the child.
        // Starting through the shell is the only way in .NET to hide it. The child inherits our variables.
        info.UseShellExecute = true;
        info.WindowStyle = hidden ? ProcessWindowStyle.Hidden : ProcessWindowStyle.Normal;
        foreach (var pair in env) Environment.SetEnvironmentVariable(pair.Key, pair.Value);
#else
        foreach (var pair in env) info.EnvironmentVariables[pair.Key] = pair.Value;
#endif
        using (var p = Process.Start(info))
        {
            running = p;
            await Task.Run(() => p.WaitForExit());
            running = null;
            Environment.SetEnvironmentVariable("WRANGLER_OUTPUT_FILE_PATH", null);
            return p.ExitCode;
        }
    }

    public void Stop()
    {
        stopped = true;
        try { if (running != null) running.Kill(); } catch (InvalidOperationException) { } catch (System.ComponentModel.Win32Exception) { }
    }

    /// Leaves nothing behind: signs out (only if it signed in) and removes the tools.
    public void CleanUp()
    {
        Stop();
        try { if (SignedInHere) Task.Run(() => Logout()).Wait(20000); } catch (AggregateException) { }
        DeleteWork();
    }

    void DeleteWork()
    {
        for (int i = 0; i < 5 && Directory.Exists(work); i++)
        {
            try { Directory.Delete(work, true); }
            catch (IOException) { System.Threading.Thread.Sleep(400); }
            catch (UnauthorizedAccessException) { System.Threading.Thread.Sleep(400); }
        }
    }

    // --- JSON ---

    object Json(Result res)
    {
        if (res.Code != 0) return null;
        var start = Regex.Match(res.Out, @"^\s*[\[{]", RegexOptions.Multiline);
        if (!start.Success) return null;
        try { return json.DeserializeObject(res.Out.Substring(start.Index)); }
        catch (ArgumentException) { return null; }
        catch (InvalidOperationException) { return null; }
    }
    static IEnumerable<Dictionary<string, object>> Items(object list)
    {
        var array = list as object[];
        return array == null ? Enumerable.Empty<Dictionary<string, object>>() : array.OfType<Dictionary<string, object>>();
    }
    public static string Text(Dictionary<string, object> item, string key)
    {
        object value;
        return item != null && item.TryGetValue(key, out value) && value != null ? value.ToString() : "";
    }
}
