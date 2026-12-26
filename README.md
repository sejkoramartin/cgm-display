# CGM Display

[English](README.en.md)

Udělej ze starého telefonu nebo tabletu displej, který pořád ukazuje tvou glykemii. Běží na tvém vlastním účtu Cloudflare, takže data nejdou přes server nikoho cizího. Stačí bezplatný tarif.

![Displej](docs/display.png)

**Zdroje:** Dexcom (přes sdílení), FreeStyle Libre (přes LibreLinkUp), xDrip+ a xDrip4iOS.

> [!WARNING]
> Tohle není zdravotnický prostředek. Displej se může opozdit, zastavit nebo ukázat chybu. Neřiď podle něj léčbu a alarmy nech zapnuté v oficiální aplikaci.

## Instalace na Cloudflare

Zvládneš ji i z mobilu. Potřebuješ účet na [Cloudflare](https://dash.cloudflare.com/sign-up) a na GitHubu.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/sejkoramartin/cgm-display)

1. Klepni na tlačítko a propoj svůj GitHub. Cloudflare si vytvoří vlastní kopii projektu a databázi.
2. Do pole **APP_SECRET** zadej aspoň 32 náhodných znaků, třeba ze správce hesel. Šifrují se jím uložená přihlášení. Ulož si je.
3. Dokonči nasazení a otevři adresu, kterou dostaneš (`https://cgm-display.….workers.dev`).
4. **Hned si nastav heslo.** Dokud ho nenastavíš, může to udělat kdokoli, kdo adresu otevře.

### Nebo z počítače

Potřebuješ [Node.js](https://nodejs.org) 22 nebo novější.

```bash
git clone https://github.com/sejkoramartin/cgm-display
cd cgm-display
npm install
npx wrangler login
npx wrangler deploy
npx wrangler secret put APP_SECRET   # aspoň 32 náhodných znaků
```

## Přidání zdroje

V administraci otevři **Zdroje**. Zdrojů můžeš mít víc, na displeji je vždy jen ten, který vybereš.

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

1. V administraci otevři **Displej** a adresu displeje si pošli do starého telefonu.
2. Otevři ji a přidej na plochu (Safari: Sdílet → Přidat na plochu, Chrome: ⋮ → Přidat na plochu). Spustí se přes celou obrazovku.
3. Vypni automatický zámek, telefon nech v nabíječce a stáhni jas.
4. Aby šlo ovládat jen displej, zapni na iPhonu Řízený přístup, na Androidu Připnutí aplikace.

Obraz se každou minutu o pár pixelů posune, aby se nevypaloval OLED. Stará hodnota zešedne a přeškrtne se.

Adresa displeje nepotřebuje heslo. Kdo ji má, vidí tvou glykemii. Když se dostane k někomu cizímu, vytvoř v administraci novou.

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

```bash
cp .dev.vars.example .dev.vars   # doplň APP_SECRET
npm run dev
npm test
```

## Upozornění

Projekt nemá nic společného s firmami Dexcom a Abbott ani s projekty Nightscout a xDrip. Dexcom Share a LibreLinkUp nemají veřejně popsané rozhraní, takže se můžou kdykoli změnit a připojení přestane fungovat. Používání neoficiálních klientů může být v rozporu s podmínkami těchto služeb, zvaž to.

Licence [MIT](LICENSE).
