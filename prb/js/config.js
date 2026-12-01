/* PRB — client config. Shared cloud store via Supabase (publishable key only; secret never here).
 * Same project/table as PWM, namespaced with app='prb'. */
window.PRB = window.PRB || {};
// GIF search uses GIPHY through the shared Cloudflare Worker. Tenor stays optional.
PRB.keys = { tenor: '', googlebooks: 'AIzaSyDr-xp0-Wvx0RKbV7RL6qmeKHZ5jGPqPkM' };

// OJO: sin este bloque Libritos guarda sólo en cada dispositivo y nadie ve lo de los demás, sin dar
// ningún error. Ya pasó (25/07 → 30/11/2026): no borrarlo al tocar este archivo.
PRB.supabase = {
  url: 'https://kcqrcyxzuskgnxnplbxb.supabase.co',
  key: 'sb_publishable_SGd6YSFMKYd_8t_uaXm-sQ_AXvawyJX',
  app: 'prb',
};

// Live book search + add (Open Library, no key needed) + Google Books (optional key).
PRB.bookId = (key) => 'x-' + String(key).replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
PRB.api = {
  async search(query) {
    if (!query || query.trim().length < 2) return [];
    const q = query.trim();
    const cleanIsbn = q.replace(/[-\s]/g, '');
    const isIsbn = /^(978|979)?\d{9}[\dxX]$/i.test(cleanIsbn);

    if (isIsbn) {
      // 1. Try Open Library direct ISBN lookup
      try {
        const r = await fetch(`https://openlibrary.org/isbn/${cleanIsbn}.json`);
        if (r.ok) {
          const d = await r.json();
          if (d.title) {
            let author = '';
            if (d.authors && d.authors[0] && d.authors[0].key) {
              try {
                const ar = await fetch(`https://openlibrary.org${d.authors[0].key}.json`);
                if (ar.ok) author = (await ar.json()).name || '';
              } catch {}
            }
            const cover = d.covers && d.covers[0] ? `https://covers.openlibrary.org/b/id/${d.covers[0]}-M.jpg` : null;
            const workKey = d.works && d.works[0] ? d.works[0].key : `/isbn/${cleanIsbn}`;
            return [{
              key: workKey,
              title: d.title,
              author,
              year: d.publish_date ? parseInt(d.publish_date, 10) || null : null,
              cover,
              subjects: d.subjects || [],
            }];
          }
        }
      } catch {}

      // 2. Fallback: Google Books API (CORS-friendly, covers publishers OL misses)
      try {
        const gbUrl = new URL('https://www.googleapis.com/books/v1/volumes');
        gbUrl.searchParams.set('q', `isbn:${cleanIsbn}`);
        gbUrl.searchParams.set('country', 'AR');
        if (PRB.keys.googlebooks) gbUrl.searchParams.set('key', PRB.keys.googlebooks);
        const g = await fetch(gbUrl);
        if (g.ok) {
          const gd = await g.json();
          if (gd.totalItems > 0 && gd.items && gd.items[0]) {
            const info = gd.items[0].volumeInfo;
            const authors = info.authors || [];
            const cover = info.imageLinks ? info.imageLinks.thumbnail.replace(/^http:/, 'https:') : null;
            const year = info.publishedDate ? parseInt(info.publishedDate, 10) || null : null;
            return [{
              key: `/googlebooks/${gd.items[0].id}`,
              title: info.title || '',
              author: authors[0] || '',
              year,
              cover,
              subjects: info.categories || [],
              description: info.description || '',
              publisher: info.publisher || '',
            }];
          }
        }
      } catch {}
    }

    const u = new URL('https://openlibrary.org/search.json');
    u.searchParams.set('q', isIsbn ? `isbn:${cleanIsbn}` : q);
    u.searchParams.set('fields', 'key,title,author_name,first_publish_year,cover_i,subject');
    u.searchParams.set('limit', '12');
    const r = await fetch(u);
    if (!r.ok) throw new Error('openlibrary ' + r.status);   // que se note que falló, en vez de "sin resultados"
    return ((await r.json()).docs || []).filter((d) => d.title && d.key).slice(0, 12).map((d) => ({
      key: d.key, title: d.title, author: (d.author_name || [])[0] || '', year: d.first_publish_year || null,
      cover: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : null, subjects: d.subject || [],
    }));
  },
  // Portadas posibles: ediciones de Google Books (primero las que están en castellano) y de Open Library.
  async covers(query) {
    const q = (query || '').trim();
    if (q.length < 2) return [];
    const google = async () => {
      const u = new URL('https://www.googleapis.com/books/v1/volumes');
      Object.entries({ q, maxResults: 40, printType: 'books', country: 'AR', fields: 'items(id,volumeInfo(language,imageLinks/thumbnail))' }).forEach(([k, v]) => u.searchParams.set(k, v));
      if (PRB.keys.googlebooks) u.searchParams.set('key', PRB.keys.googlebooks);
      const r = await fetch(u);
      if (!r.ok) throw new Error('google ' + r.status);
      const img = (id, size) => `https://books.google.com/books/publisher/content/images/frontcover/${encodeURIComponent(id)}?fife=${size}`;
      return ((await r.json()).items || []).filter((x) => x.volumeInfo && x.volumeInfo.imageLinks)
        .sort((a, b) => (b.volumeInfo.language === 'es') - (a.volumeInfo.language === 'es'))
        .map((x) => ({ thumb: img(x.id, 'w200-h300'), full: img(x.id, 'w400-h600') }));
    };
    const openLibrary = async () => {
      const u = new URL('https://openlibrary.org/search.json');
      Object.entries({ q, fields: 'cover_i', limit: 24 }).forEach(([k, v]) => u.searchParams.set(k, v));
      const r = await fetch(u);
      if (!r.ok) throw new Error('openlibrary ' + r.status);
      const img = (id, size) => `https://covers.openlibrary.org/b/id/${id}-${size}.jpg`;
      return ((await r.json()).docs || []).filter((d) => d.cover_i > 0).map((d) => ({ thumb: img(d.cover_i, 'M'), full: img(d.cover_i, 'L') }));
    };
    const packs = await Promise.allSettled([google(), openLibrary()]);
    if (packs.every((p) => p.status === 'rejected')) throw new Error('portadas');
    const seen = new Set();
    return packs.flatMap((p) => p.value || []).filter((c) => !seen.has(c.full) && seen.add(c.full));
  },
  async add(item) {
    let synopsis = item.description || '';
    // Google Books items come with description already; Open Library items need a fetch
    if (!synopsis && item.key && item.key.startsWith('/')) {
      try { const w = await fetch(`https://openlibrary.org${item.key}.json`); if (w.ok) { const d = await w.json(); if (d.description) synopsis = typeof d.description === 'string' ? d.description : (d.description.value || ''); } } catch {}
    }
    synopsis = (synopsis || '').replace(/\([^)]*\)/g, '').replace(/\[[^\]]*\]/g, '').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim().slice(0, 600);
    const subj = (item.subjects || []).join(' ').toLowerCase();
    const genres = [];
    if (/dystop|distop/.test(subj)) genres.push('Distopía');
    if (/science fiction|ciencia|sci-fi|space/.test(subj)) genres.push('Ciencia ficción');
    if (/cyberpunk/.test(subj)) genres.push('Cyberpunk');
    if (/philosoph|filosof/.test(subj)) genres.push('Filosofía');
    if (/fantasy|fantas/.test(subj)) genres.push('Fantasía');
    if (/comic|manga|graphic novel/.test(subj)) genres.push('Manga');
    if (!genres.length) genres.push('Novela');
    return { id: PRB.bookId(item.key), title: item.title, author: item.author, year: item.year, genres, synopsis, cover: item.cover ? item.cover.replace('-M.jpg', '-L.jpg') : null, extra: true };
  },
};
