/**
 * DS Player — Main Application Controller
 * 
 * Handles input, UI controls, ROM library, tab switching,
 * and DSi button highlight animations.
 */

(function () {
    'use strict';

    const $ = (sel) => document.querySelector(sel);
    const $$ = (sel) => document.querySelectorAll(sel);

    // ─── DOM References ──────────────────────────────────────────
    const loadingOverlay = $('#loading-overlay');
    const loadingText = $('#loading-text');
    const romInput = $('#rom-input');
    const uploadBtn = $('#upload-btn');
    const dropZone = $('#drop-zone');
    const dsiConsole = $('#dsi-console');
    const topScreen = $('#top-screen');
    const bottomScreen = $('#bottom-screen');
    const touchIndicator = $('#touch-indicator');
    const powerLed = $('#power-led');
    const statusBadge = $('#status-badge');
    const statusText = $('#status-text');

    const btnPause = $('#btn-pause');
    const iconPause = $('#icon-pause');
    const iconPlay = $('#icon-play');
    const pauseLabel = $('#pause-label');
    const btnReset = $('#btn-reset');
    const btnMute = $('#btn-mute');
    const iconVolume = $('#icon-volume');
    const iconMuted = $('#icon-muted');
    const volumeSlider = $('#volume-slider');
    const volumeVal = $('#volume-val');
    const btnSaveState = $('#btn-save-state');
    const btnLoadState = $('#btn-load-state');
    const btnLoadRom = $('#btn-load-rom');

    const toast = $('#toast');
    const toastText = $('#toast-text');
    const libraryList = $('#library-list');

    // DSi decorative button elements
    const dpadUp = $('.dpad-up');
    const dpadDown = $('.dpad-down');
    const dpadLeft = $('.dpad-left');
    const dpadRight = $('.dpad-right');
    const faceA = $('.btn-a');
    const faceB = $('.btn-b');
    const faceX = $('.btn-x');
    const faceY = $('.btn-y');
    const sysStart = $('#btn-start-hw');
    const sysSelect = $('#btn-select-hw');

    let toastTimeout = null;
    let previousVolume = 0.8;

    // ─── Toast ───────────────────────────────────────────────────
    function showToast(msg, dur = 2000) {
        toastText.textContent = msg;
        toast.classList.remove('hidden');
        void toast.offsetWidth;
        toast.classList.add('visible');
        if (toastTimeout) clearTimeout(toastTimeout);
        toastTimeout = setTimeout(() => {
            toast.classList.remove('visible');
            setTimeout(() => toast.classList.add('hidden'), 300);
        }, dur);
    }

    // ─── Status ──────────────────────────────────────────────────
    function updateStatus(state, message) {
        statusBadge.className = 'status-badge status-' + state;
        statusText.textContent = message;

        // Power LED
        powerLed.className = 'power-led';
        if (state === 'running') powerLed.classList.add('on');
        else if (state === 'paused') powerLed.classList.add('paused');

        if (state === 'running' || state === 'error') showToast(message);
    }

    // ─── Tab Switching ───────────────────────────────────────────
    $$('.panel-tab').forEach(tab => {
        tab.addEventListener('click', () => {
            $$('.panel-tab').forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            const target = tab.dataset.tab;
            $$('.panel-content').forEach(c => c.classList.add('hidden'));
            $(`#tab-${target}`).classList.remove('hidden');
        });
    });

    // ─── Library Loading ─────────────────────────────────────────
    async function loadLibrary() {
        try {
            const resp = await fetch('library/index.json');
            if (!resp.ok) throw new Error('No library manifest');
            const items = await resp.json();
            const validItems = items.filter(item => item.file && item.file.length > 0);

            if (validItems.length === 0) {
                // Keep empty state
                return;
            }

            libraryList.innerHTML = '';
            validItems.forEach((item, idx) => {
                const el = document.createElement('div');
                el.className = 'library-item';
                el.innerHTML = `
                    <div class="library-item-icon">DS</div>
                    <div class="library-item-info">
                        <div class="library-item-name">${escHtml(item.name || item.file)}</div>
                        <div class="library-item-desc">${escHtml(item.description || item.file)}</div>
                    </div>
                    <div class="library-item-play">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M6 4L20 12L6 20V4Z"/></svg>
                    </div>
                `;
                el.addEventListener('click', () => loadLibraryRom(item));
                libraryList.appendChild(el);
            });
        } catch (e) {
            // No library — that's fine, keep empty state
            console.log('Library not available:', e.message);
        }
    }

    function escHtml(str) {
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }

    async function loadLibraryRom(item) {
        showToast('Loading ' + (item.name || item.file) + '…');
        try {
            const resp = await fetch('library/' + item.file);
            if (!resp.ok) throw new Error('ROM file not found');
            const blob = await resp.blob();
            const file = new File([blob], item.file, { type: 'application/octet-stream' });

            dsiConsole.classList.add('scale-2x', 'running');
            DSEmulator.loadROM(file).catch(err => {
                console.error('ROM load error:', err);
                showToast('Failed to load ROM', 3000);
                dsiConsole.classList.remove('running');
            });
        } catch (e) {
            showToast('Failed to load: ' + e.message, 3000);
        }
    }

    // ─── File Upload ─────────────────────────────────────────────
    function handleRomFile(file) {
        if (!file) return;
        if (!file.name.match(/\.(nds|bin)$/i)) {
            showToast('Please select a .nds ROM file', 3000);
            return;
        }
        dsiConsole.classList.add('running');
        DSEmulator.loadROM(file).catch(err => {
            console.error('ROM load error:', err);
            showToast('Failed to load ROM: ' + err.message, 4000);
            dsiConsole.classList.remove('running');
        });
    }

    uploadBtn.addEventListener('click', () => romInput.click());
    dropZone.addEventListener('click', () => romInput.click());

    romInput.addEventListener('change', (e) => {
        if (e.target.files.length > 0) handleRomFile(e.target.files[0]);
    });

    dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropZone.classList.add('drag-over');
    });
    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
    dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropZone.classList.remove('drag-over');
        if (e.dataTransfer.files.length > 0) handleRomFile(e.dataTransfer.files[0]);
    });

    document.addEventListener('dragover', (e) => e.preventDefault());
    document.addEventListener('drop', (e) => e.preventDefault());

    // ─── Keyboard Input ──────────────────────────────────────────
    const keyMap = {
        'ArrowRight': DSEmulator.KEY.RIGHT,
        'ArrowLeft': DSEmulator.KEY.LEFT,
        'ArrowDown': DSEmulator.KEY.DOWN,
        'ArrowUp': DSEmulator.KEY.UP,
        'ShiftLeft': DSEmulator.KEY.SELECT,
        'ShiftRight': DSEmulator.KEY.SELECT,
        'Enter': DSEmulator.KEY.START,
        'KeyZ': DSEmulator.KEY.A,
        'KeyX': DSEmulator.KEY.B,
        'KeyA': DSEmulator.KEY.Y,
        'KeyS': DSEmulator.KEY.X,
        'KeyQ': DSEmulator.KEY.L,
        'KeyW': DSEmulator.KEY.R,
        'Backspace': DSEmulator.KEY.LID
    };

    // Map keys to DSi decorative button elements
    const keyToButton = {
        'ArrowUp': dpadUp, 'ArrowDown': dpadDown,
        'ArrowLeft': dpadLeft, 'ArrowRight': dpadRight,
        'KeyZ': faceA, 'KeyX': faceB,
        'KeyA': faceY, 'KeyS': faceX,
        'Enter': sysStart, 'ShiftLeft': sysSelect, 'ShiftRight': sysSelect
    };

    document.addEventListener('keydown', (e) => {
        if (!DSEmulator.isGameLoaded) return;

        const dsKey = keyMap[e.code];
        if (dsKey !== undefined) {
            e.preventDefault();
            DSEmulator.setKey(dsKey, true);
            // Highlight DSi button
            const btn = keyToButton[e.code];
            if (btn) btn.classList.add('pressed');
            return;
        }

        switch (e.code) {
            case 'KeyP': e.preventDefault(); togglePause(); break;
            case 'F5': e.preventDefault(); DSEmulator.saveState(0); break;
            case 'F8': e.preventDefault(); DSEmulator.loadState(0); break;
            case 'KeyM': e.preventDefault(); toggleMute(); break;
        }
    });

    document.addEventListener('keyup', (e) => {
        if (!DSEmulator.isGameLoaded) return;
        const dsKey = keyMap[e.code];
        if (dsKey !== undefined) {
            e.preventDefault();
            DSEmulator.setKey(dsKey, false);
            const btn = keyToButton[e.code];
            if (btn) btn.classList.remove('pressed');
        }
    });

    // ─── Mouse/Touch Input ───────────────────────────────────────
    let isMouseDown = false;

    function getCanvasCoords(canvas, clientX, clientY) {
        const rect = canvas.getBoundingClientRect();
        return {
            x: Math.floor(((clientX - rect.left) / rect.width) * 256),
            y: Math.floor(((clientY - rect.top) / rect.height) * 192)
        };
    }

    function updateTouch(canvas, clientX, clientY, visible) {
        if (!visible) {
            touchIndicator.classList.remove('active');
            return;
        }
        const rect = canvas.getBoundingClientRect();
        touchIndicator.style.left = (clientX - rect.left + 3) + 'px';
        touchIndicator.style.top = (clientY - rect.top + 3) + 'px';
        touchIndicator.classList.add('active');
    }

    bottomScreen.addEventListener('mousedown', (e) => {
        if (!DSEmulator.isGameLoaded) return;
        e.preventDefault();
        isMouseDown = true;
        const c = getCanvasCoords(bottomScreen, e.clientX, e.clientY);
        DSEmulator.setTouch(true, c.x, c.y);
        updateTouch(bottomScreen, e.clientX, e.clientY, true);
    });

    document.addEventListener('mousemove', (e) => {
        if (!isMouseDown) return;
        const c = getCanvasCoords(bottomScreen, e.clientX, e.clientY);
        DSEmulator.setTouch(true, c.x, c.y);
        updateTouch(bottomScreen, e.clientX, e.clientY, true);
    });

    document.addEventListener('mouseup', () => {
        if (isMouseDown) {
            isMouseDown = false;
            DSEmulator.setTouch(false, 0, 0);
            updateTouch(null, 0, 0, false);
        }
    });

    bottomScreen.addEventListener('touchstart', (e) => {
        if (!DSEmulator.isGameLoaded) return;
        e.preventDefault();
        const t = e.touches[0];
        const c = getCanvasCoords(bottomScreen, t.clientX, t.clientY);
        DSEmulator.setTouch(true, c.x, c.y);
    }, { passive: false });

    bottomScreen.addEventListener('touchmove', (e) => {
        if (!DSEmulator.isGameLoaded) return;
        e.preventDefault();
        const t = e.touches[0];
        const c = getCanvasCoords(bottomScreen, t.clientX, t.clientY);
        DSEmulator.setTouch(true, c.x, c.y);
    }, { passive: false });

    bottomScreen.addEventListener('touchend', (e) => { e.preventDefault(); DSEmulator.setTouch(false, 0, 0); }, { passive: false });
    bottomScreen.addEventListener('touchcancel', (e) => { e.preventDefault(); DSEmulator.setTouch(false, 0, 0); }, { passive: false });

    // ─── Control Bar ─────────────────────────────────────────────
    function togglePause() {
        DSEmulator.togglePause();
        if (DSEmulator.isRunning) {
            iconPause.classList.remove('hidden');
            iconPlay.classList.add('hidden');
            pauseLabel.textContent = 'Pause';
            dsiConsole.classList.add('running');
        } else {
            iconPause.classList.add('hidden');
            iconPlay.classList.remove('hidden');
            pauseLabel.textContent = 'Resume';
            dsiConsole.classList.remove('running');
        }
    }

    btnPause.addEventListener('click', togglePause);
    btnReset.addEventListener('click', () => { DSEmulator.reset(); showToast('Emulator reset'); });

    function toggleMute() {
        const v = DSEmulator.getVolume();
        if (v > 0) {
            previousVolume = v;
            DSEmulator.setVolume(0);
            volumeSlider.value = 0;
            volumeVal.textContent = '0%';
            iconVolume.classList.add('hidden');
            iconMuted.classList.remove('hidden');
        } else {
            DSEmulator.setVolume(previousVolume);
            volumeSlider.value = previousVolume * 100;
            volumeVal.textContent = Math.round(previousVolume * 100) + '%';
            iconVolume.classList.remove('hidden');
            iconMuted.classList.add('hidden');
        }
    }

    btnMute.addEventListener('click', toggleMute);

    volumeSlider.addEventListener('input', (e) => {
        const vol = parseInt(e.target.value) / 100;
        DSEmulator.setVolume(vol);
        volumeVal.textContent = e.target.value + '%';
        if (vol > 0) { iconVolume.classList.remove('hidden'); iconMuted.classList.add('hidden'); }
        else { iconVolume.classList.add('hidden'); iconMuted.classList.remove('hidden'); }
    });

    btnSaveState.addEventListener('click', () => DSEmulator.saveState(0));
    btnLoadState.addEventListener('click', () => DSEmulator.loadState(0));
    btnLoadRom.addEventListener('click', () => romInput.click());

    // Scale buttons
    $$('.scale-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            $$('.scale-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            const s = btn.dataset.scale;
            dsiConsole.className = dsiConsole.className.replace(/scale-\dx/g, '');
            dsiConsole.classList.add('scale-' + s + 'x');
            if (DSEmulator.isRunning) dsiConsole.classList.add('running');
        });
    });

    // ─── Initialize ──────────────────────────────────────────────
    async function init() {
        // Default scale
        dsiConsole.classList.add('scale-2x');

        try {
            await DSEmulator.init(topScreen, bottomScreen, {
                onStatusChange: (state, msg) => {
                    updateStatus(state, msg);
                    if (state === 'ready') {
                        loadingOverlay.classList.add('fade-out');
                        setTimeout(() => loadingOverlay.style.display = 'none', 500);
                    }
                },
                onFrameRendered: () => {}
            });
        } catch (err) {
            loadingText.textContent = 'Failed to load emulator. Check console.';
            console.error(err);
        }

        // Load ROM library
        loadLibrary();
    }

    init();
})();
