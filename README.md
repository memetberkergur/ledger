# Ledger

A budgeting PWA for tracking income, expenses, credit card statements, and savings. Ledger runs in the browser and keeps your budget and PDF processing on your device.

[Features](#features) · [Run locally](#run-locally) · [Install on iPhone](#install-on-iphone) · [Publish to Cloudflare](#publish-to-cloudflare)

## Preview

**Desktop browser**

<img src="docs/ledger-desktop.svg" alt="Ledger desktop preview showing a monthly budget and an expanded group of bank loan payments" width="900">

**iPhone**

<img src="docs/ledger-mobile.svg" alt="Ledger mobile preview showing a monthly balance, a card statement, and the expense groups" width="330">

*Illustrative previews using sample amounts. The app interface is in Turkish.*

## Features

- Track monthly income, one-time and recurring expenses, bank loans, and personal debts.
- Import text-based credit card PDFs on your device. Ledger uses the statement closing date to select the month when it can read the date.
- Track installments and partial card payments. Unpaid amounts carry forward to the next month.
- Opt in to card statement closing reminders at 09:00 local time. The notification settings also provide an immediate test.
- Expand expense and income groups to compare monthly totals and see the individual entries.
- Mark salary as received to calculate the month's result. A surplus increases savings, and a deficit contributes zero to the savings balance.

## Run locally

Ledger requires **Python 3.10 or later** for the local file server. The Python standard library is enough.

On Windows, double-click [`Ledger-Baslat.cmd`](Ledger-Baslat.cmd) and keep the window open. You can also run this command from the project folder:

```powershell
python server.py --host 0.0.0.0
```

Open [http://127.0.0.1:8765](http://127.0.0.1:8765) on your computer. To use your iPhone, connect it to the same Wi-Fi network and open `http://YOUR-PC-IP:8765` in Safari. Use `ipconfig` on Windows to find your computer's IPv4 address.

## Install on iPhone

1. Open Ledger in Safari.
2. Choose **Share → Add to Home Screen**.
3. Enable **Open as Web App** if the option appears, then tap **Add**.
4. Launch Ledger from its Home Screen icon.

For offline launch after the app has cached its files, open Ledger at an HTTPS address trusted by your iPhone. The Cloudflare deployment provides an HTTPS address.

## Test notifications locally

The Python file server can show the budgeting screens. For notification tests, use Node.js 22 or later and the local Cloudflare runtime:

```bash
npm ci
npm test
npm run dev
```

On the computer, open `http://127.0.0.1:8787` in a browser with Web Push support. For a phone on the same network, bind Wrangler to the LAN and supply an HTTPS certificate trusted by the phone and valid for the LAN IP:

```bash
npm run dev -- --ip 0.0.0.0 --local-protocol https --https-cert-path path/to/server.pem --https-key-path path/to/server-key.pem
```

On iOS 16.4 or later, launch Ledger from its Home Screen icon. Open **Profil → Bildirimler → Bildirimleri aç → Test bildirimi gönder**. Card reminders are opt-in and arrive 10, 3, and 1 days before statement closing. An unpaid statement triggers a reminder one day before its due date. Ledger syncs changes to the paid status when online. Salary, other income, and fixed expenses support a monthly day and a reminder lead time. Dates beyond the end of a month use that month's last day. [Web Push on iOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)

## Privacy and storage

Budget records live in the browser's **IndexedDB**. PDF.js reads statements on the device. Each browser and site address has its own budget, so switching from your local address to the Cloudflare address opens a separate budget. Clearing Ledger's site data also clears the budget stored there.

Optional reminders share the Web Push subscription, time zone, selected record names, and scheduling information with the Worker. Card payment reminders share which statement months still have a balance. Amounts and statement details stay on the device. To remove the reminder schedule from the Worker, turn off notifications in Ledger.

## Publish to Cloudflare

The repository includes a [GitHub Actions workflow](.github/workflows/deploy.yml) and a [Wrangler configuration](wrangler.jsonc) for deploying the static app to Cloudflare Workers.

1. Push the repository to GitHub.
2. Create a Cloudflare API token with **Edit Cloudflare Workers** access scoped to the account you deploy to.
3. Add `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` under **Settings → Secrets and variables → Actions** in the GitHub repository.
4. Tag the commit you want to publish and push the tag:

   ```powershell
   git tag v1.0.0
   git push origin v1.0.0
   ```

The workflow builds the files in `dist/` and deploys them to the `ledger` Worker. The published tag supplies both the version displayed in the footer and the app's cache version. Push a new tag, such as `v1.0.1`, for the next update. [Cloudflare's GitHub Actions guide](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/)

---

Built by **Berker GÜR**.
