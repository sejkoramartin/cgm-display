# CGM Display

[English](README.en.md)

Udělej ze starého telefonu nebo tabletu displej, který pořád ukazuje tvou glykemii. Běží na tvém vlastním účtu Cloudflare, takže data nejdou přes server nikoho cizího. Stačí bezplatný tarif.

![Displej](docs/display-graph.png)

**Zdroje:** Dexcom (přes sdílení), FreeStyle Libre (přes LibreLinkUp), xDrip+ a xDrip4iOS.

> [!WARNING]
> Tohle není zdravotnický prostředek. Displej se může opozdit, zastavit nebo ukázat chybu. Neřiď podle něj léčbu a alarmy nech zapnuté v oficiální aplikaci.

## Instalace

Potřebuješ jednou počítač s Windows 10 nebo 11 a asi 5 minut. Displej pak poběží na jakémkoli telefonu nebo tabletu. Účet na Cloudflare, kde aplikace poběží, je zdarma. Když ho nemáš, instalátor ti ho pomůže založit.

### [⬇ Stáhnout instalátor pro Windows](https://github.com/sejkoramartin/cgm-display/releases/latest/download/CGM-Display-instalace.exe)

1. Stažený soubor otevři dvojklikem. Windows nebo prohlížeč tě můžou varovat, že ho neznají, protože není podepsaný placeným certifikátem. Jestli jsi ho stáhl odtud, zvol **Zachovat** a pak **Další informace → Přesto spustit**.
2. Instalátor se zeptá, jestli už máš účet na Cloudflare, a povede tě česky dál.
3. V prohlížeči povolíš instalaci modrým tlačítkem.
4. Na konci se otevře tvoje aplikace. **Hned si v ní nastav heslo** a adresu si ulož.

Pak přidej zdroj glykemie, viz níže.

**Nová verze:** stáhni instalátor znovu a spusť ho. Nastavení i zdroje zůstanou.

**Odinstalace:** na Cloudflare smaž aplikaci `cgm-display` ([Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages)) a potom i databázi `cgm-display` (**Storage & databases → D1**). Když smažeš jen aplikaci, heslo a nastavení v databázi zůstanou.

**Jaká oprávnění instalátor chce:** *Workers* na nahrání aplikace, *D1* na založení databáze, *Account Read* a *User Read* na zjištění tvého účtu a *Background Access*, aby přihlášení vydrželo po dobu instalace. K platbám přístup nemá. Povolení zůstává v tvém počítači a na konci se zruší.

**Co instalátor dělá:** dočasně stáhne nástroje [Node.js](https://nodejs.org) a [Wrangler](https://developers.cloudflare.com/workers/wrangler/), nahraje aplikaci do tvého účtu, založí databázi a šifrovací klíč, odhlásí se a nástroje smaže. Nic neposílá autorovi. [Jeho kód](installer) si můžeš přečíst.

<details>
<summary><b>Instalace bez Windows (ručně, pro pokročilé)</b></summary>

**1. Založ aplikaci**

- Přihlas se a otevři stránku [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages). V menu vlevo je pod **Compute**.
- Vpravo nahoře klepni na modré tlačítko **Create application** a vyber **Start with Hello World!**
- V poli **Worker name** přepiš náhodný název na `cgm-display` a klepni na **Deploy**.

**2. Vlož kód**

- V nové kartě otevři [tenhle soubor](install/worker.js) a vpravo nahoře klepni na ikonu dvou čtverečků (**Copy raw file**). Tím ho celý zkopíruješ.
- Vrať se na Cloudflare a klepni na **Edit code**.
- Smaž všechno, co tam je, vlož zkopírovaný kód a klepni na **Deploy**.

**3. Přidej databázi** (ukládá se do ní nastavení)

- V hlavním menu otevři **Storage & databases → D1** a vytvoř databázi s názvem `cgm-display`.
- Vrať se do aplikace: [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) **→ cgm-display**.
- Na záložce **Overview** klepni vpravo v rámečku **Bindings** na **Add a binding** a vyber **D1 database**. Jako **Variable name** napiš `DB` (velkými písmeny), vyber databázi `cgm-display` a potvrď.

**4. Přidej klíč** (chrání uložená hesla)

- V aplikaci otevři **Settings → Variables and Secrets → Add**.
- Typ zvol **Secret**, název `APP_SECRET`.
- Jako hodnotu naťukej naslepo aspoň 40 písmen a číslic. Pamatovat si je nemusíš. Potvrď.

**5. Nastav si heslo**

- Otevři adresu aplikace. Najdeš ji na její hlavní stránce a vypadá jako `https://cgm-display.….workers.dev`.
- **Hned si nastav heslo.** Dokud to neuděláš, může to udělat kdokoli, kdo adresu otevře.

Hotovo. Teď přidej zdroj glykemie. Když něco chybí, aplikace ti napíše co.

**Nová verze:** zopakuj krok 2. Nastavení i zdroje zůstanou.

</details>

## Přidání zdroje

V administraci otevři **Zdroje**. Zdrojů můžeš mít víc, u každého displeje si vybereš, který ukazuje.

### Dexcom

- Zadej účet toho, **kdo nosí senzor**, ne účet sledujícího.
- V oficiální aplikaci Dexcom musí být zapnuté sdílení a pozvaný aspoň jeden sledující.
- Data do účtu posílá jen oficiální aplikace. Jestli čteš senzor jen v xDripu, použij zdroj xDrip.
- Dexcom Stelo sdílení nemá, takže s ním tento zdroj nefunguje.

### LibreLinkUp

1. V aplikaci LibreLink pozvi sledujícího. Klidně sebe na jiný e-mail.
2. V aplikaci LibreLinkUp se přihlas a pozvánku přijmi.
3. Tohle přihlášení zadej v administraci. Když sleduješ víc lidí, vyber osobu v úpravě zdroje.

### xDrip+ a xDrip4iOS

Přidej zdroj **xDrip**. Administrace vytvoří údaje, které zkopíruješ do nastavení Nightscoutu:

| Aplikace | Kde | Co zadat |
|---|---|---|
| xDrip+ | Nastavení → Cloud Upload → Nightscout Sync (REST-API) | Base URL z administrace |
| xDrip4iOS | Nastavení → Nightscout | Adresu a API_SECRET z administrace |

Vlastní Nightscout nepotřebuješ, aplikace se za něj xDripu vydává. Na Androidu vypni pro xDrip+ optimalizaci baterie.

## Displej

1. V administraci otevři **Displeje** a namiř fotoaparát starého telefonu na QR kód. Adresu si můžeš i poslat nebo opsat.
2. Otevři ji a přidej na plochu (Safari: Sdílet → Přidat na plochu, Chrome: ⋮ → Přidat na plochu). Spustí se přes celou obrazovku. Kdyby nahoře zůstala lišta prohlížeče, klepni na displej.
3. Vypni automatický zámek, telefon nech v nabíječce a stáhni jas.
4. Aby šlo ovládat jen displej, zapni na iPhonu Řízený přístup, na Androidu Připnutí aplikace.

**Víc zařízení:** stejnou adresu můžeš otevřít na kolika zařízeních chceš, všechna ukážou totéž. Když má mít některé jiný vzhled nebo ukazovat jiného člověka, klepni v části **Displeje** na **Přidat displej**. Každý displej má vlastní adresu, nastavení i zdroj.

Obraz se každou minutu o pár pixelů posune, aby se nevypaloval OLED. Stará hodnota zešedne a přeškrtne se.

Adresa displeje nepotřebuje heslo. Kdo ji má, vidí tvou glykemii. Když se dostane k někomu cizímu, vytvoř v administraci novou.

## Časté otázky

**Je to opravdu zdarma?**
Ano. Aplikace nic nestojí a pro běžné domácí použití stačí bezplatný tarif Cloudflare. Kartu zadávat nemusíš.

**Proč Windows před instalátorem varují?**
Nemá placený podpis, takže ho Windows neznají. Když jsi ho stáhl z této stránky, zvol **Další informace → Přesto spustit**. Kdyby ale antivirus hlásil konkrétní hrozbu, nespouštěj ho a [napiš nám](https://github.com/sejkoramartin/cgm-display/issues/new/choose).

**Musí počítač zůstat zapnutý?**
Ne. Je potřeba jen k instalaci a k aktualizaci.

**Proč nevidím graf?**
Zapni ho v části **Displeje**. Se zdrojem xDrip se objeví až po druhém měření, tedy zhruba za 5 až 10 minut, a postupně se plní. Dexcom a LibreLinkUp pošlou i starší hodnoty hned.

**Hodnota je šedá a přeškrtnutá. Co s tím?**
Je stará. Podívej se, jestli má čerstvou hodnotu aplikace v telefonu, který čte senzor, a jestli je telefon připojený k internetu. U xDrip+ vypni optimalizaci baterie.

**Dexcom hlásí, že přihlášení neprošlo.**
Zadej účet toho, kdo nosí senzor, ne sledujícího, a zkontroluj oblast účtu. Telefonní číslo piš i s předvolbou, třeba `+420…`.

**Dexcom je přihlášený, ale hodnoty nechodí.**
V oficiální aplikaci Dexcom zapni sdílení a pozvi aspoň jednoho sledujícího.

**Můžu mít displej pro dvě děti?**
Ano. Přidej oba zdroje a ke každému vlastní displej. Zapni u nich **Název displeje nahoře**, ať se hodnoty nespletou.

**Displej na telefonu zhasíná.**
Vypni automatický zámek a telefon nech v nabíječce.

**Kdo uvidí moji glykemii?**
Ty a každý, komu dáš adresu displeje. Autor aplikace ne. Když se adresa dostane k někomu cizímu, vytvoř v části **Displeje** novou.

**Zapomněl jsem heslo.**
Postup je níže v části [Zabezpečení](#zabezpečení).

**Bude mě to budit při hypoglykemii?**
Ne. Displej jen ukazuje hodnotu a alarmy nemá. Nech je zapnuté v oficiální aplikaci.

Nenašel jsi odpověď? Zeptej se v [diskuzích](https://github.com/sejkoramartin/cgm-display/discussions) nebo [nahlas chybu](https://github.com/sejkoramartin/cgm-display/issues/new/choose).

## Zabezpečení

- Přihlášení k Dexcomu a LibreLinkUp jsou v databázi zašifrovaná (AES-GCM) klíčem z `APP_SECRET` a administrace je nikdy neukáže.
- Heslo se zpracuje v prohlížeči (PBKDF2, 600 000 kol) a na server v čitelné podobě neodejde.
- Po pěti špatných pokusech se přihlašování z dané adresy dočasně zablokuje.
- Hodnoty starší než 3 dny se mažou.

**Zapomenuté heslo:** v Cloudflare otevři databázi `cgm-display`, v konzoli spusť `DELETE FROM settings WHERE key = 'auth';` a hned nastav nové heslo. Zdroje zůstanou.

**Změna APP_SECRET:** uložená přihlášení pak nejdou přečíst a zdroje musíš zadat znovu.

## Pro vlastní hardware

ESP32 nebo LED hodiny můžou číst `GET /api/display/<kód z adresy displeje>`:

```json
{ "now": 1797072671102, "reading": { "ts": 1797072611102, "mgdl": 126, "mmol": 7, "trend": "FortyFiveUp", "delta": 9 }, "error": null }
```

Odpověď obsahuje i `settings` a `history`. Vždy kontroluj stáří: `now - reading.ts`.

## Vývoj

Pro programátory. Potřebuješ [Node.js](https://nodejs.org) 22 nebo novější.

```bash
npm install
cp .dev.vars.example .dev.vars   # doplň APP_SECRET
npm run dev
npm test
npm run build   # po každé změně, vytvoří install/worker.js
installer/build.sh   # na Linuxu, vytvoří instalátor pro Windows v dist/
```

Nasazení z terminálu:

```bash
npx wrangler login
npx wrangler deploy
npx wrangler secret put APP_SECRET
```

Co se v které verzi změnilo, najdeš v [seznamu změn](CHANGELOG.md).

## Code signing policy

Instalátor zatím není podepsaný. Chystáme žádost o bezplatný podpis pro projekty s otevřeným kódem: *Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org).* Dokud ji neschválí, Windows před instalátorem varují.

- Autor, kontrola změn a schvalování podpisu: [sejkoramartin](https://github.com/sejkoramartin)
- Instalátor se sestavuje [automaticky na GitHubu](.github/workflows/build.yml) z tohoto zdrojového kódu. Každé vydání schvaluje člověk.
- [Zásady ochrany soukromí](PRIVACY.md): autor nedostává žádná data.

## Upozornění

Projekt nemá nic společného s firmami Dexcom a Abbott ani s projekty Nightscout a xDrip. Dexcom Share a LibreLinkUp nemají veřejně popsané rozhraní, takže se můžou kdykoli změnit a připojení přestane fungovat. Používání neoficiálních klientů může být v rozporu s podmínkami těchto služeb, zvaž to.

Licence [MIT](LICENSE).
