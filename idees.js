'use strict';
/* Idées : la recherche qui comprend une envie (« comédie années 90 bien notée »).
   Le même fichier sert au Mac et à l'iPhone (outils/commun.sh le recopie). Il ne touche pas à la page. */

const Idees = (() => {
  // clé, nom affiché, mots qu'on peut taper, noms de rubrique reconnus chez le fournisseur
  const GENRES = [
    ['comedie', 'Comédie', 'comedie comedies comique humour drole rire', /\b(?:comedies?|comedy|humour|rire)\b/],
    ['action', 'Action', 'action', /\baction\b/],
    ['sf', 'Science-fiction', 'sf scifi sciencefiction fantastique', /\b(?:science ?fiction|sci ?fi|sf|fantastique|fantasy)\b/],
    ['thriller', 'Thriller', 'thriller thrillers suspense', /\b(?:thrillers?|suspense)\b/],
    ['policier', 'Policier', 'policier policiers polar polars crime enquete', /\b(?:policiers?|polars?|crimes?|enquetes?)\b/],
    ['horreur', 'Horreur', 'horreur epouvante peur', /\b(?:horreur|epouvante|horror)\b/],
    ['drame', 'Drame', 'drame drames dramatique', /\b(?:drames?|drama)\b/],
    ['romance', 'Romance', 'romance romances romantique amour', /\b(?:romances?|romantiques?)\b/],
    ['aventure', 'Aventure', 'aventure aventures', /\b(?:aventures?|adventure)\b/],
    ['animation', 'Animation', 'animation dessin anime animes manga mangas', /\b(?:animation|animes?|animees?|mangas?|dessins?)\b/],
    ['famille', 'Famille', 'famille enfant enfants jeunesse', /\b(?:famill?e|familial|family|enfants?|jeunesse|kids)\b/],
    ['docu', 'Documentaire', 'documentaire documentaires docu docus reportage', /\b(?:documentaires?|docus?|documentary)\b/],
    ['guerre', 'Guerre', 'guerre', /\b(?:guerre|war)\b/],
    ['western', 'Western', 'western westerns', /\bwesterns?\b/],
    ['musique', 'Musique', 'musique musical concert concerts', /\b(?:musiques?|musical|concerts?)\b/],
    ['noel', 'Noël', 'noel', /\b(?:noel|christmas|xmas)\b/],
  ];
  const parMot = new Map();
  for (const [cle, , mots] of GENRES) for (const m of mots.split(' ')) parMot.set(m, cle);
  const nomGenre = (cle) => (GENRES.find((g) => g[0] === cle) || [])[1];
  const VIDES = new Set('un une des de du d le la les l en avec et a au aux qui que je veux voir regarder cherche plus tres genre style type annee sur dans pour ce soir'.split(' '));
  const cetteAnnee = () => new Date().getFullYear();

  // Titres d'un genre, d'après les rubriques du fournisseur (et la fiche, pour les séries). null : ce fournisseur ne range pas par genre.
  const masques = { vod: { de: null, map: new Map() }, series: { de: null, map: new Map() } };
  function duGenre(mode, cle) {
    const all = S.data[mode], m = masques[mode];
    if (!all) return null;
    if (m.de !== all) { m.de = all; m.map.clear(); }
    if (m.map.has(cle)) return m.map.get(cle);
    const re = GENRES.find((g) => g[0] === cle)[3], out = new Uint8Array(all.length);
    let n = 0;
    for (const c of S.cats[mode]) if (!c.adulte && re.test(Titres.norm(c.nom.replace(/[-/]/g, ' ')))) for (const p of c.pos) if (!out[p]) { out[p] = 1; n++; }
    if (mode === 'series') for (const g of all) if (!out[g.pos] && g.v[0].genre && re.test(Titres.norm(g.v[0].genre.replace(/[-/,]/g, ' ')))) { out[g.pos] = 1; n++; }
    const r = n ? { dans: out, n } : null;
    m.map.set(cle, r);
    return r;
  }

  // ---------- Lecture d'une envie ----------

  // Rend les filtres compris, dans l'ordre où ils ont été tapés, et les mots qui restent.
  function lire(q) {
    const mots = Titres.norm(String(q || '').replace(/[-/]/g, ' ')).split(' ').filter(Boolean);
    const filtres = [], reste = [];
    const ajoute = (cle, nom, de, a, plus) => filtres.push({ cle, nom, de, a, ...plus });
    for (let i = 0; i < mots.length; i++) {
      const m = mots[i], n = mots[i + 1] || '';
      const annee = /^(?:19|20)\d{2}$/;
      let k;
      if (/^annees?$/.test(m) && /^(?:\d0|(?:19|20)\d0)$/.test(n)) { const d = n.length === 4 ? Number(n) : (Number(n) >= 30 ? 1900 : 2000) + Number(n); ajoute('decennie', `Années ${n.length === 4 && d >= 2000 ? d : String(d).slice(2)}`, i, ++i, { min: d, max: d + 9 }); }
      else if ((k = /^(\d0)s$/.exec(m))) { const d = (Number(k[1]) >= 30 ? 1900 : 2000) + Number(k[1]); ajoute('decennie', `Années ${k[1]}`, i, i, { min: d, max: d + 9 }); }
      else if (/^avant$/.test(m) && annee.test(n)) ajoute('avant', `Avant ${n}`, i, ++i, { min: 1, max: Number(n) - 1 });
      else if (/^(?:apres|depuis)$/.test(m) && annee.test(n)) ajoute('apres', `Depuis ${n}`, i, ++i, { min: Number(n), max: 9999 });
      else if (annee.test(m) && Number(m) >= 1915 && Number(m) <= cetteAnnee() + 1) ajoute('annee', m, i, i, { min: Number(m), max: Number(m) });
      else if (/^(?:bien|mieux)$/.test(m) && /^notee?s?$/.test(n)) ajoute('note', 'Bien notés', i, ++i);
      else if (/^(?:top|meilleure?s?)$/.test(m)) ajoute('note', 'Bien notés', i, i);
      else if (/^(?:pas|jamais)$/.test(m) && /^vue?s?$/.test(n)) ajoute('neufs', 'Pas encore vus', i, ++i);
      else if (/^(?:recente?s?|nouveaux?|nouveautes?|nouvelles?|derniere?s?)$/.test(m)) ajoute('recent', 'Récents', i, i);
      else if (/^(?:vieux|vieille?s?|anciens?|classiques?|retro)$/.test(m)) ajoute('retro', 'Avant 1980', i, i, { min: 1, max: 1979 });
      else if (/^(?:4k|uhd|2160p)$/.test(m)) ajoute('4k', '4K', i, i);
      else if (/^(?:vost|vostfr|vo)$/.test(m)) ajoute('vost', 'VOST', i, i);
      else if (/^(?:vf|vff|francais)$/.test(m)) ajoute('vf', 'VF', i, i);
      else if (/^films?$/.test(m)) ajoute('mode', 'Films', i, i, { mode: 'vod' });
      else if (/^series?$/.test(m)) ajoute('mode', 'Séries', i, i, { mode: 'series' });
      else if (/^(?:chaines?|tele)$/.test(m)) ajoute('mode', 'Chaînes', i, i, { mode: 'live' });
      else if (m === 'science' && n === 'fiction') ajoute('genre', nomGenre('sf'), i, ++i, { genre: 'sf' });
      else if (parMot.has(m)) ajoute('genre', nomGenre(parMot.get(m)), i, i, { genre: parMot.get(m) });
      else reste.push(m);
    }
    return { mots, filtres, reste: filtres.length ? reste.filter((m) => !VIDES.has(m)) : reste };
  }
  // La même phrase, sans un des filtres compris.
  const sans = (lu, f) => lu.mots.filter((_, i) => i < f.de || i > f.a).join(' ');

  const vu = (g) => g.v.some((v) => progress.get(g.mode === 'vod' ? v.key : 'series:' + v.id));
  // Films ou séries qui répondent à l'envie. null si rien n'a été compris (on s'en tient alors aux titres).
  function comprendre(mode, lu) {
    const all = S.data[mode], F = lu.filtres;
    if (!all || mode === 'live' || !F.length) return null;
    if (F.some((f) => f.cle === 'mode') && !F.some((f) => f.mode === mode)) return [];
    if (F.every((f) => f.cle === 'mode') && !lu.reste.length) return null;
    const mots = lu.reste.slice(), tests = [];
    for (const f of F) {
      if (f.genre) { const m = duGenre(mode, f.genre); if (m) tests.push((g) => m.dans[g.pos]); else return []; }
      else if (f.min) tests.push((g) => { const a = Number(g.year); return a >= f.min && a <= f.max; });
      else if (f.cle === 'note') tests.push((g) => g.note >= 7 && g.note < 10);
      else if (f.cle === 'recent') tests.push((g) => Number(g.year) >= cetteAnnee() - 1);
      else if (f.cle === 'neufs') tests.push((g) => !vu(g));
      else if (f.cle === '4k') tests.push((g) => g.v.some((v) => /4K/.test(v.version)));
      else if (f.cle === 'vost') tests.push((g) => g.v.some((v) => /^(?:VOST|VO)$/.test(v.langue)));
      else if (f.cle === 'vf') tests.push((g) => g.v.some((v) => /^(?:VF|VFQ|Multi)$/.test(v.langue)));
    }
    if (mots.length) tests.push((g) => mots.every((m) => g.n.includes(m)));
    const out = [];
    for (const g of all) if (!g.adulte && tests.every((t) => t(g))) out.push(g);
    const rang = S.ranks[mode] && S.ranks[mode][F.some((f) => f.cle === 'note') ? 'note' : 'ajout'];
    return rang ? out.sort((a, b) => rang[a.pos] - rang[b.pos]) : out;
  }
  // Mots du titre, comme avant : exact, puis début, puis début d'un mot, puis n'importe où.
  function parTitre(mode, lu) {
    const all = S.data[mode], mots = lu.mots, tout = mots.join(' ');
    if (!all) return null;
    if (!mots.length) return [];
    const rang = S.ranks[mode] && S.ranks[mode].ajout, hits = [];
    for (const g of all) {
      if (g.rubrique || !mots.every((m) => g.n.includes(m))) continue;
      hits.push([g.n === tout ? 0 : g.n.startsWith(tout) ? 1 : (' ' + g.n).includes(' ' + tout) ? 2 : 3, rang ? rang[g.pos] : g.pos, g]);
    }
    return hits.sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
  }
  // Chaînes : le nom, mais aussi ce qui y passe en ce moment (parmi les programmes déjà reçus).
  function chaines(lu) {
    const noms = parTitre('live', lu);
    if (!noms || lu.mots.join('').length < 3) return noms;
    const deja = new Set(noms), t = Date.now() / 1000, plus = [];
    for (const [id, c] of epgCache) {
      const e = c.rows.find((x) => x.start <= t && t < x.stop), ch = e && S.byId.live.get(id);
      if (ch && !deja.has(ch) && lu.mots.every((m) => Titres.norm(e.title).includes(m))) plus.push(ch);
    }
    return [...noms, ...plus];
  }
  // Ce qu'on peut encore préciser après une recherche.
  function preciser(lu) {
    const a = new Set(lu.filtres.map((f) => f.cle));
    return [['note', 'Bien notés', 'bien notés'], ['recent', 'Récents', 'récents'], ['neufs', 'Pas encore vus', 'pas vus'], ['4k', '4K', '4K'], ['vost', 'VOST', 'VOST']]
      .filter(([k]) => !a.has(k) && !(k === 'recent' && lu.filtres.some((f) => f.min))).map(([, nom, texte]) => ({ nom, texte }));
  }
  // Envies proposées avant d'avoir tapé quoi que ce soit.
  function exemples() {
    const g = genres('vod').slice(0, 6).map((x) => x.nom);
    const out = [];
    if (g[0]) out.push(`${g[0]} bien notée`.replace(/^(Thriller|Drame|Policier|Documentaire|Western) bien notée/, '$1 bien noté'));
    out.push(`Films ${cetteAnnee()}`);
    if (g[1]) out.push(`${g[1]} années 90`);
    out.push('Séries récentes', 'Films 4K récents');
    if (g[2]) out.push(`${g[2]} pas vus`);
    return out;
  }

  const genres = (mode) => GENRES.map(([cle, nom]) => ({ cle, nom, n: (duGenre(mode, cle) || { n: 0 }).n })).filter((g) => g.n >= 12);

  return { lire, sans, comprendre, parTitre, chaines, preciser, exemples, vu };
})();
