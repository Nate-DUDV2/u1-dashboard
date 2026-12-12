# Snapmaker U1 Dashboard Suite 🖨️
[![hacs_badge](https://img.shields.io/badge/HACS-Custom-41BDF5.svg?style=for-the-badge)](https://github.com/hacs/integration)

A standalone, cross-platform desktop control panel and **Home Assistant Integration** designed specifically for Snapmaker U1 3D Printers. Originally built for **Nates Print Shop**, this suite provides a clean, unified interface to monitor and control multi-color prints without relying on the cloud.

## ⚠️ IMPORTANT REQUIREMENT
**This dashboard works with both stock Snapmaker firmware and the Extended Firmware.** It detects which one your printer runs. On stock firmware the case camera updates about twice a second instead of streaming video, and the USB camera and Firmware Config page are not available, because only the Extended Firmware has them.

For the Extended Firmware, you can download our pre-compiled `v6.1-NatesPrintShop-Stock.bin` file directly from our [Releases Page](https://github.com/Nate-DUDV2/u1-dashboard/releases), or visit the upstream repository here: 👉 [SnapmakerU1-Extended-Firmware by paxx12](https://github.com/paxx12/SnapmakerU1-Extended-Firmware)

---

## ✨ Features
* **Multi-Platform:** Runs natively as a desktop app on Windows, macOS, and Linux, OR directly inside Home Assistant.
* **Live Video Feed & Telemetry:** Real-time monitoring of your print bed, temperatures, and print progress.
* **Full Toolhead Control:** Monitor and adjust target temperatures for the bed and up to 4 extruders.
* **Spool Management (AMS):** Heat, load, unload, and edit spool colors and filament types directly from the dashboard with a dynamic learning UI.
* **Live Adjustments:** Babystep Z-offsets, adjust fan speeds, and control global print speed on the fly.
* **Internal Storage Manager:** View, launch, or delete G-Code files saved on the printer.
* **Advanced Print Launching:** Configure Auto Bed Leveling, Timelapse, and Multi-Color mapping before starting a job.
* **Bambu 3MF Converter:** Convert MakerWorld `.3mf` multi-color projects directly into Snapmaker U1 profiles inside the dashboard.
* **Klipper Terminal:** Built-in console to send direct G-Code commands and read color-coded system logs.

---

## 🏠 Home Assistant Integration (Via HACS)
You can run this custom dashboard natively inside Home Assistant as a blazing-fast, modular control center.

### 📦 Installation
1. Open **HACS** in Home Assistant.
2. Click the 3 dots in the top right corner and select **Custom repositories**.
3. Paste the URL of this repository: `https://github.com/Nate-DUDV2/u1-dashboard`
4. Select **Integration** as the category and click **Add**.
5. Click on **Snapmaker U1 Dashboard Suite** and click **Download**.
6. **Restart Home Assistant.**

### ⚙️ Dashboard Setup
1. Go to **Settings > Devices & Services > Add Integration**. Search for **Snapmaker U1** and enter your printer's IP address.
2. Go to **Settings > Dashboards**, click the 3 dots in the top right, and select **Resources**.
3. Click **Add Resource**.
   * **URL:** `/snapmaker_u1/snapmaker-card.js`
   * **Resource Type:** `JavaScript Module`
4. Go to your Lovelace Dashboard, click **Edit**, click **Add Card**, and add the 5 custom Snapmaker cards to your UI!

---

## 💻 Standalone Desktop Application
Prefer running the dashboard outside Home Assistant? Download the installer for your computer from the [Releases Page](https://github.com/Nate-DUDV2/u1-dashboard/releases).

* **Windows 10/11:** run `Windows-Setup.exe`. If SmartScreen appears, click **More info > Run anyway**.
* **Mac (Apple Silicon or Intel):** open `Mac.dmg` and drag the app to Applications. The first time, macOS blocks it: go to **System Settings > Privacy & Security** and click **Open Anyway**. Click **Allow** when it asks about your local network, or it can't reach the printer.
* **Ubuntu, Debian, Mint:** install the `.deb` (`amd64` for Intel/AMD).
* **Other Linux:** allow the `.AppImage` to run as a program, then open it. If nothing happens, install `libfuse2`.

### Building it yourself
`npm install`, then `npm run dist:win`, `npm run dist:mac` (on a Mac) or `npm run dist:linux`. The installers land in `dist-desktop`. GitHub also builds and tests all of them on every push, and pushing a version tag puts them in a draft release.
