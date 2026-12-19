'use strict';
/* Données : compte, catalogue, favoris, avancement des lectures, fiches et programmes. */

const S = {
  profile: null,
  account: null,
  data: { live: null, vod: null, series: null },                // chaînes ou titres, dans l'ordre du serveur
  byId: { live: new Map(), vod: new Map(), series: new Map() }, // numéro d'une version → son titre
  cats: { live: [], vod: [], series: [] },                      // { id, nom, adulte, pos: positions triées par date d'ajout }
  ranks: { vod: null, series: null },
  at: { live: 0, vod: 0, series: 0 },                           // date du catalogue affiché
  got: { live: 0, vod: 0, series: 0 },                          // octets reçus pendant un chargement
};
const acct = () => `${S.profile.server}|${S.profile.user}`;

let favs = { live: new Set(), vod: new Set(), series: new Set() };
function loadFavs() {
  const f = store.get('fav:' + acct(), {});
  favs = { live: new Set(f.live || []), vod: new Set(f.vod || []), series: new Set(f.series || []) };
}
const saveFavs = () => store.set('fav:' + acct(), { live: [...favs.live], vod: [...favs.vod], series: [...favs.series] });

// Avancement des lectures : gardé en mémoire, écrit dans le téléphone à chaque changement.
const progress = {
  key: '', map: null,
  all() { const k = 'prog:' + acct(); if (this.key !== k) { this.key = k; this.map = store.get(k, {}); } return this.map; },
  get(k) { return this.all()[k] || null; },
  set(k, v) { const a = this.all(); if (v) a[k] = v; else delete a[k]; store.set(this.key, a); },
};
const resumable = (p) => p && p.d > 0 && p.t > 30 && p.t < p.d - 90;

// ---------- Serveur Xtream ----------

// « exemple.com:8080 », « http://exemple.com:8080/c/ » ou un lien M3U complet : on en tire l'adresse, et les identifiants s'ils y sont.
function lireAdresse(brut) {
  let s = String(brut || '').trim();
  if (!s) return { server: '' };
  if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
  try {
    const u = new URL(s);
    return { server: u.origin, user: u.searchParams.get('username') || '', pass: u.searchParams.get('password') || '' };
  } catch { return { server: '' }; }
}

async function api(action, params = {}, timeout = 45000, profile = S.profile) {
  const u = new URL(profile.server + '/player_api.php');
  u.searchParams.set('username', profile.user);
  u.searchParams.set('password', profile.pass);
  if (action) u.searchParams.set('action', action);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(u, { signal: ctrl.signal, cache: 'no-store', credentials: 'omit' });
    if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { code: r.status });
    const text = await r.text();
    return text ? JSON.parse(text) : null;
  } finally { clearTimeout(timer); }
}

async function connect(profile) {
  const res = await api('', {}, 20000, profile);
  const ui = res && res.user_info;
  if (!ui || Number(ui.auth) !== 1) throw new Error('auth');
  S.profile = profile;
  S.account = ui;
  return ui;
}

const streamUrl = (kind, id, ext) => `${S.profile.server}/${kind}/${encodeURIComponent(S.profile.user)}/${encodeURIComponent(S.profile.pass)}/${id}.${ext}`;

// Le compteur du fournisseur : { active, max } ou null.
async function slots() {
  try {
    const r = await api('', {}, 10000), ui = r && r.user_info;
    if (!ui) return null;
    S.account = ui;
    return { active: Number(ui.active_cons) || 0, max: Number(ui.max_connections) || 0 };
  } catch { return null; }
}

// ---------- Catalogue ----------
// Téléchargé, rangé et gardé par bibliotheque.js, sur un autre fil : l'écran ne se fige jamais.
// Au lancement, la copie gardée dans le téléphone s'affiche tout de suite ; si elle date, la nouvelle la remplace en coulisse.

const Catalogue = {
  worker: null, seq: 0, jobs: new Map(), encours: {}, abonnes: new Set(),
  start() {
    const w = this.worker = new Worker('bibliotheque.js?v=' + VERSION);
    const drop = (why) => { for (const j of this.jobs.values()) j.fail(new Error(why)); this.jobs.clear(); this.worker = null; w.terminate(); };
    w.onerror = (e) => drop(e.message || 'catalogue');
    w.onmessage = ({ data: m }) => {
      const j = this.jobs.get(m.n);
      if (!j) return;
      if (m.octets != null) { S.got[j.mode] = m.octets; return; }
      if (m.vide) { this.jobs.delete(m.n); j.done(null); return; }
      if (m.erreur) { this.jobs.delete(m.n); j.fail(new Error(m.erreur)); return; }
      if (m.debut) { Object.assign(j, { cats: m.cats, positions: m.positions, rangs: m.rangs, at: m.at, rows: [] }); return; }
      if (m.lot) { for (const x of m.lot) j.rows.push(x); return; }
      if (m.fin) { this.jobs.delete(m.n); j.done(j); }
    };
  },
  demander(mode, source) {
    if (!this.worker) this.start();
    const n = ++this.seq;
    return new Promise((done, fail) => {
      this.jobs.set(n, { mode, done, fail });
      this.worker.postMessage({ n, mode, source, profil: S.profile });
    });
  },
  oublier() { if (!this.worker) this.start(); this.worker.postMessage({ oublier: true }); },
  // Une rubrique change (première fois ou mise à jour) : les pages abonnées se redessinent.
  ecouter(f) { this.abonnes.add(f); },
};

const PERIME = 6 * 3600e3;
async function duReseau(mode) {
  const who = acct();
  // Un serveur qui refuse ou répond une liste vide au premier appel répond souvent bien juste après.
  for (let i = 0; ; i++) {
    let r = null;
    try { r = await Catalogue.demander(mode, 'reseau'); } catch (e) { if (i >= 2 || acct() !== who) throw e; }
    if (acct() !== who) throw new Error('compte changé');
    if (r && (r.rows.length || i >= 1)) { adopt(mode, r); return; }
    await pause(800 + i * 1700);
  }
}
function rafraichir(mode) {
  if (!Catalogue.encours[mode]) Catalogue.encours[mode] = duReseau(mode).finally(() => { Catalogue.encours[mode] = null; });
  return Catalogue.encours[mode];
}
const charges = {};
function loadMode(mode) {
  if (S.data[mode]) return Promise.resolve();
  if (!charges[mode]) charges[mode] = (async () => {
    S.got[mode] = 0;
    const who = acct(), garde = await Catalogue.demander(mode, 'garde').catch(() => null);
    if (acct() !== who) throw new Error('compte changé');
    if (garde && garde.rows.length) {
      adopt(mode, garde);
      if (Date.now() - garde.at > PERIME) setTimeout(() => rafraichir(mode).catch(() => {}), 2500);
      return;
    }
    await rafraichir(mode);
  })().finally(() => { charges[mode] = null; });
  return charges[mode];
}
function adopt(mode, r) {
  const ids = new Map(), maj = Boolean(S.data[mode]);
  for (const x of r.rows) if (mode === 'live') ids.set(x.id, x); else for (const v of x.v) ids.set(v.id, x);
  S.data[mode] = r.rows;
  S.byId[mode] = ids;
  S.at[mode] = r.at;
  S.cats[mode] = r.cats.map((c, i) => ({ ...c, pos: r.positions[i] })).filter((c) => c.pos.length);
  if (mode !== 'live') S.ranks[mode] = r.rangs;
  for (const f of Catalogue.abonnes) f(mode, maj);
}
function viderCatalogue() { for (const m of ['live', 'vod', 'series']) { S.data[m] = null; S.byId[m] = new Map(); S.cats[m] = []; S.at[m] = 0; } S.ranks = { vod: null, series: null }; Infos.map.clear(); epgCache.clear(); }

// Titres d'une rubrique dans l'ordre choisi. « quoi » : 'all' ou une catégorie.
function ordre(mode, cat, tri) {
  const all = S.data[mode] || [], rank = S.ranks[mode] && S.ranks[mode][tri];
  if (!rank) return [];
  const out = new Array(cat ? cat.pos.length : all.length);
  if (!cat) { for (let p = 0; p < all.length; p++) out[rank[p]] = all[p]; return out; }
  const pos = cat.pos.slice();
  if (tri !== 'ajout') pos.sort((a, b) => rank[a] - rank[b]);
  for (let i = 0; i < pos.length; i++) out[i] = all[pos[i]];
  return out;
}

// ---------- Fiches ----------

const Infos = {
  map: new Map(), busy: new Map(),
  peek(v) { return this.map.get(v.key) || null; },
  of(v) {
    if (this.map.has(v.key)) return Promise.resolve(this.map.get(v.key));
    if (!this.busy.has(v.key)) this.busy.set(v.key, (v.mode === 'vod' ? this.film(v) : this.show(v)).then((i) => { this.map.set(v.key, i); return i; }).finally(() => this.busy.delete(v.key)));
    return this.busy.get(v.key);
  },
  async film(v) {
    const r = await api('get_vod_info', { vod_id: v.id }, 20000);
    const i = (r && r.info) || {}, duration = runtime(i, 'vod');
    v.duration = duration || v.duration || 0;
    return { plot: plain(i.plot || i.description), genre: firsts(i.genre, 2), by: firsts(i.director, 2), cast: firsts(i.cast || i.actors, 4), duration,
      rating: ratingOf(i.rating), year: yearOf(i.releasedate, i.release_date), art: oneImg(i.backdrop_path), posters: [safeImg(i.cover_big), safeImg(i.movie_image)].filter(Boolean) };
  },
  async show(v) {
    const r = await api('get_series_info', { series_id: v.id }, 30000);
    const i = (r && r.info) || {}, eps = [];
    for (const [s, list] of Object.entries((r && r.episodes) || {})) for (const e of Object.values(list || {})) {
      const info = e.info && !Array.isArray(e.info) ? e.info : {};
      eps.push({ id: String(e.id), season: Number(e.season ?? s), num: Number(e.episode_num) || 0, title: plain(e.title), ext: e.container_extension || 'mp4',
        still: safeImg(info.movie_image), plot: plain(info.plot || info.overview), duration: runtime(info, 'episode') });
    }
    eps.sort((a, b) => a.season - b.season || a.num - b.num);
    return { plot: plain(i.plot || v.plot), genre: firsts(i.genre || v.genre, 2), by: firsts(i.director, 2), cast: firsts(i.cast, 4),
      rating: ratingOf(i.rating), year: yearOf(i.releaseDate, i.release_date), art: oneImg(i.backdrop_path) || v.fond || '', posters: [safeImg(i.cover)].filter(Boolean), episodes: eps, seasons: [...new Set(eps.map((e) => e.season))] };
  },
};

// Titre d'épisode : « Série - S01E04 - Le départ » → « Le départ ».
function epTitle(v, e) {
  let t = e.title || '';
  const m = /S\d{1,2}\s*[EÉ]\d{1,3}\s*[-–:.]?\s*(.*)$/i.exec(t);
  if (m) t = m[1];
  t = t.replace(/\.(mkv|mp4|avi)$/i, '').replace(/^[\s\-–:|]+|[\s\-–:|]+$/g, '').trim();
  return !t || norm(t) === norm(v.name) || /^(?:episode|épisode)\s*\d+$/i.test(t) ? `Épisode ${e.num || ''}`.trim() : t;
}

// ---------- Titres ----------

const inList = (g) => g.v.some((v) => favs[g.mode].has(v.id));
function basculerListe(g) {
  const on = !inList(g);
  if (on) favs[g.mode].add(g.v[0].id); else for (const v of g.v) favs[g.mode].delete(v.id);
  saveFavs();
  return on;
}
// Film commencé : la version et la position les plus récentes.
function started(g) {
  let best = null;
  for (const v of g.v) { const p = progress.get(v.key); if (resumable(p) && (!best || p.at > best.p.at)) best = { v, p }; }
  return best;
}
const lastSeen = (g) => g.v.map((v) => progress.get('series:' + v.id)).filter(Boolean).sort((a, b) => b.at - a.at)[0] || null;
function pickVersion(g) {
  const s = g.mode === 'vod' && started(g);
  if (s) return s.v;
  if (g.mode === 'series') { const seen = g.v.filter((v) => progress.get('series:' + v.id)); if (seen.length) return seen[0]; }
  return g.v[0];
}
function resumeList(mode) {
  const all = progress.all(), out = [], seen = new Set();
  const keys = Object.keys(all).filter((k) => (mode === 'vod' ? k.startsWith('vod:') && resumable(all[k]) : k.startsWith('series:'))).sort((a, b) => all[b].at - all[a].at);
  for (const k of keys) { const g = S.byId[mode].get(k.slice(k.indexOf(':') + 1)); if (g && !seen.has(g)) { seen.add(g); out.push(g); } }
  return out;
}
function favList(mode) {
  const out = new Set();
  for (const id of [...favs[mode]].reverse()) { const g = S.byId[mode].get(id); if (g) out.add(g); }
  return [...out];
}
// Épisode à proposer : celui en cours, sinon le suivant du dernier vu, sinon le premier.
function nextEpisode(v, eps) {
  const last = progress.get('series:' + v.id);
  if (last) {
    const i = eps.findIndex((e) => e.id === last.ep), p = progress.get('ep:' + last.ep);
    if (i >= 0 && resumable(p)) return { ep: eps[i], startAt: p.t, resume: true };
    if (i >= 0 && p && eps[i + 1]) return { ep: eps[i + 1], startAt: 0 };
    if (i >= 0) return { ep: eps[i], startAt: 0 };
  }
  return eps[0] ? { ep: eps.find((e) => e.season > 0) || eps[0], startAt: 0 } : null;
}

// ---------- Programme TV ----------

const decodeEpg = (e) => ({ title: plain(b64(e.title)), desc: plain(b64(e.description)),
  start: Number(e.start_timestamp) || Date.parse(e.start) / 1000, stop: Number(e.stop_timestamp) || Date.parse(e.end || e.stop) / 1000 });
// Plusieurs sources mélangées : un doublon est écarté, un programme qui commence avant la fin du précédent écourte celui-ci.
function cleanEpg(rows) {
  const out = [];
  for (const e of rows.filter((x) => x.stop > x.start && x.title).sort((a, b) => a.start - b.start || b.stop - a.stop)) {
    const last = out[out.length - 1];
    if (last && Math.abs(e.start - last.start) < 60) continue;
    if (last && e.start < last.stop) last.stop = e.start;
    out.push(e);
  }
  return out.filter((e) => e.stop - e.start >= 60);
}
const epgCache = new Map();
async function shortEpg(id, force) {
  const c = epgCache.get(id);
  if (c && !force && Date.now() - c.at < 300000) return c.rows;
  try {
    const r = await api('get_short_epg', { stream_id: id, limit: 8 }, 15000);
    const rows = cleanEpg(((r && r.epg_listings) || []).map(decodeEpg));
    epgCache.set(id, { at: Date.now(), rows });
    return rows;
  } catch { return c ? c.rows : []; }
}
const enCours = (rows) => { const t = Date.now() / 1000; return rows.find((e) => e.start <= t && e.stop > t) || null; };

// ---------- Recherche ----------

function chercher(mode, q) {
  if (!S.data[mode]) return null;
  const mots = norm(q).split(' ').filter(Boolean), tout = mots.join(' '), hits = [];
  if (!mots.length) return [];
  for (const g of S.data[mode]) if (!g.rubrique && mots.every((w) => g.n.includes(w))) hits.push(g);
  const score = (g) => (g.n === tout ? 0 : g.n.startsWith(tout) ? 1 : (' ' + g.n).includes(' ' + tout) ? 2 : 3);
  const rank = S.ranks[mode] && S.ranks[mode].ajout;
  return hits.map((g) => [score(g), rank ? rank[g.pos] : g.pos, g]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
}
