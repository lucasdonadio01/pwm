/* PRB — store (shared via Supabase, with localStorage as offline cache)
 *
 * Per-book/per-user verdicts (rating, review, liked, tier) live in the `reviews` table.
 * Shared app-wide settings (priority `order`, user-added items…) live in the `settings` table.
 * Rows with app='shared' are the ONE account store both PWM and PRB read (single login for both).
 * When PRB.supabase = { url, key, app } is set, everything syncs across devices; otherwise localStorage only.
 * Reads are synchronous against an in-memory cache; call init() once at boot (awaited).
 */
window.PRB = window.PRB || {};

PRB.config = {
  activeUserKey: 'app.activeUser',   // shared by PWM + PRB (same origin) — one account for both
  legacyUserKey: 'prb.activeUser',
  stateKey: 'prb.state.v1',
  settingsKey: 'prb.settings.v1',
  sharedKey: 'app.shared.v1',
};

PRB.store = (function () {
  const sb = () => PRB.supabase || null;
  const SHARED_APP = 'shared';
  let state = {};
  let settings = {};
  let shared = {};
  const listeners = new Set();
  const notify = () => listeners.forEach((f) => f());
  // Fired ONLY when the change came from somebody else (realtime/poll/refresh), never for our own
  // writes — the UI uses it to redraw without fighting whatever the user is doing right now.
  const remoteListeners = new Set();
  const notifyRemote = () => remoteListeners.forEach((f) => f());

  /* ---- localStorage mirror ---- */
  function loadLocal() {
    try { state = JSON.parse(localStorage.getItem(PRB.config.stateKey)) || {}; } catch { state = {}; }
    try { settings = JSON.parse(localStorage.getItem(PRB.config.settingsKey)) || {}; } catch { settings = {}; }
    try { shared = JSON.parse(localStorage.getItem(PRB.config.sharedKey)) || {}; } catch { shared = {}; }
    // migrate legacy order key
    if (!settings.order) { try { const o = JSON.parse(localStorage.getItem('prb.order.v1')); if (Array.isArray(o)) settings.order = o; } catch {} }
    // migrate the per-app active user to the shared key
    try {
      if (!localStorage.getItem(PRB.config.activeUserKey)) {
        const old = localStorage.getItem(PRB.config.legacyUserKey) || localStorage.getItem('wm.activeUser');
        if (old) localStorage.setItem(PRB.config.activeUserKey, old);
      }
    } catch {}
  }
  function saveLocal() {
    try {
      localStorage.setItem(PRB.config.stateKey, JSON.stringify(state));
      localStorage.setItem(PRB.config.settingsKey, JSON.stringify(settings));
      localStorage.setItem(PRB.config.sharedKey, JSON.stringify(shared));
    } catch {}
  }

  /* ---- Supabase REST ---- */
  async function sbFetch(path, opts = {}) {
    const c = sb();
    return fetch(`${c.url}/rest/v1/${path}`, { ...opts, headers: { apikey: c.key, Authorization: `Bearer ${c.key}`, 'Content-Type': 'application/json', ...(opts.headers || {}) } });
  }
  async function fetchCloud() {
    const c = sb();
    // Las fotos de reseña y las portadas propias son pesadas: quedan afuera y se piden aparte.
    const [res, res2, res3] = await Promise.all([
      sbFetch(`reviews?app=eq.${c.app}&select=film_id,user_id,rating,review,liked,tier,updated_at`),
      sbFetch(`settings?app=eq.${c.app}&select=key,value&key=not.like.${PIX_PREFIX}*&key=not.like.${COVER_PREFIX}*`),
      sbFetch(`settings?app=eq.${c.app}&select=key&key=like.${PIX_PREFIX}*`),
    ]);
    // Si falla cualquiera de las dos hay que cortar acá: seguir como si estuviera vacío borraría
    // lo local, y el próximo guardado pisaría la nube con casi nada.
    if (!res.ok || !res2.ok) throw new Error(`sb reviews ${res.status} · settings ${res2.status}`);
    const next = {};
    (await res.json()).forEach((r) => { (next[r.film_id] = next[r.film_id] || {})[r.user_id] = { rating: typeof r.rating === 'number' ? r.rating : null, review: r.review || '', liked: !!r.liked, tier: r.tier || null, updatedAt: r.updated_at }; });
    const nextSettings = {};
    (await res2.json()).forEach((r) => (nextSettings[r.key] = r.value));
    return { state: next, settings: nextSettings, pics: res3.ok ? new Set((await res3.json()).map((r) => r.key)) : null };
  }
  async function pull() {
    let cloud = await fetchCloud();
    if (joinPending()) cloud = await joinDevice(cloud);   // si no se pudo unir, corta acá y lo local queda intacto
    state = cloud.state; settings = cloud.settings;
    if (cloud.pics) { pixIndex = cloud.pics; pixReady = true; pixCache.clear(); }
    await pullShared();
    saveLocal();
    loadOwnCovers();
  }

  /* ---- unión única con la nube (ver join.js) ----
   * Leer de la nube REEMPLAZA lo local, y cada dispositivo tiene meses de cosas que nunca subieron.
   * La primera vez se sube lo que falta, se vuelve a leer para confirmar que llegó y recién ahí se
   * marca como unido. Mientras no esté unido, nada sale por el camino normal (`canPush`): un
   * dispositivo con datos a medias pisaría los de los demás. Lo que escribas en ese rato entra en la unión. */
  const JOINED_KEY = 'prb.unido.v1';
  const BACKUP_KEY = 'prb.antes-de-unir.v1';   // copia de lo que había en este dispositivo, por las dudas
  let joinedHere = false, joinedCount = 0;
  function joinPending() {
    if (joinedHere) return false;
    try { return !localStorage.getItem(JOINED_KEY); } catch { return false; }
  }
  const canPush = () => !!sb() && !joinPending();
  async function upsert(table, rows) {
    if (!rows.length) return;
    const r = await sbFetch(table, { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify(rows) });
    if (!r.ok) throw new Error(`sb ${table} ${r.status}`);
  }
  async function joinDevice(cloud) {
    const app = sb().app;
    try {
      if (!localStorage.getItem(BACKUP_KEY) && (Object.keys(state).length || Object.keys(settings).length)) {
        localStorage.setItem(BACKUP_KEY, JSON.stringify({ at: new Date().toISOString(), state, settings }));
      }
    } catch {}
    for (let round = 0; round < 4; round++) {
      const r = await sbFetch(`settings?app=eq.${SHARED_APP}&key=eq.accounts&select=value`);
      const accounts = r.ok ? ((await r.json())[0] || {}).value : null;
      // Siempre hay reseñas y cuentas: si algo vuelve vacío, es una falla y no hay que unir contra eso.
      if (!accounts || !Object.keys(accounts).length || !Object.keys(cloud.state).length) throw new Error('la nube respondió vacía');
      let me = null; try { me = localStorage.getItem(PRB.config.activeUserKey); } catch {}
      const out = PRB.join.missing({ state, settings, accounts: shared.accounts }, { ...cloud, accounts }, me);
      if (!out.total) {
        joinedHere = true;
        try { localStorage.setItem(JOINED_KEY, new Date().toISOString()); } catch {}
        return cloud;
      }
      const now = new Date().toISOString();
      // Cada reseña conserva su fecha, para que "Últimas reseñas" no se desordene.
      await upsert('reviews', out.rows.map((e) => ({ app, film_id: e.book, user_id: e.uid, rating: e.rating, review: e.review || '', liked: !!e.liked, tier: e.tier || null, updated_at: e.updatedAt || now })));
      const blobs = Object.entries(out.settings).map(([key, value]) => ({ app, key, value, updated_at: now }));
      if (out.accounts) blobs.push({ app: SHARED_APP, key: 'accounts', value: out.accounts, updated_at: now });
      await upsert('settings', blobs);
      joinedCount = Math.max(joinedCount, out.total);
      // Si otro dispositivo se está uniendo en este mismo momento, que termine antes de controlar.
      await new Promise((ok) => setTimeout(ok, 1500));
      cloud = await fetchCloud();
    }
    throw new Error('todavía no se pudo confirmar la unión; se reintenta solo');
  }
  async function pullShared() {
    if (!sb()) return;
    try {
      const r = await sbFetch(`settings?app=eq.${SHARED_APP}&select=key,value`);
      if (!r.ok) return;
      const next = {};
      (await r.json()).forEach((x) => (next[x.key] = x.value));
      shared = next;
    } catch {}
  }
  /* ---- fotos de reseña (lazy) ----
   * Una fila de `settings` por reseña: key `reviewpix:<bookId>:<userId>`, value = array de imágenes.
   * Quedan afuera del pull general (pesan) y NO se guardan en localStorage (reventarían la cuota):
   * al abrir una reseña se piden a Supabase y se cachean en memoria mientras dure la pestaña. */
  const PIX_PREFIX = 'reviewpix:';
  /* ---- portadas ----
   * Qué portada tiene cada libro vive en el blob `covers`: { bookId: { src, by, at } }. `src` es un
   * link o 'own' (foto subida). Las fotos van cada una en su fila `coverimg:<bookId>`, se bajan una
   * vez por visita y tampoco van a localStorage. */
  const COVER_PREFIX = 'coverimg:';
  const ownCovers = new Map();   // bookId → { at, url }
  function toObjectURL(dataUrl) {
    const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(String(dataUrl || ''));
    if (!m) return null;
    try { return URL.createObjectURL(new Blob([Uint8Array.from(atob(m[2]), (ch) => ch.charCodeAt(0))], { type: m[1] })); } catch { return null; }
  }
  async function loadOwnCovers() {
    const all = settings.covers || {};
    const need = Object.keys(all).filter((id) => all[id] && all[id].src === 'own' && (ownCovers.get(id) || {}).at !== all[id].at);
    if (!need.length || !sb()) return;
    try {
      const keys = need.map((id) => `"${COVER_PREFIX}${id}"`).join(',');
      const r = await sbFetch(`settings?app=eq.${sb().app}&key=in.(${encodeURIComponent(keys)})&select=key,value`);
      if (!r.ok) return;
      (await r.json()).forEach((row) => {
        const id = row.key.slice(COVER_PREFIX.length), url = toObjectURL(row.value);
        if (url && all[id]) ownCovers.set(id, { at: all[id].at, url });
      });
      notify(); notifyRemote();
    } catch {}
  }
  const pixCache = new Map();
  let pixIndex = new Set();
  let pixReady = false;
  const pixKey = (bookId, userId) => `${PIX_PREFIX}${bookId}:${userId}`;

  function pushEntry(filmId, userId) {
    if (!canPush()) return;
    const e = entry(filmId, userId);
    sbFetch('reviews', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ app: sb().app, film_id: filmId, user_id: userId, rating: e.rating, review: e.review || '', liked: !!e.liked, tier: e.tier || null, updated_at: new Date().toISOString() }) }).catch(() => {});
  }
  function pushSetting(key) {
    if (!canPush()) return;
    sbFetch('settings', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ app: sb().app, key, value: settings[key] === undefined ? null : settings[key], updated_at: new Date().toISOString() }) }).catch(() => {});
  }
  function pushShared(key) {
    if (!canPush()) return;
    sbFetch('settings', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ app: SHARED_APP, key, value: shared[key] === undefined ? null : shared[key], updated_at: new Date().toISOString() }) }).catch(() => {});
  }

  /* ---- live sync: Supabase Realtime over websocket, polling as the safety net ---- */
  let live = null;
  function startLive() {
    if (live || !sb()) return;
    live = { ws: null, hb: null, poll: null, tries: 0, joined: false, ref: 0, closed: false };
    connect();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') softRefresh(); });
  }
  let refreshing = false;
  async function softRefresh() {
    if (refreshing) return;
    refreshing = true;
    try { await pull(); notify(); notifyRemote(); } catch {} finally { refreshing = false; }
  }
  function startPolling() {
    if (!live || live.poll) return;
    live.poll = setInterval(() => { if (document.visibilityState === 'visible') softRefresh(); }, 20000);
  }
  function stopPolling() { if (live && live.poll) { clearInterval(live.poll); live.poll = null; } }
  function connect() {
    const c = sb();
    let ws;
    try { ws = new WebSocket(`${c.url.replace(/^http/, 'ws')}/realtime/v1/websocket?apikey=${encodeURIComponent(c.key)}&vsn=1.0.0`); }
    catch { startPolling(); return; }
    live.ws = ws;
    const send = (topic, event, payload) => { try { ws.send(JSON.stringify({ topic, event, payload: payload || {}, ref: String(++live.ref) })); } catch {} };
    const joinTimer = setTimeout(() => { if (!live.joined) startPolling(); }, 8000);
    ws.onopen = () => {
      live.tries = 0;
      send(`realtime:${c.app}`, 'phx_join', {
        config: {
          broadcast: { self: false }, presence: { key: '' }, private: false,
          postgres_changes: [
            { event: '*', schema: 'public', table: 'reviews' },
            { event: '*', schema: 'public', table: 'settings' },
          ],
        },
      });
      live.hb = setInterval(() => send('phoenix', 'heartbeat', {}), 25000);
    };
    let debounce = null;
    ws.onmessage = (m) => {
      let msg; try { msg = JSON.parse(m.data); } catch { return; }
      if (msg.event === 'phx_reply' && msg.payload && msg.payload.status === 'ok' && !live.joined && String(msg.topic).startsWith('realtime:')) {
        live.joined = true; clearTimeout(joinTimer); stopPolling();
      }
      if (msg.event === 'postgres_changes' || msg.event === 'INSERT' || msg.event === 'UPDATE') {
        clearTimeout(debounce);
        debounce = setTimeout(softRefresh, 400);
      }
      if (msg.event === 'phx_error' || (msg.event === 'phx_reply' && msg.payload && msg.payload.status === 'error')) startPolling();
    };
    ws.onerror = () => startPolling();
    ws.onclose = () => {
      if (live.hb) { clearInterval(live.hb); live.hb = null; }
      live.joined = false;
      if (live.closed) return;
      startPolling();
      live.tries++;
      setTimeout(connect, Math.min(30000, 1500 * live.tries));
    };
  }

  /* ---- core ---- */
  function entry(filmId, userId) { return (state[filmId] && state[filmId][userId]) || { rating: null, review: '', liked: false, tier: null, updatedAt: null }; }
  function write(filmId, userId, patch) {
    state[filmId] = state[filmId] || {};
    state[filmId][userId] = { ...entry(filmId, userId), ...patch, updatedAt: new Date().toISOString() };
    saveLocal(); notify(); pushEntry(filmId, userId);
  }

  return {
    async init() {
      loadLocal();
      if (sb()) {
        let late = false;
        const first = pull();
        first.then(() => { if (late) { notify(); notifyRemote(); } }, () => {});   // llegó tarde: que se vea igual
        try { await Promise.race([first, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 6000))]); }
        catch (e) { late = true; console.warn('[PRB] Supabase offline, using local cache:', e.message); }
      }
      notify();
    },
    /** Cuántas cosas de este dispositivo se subieron en la unión (una sola vez; después da 0). */
    takeJoined() { if (joinPending()) return 0; const n = joinedCount; joinedCount = 0; return n; },
    async refresh() { if (sb()) { try { await pull(); notify(); notifyRemote(); } catch {} } },
    startLive,
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    onRemote(fn) { remoteListeners.add(fn); return () => remoteListeners.delete(fn); },

    getUser() { return localStorage.getItem(PRB.config.activeUserKey); },
    setUser(id) { localStorage.setItem(PRB.config.activeUserKey, id); notify(); },
    clearUser() { localStorage.removeItem(PRB.config.activeUserKey); localStorage.removeItem(PRB.config.legacyUserKey); notify(); },

    get(filmId, userId) { return entry(filmId, userId); },
    setRating(filmId, userId, rating) { write(filmId, userId, { rating }); },
    setReview(filmId, userId, review) { write(filmId, userId, { review }); },
    toggleLike(filmId, userId) { write(filmId, userId, { liked: !entry(filmId, userId).liked }); },
    setTier(filmId, userId, tier) { write(filmId, userId, { tier }); },
    getTier(filmId, userId) { return entry(filmId, userId).tier || null; },

    // shared settings (this app)
    getSetting(key) { return settings[key]; },
    setSetting(key, value) { settings[key] = value; saveLocal(); notify(); pushSetting(key); },
    getOrder() { return Array.isArray(settings.order) ? settings.order.slice() : []; },
    setOrder(ids) { settings.order = ids.slice(); saveLocal(); notify(); pushSetting('order'); },

    // cross-app blobs (app='shared') — the account store lives here so PWM and PRB share one login
    getShared(key) { return shared[key]; },
    setShared(key, value) { shared[key] = value; saveLocal(); notify(); pushShared(key); },
    getAccounts() { const a = shared.accounts; return a && typeof a === 'object' ? JSON.parse(JSON.stringify(a)) : {}; },
    saveAccounts(map) { shared.accounts = map; saveLocal(); notify(); pushShared('accounts'); },

    // reading progress (per book, per user) — synced via the 'reading' settings blob
    getReading(bookId, userId) {
      const r = (settings.reading && settings.reading[bookId] && settings.reading[bookId][userId]) || {};
      return {
        status: r.status || null,                 // 'reading' | 'read' | null
        startedAt: r.startedAt || null,           // 'YYYY-MM-DD'
        finishedAt: r.finishedAt || null,         // 'YYYY-MM-DD'
        page: typeof r.page === 'number' ? r.page : null,
        pageTotal: typeof r.pageTotal === 'number' ? r.pageTotal : null,
        chapter: r.chapter || null,
      };
    },
    setReading(bookId, userId, patch) {
      const all = settings.reading || (settings.reading = {});
      all[bookId] = all[bookId] || {};
      all[bookId][userId] = { ...this.getReading(bookId, userId), ...patch };
      settings.reading = all; saveLocal(); notify(); pushSetting('reading');
    },

    // Likes on a specific user's written review (separate from liking the book itself).
    // A GIF attached to a written review (external URL). Synced via the 'reviewgif' blob.
    getReviewGif(bookId, userId) { return (settings.reviewgif && settings.reviewgif[bookId] && settings.reviewgif[bookId][userId]) || null; },
    setReviewGif(bookId, userId, url) {
      const all = settings.reviewgif || (settings.reviewgif = {});
      all[bookId] = all[bookId] || {};
      if (url) all[bookId][userId] = url; else delete all[bookId][userId];
      settings.reviewgif = all; saveLocal(); notify(); pushSetting('reviewgif');
    },

    /* Fotos propias adjuntas a una reseña (array de data URLs). Sólo se muestran al ABRIR la reseña,
     * así que también se cargan recién ahí: una fila propia por reseña, pedida a demanda. */
    reviewPicsCached(bookId, userId) { const v = pixCache.get(pixKey(bookId, userId)); return Array.isArray(v) ? v.slice() : null; },
    hasReviewPics(bookId, userId) {
      const cached = pixCache.get(pixKey(bookId, userId));
      if (Array.isArray(cached)) return cached.length > 0;
      return pixIndex.has(pixKey(bookId, userId));
    },
    async loadReviewPics(bookId, userId) {
      const key = pixKey(bookId, userId);
      const cached = pixCache.get(key);
      if (Array.isArray(cached)) return cached.slice();
      if (!sb() || (pixReady && !pixIndex.has(key))) { pixCache.set(key, []); return []; }
      try {
        const r = await sbFetch(`settings?app=eq.${sb().app}&key=eq.${encodeURIComponent(key)}&select=value`);
        if (!r.ok) throw new Error('sb pix ' + r.status);
        const rows = await r.json();
        const list = Array.isArray(rows[0] && rows[0].value) ? rows[0].value.filter((x) => typeof x === 'string' && x) : [];
        pixCache.set(key, list);
        if (list.length) pixIndex.add(key); else pixIndex.delete(key);
        return list.slice();
      } catch { return null; }   // null = no pude leerlas (offline); [] = no hay
    },
    async saveReviewPics(bookId, userId, list) {
      const key = pixKey(bookId, userId);
      const clean = (list || []).filter((x) => typeof x === 'string' && x);
      pixCache.set(key, clean);
      if (clean.length) pixIndex.add(key); else pixIndex.delete(key);
      notify();
      if (!sb()) return false;   // sin nube las fotos no quedan en ningún lado: que se note
      try {
        const r = await sbFetch('settings', {
          method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' },
          body: JSON.stringify({ app: sb().app, key, value: clean, updated_at: new Date().toISOString() }),
        });
        return r.ok;
      } catch { return false; }
    },

    /** Portada elegida: undefined = no se cambió · null = foto propia que todavía está bajando · string = dirección. */
    getCover(bookId) {
      const c = (settings.covers || {})[bookId];
      if (!c || !c.src) return undefined;
      if (c.src === 'own') return (ownCovers.get(bookId) || {}).url || null;
      return /^https:\/\/[^\s"'()<>\\]+$/.test(c.src) ? c.src : undefined;   // va adentro de un style: nada de comillas ni paréntesis
    },
    /** `image`: link https, foto propia (data URL) o null para volver a la original. Devuelve si se guardó. */
    async setCover(bookId, image, userId) {
      const own = /^data:/.test(image || '');
      const at = new Date().toISOString();
      if (own) {
        const url = toObjectURL(image);
        if (!url || !sb()) return false;
        try { await upsert('settings', [{ app: sb().app, key: COVER_PREFIX + bookId, value: image, updated_at: at }]); } catch { return false; }
        ownCovers.set(bookId, { at, url });
      }
      const all = settings.covers || (settings.covers = {});
      if (image) all[bookId] = { src: own ? 'own' : image, by: userId, at }; else delete all[bookId];
      settings.covers = all; saveLocal(); notify(); pushSetting('covers');
      return true;
    },

    getReviewLikes(bookId, reviewUserId) {
      const row = (settings.reviewlikes && settings.reviewlikes[bookId] && settings.reviewlikes[bookId][reviewUserId]) || {};
      return JSON.parse(JSON.stringify(row));
    },
    hasReviewLike(bookId, reviewUserId, likerId) { return !!this.getReviewLikes(bookId, reviewUserId)[likerId]; },
    reviewLikeCount(bookId, reviewUserId) { return Object.values(this.getReviewLikes(bookId, reviewUserId)).filter(Boolean).length; },
    setReviewLike(bookId, reviewUserId, likerId, liked) {
      const all = settings.reviewlikes || (settings.reviewlikes = {});
      all[bookId] = all[bookId] || {};
      all[bookId][reviewUserId] = all[bookId][reviewUserId] || {};
      if (liked) all[bookId][reviewUserId][likerId] = true;
      else delete all[bookId][reviewUserId][likerId];
      settings.reviewlikes = all; saveLocal(); notify(); pushSetting('reviewlikes');
      return liked;
    },

    // custom & shared tier lists (beyond the per-user default) — synced via settings
    getTierlists() { return Array.isArray(settings.tierlists) ? settings.tierlists.slice() : []; },
    saveTierlists(list) { settings.tierlists = list.slice(); saveLocal(); notify(); pushSetting('tierlists'); },
    getListTier(listId, itemId) { const d = settings.tierdata || {}; return (d[listId] && d[listId][itemId]) || null; },
    setListTier(listId, itemId, tier) {
      const d = settings.tierdata || (settings.tierdata = {});
      d[listId] = d[listId] || {};
      if (tier) d[listId][itemId] = tier; else delete d[listId][itemId];
      settings.tierdata = d; saveLocal(); notify(); pushSetting('tierdata');
    },
    clearListData(listId) { const d = settings.tierdata || {}; delete d[listId]; settings.tierdata = d; saveLocal(); notify(); pushSetting('tierdata'); },

    // per-board tier ROWS (label + color). null/absent = use the app defaults.
    getTierRows(boardId) { const r = (settings.tierrows || {})[boardId]; return Array.isArray(r) ? JSON.parse(JSON.stringify(r)) : null; },
    saveTierRows(boardId, rows) {
      const all = settings.tierrows || (settings.tierrows = {});
      all[boardId] = rows; settings.tierrows = all; saveLocal(); notify(); pushSetting('tierrows');
    },
    clearTierRows(boardId) { const all = settings.tierrows || {}; delete all[boardId]; settings.tierrows = all; saveLocal(); notify(); pushSetting('tierrows'); },

    isWatched(filmId) { const f = state[filmId]; return !!(f && Object.values(f).some((e) => typeof e.rating === 'number')); },
    watchedFilmIds() { return Object.keys(state).filter((id) => this.isWatched(id)); },
    likeCount(filmId) { const f = state[filmId]; return f ? Object.values(f).filter((e) => e.liked).length : 0; },
  };
})();
