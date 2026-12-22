'use strict';
/* Moteur des films, sur un autre fil que l'interface : télécharge, ouvre, découpe et remet en forme.
   Le lecteur demande « suite » quand il a besoin d'images ; chaque changement de position ouvre un nouveau « tour ». */

const V = typeof self !== 'undefined' && self.location ? (/[?&]v=(\w+)/.exec(self.location.search) || [])[1] || '0' : '0';
if (typeof importScripts === 'function') importScripts('reserve.js?v=' + V, 'conteneurs.js?v=' + V, 'fragments.js?v=' + V);

class Film {
  constructor(demande, dire) {
    Object.assign(this, { demande, dire, tour: 0, seq: 0, occupe: false });
    this.res = new Reserve({ url: demande.url, cle: demande.cle, garder: demande.garder, dire: (e) => dire({ type: 'etat', ...e }) });
  }
  async ouvrir() {
    const { depart = 0, audio, sait } = this.demande;
    await this.res.preparer();
    this.f = await ouvrirFichier(this.res);
    this.f.quandIndex = () => this.garder(); // l'index sert à toutes les reprises : on le range dès qu'il est lu
    const { duree, pistes } = await this.f.ouvrir(depart);
    this.duree = duree;
    const video = pistes.filter((p) => p.type === 'video' && p.codec).sort((a, b) => (b.l * b.h) - (a.l * a.h))[0];
    if (!video) { const v = pistes.find((p) => p.type === 'video'); throw Object.assign(new Error('codec'), { format: v ? v.nomCodec : 'inconnu' }); }
    this.video = video;
    this.mimeV = mimeVideo(video);
    if (!await sait(this.mimeV)) throw Object.assign(new Error('codec'), { format: video.codec === 'hvc1' ? 'HEVC' : video.nomCodec });
    this.sons = [];
    for (const p of pistes) if (p.type === 'audio') { p.mime = p.chiffre ? '' : mimeAudio(p); p.ok = Boolean(p.mime) && await sait(p.mime); this.sons.push(p); }
    this.textes = pistes.filter((p) => p.type === 'texte' && p.codec);
    this.images = new Images(video);
    this.brancher(this.meilleurSon(audio));
    if (!this.f.duree && this.demande.duree) this.f.duree = this.demande.duree; // TS : la durée vient du catalogue
    await this.f.placer(depart);
    this.depart = depart;
    this.dire({ type: 'infos', duree, mimeV: this.mimeV, l: video.dl && !video.du ? video.dl : video.l, h: video.dh && !video.du ? video.dh : video.h, codecVideo: video.codec, hdr: Boolean(video.couleur && [16, 18].includes(video.couleur.transfert)),
      son: this.son ? this.son.piste.id : 0, mimeA: this.son ? this.son.piste.mime : '',
      sons: this.sons.map((p) => ({ id: p.id, langue: p.langue, nom: p.nom, canaux: p.canaux, codec: p.codec || p.nomCodec, mime: p.mime, ok: p.ok })),
      textes: this.textes.map((p) => ({ id: p.id, langue: p.langue, nom: p.nom, force: p.force, defaut: p.defaut })) });
    this.garder();
  }
  garder() { if (this.f.morceaux.length) this.res.memoriser(this.f.morceaux); }
  // La langue choisie la dernière fois, sinon le français, sinon la piste marquée par défaut.
  meilleurSon(voulu) {
    const bons = this.sons.filter((p) => p.ok);
    const fr = (p) => /^(fr|fre|fra)\b/i.test(p.langue) || /\b(vff?|vfq|fran[cç]ais|french|truefrench)\b/i.test(p.nom);
    const desc = (p) => /audio.?desc|malvoyant|\bAD\b/i.test(p.nom);
    const note = (p) => (voulu && p.langue === voulu ? 8 : 0) + (fr(p) ? 4 : 0) + (p.defaut ? 2 : 0) - (desc(p) ? 16 : 0);
    return bons.sort((a, b) => note(b) - note(a))[0] || null;
  }
  brancher(piste) {
    this.son = piste ? new Son(piste) : null;
    this.f.choisir(new Set([this.video.id, ...(piste ? [piste.id] : []), ...this.textes.map((p) => p.id)]));
  }

  // Nouvelle position (ou nouvelle langue) : on repart de l'image clé qui précède.
  async placer(t, tour, son) {
    this.tour = tour;
    this.depart = t;
    if (this.occupe) this.res.changer();
    if (son != null) { const p = this.sons.find((x) => x.id === son && x.ok); if (p) this.brancher(p); } else if (this.son) this.son.vider();
    this.images.vider();
    this.aPlacer = t;
    this.initSon = false; this.initVideo = false; this.debut = true; this.fini = false;
    await this.suite(tour);
  }
  async suite(tour) {
    if (this.occupe) { this.encore = tour; return; }
    this.occupe = true;
    try {
      do {
        this.encore = 0; tour = this.tour;
        try { await this.lot(tour); } catch (e) { if (!e.change) throw e; this.encore = this.tour; } // un saut a interrompu l'attente
      } while (this.encore && this.encore === this.tour);
    } catch (e) { if (!this.res.ferme) this.dire({ type: 'erreur', code: e.code || 0, format: e.format || '', texte: String(e.message || e) }); }
    this.occupe = false;
  }
  async lot(tour) {
    if (this.aPlacer != null) {
      const t = this.aPlacer; await this.f.placer(t);
      if (this.f.dureeChangee) { this.f.dureeChangee = false; this.dire({ type: 'duree', duree: this.f.duree }); }
      if (tour !== this.tour) { this.encore = this.tour; return; }
      this.aPlacer = null;
    }
    if (this.fini) { this.dire({ type: 'lot', tour, fin: true, jusqua: this.jusqua }); return; }
    const im = this.images, textes = [], mini = this.debut ? 0.5 : 1.6, maxi = this.debut ? 1.2 : 4;
    let n = 0, poids = 0;
    for (;;) {
      // Coupe : avant une image clé dès qu'il y a de quoi, sinon au bout de quelques secondes.
      let coupe = 0;
      while (n < im.prets.length) {
        const e = im.prets[n], duree = (e.dts - im.prets[0].dts) / ECH_VIDEO;
        if (n && ((e.cle && duree >= mini) || duree >= maxi || poids > 2e7)) { coupe = n; break; }
        poids += e.data.length;
        n++;
      }
      if (coupe) { this.envoyer(tour, coupe, textes, false); return; }
      const x = await this.f.suivant();
      if (tour !== this.tour) { this.encore = this.tour; return; }
      if (!x) { im.sortir(true); this.fini = true; this.envoyer(tour, im.prets.length, textes, true); return; }
      if (x.piste.type === 'texte') { const s = sousTitre(x.piste.codec, x.data); if (s || x.piste.codec === 'tx3g') textes.push({ piste: x.piste.id, t: x.t, fin: x.t + (x.duree || 4), texte: s }); }
      else if (x.piste.type === 'audio') { if (this.son) this.son.ajouter(x); } else im.ajouter(x);
    }
  }
  envoyer(tour, n, textes, fin) {
    const passe = [], m = { type: 'lot', tour, textes, fin };
    const images = n ? this.images.couper(n) : [];
    const premiere = images.length ? images[0].dts + images[0].ecart : null;
    if (images.length) {
      if (!this.initVideo) { m.iv = initVideo(this.video).buffer; this.initVideo = true; passe.push(m.iv); }
      m.v = fragment(++this.seq, images[0].dts, images); passe.push(m.v);
      this.jusqua = (images[images.length - 1].dts + images[images.length - 1].duree) / ECH_VIDEO - BASE;
    }
    if (this.son) {
      const son = this.son.couper(this.debut ? premiere : null);
      if (son) {
        if (!this.initSon) { m.ia = initSon(this.son.regle).buffer; this.initSon = true; passe.push(m.ia); }
        m.a = fragment(++this.seq, son[0].dts, son); passe.push(m.a);
      }
    }
    if (this.debut && premiere != null) m.debut = premiere / ECH_VIDEO - BASE;
    this.debut = false;
    m.jusqua = this.jusqua;
    this.dire(m, passe);
  }
  fermer() { this.tour = -1; this.res.fermer(); }
}

// Téléchargement : on ouvre le fichier (sa taille et son index sont dedans), puis la réserve va jusqu'au bout.
async function telecharger({ url, cle }, dire) {
  const res = new Reserve({ url, cle, garder: true, memoire: 24, dire: (e) => { if (!res.pret || res.fini) return; if (e.entier) res.fini = true; dire({ type: 'dl', ...e }); } });
  await res.preparer();
  if (!res.base) throw Object.assign(new Error('base'), { format: 'place' });
  const t = { res, fermer: () => res.fermer() };
  (async () => {
    const f = await ouvrirFichier(res);
    await f.ouvrir();
    res.noterFilm();
    res.pret = true;
    res.tete = 0;
    // Tout est là : l'index est lu et mis de côté, les sauts seront immédiats.
    while (!res.fini && !res.ferme) await new Promise((ok) => setTimeout(ok, 500));
    if (res.ferme) return;
    await f.index();
    res.memoriser(f.morceaux);
    res.noterFilm();
    dire({ type: 'dl-fini', total: res.total });
  })().catch((e) => { if (!res.ferme) dire({ type: 'dl-erreur', code: e.code || 0, format: e.format || '', texte: String(e.message || e) }); });
  return t;
}

if (typeof importScripts === 'function') {
  let film = null, dl = null;
  const reponses = new Map();
  let question = 0;
  const sait = (mime) => new Promise((ok) => { const n = ++question; reponses.set(n, ok); self.postMessage({ type: 'sait', n, mime }); });
  self.onmessage = async ({ data: m }) => {
    if (m.type === 'sait') { const f = reponses.get(m.n); reponses.delete(m.n); if (f) f(m.ok); return; }
    if (m.type === 'telecharger') {
      if (dl) dl.fermer();
      const passe = (x) => self.postMessage({ cle: m.cle, ...x });
      try { dl = await telecharger(m, passe); } catch (e) { passe({ type: 'dl-erreur', code: 0, format: e.format || '', texte: String(e.message || e) }); }
      return;
    }
    if (m.type === 'arreter') { if (dl) dl.fermer(); dl = null; self.postMessage({ type: 'dl-arrete', cle: m.cle }); return; }
    if (m.type === 'effacer') { const b = await ouvrirBase(); await effacerFilm(b, m.cle).catch(() => {}); b.close(); self.postMessage({ type: 'dl-efface', cle: m.cle }); return; }
    if (m.type === 'ouvrir') {
      if (film) film.fermer();
      const neuf = () => { const f = new Film({ ...m, sait }, (x, passe) => { if (film === f) self.postMessage({ film: m.film, ...x }, passe || []); }); return f; };
      let f = film = neuf();
      try {
        try { await f.ouvrir(); } catch (e) {
          // Ce que le téléphone gardait ne correspond plus au fichier du fournisseur : on l'oublie et on repart de zéro, une fois.
          if (film !== f || e.code || !f.res.ancien || (e.format && e.format !== 'inconnu')) throw e;
          f.fermer();
          await oublierFilm(m.cle);
          if (film !== f) return;
          f = film = neuf();
          await f.ouvrir();
        }
      } catch (e) { if (film === f) self.postMessage({ film: m.film, type: 'erreur', code: e.code || 0, format: e.format || '', texte: String((e && e.stack) || e) }); }
      return;
    }
    if (!film) return;
    if (m.type === 'placer') film.placer(m.t, m.tour, m.son);
    else if (m.type === 'suite') film.suite(m.tour);
    else if (m.type === 'reessayer') film.res.reessayer();
    else if (m.type === 'reposer') film.res.reposer(m.oui);
    else if (m.type === 'fermer') { film.fermer(); film = null; }
  };
} else if (typeof module !== 'undefined') module.exports = { Film };
