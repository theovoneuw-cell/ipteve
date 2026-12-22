'use strict';
/* Téléchargements de films et d'épisodes, et passage de l'abonnement entre le Mac et l'iPhone. */

// ---------- Téléchargements ----------
// Les fichiers sont rangés par moteur.js (réserve « gardée »). Un seul à la fois : l'abonnement n'a souvent qu'une connexion.

const Telechargements = {
  liste: null, cle: '', w: null, cours: '', cede: false, abonnes: new Set(), vitesse: 0, souci: null,
  tous() { const k = 'telechargements:' + acct(); if (this.cle !== k) { this.cle = k; this.liste = store.get(k, []); for (const d of this.liste) if (d.etat === 'cours') d.etat = 'attente'; } return this.liste; },
  un(cle) { return S.profile && cle ? this.tous().find((d) => d.cle === cle) : null; },
  connu(cle) { return Boolean(this.un(cle)); },
  fini(cle) { const d = this.un(cle); return Boolean(d && d.etat === 'fini'); },
  garder() { store.set(this.cle, this.liste); },
  dire(cle) { for (const f of this.abonnes) f(cle); },
  ecouter(el, f) { const g = (cle) => { if (!el.isConnected) { if (el.vu) this.abonnes.delete(g); return; } el.vu = true; f(cle); }; this.abonnes.add(g); },

  ajouter(d) {
    if (this.un(d.cle)) return;
    this.tous().push({ ...d, etat: 'attente', recu: 0, total: 0, ajout: Date.now() });
    this.garder();
    Relais.prendre();
    this.suite();
    this.dire(d.cle);
  },
  // Commence le premier de la file, si rien d'autre n'utilise la connexion.
  suite() {
    if (this.cours || this.cede || (Lecteur.actif && !this.fini(L.o.cle))) return;
    const d = this.tous().find((x) => x.etat === 'attente');
    if (!d) { Veille.finir(); if (!Lecteur.actif) Relais.rendre(); return; }
    d.etat = 'cours'; this.cours = d.cle; this.souci = null; this.vitesse = 0;
    Veille.tenir();
    this.atelier().postMessage({ type: 'telecharger', cle: d.cle, url: streamUrl(d.genre === 'film' ? 'movie' : 'series', d.genre === 'film' ? d.v.id : d.ep.id, d.genre === 'film' ? d.v.ext : d.ep.ext) });
    this.dire(d.cle);
  },
  atelier() {
    if (this.w) return this.w;
    const w = this.w = new Worker('moteur.js?v=' + VERSION);
    w.onerror = (e) => { console.warn('téléchargement', e.message); this.w = null; w.terminate(); const d = this.un(this.cours); this.cours = ''; if (d) { d.etat = 'pause'; this.dire(d.cle); } };
    w.onmessage = ({ data: m }) => {
      const d = this.un(m.cle);
      if (!d || m.cle !== this.cours) return;
      if (m.type === 'dl') {
        d.recu = m.recu; d.total = m.total || d.total; this.vitesse = m.vitesse; this.souci = m.souci;
        if (m.recuA) Place.notre(m.recuA);
        if (m.plein) { this.arreter(); d.etat = 'pause'; d.mot = 'Plus de place dans l’iPhone'; this.garder(); toast('Plus assez de place dans l’iPhone pour ce téléchargement.'); }
        Veille.annoncer(d);
        if (Date.now() - (this.ecritA || 0) > 5000) { this.ecritA = Date.now(); this.garder(); }
      } else if (m.type === 'dl-fini') { d.etat = 'fini'; d.recu = d.total = m.total; this.cours = ''; this.garder(); w.postMessage({ type: 'arreter', cle: d.cle }); toast(`${d.titre} est téléchargé.`); this.suite(); }
      else if (m.type === 'dl-erreur') {
        this.cours = ''; d.etat = 'pause';
        d.mot = m.code === 404 ? 'Introuvable chez le fournisseur' : m.format === 'place' ? 'Plus de place dans l’iPhone' : m.format && !['vide', 'page', 'inconnu'].includes(m.format) ? `Format ${m.format}, illisible sur iPhone` : 'Interrompu';
        this.garder(); this.suite();
      }
      this.dire(d.cle);
    };
    return w;
  },
  arreter() { if (!this.cours) return; const d = this.un(this.cours); this.w.postMessage({ type: 'arreter', cle: this.cours }); this.cours = ''; if (d && d.etat === 'cours') d.etat = 'attente'; this.garder(); if (d) this.dire(d.cle); },
  pause(cle) { const d = this.un(cle); if (!d) return; if (this.cours === cle) this.arreter(); d.etat = 'pause'; d.mot = ''; this.garder(); this.dire(cle); this.suite(); },
  relancer(cle) { const d = this.un(cle); if (!d || d.etat === 'fini') return; d.etat = 'attente'; d.mot = ''; this.garder(); Relais.prendre(); this.suite(); this.dire(cle); },
  effacer(cle) {
    if (this.cours === cle) this.arreter();
    this.liste = this.tous().filter((d) => d.cle !== cle);
    this.garder();
    this.atelier().postMessage({ type: 'effacer', cle });
    this.dire(cle);
    this.suite();
  },
  // La lecture passe avant : le téléchargement rend la connexion, puis repart tout seul.
  ceder() { this.arreter(); },
  reprendre() { setTimeout(() => { if (S.profile && !Lecteur.actif) this.suite(); }, 800); },
  part(d) { return d.total ? borne(d.recu / d.total, 0, 1) : 0; },
  mot(d) {
    if (d.etat === 'fini') return fmtSize(d.total);
    const av = d.total ? `${Math.floor(this.part(d) * 100)} % de ${fmtSize(d.total)}` : '';
    if (d.etat === 'pause') return [d.mot || 'En pause', av].filter(Boolean).join(', ');
    if (d.etat === 'attente') return [this.cede ? 'En pause, le Mac utilise l’abonnement' : Lecteur.actif ? 'Reprendra après la lecture' : 'En attente', av].filter(Boolean).join(', ');
    if (this.souci && this.souci.duree > 2000) return this.souci.code ? 'Attend que la connexion se libère' : 'Connexion perdue, nouvel essai…';
    return av ? `${av}${this.vitesse > 20000 ? `, encore ${fmtAbout((d.total - d.recu) / this.vitesse)}` : ''}` : 'Préparation…';
  },
};

// L'iPhone endort une page qui ne fait rien. Un son muet, lancé par l'appui du doigt, la garde éveillée écran verrouillé.
const Veille = {
  son: null, titre: '',
  preparer() { // pendant l'appui
    if (!this.son) {
      const n = 16000, b = new Uint8Array(44 + n), v = new DataView(b.buffer), t = (p, s) => { for (let i = 0; i < s.length; i++) b[p + i] = s.charCodeAt(i); };
      t(0, 'RIFF'); v.setUint32(4, 36 + n, true); t(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); t(36, 'data'); v.setUint32(40, n, true); b.fill(128, 44);
      this.son = h('audio', { loop: true });
      this.son.src = URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
    }
    if (!Lecteur.actif) this.son.play().catch(() => {});
  },
  tenir() { if (this.son && !Lecteur.actif) this.son.play().catch(() => {}); },
  finir() { if (this.son) this.son.pause(); this.titre = ''; },
  annoncer(d) {
    if (Lecteur.actif || !navigator.mediaSession) return;
    const t = `${Math.floor(Telechargements.part(d) * 100)} % téléchargé`;
    if (t === this.titre) return;
    this.titre = t;
    navigator.mediaSession.metadata = new MediaMetadata({ title: d.titre, artist: t, artwork: d.image ? [{ src: d.image }] : [] });
  },
};

const version = (v) => ({ mode: v.mode, id: v.id, key: v.key, ext: v.ext, version: v.version || '', name: v.name });
const dlFilm = (g, v) => ({ cle: 'vod:' + v.id, genre: 'film', titre: g.name, sous: [g.year, v.version].filter(Boolean).join(', '), image: g.icon, v: version(v), g: { mode: 'vod', name: g.name, year: g.year, icon: g.icon } });
const dlEpisode = (g, v, e) => ({ cle: 'ep:' + e.id, genre: 'episode', titre: g.name, sous: `S${e.season} É${e.num} · ${epTitle(g, e)}`, image: g.icon, v: version(v), ep: { ...e, plot: '' }, g: { mode: 'series', name: g.name, year: g.year, icon: g.icon } });

function menuDl(d) {
  const enCours_ = d.etat === 'cours' || d.etat === 'attente';
  choisir(d.titre, [
    { nom: d.etat === 'fini' ? 'Regarder' : 'Regarder pendant le téléchargement', faire: () => lireDl(d) },
    d.etat === 'fini' ? null : enCours_ ? { nom: 'Mettre en pause', faire: () => Telechargements.pause(d.cle) } : { nom: 'Reprendre le téléchargement', faire: () => { Veille.preparer(); Telechargements.relancer(d.cle); } },
    { nom: 'Supprimer de l’iPhone', faire: () => { Telechargements.effacer(d.cle); toast('Supprimé de l’iPhone.'); } },
  ].filter(Boolean));
}
function lireDl(d) {
  Lecteur.debloquer();
  const g = (S.byId[d.genre === 'film' ? 'vod' : 'series'].get(d.v.id)) || { ...d.g, v: [d.v], cats: [] }, p = progress.get(d.genre === 'film' ? d.v.key : 'ep:' + d.ep.id), t = resumable(p) ? p.t : 0;
  if (d.genre === 'film') Lecteur.film(g, d.v, t); else Lecteur.episode(g, d.v, d.ep, t);
}

// Bouton rond avec anneau de progression.
function boutonDl(quoi) {
  const anneau = svg('<svg class="anneau" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="19.5" pathLength="100"/></svg>');
  const b = h('button', { class: 'rond dl' }, anneau, svg(ICO.telecharger), svg('<svg class="ico fait" viewBox="0 0 18 18" aria-hidden="true"><path d="m3.5 9.5 3.700 3.700L14.500 5"/></svg>'.replace(/700/g, '7').replace('500', '5')));
  const peindre = () => {
    const d = Telechargements.un(quoi().cle);
    b.dataset.etat = d ? d.etat : '';
    b.setAttribute('aria-label', !d ? 'Télécharger' : d.etat === 'fini' ? 'Téléchargé' : `Téléchargement, ${Math.floor(Telechargements.part(d) * 100)} %`);
    anneau.style.setProperty('--p', d ? Telechargements.part(d) * 100 : 0);
  };
  peindre();
  Telechargements.ecouter(b, (cle) => { if (cle === quoi().cle) peindre(); });
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    const q = quoi(), d = Telechargements.un(q.cle);
    if (d) { menuDl(d); return; }
    Veille.preparer();
    const premier = !Telechargements.tous().length;
    Telechargements.ajouter(q);
    toast(premier ? 'Téléchargement lancé. Ne fermez pas l’appli : vous pouvez la quitter ou verrouiller l’écran.' : 'Ajouté aux téléchargements.');
  });
  return b;
}

function pageTelechargements() {
  const el = h('section', { class: 'page telechargements', 'aria-label': 'Téléchargements' });
  const place = h('span'), grand = h('div', { class: 'grand' }, h('h1', null, 'Téléchargés'), place), tete = h('header', { class: 'tete' }, retour(), h('b', null, 'Téléchargés'));
  const liste = h('div', { class: 'dl-liste' });
  el.append(tete, grand, liste);
  surveillerTete(el, tete, grand);
  const lignes = new Map();
  const ligne = (d) => {
    const image = h('span', { class: 'tuile' }, h('span', { class: 'epele' }, d.titre)), etat = h('small'), jauge = h('span', { class: 'jauge' }, h('i'));
    picture(image, d.image, 'w342');
    const r = h('div', { class: 'dl-ligne' }, h('button', { class: 'dl-b', onclick: () => lireDl(d) }, image, h('span', null, h('b', null, d.titre), h('small', null, d.sous), etat, jauge)),
      h('button', { class: 'rond', 'aria-label': 'Options', onclick: () => menuDl(Telechargements.un(d.cle) || d) }, svg(trace('0 0 18 18', '<circle class="plein" cx="3" cy="9" r="1.6"/><circle class="plein" cx="9" cy="9" r="1.6"/><circle class="plein" cx="15" cy="9" r="1.6"/>'))));
    r.peindre = () => { const x = Telechargements.un(d.cle); if (!x) return; etat.textContent = Telechargements.mot(x); jauge.hidden = x.etat === 'fini'; jauge.firstChild.style.transform = `scaleX(${Telechargements.part(x)})`; };
    return r;
  };
  const peindre = () => {
    const tous = [...Telechargements.tous()].reverse();
    if (!liste.firstChild || tous.length !== lignes.size || tous.some((d) => !lignes.has(d.cle))) {
      lignes.clear();
      for (const d of tous) lignes.set(d.cle, ligne(d));
      liste.replaceChildren(...(tous.length ? lignes.values() : [h('p', { class: 'vide-texte' }, 'Rien pour l’instant. Le bouton avec la flèche, sur une fiche ou un épisode, garde le titre dans l’iPhone.')]),
        ...(tous.length ? [h('p', { class: 'note' }, 'Un titre téléchargé se regarde sans utiliser votre abonnement. Pour ouvrir l’appli, l’iPhone a besoin d’internet un instant : avant un vol, ouvrez-la et laissez-la en arrière-plan.')] : []));
    }
    for (const r of lignes.values()) r.peindre();
    const n = tous.reduce((a, d) => a + (d.recu || 0), 0);
    place.textContent = n ? fmtSize(n) : '';
  };
  Telechargements.ecouter(liste, peindre);
  peindre();
  return { el, titre: 'Téléchargés', entrer: peindre };
}

// ---------- Un abonnement, deux appareils ----------
// Le Mac et l'iPhone se préviennent : « je prends », « je rends ». Le dernier qui lance une lecture garde la connexion.
// Le téléphone parle directement au Mac par le Wi-Fi, sans service extérieur, sur un chemin qui est une empreinte des identifiants.

function empreinte(texte_) {
  const K = [], H = [], premier = (n) => { for (let i = 2; i * i <= n; i++) if (n % i === 0) return false; return true; };
  for (let n = 2; K.length < 64; n++) if (premier(n)) { if (H.length < 8) H.push((n ** 0.5 % 1) * 2 ** 32 | 0); K.push((n ** (1 / 3) % 1) * 2 ** 32 | 0); }
  const m = new TextEncoder().encode(texte_), n = ((m.length + 8) >> 6) + 1, b = new Uint8Array(n * 64), v = new DataView(b.buffer);
  b.set(m); b[m.length] = 128; v.setUint32(b.length - 4, m.length * 8);
  const r = (x, k) => (x >>> k) | (x << (32 - k)), w = new Int32Array(64);
  for (let o = 0; o < b.length; o += 64) {
    for (let i = 0; i < 64; i++) w[i] = i < 16 ? v.getInt32(o + i * 4) : (w[i - 16] + (r(w[i - 15], 7) ^ r(w[i - 15], 18) ^ (w[i - 15] >>> 3)) + w[i - 7] + (r(w[i - 2], 17) ^ r(w[i - 2], 19) ^ (w[i - 2] >>> 10))) | 0;
    let [a, c, d, e, f, g, i2, j] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (j + (r(f, 6) ^ r(f, 11) ^ r(f, 25)) + ((f & g) ^ (~f & i2)) + K[i] + w[i]) | 0, t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & c) ^ (a & d) ^ (c & d))) | 0;
      j = i2; i2 = g; g = f; f = (e + t1) | 0; e = d; d = c; c = a; a = (t1 + t2) | 0;
    }
    [a, c, d, e, f, g, i2, j].forEach((x, i) => { H[i] = (H[i] + x) | 0; });
  }
  return H.map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
}

const Relais = {
  pris: false, prisA: 0, autre: false, flux: null, dernier: null, fin: 0, rappel: 0, encore: 0, lien: '',
  PERIME: 720000,
  canal() { const p = S.profile; return `http://${store.get('relais-mac', '')}/ipteve-` + empreinte(`IPTeVe|${p.user}|${p.pass}`).slice(0, 40); },
  utile() { return Boolean(S.profile) && !(S.account && Number(S.account.max_connections) > 1) && Boolean(store.get('relais', false) && store.get('relais-mac', '')); },
  // « MacBook-de-Paul » suffit : le reste de l'adresse se complète.
  regler(nom) {
    const n = nom.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/\s+/g, '-').replace(/[’']/g, '');
const [, hote, port] = /^(.*?)(?::(\d+))?$/.exec(n);
    store.set('relais-mac', hote ? `${hote.includes('.') ? hote : hote + '.local'}:${port || 8799}` : '');
    this.couper(); this.ecouter();
  },
  envoyer(quoi) { if (this.utile()) fetch(this.canal(), { method: 'POST', body: JSON.stringify({ quoi }), keepalive: true, credentials: 'omit' }).catch(() => {}); },
  prendre() {
    const deja = this.pris && Date.now() - this.prisA < 5000;
    this.pris = true; this.prisA = Date.now();
    this.changer(false);
    if (!deja) this.envoyer('prend');
    clearInterval(this.rappel);
    this.rappel = setInterval(() => { this.prisA = Date.now(); this.envoyer('prend'); }, 300000);
  },
  rendre() { if (!this.pris || Telechargements.cours || (Lecteur.actif && !video.paused)) return; this.pris = false; clearInterval(this.rappel); this.envoyer('rend'); },
  etat(l) { if (l === this.lien) return; this.lien = l; document.dispatchEvent(new Event('relais')); },
  ecouter() {
    clearTimeout(this.encore);
    if (this.flux) return;
    if (!this.utile()) { this.etat(''); return; }
    this.etat('cherche');
    const f = this.flux = new EventSource(this.canal() + '/sse');
    const perdu = () => { if (this.flux !== f) return; f.close(); this.flux = null; this.etat('absent'); this.encore = setTimeout(() => { if (!document.hidden) this.ecouter(); }, 20000); };
    const garde = setTimeout(() => { if (f.readyState !== 1) perdu(); }, 8000);
    f.onopen = () => { clearTimeout(garde); this.etat('ok'); if (this.pris) this.envoyer('prend'); }; // le Mac vient d'arriver pendant une lecture d'ici
    f.onerror = perdu;
    f.onmessage = (e) => { try { const m = JSON.parse(e.data); this.dernier = { de: m.de, quoi: m.quoi, t: Date.now() - (Number(m.age) || 0) }; this.juger(); } catch {} };
  },
  couper() { clearTimeout(this.encore); if (this.flux) this.flux.close(); this.flux = null; },
  juger() {
    const m = this.dernier;
    if (!m || m.de !== 'mac') return;
    if (m.quoi === 'rend' || Date.now() - m.t > this.PERIME) { this.changer(false); return; }
    if (this.pris && m.t < this.prisA) return; // message d'avant notre lecture
    this.pris = false;
    clearInterval(this.rappel);
    this.changer(true);
  },
  changer(a) {
    clearTimeout(this.fin);
    if (a) this.fin = setTimeout(() => this.changer(false), Math.max(1000, this.dernier.t + this.PERIME - Date.now()));
    if (a === this.autre) return;
    this.autre = a;
    Telechargements.cede = a;
    if (!a) { Telechargements.reprendre(); return; }
    Telechargements.arreter();
    const o = L.o;
    if (!o || Telechargements.fini(o.cle) || o.genre === 'attente') return;
    const t = L.position(), direct = o.genre === 'direct';
    L.noter(true); video.pause(); L.tour++; L.vider(); L.coupe = true; L.vise = direct ? null : t;
    L.dire('La lecture a été lancée sur le Mac.', false, ['Reprendre ici', () => { L.coupe = false; L.veutLire = true; this.prendre(); if (direct) L.ouvrirDirect(); else L.ouvrirFilm(t); }], ['Fermer', () => Lecteur.fermer()]);
    L.montrer(true);
  },
};
document.addEventListener('visibilitychange', () => { if (!S.profile) return; if (document.hidden) { if (!Telechargements.cours && !L.enVignette()) Relais.couper(); } else Relais.ecouter(); });
