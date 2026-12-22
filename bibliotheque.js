'use strict';
/* Bibliothèque, sur un autre fil que l'interface : télécharge le catalogue, le fait ranger par catalogue.js
   (le même fichier que l'appli Mac) et garde le résultat dans le téléphone pour le lancement suivant. */

const envoyer = self.postMessage.bind(self);
const V = (/[?&]v=(\w+)/.exec(self.location.search) || [])[1] || '0';
importScripts('catalogue.js?v=' + V);
const ranger = self.onmessage; // la fonction de rangement déposée par catalogue.js
self.onmessage = null;

const SOURCES = {
  live: { cats: 'get_live_categories', items: 'get_live_streams' },
  vod: { cats: 'get_vod_categories', items: 'get_vod_streams' },
  series: { cats: 'get_series_categories', items: 'get_series' },
};

// ----- Petite base locale -----
let base = null;
const ouvrir = () => (base = base || new Promise((ok, non) => {
  const r = indexedDB.open('ipteve-catalogue', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('rubriques');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => { base = null; non(r.error); };
}));
async function magasin(mode, f) {
  const db = await ouvrir();
  return new Promise((ok, non) => {
    const t = db.transaction('rubriques', mode), q = f(t.objectStore('rubriques'));
    t.oncomplete = () => ok(q && q.result);
    t.onerror = t.onabort = () => non(t.error);
  });
}

async function telecharger(profil, action, delai, compter) {
  const u = new URL(profil.server + '/player_api.php');
  u.searchParams.set('username', profil.user);
  u.searchParams.set('password', profil.pass);
  u.searchParams.set('action', action);
  const ctrl = new AbortController();
  let garde = setTimeout(() => ctrl.abort(), delai);
  try {
    const r = await fetch(u, { signal: ctrl.signal, cache: 'no-store', credentials: 'omit' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const morceaux = [], lecteur = r.body.getReader();
    let taille = 0;
    for (;;) {
      const { done, value } = await lecteur.read();
      if (done) break;
      morceaux.push(value);
      taille += value.byteLength;
      compter(value.byteLength);
      clearTimeout(garde);
      garde = setTimeout(() => ctrl.abort(), delai); // tant que ça arrive, on patiente
    }
    const tout = new Uint8Array(taille);
    let p = 0;
    for (const m of morceaux) { tout.set(m, p); p += m.byteLength; }
    return tout.buffer;
  } finally { clearTimeout(garde); }
}

const LOTS = 1200;
function distribuer(n, r) {
  envoyer({ n, debut: true, cats: r.cats, positions: r.positions, rangs: r.rangs, at: r.at });
  for (let i = 0; i < r.rows.length; i += LOTS) envoyer({ n, lot: r.rows.slice(i, i + LOTS) });
  envoyer({ n, fin: true });
}

self.addEventListener('message', async ({ data: { n, mode, source, profil, oublier, francais } }) => {
  if (oublier) { magasin('readwrite', (s) => s.clear()).catch(() => {}); return; }
  const compte = profil.server + '|' + profil.user;
  try {
    if (source === 'garde') {
      const r = await magasin('readonly', (s) => s.get(mode));
      if (!r || r.compte !== compte || r.version !== 4 || r.francais !== francais) { envoyer({ n, vide: true }); return; }
      distribuer(n, r);
      return;
    }
    let octets = 0, dit = 0;
    const compter = (b) => { octets += b; if (octets - dit > 250000) { dit = octets; envoyer({ n, octets }); } };
    const [cats, items] = await Promise.all([telecharger(profil, SOURCES[mode].cats, 45000, compter), telecharger(profil, SOURCES[mode].items, 60000, compter)]);
    // catalogue.js répond par postMessage, en petits paquets : on les rassemble ici.
    const r = { compte, version: 4, francais, at: Date.now(), rows: [] };
    let erreur = '';
    self.postMessage = (m) => { if (m.erreur) erreur = m.erreur; else if (m.debut) Object.assign(r, { cats: m.cats, positions: m.positions, rangs: m.rangs }); else if (m.lot) for (const x of m.lot) r.rows.push(x); };
    try { ranger({ data: { mode, n, cats, items, francais } }); } finally { self.postMessage = envoyer; }
    if (erreur) throw new Error(erreur);
    distribuer(n, r);
    if (r.rows.length) magasin('readwrite', (s) => s.put(r, mode)).catch(() => {});
  } catch (e) {
    envoyer({ n, erreur: String((e && e.message) || e) });
  }
});
