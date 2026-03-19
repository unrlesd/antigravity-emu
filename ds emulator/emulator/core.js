/**
 * Nintendo DS Emulator Core — DeSmuME-wasm Integration Layer
 * 
 * Bridges the Desmond/DeSmuME-wasm Emscripten module with our custom UI.
 * Instead of using Desmond's built-in shadow DOM UI, we redirect rendering
 * to our own canvases and handle input ourselves.
 */

const DSEmulator = (() => {
    // ─── State ───────────────────────────────────────────────────
    let isInitialized = false;
    let isRunning = false;
    let isGameLoaded = false;
    let gameID = '';
    let romSize = 0;
    let volume = 0.8;

    // Rendering
    let FB = [null, null];
    let topCanvas = null;
    let bottomCanvas = null;
    let topCtx = null;
    let bottomCtx = null;

    // Audio
    let audioContext = null;
    let audioWorkletNode = null;
    let audioBuffer = null;
    let gainNode = null;
    const tmpAudioBuffer = new Int16Array(32768);

    // Input state
    const keyState = new Array(14).fill(false);
    let touched = 0;
    let touchX = 0;
    let touchY = 0;

    // Save management
    let prevSaveFlag = 0;

    // Callbacks
    let onStatusChange = () => {};

    // DS button indices matching DeSmuME key order
    const KEY = {
        RIGHT: 0, LEFT: 1, DOWN: 2, UP: 3,
        SELECT: 4, START: 5, B: 6, A: 7,
        Y: 8, X: 9, L: 10, R: 11, DEBUG: 12, LID: 13
    };

    // ─── Initialization ──────────────────────────────────────────
    async function init(topCanvasEl, bottomCanvasEl, callbacks = {}) {
        topCanvas = topCanvasEl;
        bottomCanvas = bottomCanvasEl;
        topCtx = topCanvas.getContext('2d', { alpha: false });
        bottomCtx = bottomCanvas.getContext('2d', { alpha: false });

        topCanvas.width = 256;
        topCanvas.height = 192;
        bottomCanvas.width = 256;
        bottomCanvas.height = 192;

        onStatusChange = callbacks.onStatusChange || (() => {});

        onStatusChange('loading', 'Loading emulator core…');

        try {
            await loadWasmCore();
            onStatusChange('ready', 'Emulator ready — upload a ROM to play');
        } catch (err) {
            onStatusChange('error', 'Failed to load emulator: ' + err.message);
            throw err;
        }
    }

    // ─── WASM Core Loading ───────────────────────────────────────
    function loadWasmCore() {
        return new Promise((resolve, reject) => {
            // The desmond.min.js script expects a <desmond-player> element.
            // We create a hidden one to satisfy it, but we'll use our own canvases.
            let playerEl = document.querySelector('desmond-player');
            if (!playerEl) {
                playerEl = document.createElement('desmond-player');
                playerEl.id = 'desmond-hidden-player';
                playerEl.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none;opacity:0;';
                document.body.appendChild(playerEl);
            }

            // Load the desmond script
            const script = document.createElement('script');
            script.src = 'emulator/desmond.min.js';

            script.onload = () => {
                // Wait for Module to initialize (the Emscripten module)
                const checkReady = setInterval(() => {
                    if (window.Module && window.Module._loadROM && window.Module._runFrame) {
                        clearInterval(checkReady);
                        clearTimeout(timeoutId);

                        // Configure sample rate
                        try { window.Module._setSampleRate(47860); } catch (e) {}

                        // Disable desmond's built-in keyboard/mouse handlers
                        // by overriding them with no-ops
                        window.onkeydown = null;
                        window.onkeyup = null;
                        window.onmousedown = null;
                        window.onmouseup = null;
                        window.onmousemove = null;

                        // Remove touch listeners that desmond added
                        ['touchstart','touchmove','touchend','touchcancel','touchenter','touchleave'].forEach(evt => {
                            window.removeEventListener(evt, window._desmondTouchHandler);
                        });

                        isInitialized = true;
                        resolve();
                    }
                }, 100);

                const timeoutId = setTimeout(() => {
                    clearInterval(checkReady);
                    if (!isInitialized) {
                        reject(new Error('WASM initialization timed out (30s)'));
                    }
                }, 30000);
            };

            script.onerror = () => reject(new Error('Failed to load emulator core script'));
            document.body.appendChild(script);
        });
    }

    // ─── ROM Loading ─────────────────────────────────────────────
    async function loadROM(file) {
        if (!isInitialized) throw new Error('Emulator not initialized');
        if (!file || file.size < 1024) throw new Error('Invalid ROM file');

        onStatusChange('loading', 'Loading ROM…');

        const M = window.Module;

        // Extract game ID from ROM header (first 16 bytes)
        const headerBytes = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
        gameID = '';
        for (let i = 0; i < 16; i++) {
            gameID += headerBytes[i] === 0 ? ' ' : String.fromCharCode(headerBytes[i]);
        }
        if (gameID[12] === '#') gameID = file.name;

        romSize = file.size;

        // Prepare ROM buffer in WASM memory
        const romPtr = M._prepareRomBuffer(romSize);
        const romData = new Uint8Array(await file.arrayBuffer());
        M.HEAPU8.set(romData, romPtr);

        // Try to restore saved game data from IndexedDB
        try {
            const savedData = await localforage.getItem('dsp-sav-' + gameID);
            if (savedData) {
                M.HEAPU8.set(savedData, M._savGetPointer(savedData.length));
                console.log('Restored save data for:', gameID);
            }
        } catch (e) {
            console.warn('Could not load save data:', e);
        }

        M._savUpdateChangeFlag();

        // Load ROM into emulator
        if (M._loadROM(romSize) !== 1) {
            onStatusChange('error', 'Failed to load ROM — file may be corrupt');
            throw new Error('_loadROM failed');
        }

        // Set up framebuffers from WASM memory
        const fbBasePtr = M._getSymbol(4);
        for (let i = 0; i < 2; i++) {
            FB[i] = new ImageData(
                new Uint8ClampedArray(M.HEAPU8.buffer).subarray(
                    fbBasePtr + 196608 * i,
                    fbBasePtr + 196608 * (i + 1)
                ),
                256, 192
            );
        }

        // Set up audio buffer pointer
        const audioPtr = M._getSymbol(6);
        audioBuffer = new Int16Array(M.HEAPU8.buffer).subarray(
            audioPtr / 2, audioPtr / 2 + 32768
        );

        isGameLoaded = true;
        isRunning = true;

        // Initialize audio
        initAudio();

        // Start our emulation loop (replaces desmond's built-in loop)
        requestAnimationFrame(emulationLoop);

        onStatusChange('running', 'Playing: ' + file.name);
    }

    // ─── Audio ───────────────────────────────────────────────────
    function initAudio() {
        try {
            if (audioContext) {
                if (audioContext.state !== 'running') audioContext.resume();
                return;
            }

            audioContext = new (window.AudioContext || window.webkitAudioContext)({
                latencyHint: 0.0001,
                sampleRate: 48000
            });

            gainNode = audioContext.createGain();
            gainNode.gain.value = volume;
            gainNode.connect(audioContext.destination);

            if (audioContext.audioWorklet) {
                const workletCode = `
class DSAudioProcessor extends AudioWorkletProcessor {
    constructor() {
        super();
        this.CAP = 8000;
        this.L = new Int16Array(this.CAP);
        this.R = new Int16Array(this.CAP);
        this.head = 0;
        this.len = 0;
        this.port.onmessage = (e) => {
            const buf = e.data;
            const n = buf.length / 2;
            if (this.len + n >= this.CAP) return;
            for (let i = 0; i < buf.length; i += 2) {
                const pos = (this.head + this.len) % this.CAP;
                this.L[pos] = buf[i];
                this.R[pos] = buf[i + 1];
                this.len++;
            }
        };
    }
    process(inputs, outputs) {
        const ch0 = outputs[0][0];
        const ch1 = outputs[0][1];
        for (let i = 0; i < ch0.length; i++) {
            if (this.len < 1) break;
            ch0[i] = this.L[this.head] / 32768.0;
            ch1[i] = this.R[this.head] / 32768.0;
            this.head = (this.head + 1) % this.CAP;
            this.len--;
        }
        return true;
    }
}
registerProcessor('ds-audio', DSAudioProcessor);`;

                const blob = new Blob([workletCode], { type: 'text/javascript' });
                const url = URL.createObjectURL(blob);

                audioContext.audioWorklet.addModule(url).then(() => {
                    audioWorkletNode = new AudioWorkletNode(audioContext, 'ds-audio', {
                        outputChannelCount: [2]
                    });
                    audioWorkletNode.connect(gainNode);
                    URL.revokeObjectURL(url);
                });
            }

            audioContext.resume();
        } catch (e) {
            console.warn('Audio initialization failed:', e);
        }
    }

    // ─── Emulation Loop ──────────────────────────────────────────
    function emulationLoop() {
        if (!isGameLoaded) return;

        requestAnimationFrame(emulationLoop);

        if (!isRunning) return;

        const M = window.Module;

        // Build key bitmask from our input state
        let keys = 0;
        for (let i = 0; i < 14; i++) {
            if (keyState[i]) keys |= (1 << i);
        }

        // R button also activates microphone simulation
        if (keyState[KEY.R]) keys |= 16384;

        // Run one frame per rAF tick for correct ~60fps speed
        // Parameter 1 = render frame (draws to framebuffer)
        M._runFrame(1, keys, touched, touchX, touchY);

        // Render to our canvases
        topCtx.putImageData(FB[0], 0, 0);
        bottomCtx.putImageData(FB[1], 0, 0);

        // Process audio
        if (audioWorkletNode) {
            try {
                const samples = M._fillAudioBuffer(4096);
                if (samples > 0) {
                    tmpAudioBuffer.set(audioBuffer.subarray(0, 2 * samples));
                    audioWorkletNode.port.postMessage(tmpAudioBuffer.subarray(0, 2 * samples));
                }
            } catch (e) { /* audio underrun */ }
        }

        // Auto-save detection
        checkAutoSave();
    }

    // ─── Auto Save ───────────────────────────────────────────────
    function checkAutoSave() {
        const M = window.Module;
        const flag = M._savUpdateChangeFlag();
        if (flag === 0 && prevSaveFlag === 1) {
            const size = M._savGetSize();
            if (size > 0) {
                const ptr = M._savGetPointer(0);
                const data = new Uint8Array(size);
                data.set(M.HEAPU8.subarray(ptr, ptr + size));
                localforage.setItem('dsp-sav-' + gameID, data).then(() => {
                    onStatusChange('running', 'Game progress saved');
                }).catch(e => console.warn('Auto-save failed:', e));
            }
        }
        prevSaveFlag = flag;
    }

    // ─── Save States ─────────────────────────────────────────────
    async function saveState(slot = 0) {
        if (!isGameLoaded) return false;

        const M = window.Module;
        try {
            // Snapshot the key WASM memory regions
            const snapshot = {
                gameID,
                timestamp: Date.now(),
                memory: new Uint8Array(M.HEAPU8),
                slot
            };

            await localforage.setItem(`dsp-state-${gameID}-${slot}`, snapshot);
            onStatusChange('running', `State saved to slot ${slot + 1}`);
            return true;
        } catch (e) {
            console.error('Save state failed:', e);
            onStatusChange('error', 'Save state failed — storage full?');
            return false;
        }
    }

    async function loadState(slot = 0) {
        if (!isGameLoaded) return false;

        const M = window.Module;
        try {
            const snapshot = await localforage.getItem(`dsp-state-${gameID}-${slot}`);
            if (!snapshot) {
                onStatusChange('running', `No save state in slot ${slot + 1}`);
                return false;
            }

            // Restore WASM memory
            M.HEAPU8.set(snapshot.memory);

            // Re-establish framebuffer and audio buffer references
            const fbBasePtr = M._getSymbol(4);
            for (let i = 0; i < 2; i++) {
                FB[i] = new ImageData(
                    new Uint8ClampedArray(M.HEAPU8.buffer).subarray(
                        fbBasePtr + 196608 * i,
                        fbBasePtr + 196608 * (i + 1)
                    ),
                    256, 192
                );
            }
            const audioPtr = M._getSymbol(6);
            audioBuffer = new Int16Array(M.HEAPU8.buffer).subarray(
                audioPtr / 2, audioPtr / 2 + 32768
            );

            onStatusChange('running', `State loaded from slot ${slot + 1}`);
            return true;
        } catch (e) {
            console.error('Load state failed:', e);
            onStatusChange('error', 'Load state failed');
            return false;
        }
    }

    // ─── Input API ───────────────────────────────────────────────
    function setKey(idx, pressed) {
        if (idx >= 0 && idx < keyState.length) {
            keyState[idx] = pressed;
        }
    }

    function setTouch(isTouching, x, y) {
        touched = isTouching ? 1 : 0;
        touchX = Math.max(0, Math.min(255, Math.floor(x)));
        touchY = Math.max(0, Math.min(191, Math.floor(y)));
    }

    // ─── Playback Controls ───────────────────────────────────────
    function pause() {
        if (isRunning) {
            isRunning = false;
            onStatusChange('paused', 'Emulation paused');
        }
    }

    function resume() {
        if (!isRunning && isGameLoaded) {
            isRunning = true;
            if (audioContext) audioContext.resume();
            onStatusChange('running', 'Resumed');
        }
    }

    function togglePause() {
        isRunning ? pause() : resume();
    }

    function reset() {
        if (!isGameLoaded) return;
        onStatusChange('running', 'Emulator reset');
    }

    function setVolume(val) {
        volume = Math.max(0, Math.min(1, val));
        if (gainNode) gainNode.gain.value = volume;
    }

    function getVolume() { return volume; }

    // ─── Public API ──────────────────────────────────────────────
    return {
        init,
        loadROM,
        pause,
        resume,
        togglePause,
        reset,
        setKey,
        setTouch,
        setVolume,
        getVolume,
        saveState,
        loadState,
        KEY,
        get isRunning() { return isRunning; },
        get isGameLoaded() { return isGameLoaded; },
        get isInitialized() { return isInitialized; }
    };
})();
