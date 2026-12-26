# Soukromí / Privacy policy

## Česky

Autor projektu nedostává žádná data. Nemá žádný server, statistiky ani hlášení chyb.

**Instalátor pro Windows** se připojuje jen k těmto službám, a to až když klepneš na Pokračovat:

- **nodejs.org a registry.npmjs.org:** stáhne dočasné nástroje Node.js a Wrangler.
- **Cloudflare:** po tvém povolení nahraje aplikaci do tvého účtu, založí databázi a šifrovací klíč.
- **Tvoje nová aplikace:** ověří, že běží.

Tvé heslo ke Cloudflare nevidí. Na konci se odhlásí a nástroje smaže. Wrangler je nástroj firmy Cloudflare a může jí posílat údaje o svém používání, viz [její popis](https://github.com/cloudflare/workers-sdk/blob/main/packages/wrangler/telemetry.md).

**Aplikace** běží ve tvém účtu Cloudflare. V databázi tam má nastavení, zašifrované přihlášení ke zdroji glykemie a hodnoty za poslední 3 dny. Připojuje se jen ke zdroji, který si přidáš: Dexcom nebo LibreLinkUp. xDrip posílá data sám. Kdo zná adresu displeje, vidí tvou glykemii.

**Smazání dat:** odeber zdroj v administraci, nebo smaž aplikaci i databázi, viz odinstalace v [návodu](README.md#instalace).

Tyto služby mají vlastní zásady: [Cloudflare](https://www.cloudflare.com/privacypolicy/), [npm](https://docs.npmjs.com/policies/privacy), [Dexcom](https://www.dexcom.com/privacy), [LibreLinkUp](https://www.librelinkup.com/).

## English

The author of this project receives no data. There is no server of the author's, no analytics and no error reporting.

**The Windows installer** connects only to these services, and only after you select Continue:

- **nodejs.org and registry.npmjs.org:** to download the temporary tools Node.js and Wrangler.
- **Cloudflare:** after you allow it, to upload the app to your account and create a database and an encryption key.
- **Your new app:** to check that it runs.

It never sees your Cloudflare password. At the end it signs out and deletes the tools. Wrangler is made by Cloudflare and can send Cloudflare data about its use, see [their description](https://github.com/cloudflare/workers-sdk/blob/main/packages/wrangler/telemetry.md).

**The app** runs in your Cloudflare account. Its database there holds the settings, the encrypted login to your glucose source and the readings of the last 3 days. It connects only to the source you add: Dexcom or LibreLinkUp. xDrip sends its data by itself. Anyone who knows the display address can see your glucose.

**Deleting data:** remove the source in the settings, or delete the app and its database, see uninstalling in the [guide](README.en.md#install).

These services have their own policies: [Cloudflare](https://www.cloudflare.com/privacypolicy/), [npm](https://docs.npmjs.com/policies/privacy), [Dexcom](https://www.dexcom.com/privacy), [LibreLinkUp](https://www.librelinkup.com/).
