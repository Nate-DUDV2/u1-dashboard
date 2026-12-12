## Now works with stock Snapmaker firmware too

The dashboard and the Home Assistant integration now work on a U1 with **stock firmware or Extended Firmware**. They detect which one your printer has.

### Desktop app: real installers for Windows, Mac and Linux

| Your computer | Download |
|---|---|
| **Windows 10/11** (Intel, AMD or ARM) | `Windows-Setup.exe` |
| **Mac** (Apple Silicon or Intel) | `Mac.dmg` |
| **Ubuntu, Debian, Mint** | `Linux-amd64.deb` |
| **Other Linux** | `Linux-x86_64.AppImage` |
| **Linux on ARM** | `Linux-arm64.deb` or `Linux-arm64.AppImage` |

The downloads are also much smaller than the old 460 MB zips.

**The first time you open it:**
- **Windows:** if SmartScreen appears, click **More info**, then **Run anyway**.
- **Mac:** drag the app to Applications and open it. When macOS blocks it, go to **System Settings > Privacy & Security** and click **Open Anyway**. Click **Allow** when it asks about your local network, or it can't reach the printer.
- **AppImage:** right-click > Properties > allow running it as a program. If nothing opens, install `libfuse2` (`libfuse2t64` on Ubuntu 24.04).

### Fixed
- Bed leveling, timelapse and tool mapping now really apply when you start a print.
- Toolheads are fed, heated and primed before a print started from the dashboard.
- **Unload Filament** unloads properly, and Load works again right after it.
- Spools keep their brand and type when you change the color.

### Home Assistant
- The same printer can't be added twice, and wrong addresses are refused.
- With two printers, each card shows its own camera and data.
- Uploads keep their file name, and large files no longer fill up memory.
- Errors show the printer's own reason.
- "PLA Silk" and "Nylon" are saved the way the printer expects.
- Homing, tool and filament buttons are blocked while printing.

**To update:** update in HACS, restart Home Assistant, then press Ctrl+F5 in the browser.

### Firmware: `v6.1-NatesPrintShop-Stock.bin`
Optional. Extended Firmware on Snapmaker's 2.1.2 base, with the Nates Print Shop logo on the HelixScreen boot screen.

SHA-256: `a7faee4aded6372b6ed24f63ae2edb1a3570ffc7865892392b88e128c3c28f17`
