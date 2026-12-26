using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Net;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;

[assembly: AssemblyTitle("CGM Display")]
[assembly: AssemblyProduct("CGM Display")]
[assembly: AssemblyVersion("1.0.0.0")]

class Wizard : Form
{
    static readonly Color Green = Color.FromArgb(11, 107, 79);
    static readonly Color Ink = Color.FromArgb(22, 32, 28);

    readonly Label title = new Label();
    readonly Label text = new Label();
    readonly TextBox box = new TextBox();
    readonly ProgressBar bar = new ProgressBar();
    readonly FlowLayoutPanel buttons = new FlowLayoutPanel();
    readonly Cloudflare cf = new Cloudflare();
    TaskCompletionSource<int> answer;
    bool finished;

    Wizard()
    {
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        Font = new Font("Segoe UI", 11f);
        Text = T.Get("window");
        ClientSize = new Size(620, 460);
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.White;
        ForeColor = Ink;
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch (Exception) { }

        var top = new Panel { Dock = DockStyle.Top, Height = 8, BackColor = Green };
        title.SetBounds(32, 32, 556, 40);
        title.Font = new Font("Segoe UI", 18f, FontStyle.Bold);
        text.SetBounds(32, 84, 556, 268);
        box.SetBounds(32, 0, 556, 30);
        box.ReadOnly = true;
        box.BackColor = Color.FromArgb(243, 245, 244);
        bar.SetBounds(32, 160, 556, 14);
        buttons.Dock = DockStyle.Bottom;
        buttons.Height = 84;
        buttons.FlowDirection = FlowDirection.RightToLeft;
        buttons.WrapContents = false;
        buttons.Padding = new Padding(22, 16, 22, 16);
        buttons.BackColor = Color.FromArgb(243, 245, 244);
        Controls.AddRange(new Control[] { title, text, box, bar, buttons, top });

        Shown += async (s, e) => await Guide();
        FormClosing += (s, e) =>
        {
            if (!finished && MessageBox.Show(this, T.Get("quit"), Text, MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes)
            {
                e.Cancel = true;
                return;
            }
            Hide();
            cf.CleanUp();
            Environment.Exit(0);
        };
    }

    // --- Pages ---

    void Page(string heading, string body, string field = null, bool lines = false)
    {
        title.Text = heading;
        text.Text = body;
        bar.Visible = false;
        box.Visible = field != null;
        if (field != null)
        {
            int height = TextRenderer.MeasureText(body, text.Font, new Size(text.Width, 0), TextFormatFlags.WordBreak).Height;
            box.Multiline = lines;
            box.ScrollBars = lines ? ScrollBars.Vertical : ScrollBars.None;
            box.Top = text.Top + height + 12;
            if (lines) box.Height = buttons.Top - box.Top - 16;
            box.Text = field;
            box.BringToFront();
        }
        buttons.Controls.Clear();
    }

    /// Shows buttons, the first one is the main one, and waits for a click.
    Task<int> Buttons(params string[] labels)
    {
        answer = new TaskCompletionSource<int>();
        var waiting = answer;
        for (int i = 0; i < labels.Length; i++)
        {
            int index = i;
            var button = new Button
            {
                Text = labels[i], AutoSize = true, MinimumSize = new Size(Scaled(130), Scaled(46)), Padding = new Padding(Scaled(12), 0, Scaled(12), 0),
                Margin = new Padding(Scaled(10), 0, 0, 0), FlatStyle = FlatStyle.Flat, Cursor = Cursors.Hand,
                BackColor = i == 0 ? Green : Color.White, ForeColor = i == 0 ? Color.White : Ink,
            };
            button.FlatAppearance.BorderColor = i == 0 ? Green : Color.FromArgb(190, 200, 196);
            // Later, not inside the click: the next page removes this very button.
            button.Click += (s, e) => BeginInvoke(new Action(() => waiting.TrySetResult(index)));
            buttons.Controls.Add(button);
            if (i == 0) { AcceptButton = button; ActiveControl = button; button.Focus(); }
        }
        // Letters are wider on some computers, so narrow the buttons until all of them fit.
        int room = buttons.ClientSize.Width - buttons.Padding.Horizontal;
        for (int side = Scaled(12); side >= 0 && RowWidth(buttons) > room; side -= 2)
            foreach (Control b in buttons.Controls)
            {
                b.MinimumSize = new Size(0, Scaled(46));
                b.Padding = new Padding(side, 0, side, 0);
            }
        return answer.Task;
    }
    static int RowWidth(Control row)
    {
        return row.Controls.Cast<Control>().Sum(b => Math.Max(b.PreferredSize.Width, b.MinimumSize.Width) + b.Margin.Horizontal);
    }
    int Scaled(int n) { return (int)(n * title.Height / 40f); }

    void Busy(string heading, string body, int percent = -1)
    {
        if (InvokeRequired) { BeginInvoke(new Action(() => Busy(heading, body, percent))); return; }
        if (!bar.Visible || title.Text != heading) Page(heading, body);
        text.Text = body;
        bar.Style = percent < 0 ? ProgressBarStyle.Marquee : ProgressBarStyle.Continuous;
        if (percent >= 0) bar.Value = Math.Min(percent, 100);
        bar.Visible = true;
        bar.BringToFront();
    }

    static void Browse(string url) { try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); } catch (Exception) { } }

    // --- The whole installation ---

    async Task Guide()
    {
        if (!Environment.Is64BitOperatingSystem)
        {
            Page(T.Get("error_t"), T.Get("win"));
            finished = true;
            await Buttons(T.Get("close"));
            Close();
            return;
        }
        Page(T.Get("start_t"), T.Get("start"));
        await Buttons(T.Get("next"));

        Page(T.Get("account_t"), T.Get("account"));
        if (await Buttons(T.Get("have"), T.Get("havenot")) == 1)
        {
            Page(T.Get("signup_t"), T.Get("signup"));
            await Buttons(T.Get("opensignup"));
            Browse("https://dash.cloudflare.com/sign-up");
            while (true)
            {
                Page(T.Get("signup_t"), T.Get("signup"));
                if (await Buttons(T.Get("signupdone"), T.Get("again")) == 0) break;
                Browse("https://dash.cloudflare.com/sign-up");
            }
        }

        while (true)
        {
            string problem;
            try
            {
                await Install();
                return;
            }
            catch (Exception e) { problem = e.Message; }
            Page(T.Get("error_t"), T.Get("error"), problem.Replace("\r", "").Replace("\n", "\r\n"), true);
            if (await Buttons(T.Get("retry"), T.Get("close")) == 1) { finished = true; Close(); return; }
        }
    }

    async Task Install()
    {
        Busy(T.Get("tools_t"), T.Get("tools1"), 0);
        await cf.Prepare((body, percent) => Busy(T.Get("tools_t"), body, percent));

        // Sign in
        var me = await cf.WhoAmI();
        if (me != null && !cf.SignedInHere)
        {
            Page(T.Get("use_t"), T.Get("use", Cloudflare.Text(me, "email")));
            if (await Buttons(T.Get("useyes"), T.Get("useno")) == 1) { await cf.Logout(); me = null; }
        }
        bool failed = false;
        while (me == null)
        {
            Page(T.Get(failed ? "loginfail_t" : "login_t"), (failed ? T.Get("loginfail") + "\n\n" : "") + T.Get("login"));
            await Buttons(T.Get("openlogin"));
            var login = cf.Login();
            Busy(T.Get("login_t"), T.Get("waiting"));
            var again = Buttons(T.Get("again"));
            if (await Task.WhenAny(login, again) == again) { cf.Stop(); await login; continue; }
            Activate();
            Busy(T.Get("install_t"), T.Get("check"));
            if (await login) me = await cf.WhoAmI();
            failed = me == null;
        }

        var accounts = Cloudflare.Accounts(me);
        if (accounts.Count == 0) throw new StepFailed("whoami", "0");
        int chosen = 0;
        if (accounts.Count > 1)
        {
            Page(T.Get("pick_t"), T.Get("pick"));
            chosen = await Pick(accounts.Select(a => a.Value).ToList());
        }
        cf.UseAccount(accounts[chosen].Key);

        // Install or update
        Busy(T.Get("install_t"), T.Get("check"));
        bool existed = await cf.Secrets() != null;
        if (existed)
        {
            Page(T.Get("exists_t"), T.Get("exists"));
            if (await Buttons(T.Get("update"), T.Get("close")) == 1) { finished = true; Close(); return; }
        }
        Busy(T.Get("install_t"), T.Get("check"));
        await cf.WriteConfig();
        Result res;
        while (true)
        {
            Busy(T.Get("install_t"), T.Get("deploy"));
            res = await cf.Deploy();
            if (res.Code == 0) break;
            if (Regex.IsMatch(res.All, @"10034|verif\w+ (your )?e-?mail|e-?mail .{0,40}verif", RegexOptions.IgnoreCase))
            {
                Page(T.Get("mail_t"), T.Get("mail"));
                await Buttons(T.Get("retry"));
            }
            else if (Regex.IsMatch(res.All, @"workers\.dev subdomain|workers/onboarding", RegexOptions.IgnoreCase))
            {
                Page(T.Get("sub_t"), T.Get("sub"));
                await Buttons(T.Get("subopen"));
                Busy(T.Get("install_t"), T.Get("deploy"));
                if (await cf.DeployAsking()) break;
            }
            else throw new StepFailed("deploy", res.All);
        }

        // A new key would make saved logins unreadable, so it is made only when there is certainly none.
        var secrets = await cf.Secrets();
        if (secrets == null) throw new StepFailed("secret list", "");
        if (!secrets.Contains("APP_SECRET"))
        {
            Busy(T.Get("install_t"), T.Get("key"));
            await cf.CreateKey();
        }

        string url = cf.Address(res.All);
        bool hasPassword = false;
        if (url != null)
        {
            Busy(T.Get("install_t"), T.Get("wait"));
            hasPassword = await Cloudflare.WaitUntilRunning(url);
        }
        finished = true;
        Activate();
        if (url == null)
        {
            Page(T.Get("done_t"), T.Get("nourl"));
            await Buttons(T.Get("openapp2"));
            Browse("https://dash.cloudflare.com/?to=/:account/workers-and-pages");
            Close();
            return;
        }
        while (true)
        {
            Page(T.Get(existed ? "updated_t" : "done_t"), T.Get(existed ? "updated" : hasPassword ? "kept" : "done"), url);
            int click = await Buttons(T.Get(existed || hasPassword ? "openapp2" : "openapp"), T.Get("copy"), T.Get("close"));
            if (click == 0) Browse(url);
            if (click == 2) { Close(); return; }
            if (click == 1)
            {
                try { Clipboard.SetText(url); } catch (ExternalException) { box.SelectAll(); }
                title.Text = T.Get("copied");
                await Task.Delay(1200);
            }
        }
    }

    async Task<int> Pick(List<string> names)
    {
        var list = new ListBox { Bounds = new Rectangle(text.Left, text.Top + Scaled(60), text.Width, Scaled(190)), IntegralHeight = false };
        list.Items.AddRange(names.Cast<object>().ToArray());
        list.SelectedIndex = 0;
        Controls.Add(list);
        list.BringToFront();
        await Buttons(T.Get("next"));
        Controls.Remove(list);
        return list.SelectedIndex;
    }

    [DllImport("user32.dll")]
    static extern bool SetProcessDPIAware();

    [STAThread]
    static void Main()
    {
#if !TEST
        SetProcessDPIAware();
#endif
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new Wizard());
    }
}
