/* =========================================================
   Cush / WACK BASE — Beat Store
   Vanilla JS: loads beats.json, search/filter/sort, sticky player
   ========================================================= */
(() => {
  'use strict';

  const CONFIG = {
    dataUrl: 'beats.json',
    storeUrl: 'https://www.beatstars.com/cushprod',
    currency: 'USD',
    artist: 'Cush / WACK BASE'
  };

  const $ = (sel, root = document) => root.querySelector(sel);

  const els = {
    header: $('#siteHeader'),
    catalog: $('#catalog'),
    count: $('#count'),
    empty: $('#empty'),
    emptyReset: $('#emptyReset'),
    filters: $('#filters'),
    q: $('#q'),
    key: $('#key'),
    bpmMin: $('#bpmMin'),
    bpmMax: $('#bpmMax'),
    sort: $('#sort'),
    reset: $('#resetBtn'),
    player: $('#player'),
    pp: $('#pp'),
    seek: $('#seek'),
    pTitle: $('#pTitle'),
    pMeta: $('#pMeta'),
    pCur: $('#pCur'),
    pDur: $('#pDur'),
    pBuy: $('#pBuy'),
    toast: $('#toast'),
    year: $('#year')
  };

  const ICON_PLAY = '<svg class="i-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v16l13-8z" fill="currentColor"/></svg>';
  const ICON_PAUSE = '<svg class="i-pause" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z" fill="currentColor"/></svg>';

  const state = { beats: [], view: [], current: null, seeking: false };

  const audio = new Audio();
  audio.preload = 'metadata';

  const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: CONFIG.currency });

  /* ---------- helpers ---------- */
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));

  const fmtTime = (t) => {
    if (!Number.isFinite(t) || t < 0) t = 0;
    const m = Math.floor(t / 60);
    const s = Math.floor(t % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const initials = (title) => title.split(/\s+/).filter(Boolean).slice(0, 2)
    .map((w) => w[0]).join('').toUpperCase();

  const metaLine = (b) => [b.bpm ? `${b.bpm} BPM` : '', b.key].filter(Boolean).join(' · ');

  const debounce = (fn, ms) => {
    let t;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  };

  let toastTimer;
  function toast(msg) {
    els.toast.textContent = msg;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { els.toast.hidden = true; }, 3200);
  }

  function normalize(raw, i) {
    const b = {
      id: String(raw.id ?? `beat-${i}`),
      title: String(raw.title ?? 'Untitled'),
      bpm: Number(raw.bpm) || 0,
      key: String(raw.key ?? '').trim(),
      tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
      price: Number(raw.price) || 0,
      cover: raw.cover ? String(raw.cover) : '',
      audio: raw.audio ? String(raw.audio) : '',
      url: String(raw.beatstarsUrl || CONFIG.storeUrl),
      date: raw.date ? (Date.parse(raw.date) || 0) : 0,
      order: i
    };
    b.hay = [b.title, b.key, ...b.tags, b.bpm].join(' ').toLowerCase();
    return b;
  }

  /* ---------- data ---------- */
  async function load() {
    try {
      const res = await fetch(CONFIG.dataUrl, { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const list = Array.isArray(data) ? data : (data.beats || []);
      state.beats = list.map(normalize);
    } catch (err) {
      console.error('Could not load beats.json:', err);
      const fileHint = location.protocol === 'file:'
        ? '<p>Open this site through a local server (see setup instructions), not by double-clicking index.html.</p><code>python3 -m http.server 8000</code>'
        : '<p>Check that beats.json exists next to index.html and is valid JSON.</p>';
      els.catalog.innerHTML = `<li class="load-error"><p>Couldn't load beats.</p>${fileHint}</li>`;
      els.count.textContent = '0 beats';
      return;
    }
    populateKeys();
    applyFilters();
  }

  function populateKeys() {
    const keys = [...new Set(state.beats.map((b) => b.key).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b));
    els.key.insertAdjacentHTML('beforeend',
      keys.map((k) => `<option value="${esc(k)}">${esc(k)}</option>`).join(''));
  }

  /* ---------- filter + sort ---------- */
  const SORTERS = {
    newest: (a, b) => (b.date - a.date) || (a.order - b.order),
    'bpm-asc': (a, b) => a.bpm - b.bpm,
    'bpm-desc': (a, b) => b.bpm - a.bpm,
    'price-asc': (a, b) => a.price - b.price,
    title: (a, b) => a.title.localeCompare(b.title)
  };

  function applyFilters() {
    const terms = els.q.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const key = els.key.value;
    let min = parseInt(els.bpmMin.value, 10);
    let max = parseInt(els.bpmMax.value, 10);
    if (Number.isNaN(min)) min = 0;
    if (Number.isNaN(max)) max = Infinity;
    if (min > max) [min, max] = [max, min];

    state.view = state.beats
      .filter((b) => (!key || b.key === key)
        && b.bpm >= min && b.bpm <= max
        && terms.every((t) => b.hay.includes(t)))
      .sort(SORTERS[els.sort.value] || SORTERS.newest);

    render();
  }

  function resetFilters() {
    els.filters.reset();
    applyFilters();
  }

  /* ---------- render ---------- */
  const placeholderHTML = (title) =>
    `<span class="cover-ph" aria-hidden="true"><span>${esc(initials(title))}</span></span>`;

  function beatRow(b) {
    const cover = b.cover
      ? `<img src="${esc(b.cover)}" alt="" width="72" height="72" loading="lazy" decoding="async">`
      : placeholderHTML(b.title);
    const tags = b.tags.map((t) =>
      `<li><button type="button" class="tag" data-tag="${esc(t)}">${esc(t)}</button></li>`).join('');

    return `<li class="beat" data-id="${esc(b.id)}">
      <button class="beat-play" type="button" data-action="play" aria-label="Play ${esc(b.title)}">
        ${cover}
        <span class="play-ico">${ICON_PLAY}${ICON_PAUSE}</span>
      </button>
      <div class="beat-info">
        <h3 class="beat-title">${esc(b.title)}</h3>
        <p class="beat-meta">${esc(metaLine(b))}</p>
        <ul class="tags" aria-label="Tags">${tags}</ul>
      </div>
      <span class="beat-bpm">${b.bpm || '—'}</span>
      <span class="beat-key">${esc(b.key) || '—'}</span>
      <div class="beat-buy">
        <span class="price">${money.format(b.price)}</span>
        <a class="btn btn-solid btn-sm" href="${esc(b.url)}" target="_blank" rel="noopener"
           aria-label="Buy license for ${esc(b.title)} on BeatStars">Buy license</a>
      </div>
    </li>`;
  }

  function render() {
    const total = state.beats.length;
    const n = state.view.length;
    els.count.textContent = n === total ? `${total} beats` : `${n} / ${total} beats`;
    els.empty.hidden = n > 0;
    els.catalog.innerHTML = state.view.map(beatRow).join('');

    // Missing / broken cover art -> minimalist placeholder
    els.catalog.querySelectorAll('.beat-play img').forEach((img) => {
      img.addEventListener('error', () => {
        const title = img.closest('.beat').querySelector('.beat-title').textContent;
        img.insertAdjacentHTML('afterend', placeholderHTML(title));
        img.remove();
      }, { once: true });
    });

    syncUI();
  }

  /* ---------- playback ---------- */
  const isPlaying = () => !audio.paused && !audio.ended;

  function playBeat(id) {
    const b = state.beats.find((x) => x.id === id);
    if (!b) return;

    if (state.current && state.current.id === id) {
      togglePlay();
      return;
    }

    state.current = b;
    els.pTitle.textContent = b.title;
    els.pMeta.textContent = metaLine(b);
    els.pBuy.href = b.url;
    els.pBuy.setAttribute('aria-label', `Get ${b.title} on BeatStars`);
    els.pCur.textContent = '0:00';
    els.pDur.textContent = '0:00';
    setProgress(0);
    showPlayer();
    updateMediaSession(b);

    if (!b.audio) {
      audio.removeAttribute('src');
      audio.load();
      toast('Preview coming soon for this beat.');
      syncUI();
      return;
    }

    audio.src = b.audio;
    safePlay();
    syncUI();
  }

  function safePlay() {
    if (!state.current || !audio.getAttribute('src')) return;
    const p = audio.play();
    if (p && typeof p.catch === 'function') {
      p.catch((err) => {
        if (err.name === 'NotAllowedError') toast('Tap play to start the preview.');
        // NotSupportedError / missing files are reported by the 'error' event.
        syncUI();
      });
    }
  }

  function togglePlay() {
    if (!state.current) return;
    if (isPlaying()) audio.pause();
    else safePlay();
  }

  function playAdjacent(step) {
    if (!state.current || !state.view.length) return;
    const i = state.view.findIndex((b) => b.id === state.current.id);
    const next = state.view[i + step];
    if (next) playBeat(next.id);
  }

  function setProgress(pct) {
    els.seek.style.setProperty('--p', `${pct}%`);
    if (!state.seeking) els.seek.value = Math.round(pct * 10);
  }

  function showPlayer() {
    if (!els.player.hidden && els.player.classList.contains('is-visible')) return;
    els.player.hidden = false;
    requestAnimationFrame(() => {
      els.player.classList.add('is-visible');
      document.body.classList.add('has-player');
      measure();
    });
  }

  function syncUI() {
    const playing = isPlaying();
    const id = state.current && state.current.id;

    els.catalog.querySelectorAll('.beat').forEach((li) => {
      const cur = li.dataset.id === id;
      li.classList.toggle('is-current', cur);
      li.classList.toggle('is-playing', cur && playing);
      const btn = li.querySelector('.beat-play');
      const title = li.querySelector('.beat-title').textContent;
      btn.setAttribute('aria-label', `${cur && playing ? 'Pause' : 'Play'} ${title}`);
      btn.setAttribute('aria-pressed', String(cur && playing));
    });

    els.player.classList.toggle('is-playing', playing);
    els.pp.setAttribute('aria-label', playing ? 'Pause' : 'Play');

    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
    }
  }

  function updateMediaSession(b) {
    if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
    const artwork = b.cover ? [{ src: new URL(b.cover, location.href).href, sizes: '512x512' }] : [];
    navigator.mediaSession.metadata = new MediaMetadata({
      title: b.title,
      artist: CONFIG.artist,
      album: metaLine(b),
      artwork
    });
  }

  function initMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const set = (action, fn) => {
      try { navigator.mediaSession.setActionHandler(action, fn); } catch (_) { /* unsupported */ }
    };
    set('play', safePlay);
    set('pause', () => audio.pause());
    set('nexttrack', () => playAdjacent(1));
    set('previoustrack', () => playAdjacent(-1));
    set('seekto', (d) => { if (Number.isFinite(d.seekTime)) audio.currentTime = d.seekTime; });
  }

  /* ---------- layout measurements ---------- */
  function measure() {
    const root = document.documentElement.style;
    root.setProperty('--header-h', `${els.header.offsetHeight}px`);
    if (!els.player.hidden) root.setProperty('--player-h', `${els.player.offsetHeight}px`);
  }

  /* ---------- events ---------- */
  function bind() {
    // Catalog: play buttons + tag chips (event delegation)
    els.catalog.addEventListener('click', (e) => {
      const playBtn = e.target.closest('[data-action="play"]');
      if (playBtn) {
        playBeat(playBtn.closest('.beat').dataset.id);
        return;
      }
      const tag = e.target.closest('.tag');
      if (tag) {
        els.q.value = tag.dataset.tag;
        applyFilters();
        els.filters.scrollIntoView({ block: 'start' });
      }
    });

    // Filters
    els.q.addEventListener('input', debounce(applyFilters, 120));
    els.bpmMin.addEventListener('input', debounce(applyFilters, 200));
    els.bpmMax.addEventListener('input', debounce(applyFilters, 200));
    els.key.addEventListener('change', applyFilters);
    els.sort.addEventListener('change', applyFilters);
    els.reset.addEventListener('click', resetFilters);
    els.emptyReset.addEventListener('click', resetFilters);

    // Player controls
    els.pp.addEventListener('click', togglePlay);

    els.seek.addEventListener('input', () => {
      state.seeking = true;
      const pct = els.seek.value / 10;
      els.seek.style.setProperty('--p', `${pct}%`);
      if (Number.isFinite(audio.duration)) {
        els.pCur.textContent = fmtTime(audio.duration * pct / 100);
      }
    });
    els.seek.addEventListener('change', () => {
      if (Number.isFinite(audio.duration)) {
        audio.currentTime = audio.duration * (els.seek.value / 1000);
      }
      state.seeking = false;
    });

    // Audio element
    audio.addEventListener('play', syncUI);
    audio.addEventListener('pause', syncUI);
    audio.addEventListener('waiting', () => els.player.classList.add('is-loading'));
    audio.addEventListener('playing', () => { els.player.classList.remove('is-loading'); syncUI(); });
    audio.addEventListener('loadedmetadata', () => { els.pDur.textContent = fmtTime(audio.duration); });
    audio.addEventListener('durationchange', () => { els.pDur.textContent = fmtTime(audio.duration); });
    audio.addEventListener('timeupdate', () => {
      if (state.seeking) return;
      const d = audio.duration;
      els.pCur.textContent = fmtTime(audio.currentTime);
      setProgress(Number.isFinite(d) && d > 0 ? (audio.currentTime / d) * 100 : 0);
    });
    audio.addEventListener('ended', () => {
      syncUI();
      playAdjacent(1); // auto-advance through the current (filtered) list
    });
    audio.addEventListener('error', () => {
      if (!audio.getAttribute('src')) return;
      els.player.classList.remove('is-loading');
      console.warn('Audio failed to load:', audio.getAttribute('src'));
      toast('Preview unavailable for this beat.');
      syncUI();
    });

    // Keyboard: Space = play/pause, ←/→ = seek 5s (when not typing)
    document.addEventListener('keydown', (e) => {
      if (!state.current) return;
      const t = e.target;
      if (t.closest('input, select, textarea, button, a, [contenteditable="true"]')) return;
      if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
      else if (e.code === 'ArrowRight' && Number.isFinite(audio.duration)) {
        audio.currentTime = Math.min(audio.duration, audio.currentTime + 5);
      } else if (e.code === 'ArrowLeft') {
        audio.currentTime = Math.max(0, audio.currentTime - 5);
      }
    });

    window.addEventListener('resize', debounce(measure, 100));
  }

  /* ---------- init ---------- */
  els.year.textContent = new Date().getFullYear();
  bind();
  initMediaSession();
  measure();
  load();
})();
