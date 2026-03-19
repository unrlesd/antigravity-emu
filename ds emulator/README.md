# DS Player — Nintendo DS Emulator for the Web

A single-page web application that runs Nintendo DS games entirely in the browser. No downloads, no server — just open `index.html`, upload a `.nds` ROM, and play.

## Features

- **Full DS emulation** powered by DeSmuME compiled to WebAssembly
- **Dual screens** rendered on Canvas with pixel-perfect scaling (2×, 3×, 4×)
- **Keyboard controls** mapped to DS buttons
- **Touch screen** — click/tap the bottom screen for stylus input
- **Audio** via Web Audio API with volume control
- **Auto-save** — game saves persist in browser IndexedDB
- **Save states** — save and load emulator snapshots
- **Pause / Resume / Reset**
- **Premium dark UI** with glassmorphism and animations
- **Drag & drop** ROM loading

## Quick Start

### Option 1: Local HTTP Server (recommended)

```bash
# Python
python3 -m http.server 8080

# Node.js
npx serve .

# Then open http://localhost:8080
```

### Option 2: Direct File

Open `index.html` directly in your browser. Most features work, but some browsers restrict WASM loading from `file://` URLs — use a local server if you encounter issues.

## Controls

| Key       | DS Button    |
|-----------|-------------|
| ↑ ↓ ← →  | D-Pad       |
| Z         | A           |
| X         | B           |
| A         | Y           |
| S         | X           |
| Q         | L Shoulder  |
| W         | R Shoulder  |
| Enter     | Start       |
| Shift     | Select      |
| Mouse     | Touch Screen |

### Shortcuts

| Key  | Action      |
|------|-------------|
| P    | Pause/Resume |
| M    | Mute/Unmute  |
| F5   | Save State   |
| F8   | Load State   |

## Project Structure

```
/
├── index.html              # Main page
├── style.css               # Premium dark UI styles
├── main.js                 # App controller (input, UI wiring)
├── emulator/
│   ├── core.js             # Emulator integration API
│   ├── desmond.min.js      # DeSmuME-wasm + Emscripten glue (GPL-2.0)
│   └── desmond.wasm        # Compiled WebAssembly binary
└── README.md
```

## How The Emulator Works

The emulator core is **DeSmuME** — a mature, well-tested Nintendo DS emulator written in C++ — compiled to WebAssembly using **Emscripten**. This project uses pre-built binaries from the [Desmond](https://github.com/js-emulators/desmond) project (an embeddable wrapper around [desmume-wasm](https://github.com/44670/desmume-wasm)).

The `emulator/core.js` file provides a clean JavaScript API that:
1. Loads the WASM module
2. Accepts ROM files and loads them into WASM memory
3. Runs the emulation loop at ~60fps via `requestAnimationFrame`
4. Extracts framebuffer data as `ImageData` and renders to Canvas
5. Pipes audio samples through an `AudioWorklet` to Web Audio API
6. Handles keyboard/mouse/touch input and passes it to the emulator
7. Auto-saves game data to IndexedDB

## Building DeSmuME from Source (optional)

If you want to compile the WASM binary yourself instead of using the pre-built one:

### Prerequisites

- [Emscripten SDK](https://emscripten.org/docs/getting_started/downloads.html) (3.x+)
- Git, CMake, Make

### Steps

```bash
# 1. Install Emscripten
git clone https://github.com/emscripten-core/emsdk.git
cd emsdk
./emsdk install latest
./emsdk activate latest
source ./emsdk_env.sh

# 2. Clone DeSmuME-wasm
git clone https://github.com/44670/desmume-wasm.git
cd desmume-wasm/desmume/src/frontend/posix

# 3. Compile with Emscripten
emmake make -f Makefile.wasm

# 4. Copy output files to this project
cp desmume.wasm /path/to/ds-emulator/emulator/
cp desmume.js /path/to/ds-emulator/emulator/
```

## Browser Compatibility

| Browser | Status |
|---------|--------|
| Chrome 90+ | ✅ Full support |
| Firefox 90+ | ✅ Full support |
| Edge 90+ | ✅ Full support |
| Safari 15+ | ⚠ Works, may need AudioContext user gesture |
| Mobile Chrome | ⚠ Works on powerful devices |

## Performance Tips

- **Close other tabs** — the emulator uses significant CPU/memory
- **Use Chrome** — generally has the best WASM performance
- **Disable Low Power Mode** on mobile devices
- Most **2D games** run at full speed; **3D games** may need a faster device

## Dependencies

- [DeSmuME-wasm](https://github.com/44670/desmume-wasm) — GPL-2.0 License
- [Desmond](https://github.com/js-emulators/desmond) — Embeddable DeSmuME-wasm wrapper
- [localforage](https://localforage.github.io/localForage/) — IndexedDB abstraction (MIT)
- [Inter font](https://fonts.google.com/specimen/Inter) — Google Fonts (OFL)

## License

The emulator core (DeSmuME) is licensed under **GPL-2.0**. The web UI code in this project is original work.
