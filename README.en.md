# CGM Display

[Česky](README.md)

Turn an old phone or tablet into a display that always shows your glucose. It runs on your own Cloudflare account, so your data doesn't pass through anyone else's server. The free plan is enough.

![Display](docs/display.png)

**Sources:** Dexcom (through Share), FreeStyle Libre (through LibreLinkUp), xDrip+ and xDrip4iOS.

> [!WARNING]
> This is not a medical device. The display can lag, stop or be wrong. Don't base treatment on it, and keep the alarms on in the official app.

## Install

This works from a phone or a computer. There is no programming, only copying and clicking. You need a free [Cloudflare](https://dash.cloudflare.com/sign-up) account, where the app will run.

**1. Create the app**

- Sign in and open the [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) page. In the left menu it is under **Compute**.
- Select the blue **Create application** button at the top right and choose **Start with Hello World!**
- Enter `cgm-display` as the name and select **Deploy**.

**2. Paste the code**

- In a new tab, open [this file](install/worker.js) and select the icon with two squares at the top right (**Copy raw file**). This copies all of it.
- Go back to Cloudflare and select **Edit code**.
- Delete everything there, paste the copied code and select **Deploy**.

**3. Add a database** (it holds your settings)

- In the main menu, open **Storage & databases → D1** and create a database named `cgm-display`.
- Go back to the app: [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) **→ cgm-display**.
- Open **Bindings → Add binding → D1 database**. Enter `DB` (capital letters) as the **Variable name**, choose the `cgm-display` database and confirm.

**4. Add a key** (it protects the saved passwords)

- In the app, open **Settings → Variables and Secrets → Add**.
- Choose the type **Secret** and enter the name `APP_SECRET`.
- As the value, type at least 40 random letters and digits. You don't need to remember them. Confirm.

**5. Set your password**

- Open the app's address. It is on the app's main page and looks like `https://cgm-display.….workers.dev`.
- **Set the password right away.** Until you do, anyone who opens the address can.

That's it. Now add your glucose source. If something is missing, the app tells you what.

**New version:** repeat step 2. Your settings and sources stay.

## Add a source

Open **Sources** in the settings. You can add several. The display shows only the one you choose.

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

1. Open **Display** in the settings and send the display address to the old phone.
2. Open it and add it to the home screen (Safari: Share → Add to Home Screen, Chrome: ⋮ → Add to Home screen). It then runs full screen.
3. Turn off auto-lock, keep the phone on the charger and lower the brightness.
4. To lock the phone to the display, use Guided Access on iPhone or app pinning on Android.

The picture moves by a few pixels every minute to protect OLED screens. An old reading turns grey and is crossed out.

The display address needs no password. Anyone who has it can see your glucose. If it gets out, create a new one in the settings.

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
```

To deploy from a terminal:

```bash
npx wrangler login
npx wrangler deploy
npx wrangler secret put APP_SECRET
```

## Disclaimer

This project isn't connected to Dexcom, Abbott, Nightscout or xDrip. Dexcom Share and LibreLinkUp have no publicly documented interface, so they can change at any time and the connection will stop working. Using unofficial clients may go against the terms of those services, so please consider that.

[MIT](LICENSE) license.
