<div align="center">

<img src="assets/banner.png" alt="System Monitor banner" width="100%" />

<br/>
<br/>

# System Monitor

**A beautiful, local system monitor with a liquid-glass dashboard — for Linux & Windows.**

<p dir="rtl">
  <b>نسخه فارسی:</b> سیستم‌مانیتور یک داشبورد محلی و красив برای مانیتورینگ سیستم است (لینوکس و ویندوز)؛ با رابط شیشه‌ای (Liquid Glass)، نمایش زنده CPU، رم، دیسک، شبکه، GPU و باتری، هشدارها، نوتیفیکیشن دسکتاپ و اتصال به ربات تلگرام/بله. همه‌چیز به‌صورت محلی روی <code>127.0.0.1</code> اجرا می‌شود.
</p>

<p>
  <img alt="Version" src="https://img.shields.io/badge/version-1.1.0-5A9CE8?style=for-the-badge" />
  <img alt="Platform" src="https://img.shields.io/badge/platform-Linux%20%7C%20Windows-6FE3C6?style=for-the-badge" />
  <img alt="Electron" src="https://img.shields.io/badge/Electron-31-47848F?style=for-the-badge&logo=electron&logoColor=white" />
  <img alt="React" src="https://img.shields.io/badge/React-18-20232A?style=for-the-badge&logo=react&logoColor=61DAFB" />
  <img alt="License" src="https://img.shields.io/badge/license-Private-8A8F98?style=for-the-badge" />
</p>

<p>
  Real-time CPU, memory, disk, network, GPU & battery stats — all running locally on your machine, with a clean glass UI, alerts, and Telegram/Bale notifications.
</p>

</div>

---

## ✨ Highlights

<table>
  <tr>
    <td>🖥️ <b>Full system overview</b><br/><sub>CPU, per-core usage, load, speed & temperature</sub></td>
    <td>🧠 <b>Memory & Swap</b><br/><sub>Live usage, buffers, cache & swap breakdown</sub></td>
    <td>💾 <b>Disks & I/O</b><br/><sub>Usage per mount + real-time read/write rates</sub></td>
  </tr>
  <tr>
    <td>🌐 <b>Network</b><br/><sub>RX/TX speed, IP, latency & configurable ping target</sub></td>
    <td>🎮 <b>GPU & Battery</b><br/><sub>Model/VRAM/temp/utilization & battery health/cycles</sub></td>
    <td>⚙️ <b>Processes</b><br/><sub>Search, sort, and end tasks with confirmation</sub></td>
  </tr>
  <tr>
    <td>🔌 <b>Devices</b><br/><sub>USB/removable/storage detection with connect/disconnect events</sub></td>
    <td>🔔 <b>Smart alerts</b><br/><sub>Thresholds, alert history, desktop notifications & recovery alerts</sub></td>
    <td>🤖 <b>Telegram / Bale bot</b><br/><sub>Send alerts & device events to your bot (auto-detect Chat ID)</sub></td>
  </tr>
</table>

---

## 📸 Preview

<div align="center">
  <img src="assets/preview.png" alt="System Monitor dashboard preview" width="100%" />
</div>

---

## 🚀 Features

- **Live dashboard** — real-time metrics with a smooth liquid-glass UI
- **CPU** — total + per-core usage, load average, speed, temperature
- **Memory / Swap** — used, available, cached, buffers, swap
- **Disks** — per-mount usage plus disk I/O (read/write)
- **Network** — RX/TX, IP, interface info, latency with configurable ping target
- **GPU** — model, VRAM, temperature, and utilization (when driver exposes it)
- **Battery** — status, health, power draw, cycle count (when available)
- **Processes** — list, search, sort, and end tasks safely (with confirmation)
- **Devices** — USB/removable/storage list + connect/disconnect event log
- **Alerts** — configurable thresholds, alert history, and recovery notifications
- **Notifications** — desktop notifications with profiles (silent / normal / critical)
- **Telegram / Bale bot** — forward alerts & events to a bot (token + chat ID, auto-detect, test connection)
- **History charts** — 5 / 30 / 60 minute windows + export to **JSON / CSV**
- **Settings** — import/export/reset, diagnostics (self-test), autostart toggle
- **Nice touches** — compact layout, 24-hour clock, EN/FA language, dark/light/auto theme
- **Private by default** — runs locally on `127.0.0.1`

> [!NOTE]
> Some metrics (like GPU utilization or battery cycle count) depend on your hardware, drivers, and OS support. When a value isn't available, the app shows what's supported gracefully.

---

## 📦 Download

Grab the latest ready-to-run build from the [**Releases**](../../releases/latest) page:

| Platform | File | Notes |
|---|---|---|
| 🪟 **Windows (x64)** | `System.Monitor.Setup.1.1.0.exe` | Installer |
| 🐧 **Linux (x64)** | `system-monitor_1.1.0_amd64.deb` | Debian/Ubuntu package |
| 📁 **Source** | `System-Monitor-Source.zip` | Full source code |

### Install on Linux (Debian/Ubuntu)

```bash
sudo dpkg -i system-monitor_1.1.0_amd64.deb
```

### Install on Windows

Download the `.exe` installer and run it.

---

## 🛠️ Run from source

### Prerequisites
- [Node.js](https://nodejs.org/) 18+ (20+ recommended)
- npm

### Development

```bash
# install dependencies
npm install

# run the app (starts server + UI)
npm run app
```

If the default port is busy:

```bash
PORT=3140 npm run app
```

### Other scripts

```bash
npm run dev            # run server + vite dev server
npm run build          # build the frontend
npm run electron:dev   # build + launch in Electron
npm run pack:linux     # build portable Linux package (x64)
npm run pack:win       # build portable Windows package (x64)
```

> [!TIP]
> In VS Code you can use the included tasks/launch config: **`Run desktop app (no browser tab)`** or **`Run System Monitor (Desktop App)`**.

---

## 🤖 Telegram / Bale bot setup

1. Create a bot with **@BotFather** (Telegram) or BotFather in **Bale** and copy the token.
2. Open **Settings → Bot notifications** in the app.
3. Paste the token, send any message to your bot, then click **Auto-detect Chat ID**.
4. Hit **Test connection** — you should receive a message.
5. Enable alerts / device events as you like.

---

## 🧱 Tech stack

<p>
  <img alt="Electron" src="https://img.shields.io/badge/Electron-47848F?style=flat-square&logo=electron&logoColor=white" />
  <img alt="React" src="https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" />
  <img alt="Vite" src="https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white" />
  <img alt="Express" src="https://img.shields.io/badge/Express-000000?style=flat-square&logo=express&logoColor=white" />
  <img alt="systeminformation" src="https://img.shields.io/badge/systeminformation-2C3E50?style=flat-square" />
</p>

- **Electron** — desktop shell
- **React + TypeScript + Vite** — fast, typed UI
- **Express** — local API server
- **systeminformation** — cross-platform system metrics

---

## 📁 Project structure

```text
.
├── electron/        # Electron main process
├── server/          # Local Express API (system metrics)
├── src/             # React UI (dashboard)
├── assets/          # README images
├── index.html
├── launch-app.mjs   # App launcher
└── package.json
```

---

## ⚠️ Notes

- The app runs **locally** (`127.0.0.1`) — your metrics stay on your machine.
- Some values depend on hardware/driver/OS support (GPU utilization, battery cycle count, etc.).
- Desktop notifications require permission from your OS/browser.
- Autostart toggle is supported on Linux in this build.

---

## 🗺️ Roadmap ideas

- [ ] macOS support
- [ ] More GPU/driver metrics where available
- [ ] Custom alert rules
- [ ] Widget / mini mode
- [ ] More notification channels

---

<div align="center">

**Built with care for people who like to keep an eye on their machine.** 🫶

<sub>If you find this useful, consider giving it a ⭐</sub>

</div>
