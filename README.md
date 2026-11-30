<p align="center">
  <img src="public/favicon/favicon.svg" alt="SmaPlot logo" width="96" height="96">
</p>

<h1 align="center">SmaPlot</h1>

<p align="center">
  <b>A free, open-source alternative to the legacy Windows plotting software Sma4Win.</b>
</p>

<p align="center">
  <a href="https://nurimator.github.io/SmaPlot/" target="_blank" rel="noopener">
    <img src="https://img.shields.io/badge/Launch-Demo-2f7d3a?style=for-the-badge" alt="Launch demo">
  </a>
</p>

SmaPlot is a desktop-style scientific plotting application built as a web app. It is designed to read and write the native Sma4Win `.SMP` project format, so that people who have relied on that familiar workflow for years can keep working the way they always have, without being forced onto something unfamiliar.

---

## Overview

SmaPlot is an open-source **alternative** built around a familiar way of working. For many researchers, plotting on Sma4Win has simply become second nature, but the program's era has passed, and so has its platform. SmaPlot keeps that same workflow available where it needs to be today, in a browser on modern Windows, and on the Macs, Linux machines, and tablets many of those users now work from.

The practical bridge is the **native `.SMP` format**. SmaPlot can import existing Sma4Win project files (metadata, series, graph coordinates, 4-axis specs, legends, annotations, and data blocks) and export projects back out in a format that remains compatible with Sma4Win. It can also import `.SMA` and `.TXT` datasets. Files created decades ago still open; work done today can still go back.

- **Free and open source.** Released under the MIT License.
- **Cross-platform.** Runs as an installable web app on Windows, macOS, Linux, and tablets.
- **Familiar, not foreign.** Keeps the Sma4Win plotting workflow and stays compatible with native Sma4Win `.SMP` files.

## Features

- **Multi-plot SVG workspace.** Create multiple plots, drag, resize, and group-move them; marquee and `Ctrl`/`Shift` multi-select of plots, legends, dots, figures, and annotations, with clipboard (copy/cut/paste/duplicate), align/distribute, z-order reordering, arrow-key nudging, and Display All / Display One modes.
- **4-axis system.** Independent X, Y, Top, and Right axes with linear, log, and inverse scales, partial-range and crossing-point placement, Auto Range, configurable min/max/step/subdivisions/label formats/fonts, and cross-graph axis linking.
- **Analysis, fitting & calculator.** Least-squares polynomial (degree 0–9 with fixed-point constraints), exponential, log, power, and user-function Levenberg–Marquardt fits, splines, Gauss-Lorentz, peak detection, FFT / IFFT, smoothing, and a built-in Scientific Calculator (`F3`) with plot constants `a`–`i`.
- **Series, masks & legend management.** Dual-axis (`U`/`R`) binding, 46 marker types, step markers, vertical/horizontal bar plots, hatch fills, symmetric/asymmetric X & Y error bars, interactive data masking (`[MASKS]`), and rich legend markup (subscripts, superscripts, underline/overline, inline fonts, and series macros).
- **Annotations, dots & figures.** Arrows, measure lines, rectangles, standalone Dot objects, and embedded raster/SVG figures with binary BMP24 round-trip support for Sma4Win.
- **Title / text editor.** Edit plot text items (string, rotation, position in mm, size, font family, style, alignment) with an Insert Symbol glyph picker.
- **Editable data table & Data Manager.** Load `.SMA` / `.TXT` / `.CSV` datasets, edit values directly in a multi-column table, create or save data files, and apply `x`/`y` math expression transforms (`evaluateMathExpr`).
- **Unified snapping & customizable settings.** Snap plots, legends, figures, dots, and annotations to each other, frame centers, page edges, and the configurable canvas grid with live guide lines; customize grid density/colors, snapping, nudge step, export defaults, and figure format in Settings.
- **Canvas zoom & pan.** Ctrl/Cmd + wheel zoom; panning via two-finger trackpad scroll, two-finger touch drag, middle-click drag, or Space + drag; pinch-zoom and touch smoothing on the desktop variant.
- **Installable web app.** Service-worker auto-update toggle, OS file association for `.SMP` / `.SMA` projects, persisted recent-files list (`localStorage`), unsaved-change tracking (` *` title marker, save prompts, `beforeunload` guard), and Read Value / Trim modes.
- **Project save & export.** Native `.SMP` / `.SMA` import and export preserving Sma4Win compatibility (CRLF line endings, 2-digit scientific exponents, `[End of Data]` markers, and binary BMP figures), plus SVG, PNG, and JPG export.

## Current status & limitations

> **Current release: `v1.0.0`.**

SmaPlot is ready for daily scientific plotting and `.SMP` / `.SMA` project workflows. Keep the following notes in mind:

- **Compatibility scope.** Most Sma4Win `.SMP` / `.SMA` features are rendered and round-tripped byte-identically; any unsupported legacy records are preserved on save and reported in a non-blocking notice when opening a file.
- **Verification.** There is no unit-test runner, linter, or formatter configured yet; builds are verified via `npm run build` (`tsc` + Vite) and `npm run test:compat` (SMP/SMA byte-level round-trip suite).
- Native window controls and other desktop-only features are available in the desktop build. The default web build runs in any browser.
- The UI targets a Sma4Win-like desktop experience and is not optimized for mobile.

Contributions are very welcome. See [Contributing](#contributing).

## Installation

### Web

SmaPlot runs as an installable web app. When it is installable, an **Install** item automatically appears in the app's menu bar. Click it to install SmaPlot as a standalone desktop-style app (no manual build required).

If the menu item is not shown (e.g. the browser suppresses the install prompt), use the browser's built-in **Install** / **Add to Home Screen** option (address-bar install icon or the app menu) in a supported browser such as Chrome, Edge, or Firefox.

### From source

Prerequisites are a recent [Node.js](https://nodejs.org/) (with npm).

```bash
# clone the repository
git clone <your-fork-or-this-repo-url> smaplot
cd smaplot

# install dependencies
npm install
```

## Getting started

Prerequisites are a recent [Node.js](https://nodejs.org/) (with npm).

```bash
# start the Vite dev server (web)
npm run dev

# typecheck + production build
npm run build

# serve the production build locally
npm run preview
```

The web build runs entirely from the `main` branch.

## Desktop build

A desktop build with native window controls is available on the `tauri` branch. You need the [Tauri v2 prerequisites](https://v2.tauri.app/start/prerequisites/) installed (Rust toolchain and platform build dependencies).

```bash
git checkout tauri
npm install            # install dependencies (run once, see Installation)
npm run tauri:dev     # run the desktop app in development
npm run tauri:build   # build a native installer (.exe, .msi, .dmg, .deb, ...)
```

## Contributing

1. Fork the repository and create a feature branch from `main` (or `tauri` for desktop work).
2. Keep the `main` / `tauri` separation. No Tauri code on `main`, no web-only regressions on `tauri`.
3. Run `npm run build` and ensure both the typecheck and the Vite bundle pass before opening a PR.

Bug reports, feature requests, and pull requests are appreciated.

## License

Released under the **MIT License**. © 2026 Nurhidayat. See [`LICENSE`](./LICENSE).
