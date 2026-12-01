/* APPKIT — the bits PWM and PRB both need.
 *
 * Loaded by BOTH apps (PWM: js/shared.js · PRB: ../js/shared.js) so there is exactly one
 * implementation of: the account store, the PIN pad, the photo cropper, tier-row config
 * and the board→image export. Nothing here knows about films or books: callers pass data in.
 */
window.APPKIT = (function () {
  const icon = (n) => `<span class="material-symbols-rounded">${n}</span>`;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ============================================================ toast */
  let toastTimer = null;
  function toast(msg, kind) {
    let el = document.getElementById('appkit-toast');
    if (!el) { el = document.createElement('div'); el.id = 'appkit-toast'; el.className = 'appkit-toast'; document.body.appendChild(el); }
    el.className = 'appkit-toast' + (kind ? ' appkit-toast--' + kind : '');
    el.innerHTML = msg;
    requestAnimationFrame(() => el.classList.add('is-on'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-on'), 2600);
  }

  /* ============================================================ motion */
  const motion = (function () {
    const reducedQuery = '(prefers-reduced-motion: reduce)';
    let active = null;
    let fallbackPending = null;

    function reduced() {
      return typeof window.matchMedia === 'function' && window.matchMedia(reducedQuery).matches;
    }

    function flushFallback() {
      if (!fallbackPending) return;
      const pending = fallbackPending;
      if (!pending.committed) {
        pending.committed = true;
        pending.update();
      }
      if (pending.animation && typeof pending.animation.cancel === 'function') pending.animation.cancel();
      if (pending.timer) clearTimeout(pending.timer);
      if (pending.target) pending.target.classList.remove('app-motion-fallback--out', 'app-motion-fallback--in', 'app-motion-fallback--route');
      fallbackPending = null;
    }

    function run(update, options = {}) {
      if (typeof update !== 'function') return null;
      if (reduced()) {
        update();
        return null;
      }

      const root = document.documentElement;
      const kind = options.kind === 'shared' ? 'shared' : 'route';
      if (typeof document.startViewTransition !== 'function') {
        const target = typeof options.target === 'string'
          ? document.querySelector(options.target)
          : options.target || document.getElementById('app');
        if (!target) {
          update();
          return null;
        }
        flushFallback();
        if (typeof target.animate !== 'function') {
          const pending = { update, target, committed: false, timer: null };
          fallbackPending = pending;
          target.classList.toggle('app-motion-fallback--route', kind === 'route');
          target.classList.add('app-motion-fallback--out');
          pending.timer = setTimeout(() => {
            if (fallbackPending !== pending) return;
            pending.committed = true;
            update();
            target.classList.remove('app-motion-fallback--out');
            target.classList.add('app-motion-fallback--in');
            pending.timer = setTimeout(() => {
              target.classList.remove('app-motion-fallback--in', 'app-motion-fallback--route');
              if (fallbackPending === pending) fallbackPending = null;
            }, kind === 'route' ? 240 : 190);
          }, kind === 'route' ? 120 : 90);
          return pending;
        }
        const shift = kind === 'route' ? 6 : 3;
        const pending = { update, target, committed: false, animation: null };
        const out = target.animate([
          { opacity: 1, transform: 'translateY(0)', filter: 'blur(0)' },
          { opacity: 0, transform: `translateY(-${shift}px)`, filter: 'blur(2px)' },
        ], { duration: kind === 'route' ? 120 : 90, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'forwards' });
        pending.animation = out;
        fallbackPending = pending;
        out.finished.catch(() => {}).then(() => {
          if (fallbackPending !== pending) return;
          pending.committed = true;
          update();
          out.cancel();
          const incoming = target.animate([
            { opacity: 0, transform: `translateY(${shift}px)`, filter: 'blur(2px)' },
            { opacity: 1, transform: 'translateY(0)', filter: 'blur(0)' },
          ], { duration: kind === 'route' ? 240 : 190, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
          pending.animation = incoming;
          incoming.finished.catch(() => {}).finally(() => {
            if (fallbackPending === pending) fallbackPending = null;
          });
        });
        return out;
      }

      root.dataset.appMotion = kind;
      if (active && typeof active.skipTransition === 'function') active.skipTransition();

      try {
        const transition = document.startViewTransition(update);
        active = transition;
        transition.finished.catch(() => {}).finally(() => {
          if (active !== transition) return;
          active = null;
          delete root.dataset.appMotion;
        });
        return transition;
      } catch {
        delete root.dataset.appMotion;
        update();
        return null;
      }
    }

    function tag(element, id) {
      if (!element || id == null) return element;
      const safe = String(id).trim().replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
      if (safe) {
        element.classList.add('app-motion-item');
        element.style.viewTransitionName = `item-${safe}`;
      }
      return element;
    }

    return { run, tag, reduced };
  })();

  /* ============================================================ colors */
  const hex2rgb = (h) => { const s = h.replace('#', ''); const n = parseInt(s.length === 3 ? s.split('').map((c) => c + c).join('') : s, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const rgb2hex = (r, g, b) => '#' + [r, g, b].map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('');
  /** Sample a multi-stop ramp at t∈[0,1] — used for the automatic top→bottom tier gradient. */
  function rampAt(ramp, t) {
    if (!ramp.length) return '#888888';
    if (ramp.length === 1) return ramp[0];
    const x = Math.max(0, Math.min(1, t)) * (ramp.length - 1);
    const i = Math.min(ramp.length - 2, Math.floor(x));
    const f = x - i;
    const a = hex2rgb(ramp[i]), b = hex2rgb(ramp[i + 1]);
    return rgb2hex(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f);
  }
  const autoColor = (i, n, ramp) => rampAt(ramp, n <= 1 ? 0 : i / (n - 1));

  /* ============================================================ tier rows
   * A row is { id, label, sub, color }. color === null means "automatic by position". */
  function normalizeRows(rows, ramp) {
    return (rows || []).map((r, i, all) => ({ ...r, color: r.color || autoColor(i, all.length, ramp) }));
  }
  function tierRows(store, boardId, defaults, ramp) {
    const saved = store.getTierRows(boardId);
    const rows = saved && saved.length ? saved : defaults.map((d) => ({ id: d.id, label: d.label, sub: d.sub || '', color: null }));
    return normalizeRows(rows, ramp);
  }
  const newRowId = () => 'tr-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

  /**
   * Row editor. onSave(rows) receives the raw rows (color:null = automatic);
   * onRemoved(removedIds) lets the caller unplace items that lived in a deleted row.
   */
  function openRowEditor(opts) {
    const { host, boardName, rows, ramp, onSave, onReset } = opts;
    let draft = rows.map((r) => ({ id: r.id, label: r.label, sub: r.sub || '', color: r.rawColor === undefined ? (r.auto ? null : r.color) : r.rawColor }));
    const startIds = draft.map((r) => r.id);
    const el = host;
    const draw = () => {
      const shown = draft.map((r, i) => ({ ...r, shown: r.color || autoColor(i, draft.length, ramp) }));
      el.innerHTML =
        `<div class="confirm__scrim" data-cancel></div><div class="confirm__card confirm__card--wide">` +
        `<div class="confirm__title">Filas de “${esc(boardName)}”</div>` +
        `<p class="confirm__text">Renombrá, reordená, sumá o sacá filas. El color va solo (de arriba hacia abajo); tocá el círculo para elegirlo a mano.</p>` +
        `<div class="rowed">` +
        shown.map((r, i) =>
          `<div class="rowed__row" data-i="${i}">` +
          `<span class="rowed__bar" style="background:${r.shown}"></span>` +
          `<div class="rowed__moves"><button class="rowed__mv" data-up="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Subir">${icon('keyboard_arrow_up')}</button>` +
          `<button class="rowed__mv" data-down="${i}" ${i === draft.length - 1 ? 'disabled' : ''} aria-label="Bajar">${icon('keyboard_arrow_down')}</button></div>` +
          `<input class="rowed__name" data-name="${i}" maxlength="22" value="${esc(r.label)}" placeholder="Nombre de la fila">` +
          `<label class="rowed__color" title="Color a mano"><input type="color" data-color="${i}" value="${r.shown}"><span style="background:${r.shown}"></span></label>` +
          (r.color ? `<button class="rowed__auto" data-auto="${i}" title="Volver al color automático">${icon('auto_fix_high')}</button>` : '') +
          `<button class="rowed__del" data-del="${i}" ${draft.length <= 1 ? 'disabled' : ''} aria-label="Borrar fila">${icon('close')}</button>` +
          `</div>`).join('') +
        `</div>` +
        `<button class="btn btn--soft btn--xs rowed__add" data-add>${icon('add')} Agregar fila</button>` +
        `<div class="confirm__actions"><button class="btn btn--soft" data-reset>${icon('restart_alt')} Por defecto</button>` +
        `<button class="btn btn--soft" data-cancel>Cancelar</button>` +
        `<button class="btn btn--accent" data-ok>${icon('check')} Guardar</button></div></div>`;

      el.querySelectorAll('[data-cancel]').forEach((b) => b.addEventListener('click', () => (el.hidden = true)));
      el.querySelectorAll('[data-name]').forEach((inp) => inp.addEventListener('input', () => { draft[+inp.dataset.name].label = inp.value; }));
      el.querySelectorAll('[data-color]').forEach((inp) => inp.addEventListener('input', () => { draft[+inp.dataset.color].color = inp.value; draw(); }));
      el.querySelectorAll('[data-auto]').forEach((b) => b.addEventListener('click', () => { draft[+b.dataset.auto].color = null; draw(); }));
      el.querySelectorAll('[data-up]').forEach((b) => b.addEventListener('click', () => { const i = +b.dataset.up; [draft[i - 1], draft[i]] = [draft[i], draft[i - 1]]; draw(); }));
      el.querySelectorAll('[data-down]').forEach((b) => b.addEventListener('click', () => { const i = +b.dataset.down; [draft[i + 1], draft[i]] = [draft[i], draft[i + 1]]; draw(); }));
      el.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => { draft.splice(+b.dataset.del, 1); draw(); }));
      el.querySelector('[data-add]').addEventListener('click', () => { draft.push({ id: newRowId(), label: 'Nueva fila', sub: '', color: null }); draw(); });
      el.querySelector('[data-reset]').addEventListener('click', () => { el.hidden = true; if (onReset) onReset(startIds); });
      el.querySelector('[data-ok]').addEventListener('click', () => {
        const clean = draft.map((r) => ({ id: r.id, label: (r.label || '').trim() || 'Sin nombre', sub: r.sub || '', color: r.color || null }));
        const gone = startIds.filter((id) => !clean.some((r) => r.id === id));
        el.hidden = true;
        onSave(clean, gone);
      });
    };
    draw();
    el.hidden = false;
  }

  /* ============================================================ accounts (shared PWM+PRB)
   * Honest naming: this is a shared-store password, not server-side auth. It keeps the two of
   * you (and whoever you invite) apart on a private app — it is not protection against someone
   * who already has the database key. */
  const DEFAULT_PIN = '1234';
  async function sha256(txt) {
    try {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt));
      return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch { return 'plain:' + txt; }   // file:// without crypto.subtle — still better than nothing
  }
  const GUEST = { id: 'guest', name: 'Invitado', handle: 'invitado', color: '#8A8A92', initial: '?', guest: true };

  const accounts = {
    /** builtins (from data.js) merged with the created/edited accounts blob. */
    all(store, builtins) {
      const out = {};
      Object.entries(builtins || {}).forEach(([id, u]) => (out[id] = { ...u }));
      const acc = store.getAccounts();
      Object.entries(acc).forEach(([id, a]) => (out[id] = { ...(out[id] || {}), ...a, id }));
      return out;
    },
    guest: () => ({ ...GUEST }),
    /* Letterboxd can't be fetched from a browser (CORS + anti-scraping), so importing a new
     * account's data has to happen in the GitHub Action. Instead of waiting for the daily run,
     * we leave a request in Supabase: a light watcher workflow polls it every few minutes and
     * runs the importer only when somebody is actually waiting. No token ever lives in the page. */
    requestLbSync(store, userId, lb) {
      const handle = String(lb || '').trim().replace(/^@/, '');
      if (!handle) return;
      const queue = { ...(store.getShared('lb_sync_queue') || {}) };
      queue[userId] = { lb: handle, requestedAt: new Date().toISOString() };
      store.setShared('lb_sync_queue', queue);
    },
    async create(store, { name, color, lb, photo, pin, notifyTargets = [] }) {
      const base = (name || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '') || 'user';
      const acc = store.getAccounts();
      let id = base, n = 2;
      while (acc[id] || id === 'guest' || id === 'extra' || id === 'both') id = base + n++;
      acc[id] = {
        id, name: (name || '').trim(), handle: (lb || '').trim() || base, color: color || '#7C5CFF',
        initial: (name || '?').trim().charAt(0).toUpperCase(), photo: photo || null, bio: '',
        lb: (lb || '').trim(), pass: await sha256(id + ':' + (pin || DEFAULT_PIN)), createdAt: new Date().toISOString(), custom: true,
      };
      store.saveAccounts(acc);
      if (acc[id].lb) accounts.requestLbSync(store, id, acc[id].lb);   // import their Letterboxd now, not tomorrow
      const targets = [...new Set(notifyTargets)].filter((uid) => uid && uid !== id && uid !== 'guest');
      if (targets.length) activity.push(store, {
        id: `user-joined:${id}`,
        type: 'user_joined',
        app: 'shared',
        actor: id,
        actorName: acc[id].name,
        targets,
        createdAt: acc[id].createdAt,
      });
      return acc[id];
    },
    patch(store, id, patch) {
      const acc = store.getAccounts();
      acc[id] = { ...(acc[id] || { id }), ...patch, id };
      store.saveAccounts(acc);
      return acc[id];
    },
    async setPin(store, id, pin) { return accounts.patch(store, id, { pass: await sha256(id + ':' + pin) }); },
    async checkPin(store, id, pin) {
      const a = store.getAccounts()[id];
      if (!a || !a.pass) return pin === DEFAULT_PIN;     // built-ins that never set one keep the old 1234
      return a.pass === (await sha256(id + ':' + pin));
    },
    hasPin(store, id) { const a = store.getAccounts()[id]; return !!(a && a.pass); },
  };

  /* ============================================================ shared activity
   * One compact feed for PWM + PRB. Items can target one user (`target`) or several
   * (`targets`) and keep per-user read/dismiss state inside the same shared JSON blob. */
  const activity = {
    all(store) {
      const rows = store.getShared('activity');
      return Array.isArray(rows) ? JSON.parse(JSON.stringify(rows)) : [];
    },
    forUser(store, uid) {
      return activity.all(store)
        .filter((item) => {
          const targets = Array.isArray(item.targets) ? item.targets : (item.target ? [item.target] : []);
          return (!targets.length || targets.includes(uid)) && !(item.dismissedBy || {})[uid];
        })
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    },
    unreadCount(store, uid) {
      return activity.forUser(store, uid).filter((item) => !(item.readBy || {})[uid]).length;
    },
    pushMany(store, incoming) {
      const rows = activity.all(store);
      const next = new Map(rows.map((item) => [item.id, item]));
      (incoming || []).filter((item) => item && item.id).forEach((item) => {
        const prev = next.get(item.id) || {};
        next.set(item.id, {
          ...prev, ...item,
          createdAt: item.createdAt || new Date().toISOString(),
          readBy: item.readBy || {},
          dismissedBy: item.dismissedBy || {},
        });
      });
      store.setShared('activity', [...next.values()]
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        .slice(0, 250));
    },
    push(store, item) { activity.pushMany(store, [item]); },
    remove(store, id) {
      store.setShared('activity', activity.all(store).filter((item) => item.id !== id));
    },
    removeMany(store, ids) {
      const unwanted = new Set(ids || []);
      if (!unwanted.size) return;
      store.setShared('activity', activity.all(store).filter((item) => !unwanted.has(item.id)));
    },
    markRead(store, uid, ids) {
      const wanted = ids ? new Set(ids) : null;
      const rows = activity.all(store);
      let changed = false;
      rows.forEach((item) => {
        if (wanted && !wanted.has(item.id)) return;
        const targets = Array.isArray(item.targets) ? item.targets : (item.target ? [item.target] : []);
        if (targets.length && !targets.includes(uid)) return;
        item.readBy = item.readBy || {};
        if (!item.readBy[uid]) { item.readBy[uid] = new Date().toISOString(); changed = true; }
      });
      if (changed) store.setShared('activity', rows);
    },
    dismiss(store, uid, id) {
      const rows = activity.all(store);
      const item = rows.find((x) => x.id === id);
      if (!item) return;
      item.dismissedBy = item.dismissedBy || {};
      item.dismissedBy[uid] = true;
      store.setShared('activity', rows);
    },
    timeAgo(iso) {
      const diff = Date.now() - Date.parse(iso || 0);
      if (!Number.isFinite(diff) || diff < 0) return 'recién';
      const mins = Math.floor(diff / 60000);
      if (mins < 1) return 'recién';
      if (mins < 60) return `hace ${mins} min`;
      const hours = Math.floor(mins / 60);
      if (hours < 24) return `hace ${hours} h`;
      const days = Math.floor(hours / 24);
      if (days < 7) return `hace ${days} ${days === 1 ? 'día' : 'días'}`;
      return new Date(iso).toLocaleDateString('es-AR', { day: 'numeric', month: 'short' });
    },
  };

  /* ============================================================ PIN pad
   * opts: { avatar (html), name, color, label, error, onDone(pin), onCancel } */
  function pinPad(opts) {
    let el = document.getElementById('passgate');
    if (!el) { el = document.createElement('div'); el.id = 'passgate'; el.className = 'passgate'; document.body.appendChild(el); }
    el.style.setProperty('--c', opts.color || 'var(--accent)');
    let entered = '';
    let keyHandler = null;
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'back', '0', 'ok'];
    const close = () => {
      el.hidden = true; el.innerHTML = '';
      if (keyHandler) { document.removeEventListener('keydown', keyHandler); keyHandler = null; }
    };
    function draw(err) {
      el.innerHTML =
        `<button class="passgate__back" data-pgback aria-label="Volver">${icon('arrow_back')}</button>` +
        `<div class="passgate__inner">` + (opts.avatar || '') +
        (opts.name ? `<div class="passgate__name" style="color:${opts.color || 'var(--accent)'}">${esc(opts.name)}</div>` : '') +
        `<div class="passgate__label">${esc(opts.label || 'Ingresá la contraseña')}</div>` +
        `<div class="passgate__dots${err ? ' shake' : ''}">${[0, 1, 2, 3].map((i) => `<span class="pdot${i < entered.length ? ' on' : ''}"></span>`).join('')}</div>` +
        `<div class="passgate__keys">` + keys.map((k) => k === 'back'
          ? `<button class="pkey pkey--fn" data-k="back" aria-label="Borrar">${icon('backspace')}</button>`
          : k === 'ok' ? `<button class="pkey pkey--fn" data-k="ok" aria-label="Aceptar">${icon('check')}</button>`
          : `<button class="pkey" data-k="${k}">${k}</button>`).join('') + `</div>` +
        `<div class="passgate__err"${err ? '' : ' style="visibility:hidden"'}>${esc(err || opts.error || 'Contraseña incorrecta')}</div></div>`;
      el.querySelector('[data-pgback]').addEventListener('click', () => { close(); if (opts.onCancel) opts.onCancel(); });
      el.querySelectorAll('.pkey').forEach((b) => b.addEventListener('click', () => press(b.dataset.k)));
    }
    function press(k) {
      if (k === 'back') { entered = entered.slice(0, -1); return draw(); }
      if (k === 'ok') return submit();
      if (entered.length >= 4) return;
      entered += k; draw();
      if (entered.length === 4) setTimeout(submit, 180);
    }
    async function submit() {
      if (entered.length < 4) return;
      const pin = entered;
      const res = await opts.onDone(pin, {
        close,
        fail: (msg) => { entered = ''; draw(msg || 'Contraseña incorrecta'); },
        next: (label) => { entered = ''; opts.label = label || opts.label; draw(); },
      });
      if (res === true) close();
    }
    keyHandler = (e) => {
      if (/^[0-9]$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('back');
      else if (e.key === 'Enter') press('ok');
      else if (e.key === 'Escape') { close(); if (opts.onCancel) opts.onCancel(); }
    };
    document.addEventListener('keydown', keyHandler);
    draw();
    el.hidden = false;
    return { close };
  }

  /* ============================================================ photo picker + cropper
   * The site is static (Supabase only stores), so the whole resize happens in the browser:
   * pick up to 10MB → pan/zoom into a square frame → export ~400×400 JPEG (a few KB) → store that.
   * The 10MB original is never persisted. */
  const MAX_UPLOAD = 10 * 1024 * 1024;
  const MAX_GIF_UPLOAD = 1024 * 1024;
  function chooseAvatarFile(onReady) {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*'; inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.addEventListener('change', () => {
      const file = inp.files && inp.files[0];
      inp.remove();
      if (!file) return;
      if (file.size > MAX_UPLOAD) return toast('Esa imagen pesa más de 10MB. Probá con una más chica.', 'bad');
      const fr = new FileReader();
      fr.onload = () => {
        if (file.type === 'image/gif') {
          if (file.size > MAX_GIF_UPLOAD) return toast('Para que el GIF siga animado, elegí uno de hasta 1MB.', 'bad');
          onReady(fr.result);
          toast('GIF animado listo ✓');
          return;
        }
        openCropper(fr.result, onReady);
      };
      fr.onerror = () => toast('No pude leer la imagen.', 'bad');
      fr.readAsDataURL(file);
    });
    inp.click();
  }
  // Media picker: search GIPHY and pick a GIF, optionally with a "Subir" file button.
  // pickPhoto = avatar (upload + search); pickGif = search only (for reviews).
  function pickPhoto(onReady) { openMediaPicker(onReady, { title: 'Foto de perfil', upload: true, uploadLabel: 'Subir foto o GIF', hint: 'Buscá un GIF en GIPHY, o subí tu foto.' }); }
  function pickGif(onReady) { openMediaPicker(onReady, { title: 'Elegí un GIF', upload: false, hint: 'Buscá un GIF de GIPHY para tu reseña.' }); }
  function openMediaPicker(onReady, opts) {
    opts = opts || {};
    let el = document.getElementById('avatar-picker');
    if (!el) { el = document.createElement('div'); el.id = 'avatar-picker'; el.className = 'avatarpick'; document.body.appendChild(el); }
    let results = [], cursor = null, activeQuery = '';
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    const close = () => { el.hidden = true; el.innerHTML = ''; document.body.style.overflow = ''; document.removeEventListener('keydown', onKey); };
    el.innerHTML =
      `<div class="avatarpick__scrim" data-ap-close></div>` +
      `<div class="avatarpick__panel" role="dialog" aria-modal="true" aria-label="${esc(opts.title || 'Elegí un GIF')}">` +
      `<div class="avatarpick__head"><h3>${esc(opts.title || 'Elegí un GIF')}</h3><button class="icon-btn" data-ap-close aria-label="Cerrar">${icon('close')}</button></div>` +
      (opts.upload ? `<button class="btn btn--soft avatarpick__upload" id="ap-upload">${icon('upload')} ${esc(opts.uploadLabel || 'Subir')}</button>` : '') +
      `<div class="profile-gif-search"><label class="search"><span class="material-symbols-rounded">search</span><input id="ap-query" type="search" maxlength="60" placeholder="Buscar GIFs: gato, feliz, anime…"></label>` +
      `<button class="btn btn--soft" id="ap-search">${icon('gif_box')} Buscar</button></div>` +
      `<div class="profile-gif-results avatarpick__results" id="ap-results"><p>${esc(opts.hint || 'Buscá un GIF en GIPHY.')}</p></div>` +
      `<button class="btn btn--soft btn--xs profile-gif-more" id="ap-more" hidden>${icon('expand_more')} Ver más GIFs</button>` +
      `<p class="gif-attribution">Powered by <strong>GIPHY</strong></p>` +
      `</div>`;
    el.hidden = false; document.body.style.overflow = 'hidden'; document.addEventListener('keydown', onKey);
    el.querySelectorAll('[data-ap-close]').forEach((b) => b.addEventListener('click', close));
    const up = el.querySelector('#ap-upload'); if (up) up.addEventListener('click', () => chooseAvatarFile((data) => { close(); onReady(data); }));
    const host = el.querySelector('#ap-results'), more = el.querySelector('#ap-more');
    const draw = (busy, message) => {
      more.hidden = true;
      if (busy) { host.innerHTML = `<p>${icon('hourglass_top')} Buscando GIFs…</p>`; return; }
      if (message) { host.innerHTML = `<p>${esc(message)}</p>`; return; }
      host.innerHTML = results.map((it, i) => `<button class="profile-gif-result" data-ap-gif="${i}" title="${esc(it.title)}"><img src="${esc(it.preview)}" alt="${esc(it.title)}" loading="lazy"><span>${esc(it.title)}</span></button>`).join('');
      host.querySelectorAll('[data-ap-gif]').forEach((b) => b.addEventListener('click', () => { const it = results[+b.dataset.apGif]; close(); onReady(it.url); toast('GIF listo ✓'); }));
      more.hidden = cursor == null;
    };
    const run = async (append = false) => {
      const q = el.querySelector('#ap-query').value.trim();
      if (!q) { el.querySelector('#ap-query').focus(); return; }
      if (!append || q !== activeQuery) { activeQuery = q; cursor = null; results = []; }
      draw(true);
      try {
        const page = await gifSearch(q, append ? cursor : null);
        const seen = new Set(results.map((x) => x.url));
        results = results.concat(page.items.filter((x) => !seen.has(x.url)));
        cursor = page.cursor;
        draw(false, results.length ? '' : 'No encontré GIFs con esa búsqueda. Probá otra palabra.');
      } catch { draw(false, opts.upload ? 'No pude buscar ahora. Igual podés subir tu foto.' : 'No pude buscar GIFs ahora. Probá de nuevo en un rato.'); }
    };
    el.querySelector('#ap-search').addEventListener('click', () => run(false));
    el.querySelector('#ap-more').addEventListener('click', () => run(true));
    el.querySelector('#ap-query').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); run(false); } });
    setTimeout(() => { const q = el.querySelector('#ap-query'); if (q) q.focus(); }, 60);
  }

  /* ============================================================ compartir un link
   * En el celu abre el menú nativo de compartir; en la compu copia al portapapeles.
   * `execCommand` queda como último recurso: el portapapeles moderno necesita contexto seguro. */
  async function shareLink(url, opts) {
    opts = opts || {};
    if (navigator.share) {
      try { await navigator.share({ title: opts.title || '', text: opts.text || '', url }); return 'shared'; }
      catch (e) { if (e && e.name === 'AbortError') return 'cancel'; }   // si falla, seguimos y copiamos
    }
    try {
      if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(url);
      else {
        const ta = document.createElement('textarea');
        ta.value = url; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        if (!ok) throw new Error('copy');
      }
      toast(opts.copiedMessage || 'Link copiado ✓');
      return 'copied';
    } catch {
      toast('No pude copiar el link. Copialo de la barra de direcciones.', 'bad');
      return 'failed';
    }
  }

  /* URL absoluta de la app (sin `index.html`, sin query ni hash) para colgarle parámetros. */
  function appUrl(params) {
    const base = location.origin + location.pathname.replace(/index\.html$/i, '');
    const qs = new URLSearchParams(params || {}).toString();
    return qs ? `${base}?${qs}` : base;
  }

  /* ============================================================ fotos de reseña
   * Van al blob `reviewpix:<itemId>:<userId>` como data URL, así que TIENEN que pesar poco:
   * se reescalan a 1280px de lado mayor y se bajan de calidad hasta entrar en ~180KB.
   * Un GIF chico se guarda tal cual (si lo pasás por canvas pierde la animación). */
  const MAX_REVIEW_PICS = 4;
  const PIC_MAX_SIDE = 1280;
  const PIC_MAX_BYTES = 180 * 1024;

  function shrinkImage(src, maxSide, maxBytes) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onerror = () => reject(new Error('decode'));
      img.onload = () => {
        const ratio = Math.min(1, maxSide / Math.max(img.width, img.height));
        let w = Math.max(1, Math.round(img.width * ratio));
        let h = Math.max(1, Math.round(img.height * ratio));
        let quality = 0.82, out = '';
        for (let pass = 0; pass < 6; pass++) {
          const cv = document.createElement('canvas');
          cv.width = w; cv.height = h;
          const ctx = cv.getContext('2d');
          ctx.fillStyle = '#0b0b0f'; ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          try { out = cv.toDataURL('image/jpeg', quality); } catch { return reject(new Error('canvas')); }
          if (out.length * 0.75 <= maxBytes) return resolve(out);
          if (quality > 0.5) quality -= 0.12;                    // primero baja calidad
          else { w = Math.round(w * 0.8); h = Math.round(h * 0.8); }  // después, tamaño
        }
        resolve(out);
      };
      img.src = src;
    });
  }

  const readAsDataURL = (file) => new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(new Error('read'));
    fr.readAsDataURL(file);
  });

  /* Elige hasta `slots` imágenes del dispositivo y devuelve un array de data URLs ya livianas. */
  function pickReviewPics(onReady, slots) {
    const room = Math.max(0, slots == null ? MAX_REVIEW_PICS : slots);
    if (!room) return toast(`Podés subir hasta ${MAX_REVIEW_PICS} fotos por reseña.`, 'bad');
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*'; inp.multiple = true; inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.addEventListener('change', async () => {
      const files = Array.from(inp.files || []);
      inp.remove();
      if (!files.length) return;
      const extra = files.length - room;
      const picked = files.slice(0, room);
      toast(picked.length > 1 ? 'Preparando las fotos…' : 'Preparando la foto…');
      const out = [];
      for (const file of picked) {
        if (file.size > MAX_UPLOAD) { toast(`"${file.name}" pesa más de 10MB. Probá con una más chica.`, 'bad'); continue; }
        try {
          const raw = await readAsDataURL(file);
          // Un GIF chico entra animado; uno grande se aplana a JPEG (pierde el movimiento, pero entra).
          out.push(file.type === 'image/gif' && file.size <= MAX_GIF_UPLOAD ? raw : await shrinkImage(raw, PIC_MAX_SIDE, PIC_MAX_BYTES));
        } catch { toast(`No pude procesar "${file.name}".`, 'bad'); }
      }
      if (!out.length) return;
      if (extra > 0) toast(`Entraron ${out.length}: son hasta ${MAX_REVIEW_PICS} fotos por reseña.`);
      onReady(out);
    });
    inp.click();
  }

  /* Portada propia de un libro: recorte vertical (2:3) y liviana, porque se baja junto con la lista. */
  const COVER_W = 600, COVER_H = 900, COVER_BYTES = 90 * 1024, MAX_COVER_UPLOAD = 25 * 1024 * 1024;
  function pickCover(onReady) {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*'; inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.addEventListener('change', async () => {
      const file = inp.files && inp.files[0];
      inp.remove();
      if (!file) return;
      if (file.size > MAX_COVER_UPLOAD) return toast('Esa imagen pesa más de 25MB. Probá con una más chica.', 'bad');
      try {
        openCropper(await readAsDataURL(file), async (out) => {
          try { onReady(await shrinkImage(out, COVER_H, COVER_BYTES)); }
          catch { toast('No pude procesar la imagen.', 'bad'); }
        }, { width: COVER_W, height: COVER_H, title: 'Recortá la portada', action: 'Usar portada', keepOverflow: true });
      } catch { toast('No pude leer la imagen.', 'bad'); }
    });
    inp.click();
  }

  /* Visor a pantalla completa para las fotos de una reseña. */
  function openLightbox(urls, start) {
    const list = (urls || []).filter(Boolean);
    if (!list.length) return;
    let i = Math.min(Math.max(0, start || 0), list.length - 1);
    let el = document.getElementById('lightbox');
    if (!el) { el = document.createElement('div'); el.id = 'lightbox'; el.className = 'lightbox'; document.body.appendChild(el); }
    // El visor se abre ARRIBA del sheet, que ya bloqueó el scroll: al cerrar hay que devolverlo como estaba.
    const prevOverflow = document.body.style.overflow;
    const close = () => { el.hidden = true; el.innerHTML = ''; document.body.style.overflow = prevOverflow; document.removeEventListener('keydown', onKey); };
    const onKey = (e) => {
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowRight') go(1);
      if (e.key === 'ArrowLeft') go(-1);
    };
    el.innerHTML =
      `<div class="lightbox__scrim" data-lbclose></div>` +
      `<button class="lightbox__x" data-lbclose aria-label="Cerrar">${icon('close')}</button>` +
      `<img class="lightbox__img" id="lb-img" alt="Foto de la reseña">` +
      (list.length > 1
        ? `<button class="lightbox__nav lightbox__nav--prev" id="lb-prev" aria-label="Anterior">${icon('chevron_left')}</button>` +
          `<button class="lightbox__nav lightbox__nav--next" id="lb-next" aria-label="Siguiente">${icon('chevron_right')}</button>` +
          `<span class="lightbox__count" id="lb-count"></span>`
        : '');
    el.hidden = false;
    document.body.style.overflow = 'hidden';
    const img = el.querySelector('#lb-img'), count = el.querySelector('#lb-count');
    const draw = () => { img.src = list[i]; if (count) count.textContent = `${i + 1} / ${list.length}`; };
    const go = (step) => { i = (i + step + list.length) % list.length; draw(); };
    el.querySelectorAll('[data-lbclose]').forEach((b) => b.addEventListener('click', close));
    const prev = el.querySelector('#lb-prev'), next = el.querySelector('#lb-next');
    if (prev) prev.addEventListener('click', () => go(-1));
    if (next) next.addEventListener('click', () => go(1));
    document.addEventListener('keydown', onKey);
    draw();
  }

  function pickBackground(onReady) {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/jpeg,image/png,image/webp,image/gif'; inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.addEventListener('change', () => {
      const file = inp.files && inp.files[0];
      inp.remove();
      if (!file) return;
      if (file.size > MAX_UPLOAD) return toast('Ese fondo pesa más de 10MB. Probá con uno más chico.', 'bad');
      const fr = new FileReader();
      fr.onload = () => {
        if (file.type === 'image/gif') {
          if (file.size > MAX_GIF_UPLOAD) return toast('Para guardar el GIF animado, elegí uno de hasta 1MB.', 'bad');
          onReady(fr.result);
          toast('GIF de fondo listo ✓');
          return;
        }
        openCropper(fr.result, onReady, {
          width: 1400, height: 480,
          title: 'Recortá el fondo',
          hint: 'Arrastrá para encuadrar · queda en formato ultrawide',
          action: 'Usar este fondo',
        });
      };
      fr.onerror = () => toast('No pude leer esa imagen.', 'bad');
      fr.readAsDataURL(file);
    });
    inp.click();
  }

  function openCropper(src, onReady, size) {
    const opts = size && typeof size === 'object' ? size : {};
    const OUT_W = typeof size === 'number' ? size : (opts.width || 400);
    const OUT_H = typeof size === 'number' ? size : (opts.height || OUT_W);
    const wide = OUT_W / OUT_H > 1.4, tall = OUT_H / OUT_W > 1.2;
    const prevOverflow = opts.keepOverflow ? document.body.style.overflow : '';   // se abrió arriba de otra ventana
    let el = document.getElementById('cropper');
    if (!el) { el = document.createElement('div'); el.id = 'cropper'; el.className = 'cropper'; document.body.appendChild(el); }
    el.innerHTML =
      `<div class="cropper__scrim" data-cclose></div><div class="cropper__panel${wide ? ' cropper__panel--wide' : ''}">` +
      `<div class="cropper__head"><h3>${esc(opts.title || 'Recortá tu foto')}</h3><button class="icon-btn" data-cclose aria-label="Cerrar">${icon('close')}</button></div>` +
      `<div class="cropper__stage${wide ? ' cropper__stage--wide' : tall ? ' cropper__stage--tall' : ''}" id="cr-stage"><canvas id="cr-canvas" width="${OUT_W}" height="${OUT_H}"></canvas><div class="cropper__ring"></div></div>` +
      `<label class="cropper__zoom">${icon('zoom_out')}<input type="range" id="cr-zoom" min="100" max="400" value="100">${icon('zoom_in')}</label>` +
      `<p class="cropper__hint">${esc(opts.hint || 'Arrastrá para mover · deslizá para acercar')}</p>` +
      `<div class="confirm__actions"><button class="btn btn--soft" data-cclose>Cancelar</button>` +
      `<button class="btn btn--accent" id="cr-ok">${icon('check')} ${esc(opts.action || 'Usar esta foto')}</button></div></div>`;
    el.hidden = false;
    document.body.style.overflow = 'hidden';
    const close = () => { el.hidden = true; el.innerHTML = ''; document.body.style.overflow = prevOverflow; };
    el.querySelectorAll('[data-cclose]').forEach((b) => b.addEventListener('click', close));

    const cv = el.querySelector('#cr-canvas'), ctx = cv.getContext('2d');
    const zoomInput = el.querySelector('#cr-zoom');
    const img = new Image();
    let scale = 1, minScale = 1, ox = 0, oy = 0, drag = null;
    img.onload = () => {
      minScale = Math.max(OUT_W / img.width, OUT_H / img.height);
      scale = minScale; ox = (OUT_W - img.width * scale) / 2; oy = (OUT_H - img.height * scale) / 2;
      paint();
    };
    img.onerror = () => { toast('No pude abrir esa imagen.', 'bad'); close(); };
    img.src = src;
    function clamp() {
      const w = img.width * scale, h = img.height * scale;
      ox = Math.min(0, Math.max(OUT_W - w, ox));
      oy = Math.min(0, Math.max(OUT_H - h, oy));
    }
    function paint() {
      clamp();
      ctx.clearRect(0, 0, OUT_W, OUT_H);
      ctx.fillStyle = '#0b0b0f'; ctx.fillRect(0, 0, OUT_W, OUT_H);
      ctx.drawImage(img, ox, oy, img.width * scale, img.height * scale);
    }
    zoomInput.addEventListener('input', () => {
      const cx = OUT_W / 2, cy = OUT_H / 2;
      const prev = scale;
      scale = minScale * (+zoomInput.value / 100);
      ox = cx - (cx - ox) * (scale / prev);
      oy = cy - (cy - oy) * (scale / prev);
      paint();
    });
    const pt = (e) => { const r = cv.getBoundingClientRect(); const t = e.touches ? e.touches[0] : e; return { x: (t.clientX - r.left) * (OUT_W / r.width), y: (t.clientY - r.top) * (OUT_H / r.height) }; };
    const down = (e) => { const p = pt(e); drag = { x: p.x - ox, y: p.y - oy }; };
    const move = (e) => { if (!drag) return; e.preventDefault(); const p = pt(e); ox = p.x - drag.x; oy = p.y - drag.y; paint(); };
    const up = () => (drag = null);
    cv.addEventListener('pointerdown', down); cv.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: false });
    cv.addEventListener('touchstart', down, { passive: true }); cv.addEventListener('touchmove', move, { passive: false }); cv.addEventListener('touchend', up);
    el.querySelector('#cr-ok').addEventListener('click', () => {
      let out;
      try { out = cv.toDataURL('image/jpeg', 0.85); } catch { toast('No pude procesar la imagen.', 'bad'); return; }
      close();
      onReady(out);
    });
  }

  /* ============================================================ profile background
   * Shared account fields:
   * profileBg (data image or https URL), profileBgMode ('banner' | 'full'),
   * profileBgColor (#rrggbb) and profileBgShade (25..85).
   * GIF search uses GIPHY through our Worker so blocked provider hosts do not break the UI. */
  /* ============================================================ GIF search (GIPHY + optional Tenor)
   * Shared by the avatar picker and the profile-background customizer. GIPHY goes through a small
   * Cloudflare Worker because api.giphy.com is blocked on some connections. Tenor remains optional.
   * A "cursor" carries each provider's paging token so "ver más" keeps going.
   * Items: {title,url,preview,provider}. */
  const httpsImg = (v) => { const s = String(v || '').trim(); return /^https:\/\//i.test(s) ? s : ''; };
  const GIPHY_PROXY = 'https://pwm-gif-search.lucasdonadio01.workers.dev';
  const GIF_FETCH_TIMEOUT = 5000;
  async function gifFetch(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), GIF_FETCH_TIMEOUT);
    try { return await fetch(url, { signal: controller.signal }); }
    finally { clearTimeout(timer); }
  }
  function gifKeys() { const k = (window.WM && WM.keys) || (window.PRB && PRB.keys) || {}; return { tenor: k.tenor || '' }; }
  const gifSearchAvailable = () => true;

  async function giphySearch(q, offset) {
    const u = new URL('/search', GIPHY_PROXY);
    u.searchParams.set('q', q); u.searchParams.set('offset', String(offset || 0));
    const r = await gifFetch(u); if (!r.ok) throw new Error('giphy ' + r.status);
    const d = await r.json();
    const items = (d.items || []).map((g) => ({
      title: g.title || 'GIF', provider: 'giphy', url: httpsImg(g.url), preview: httpsImg(g.preview),
    })).filter((x) => x.url && x.preview);
    return { items, next: d.next != null && d.next !== '' && Number.isFinite(Number(d.next)) ? Number(d.next) : null };
  }
  async function tenorSearch(q, pos, key) {
    const u = new URL('https://tenor.googleapis.com/v2/search');
    u.searchParams.set('key', key); u.searchParams.set('q', q); u.searchParams.set('client_key', 'pwm-prb');
    u.searchParams.set('limit', '24'); u.searchParams.set('media_filter', 'gif,tinygif'); u.searchParams.set('contentfilter', 'medium');
    if (pos) u.searchParams.set('pos', String(pos));
    const r = await gifFetch(u); if (!r.ok) throw new Error('tenor ' + r.status);
    const d = await r.json(); const mf = (g, k) => ((g.media_formats || {})[k] || {}).url;
    const items = (d.results || []).map((g) => ({
      title: g.content_description || g.title || 'GIF', provider: 'tenor',
      url: httpsImg(mf(g, 'gif')), preview: httpsImg(mf(g, 'tinygif') || mf(g, 'nanogif') || mf(g, 'gif')),
    })).filter((x) => x.url && x.preview);
    return { items, next: d.next || null };
  }
  function interleave(lists) {
    const out = [], seen = new Set(); let i = 0, more = true;
    while (more) { more = false; lists.forEach((l) => { if (i < l.length) { more = true; const it = l[i]; if (!seen.has(it.url)) { seen.add(it.url); out.push(it); } } }); i++; }
    return out;
  }
  async function gifSearch(query, cursor) {
    const q = String(query || '').trim().slice(0, 50);
    if (!q) return { items: [], cursor: null, hasMore: false };
    const keys = gifKeys(); const first = !cursor; const c = cursor || {};
    const jobs = [];
    if (first || c.giphy != null) jobs.push(giphySearch(q, first ? 0 : c.giphy).then((r) => ({ p: 'giphy', r })).catch(() => ({ p: 'giphy', r: null })));
    if (keys.tenor && (first || c.tenor != null)) jobs.push(tenorSearch(q, first ? '' : c.tenor, keys.tenor).then((r) => ({ p: 'tenor', r })).catch(() => ({ p: 'tenor', r: null })));
    const res = await Promise.all(jobs);
    const available = res.filter((o) => o.r);
    if (!available.length) throw new Error('gif providers unavailable');
    const items = interleave(available.map((o) => o.r.items));
    const nextCursor = {}; available.forEach((o) => { nextCursor[o.p] = o.r.next; });
    const hasMore = Object.values(nextCursor).some((v) => v != null && v !== '');
    return { items, cursor: hasMore ? nextCursor : null, hasMore };
  }

  const profileBackground = (function () {
    const DEFAULT_COLOR = '#16090b';
    const safeColor = (value, fallback) => /^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value) : fallback;
    const safeImage = (value) => {
      const src = String(value || '').trim();
      if (/^https:\/\//i.test(src)) return src;
      if (/^data:image\/(?:gif|png|jpeg|webp);base64,/i.test(src)) return src;
      return '';
    };
    const safeShade = (value) => Math.max(25, Math.min(85, parseInt(value, 10) || 62));

    function read(account, fallbackColor) {
      return {
        image: safeImage(account && account.profileBg),
        mode: account && account.profileBgMode === 'full' ? 'full' : 'banner',
        color: safeColor(account && account.profileBgColor, DEFAULT_COLOR),
        shade: safeShade(account && account.profileBgShade),
      };
    }

    function setVars(element, state) {
      if (!element) return;
      element.style.setProperty('--profile-bg-color', state.color);
      element.style.setProperty('--profile-bg-shade', String(state.shade / 100));
    }

    function apply(section, hero, account, fallbackColor) {
      const state = read(account, fallbackColor);
      section.classList.add('profile-section', `profile-section--${state.mode}`);
      section.style.setProperty('--c', safeColor(fallbackColor, '#ff0055'));
      hero.classList.add('phero--personalized');
      setVars(section, state);
      setVars(hero, state);
      if (state.image) {
        const target = state.mode === 'full' ? section : hero;
        const media = document.createElement('img');
        media.className = `profile-bg-media profile-bg-media--${state.mode}`;
        media.src = state.image;
        media.alt = '';
        media.setAttribute('aria-hidden', 'true');
        target.prepend(media);
      }
      return state;
    }

    const search = gifSearch; // GIPHY proxy + optional Tenor, shared with the avatar picker

    function open(store, userId, options = {}) {
      const account = store.getAccounts()[userId] || {};
      const state = read(account, options.color);
      let results = [];
      let gifCursor = null;
      let activeQuery = '';
      let el = document.getElementById('profile-customizer');
      if (!el) {
        el = document.createElement('div');
        el.id = 'profile-customizer';
        el.className = 'profile-customizer';
        document.body.appendChild(el);
      }
      el.innerHTML =
        `<div class="profile-customizer__scrim" data-pb-close></div>` +
        `<div class="profile-customizer__panel" role="dialog" aria-modal="true" aria-labelledby="pb-title">` +
        `<div class="profile-customizer__head"><div><h3 id="pb-title">Personalizá tu perfil</h3><p>Elegí dónde vive el fondo y hacelo bien tuyo.</p></div>` +
        `<button class="icon-btn" data-pb-close aria-label="Cerrar">${icon('close')}</button></div>` +
        `<div class="profile-bg-preview" id="pb-preview"><img class="profile-bg-preview__media" id="pb-preview-media" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="" aria-hidden="true" hidden><span>Vista previa</span></div>` +
        `<div class="profile-customizer__grid">` +
        `<section class="profile-customizer__group"><h4>Alcance</h4><div class="profile-bg-modes" role="group" aria-label="Dónde aplicar el fondo">` +
        `<button class="profile-bg-mode" data-pb-mode="banner">${icon('panorama')}<span><b>Solo portada</b><small>Arriba, junto a tu descripción.</small></span></button>` +
        `<button class="profile-bg-mode" data-pb-mode="full">${icon('fullscreen')}<span><b>Todo el perfil</b><small>Acompaña reseñas y estadísticas.</small></span></button></div></section>` +
        `<section class="profile-customizer__group"><h4>Color y contraste</h4><div class="profile-bg-color">` +
        `<label><span>Color base</span><input type="color" id="pb-color" value="${esc(state.color)}"></label>` +
        `<label class="profile-bg-shade"><span>Oscurecer imagen</span><input type="range" id="pb-shade" min="25" max="85" value="${state.shade}"><b id="pb-shade-value">${state.shade}%</b></label>` +
        `</div></section>` +
        `<section class="profile-customizer__group profile-customizer__group--wide"><div class="profile-customizer__title"><h4>Imagen o GIF ultrawide</h4>` +
        `<div><button class="btn btn--soft btn--xs" id="pb-upload">${icon('upload')} Subir</button>` +
        `<button class="btn btn--soft btn--xs" id="pb-remove">${icon('hide_image')} Usar solo color</button></div></div>` +
        `<label class="profile-bg-url"><span>También podés pegar un enlace directo</span><input id="pb-url" type="url" placeholder="https://…/fondo.gif" value="${esc(state.image && !state.image.startsWith('data:') ? state.image : '')}"></label>` +
        `<div class="profile-gif-search"><label class="search"><span class="material-symbols-rounded">search</span><input id="pb-query" type="search" maxlength="60" placeholder="Buscar GIFs: cine, galaxia, lluvia…"></label>` +
        `<button class="btn btn--soft" id="pb-search">${icon('gif_box')} Buscar</button></div>` +
        `<div class="profile-gif-results" id="pb-results"><p>Buscá un GIF en GIPHY, o subí el tuyo.</p></div>` +
        `<button class="btn btn--soft btn--xs profile-gif-more" id="pb-more" hidden>${icon('expand_more')} Ver más GIFs</button>` +
        `<p class="gif-attribution">Powered by <strong>GIPHY</strong></p>` +
        `</section></div>` +
        `<div class="profile-customizer__actions"><button class="btn btn--soft" data-pb-close>Cancelar</button>` +
        `<button class="btn btn--accent" id="pb-save">${icon('check')} Guardar fondo</button></div></div>`;
      el.hidden = false;
      document.body.style.overflow = 'hidden';

      const preview = el.querySelector('#pb-preview');
      const urlInput = el.querySelector('#pb-url');
      const close = () => {
        el.hidden = true;
        el.innerHTML = '';
        document.body.style.overflow = '';
        document.removeEventListener('keydown', onKey);
      };
      const onKey = (event) => { if (event.key === 'Escape') close(); };
      document.addEventListener('keydown', onKey);
      el.querySelectorAll('[data-pb-close]').forEach((button) => button.addEventListener('click', close));

      const refresh = () => {
        setVars(preview, state);
        const media = el.querySelector('#pb-preview-media');
        if (state.image) {
          if (media.src !== state.image) media.src = state.image;
          media.hidden = false;
        } else {
          media.hidden = true;
          media.removeAttribute('src');
        }
        preview.classList.toggle('is-full', state.mode === 'full');
        preview.classList.toggle('has-image', !!state.image);
        el.querySelectorAll('[data-pb-mode]').forEach((button) => button.classList.toggle('is-on', button.dataset.pbMode === state.mode));
        el.querySelector('#pb-shade-value').textContent = `${state.shade}%`;
      };
      el.querySelectorAll('[data-pb-mode]').forEach((button) => button.addEventListener('click', () => {
        state.mode = button.dataset.pbMode;
        refresh();
      }));
      el.querySelector('#pb-color').addEventListener('input', (event) => { state.color = event.target.value; refresh(); });
      el.querySelector('#pb-shade').addEventListener('input', (event) => { state.shade = safeShade(event.target.value); refresh(); });
      el.querySelector('#pb-upload').addEventListener('click', () => pickBackground((data) => {
        state.image = data;
        urlInput.value = '';
        refresh();
      }));
      el.querySelector('#pb-remove').addEventListener('click', () => {
        state.image = '';
        urlInput.value = '';
        refresh();
      });
      urlInput.addEventListener('change', () => {
        const next = safeImage(urlInput.value);
        if (urlInput.value.trim() && !next) {
          toast('Pegá un enlace directo que empiece con https://', 'bad');
          urlInput.value = state.image.startsWith('https://') ? state.image : '';
          return;
        }
        state.image = next;
        refresh();
      });

      const drawResults = (busy, message, append = false) => {
        const host = el.querySelector('#pb-results');
        const more = el.querySelector('#pb-more');
        more.hidden = true;
        if (busy) {
          if (!append) host.innerHTML = `<p>${icon('hourglass_top')} Buscando GIFs…</p>`;
          host.setAttribute('aria-busy', 'true');
          return;
        }
        host.removeAttribute('aria-busy');
        if (message) { host.innerHTML = `<p>${esc(message)}</p>`; return; }
        host.innerHTML = results.map((item, index) =>
          `<button class="profile-gif-result" data-pb-gif="${index}" title="${esc(item.title)}">` +
          `<img src="${esc(item.preview)}" alt="${esc(item.title)}" loading="lazy"><span>${esc(item.title)}</span></button>`
        ).join('');
        host.querySelectorAll('[data-pb-gif]').forEach((button) => button.addEventListener('click', () => {
          const item = results[Number(button.dataset.pbGif)];
          state.image = item.url;
          urlInput.value = item.url;
          host.querySelectorAll('.profile-gif-result').forEach((node) => node.classList.toggle('is-on', node === button));
          refresh();
        }));
        more.hidden = gifCursor == null;
      };
      const runSearch = async (append = false) => {
        const query = el.querySelector('#pb-query').value.trim();
        if (!query) { el.querySelector('#pb-query').focus(); return; }
        if (!append || query !== activeQuery) {
          activeQuery = query;
          gifCursor = null;
          results = [];
        }
        drawResults(true, '', append);
        try {
          const page = await gifSearch(query, append ? gifCursor : null);
          const seen = new Set(results.map((item) => item.url));
          results = results.concat(page.items.filter((item) => !seen.has(item.url)));
          gifCursor = page.cursor;
          drawResults(false, results.length ? '' : 'No encontré GIFs con esa búsqueda. Probá con otra palabra.');
          if (append) el.querySelector('#pb-results').scrollTo({ top: el.querySelector('#pb-results').scrollHeight, behavior: 'smooth' });
        } catch {
          drawResults(false, 'No pude buscar ahora. Igual podés subir un GIF o pegar un enlace.');
        }
      };
      el.querySelector('#pb-search').addEventListener('click', () => runSearch(false));
      el.querySelector('#pb-more').addEventListener('click', () => runSearch(true));
      el.querySelector('#pb-query').addEventListener('keydown', (event) => {
        if (event.key === 'Enter') { event.preventDefault(); runSearch(false); }
      });
      el.querySelector('#pb-save').addEventListener('click', () => {
        accounts.patch(store, userId, {
          profileBg: state.image || null,
          profileBgMode: state.mode,
          profileBgColor: state.color,
          profileBgShade: state.shade,
        });
        close();
        if (typeof options.onSave === 'function') options.onSave();
        toast('Fondo del perfil actualizado ✓');
      });
      refresh();
    }

    return { read, apply, open, search };
  })();

  /* ============================================================ board → image (social export)
   * Hand-drawn on a canvas instead of screenshotting the DOM: the goal is a clean, minimal
   * social card (square or story), not a photo of the app's UI. No library, no network.
   * opts = { title, subtitle, brand, rows:[{label,color,items:[{title,img}]}], format, bg, ink, accent, fileName }
   */
  const boardImageCache = new Map();
  function loadImg(src) {
    if (!src) return Promise.resolve(null);
    if (boardImageCache.has(src)) return boardImageCache.get(src);
    const pending = new Promise((res) => {
      const sources = [src];
      try {
        const remote = new URL(src, window.location.href);
        if (/^https?:$/.test(remote.protocol) && remote.origin !== window.location.origin) {
          // Poster CDNs usually render fine in CSS but omit the CORS header canvas needs.
          // wsrv returns the same public artwork with CORS enabled, so the PNG keeps its covers.
          sources.push(`https://wsrv.nl/?url=${encodeURIComponent(remote.href)}&output=jpg&q=90`);
        }
      } catch {}
      const tryNext = () => {
        const next = sources.shift();
        if (!next) return res(null);
        const im = new Image();
        im.crossOrigin = 'anonymous';
        im.onload = () => res(im);
        im.onerror = tryNext;
        im.src = next;
      };
      tryNext();
    });
    boardImageCache.set(src, pending);
    return pending;
  }
  function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }
  function fitText(ctx, text, max) {
    let t = text;
    if (ctx.measureText(t).width <= max) return t;
    while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1);
    return t + '…';
  }

  async function renderBoardImage(opts) {
    const story = opts.format === 'story';
    const W = 1080, H = story ? 1920 : 1080;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d');
    const bg = opts.bg || '#0d0303';
    const ink = opts.ink || '#eff8ff';
    const accent = opts.accent || '#bbef1f';

    // ground + a very soft accent bloom in two corners
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    const bloom = (x, y, r, color, a) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, color + a); g.addColorStop(1, color + '00');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    };
    bloom(120, 90, 700, accent, '1f');
    bloom(W - 90, H - 60, 760, accent, '14');

    const P = 68;
    let y = P + 16;

    ctx.textBaseline = 'top';
    ctx.fillStyle = accent;
    ctx.font = '700 26px "JetBrains Mono", monospace';
    ctx.fillText(String(opts.brand || '').toUpperCase(), P, y);
    y += 46;

    ctx.fillStyle = ink;
    ctx.font = `900 ${story ? 84 : 72}px Archivo, system-ui, sans-serif`;
    ctx.fillText(fitText(ctx, opts.title || 'Tier list', W - P * 2), P, y);
    y += story ? 96 : 84;

    if (opts.subtitle) {
      ctx.fillStyle = 'rgba(239,248,255,.55)';
      ctx.font = '500 30px Archivo, system-ui, sans-serif';
      ctx.fillText(fitText(ctx, opts.subtitle, W - P * 2), P, y);
      y += 52;
    }
    y += 14;

    const footerH = 78;
    const rows = opts.rows.filter((r) => r.items.length) .length ? opts.rows : opts.rows;
    const avail = H - y - footerH - P;
    const gap = 14;
    const rowH = Math.max(96, Math.min(story ? 260 : 190, (avail - gap * (rows.length - 1)) / Math.max(1, rows.length)));

    // preload every poster once
    const imgs = await Promise.all(rows.map((r) => Promise.all(r.items.map((it) => loadImg(it.img)))));

    const labelW = 176;
    rows.forEach((row, ri) => {
      const top = y + ri * (rowH + gap);
      if (top + rowH > H - footerH - P + 8) return;

      // label block
      ctx.save();
      roundRect(ctx, P, top, labelW, rowH, 20);
      ctx.fillStyle = row.color; ctx.fill();
      ctx.clip();
      ctx.fillStyle = 'rgba(0,0,0,.82)';
      ctx.textAlign = 'center';
      let fs = 40;
      ctx.font = `900 ${fs}px Archivo, system-ui, sans-serif`;
      while (fs > 18 && ctx.measureText(row.label).width > labelW - 24) { fs -= 2; ctx.font = `900 ${fs}px Archivo, system-ui, sans-serif`; }
      ctx.textBaseline = 'middle';
      ctx.fillText(row.label, P + labelW / 2, top + rowH / 2);
      ctx.restore();
      ctx.textAlign = 'left'; ctx.textBaseline = 'top';

      // posters
      const trackX = P + labelW + 14;
      const trackW = W - P - trackX;
      const ph = rowH - 18;
      const pw = Math.round(ph * (2 / 3));
      const step = pw + 10;
      const fits = Math.max(1, Math.floor((trackW + 10) / step));
      const items = row.items.slice(0, fits);
      const rest = row.items.length - items.length;

      ctx.save();
      roundRect(ctx, trackX, top, trackW, rowH, 20);
      ctx.fillStyle = 'rgba(255,255,255,.035)'; ctx.fill();
      ctx.strokeStyle = 'rgba(239,248,255,.10)'; ctx.lineWidth = 2; ctx.stroke();
      ctx.restore();

      items.forEach((it, ii) => {
        const x = trackX + 12 + ii * step;
        const py = top + 9;
        ctx.save();
        roundRect(ctx, x, py, pw, ph, 10);
        ctx.clip();
        const im = imgs[ri][ii];
        if (im) {
          const s = Math.max(pw / im.width, ph / im.height);
          ctx.drawImage(im, x + (pw - im.width * s) / 2, py + (ph - im.height * s) / 2, im.width * s, im.height * s);
        } else {
          const g = ctx.createLinearGradient(x, py, x + pw, py + ph);
          g.addColorStop(0, 'rgba(255,255,255,.14)'); g.addColorStop(1, 'rgba(255,255,255,.05)');
          ctx.fillStyle = g; ctx.fillRect(x, py, pw, ph);
          ctx.fillStyle = 'rgba(239,248,255,.72)';
          ctx.font = '700 16px Archivo, system-ui, sans-serif';
          const words = String(it.title || '').split(' ');
          let line = '', ly = py + 12;
          words.forEach((w) => {
            const test = line ? line + ' ' + w : w;
            if (ctx.measureText(test).width > pw - 16) { ctx.fillText(line, x + 8, ly); ly += 20; line = w; }
            else line = test;
          });
          if (line && ly < py + ph - 16) ctx.fillText(fitText(ctx, line, pw - 16), x + 8, ly);
        }
        ctx.restore();
      });
      if (rest > 0) {
        ctx.fillStyle = 'rgba(239,248,255,.5)';
        ctx.font = '700 24px "JetBrains Mono", monospace';
        ctx.textAlign = 'right';
        ctx.fillText('+' + rest, W - P - 14, top + rowH / 2 - 12);
        ctx.textAlign = 'left';
      }
    });

    // footer
    ctx.fillStyle = 'rgba(239,248,255,.34)';
    ctx.font = '500 24px "JetBrains Mono", monospace';
    const stamp = new Date().toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' });
    ctx.fillText(stamp, P, H - P - 30);
    ctx.textAlign = 'right';
    ctx.fillStyle = accent;
    ctx.fillText(String(opts.brand || '').toUpperCase(), W - P, H - P - 30);
    ctx.textAlign = 'left';

    return cv;
  }

  async function shareBoardImage(opts) {
    const cv = await renderBoardImage(opts);
    const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
    if (!blob) { toast('No pude generar la imagen.', 'bad'); return; }
    const name = (opts.fileName || 'tier') .replace(/[^a-z0-9\-_]+/gi, '-').toLowerCase() + '.png';
    const file = new File([blob], name, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: opts.title }); return 'shared'; }
      catch (e) { if (e && e.name === 'AbortError') return 'cancel'; }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return 'downloaded';
  }

  /** Format picker + preview, then share/download. */
  function openShareBoard(host, build) {
    let format = 'square';
    const el = host;
    const draw = (busy) => {
      el.innerHTML =
        `<div class="confirm__scrim" data-cancel></div><div class="confirm__card">` +
        `<div class="confirm__title">Compartir la tier</div>` +
        `<p class="confirm__text">Se arma una imagen limpia con las filas y las portadas. Si tu teléfono lo permite se abre el menú de compartir; si no, se descarga.</p>` +
        `<div class="shfmt">` +
        `<button class="shfmt__opt${format === 'square' ? ' is-on' : ''}" data-fmt="square"><span class="shfmt__box shfmt__box--sq"></span>Cuadrado<small>1080×1080 · feed</small></button>` +
        `<button class="shfmt__opt${format === 'story' ? ' is-on' : ''}" data-fmt="story"><span class="shfmt__box shfmt__box--st"></span>Story<small>1080×1920 · vertical</small></button>` +
        `</div>` +
        `<div class="confirm__actions"><button class="btn btn--soft" data-cancel>Cancelar</button>` +
        `<button class="btn btn--accent" data-go ${busy ? 'disabled' : ''}>${icon(busy ? 'hourglass_top' : 'ios_share')} ${busy ? 'Armando…' : 'Generar'}</button></div></div>`;
      el.querySelectorAll('[data-cancel]').forEach((b) => b.addEventListener('click', () => (el.hidden = true)));
      el.querySelectorAll('[data-fmt]').forEach((b) => b.addEventListener('click', () => { format = b.dataset.fmt; draw(); }));
      el.querySelector('[data-go]').addEventListener('click', async () => {
        draw(true);
        try {
          const res = await shareBoardImage({ ...build(), format });
          el.hidden = true;
          if (res === 'downloaded') toast('Imagen descargada ✓');
          else if (res === 'shared') toast('¡Compartida! ✓');
        } catch (e) {
          console.warn(e);
          el.hidden = true;
          toast('No pude generar la imagen.', 'bad');
        }
      });
    };
    draw();
    el.hidden = false;
  }

  /* ============================================================ score entry
   * Clicking on the stars only lands on halves. Tapping the NUMBER swaps it for
   * a field where you type the exact score (3.8, 4.2…). Same widget in both
   * apps, so it lives here.
   *
   * `halfStep` is the other half of the feature: charts and filters group by
   * half a star, so without rounding a 3.8 would fall between bars and vanish
   * from "Cómo puntuás".
   */
  const SCORE_MAX = 5;
  const clampScore = (n) => Math.min(SCORE_MAX, Math.max(0, n));
  /* One decimal is the resolution the field accepts; more would be noise. */
  const roundScore = (n) => Math.round(clampScore(n) * 10) / 10;
  const halfStep = (n) => Math.round(clampScore(Number(n) || 0) * 2) / 2;

  function wireScoreEntry(numEl, getValue, apply) {
    if (!numEl) return;
    numEl.classList.add('stars-value--editable');
    numEl.tabIndex = 0;
    numEl.setAttribute('role', 'button');
    numEl.title = 'Tocá para escribir el puntaje exacto';
    numEl.setAttribute('aria-label', 'Escribir el puntaje exacto');

    let open = false;

    function start() {
      if (open) return;
      open = true;
      /* Marca para que el redibujado de las estrellas no pise el campo abierto. */
      numEl.dataset.editing = '1';
      const current = Number(getValue()) || 0;
      const prev = numEl.textContent;
      numEl.textContent = '';
      const input = document.createElement('input');
      /* Texto y no `number`: un input numérico devuelve '' ante cualquier cosa
         que considere inválida, así que un typo como 'abc' o la coma decimal
         terminaban borrando el puntaje en vez de rechazarse. Acá se parsea a
         mano y se distingue vacío (borrar) de ilegible (dejar como estaba). */
      input.type = 'text';
      input.className = 'stars-value__input';
      input.inputMode = 'decimal';
      input.autocomplete = 'off';
      input.maxLength = 4;
      input.value = current ? String(current) : '';
      input.setAttribute('aria-label', 'Puntaje exacto, de 0 a 5');
      numEl.appendChild(input);
      input.focus();
      input.select();

      let done = false;
      const finish = (save) => {
        if (done) return;
        done = true;
        open = false;
        delete numEl.dataset.editing;
        /* Campo vacío = sacar el puntaje, igual que el botón de limpiar. */
        const raw = input.value.trim();
        input.remove();
        if (!save) { numEl.textContent = prev; return; }
        if (raw === '') { apply(0); return; }
        const parsed = Number(raw.replace(',', '.'));
        if (!Number.isFinite(parsed)) { numEl.textContent = prev; return; }
        apply(roundScore(parsed));
      };

      input.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); finish(true); }
        if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      });
      input.addEventListener('blur', () => finish(true));
      /* El widget de estrellas escucha punteros: sin esto, tocar el campo
         puntúa por posición y pisa lo que estabas escribiendo. */
      ['pointerdown', 'pointerup', 'click'].forEach((type) =>
        input.addEventListener(type, (e) => e.stopPropagation())
      );
    }

    numEl.addEventListener('click', (e) => { e.stopPropagation(); start(); });
    numEl.addEventListener('pointerdown', (e) => e.stopPropagation());
    numEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); start(); }
    });
  }

  /* ============================================================ buscador (la lupa del header)
   * Compara sin tildes, mayúsculas ni signos: "senor anillos" encuentra "El señor de los anillos"
   * y "spiderman" encuentra "Spider-Man". */
  const fold = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC')
    .toLowerCase().replace(/['’‘´`]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  /** Qué tan bien pega lo escrito con un título: 0 = nada, 5 = idéntico. `also` suma autor o director. */
  function matchScore(query, title, also) {
    const q = fold(query), t = fold(title);
    if (!q) return 0;
    if (t === q) return 5;
    if (t.startsWith(q)) return 4;
    const tokens = q.split(' '), words = t.split(' ');
    const allIn = (list) => tokens.every((tok) => list.some((w) => w.startsWith(tok)));
    if (allIn(words)) return 3;
    const tight = q.replace(/ /g, '');
    if (tight.length > 3 && t.replace(/ /g, '').includes(tight)) return 2;   // "spiderman" ↔ "Spider-Man"
    return also && allIn([...words, ...fold(also).split(' ')]) ? 1 : 0;
  }

  /* Acá vive sólo la interfaz. Cada app pasa lo que ya tiene (`local`, sale al instante), dónde
   * buscar el resto (`remote`, por red) y qué hacer con lo elegido (`onPick`).
   * Cada resultado es { key, title, meta, thumb, score, load }: `load` devuelve el ítem y puede
   * tardar (baja la ficha). Si mientras tanto seguís escribiendo o cerrás, no se abre nada. */
  function openFinder(opts) {
    if (document.getElementById('finder')) return;
    const opener = document.activeElement;
    const el = document.createElement('div');
    el.id = 'finder';
    el.className = 'addfilm finder';
    el.innerHTML =
      `<div class="addfilm__scrim" data-fclose></div>` +
      `<div class="addfilm__panel" role="dialog" aria-modal="true" aria-labelledby="finder-title">` +
      `<div class="addfilm__head"><h3 id="finder-title">Buscador</h3><button type="button" class="icon-btn" data-fclose aria-label="Cerrar">${icon('close')}</button></div>` +
      `<label class="search search--lg">${icon('search')}<input id="finder-input" type="search" enterkeyhint="search" placeholder="${esc(opts.placeholder)}" aria-label="${esc(opts.placeholder)}" ` +
      `autocomplete="off" autocorrect="off" spellcheck="false" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="finder-results"></label>` +
      `<div class="addfilm__results" id="finder-results" role="listbox" aria-label="Resultados"></div></div>`;
    document.body.appendChild(el);
    document.body.style.overflow = 'hidden';
    const input = el.querySelector('#finder-input'), results = el.querySelector('#finder-results');
    const touch = window.matchMedia('(pointer: coarse)').matches;

    let local = [], remote = [], status = 'idle', active = 0, timer = null;
    let searchSeq = 0, openSeq = 0;
    // Mientras llega la búsqueda nueva, los resultados viejos quedan apagados: no se pueden elegir.
    const pickable = () => (status === 'loading' ? local : [...local, ...remote]);

    const rowHTML = (r, i, stale) =>
      `<button type="button" class="af-res finder__row" role="option" tabindex="-1" aria-selected="false" ` +
      (stale ? 'disabled' : `id="finder-opt-${i}" data-i="${i}"`) + `>` +
      `<span class="af-res__poster" style="background:${esc(r.thumb)}"></span>` +
      `<span class="af-res__body"><span class="af-res__title">${esc(r.title)}</span><span class="af-res__meta">${esc(r.meta)}</span></span>` +
      `<span class="finder__end">${typeof r.score === 'number' ? `<span class="finder__score">${icon('star')}${r.score.toFixed(1)}</span>` : icon('rate_review')}</span></button>`;

    function setActive(i, reveal) {
      const list = pickable();
      active = list.length ? (i + list.length) % list.length : 0;
      results.querySelectorAll('[data-i]').forEach((b) => b.setAttribute('aria-selected', String(+b.dataset.i === active)));
      const on = results.querySelector(`#finder-opt-${active}`);
      if (on) input.setAttribute('aria-activedescendant', on.id); else input.removeAttribute('aria-activedescendant');
      if (on && reveal) on.scrollIntoView({ block: 'nearest' });
    }

    function paint() {
      const q = input.value.trim();
      const loading = status === 'loading';
      const label = (text) => `<p class="finder__label">${esc(text)}</p>`;
      const hint = (text) => `<p class="addfilm__hint" role="status">${esc(text)}</p>`;
      let html = '';
      if (local.length) html += label(opts.localLabel) + local.map((r, i) => rowHTML(r, i, false)).join('');
      if (loading || remote.length) html += label(loading ? 'Buscando…' : local.length ? 'Más resultados' : 'Resultados');
      html += remote.map((r, i) => rowHTML(r, local.length + i, loading)).join('');
      if (!q) html += hint(opts.hint);
      else if (status === 'idle' && !local.length) html += hint('Escribí al menos 2 letras…');
      else if (status === 'error') html += hint('No pude buscar. Revisá la conexión y probá de nuevo.');
      else if (status === 'done' && !local.length && !remote.length) html += hint(`No encontré nada con “${q}”. Probá escribirlo distinto.`);
      results.innerHTML = html;
      input.setAttribute('aria-expanded', String(pickable().length > 0));
      setActive(active, false);
    }

    function run() {
      clearTimeout(timer);
      const mine = ++searchSeq;
      openSeq++;                                  // escribir cancela la ficha que se estaba abriendo
      const q = input.value.trim();
      local = q ? opts.local(q) : [];
      active = 0;
      if (q.length < 2) { remote = []; status = 'idle'; results.scrollTop = 0; paint(); return; }
      status = 'loading';
      results.scrollTop = 0;
      paint();
      timer = setTimeout(async () => {
        let found = null;
        try { found = await opts.remote(q); } catch {}
        if (mine !== searchSeq) return;           // ya se escribió otra cosa: esta respuesta llegó tarde
        const seen = new Set(local.map((r) => r.key));
        remote = (found || []).filter((r) => !seen.has(r.key) && seen.add(r.key));
        status = found ? 'done' : 'error';
        paint();
      }, 250);
    }

    async function pick(i) {
      const row = pickable()[i];
      if (!row) return;
      const mine = ++openSeq;
      const end = results.querySelector(`[data-i="${i}"] .finder__end`);
      const before = end ? end.innerHTML : '';
      try {
        const pending = row.load();
        if (end && pending && typeof pending.then === 'function') end.innerHTML = icon('hourglass_top');
        const item = await pending;
        if (mine !== openSeq) { if (end) end.innerHTML = before; return; }
        close();
        opts.onPick(item);
      } catch {
        if (end) end.innerHTML = before;
        if (mine === openSeq) toast('No pude abrir la ficha. Probá de nuevo.', 'bad');
      }
    }

    function close() {
      clearTimeout(timer);
      searchSeq++; openSeq++;
      document.removeEventListener('keydown', onEsc);
      el.remove();
      document.body.style.overflow = '';
      if (opener && opener.isConnected) opener.focus({ preventScroll: true });
    }
    function onEsc(e) { if (e.key === 'Escape') { e.preventDefault(); close(); } }

    input.addEventListener('input', run);
    input.addEventListener('keydown', (e) => {
      if (e.isComposing) return;                  // Enter confirma el teclado japonés, no elige
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive(active + 1, true); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active - 1, true); }
      else if (e.key === 'Enter') { e.preventDefault(); if (touch) input.blur(); else pick(active); }   // en el celu, "Buscar" baja el teclado
    });
    results.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) pick(+b.dataset.i); });
    results.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      const b = e.target.closest('[data-i]');
      if (b && +b.dataset.i !== active) setActive(+b.dataset.i, false);
    });
    results.addEventListener('touchmove', () => input.blur(), { passive: true });   // al recorrer la lista, el teclado deja de taparla
    el.querySelectorAll('[data-fclose]').forEach((b) => b.addEventListener('click', close));
    document.addEventListener('keydown', onEsc);
    paint();
    input.focus();                                // dentro del toque, sin demora: si no, el iPhone no abre el teclado
  }

  return {
    icon, esc, toast,
    openFinder, matchScore, fold,
    motion,
    wireScoreEntry, halfStep, roundScore,
    rampAt, autoColor, tierRows, normalizeRows, newRowId, openRowEditor,
    accounts, activity, sha256, pinPad, DEFAULT_PIN,
    pickPhoto, pickGif, pickBackground, openCropper, profileBackground, MAX_UPLOAD, MAX_GIF_UPLOAD,
    pickReviewPics, pickCover, openLightbox, shrinkImage, MAX_REVIEW_PICS,
    shareLink, appUrl,
    renderBoardImage, shareBoardImage, openShareBoard,
  };
})();
