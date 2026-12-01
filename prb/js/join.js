/* PRB — unión única de lo guardado en cada dispositivo con la nube.
 *
 * Entre el 25/07/2026 y fines de noviembre Libritos funcionó sin conexión a Supabase: cada celular y
 * cada compu guardó lo suyo aparte. Antes de volver a leer de la nube (que REEMPLAZA lo local) hay
 * que sumar las dos partes, una sola vez por dispositivo. `store.js` decide cuándo; acá está sólo
 * el cálculo, sin red ni pantalla, para poder probarlo solo.
 *
 * Reglas: nunca se borra nada de la nube, y repetir la unión no cambia el resultado.
 */
window.PRB = window.PRB || {};

PRB.join = (function () {
  // Todo lo escrito en el dispositivo desde acá no llegó nunca a la nube.
  const CUT = Date.parse('2026-07-25T00:00:00Z');
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const empty = (v) => v === null || v === undefined || v === '';
  const time = (e) => Date.parse((e && e.updatedAt) || 0) || 0;
  const blank = (e) => typeof e.rating !== 'number' && !e.review && !e.liked && !e.tier;

  // Igualdad de contenido: la base reordena las claves, así que comparar el texto no sirve.
  function same(a, b) {
    if (a === b || (empty(a) && empty(b))) return true;
    if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => same(v, b[i]));
    if (!isObj(a) || !isObj(b)) return false;
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => same(a[k], b[k]));
  }

  // Misma persona y mismo libro en los dos lados: manda lo más nuevo, y lo que ahí esté vacío se
  // completa con lo otro. Perder un puntaje es peor que tener que volver a borrarlo.
  function entry(theirs, mine) {
    const [a, b] = time(mine) > time(theirs) ? [mine, theirs] : [theirs, mine];
    return {
      rating: typeof a.rating === 'number' ? a.rating : typeof b.rating === 'number' ? b.rating : null,
      review: a.review || b.review || '',
      liked: !!(a.liked || b.liked),
      tier: a.tier || b.tier || null,
      updatedAt: a.updatedAt || b.updatedAt || null,
    };
  }

  // La lectura no guarda fecha de cambio: gana la más avanzada y se completa con la otra.
  const progress = (r) => ({ read: 2, reading: 1 }[r.status] || 0) * 1e6 + (r.page || 0);
  function reading(theirs, mine) {
    const [a, b] = progress(mine) > progress(theirs) ? [mine, theirs] : [theirs, mine];
    const out = { ...b };
    Object.keys(a).forEach((k) => { if (!empty(a[k]) || !(k in out)) out[k] = a[k]; });
    return out;
  }

  // Suma dos mapas anidados. Si los dos tienen el mismo dato, queda el de la nube.
  function deep(theirs, mine) {
    if (empty(theirs)) return mine;
    if (!isObj(theirs) || !isObj(mine)) return theirs;
    const out = { ...theirs };
    Object.keys(mine).forEach((k) => { out[k] = k in out ? deep(out[k], mine[k]) : mine[k]; });
    return out;
  }
  const byId = (theirs, mine) => {
    const have = new Set(theirs.map((x) => x.id));
    return [...theirs, ...mine.filter((x) => x && x.id && !have.has(x.id))];
  };

  const RULES = {
    extra_books: byId,
    tierlists: byId,
    order: (theirs, mine) => [...theirs, ...mine.filter((id) => !theirs.includes(id))],
    reading(theirs, mine, writers) {
      const out = { ...theirs };
      Object.entries(mine).forEach(([book, people]) => {
        out[book] = { ...(out[book] || {}) };
        Object.entries(people || {}).forEach(([uid, r]) => {
          if (!out[book][uid]) out[book][uid] = r;
          // De los demás sólo puede haber una copia vieja: se corrige únicamente a quien usó este dispositivo.
          else if (writers.has(uid)) out[book][uid] = reading(out[book][uid], r);
        });
      });
      return out;
    },
    reviewgif: deep, reviewlikes: deep, tierdata: deep, tierrows: deep, covers: deep,
  };

  /** `local` y `cloud` = { state, settings, accounts }. `me` = quien usa este dispositivo.
   *  Devuelve SÓLO lo que le falta a la nube; todo vacío = ya está unido. */
  function missing(local, cloud, me) {
    const writers = new Set(me ? [me] : []), seen = new Set(writers);
    const each = (fn) => Object.entries(local.state || {}).forEach(([book, people]) =>
      Object.entries(people || {}).forEach(([uid, e]) => { if (e) fn(book, uid, e); }));
    each((book, uid, e) => { if (time(e) >= CUT) writers.add(uid); if (!blank(e)) seen.add(uid); });
    Object.values((local.settings || {}).reading || {}).forEach((people) => Object.keys(people || {}).forEach((uid) => seen.add(uid)));

    const rows = [];
    each((book, uid, mine) => {
      const theirs = ((cloud.state || {})[book] || {})[uid];
      let out = null;
      if (!theirs) out = blank(mine) ? null : mine;
      else if (time(mine) >= CUT) out = entry(theirs, mine);   // lo anterior al corte es copia de la nube
      const fields = ['rating', 'review', 'liked', 'tier'];
      if (out && !(theirs && fields.every((k) => same(out[k] || null, theirs[k] || null)))) rows.push({ book, uid, ...out });
    });

    const settings = {};
    Object.entries(local.settings || {}).forEach(([key, mine]) => {
      if (empty(mine)) return;
      const theirs = (cloud.settings || {})[key];
      let out = theirs;
      if (empty(theirs)) out = mine;
      else if (RULES[key] && Array.isArray(theirs) === Array.isArray(mine)) out = RULES[key](theirs, mine, writers);
      if (!same(out, theirs)) settings[key] = out;
    });

    // Una cuenta creada en Libritos mientras estuvo desconectado existe sólo en ese dispositivo.
    const have = cloud.accounts || {};
    const lost = Object.entries(local.accounts || {}).filter(([id, a]) => a && !have[id] && seen.has(id));
    const accounts = lost.length ? { ...have, ...Object.fromEntries(lost) } : null;

    return { rows, settings, accounts, total: rows.length + Object.keys(settings).length + lost.length };
  }

  return { missing, CUT };
})();
