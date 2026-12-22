'use strict';
/* Lecteur : films, épisodes et direct. Un seul élément vidéo, gardé toute la vie de l'appli :
   une fois débloqué par un appui, l'iPhone accepte qu'il démarre seul (épisode suivant, chaîne suivante).
   Films : le moteur (moteur.js) fournit des fragments, versés dans un ManagedMediaSource.
   Direct : HLS lu par l'iPhone lui-même ; si la chaîne ne le propose pas, flux TS par mpegts.js. */

const L = { el: $('#lecteur'), o: null, tour: 0, moteur: null, film: 0, cache: 0, fige: false };
L.video = h('video', { playsinline: true, 'webkit-playsinline': true, 'x-webkit-airplay': 'allow', preload: 'auto' });
L.texte = h('div', { class: 'sous-titres', 'aria-live': 'off' });
L.etat = h('div', { class: 'etat', hidden: true });
L.titre = h('b'); L.sousTitre = h('span');
const bouton = (ico, nom, faire, cls = 'rond') => { const b = h('button', { class: cls, 'aria-label': nom, onclick: (e) => { e.stopPropagation(); faire(); L.montrer(); } }, svg(ico)); return b; };
L.bFermer = bouton(ICO.bas, 'Fermer', () => Lecteur.fermer());
L.bPip = bouton(ICO.vignette, 'Vignette', () => L.vignette());
L.bPlein = bouton(ICO.tourner, 'Plein écran', () => { L.plein = !L.plein; L.poserForme(); });
L.bDebout = bouton(ICO.tourner, 'Tourner l’image', () => { L.debout = !L.debout; L.poserForme(); });
L.bPistes = bouton(ICO.pistes, 'Langue et sous-titres', () => L.choisirPistes());
L.bZoom = bouton(ICO.remplir, 'Remplir l’écran', () => { L.zoom = !L.zoom; L.el.classList.toggle('zoom', L.zoom); });
L.bMoins = bouton(ICO.moins10, 'Reculer de 10 secondes', () => L.sauter(-10), 'saut');
L.bPlus = bouton(ICO.plus10, 'Avancer de 10 secondes', () => L.sauter(10), 'saut');
L.bLire = h('button', { class: 'lire', 'aria-label': 'Lecture ou pause', onclick: (e) => { e.stopPropagation(); L.basculer(); L.montrer(); } }, svg(ICO.lire), svg(ICO.pause));
L.avant = h('span', { class: 'temps' }, '0:00'); L.apres = h('span', { class: 'temps' });
L.barre = h('div', { class: 'barre', role: 'slider', tabindex: '0', 'aria-label': 'Position' }, h('div', { class: 'rail' }, h('i', { class: 'charge' }), h('i', { class: 'lu' })), h('i', { class: 'curseur' }));
L.bulle = h('div', { class: 'bulle', hidden: true });
L.direct = h('span', { class: 'direct' }, 'En direct');
L.commandes = h('div', { class: 'commandes' },
  h('header', null, L.bFermer, h('div', { class: 'titres' }, L.titre, L.sousTitre), L.bPip, L.bDebout),
  h('div', { class: 'centre' }, L.bMoins, L.bLire, L.bPlus),
  h('footer', null, L.bulle, h('div', { class: 'ligne-temps' }, L.avant, L.barre, L.apres), h('div', { class: 'ligne-direct' }, L.direct), L.bPistes, L.bZoom, L.bPlein));
L.suite = h('button', { class: 'suite-ep cta', hidden: true });
L.echo = h('div', { class: 'echo', hidden: true });
L.rideau = h('div', { class: 'rideau', hidden: true });
L.scene = h('div', { class: 'scene' }, L.video, L.rideau, L.echo, L.commandes, L.texte, L.etat, L.suite);
L.panneau = h('div', { class: 'panneau' });
L.el.append(L.scene, L.panneau);

const portrait = matchMedia('(orientation: portrait)');
const video = L.video;

// ---------- Forme de l'écran ----------
// Téléphone tenu droit : un film se couche tout seul, même si la rotation du téléphone est verrouillée.
L.poserForme = () => {
  const direct = L.o && L.o.genre === 'direct', couche = portrait.matches && (direct ? L.plein : !L.debout);
  L.el.classList.toggle('couche', couche);
  L.el.classList.toggle('est-direct', Boolean(direct));
  L.el.classList.toggle('enhaut', Boolean(direct) && portrait.matches && !L.plein);
  L.el.classList.toggle('camera-d', !portrait.matches && (window.orientation === -90 || Boolean(screen.orientation && screen.orientation.angle === 270)));
  L.bDebout.hidden = direct || !portrait.matches;
  L.bPlein.hidden = !direct || !portrait.matches;
  L.bZoom.hidden = direct && portrait.matches && !L.plein;
};
// Hauteur de la caméra, mesurée téléphone droit et retenue : couché, iOS ne la donne pas toujours.
const marge = (c) => { const d = h('div', { style: `position:fixed;visibility:hidden;height:env(safe-area-inset-${c},0px)` }); document.body.append(d); const v = d.offsetHeight; d.remove(); return v; };
L.mesurer = () => {
  if (portrait.matches) { const m = marge('top'); if (m > 40) store.set('ilot', m); }
  document.documentElement.style.setProperty('--ilot', `${store.get('ilot', 0)}px`);
  if (L.o && !portrait.matches && video.videoHeight) store.set('mesure', { marges: ['top', 'right', 'bottom', 'left'].map(marge), ecran: [innerWidth, innerHeight], angle: window.orientation, r: L.scene.style.getPropertyValue('--r'), classes: L.el.className, gauche: getComputedStyle(video).left, largeur: getComputedStyle(video).width });
};
portrait.addEventListener('change', () => setTimeout(L.mesurer, 700));
video.addEventListener('playing', () => L.mesurer());
setTimeout(L.mesurer, 1200);
portrait.addEventListener('change', () => L.poserForme());
window.addEventListener('orientationchange', () => L.poserForme());
// Une image très large passerait sous la caméra : la feuille de style la range à côté, d'après ses proportions.
for (const e of ['loadedmetadata', 'resize']) video.addEventListener(e, () => { if (video.videoHeight) L.scene.style.setProperty('--r', (video.videoWidth / video.videoHeight).toFixed(4)); });

// En lecture, iOS allonge sa pastille noire par-dessus l'image. Le mode « transient » l'évite, mais le son suit alors le bouton silencieux de l'iPhone.
// Hors de l'appli (vignette, téléchargement écran verrouillé), il faut le mode normal.
L.reglerSon = () => {
  const s = navigator.audioSession, mode = L.o && !L.enVignette() && !store.get('son-toujours', false) ? 'transient' : 'auto';
  try { if (s && s.type !== mode) s.type = mode; } catch {}
};
video.addEventListener('webkitpresentationmodechanged', () => L.reglerSon());

L.montrer = (reste) => {
  L.el.classList.add('actif');
  clearTimeout(L.cache);
  if (!reste && !video.paused) L.cache = setTimeout(() => { if (!video.paused && !L.tire && L.etat.hidden) L.el.classList.remove('actif'); }, 3400);
};
let roueTimer = 0;
L.dire = (texte, roue, ...actions) => {
  clearTimeout(roueTimer);
  if (!texte && !roue) { L.etat.hidden = true; return; }
  const cle = texte.replace(/\d+ s/, '') + actions.map((a) => a[0]).join();
  if (!L.etat.hidden && L.etat.dataset.cle === cle) { const p = L.etat.querySelector('p'); if (p) p.textContent = texte; return; }
  L.etat.dataset.cle = cle;
  L.etat.replaceChildren(...[roue ? h('i', { class: 'roue', 'aria-hidden': 'true' }) : null, texte ? h('p', null, texte) : null, actions.length ? h('div', { class: 'choix-etat' }, ...actions.map(([nom, f]) => h('button', { class: 'puce', onclick: (e) => { e.stopPropagation(); f(); } }, nom))) : null].filter(Boolean));
  L.etat.hidden = false;
};

// La roue seule n'apparaît que si l'attente dure : un saut déjà prêt ne la fait pas clignoter.
L.patienterImage = () => { clearTimeout(roueTimer); roueTimer = setTimeout(() => { if (L.o && L.etat.hidden && video.readyState < 3) L.dire('', true); }, 260); };

// Un doigt : montre ou cache les commandes. Deux appuis rapides à gauche ou à droite : recule ou avance.
let dernierAppui = 0, coteAppui = 0, appuiTimer = 0;
L.scene.addEventListener('click', (e) => {
  if (e.target.closest('button, .barre, .etat')) return;
  const r = L.scene.getBoundingClientRect(), x = L.el.classList.contains('couche') ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width, cote = x < 0.36 ? -1 : x > 0.64 ? 1 : 0;
  const film = L.o && L.o.genre !== 'direct', t = e.timeStamp;
  clearTimeout(appuiTimer);
  if (film && cote && t - dernierAppui < 320 && cote === coteAppui) { L.sauter(cote * 10, true); dernierAppui = t; return; }
  dernierAppui = t; coteAppui = cote;
  const basculer = () => { if (L.el.classList.contains('actif')) L.el.classList.remove('actif'); else L.montrer(); };
  if (film && cote) appuiTimer = setTimeout(basculer, 240); else basculer();
});

// ---------- Position ----------

const duree = () => (L.o && L.o.genre !== 'direct' ? L.duree || video.duration || 0 : 0);
L.position = () => (L.vise != null ? L.vise : video.currentTime || 0);
L.allerA = (t) => {
  const d = duree();
  t = borne(t, 0, d ? d - 1 : t);
  L.vise = t;
  L.suite.hidden = true;
  if (!L.tampons && !L.modeNatif && L.o && L.o.genre !== 'direct') { L.depart = t; L.peindre(); return; }
  if (L.ms && L.ms.readyState === 'ended' && !L.dedans(t)) L.ms.duration = L.ms.duration;
  video.currentTime = t;
  L.peindre();
};
let sautTotal = 0, sautTimer = 0;
L.sauter = (s, discret) => {
  if (!L.o || L.o.genre === 'direct') return;
  sautTotal += s;
  L.vise = borne(L.position() + s, 0, Math.max(0, duree() - 2));
  L.echo.textContent = `${sautTotal > 0 ? '+' : '−'}${Math.abs(sautTotal)} s`;
  L.echo.className = 'echo ' + (s > 0 ? 'd' : 'g');
  L.echo.hidden = !discret;
  L.peindre();
  clearTimeout(sautTimer);
  sautTimer = setTimeout(() => { sautTotal = 0; L.echo.hidden = true; L.allerA(L.vise); }, 320);
};
L.basculer = () => {
  if (!L.o || !L.etat.hidden && L.coupe && Relais.autre) return;
  L.reveil = false;
  if (video.paused) { L.veutLire = true; if (!Telechargements.fini(L.o.cle)) Relais.prendre(); L.reposer(false); if (video.ended) L.allerA(0); if (L.o.genre === 'direct' && L.coupe) { L.ouvrirDirect(); return; } video.play().catch(() => {}); } else { L.veutLire = false; video.pause(); }
};
L.peindre = () => {
  const d = duree(), t = L.tire ? L.tire.t : L.position(), part = d ? borne(t / d, 0, 1) : 0;
  L.avant.textContent = fmtTime(t);
  L.apres.textContent = d ? '−' + fmtTime(d - t) : '';
  L.barre.style.setProperty('--p', part);
  let charge = part;
  try { for (let i = 0; i < video.buffered.length; i++) if (video.buffered.start(i) <= t + 1 && video.buffered.end(i) >= t) charge = video.buffered.end(i) / (d || 1); } catch {}
  if (L.avance && d && L.octetsParSeconde) charge = Math.max(charge, (t + L.avance / L.octetsParSeconde) / d);
  L.barre.style.setProperty('--c', borne(charge, 0, 1));
  L.barre.setAttribute('aria-valuetext', fmtTime(t));
};
// La barre suit le doigt ; le saut se fait quand il se lève.
const auDoigt = (e) => { const r = L.barre.getBoundingClientRect(); return borne(L.el.classList.contains('couche') ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width, 0, 1) * duree(); };
L.barre.addEventListener('pointerdown', (e) => { if (!duree()) return; L.barre.setPointerCapture(e.pointerId); L.tire = { t: auDoigt(e) }; L.barre.classList.add('tenue'); L.montrer(true); glisser(); });
const glisser = () => { L.bulle.hidden = false; L.bulle.textContent = fmtTime(L.tire.t); L.bulle.style.setProperty('--p', L.tire.t / duree()); L.peindre(); };
L.barre.addEventListener('pointermove', (e) => { if (L.tire) { L.tire.t = auDoigt(e); glisser(); } });
const lacher = (e) => { if (!L.tire) return; const t = L.tire.t; L.tire = null; L.bulle.hidden = true; L.barre.classList.remove('tenue'); if (e.type === 'pointerup') L.allerA(t); L.montrer(); };
L.barre.addEventListener('pointerup', lacher);
L.barre.addEventListener('pointercancel', lacher);

// ---------- Vidéo ----------

video.addEventListener('play', () => { if (L.reveil) return; L.reposer(false); if (L.o && !Relais.pris && !Telechargements.fini(L.o.cle)) Relais.prendre(); L.el.classList.add('joue'); L.montrer(); L.mediaEtat(); });
// Une minute de pause : la connexion est rendue.
L.patienter = () => { clearTimeout(L.pauseTimer); if (L.o) L.pauseTimer = setTimeout(() => { if (video.paused) { L.reposer(true); Relais.rendre(); } }, 60000); };
video.addEventListener('pause', () => { if (L.reveil) return; L.el.classList.remove('joue'); L.montrer(true); L.noter(true); L.mediaEtat(); L.patienter(); });
video.addEventListener('playing', () => { clearTimeout(L.pauseTimer); L.souci = null; L.dire(''); if (L.reveil) { L.reveil = false; return; } if (!L.parti) L.prevenir(); L.parti = L.dejaVu = true; L.leverRideau(); L.essaisDirect = 0; L.montrer(); });
video.addEventListener('waiting', () => { if (L.o && !L.souci) L.patienterImage(); });
video.addEventListener('seeked', () => { L.vise = null; L.peindre(); if (video.readyState >= 3 && !L.souci) L.dire(''); L.lancer(); });
video.addEventListener('loadedmetadata', () => L.caler());
video.addEventListener('canplay', () => { if (!L.o) return; if (L.o.genre !== 'direct') L.souci = null; if (!L.souci) { L.dire(''); L.lancer(); } });
video.addEventListener('timeupdate', () => { if (!L.o) return; L.peindre(); L.ecrireSousTitre(); L.noter(false); L.proposerSuite(); });
video.addEventListener('ended', () => { if (!L.o || L.o.genre === 'direct') return; L.noter(true, true); const n = L.epSuivant(); if (n) n(); else Lecteur.fermer(); });
video.addEventListener('error', () => { if (L.o && video.error && video.getAttribute('src')) L.panne(); });
// Lancée pendant qu'elle se place, la lecture peut rester figée sur iPhone : on ne la lance qu'une fois placée.
L.lancer = () => { if (L.o && L.veutLire && video.paused && !video.seeking && L.calage == null) video.play().catch(() => L.demanderAppui()); };
L.demanderAppui = () => { L.dire(''); L.montrer(true); };
L.mediaEtat = () => { if (navigator.mediaSession) navigator.mediaSession.playbackState = !L.o ? 'none' : video.paused ? 'paused' : 'playing'; };
L.vignette = () => { try { const m = video.webkitPresentationMode; video.webkitSetPresentationMode(m === 'picture-in-picture' ? 'inline' : 'picture-in-picture'); } catch { toast('La vignette n’est pas disponible ici.'); } };
L.enVignette = () => video.webkitPresentationMode === 'picture-in-picture';

// Avancement : toutes les 5 secondes, et à chaque arrêt.
let noteA = 0;
L.noter = (force, fini) => {
  const o = L.o, d = duree();
  if (!o || !o.cleProg || !L.parti || !d || L.vise != null) return;
  if (!force && Date.now() - noteA < 5000) return;
  noteA = Date.now();
  const t = fini ? d : video.currentTime;
  if (!fini && t < 5) return;
  progress.set(o.cleProg, { t: Math.round(t), d: Math.round(d), at: Date.now() });
  if (o.genre === 'episode') progress.set('series:' + o.v.id, { ep: o.ep.id, label: `S${o.ep.season} É${o.ep.num}`, at: Date.now() });
};

// ---------- Films et épisodes ----------

const MS = self.ManagedMediaSource || self.MediaSource;
const sait = (mime) => { try { return Boolean(MS && mime && MS.isTypeSupported(mime)); } catch { return false; } };
L.demarrerMoteur = () => {
  if (L.moteur) return L.moteur;
  const w = L.moteur = new Worker('moteur.js?v=' + VERSION);
  w.onmessage = ({ data: m }) => {
    if (m.type === 'sait') { w.postMessage({ type: 'sait', n: m.n, ok: sait(m.mime) }); return; }
    if (m.film !== L.film || !L.o) return;
    if (m.type === 'duree') { L.duree = m.duree; try { if (L.ms && L.ms.readyState === 'open' && !L.tampons.v.updating && (!L.tampons.a || !L.tampons.a.updating)) L.ms.duration = m.duree; } catch {} L.peindre(); return; }
    if (m.type === 'infos') L.installer(m); else if (m.type === 'lot') L.recevoir(m); else if (m.type === 'etat') L.suivre(m); else if (m.type === 'erreur') L.refus(m);
  };
  w.onerror = (e) => { console.warn('moteur', e.message); L.moteur = null; w.terminate(); if (L.o && L.o.genre !== 'direct') L.dire('La lecture s’est arrêtée.', false, ['Réessayer', () => L.relancer()]); };
  return w;
};
L.dedans = (t, marge = 0.3) => { const b = video.buffered; for (let i = 0; i < b.length; i++) if (b.start(i) - marge <= t && b.end(i) > t + 0.1) return b.end(i); return 0; };

L.ouvrirFilm = (depart) => {
  const o = L.o;
  L.vider();
  L.depart = depart; L.vise = depart || null; L.parti = false; L.duree = o.duree || 0; L.infos = null; L.textes = new Map(); L.avance = 0; L.octetsParSeconde = 0;
  L.souci = null;
  L.dire('', true);
  L.peindre();
  L.demarrerMoteur().postMessage({ type: 'ouvrir', film: ++L.film, url: o.url, cle: o.cle, garder: Telechargements.connu(o.cle), depart, duree: L.duree, audio: store.get('langue', '') });
};

L.installer = (i) => {
  L.infos = i;
  L.duree = i.duree || L.duree;
  L.son = i.son;
  if (i.l && i.h) L.scene.style.setProperty('--r', (i.l / i.h).toFixed(4));
  if (!i.son && i.sons.length) toast(`Le son de ce fichier est en ${i.sons[0].codec}, que l’iPhone ne sait pas lire.`);
  // Sous-titres : le choix précédent ; sinon seulement les « forcés » français (dialogues étrangers).
  const fr = (p) => /^(fr|fre|fra)\b/i.test(p.langue), force = (p) => p.force || /forc/i.test(p.nom), voulu = store.get('sous-titres', '');
  const st = (voulu && i.textes.find((p) => p.langue === voulu && !force(p))) || i.textes.find((p) => fr(p) && force(p));
  L.st = st ? st.id : 0;
  L.bPistes.hidden = i.sons.length < 2 && !i.textes.length && !navigator.audioSession;
  const ms = L.ms = new MS(), tour = L.tour;
  video.disableRemotePlayback = true;
  video.src = URL.createObjectURL(ms);
  ms.addEventListener('sourceopen', () => {
    if (L.ms !== ms || L.tampons) return;
    URL.revokeObjectURL(video.src);
    try {
      L.tampons = { v: ms.addSourceBuffer(i.mimeV), a: i.mimeA ? ms.addSourceBuffer(i.mimeA) : null };
      if (L.duree) ms.duration = L.duree;
    } catch (e) { L.refus({ format: 'lecture', texte: String(e) }); return; }
    for (const b of [L.tampons.v, L.tampons.a]) if (b) { b.timestampOffset = -10; b.addEventListener('updateend', () => L.verser()); b.addEventListener('error', () => console.warn('tampon refusé')); }
    if (tour === L.tour) L.placer(L.depart || 0, true);
  });
  ms.addEventListener('startstreaming', () => L.demander());
};

// Nouvelle position : on vide les tampons et le moteur repart de l'image clé qui précède.
L.placer = (t, premier, son) => {
  L.tourFilm = (L.tourFilm || 0) + 1;
  L.file = []; L.enDemande = true; L.finFilm = false; L.jusqua = t; L.aVider = !premier; L.calage = t;
  if (son != null) L.son = son;
  if (!premier) for (const b of [L.tampons.v, L.tampons.a]) if (b && L.ms.readyState === 'open') { try { b.abort(); b.timestampOffset = -10; } catch {} }
  if (!premier && video.paused) { L.reposer(false); L.patienter(); }
  L.moteur.postMessage({ type: 'placer', t, tour: L.tourFilm, son });
  L.verser();
};
L.recevoir = (m) => {
  for (const s of m.textes) { if (!L.textes.has(s.piste)) L.textes.set(s.piste, new Map()); L.textes.get(s.piste).set(s.t.toFixed(2), s); }
  if (m.tour !== L.tourFilm) return;
  L.enDemande = false;
  for (const [k, x] of [['v', m.iv], ['v', m.v], ['a', m.ia], ['a', m.a]]) if (x) L.file.push([k, x]);
  if (m.jusqua != null) L.jusqua = m.jusqua;
  if (m.fin) L.finFilm = true;
  if (m.debut != null) {
    L.debutLot = m.debut;
    // Fichier sans index ou plus court qu'annoncé : on part de là où le moteur a pu se placer.
    if (L.calage != null && (m.debut > L.calage + 12 || m.debut < L.calage - 40)) { L.calage = m.debut + 0.05; if (L.vise != null) L.vise = L.calage; }
  }
  L.verser();
};
L.verser = () => {
  const t = L.tampons, ms = L.ms;
  if (!t || !ms || ms.readyState === 'closed') return;
  const tous = [t.v, t.a].filter(Boolean);
  if (tous.some((b) => b.updating)) return;
  if (L.aVider) {
    L.aVider = false;
    let vide = false;
    for (const b of tous) if (b.buffered.length) { try { b.remove(0, Infinity); vide = true; } catch {} }
    if (vide) return;
  }
  for (const k of ['v', 'a']) {
    const n = L.file.findIndex((q) => q[0] === k), b = t[k];
    if (n < 0) continue;
    if (!b) { L.file = L.file.filter((q) => q[0] !== k); continue; }
    try { b.appendBuffer(L.file[n][1]); L.file.splice(n, 1); } catch (e) {
      if (e.name !== 'QuotaExceededError') { console.warn('versement', e); if (!video.error) L.panne(String(e)); return; } // déjà en erreur : l'évènement « error » s'en charge
      // Mémoire vidéo pleine : on oublie ce qui est déjà vu, et on réessaie un peu plus tard.
      const avant = video.currentTime - 8;
      if (avant > 1 && b.buffered.length && b.buffered.start(0) < avant) b.remove(0, avant); else { clearTimeout(L.attentePlace); L.attentePlace = setTimeout(() => L.verser(), 1000); return; }
    }
  }
  if (L.file.length && !tous.some((b) => b.updating)) { L.verser(); return; }
  if (tous.some((b) => b.updating)) return;
  L.caler();
  if (L.finFilm) { if (ms.readyState === 'open' && L.jusqua) { try { ms.endOfStream(); } catch {} } return; }
  L.demander();
};
// Place la tête de lecture une fois les premières images arrivées, et saute les petits trous du début.
L.caler = () => {
  if (L.calage == null || !video.readyState || !video.buffered.length) return;
  let t = L.calage;
  if (!L.dedans(t, 0.05)) { const b = video.buffered; for (let i = 0; i < b.length; i++) if (b.start(i) > t - 0.05 && b.start(i) - t < 12) { t = b.start(i) + 0.02; break; } }
  if (!L.dedans(t)) return;
  L.calage = null;
  if (Math.abs(video.currentTime - t) > 0.05) video.currentTime = t; else { L.vise = null; L.lancer(); }
};
// On garde une trentaine de secondes d'avance dans la vidéo ; le reste attend dans la réserve du téléphone.
L.demander = () => {
  if (!L.ms || !L.tampons || L.enDemande || L.finFilm || L.file.length) return;
  const avance = L.jusqua - video.currentTime;
  if (L.calage == null && (avance > 45 || (L.ms.streaming === false && avance > 12))) return;
  L.enDemande = true;
  L.moteur.postMessage({ type: 'suite', tour: L.tourFilm });
};
video.addEventListener('seeking', () => {
  if (!L.tampons || L.calage != null) return;
  const t = video.currentTime;
  if (L.dedans(t)) { L.demander(); return; }
  if (!L.souci) L.patienterImage();
  L.placer(t);
});
// Chien de garde : relance les demandes, et repart si l'iPhone a jeté des images qu'il n'avait pas encore montrées.
setInterval(() => {
  if (!L.o) return;
  if (L.o.genre === 'direct') { L.surveillerDirect(); return; }
  if (!L.tampons) return;
  L.demander();
  const t = video.currentTime, bloque = !video.paused && !video.seeking && L.calage == null && video.readyState < 3;
  if (!bloque) { L.bloqueA = 0; return; }
  if (!L.bloqueA) { L.bloqueA = Date.now(); return; }
  if (Date.now() - L.bloqueA < 2500 || L.file.length || L.enDemande) return;
  const b = video.buffered;
  for (let i = 0; i < b.length; i++) if (b.start(i) > t && b.start(i) - t < 3) { L.bloqueA = 0; video.currentTime = b.start(i) + 0.02; return; }
  if (!L.dedans(t) && L.jusqua > t + 3) { L.bloqueA = 0; L.placer(t); }
}, 1000);

// Horloge figée : l'iPhone dit lire, des images sont prêtes, et rien n'avance. Une pause et une relance le réveillent ; sinon on recharge l'endroit.
let figeT = -1, figeA = 0, figes = 0, bougeA = 0;
setInterval(() => {
  const t = video.currentTime, maintenant = Date.now();
  if (!L.o || document.hidden || video.paused || video.seeking || video.ended || video.readyState < 3 || L.calage != null || t !== figeT) {
    if (t === figeT || video.paused) bougeA = 0; else if (!bougeA) bougeA = maintenant; else if (maintenant - bougeA > 3000) figes = 0;
    figeT = t; figeA = maintenant;
    return;
  }
  if (maintenant - figeA < 900) return;
  figeA = maintenant; bougeA = 0;
  console.warn('image figée', t, ++figes);
  if (figes > 8) { if (figes === 9) L.dire('L’image ne démarre pas.', false, ['Réessayer', () => L.relancer()], ['Fermer', () => Lecteur.fermer()]); return; }
  if (figes % 3 || !L.tampons) { L.reveil = true; setTimeout(() => { L.reveil = false; }, 1500); video.pause(); video.play().catch(() => { L.reveil = false; L.demanderAppui(); }); } else L.placer(t + 0.1);
}, 300);

// Réserve : avance et ennuis de connexion. Tant que des images sont prêtes, rien ne s'affiche.
L.suivre = (e) => {
  L.avance = e.avance;
  if (e.total && L.duree) L.octetsParSeconde = e.total / L.duree;
  if (e.recuA) Place.notre(e.recuA);
  Place.suivre(e.souci);
  const bloque = video.readyState < 3;
  if (e.souci && bloque && e.souci.duree > 1200) { L.souci = e.souci; L.expliquer(e.souci); } else if (L.souci && (!e.souci || !bloque)) { L.souci = null; L.dire('', video.readyState < 3); L.lancer(); }
};
// Place sur l'abonnement : quand l'avons-nous utilisée pour la dernière fois, et combien de temps le fournisseur a mis à nous la rendre.
const Place = {
  a: 0, ecritA: 0, attente: null,
  notre(a) { this.a = Math.max(this.a, a); if (Date.now() - this.ecritA > 10000) { this.ecritA = Date.now(); store.set('place', this.a); } },
  derniere() { return Math.max(this.a, store.get('place', 0)); },
  suivre(souci, abandon) {
    if (souci && REFUSE.has(souci.code)) { if (!this.attente) this.attente = { le: Date.now() - souci.duree, code: souci.code, depuisNous: Math.round((Date.now() - souci.duree - this.derniere()) / 1000) }; this.attente.duree = Math.round(souci.duree / 100) / 10; return; }
    if (!this.attente) return;
    store.set('attentes', [...store.get('attentes', []), { ...this.attente, obtenue: !abandon }].slice(-40));
    this.attente = null;
  },
};
const REFUSE = new Set([401, 403, 405, 429, 456, 458, 509, 513]);
let compteurA = 0, places = null;
L.expliquer = ({ code, duree: d }) => {
  const s = Math.round(d / 1000), quoi = L.o.genre === 'direct' ? 'La chaîne' : L.o.genre === 'episode' ? 'L’épisode' : 'Le film';
  if (!code) { L.dire(s > 20 ? 'Pas de réponse du serveur. Vérifiez votre connexion internet.' : 'Connexion perdue, nouvel essai…', true, ...(s > 20 ? [['Fermer', () => Lecteur.fermer()]] : [])); return; }
  if (!REFUSE.has(code)) { L.dire(`Le serveur répond par une erreur (${code}). Nouvel essai…`, true, ['Fermer', () => Lecteur.fermer()]); return; }
  if (Date.now() - compteurA > 10000) { compteurA = Date.now(); slots().then((p) => { places = p; }); }
  // Le serveur dit seulement « place prise », jamais par qui : on ne l'affirme pas.
  const fermer = ['Fermer', () => Lecteur.fermer()];
  if (places && places.max > 1) L.dire(`Les ${places.max} lectures permises par votre abonnement sont prises. ${quoi} démarre dès qu’une se libère.`, true, fermer);
  else if (s < 45 && Date.now() - d - Place.derniere() < 180000) L.dire(`Votre fournisseur n’a pas encore libéré la lecture précédente. ${quoi} démarre dès que c’est fait (${s} s).`, true);
  else L.dire(`Votre fournisseur compte déjà une lecture en cours sur votre abonnement. ${quoi} démarre dès qu’elle s’arrête. Si rien d’autre ne joue, son compteur se remet à jour en quelques minutes.`, true, fermer);
};
// Deux choses à savoir, dites les premières fois seulement.
L.prevenir = () => {
  const une = (cle, texte) => { const n = store.get(cle, 0); if (n >= 2) return false; store.set(cle, n + 1); toast(texte); return true; };
  if (navigator.audioSession && navigator.audioSession.type === 'transient' && une('vu-silencieux', 'Pas de son ? Désactivez le mode silencieux de l’iPhone.')) return;
  if (APPLI && L.el.classList.contains('couche')) une('vu-tourner', 'Tournez l’iPhone : l’heure et la batterie disparaissent.');
};
L.autreVersion = () => {
  const autres = L.o.g && L.o.genre === 'film' ? L.o.g.v.filter((x) => x !== L.o.v) : [];
  return autres.length ? [['Essayer une autre version', () => choisir('Version', autres.map((x) => ({ nom: x.version || 'Standard', faire: () => Lecteur.film(L.o.g, x, L.position()) })))]] : [];
};
// Le moteur renonce : on dit pourquoi, et on propose ce qui peut marcher.
L.refus = (m) => {
  console.warn('refus', m.code, m.format, m.texte);
  const autre = L.autreVersion();
  const fermer = ['Fermer', () => Lecteur.fermer()];
  if (m.code === 404 || m.code === 410) L.dire('Ce titre n’existe plus chez votre fournisseur.', false, ...autre, fermer);
  else if (m.format === 'lecture' || m.format === 'inconnu' || m.format === 'fragments') L.natif();
  else if (m.format === 'vide' || m.format === 'page') L.dire('Le serveur n’a pas envoyé de film.', false, ['Réessayer', () => L.relancer()], ...autre, fermer);
  else if (m.format) L.dire(`Ce fichier est en ${m.format}, que l’iPhone ne sait pas lire.`, false, ...autre, fermer);
  else L.dire('La lecture s’est arrêtée.', false, ['Réessayer', () => L.relancer()], fermer);
};
// Dernier recours : confier l'adresse telle quelle à l'iPhone.
L.natif = () => {
  if (L.modeNatif) { L.dire('L’iPhone ne sait pas lire ce fichier.', false, ['Fermer', () => Lecteur.fermer()]); return; }
  const t = L.position();
  L.vider();
  L.modeNatif = true;
  video.src = L.o.url;
  if (t) video.addEventListener('loadedmetadata', () => { video.currentTime = t; }, { once: true });
  if (L.veutLire) video.play().catch(() => {});
};
L.panne = (texte) => {
  const o = L.o;
  if (o.genre === 'direct') { L.panneDirect(); return; }
  if (L.modeNatif) { L.dire('L’iPhone ne sait pas lire ce fichier.', false, ['Fermer', () => Lecteur.fermer()]); return; }
  // Ce que l'iPhone a refusé, gardé dans le téléphone pour pouvoir le comprendre ensuite (ni adresse, ni identifiant).
  const i = L.infos, son = i && i.sons.find((p) => p.id === L.son), b = video.buffered;
  const note = { le: Date.now(), cle: o.cle, t: Math.round(L.position() * 10) / 10, vue: Boolean(L.dejaVu), erreur: texte || (video.error ? `${video.error.code} ${video.error.message}` : ''), video: i && i.mimeV, son: son ? `${son.codec} ${son.canaux}` : '', prets: b.length ? [b.start(0), b.end(b.length - 1)] : [] };
  console.warn('panne', JSON.stringify(note));
  store.set('pannes', [...store.get('pannes', []), note].slice(-12));
  if ((L.pannes = (L.pannes || 0) + 1) > 2) { L.dire(L.dejaVu ? 'L’iPhone n’arrive pas à lire ce passage.' : 'L’iPhone n’arrive pas à lire ce fichier.', false, ['Continuer plus loin', () => { L.pannes = 0; L.ouvrirFilm(L.position() + 15); }], ...L.autreVersion(), ['Fermer', () => Lecteur.fermer()]); return; }
  L.ouvrirFilm(L.position());
};
L.relancer = () => { L.pannes = 0; if (L.o.genre === 'direct') L.ouvrirDirect(); else L.ouvrirFilm(L.position()); };
L.reposer = (oui) => { if (oui) Place.suivre(null, true); if (L.o && L.o.genre !== 'direct' && L.moteur) L.moteur.postMessage({ type: 'reposer', oui }); };

// ---------- Sous-titres et langues ----------

L.ecrireSousTitre = () => {
  const m = L.st && L.textes && L.textes.get(L.st);
  let s = '';
  if (m) { const t = video.currentTime; for (const x of m.values()) if (x.t <= t && x.fin > t) s = s ? s + '\n' + x.texte : x.texte; }
  if (L.texte.textContent !== s) L.texte.replaceChildren(...(s ? [h('span', null, s)] : []));
};
const LANGUES = { fre: 'Français', fra: 'Français', fr: 'Français', eng: 'Anglais', en: 'Anglais', spa: 'Espagnol', es: 'Espagnol', ita: 'Italien', it: 'Italien', ger: 'Allemand', deu: 'Allemand', de: 'Allemand', por: 'Portugais', pt: 'Portugais', ara: 'Arabe', ar: 'Arabe', dut: 'Néerlandais', nld: 'Néerlandais', jpn: 'Japonais', ja: 'Japonais', kor: 'Coréen', ko: 'Coréen', rus: 'Russe', ru: 'Russe', tur: 'Turc', pol: 'Polonais', chi: 'Chinois', zho: 'Chinois' };
// « FR Full : SRT » devient « complets », « FR VFF : AC3 5.1 » devient « VFF 5.1 ».
const nomPiste = (p) => {
  const n = String(p.nom || '').replace(/\b(AC-?3|E-?AC-?3|EAC3|AAC|DTS(-HD)?( MA)?|TrueHD|Atmos|SRT|SUBRIP|ASS|PGS|UTF-?8)\b/gi, '').replace(/^\W*(FR|FRE|FRA|FRENCH|FRAN[CÇ]AIS|EN|ENG|ENGLISH|ANGLAIS)\b/i, '').replace(/\bforced?\b|\bforc[ée]s?\b/gi, 'forcés').replace(/\bfull\b|\bcomplets?\b/gi, 'complets').replace(/\bSDH\b/gi, 'malentendants').replace(/[\s:|()[\]-]+/g, ' ').trim();
  return n || (p.force ? 'forcés' : '');
};
const nomLangue = (l) => LANGUES[String(l).toLowerCase().split('-')[0]] || (l && l !== 'und' ? l : 'Langue non précisée');
L.choisirPistes = () => {
  const i = L.infos;
  if (!i) return;
  const canaux = (n) => (n > 6 ? '7.1' : n > 2 ? '5.1' : n === 2 ? 'stéréo' : 'mono');
  choisir('Langue et sous-titres', [
    { titre: 'Son' },
    ...i.sons.map((p) => ({ nom: nomLangue(p.langue), aide: [nomPiste(p), /5\.1|7\.1|st[ée]r[ée]o/i.test(p.nom) ? '' : canaux(p.canaux), p.ok ? '' : `${p.codec}, illisible sur iPhone`].filter(Boolean).join(', '), actif: p.id === L.son, inactif: !p.ok, faire: () => { if (p.id === L.son) return; store.set('langue', p.langue); L.changerSon(p); } })),
    { titre: 'Sous-titres' },
    { nom: 'Aucun', actif: !L.st, faire: () => { L.st = 0; store.del('sous-titres'); L.ecrireSousTitre(); } },
    ...i.textes.map((p) => ({ nom: nomLangue(p.langue), aide: nomPiste(p), actif: p.id === L.st, faire: () => { L.st = p.id; if (!p.force) store.set('sous-titres', p.langue); L.ecrireSousTitre(); } })),
    ...(navigator.audioSession ? [{ titre: 'Bouton silencieux' },
      { nom: 'Coupe aussi le film', aide: 'Rien ne se pose sur l’image', actif: !store.get('son-toujours', false), faire: () => { store.del('son-toujours'); L.reglerSon(); } },
      { nom: 'Ne coupe jamais le film', aide: 'iOS affiche alors sa pastille noire', actif: store.get('son-toujours', false), faire: () => { store.set('son-toujours', true); L.reglerSon(); } }] : []),
  ]);
};
L.changerSon = (p) => {
  const t = video.currentTime;
  L.dire('', true);
  if (L.tampons.a && p.mime) { try { L.tampons.a.abort(); L.tampons.a.changeType(p.mime); } catch (e) { console.warn('changement de son', e); } }
  L.placer(t, false, p.id);
};

// ---------- Épisode suivant ----------

L.epSuivant = () => {
  const o = L.o;
  if (!o || o.genre !== 'episode') return null;
  const i = Infos.peek(o.v), k = i ? i.episodes.findIndex((e) => e.id === o.ep.id) : -1, n = k >= 0 && i.episodes[k + 1];
  return n ? () => Lecteur.episode(o.g, o.v, n, 0) : null;
};
L.proposerSuite = () => {
  const reste = duree() - video.currentTime, n = reste < 35 && reste > 0 && L.parti ? L.epSuivant() : null;
  if (n && L.suite.hidden) { L.suite.replaceChildren(svg(ICO.suivant), 'Épisode suivant'); L.suite.onclick = (e) => { e.stopPropagation(); L.noter(true, true); n(); }; L.suite.hidden = false; } else if (!n && !L.suite.hidden) L.suite.hidden = true;
};

// ---------- Direct ----------

const chargerScript = (src) => new Promise((ok, non) => { const s = h('script', { src }); s.onload = ok; s.onerror = non; document.head.append(s); });
L.ouvrirDirect = async (force) => {
  const o = L.o, tour = ++L.tour;
  L.vider(true);
  L.coupe = false; L.parti = false; L.partiA = Date.now();
  L.dire('', true);
  const formats = (S.account && S.account.allowed_output_formats) || [];
  const voie = L.voie = force || store.get('direct', '') || (formats.length && !formats.includes('m3u8') ? 'ts' : 'hls');
  if (voie === 'hls') {
    video.disableRemotePlayback = false;
    video.src = streamUrl('live', o.c.id, 'm3u8');
    if (L.veutLire) video.play().catch(() => {});
    return;
  }
  if (!self.mpegts) await chargerScript('vendor/mpegts.js?v=' + VERSION).catch(() => {});
  if (tour !== L.tour || L.o !== o) return;
  if (!self.mpegts) { L.dire('Le lecteur n’a pas pu se charger.', false, ['Réessayer', () => L.ouvrirDirect()]); return; }
  Object.assign(mpegts.LoggingControl, { enableVerbose: false, enableDebug: false, enableInfo: false, enableWarn: false });
  video.disableRemotePlayback = true;
  const p = L.ts = mpegts.createPlayer({ type: 'mpegts', isLive: true, url: streamUrl('live', o.c.id, 'ts') }, { enableStashBuffer: true, stashInitialSize: 256 * 1024, autoCleanupSourceBuffer: true, autoCleanupMaxBackwardDuration: 40, autoCleanupMinBackwardDuration: 20, liveBufferLatencyChasing: false });
  p.on(mpegts.Events.ERROR, (type, detail, info) => { if (L.ts === p) L.panneDirect(info && info.code > 0 ? info.code : 0); });
  p.attachMediaElement(video);
  p.load();
  if (L.veutLire) Promise.resolve(p.play()).catch(() => {});
};
L.panneDirect = async (code) => {
  const o = L.o, tour = L.tour;
  if (L.enPanne) return;
  L.enPanne = true;
  const depuis = L.souci ? L.souci.depuis : Date.now(), essais = (L.souci ? L.souci.essais : 0) + 1, voie = L.voie;
  if (code == null) { // l'iPhone ne donne pas le code : on le demande au serveur
    try { const c = new AbortController(); setTimeout(() => c.abort(), 8000); const r = await fetch(streamUrl('live', o.c.id, voie === 'hls' ? 'm3u8' : 'ts'), { signal: c.signal, cache: 'no-store', credentials: 'omit' }); code = r.ok ? -1 : r.status; c.abort(); } catch { code = 0; }
  }
  L.enPanne = false;
  if (tour !== L.tour || L.o !== o) return;
  L.vider(true);
  L.souci = { code, depuis, essais };
  const duree_ = Date.now() - depuis;
  // Réponse correcte mais illisible, ou adresse inconnue : on essaie l'autre voie une fois.
  if ((code === -1 || code === 404 || code === 406) && !L.autreVoie) { L.autreVoie = true; L.souci = null; L.ouvrirDirect(voie === 'hls' ? 'ts' : 'hls'); return; }
  if (code === -1 || code === 404 || (duree_ > 45000 && !REFUSE.has(code))) { L.coupe = true; L.dire('Cette chaîne n’émet pas en ce moment.', false, ['Réessayer', () => { L.souci = null; L.autreVoie = false; L.ouvrirDirect(); }]); return; }
  Place.suivre({ code, duree: duree_ });
  L.expliquer({ code, duree: duree_ });
  clearTimeout(L.reessai);
  L.reessai = setTimeout(() => { if (tour === L.tour && L.o === o) L.ouvrirDirect(voie); }, Math.min(5000, 1000 + essais * 700));
};
L.surveillerDirect = () => {
  if (L.coupe || L.enPanne || video.paused) return;
  if (L.parti) {
    if (L.souci) { L.souci = null; }
    Place.notre(Date.now()); Place.suivre(null);
    if (video.currentTime !== L.vu) { L.vu = video.currentTime; L.vuA = Date.now(); if (!L.valide && Date.now() - L.partiA > 8000) { L.valide = true; store.set('direct', L.voie); } return; }
    if (Date.now() - (L.vuA || 0) > 12000) { L.vuA = Date.now(); L.ouvrirDirect(L.voie); }
  } else if (Date.now() - L.partiA > 20000 && !L.souci) L.panneDirect();
};
const actualiserProgramme = async (c) => {
  const rows = (await shortEpg(c.id)).filter((e) => e.stop > Date.now() / 1000);
  if (!L.o || L.o.c !== c) return;
  const e = enCours(rows), apres = rows.filter((x) => x !== e).slice(0, 3);
  L.sousTitre.textContent = e ? e.title : '';
  L.programme.replaceChildren(...(e ? [h('h2', null, e.title), h('div', { class: 'heures' }, h('span', null, clock(e.start)), h('span', { class: 'jauge' }, h('i', { style: `transform:scaleX(${(Date.now() / 1000 - e.start) / (e.stop - e.start)})` })), h('span', null, clock(e.stop))), e.desc ? h('p', { class: 'resume', onclick: (x) => x.currentTarget.classList.toggle('ouvert') }, e.desc) : null].filter(Boolean) : [h('h2', null, c.name)]),
    ...(apres.length ? [h('ul', null, ...apres.map((x) => h('li', null, h('span', null, clock(x.start)), x.title)))] : []));
};

// ---------- Ouverture et fermeture ----------

L.vider = (garderSouci) => {
  clearTimeout(L.reessai); clearTimeout(L.attentePlace);
  if (L.ts) { const p = L.ts; L.ts = null; try { p.pause(); p.unload(); p.detachMediaElement(); p.destroy(); } catch {} }
  if (L.moteur) L.moteur.postMessage({ type: 'fermer' });
  L.film++;
  L.ms = null; L.tampons = null; L.file = []; L.calage = null; L.enDemande = false; L.finFilm = false; L.modeNatif = false; L.jusqua = 0;
  if (!garderSouci) { L.souci = null; Place.suivre(null, true); }
  if (video.getAttribute('src')) { video.removeAttribute('src'); video.load(); }
  L.texte.replaceChildren();
};
// La couleur de l'affiche prend l'écran, le titre s'y étire, et tout s'efface à la première image.
L.tendreRideau = (o) => {
  const c = Teintes.known(o.image) || Couleurs.de(o.titre), t = h('h1', { class: 'grand-titre' });
  Titre.ecrire(t, o.titre);
  for (const a of L.rideau.getAnimations()) a.cancel();
  L.rideau.replaceChildren(t);
  Couleurs.poser(L.el, c);
  L.rideau.hidden = false;
  L.el.classList.add('prepare');
  Titre.caler(t, L.scene.clientWidth - 150, L.scene.clientHeight * 0.5, 120);
  Titre.etirer(t, 220);
};
L.leverRideau = (net) => {
  if (L.rideau.hidden) return;
  L.el.classList.remove('prepare');
  if (net) { L.rideau.hidden = true; return; }
  fini(anime(L.rideau, [{ opacity: 1 }, { opacity: 0 }], { duration: 380, easing: 'ease-out' })).then(() => { if (!L.el.classList.contains('prepare')) L.rideau.hidden = true; });
};
L.entrer = (o) => {
  const dedans = !L.el.hidden;
  if (L.o) L.noter(true);
  clearTimeout(L.pauseTimer);
  L.o = o; L.tour++; L.veutLire = true; L.pannes = 0; L.dejaVu = false; L.souci = null; L.suite.hidden = true; L.valide = false; L.autreVoie = false;
  if (!Telechargements.fini(o.cle)) { Relais.prendre(); Telechargements.ceder(); }
  L.reveil = false; figes = 0;
  L.reglerSon();
  L.titre.textContent = o.titre; L.sousTitre.textContent = o.sous || '';
  L.bPistes.hidden = true;
  L.bPip.hidden = !(video.webkitSupportsPresentationMode && video.webkitSupportsPresentationMode('picture-in-picture'));
  L.el.classList.remove('joue');
  const film_ = o.genre !== 'direct', part = !dedans && film_ && Depart.recent();
  if (!dedans) { L.debout = false; L.plein = false; L.el.hidden = false; }
  L.poserForme();
  if (!dedans && film_) L.tendreRideau(o);
  if (!film_) L.leverRideau(true);
  if (!dedans) (part ? Depart.couvrir(L.el) : fini(anime(L.el, [{ opacity: 0 }, { opacity: 1 }], { duration: 220 }))).then(() => racine.classList.toggle('film', Boolean(L.o))); else racine.classList.add('film');
  L.montrer(true);
  if (navigator.mediaSession) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: o.titre, artist: o.sous || 'IPTeVe', artwork: o.image ? [{ src: o.image }] : [{ src: 'icone-512.png', sizes: '512x512', type: 'image/png' }] });
    const film = o.genre !== 'direct', regler = (n, f) => { try { navigator.mediaSession.setActionHandler(n, f); } catch {} };
    regler('play', () => { if (video.paused) L.basculer(); }); regler('pause', () => { if (!video.paused) L.basculer(); });
    regler('seekbackward', film ? () => L.sauter(-10) : null); regler('seekforward', film ? () => L.sauter(10) : null); regler('seekto', film ? (d) => L.allerA(d.seekTime) : null);
    regler('nexttrack', null); regler('previoustrack', null);
  }
};

const Lecteur = {
  // À appeler pendant l'appui du doigt : l'iPhone n'autorise le son qu'à un lecteur débloqué ainsi.
  debloquer() { if (!L.debloque) { L.debloque = true; video.load(); } },
  preparer(g) { L.entrer({ genre: 'attente', titre: g.name, image: g.icon }); L.dire('', true); },
  film(g, v, t) {
    const cle = 'vod:' + v.id, i = Infos.peek(v);
    L.entrer({ genre: 'film', g, v, cle, cleProg: v.key, url: streamUrl('movie', v.id, v.ext), titre: g.name, sous: [g.year, v.version].filter(Boolean).join(', '), image: g.icon, duree: (i && i.duration) || v.duration || 0 });
    L.ouvrirFilm(t || 0);
  },
  episode(g, v, ep, t) {
    L.entrer({ genre: 'episode', g, v, ep, cle: 'ep:' + ep.id, cleProg: 'ep:' + ep.id, url: streamUrl('series', ep.id, ep.ext), titre: g.name, sous: `S${ep.season} É${ep.num} · ${epTitle(g, ep)}`, image: g.icon, duree: ep.duration || 0 });
    L.ouvrirFilm(t || 0);
  },
  chaine(c, liste) {
    if (c.rubrique) return;
    const meme = L.o && L.o.genre === 'direct' && L.o.liste === liste;
    L.entrer({ genre: 'direct', c, liste, titre: c.name, image: c.icon });
    Recentes.noter(c);
    if (!meme) {
      if (L.lignes) L.lignes.finir();
      L.programme = h('div', { class: 'programme' });
      L.lignes = listeChaines(L.panneau, liste.length > 1 ? liste : [], { courante: () => L.o && L.o.c, jouer: (x) => { if (x !== L.o.c) Lecteur.chaine(x, liste); } });
      L.panneau.replaceChildren(L.programme, liste.length > 1 ? h('h3', { class: 'intertitre' }, 'Autres chaînes') : '', L.lignes.el);
    } else L.lignes.marquer();
    L.panneau.scrollTop = 0;
    L.programme.replaceChildren(h('h2', null, c.name));
    clearInterval(L.progTimer);
    actualiserProgramme(c);
    L.progTimer = setInterval(() => { if (L.o && L.o.c === c) actualiserProgramme(c); else clearInterval(L.progTimer); }, 60000);
    L.ouvrirDirect();
  },
  async fermer() {
    if (!L.o) return;
    L.noter(true);
    if (Place.a) store.set('place', Place.a);
    L.o = null; L.tour++; L.veutLire = false;
    clearInterval(L.progTimer); clearTimeout(L.pauseTimer); clearTimeout(L.cache);
    if (L.enVignette()) try { video.webkitSetPresentationMode('inline'); } catch {}
    L.vider();
    L.dire('');
    L.mediaEtat();
    L.reglerSon();
    if (L.lignes) { L.lignes.finir(); L.lignes = null; L.panneau.replaceChildren(); }
    Relais.rendre();
    Telechargements.reprendre();
    if (Nav.page && Nav.page.entrer) Nav.page.entrer();
    racine.classList.remove('film');
    await fini(anime(L.el, [{ opacity: 1 }, { opacity: 0 }], { duration: 180 }));
    if (!L.o) { L.el.hidden = true; L.leverRideau(true); }
  },
  get actif() { return Boolean(L.o); },
};

// Appli quittée : l'image s'arrête et la connexion est rendue aussitôt, avant que l'iPhone n'endorme la page ; sinon le fournisseur la compterait encore plusieurs minutes. Au retour, on reprend au même endroit.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    L.noter(true);
    if (Place.a) store.set('place', Place.a);
    if (!L.o || L.enVignette()) return;
    L.reposer('dormir');
    setTimeout(() => { if (document.hidden && L.o && video.paused) { if (L.o.genre === 'direct') { L.coupe = true; L.vider(true); L.enveille = true; } Relais.rendre(); } }, 1500);
  } else if (L.o && L.o.genre !== 'direct') { if (L.veutLire) { L.reposer(false); if (!L.parti) L.lancer(); L.patienter(); } }
  else if (L.o && L.enveille) { L.enveille = false; setTimeout(() => { if (L.o && !Relais.autre && !document.hidden) { Relais.prendre(); L.ouvrirDirect(); } }, Relais.utile() ? 900 : 0); }
});
