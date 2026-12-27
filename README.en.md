# CGM Display

[Česky](README.md)

Turn an old phone or tablet into a display that always shows your glucose. It runs on your own Cloudflare account, so your data doesn't pass through anyone else's server. The free plan is enough.

![Display](docs/display-graph.png)

**Sources:** Dexcom (through Share), FreeStyle Libre (through LibreLinkUp), xDrip+ and xDrip4iOS.

> [!WARNING]
> This is not a medical device. The display can lag, stop or be wrong. Don't base treatment on it, and keep the alarms on in the official app.

## Install

You need a Windows 10 or 11 computer once, and about 5 minutes. The display then runs on any phone or tablet. The Cloudflare account the app runs in is free. If you don't have one, the installer helps you create it.

### [⬇ Download the installer for Windows](https://github.com/sejkoramartin/cgm-display/releases/latest/download/CGM-Display-instalace.exe)

1. Double-click the downloaded file. Windows or your browser may warn that they don't know it, because it isn't signed with a paid certificate. If you downloaded it here, choose **Keep**, then **More info → Run anyway**.
2. The installer asks whether you have a Cloudflare account and guides you from there. It speaks Czech on Czech and Slovak Windows, English elsewhere.
3. In the browser, allow the installation with the blue button.
4. Your app opens at the end. **Set a password in it right away** and save the address.

Then add your glucose source, see below.

**New version:** download the installer again and run it. Your settings and sources stay.

**Uninstall:** on Cloudflare, delete the app `cgm-display` ([Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages)) and then the database `cgm-display` (**Storage & databases → D1**). If you delete only the app, the password and settings stay in the database.

**Permissions the installer asks for:** *Workers* to upload the app, *D1* to create the database, *Account Read* and *User Read* to find your account, and *Background Access* so that the sign-in lasts through the installation. It can't touch payments. The permission stays on your computer and is revoked at the end.

**What the installer does:** it temporarily downloads [Node.js](https://nodejs.org) and [Wrangler](https://developers.cloudflare.com/workers/wrangler/), uploads the app to your account, creates the database and the encryption key, signs out and deletes the tools. It sends nothing to the author. You can read [its code](installer).

<details>
<summary><b>Install without Windows (by hand, advanced)</b></summary>

**1. Create the app**

- Sign in and open the [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) page. In the left menu it is under **Compute**.
- Select the blue **Create application** button at the top right and choose **Start with Hello World!**
- Replace the random **Worker name** with `cgm-display` and select **Deploy**.

**2. Paste the code**

- In a new tab, open [this file](install/worker.js) and select the icon with two squares at the top right (**Copy raw file**). This copies all of it.
- Go back to Cloudflare and select **Edit code**.
- Delete everything there, paste the copied code and select **Deploy**.

**3. Add a database** (it holds your settings)

- In the main menu, open **Storage & databases → D1** and create a database named `cgm-display`.
- Go back to the app: [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) **→ cgm-display**.
- On the **Overview** tab, select **Add a binding** in the **Bindings** box on the right and choose **D1 database**. Enter `DB` (capital letters) as the **Variable name**, choose the `cgm-display` database and confirm.

**4. Add a key** (it protects the saved passwords)

- In the app, open **Settings → Variables and Secrets → Add**.
- Choose the type **Secret** and enter the name `APP_SECRET`.
- As the value, type at least 40 random letters and digits. You don't need to remember them. Confirm.

**5. Set your password**

- Open the app's address. It is on the app's main page and looks like `https://cgm-display.….workers.dev`.
- **Set the password right away.** Until you do, anyone who opens the address can.

That's it. Now add your glucose source. If something is missing, the app tells you what.

**New version:** repeat step 2. Your settings and sources stay.

</details>

## Add a source

Open **Sources** in the settings. You can add several. For each display you choose which one it shows.

### Dexcom

- Use the account of the person **wearing the sensor**, not a follower's.
- Sharing must be on in the official Dexcom app, with at least one follower invited.
- Only the official app sends data to the account. If only xDrip reads your sensor, use the xDrip source.
- Dexcom Stelo has no sharing, so this source doesn't work with it.

### LibreLinkUp

1. In the LibreLink app, invite a follower. It can be you with another email.
2. Sign in to the LibreLinkUp app and accept the invitation.
3. Enter that login in the settings. If you follow several people, choose the person by editing the source.

### xDrip+ and xDrip4iOS

Add the **xDrip** source. The settings page creates the details you copy into xDrip's Nightscout settings:

| App | Where | What to enter |
|---|---|---|
| xDrip+ | Settings → Cloud Upload → Nightscout Sync (REST-API) | The Base URL shown |
| xDrip4iOS | Settings → Nightscout | The URL and API_SECRET shown |

You don't need your own Nightscout, because this app acts as one for xDrip. On Android, turn off battery optimization for xDrip+.

## Display

1. Open **Displays** in the settings and point the old phone's camera at the QR code. You can also send or type the address.
2. Open it and add it to the home screen (Safari: Share → Add to Home Screen, Chrome: ⋮ → Add to Home screen). It then runs full screen. If the browser bar stays, tap the display once.
3. Turn off auto-lock, keep the phone on the charger and lower the brightness.
4. To lock the phone to the display, use Guided Access on iPhone or app pinning on Android.

**Several devices:** open the same address on as many devices as you like, and all of them show the same. If one needs a different look or shows another person, select **Add display** under **Displays**. Every display has its own address, settings and source.

The picture moves by a few pixels every minute to protect OLED screens. An old reading turns grey and is crossed out.

The display address needs no password. Anyone who has it can see your glucose. If it gets out, create a new one in the settings.

## FAQ

**Is it really free?**
Yes. The app costs nothing, and Cloudflare's free plan is enough for normal home use. You don't need to enter a card.

**Why does Windows warn about the installer?**
It has no paid signature, so Windows doesn't know it. If you downloaded it from this page, choose **More info → Run anyway**. But if your antivirus names a specific threat, don't run it and [tell us](https://github.com/sejkoramartin/cgm-display/issues/new/choose).

**Does the computer have to stay on?**
No. You need it only to install and update.

**Why don't I see the graph?**
Turn it on under **Displays**. With the xDrip source it appears after the second reading, in about 5 to 10 minutes, and then fills up. Dexcom and LibreLinkUp send older readings right away.

**The reading is grey and crossed out. What now?**
It is old. Check that the app on the phone that reads the sensor has a fresh value and that the phone is online. For xDrip+, turn off battery optimization.

**Dexcom says the sign-in failed.**
Use the account of the person wearing the sensor, not a follower's, and check the account region. Enter a phone number with its country code, such as `+420…`.

**Dexcom is signed in, but no readings come.**
In the official Dexcom app, turn on sharing and invite at least one follower.

**Can I have displays for two children?**
Yes. Add both sources and a display for each. Turn on **Display name at the top**, so that you don't mix up the readings.

**The phone's screen turns off.**
Turn off auto-lock and keep the phone on its charger.

**Who can see my glucose?**
You and anyone you give the display address to. The author of the app can't. If the address gets out, create a new one under **Displays**.

**I forgot my password.**
See [Security](#security) below.

**Will it wake me up when I go low?**
No. The display only shows the reading and has no alarms. Keep them on in the official app.

No answer here? Ask in the [discussions](https://github.com/sejkoramartin/cgm-display/discussions) or [report a problem](https://github.com/sejkoramartin/cgm-display/issues/new/choose).

## Security

- Dexcom and LibreLinkUp logins are encrypted in the database (AES-GCM) with a key made from `APP_SECRET`, and the settings page never shows them.
- Your password is processed in the browser (PBKDF2, 600,000 rounds) and never leaves it in readable form.
- Five wrong attempts block sign-in from that address for a while.
- Readings older than 3 days are deleted.

**Forgotten password:** open the `cgm-display` database in Cloudflare, run `DELETE FROM settings WHERE key = 'auth';` in the console and set a new password right away. The sources stay.

**Changing APP_SECRET:** saved logins can't be read after that, so you must enter them again.

## Your own hardware

An ESP32 or LED clock can read `GET /api/display/<code from the display address>`:

```json
{ "now": 1797072671102, "reading": { "ts": 1797072611102, "mgdl": 126, "mmol": 7, "trend": "FortyFiveUp", "delta": 9 }, "error": null }
```

The answer also holds `settings` and `history`. Always check the age: `now - reading.ts`.

## Development

For programmers. You need [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
cp .dev.vars.example .dev.vars   # fill in APP_SECRET
npm run dev
npm test
npm run build   # after every change, writes install/worker.js
installer/build.sh   # on Linux, builds the Windows installer in dist/
```

To deploy from a terminal:

```bash
npx wrangler login
npx wrangler deploy
npx wrangler secret put APP_SECRET
```

What changed in each version is in the [changelog](CHANGELOG.md).

## Code signing policy

The installer isn't signed yet. We are applying for free signing for open source projects: *Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org).* Until it is approved, Windows warns about the installer.

- Author, reviewer and approver: [sejkoramartin](https://github.com/sejkoramartin)
- The installer is built [automatically on GitHub](.github/workflows/build.yml) from this source code. A person approves every release.
- [Privacy policy](PRIVACY.md): the author receives no data.

## Disclaimer

This project isn't connected to Dexcom, Abbott, Nightscout or xDrip. Dexcom Share and LibreLinkUp have no publicly documented interface, so they can change at any time and the connection will stop working. Using unofficial clients may go against the terms of those services, so please consider that.

[MIT](LICENSE) license.
