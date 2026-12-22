'use strict';
/* Catalogue, sur un autre fil que l'interface : lecture des réponses du serveur (souvent des dizaines de milliers de titres),
   noms propres, doublons regroupés (VF, VOST, 4K d'un même film = une seule affiche), index et tris tout prêts.
   Les résultats repartent par petits paquets pour que l'affichage ne se fige jamais. */

importScripts('titres.js');

const LOT = 1200;
const img = (u) => (typeof u === 'string' && /^https?:\/\//i.test(u.trim()) ? u.trim() : '');
const an = (...vals) => { for (const v of vals) { const m = /(19|20)\d{2}/.exec(String(v || '')); if (m) return m[0]; } return ''; };
const lire = (buf) => { const t = new TextDecoder().decode(buf).trim(); return t ? JSON.parse(t) : null; };
const liste = (j) => (Array.isArray(j) ? j : Object.values(j || {}));

function categories(brutes) {
  const cats = liste(brutes).filter((c) => c && c.category_id != null).map((c) => ({ id: String(c.category_id), ...Titres.categorie(c.category_name), brut: String(c.category_name || '') }));
  const vus = new Map();
  for (const c of cats) vus.set(c.nom, (vus.get(c.nom) || 0) + 1);
  // Deux rubriques au même nom une fois nettoyées : on garde le nom d'origine pour les distinguer.
  for (const c of cats) if (vus.get(c.nom) > 1) c.nom = c.brut.replace(/\s+/g, ' ').trim() || c.nom;
  return cats;
}

const catsDe = (x) => {
  const ids = Array.isArray(x.category_ids) && x.category_ids.length ? x.category_ids : [x.category_id];
  return [...new Set(ids.filter((v) => v != null && v !== '').map(String))];
};

// ---------- En français seulement ----------
// Le nom du titre ou de la chaîne décide ; s'il ne dit rien, sa rubrique ; si elle ne dit rien non plus, on garde.
// Un fournisseur qui n'indique nulle part le français n'est pas filtré : on viderait tout.
function garderFrancais(mode, items, cats) {
  const tele = mode === 'live', langues = new Map(cats.map((c) => [c.id, Titres.langueRubrique(c.brut, tele)])), sections = new Map();
  let surs = 0;
  const gardes = items.filter((x) => {
    if (!x) return false;
    const l = catsDe(x).map((c) => langues.get(c) || ''), nom = x.name || x.title || '';
    let rub = l.includes('fr') ? 'fr' : l.length && l.every((v) => v === 'autre') ? 'autre' : '';
    if (tele) {
      // Dans une rubrique muette, un intertitre « #### ARABIC #### » vaut pour les chaînes qui le suivent.
      const cle = catsDe(x)[0];
      if (Titres.chaine(nom).rubrique) { const s = Titres.langueRubrique(nom.replace(/^[^\p{L}\p{N}]+/u, ''), true); sections.set(cle, s); return (rub || s) !== 'autre'; }
      const c = Titres.codeDeTete(nom);
      rub = c || rub || sections.get(cle) || '';
    } else {
      const c = Titres.codeDeTete(nom), v = c === 'fr' ? '' : Titres.analyser(nom, '').langue;
      if (c === 'fr' || Titres.EN_FRANCAIS.has(v)) rub = 'fr';
      else if (rub !== 'fr' && (c === 'autre' || (v && v !== 'VO' && !/\((?:US|UK|AU)\)/.test(nom)))) rub = 'autre';
    }
    if (rub === 'fr') surs++;
    return rub !== 'autre';
  });
  if (surs < 20) return null;
  // Un intertitre qui n'annonce plus aucune chaîne s'en va aussi.
  const utiles = tele ? gardes.filter((x, i) => !Titres.chaine(x.name).rubrique || (gardes[i + 1] && !Titres.chaine(gardes[i + 1].name).rubrique && catsDe(gardes[i + 1])[0] === catsDe(x)[0])) : gardes;
  return { items: utiles, ailleurs: new Set(cats.filter((c) => langues.get(c.id) === 'autre').map((c) => c.id)) };
}

// Copies filmées au cinéma (CAM, TS…) : jamais montrées. Le nom le dit, ou la rubrique (« FILMS CAM »).
function sansCam(items, cats) {
  const camees = new Set(cats.filter((c) => /\b(?:(?:HD|HQ)?[ -]?CAM(?:RIP)?|HDTS|TELESYNC)\b/i.test(c.brut)).map((c) => c.id));
  return items.filter((x) => { if (!x) return false; const l = catsDe(x); return !(l.length && l.every((c) => camees.has(c))) && !Titres.analyser(x.name || x.title, '').cam; });
}

// Films et séries : une fiche par œuvre, avec ses versions.
function regrouper(mode, items) {
  const serie = mode === 'series';
  const groupes = [], parTitre = new Map(), parTmdb = new Map();
  for (const x of items) {
    if (!x) continue;
    const id = String((serie ? x.series_id : x.stream_id) ?? '');
    if (!id) continue;
    const t = Titres.analyser(x.name || x.title, an(x.year, x.releaseDate, x.release_date));
    const note = parseFloat(x.rating) || 0;
    const ajout = Number(serie ? x.last_modified : x.added) || 0;
    const icon = img(serie ? x.cover : x.stream_icon);
    const v = { mode, id, key: `${mode}:${id}`, name: t.titre, year: t.annee, icon, version: t.version, langue: t.langue, cats: catsDe(x) };
    if (serie) { v.plot = x.plot || ''; v.genre = x.genre || ''; const b = img(Array.isArray(x.backdrop_path) ? x.backdrop_path[0] : x.backdrop_path); if (b) v.fond = b; }
    else v.ext = x.container_extension || 'mp4';
    const tmdb = Number(x.tmdb || x.tmdb_id) > 0 ? String(x.tmdb || x.tmdb_id) : '';
    const n = Titres.norm(t.titre);
    const cle = n.replace(/ /g, '') + '|' + t.annee;

    let g = tmdb && parTmdb.get(tmdb);
    if (!g) for (const c of parTitre.get(cle) || []) {
      if (tmdb && c.tmdb && c.tmdb !== tmdb) continue; // deux œuvres différentes qui portent le même nom
      // Sans année connue, on ne rapproche que des versions manifestement complémentaires (VF et VOST, par exemple).
      if (!t.annee && !tmdb && c.v.some((y) => y.version === v.version) && !c.v.some((y) => icon && y.icon === icon)) continue;
      g = c; break;
    }
    if (g) {
      g.v.push(v);
      for (const c of v.cats) if (!g.cats.includes(c)) g.cats.push(c);
      g.ajout = Math.max(g.ajout, ajout); g.note = Math.max(g.note, note);
      if (!g.icon) g.icon = icon;
      if (!g.tmdb && tmdb) g.tmdb = tmdb;
    } else {
      g = { mode, pos: groupes.length, name: t.titre, n, year: t.annee, note, ajout, icon, tmdb, cats: v.cats.slice(), v: [v] };
      groupes.push(g);
      if (!parTitre.has(cle)) parTitre.set(cle, []);
      parTitre.get(cle).push(g);
    }
    if (tmdb && !parTmdb.has(tmdb)) parTmdb.set(tmdb, g);
  }
  // La VF d'abord, la version filmée au cinéma en dernier ; deux versions au même nom reçoivent un numéro.
  const ordre = (v) => (/CAM/.test(v.version) ? 50 : 0) + (v.langue === 'VF' ? 0 : v.langue === 'Multi' ? 1 : v.langue === 'VFQ' ? 2 : !v.langue ? 3 : v.langue === 'VOST' ? 4 : 6) + (/4K/.test(v.version) ? 0.5 : 0);
  for (const g of groupes) {
    if (g.v.length > 1) {
      g.v.sort((a, b) => ordre(a) - ordre(b));
      const noms = new Map();
      for (const v of g.v) { const nom = v.version || 'Standard', k = (noms.get(nom) || 0) + 1; noms.set(nom, k); v.version = k > 1 ? `${nom} ${k}` : nom; }
      if (g.v[0].icon) g.icon = g.v[0].icon;
    }
    // Pas de version française : on le dit sous l'affiche.
    const fr = g.v.some((v) => ['VF', 'VFQ', 'Multi', ''].includes(v.langue));
    if (!fr) g.seul = g.v[0].langue;
    if (g.v.every((v) => /CAM/.test(v.version))) g.seul = g.seul ? `${g.seul} CAM` : 'CAM';
  }
  return groupes;
}

function chaines(items) {
  const out = [];
  for (const x of items) {
    if (!x || x.stream_id == null) continue;
    const c = Titres.chaine(x.name);
    out.push({ mode: 'live', pos: out.length, id: String(x.stream_id), key: 'live:' + x.stream_id, name: c.nom, rubrique: c.rubrique || undefined, n: Titres.norm(c.nom), num: x.num, icon: img(x.stream_icon), cats: catsDe(x) });
  }
  return out;
}

// Rang de chaque titre dans chaque tri : trier une catégorie revient ensuite à comparer des entiers.
function rangs(groupes) {
  const par = (cmp) => {
    const idx = Array.from(groupes, (_, i) => i).sort((a, b) => cmp(groupes[a], groupes[b]) || a - b);
    const r = new Uint32Array(groupes.length);
    idx.forEach((p, k) => { r[p] = k; });
    return r;
  };
  const art = groupes.map((g) => g.n.replace(/^(?:le|la|les|the|un|une) (?=\S)/, ''));
  const cleTitre = new Map(groupes.map((g, i) => [g, art[i]]));
  return {
    ajout: par((a, b) => b.ajout - a.ajout),
    titre: par((a, b) => { const x = cleTitre.get(a), y = cleTitre.get(b); return x < y ? -1 : x > y ? 1 : 0; }),
    annee: par((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0) || b.ajout - a.ajout),
    note: par((a, b) => b.note - a.note || b.ajout - a.ajout),
  };
}

onmessage = ({ data: { mode, n, cats, items, francais } }) => {
  try {
    let lesCats = categories(lire(cats)), bruts = liste(lire(items));
    const tri = francais ? garderFrancais(mode, bruts, lesCats) : null, adultes = new Set(lesCats.filter((c) => c.adulte).map((c) => c.id));
    if (tri) bruts = tri.items;
    if (mode !== 'live') bruts = sansCam(bruts, lesCats);
    const tout = mode === 'live' ? chaines(bruts) : regrouper(mode, bruts);
    if (adultes.size) for (const g of tout) if (g.cats.some((c) => adultes.has(c))) g.adulte = true;
    if (tri) lesCats = lesCats.filter((c) => !tri.ailleurs.has(c.id));
    const connues = new Set(lesCats.map((c) => c.id));
    if (tout.some((g) => !g.cats.some((c) => connues.has(c)))) {
      lesCats.push({ id: '~', nom: 'Autres', adulte: false });
      for (const g of tout) if (!g.cats.some((c) => connues.has(c))) g.cats = ['~'];
    }
    const index = new Map(lesCats.map((c) => [c.id, []]));
    for (const g of tout) for (const c of g.cats) if (index.has(c)) index.get(c).push(g.pos);
    const r = mode === 'live' ? null : rangs(tout);
    const positions = lesCats.map((c) => { const a = Uint32Array.from(index.get(c.id)); if (r) a.sort((x, y) => r.ajout[x] - r.ajout[y]); return a; });
    postMessage({ n, debut: true, total: tout.length, cats: lesCats.map(({ id, nom, adulte }) => ({ id, nom, adulte })), positions, rangs: r });
    for (let i = 0; i < tout.length; i += LOT) postMessage({ n, lot: tout.slice(i, i + LOT) });
    postMessage({ n, fin: true });
  } catch (e) {
    postMessage({ n, erreur: String(e && e.message || e) });
  }
};
