<p align="center">
  <img src="site/img/icon.svg" width="80" height="80" alt="Interlude icon">
</p>

<h1 align="center">Interlude Linux</h1>

<p align="center">
  A free, open-source DJ deck for Linux — low-latency 4-channel ALSA audio, plug-and-play Pioneer DDJ-FLX2 support, and built-in YouTube search &amp; MP3 download.
</p>

<p align="center">
  <a href="#whats-new-in-this-fork">What's New</a> ·
  <a href="#build--install-on-linux">Install on Linux</a> ·
  <a href="#pioneer--alphatheta-ddj-flx2">DDJ-FLX2 Guide</a> ·
  <a href="docs/guide.md">Feature Guide</a> ·
  <a href="https://github.com/zain-merchant/interlude">Upstream (macOS)</a>
</p>

![Interlude with two tracks playing in sync: waveforms on top, two decks around the mixer, the library below](docs/screenshot.jpg)

**Interlude Linux** is a Linux-focused fork of [Interlude](https://github.com/zain-merchant/interlude) by [Zain Merchant](https://github.com/zain-merchant) — a fast, two-deck DJ application built with a real-time Rust audio engine and a Tauri 2 + Svelte 5 interface, with no account and no subscription.

## What's new in this fork

- **Low-latency 4-channel Linux audio (no `dmix` lag).** Opens multi-channel USB DJ interfaces directly via their native 4-channel ALSA PCM (`surround40` / `front`) with `i16`/`i24`/`i32`/`f32` sample support at 128-frame buffers (~2.7 ms period / ~7 ms output latency), routing **Master** to channels 1–2 and **Headphones/Cue** to channels 3–4.
- **Plug-and-play Pioneer / AlphaTheta DDJ-FLX2 support.** Automatically selects the DDJ-FLX2's 4-channel sound card and ships a bundled Mixxx MIDI mapping tuned for Interlude (direct 1:1 crossfader, EQ, filter, and fader response with full LED feedback and Vinyl mode on startup).
- **Built-in YouTube search & automatic MP3 download.** Search YouTube right inside Interlude, download tracks as MP3 directly into your library folder using `yt-dlp` and `ffmpeg`, and load them straight onto a deck.

## Core features

- **Decks:** Real-time Rust audio engine, automatic BPM, key, and beatgrid detection (Beat This!), sync, hot cues, beat loops, slip mode, and key lock.
- **Mixer & FX:** 3-band EQ with full kills, filter/CFX, beat-timed effects, pad FX, and a master limiter.
- **Offline Stems:** Mute or solo vocals, melody, bass, and drums locally via ONNX Runtime + HTDemucs.
- **Library:** Instant search, playlists, set history, Rekordbox & Serato import (with cues, loops, and beatgrids), plus YouTube search & download.
- **Controllers:** Built-in Pioneer DDJ-FLX4 and DDJ-FLX2 support, 170+ bundled Mixxx mappings, and built-in MIDI learn.
- **Extras:** Set recording, 8-slot sampler, and remappable keyboard shortcuts.

## Build & install on Linux

### Prerequisites

- **Rust** (stable, via [rustup](https://rustup.rs))
- **Node.js 20+**
- Optional (for built-in YouTube search & MP3 download): `yt-dlp` and `ffmpeg`

**Arch Linux / Omarchy:**
```bash
sudo pacman -S --needed webkit2gtk-4.1 gtk3 librsvg alsa-lib systemd-libs clang yt-dlp ffmpeg
```

**Debian / Ubuntu:**
```bash
sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libasound2-dev libudev-dev clang yt-dlp ffmpeg
```

### Build from source

> Always build with `npm run tauri build -- --no-bundle` (not plain `cargo build --release`) so Tauri embeds the production frontend instead of pointing at the dev server.

```bash
git clone https://github.com/dan-dealmeida/interlude-linux.git
cd interlude-linux/app
npm ci
npm run tauri build -- --no-bundle
```

### Install locally (binary, resources, icons & launcher)

Tauri resolves bundled resources on Linux relative to the binary at `../lib/Interlude/`:

```bash
cd .. # back to repo root
mkdir -p ~/.local/bin ~/.local/lib/Interlude ~/.local/share/applications \
  ~/.local/share/icons/hicolor/{32x32,128x128,256x256,scalable}/apps

install -m 0755 target/release/interlude ~/.local/bin/interlude
cp -a target/release/controllers ~/.local/lib/Interlude/controllers
cp -a target/release/samples ~/.local/lib/Interlude/samples

install -m 0644 app/src-tauri/icons/32x32.png ~/.local/share/icons/hicolor/32x32/apps/interlude.png
install -m 0644 app/src-tauri/icons/128x128.png ~/.local/share/icons/hicolor/128x128/apps/interlude.png
install -m 0644 app/src-tauri/icons/128x128@2x.png ~/.local/share/icons/hicolor/256x256/apps/interlude.png
install -m 0644 app/src-tauri/icons/icon.svg ~/.local/share/icons/hicolor/scalable/apps/interlude.svg

cat > ~/.local/share/applications/interlude.desktop <<EOF
[Desktop Entry]
Version=1.0
Name=Interlude
Comment=Free, open-source DJ software
Exec=$HOME/.local/bin/interlude
Icon=interlude
Terminal=false
Type=Application
Categories=AudioVideo;Audio;Music;
StartupNotify=true
StartupWMClass=interlude
EOF

update-desktop-database ~/.local/share/applications 2>/dev/null || true
```

Launch from your app launcher or run `interlude` from a terminal.

## Pioneer / AlphaTheta DDJ-FLX2

Plug the DDJ-FLX2 in over USB and start Interlude — it automatically connects both the MIDI controller and the 4-channel audio interface (channels 1–2 = Master Out, channels 3–4 = Headphones).

| Control | Action |
|---|---|
| **Jog wheel (top / side)** | Scratch / pitch-bend (Vinyl mode enabled automatically on startup) |
| **Shift + Jog wheel** | Scroll up/down through library tracks |
| **Left Shift + Left Headphone CUE** | Short press: Load selected track to Deck 1 · Long press: Eject Deck 1 |
| **Right Shift + Left Headphone CUE** | Short press: Load selected track to Deck 2 · Long press: Eject Deck 2 |
| **Shift + Right Headphone CUE** | Cycle active FX |
| **Headphone CUE (Deck 1 / 2)** | Toggle headphone cue (when neither is lit, headphones hear Master) |
| **Performance Pads** | Hot Cue, Pad FX, Beat Loop, and Sampler modes with LED sync |

## Documentation

- [Feature guide](docs/guide.md)
- [Keyboard and mouse](docs/keyboard.md)
- [Logs, problem reports and updates](docs/help.md)
- [Controller accuracy](docs/controller-accuracy.md)
- [Development: architecture, building and checks](docs/development.md)

## Credits & License

Forked from [zain-merchant/interlude](https://github.com/zain-merchant/interlude). The bundled DDJ-FLX2 mapping is adapted from the Mixxx community mapping by CupoMeridio & RaduTek.

Licensed under [GPL-3.0-or-later](LICENSE).
