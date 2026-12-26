using System.Collections.Generic;
using System.Globalization;

static class T
{
    static readonly bool Czech = IsCzech();
    static bool IsCzech()
    {
        string l = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName;
        return l == "cs" || l == "sk";
    }
    public static string Get(string key) { return All[key][Czech ? 0 : 1]; }
    public static string Get(string key, params object[] args) { return string.Format(Get(key), args); }

    static readonly Dictionary<string, string[]> All = new Dictionary<string, string[]>
    {
        { "window", new[] { "Instalace CGM Display", "CGM Display installer" } },
        { "start_t", new[] { "Vítej", "Welcome" } },
        { "start", new[] {
            "Tenhle program připraví displej, který bude na starém telefonu nebo tabletu ukazovat glykemii.\n\nAplikace poběží ve tvém vlastním účtu u firmy Cloudflare. Je zdarma a data uvidíš jen ty.\n\nZabere to asi 5 minut.",
            "This program sets up a display that shows glucose on an old phone or tablet.\n\nThe app runs in your own account at Cloudflare. It is free, and only you see the data.\n\nIt takes about 5 minutes." } },
        { "next", new[] { "Pokračovat", "Continue" } },
        { "account_t", new[] { "Máš už účet na Cloudflare?", "Do you have a Cloudflare account?" } },
        { "account", new[] { "Když nevíš, nejspíš ho nemáš. Pomůžu ti ho založit.", "If you aren't sure, you probably don't. I'll help you create one." } },
        { "have", new[] { "Ano, účet mám", "Yes, I have one" } },
        { "havenot", new[] { "Ne, chci ho založit", "No, create one" } },
        { "signup_t", new[] { "Založení účtu", "Create your account" } },
        { "signup", new[] {
            "Stránka Cloudflare je anglicky, stačí ale tohle:\n\n1.  Zadej svůj e-mail, vymysli si heslo a klepni na Sign up.\n     Nebo klepni na Google či Apple.\n2.  Otevři svůj e-mail a klepni na odkaz od Cloudflare.\n     Bez toho instalace neprojde.\n3.  Když se zeptá na doménu nebo placený tarif, nic nevyplňuj.\n\nPak se vrať sem.",
            "This is all you need to do there:\n\n1.  Enter your email, choose a password and select Sign up.\n     Or select Google or Apple.\n2.  Open your email and select the link from Cloudflare.\n     The installation can't finish without it.\n3.  If it asks for a domain or a paid plan, leave it empty.\n\nThen come back here." } },
        { "opensignup", new[] { "Otevřít Cloudflare", "Open Cloudflare" } },
        { "signupdone", new[] { "Účet mám hotový", "My account is ready" } },
        { "tools_t", new[] { "Připravuji instalaci", "Getting ready" } },
        { "tools1", new[] { "Stahuji potřebné nástroje…", "Downloading the tools…" } },
        { "tools2", new[] { "Připravuji nástroje. Chvilku to trvá, nech okno otevřené…", "Preparing the tools. This takes a moment, so keep the window open…" } },
        { "use_t", new[] { "Našel jsem přihlášený účet", "You are already signed in" } },
        { "use", new[] { "Na tomhle počítači je přihlášený účet Cloudflare:\n\n{0}\n\nMám použít tenhle?", "This computer is signed in to Cloudflare as:\n\n{0}\n\nUse this account?" } },
        { "useyes", new[] { "Ano, použít", "Yes, use it" } },
        { "useno", new[] { "Ne, jiný účet", "No, another one" } },
        { "login_t", new[] { "Povolení instalace", "Allow the installation" } },
        { "login", new[] {
            "Teď otevřu prohlížeč se stránkou Cloudflare.\n\n1.  Přihlas se, pokud to bude chtít.\n2.  Klepni na modré tlačítko Allow (nebo Authorize).\n\nPak se vrať sem, zbytek udělám sám.",
            "I'll open a Cloudflare page in your browser.\n\n1.  Sign in if it asks you to.\n2.  Select the blue Allow (or Authorize) button.\n\nThen come back here. I'll do the rest." } },
        { "openlogin", new[] { "Otevřít prohlížeč", "Open the browser" } },
        { "waiting", new[] { "Čekám, až v prohlížeči klepneš na Allow…", "Waiting for you to select Allow in the browser…" } },
        { "again", new[] { "Otevřít znovu", "Open again" } },
        { "loginfail_t", new[] { "Povolení se nepodařilo", "That didn't work" } },
        { "loginfail", new[] { "Cloudflare instalaci nepovolil, nebo se stránka zavřela. Zkus to prosím znovu.", "Cloudflare didn't allow the installation, or the page was closed. Please try again." } },
        { "pick_t", new[] { "Vyber účet", "Choose an account" } },
        { "pick", new[] { "Máš víc účtů Cloudflare. Do kterého mám aplikaci nainstalovat?", "You have several Cloudflare accounts. Which one should I install the app in?" } },
        { "install_t", new[] { "Instaluji", "Installing" } },
        { "check", new[] { "Dívám se do tvého účtu…", "Looking at your account…" } },
        { "exists_t", new[] { "Aplikace už tam je", "The app is already there" } },
        { "exists", new[] { "Mám ji aktualizovat na nejnovější verzi?\n\nHeslo, nastavení i zdroje glykemie zůstanou.", "Update it to the newest version?\n\nYour password, settings and glucose sources stay." } },
        { "update", new[] { "Aktualizovat", "Update" } },
        { "close", new[] { "Zavřít", "Close" } },
        { "deploy", new[] { "Nahrávám aplikaci…", "Uploading the app…" } },
        { "key", new[] { "Vytvářím šifrovací klíč…", "Creating the encryption key…" } },
        { "wait", new[] { "Čekám, až se aplikace spustí. U nového účtu to může trvat několik minut…", "Waiting for the app to start. With a new account this can take a few minutes…" } },
        { "mail_t", new[] { "Potvrď svůj e-mail", "Confirm your email" } },
        { "mail", new[] { "Cloudflare čeká na potvrzení e-mailu.\n\nOtevři svůj e-mail, najdi zprávu od Cloudflare a klepni v ní na odkaz. Podívej se i do spamu.\n\nPak klepni na Zkusit znovu.", "Cloudflare is waiting for you to confirm your email.\n\nOpen your email, find the message from Cloudflare and select the link in it. Check spam too.\n\nThen select Try again." } },
        { "sub_t", new[] { "Vyber si adresu", "Choose your address" } },
        { "sub", new[] {
            "Nový účet potřebuje název, ze kterého vznikne adresa displeje.\n\nOtevře se černé okno s anglickou otázkou:\n1.  Napiš Y a stiskni Enter.\n2.  Napiš název, třeba příjmení a číslo, bez háčků, čárek a mezer.\n     Například novakova27. Stiskni Enter.\n3.  Když se zeptá na potvrzení, napiš zase Y a Enter.\n\nOkno se pak zavře samo.",
            "A new account needs a name, which becomes part of the display's address.\n\nA black window opens with a question:\n1.  Type Y and press Enter.\n2.  Type a name, for example your last name and a number, without spaces.\n     For example smith27. Press Enter.\n3.  If it asks you to confirm, type Y and press Enter again.\n\nThe window then closes by itself." } },
        { "subopen", new[] { "Rozumím, otevřít", "OK, open it" } },
        { "done_t", new[] { "Hotovo, displej běží!", "Done, the display is running!" } },
        { "done", new[] {
            "Otevři ho a HNED si nastav heslo. Dokud to neuděláš, může to udělat kdokoli, kdo adresu otevře.\n\nTuhle adresu si ulož, budeš ji potřebovat pro změny nastavení:",
            "Open it and set a password RIGHT AWAY. Until you do, anyone who opens the address can.\n\nSave this address. You need it to change the settings:" } },
        { "kept", new[] {
            "Našel jsem databázi z dřívější instalace, takže platí heslo i nastavení, které v ní zůstalo.\n\nKdyž chceš začít úplně znovu, smaž na Cloudflare aplikaci i databázi cgm-display a spusť instalaci ještě jednou.\n\nAdresa aplikace:",
            "I found the database of an earlier installation, so its password and settings still apply.\n\nTo start from scratch, delete both the app and the database cgm-display on Cloudflare and run the installer again.\n\nThe app's address:" } },
        { "updated_t", new[] { "Hotovo, máš nejnovější verzi", "Done, you have the newest version" } },
        { "updated", new[] { "Heslo i nastavení zůstaly stejné. Adresa aplikace:", "Your password and settings are the same. The app's address:" } },
        { "openapp", new[] { "Otevřít a nastavit heslo", "Open and set a password" } },
        { "openapp2", new[] { "Otevřít", "Open" } },
        { "copy", new[] { "Kopírovat adresu", "Copy the address" } },
        { "copied", new[] { "Zkopírováno", "Copied" } },
        { "nourl", new[] { "Aplikace je nahraná, jen jsem nezjistil její adresu. Najdeš ji na Cloudflare: Workers & Pages → cgm-display → Visit. Hned si v ní nastav heslo.", "The app is uploaded, but I couldn't find its address. It is on Cloudflare: Workers & Pages → cgm-display → Visit. Set a password there right away." } },
        { "error_t", new[] { "Něco se nepovedlo", "Something went wrong" } },
        { "error", new[] { "Zkontroluj připojení k internetu a zkus to znovu.\n\nKdyž to nepomůže, vyfoť tohle okno a pošli ho tomu, kdo ti pomáhá:", "Check your internet connection and try again.\n\nIf that doesn't help, send a picture of this window to the person helping you:" } },
        { "retry", new[] { "Zkusit znovu", "Try again" } },
        { "quit", new[] { "Instalace ještě neskončila. Opravdu ji chceš zavřít?", "The installation isn't finished. Close it anyway?" } },
        { "damaged", new[] { "Stažený soubor je poškozený.", "The downloaded file is damaged." } },
        { "win", new[] { "Je potřeba 64bitový systém Windows 10 nebo 11.", "64-bit Windows 10 or 11 is required." } },
    };
}
