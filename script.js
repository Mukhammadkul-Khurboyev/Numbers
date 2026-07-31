/* =========================================================
   Mystic Square — Game Logic
   - Centralized ThemeManager (single source of truth)
   - Solvable shuffle (reverse-move guarantee)
   - Click + keyboard + drag to move
   - Timer, move counter, best scores (localStorage)
   - Image upload support
   ========================================================= */

(() => {
  'use strict';

  /* =======================================================
     THEME MANAGER — single source of truth for all theming
     Handles: mode (light/dark), palette, persistence, icon
     ======================================================= */
  const ThemeManager = (() => {
    const STORAGE_THEME  = 'mystic_theme';
    const STORAGE_PALETTE = 'mystic_palette';
    const VALID_THEMES   = ['light', 'dark'];
    const VALID_PALETTES = ['aurora', 'sunset', 'ocean', 'mono'];

    const root = document.documentElement;
    const toggleBtn = document.getElementById('themeToggle');
    const metaThemeColor = document.querySelector('meta[name="theme-color"]');

    // Current state (initialized from DOM attributes set by blocking script)
    let currentTheme  = root.getAttribute('data-theme')  || 'dark';
    let currentPalette = root.getAttribute('data-palette') || 'aurora';

    const isValidTheme   = (t) => VALID_THEMES.includes(t);
    const isValidPalette = (p) => VALID_PALETTES.includes(p);

    const safeSet = (key, value) => {
      try { localStorage.setItem(key, value); } catch (e) { /* quota / private mode */ }
    };

    const apply = () => {
      root.setAttribute('data-theme', currentTheme);
      root.setAttribute('data-palette', currentPalette);

      // Keep meta theme-color aligned with mode (for mobile browser chrome)
      if (metaThemeColor) {
        metaThemeColor.setAttribute('content', currentTheme === 'light' ? '#f5f6fa' : '#0b0b1f');
      }

      // Update aria-label to describe the action, not the state
      if (toggleBtn) {
        toggleBtn.setAttribute(
          'aria-label',
          currentTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
        );
      }

      // Persist
      safeSet(STORAGE_THEME, currentTheme);
      safeSet(STORAGE_PALETTE, currentPalette);
    };

    const setTheme = (theme) => {
      if (!isValidTheme(theme)) return;
      currentTheme = theme;
      apply();
    };

    const setPalette = (palette) => {
      if (!isValidPalette(palette)) return;
      currentPalette = palette;
      apply();
    };

    const toggle = () => {
      setTheme(currentTheme === 'dark' ? 'light' : 'dark');
    };

    const init = () => {
      // Validate stored values (in case of tampering / stale data)
      const storedTheme   = localStorage.getItem(STORAGE_THEME);
      const storedPalette = localStorage.getItem(STORAGE_PALETTE);

      if (isValidTheme(storedTheme))   currentTheme   = storedTheme;
      if (isValidPalette(storedPalette)) currentPalette = storedPalette;

      apply();

      // Wire toggle button — THE ONLY PLACE that handles Day/Night
      if (toggleBtn) {
        toggleBtn.addEventListener('click', toggle);
      }
    };

    return { init, setTheme, setPalette, toggle, getTheme: () => currentTheme, getPalette: () => currentPalette };
  })();

  /* =======================================================
     GAME STATE
     ======================================================= */
  const state = {
    size: 3,
    tiles: [],
    emptyIndex: 0,
    moves: 0,
    seconds: 0,
    timerId: null,
    running: false,
    solved: false,
    image: null,
  };

  /* =======================================================
     DOM REFERENCES
     ======================================================= */
  const $ = (id) => document.getElementById(id);
  const board     = $('board');
  const movesEl   = $('moves');
  const timeEl    = $('time');
  const bestEl    = $('best');
  const winModal  = $('winModal');
  const winMoves  = $('winMoves');
  const winTime   = $('winTime');

  /* =======================================================
     UTILITIES
     ======================================================= */
  const fmtTime = (s) => {
    const m = Math.floor(s / 60).toString().padStart(2, '0');
    const r = (s % 60).toString().padStart(2, '0');
    return `${m}:${r}`;
  };

  const bestKey = (size) => `mystic_best_${size}`;
  const loadBest = () => {
    try {
      const v = localStorage.getItem(bestKey(state.size));
      return v ? JSON.parse(v) : null;
    } catch (e) { return null; }
  };
  const saveBest = (moves, seconds) => {
    const cur = loadBest();
    if (!cur || moves < cur.moves || (moves === cur.moves && seconds < cur.seconds)) {
      try { localStorage.setItem(bestKey(state.size), JSON.stringify({ moves, seconds })); } catch (e) {}
    }
  };
  const renderBest = () => {
    const b = loadBest();
    bestEl.textContent = b ? `${b.moves} / ${fmtTime(b.seconds)}` : '—';
  };

  /* =======================================================
     BOARD INIT & RENDER
     ======================================================= */
  const initBoard = () => {
    const n = state.size;
    state.tiles = Array.from({ length: n * n }, (_, i) => (i + 1) % (n * n));
    state.emptyIndex = n * n - 1;
    state.moves = 0;
    state.seconds = 0;
    state.solved = false;
    stopTimer();
    updateStats();
    renderBest();
    renderBoard();
  };

  const renderBoard = () => {
    board.innerHTML = '';
    const n = state.size;
    const boardRect = board.getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tile-gap')) || 6;
    const inner = boardRect.width - gap * 2;
    const tileSize = (inner - gap * (n - 1)) / n;

    state.tiles.forEach((val, idx) => {
      if (val === 0) return;
      const row = Math.floor(idx / n);
      const col = idx % n;
      const tile = document.createElement('div');
      tile.className = 'tile';
      tile.dataset.value = val;
      tile.style.width  = `${tileSize}px`;
      tile.style.height = `${tileSize}px`;
      tile.style.transform = `translate(${col * (tileSize + gap)}px, ${row * (tileSize + gap)}px)`;

      if (state.image) {
        tile.classList.add('image-tile');
        const origIdx = val - 1;
        const origRow = Math.floor(origIdx / n);
        const origCol = origIdx % n;
        tile.style.backgroundImage = `url(${state.image})`;
        tile.style.backgroundSize = `${inner}px ${inner}px`;
        tile.style.backgroundPosition = `-${origCol * (tileSize + gap)}px -${origRow * (tileSize + gap)}px`;
        tile.dataset.num = val;
      } else {
        tile.textContent = val;
      }

      if (isAdjacent(idx, state.emptyIndex)) tile.classList.add('movable');
      tile.addEventListener('click', () => tryMove(idx));
      board.appendChild(tile);
    });
  };

  /* =======================================================
     MOVEMENT
     ======================================================= */
  const isAdjacent = (a, b) => {
    const n = state.size;
    const ra = Math.floor(a / n), ca = a % n;
    const rb = Math.floor(b / n), cb = b % n;
    return (ra === rb && Math.abs(ca - cb) === 1) || (ca === cb && Math.abs(ra - rb) === 1);
  };

  const tryMove = (idx) => {
    if (state.solved) return;
    if (!isAdjacent(idx, state.emptyIndex)) return;

    [state.tiles[idx], state.tiles[state.emptyIndex]] = [state.tiles[state.emptyIndex], state.tiles[idx]];
    state.emptyIndex = idx;
    state.moves += 1;

    if (!state.running) startTimer();

    updateStats();
    renderBoard();

    if (checkSolved()) onSolved();
  };

  const checkSolved = () => {
    const n = state.size;
    for (let i = 0; i < n * n - 1; i++) {
      if (state.tiles[i] !== i + 1) return false;
    }
    return state.tiles[n * n - 1] === 0;
  };

  const onSolved = () => {
    state.solved = true;
    state.running = false;
    stopTimer();
    saveBest(state.moves, state.seconds);
    renderBest();
    winMoves.textContent = state.moves;
    winTime.textContent  = fmtTime(state.seconds);
    winModal.hidden = false;
  };

  /* =======================================================
     TIMER
     ======================================================= */
  const startTimer = () => {
    if (state.timerId) return;
    state.running = true;
    state.timerId = setInterval(() => {
      state.seconds += 1;
      timeEl.textContent = fmtTime(state.seconds);
    }, 1000);
  };
  const stopTimer = () => {
    if (state.timerId) clearInterval(state.timerId);
    state.timerId = null;
    state.running = false;
  };

  const updateStats = () => {
    movesEl.textContent = state.moves;
    timeEl.textContent  = fmtTime(state.seconds);
  };

  /* =======================================================
     SOLVABLE SHUFFLE (reverse-moves from solved state)
     ======================================================= */
  const shuffle = (moves = 200) => {
    initBoard();
    const n = state.size;
    let last = -1;
    for (let i = 0; i < moves; i++) {
      const r = Math.floor(state.emptyIndex / n);
      const c = state.emptyIndex % n;
      const neighbors = [];
      if (r > 0)     neighbors.push(state.emptyIndex - n);
      if (r < n - 1) neighbors.push(state.emptyIndex + n);
      if (c > 0)     neighbors.push(state.emptyIndex - 1);
      if (c < n - 1) neighbors.push(state.emptyIndex + 1);
      const filtered = neighbors.filter(x => x !== last);
      const pick = filtered[Math.floor(Math.random() * filtered.length)];
      last = state.emptyIndex;
      [state.tiles[pick], state.tiles[state.emptyIndex]] = [state.tiles[state.emptyIndex], state.tiles[pick]];
      state.emptyIndex = pick;
    }
    state.moves = 0;
    state.seconds = 0;
    stopTimer();
    updateStats();
    renderBoard();
  };

  /* =======================================================
     IMAGE UPLOAD
     ======================================================= */
  const handleImage = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      state.image = e.target.result;
      shuffle();
    };
    reader.readAsDataURL(file);
  };

  /* =======================================================
     EVENT WIRING
     ======================================================= */

  // Size selector
  document.querySelectorAll('#sizeSelect .seg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#sizeSelect .seg-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.size = parseInt(btn.dataset.size, 10);
      state.image = null;
      shuffle();
    });
  });

  // Palette selector — delegates to ThemeManager (single source of truth)
  document.querySelectorAll('#themeSelect .seg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#themeSelect .seg-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      ThemeManager.setPalette(btn.dataset.palette);
    });
  });

  // Sync palette selector UI with ThemeManager on load (in case of restored state)
  const syncPaletteUI = () => {
    const current = ThemeManager.getPalette();
    document.querySelectorAll('#themeSelect .seg-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.palette === current);
    });
  };

  // Action buttons
  $('shuffleBtn').addEventListener('click', () => shuffle());
  $('resetBtn').addEventListener('click', () => { state.image = null; initBoard(); });
  $('previewBtn').addEventListener('click', () => {
    if (state.solved) return;
    const backup = [...state.tiles];
    const backupEmpty = state.emptyIndex;
    const n = state.size;
    state.tiles = Array.from({ length: n * n }, (_, i) => (i + 1) % (n * n));
    state.emptyIndex = n * n - 1;
    renderBoard();
    setTimeout(() => {
      state.tiles = backup;
      state.emptyIndex = backupEmpty;
      renderBoard();
    }, 900);
  });
  $('imageInput').addEventListener('change', (e) => handleImage(e.target.files[0]));

  // Modal
  $('winPlayAgain').addEventListener('click', () => { winModal.hidden = true; shuffle(); });
  $('winClose').addEventListener('click', () => { winModal.hidden = true; });

  // Keyboard
  document.addEventListener('keydown', (e) => {
    if (state.solved) return;
    const n = state.size;
    const er = Math.floor(state.emptyIndex / n);
    const ec = state.emptyIndex % n;
    let target = -1;
    switch (e.key) {
      case 'ArrowUp':    if (er < n - 1) target = state.emptyIndex + n; break;
      case 'ArrowDown':  if (er > 0)     target = state.emptyIndex - n; break;
      case 'ArrowLeft':  if (ec < n - 1) target = state.emptyIndex + 1; break;
      case 'ArrowRight': if (ec > 0)     target = state.emptyIndex - 1; break;
    }
    if (target >= 0) { e.preventDefault(); tryMove(target); }
  });

  // Resize
  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(renderBoard, 120);
  });

  /* =======================================================
     BOOT
     ======================================================= */
  ThemeManager.init();     // Restore + wire toggle (must be first)
  syncPaletteUI();         // Align palette selector with restored state
  shuffle();               // Start a fresh puzzle
})();