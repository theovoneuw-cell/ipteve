'use strict';
/* Ouvre les fichiers MKV et MP4 et en sort, dans l'ordre, les images, le son et les sous-titres, sans rien décoder.
   « src » fournit les octets : vue(pos, n) tout de suite ou null, lire(pos, n) en attendant s'il le faut.
   Un troisième argument dit que la lecture se fait à part (index, repérage) : la tête de lecture ne bouge pas. */

const LATIN = (b) => String.fromCharCode(...b);
const UTF8 = new TextDecoder();
const texte = (b) => UTF8.decode(b).replace(/\0+$/, '');
const entier = (b) => { let v = 0; for (const x of b) v = v * 256 + x; return v; };
const flottant = (b) => { const d = new DataView(b.buffer, b.byteOffset, b.byteLength); return b.length === 4 ? d.getFloat32(0) : b.length === 8 ? d.getFloat64(0) : 0; };

// Ce que l'iPhone ne sait pas lire garde un nom, pour pouvoir le dire.
const NOMS_CODECS = { A_DTS: 'DTS', A_TRUEHD: 'Dolby TrueHD', A_MLP: 'Dolby TrueHD', 'A_MPEG/L2': 'MP2', A_VORBIS: 'Vorbis', V_MPEG2: 'MPEG-2', 'V_MPEG4/ISO/ASP': 'MPEG-4 (DivX)', 'V_MS/VFW/FOURCC': 'un ancien format vidéo', V_VP8: 'VP8', V_VP9: 'VP9', V_AV1: 'AV1',
  'dts-': 'DTS', dtsc: 'DTS', dtse: 'DTS', dtsh: 'DTS', dtsl: 'DTS', mlpa: 'Dolby TrueHD', mp4v: 'MPEG-4 (DivX)' };

// ---------- MKV ----------

const vint = (x) => (x ? Math.clz32(x) - 23 : 0); // longueur d'un nombre EBML d'après son premier octet
function* enfants(b) {
  let p = 0;
  while (p < b.length) {
    const li = vint(b[p]);
    if (!li || li > 4 || p + li >= b.length) return;
    const id = entier(b.subarray(p, p + li)), ls = vint(b[p + li]);
    if (!ls || p + li + ls > b.length) return;
    let t = b[p + li] & (0xff >> ls);
    for (let k = 1; k < ls; k++) t = t * 256 + b[p + li + k];
    const d = p + li + ls;
    yield [id, b.subarray(d, Math.min(b.length, d + t))];
    p = d + t;
  }
}

class Mkv {
  constructor(src) { this.src = src; this.echelle = 1e6; this.duree = 0; this.pistes = []; this.cues = null; this.posCues = 0; this.file = []; this.tc = 0; this.pos = 0; this.choix = new Map(); this.morceaux = []; this.reperes = new Map(); this.groupe = -1; }

  async tete(p, apart) {
    const e = this.src.vue(p, 12, apart) || await this.src.lire(p, 12, apart);
    if (e.length < 2) return null;
    const li = vint(e[0]);
    if (!li || li > 4 || e.length < li + 1) return { mauvais: true };
    const ls = vint(e[li]);
    if (!ls || e.length < li + ls) return { mauvais: true };
    let t = e[li] & (0xff >> ls), uns = t === (0xff >> ls);
    for (let k = 1; k < ls; k++) { t = t * 256 + e[li + k]; uns = uns && e[li + k] === 0xff; }
    return { id: entier(e.subarray(0, li)), d: p + li + ls, t: uns ? -1 : t };
  }

  async ouvrir() {
    let e = await this.tete(0);
    if (!e || e.id !== 0x1a45dfa3) throw Object.assign(new Error('format'), { format: 'inconnu' });
    e = await this.tete(e.d + e.t);
    while (e && e.id !== 0x18538067) { if (e.mauvais || e.t < 0) throw new Error('format'); e = await this.tete(e.d + e.t); }
    if (!e) throw new Error('format');
    this.racine = e.d;
    if (e.t > 0) { this.fin = e.d + e.t; if (!this.src.total) this.src.total = this.fin; }
    const ou = {};
    for (let p = e.d; ;) {
      const x = await this.tete(p);
      if (!x || x.mauvais) throw new Error('format');
      if (x.id === 0x1f43b675) { this.premier = p; break; }
      if (x.id === 0x114d9b74) { for (const [k, b] of enfants(await this.src.lire(x.d, x.t))) if (k === 0x4dbb) { let id = 0, q = -1; for (const [c, v] of enfants(b)) { if (c === 0x53ab) id = entier(v); if (c === 0x53ac) q = entier(v); } if (q >= 0 && !(id in ou)) ou[id] = e.d + q; } }
      else if (x.id === 0x1549a966) this.lireInfos(await this.src.lire(x.d, x.t));
      else if (x.id === 0x1654ae6b) this.lirePistes(await this.src.lire(x.d, x.t));
      else if (x.id === 0x1c53bb6b) { this.lireCues(await this.src.lire(x.d, x.t)); }
      if (x.t < 0) throw new Error('format');
      p = x.d + x.t;
    }
    this.posCues = ou[0x1c53bb6b] || 0;
    if (!this.pistes.length && ou[0x1654ae6b]) { const x = await this.tete(ou[0x1654ae6b]); this.lirePistes(await this.src.lire(x.d, x.t)); }
    if (!this.duree && ou[0x1549a966]) { const x = await this.tete(ou[0x1549a966]); this.lireInfos(await this.src.lire(x.d, x.t)); }
    if (this.premier < 3e6) this.morceaux.push({ pos: 0, buf: await this.src.lire(0, this.premier + 16) });
    this.pos = this.premier;
    return { duree: this.duree, pistes: this.pistes };
  }
  lireInfos(b) {
    let d = 0;
    for (const [id, v] of enfants(b)) { if (id === 0x2ad7b1) this.echelle = entier(v) || 1e6; if (id === 0x4489) d = flottant(v); }
    this.duree = d * this.echelle / 1e9;
  }
  lirePistes(b) {
    for (const [id, e] of enfants(b)) {
      if (id !== 0xae) continue;
      const p = { id: 0, type: '', langue: 'eng', nom: '', defaut: true, force: false, config: null, codecId: '' };
      let type = 0, bcp = '';
      for (const [k, v] of enfants(e)) {
        if (k === 0xd7) p.id = entier(v); else if (k === 0x83) type = entier(v); else if (k === 0x86) p.codecId = texte(v); else if (k === 0x63a2) p.config = v.slice();
        else if (k === 0x22b59c) p.langue = texte(v); else if (k === 0x22b59d) bcp = texte(v); else if (k === 0x536e) p.nom = texte(v);
        else if (k === 0x88) p.defaut = entier(v) === 1; else if (k === 0x55aa) p.force = entier(v) === 1; else if (k === 0x23e383) p.dureeImage = entier(v) / 1e9; else if (k === 0x56aa) p.retard = entier(v) / 1e9;
        else if (k === 0xe0) { for (const [c, w] of enfants(v)) { if (c === 0xb0) p.l = entier(w); if (c === 0xba) p.h = entier(w); if (c === 0x54b0) p.dl = entier(w); if (c === 0x54ba) p.dh = entier(w); if (c === 0x54b2) p.du = entier(w); if (c === 0x55b0) { p.couleur = { matrice: 2, transfert: 2, primaires: 2, plage: 0 }; for (const [f, g] of enfants(w)) { if (f === 0x55b1) p.couleur.matrice = entier(g); if (f === 0x55b9) p.couleur.plage = entier(g); if (f === 0x55ba) p.couleur.transfert = entier(g); if (f === 0x55bb) p.couleur.primaires = entier(g); } } } }
        else if (k === 0xe1) { for (const [c, w] of enfants(v)) { if (c === 0xb5) p.freq = Math.round(flottant(w)); if (c === 0x9f) p.canaux = entier(w); } }
        else if (k === 0x6d80) { for (const [, enc] of enfants(v)) for (const [c, w] of enfants(enc)) { if (c === 0x5034) { p.zip = 0; for (const [f, g] of enfants(w)) { if (f === 0x4254) p.zip = entier(g); if (f === 0x4255) p.entete = g.slice(); } } if (c === 0x5035) p.chiffre = true; } }
      }
      if (bcp) p.langue = bcp;
      p.type = type === 1 ? 'video' : type === 2 ? 'audio' : type === 0x11 ? 'texte' : '';
      const c = p.codecId;
      p.codec = c === 'V_MPEG4/ISO/AVC' ? 'avc1' : c === 'V_MPEGH/ISO/HEVC' ? 'hvc1' : c === 'V_AV1' ? 'av01' : c.startsWith('A_AAC') ? 'mp4a' : c.startsWith('A_AC3') ? 'ac-3' : c === 'A_EAC3' ? 'ec-3' : c === 'A_MPEG/L3' ? 'mp3' : c === 'A_OPUS' ? 'Opus' : c === 'A_FLAC' ? 'fLaC'
        : c === 'S_TEXT/UTF8' || c === 'S_TEXT/ASCII' ? 'srt' : c === 'S_TEXT/ASS' || c === 'S_TEXT/SSA' || c === 'S_ASS' || c === 'S_SSA' ? 'ass' : c === 'S_TEXT/WEBVTT' || c.startsWith('D_WEBVTT') ? 'vtt' : '';
      p.nomCodec = NOMS_CODECS[c] || NOMS_CODECS[c.split('/')[0]] || c.replace(/^[AVS]_/, '');
      if ((p.codec === 'avc1' || p.codec === 'hvc1') && !p.config) p.codec = '';
      p.freq = p.freq || 48000; p.canaux = p.canaux || 2; p.dureeImage = p.dureeImage || 0;
      if (p.type) this.pistes.push(p);
    }
  }
  lireCues(b) {
    const video = this.pistes.find((p) => p.type === 'video'), t = [], o = [], t2 = [], o2 = [];
    for (const [id, c] of enfants(b)) {
      if (id !== 0xbb) continue;
      let temps = 0;
      for (const [k, v] of enfants(c)) {
        if (k === 0xb3) temps = entier(v);
        if (k === 0xb7) { let piste = 0, pos = -1; for (const [f, g] of enfants(v)) { if (f === 0xf7) piste = entier(g); if (f === 0xf1) pos = entier(g); } if (pos >= 0) { if (!video || piste === video.id) { t.push(temps); o.push(pos); } else { t2.push(temps); o2.push(pos); } } }
      }
    }
    const [tt, oo] = t.length ? [t, o] : [t2, o2];
    if (tt.length) this.cues = { t: Float64Array.from(tt), o: Float64Array.from(oo) };
  }
  // L'index dit où est chaque minute du film. Il est souvent au bout du fichier : on le lit à part, une fois, et on le garde.
  async index() {
    if (this.cues || !this.posCues) return this.cues;
    const x = await this.tete(this.posCues, true);
    if (x && x.id === 0x1c53bb6b && x.t > 0 && x.t < 4e7) {
      const b = await this.src.lire(x.d, x.t, true);
      if (b.length === x.t) { this.lireCues(b); if (x.t < 4e6) this.morceaux.push({ pos: this.posCues, buf: await this.src.lire(this.posCues, x.d - this.posCues + x.t, true) }); }
    }
    this.posCues = 0;
    if (this.cues && this.quandIndex) this.quandIndex();
    return this.cues;
  }

  choisir(ids) { this.choix = new Map(this.pistes.filter((p) => ids.has(p.id)).map((p) => [p.id, p])); }

  async placer(t) {
    this.file = []; this.tc = 0;
    if (t <= 0.5) { this.pos = this.premier; return; }
    const cible = t * 1e9 / this.echelle;
    if (!this.cues) { const p = await this.surPlace(cible); if (p >= 0) { this.pos = p; return; } }
    const c = await this.index();
    if (c) {
      let a = 0, z = c.t.length;
      while (a < z) { const m = (a + z) >> 1; if (c.t[m] <= cible) a = m + 1; else z = m; }
      this.pos = a ? this.racine + c.o[a - 1] : this.premier;
      return;
    }
    await this.chercher(cible);
  }
  // Pas encore d'index, mais cette minute est déjà dans le téléphone, ou sur le point d'y arriver : on la retrouve sur place, sans nouvelle connexion.
  // Rend la place d'un groupe un peu avant la cible (l'image clé d'où repartir), ou -1.
  async surPlace(cible) {
    const src = this.src, seconde = 1e9 / this.echelle, avant = cible - 8 * seconde;
    if (!src.bout) return -1;
    let a = this.premier, ta = 0;
    for (const [pos, t] of this.reperes) if (t <= avant && pos > a) { a = pos; ta = t; }
    let z = src.bout(a);
    const debit = src.total && this.duree ? src.total / this.duree / seconde : 0;
    // On vise d'après le débit, puis on resserre entre deux groupes connus.
    for (let k = 0; debit && k < 14 && z - a > 4e6; k++) {
      const p = Math.round(Math.min(z - 2e6, Math.max(a + 1e6, a + (avant - ta) * debit * (k % 3 === 2 ? 0.5 : 1) - 5e5)));
      const q = await this.grappe(p, z, true), t = q < 0 ? -1 : await this.heure(q, true);
      if (q < 0 || t < 0 || t > avant) z = p; else { a = q; ta = t; }
    }
    // Puis de groupe en groupe ; au bout de ce qui est là, on suit le téléchargement s'il y arrive en quelques secondes.
    for (let p = a, n = 0; n < 400; n++) {
      const la = src.present(p, 32);
      if (!la && !(debit && (cible - ta) * debit < src.vitesse() * 5)) return -1;
      const e = await this.tete(p, la);
      if (!e || e.mauvais || e.t < 0) return -1;
      if (e.id === 0x1f43b675) { const t = await this.heure(p, la); if (t < 0) return -1; if (t > avant) return a; a = p; ta = t; }
      p = e.d + e.t;
    }
    return -1;
  }
  // L'heure notée en tête d'un groupe, ou -1.
  async heure(p, apart) {
    const e = await this.tete(p, apart);
    if (!e || e.id !== 0x1f43b675) return -1;
    const y = await this.tete(e.d, apart);
    if (!y || y.id !== 0xe7 || y.t < 1 || y.t > 8) return -1;
    const t = entier(await this.src.lire(y.d, y.t, apart));
    if (!this.cues) this.reperes.set(p, t);
    return t;
  }
  // Fichier sans index : on vise au débit moyen, puis on corrige une ou deux fois d'après l'heure trouvée. Chaque essai est une connexion : on s'arrête dès qu'on est assez près.
  async chercher(cible) {
    const fin = this.src.total, seconde = 1e9 / this.echelle, duree = this.duree * seconde;
    this.pos = this.premier;
    if (!fin || !duree) return;
    let a = this.premier, ta = 0, z = fin, tz = duree;
    for (const [pos, t] of this.reperes) if (t <= cible && pos > a) { a = pos; ta = t; } else if (t > cible && pos < z) { z = pos; tz = t; }
    this.pos = a;
    for (let k = 0; k < 4 && z - a > 4e6 && cible - ta > 20 * seconde; k++) {
      const p = Math.max(a + 1, Math.floor(a + (z - a) * Math.max(0, cible - 8 * seconde - ta) / Math.max(1, tz - ta)));
      const q = await this.grappe(p, Math.min(z, p + 6e7), true), t = q < 0 ? -1 : await this.heure(q, true);
      if (t < 0) { z = p; tz = Math.max(ta, cible - 8 * seconde); continue; }
      if (Math.abs(t - cible) < 45 * seconde) { this.pos = q; return; }
      if (t <= cible) { a = this.pos = q; ta = t; } else { z = p; tz = t; }
    }
  }
  async grappe(p, fin, apart) {
    while (p < fin) {
      const n = Math.min(1 << 18, fin - p), b = await this.src.lire(p, n, apart);
      for (let i = 0; i + 4 <= b.length; i++) if (b[i] === 0x1f && b[i + 1] === 0x43 && b[i + 2] === 0xb6 && b[i + 3] === 0x75) return p + i;
      if (b.length < n || n < 8) return -1;
      p += b.length - 3;
    }
    return -1;
  }

  async suivant() {
    for (;;) {
      if (this.file.length) return this.file.shift();
      if (this.fin && this.pos >= this.fin) return null;
      const e = await this.tete(this.pos);
      if (!e) return null;
      if (e.mauvais || (e.t < 0 && e.id !== 0x1f43b675 && e.id !== 0x18538067) || e.t > 2e9) { const q = await this.grappe(this.pos + 1, this.pos + 3e8); if (q < 0) return null; this.pos = q; continue; }
      if (e.id === 0x1f43b675 || e.id === 0x18538067) { this.groupe = e.id === 0x1f43b675 ? this.pos : -1; this.pos = e.d; continue; }
      if (e.id === 0xe7) { this.tc = entier(this.src.vue(e.d, e.t) || await this.src.lire(e.d, e.t)); this.pos = e.d + e.t; if (this.groupe >= 0 && !this.cues) this.reperes.set(this.groupe, this.tc); this.groupe = -1; continue; }
      if (e.id === 0xa3 || e.id === 0xa0) {
        this.pos = e.d + e.t;
        if (e.id === 0xa3) {
          const n = this.src.vue(e.d, 4) || await this.src.lire(e.d, 4);
          if (n.length < 4) return null;
          const ln = vint(n[0]), piste = ln === 1 ? n[0] & 0x7f : ((n[0] & 0x3f) << 8) | n[1];
          if (!this.choix.has(piste)) continue;
        }
        const b = this.src.vue(e.d, e.t) || await this.src.lire(e.d, e.t);
        if (b.length < e.t) return null; // fichier coupé
        if (e.id === 0xa3) await this.bloc(b, (b[vint(b[0]) + 2] & 0x80) !== 0, 0);
        else {
          let bloc = null, duree = 0, ref = false;
          for (const [k, v] of enfants(b)) { if (k === 0xa1) bloc = v; if (k === 0x9b) duree = entier(v); if (k === 0xfb) ref = true; }
          if (bloc) await this.bloc(bloc, !ref, duree * this.echelle / 1e9);
        }
        continue;
      }
      this.pos = e.d + e.t;
    }
  }
  async bloc(b, cle, duree) {
    const ln = vint(b[0]);
    if (!ln || ln > 2) return;
    const piste = this.choix.get(ln === 1 ? b[0] & 0x7f : ((b[0] & 0x3f) << 8) | b[1]);
    if (!piste) return;
    const rel = ((b[ln] << 8) | b[ln + 1]) << 16 >> 16, lacet = (b[ln + 2] >> 1) & 3, t = (this.tc + rel) * this.echelle / 1e9 - (piste.retard || 0);
    let p = ln + 3, morceaux = [];
    if (!lacet) morceaux = [b.subarray(p)];
    else {
      const n = b[p++] + 1, tailles = [];
      if (lacet === 2) { const k = (b.length - p) / n; for (let i = 0; i < n; i++) tailles.push(k); }
      else if (lacet === 1) { let reste = 0; for (let i = 0; i < n - 1; i++) { let s = 0, x; do { x = b[p++]; s += x; } while (x === 255); tailles.push(s); reste += s; } tailles.push(b.length - p - reste); }
      else {
        let s = 0, reste = 0;
        for (let i = 0; i < n - 1; i++) { const l = vint(b[p]); let v = b[p] & (0xff >> l); for (let k = 1; k < l; k++) v = v * 256 + b[p + k]; s = i ? s + v - (2 ** (7 * l - 1) - 1) : v; p += l; tailles.push(s); reste += s; }
        tailles.push(b.length - p - reste);
      }
      for (const s of tailles) { morceaux.push(b.subarray(p, p + s)); p += s; }
    }
    for (let i = 0; i < morceaux.length; i++) {
      let d = morceaux[i];
      if (piste.zip === 3 && piste.entete) { const x = new Uint8Array(piste.entete.length + d.length); x.set(piste.entete); x.set(d, piste.entete.length); d = x; }
      else if (piste.zip === 0) d = new Uint8Array(await new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
      this.file.push({ piste, t, cle, data: d, duree, suite: i > 0 });
    }
  }
}

// ---------- MP4 ----------

function* boites(b, p = 0) {
  while (p + 8 <= b.length) {
    const d = new DataView(b.buffer, b.byteOffset + p);
    let t = d.getUint32(0), k = 8;
    const nom = LATIN(b.subarray(p + 4, p + 8));
    if (t === 1) { t = d.getUint32(8) * 2 ** 32 + d.getUint32(12); k = 16; } else if (t === 0) t = b.length - p;
    if (t < k) return;
    yield [nom, b.subarray(p + k, Math.min(b.length, p + t)), b.subarray(p, Math.min(b.length, p + t))];
    p += t;
  }
}
const trouver = (b, ...chemin) => { for (const n of chemin) { let x = null; for (const [nom, d] of boites(b)) if (nom === n) { x = d; break; } if (!x) return null; b = x; } return b; };
const u32 = (b, p) => (b[p] * 2 ** 24) + ((b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]);

class Mp4 {
  constructor(src) { this.src = src; this.pistes = []; this.duree = 0; this.choix = []; this.morceaux = []; }
  async ouvrir(depart) {
    let p = 0, moov = null, fin = 0;
    for (let k = 0; k < 64 && !moov; k++) {
      const e = await this.src.lire(p, 16, true);
      if (e.length < 8) break;
      let t = u32(e, 0);
      const nom = LATIN(e.subarray(4, 8));
      if (!k && !/^(ftyp|moov|free|skip|wide|mdat|styp)$/.test(nom)) throw Object.assign(new Error('format'), { format: 'inconnu' });
      if (t === 1) t = u32(e, 8) * 2 ** 32 + u32(e, 12);
      if (nom === 'moov') { const tout = await this.src.lire(p, t, true); if (tout.length < t) break; moov = tout.subarray(8); if (t < 8e6) this.morceaux.push({ pos: 0, buf: await this.src.lire(0, 32, true) }, { pos: p, buf: tout }); }
      // La table est après les images : on prend d'abord de quoi montrer le début, pour démarrer dès qu'elle est lue.
      else if (nom === 'mdat' && !(depart > 0.5) && t > 6e6 && this.src.amorcer) await this.src.amorcer(p, 6e6, 2500);
      if (t < 8) break;
      p += t; fin = p;
    }
    if (!moov) throw new Error('format');
    if (trouver(moov, 'mvex')) throw Object.assign(new Error('format'), { format: 'fragments' });
    const mvhd = trouver(moov, 'mvhd'), v1 = mvhd[0] === 1, ech = u32(mvhd, v1 ? 20 : 12);
    this.duree = (v1 ? u32(mvhd, 24) * 2 ** 32 + u32(mvhd, 28) : u32(mvhd, 16)) / ech;
    for (const [nom, trak] of boites(moov)) if (nom === 'trak') this.lirePiste(trak, ech);
    if (!this.duree) this.duree = Math.max(0, ...this.pistes.map((x) => x.fin));
    if (!this.src.total) this.src.total = Math.max(fin, ...this.pistes.map((x) => (x.n ? x.ou[x.n - 1] + x.taille[x.n - 1] : 0)));
    return { duree: this.duree, pistes: this.pistes };
  }
  lirePiste(trak, echMvhd) {
    const mdia = trouver(trak, 'mdia'), stbl = mdia && trouver(mdia, 'minf', 'stbl');
    if (!stbl) return;
    const genre = LATIN(trouver(mdia, 'hdlr').subarray(8, 12)), mdhd = trouver(mdia, 'mdhd'), tkhd = trouver(trak, 'tkhd'), stsd = trouver(stbl, 'stsd');
    const type = genre === 'vide' ? 'video' : genre === 'soun' ? 'audio' : /^(sbtl|text|subt)$/.test(genre) ? 'texte' : '';
    if (!type || !stsd) return;
    const v = mdhd[0] === 1, ech = u32(mdhd, v ? 20 : 12), lg = (mdhd[v ? 32 : 20] << 8) | mdhd[v ? 33 : 21];
    const [entree] = [...boites(stsd.subarray(8))].map(([nom, , tout]) => ({ nom, tout }));
    if (!entree) return;
    const p = { id: u32(tkhd, tkhd[0] === 1 ? 20 : 12), type, ech, nom: '', defaut: (tkhd[3] & 1) === 1, force: false, codecId: entree.nom, entree: entree.tout.slice(),
      langue: lg ? String.fromCharCode(((lg >> 10) & 31) + 96, ((lg >> 5) & 31) + 96, (lg & 31) + 96) : 'und', nomCodec: NOMS_CODECS[entree.nom] || entree.nom };
    if (type === 'video') {
      p.l = (entree.tout[32] << 8) | entree.tout[33]; p.h = (entree.tout[34] << 8) | entree.tout[35];
      for (const [nom, d] of boites(entree.tout, 86)) { if (nom === 'avcC') { p.codec = 'avc1'; p.config = d.slice(); } if (nom === 'hvcC') { p.codec = 'hvc1'; p.config = d.slice(); } if (nom === 'av1C') { p.codec = 'av01'; p.config = d.slice(); } }
      if (p.codec === 'hvc1') p.entree.set([0x68, 0x76, 0x63, 0x31], 4); // « hev1 » → « hvc1 », le seul nom sûr chez Apple
    } else if (type === 'audio') {
      p.canaux = (entree.tout[24] << 8) | entree.tout[25]; p.freq = (entree.tout[32] << 8) | entree.tout[33];
      p.codec = entree.nom === 'mp4a' ? 'mp4a' : entree.nom === 'ac-3' ? 'ac-3' : entree.nom === 'ec-3' ? 'ec-3' : entree.nom === 'Opus' || entree.nom === 'fLaC' ? entree.nom : '';
      const v1s = (entree.tout[16] << 8) | entree.tout[17];
      if (p.codec === 'mp4a' && !v1s) { const es = [...boites(entree.tout, 36)].find(([n]) => n === 'esds'); p.objet = es ? this.objet(es[1]) : null; if (p.objet && (p.objet.type === 0x6b || p.objet.type === 0x69)) p.codec = 'mp3'; if (p.objet) p.config = p.objet.asc; }
    } else p.codec = entree.nom === 'tx3g' ? 'tx3g' : '';

    // Décalage de montage : un départ différé ou un début coupé.
    let decal = 0;
    const elst = trouver(trak, 'edts', 'elst');
    if (elst) { const n = u32(elst, 4), w = elst[0] === 1; for (let i = 0, q = 8; i < n; i++, q += w ? 20 : 12) { const dur = w ? u32(elst, q) * 2 ** 32 + u32(elst, q + 4) : u32(elst, q), m = w ? u32(elst, q + 12) : u32(elst, q + 4); if (m === 0xffffffff) decal += dur / echMvhd; else { decal -= m / ech; break; } } }
    p.decal = decal;

    const stts = trouver(stbl, 'stts'), ctts = trouver(stbl, 'ctts'), stsc = trouver(stbl, 'stsc'), stsz = trouver(stbl, 'stsz'), stco = trouver(stbl, 'stco'), co64 = trouver(stbl, 'co64'), stss = trouver(stbl, 'stss');
    const fixe = u32(stsz, 4), n = u32(stsz, 8);
    const taille = new Uint32Array(n), ou = new Float64Array(n), dts = new Float64Array(n), cto = ctts ? new Int32Array(n) : null;
    for (let i = 0; i < n; i++) taille[i] = fixe || u32(stsz, 12 + 4 * i);
    for (let i = 0, k = 0, t = 0, m = u32(stts, 4); i < m; i++) { const c = u32(stts, 8 + 8 * i), d = u32(stts, 12 + 8 * i); for (let j = 0; j < c && k < n; j++) { dts[k++] = t; t += d; } p.fin = t / ech; }
    if (cto) for (let i = 0, k = 0, m = u32(ctts, 4); i < m; i++) { const c = u32(ctts, 8 + 8 * i), d = u32(ctts, 12 + 8 * i) | 0; for (let j = 0; j < c && k < n; j++) cto[k++] = d; }
    const blocs = u32(stco || co64, 4), m = u32(stsc, 4);
    for (let i = 0, k = 0; i < m; i++) {
      const de = u32(stsc, 8 + 12 * i), par = u32(stsc, 12 + 12 * i), a = i + 1 < m ? u32(stsc, 20 + 12 * i) : blocs + 1;
      for (let c = de; c < a && k < n; c++) { let o = stco ? u32(stco, 4 + 4 * c) : u32(co64, 8 * c) * 2 ** 32 + u32(co64, 8 * c + 4); for (let j = 0; j < par && k < n; j++) { ou[k] = o; o += taille[k++]; } }
    }
    let cles = null;
    if (stss) { cles = new Uint8Array(n); for (let i = 0, c = u32(stss, 4); i < c; i++) cles[u32(stss, 8 + 4 * i) - 1] = 1; }
    Object.assign(p, { n, taille, ou, dts, cto, cles, k: 0 });
    if (n) this.pistes.push(p);
  }
  objet(b) {
    let p = 4;
    const lire = () => { const tag = b[p++]; let l = 0, x; do { x = b[p++]; l = (l << 7) | (x & 127); } while (x & 128); return [tag, l]; };
    const [t3] = lire(); if (t3 !== 3) return null;
    p += 2; const f = b[p++]; if (f & 128) p += 2; if (f & 64) p += 1 + b[p]; if (f & 32) p += 2;
    const [t4] = lire(); if (t4 !== 4) return null;
    const type = b[p]; p += 13;
    const [t5, l5] = lire();
    return { type, asc: t5 === 5 ? b.slice(p, p + l5) : null };
  }
  index() { return Promise.resolve(true); }
  choisir(ids) { this.choix = this.pistes.filter((p) => ids.has(p.id)); }
  temps(p, k) { return (p.dts[k] + (p.cto ? p.cto[k] : 0)) / p.ech + p.decal; }
  async placer(t) {
    const video = this.choix.find((p) => p.type === 'video');
    let debut = t;
    for (const p of [video, ...this.choix.filter((x) => x !== video)]) {
      if (!p) continue;
      let a = 0, z = p.n;
      while (a < z) { const m = (a + z) >> 1; if (p.dts[m] / p.ech + p.decal <= (p === video ? t : debut)) a = m + 1; else z = m; }
      let k = Math.max(0, a - 1);
      if (p === video) { while (k > 0 && p.cles && !(p.cles[k] && this.temps(p, k) <= t + 0.001)) k--; debut = this.temps(p, k); }
      p.k = k;
    }
  }
  async suivant() {
    let p = null;
    for (const x of this.choix) if (x.k < x.n && (!p || x.ou[x.k] < p.ou[p.k])) p = x;
    if (!p) return null;
    const k = p.k++, data = this.src.vue(p.ou[k], p.taille[k]) || await this.src.lire(p.ou[k], p.taille[k]);
    if (data.length < p.taille[k]) return null;
    const suite = k + 1 < p.n ? (p.dts[k + 1] - p.dts[k]) / p.ech : 0;
    return { piste: p, t: this.temps(p, k), dts: p.dts[k] / p.ech + p.decal, cle: !p.cles || p.cles[k] === 1, data, duree: suite };
  }
}

// ---------- MPEG-TS ----------
// Paquets de 188 octets (192 pour le M2TS). Pas d'index : on vise d'après le débit, on lit l'heure trouvée, on corrige.

// Lecture bit à bit des réglages H.264, sans les octets d'échappement.
const sansEchappement = (b) => { const o = []; for (let i = 0; i < b.length; i++) { if (i > 1 && b[i] === 3 && b[i - 1] === 0 && b[i - 2] === 0 && i + 1 < b.length && b[i + 1] < 4) continue; o.push(b[i]); } return Uint8Array.from(o); };
class BitsExp {
  constructor(b) { this.b = b; this.p = 0; }
  bit() { const v = ((this.b[this.p >> 3] || 0) >> (7 - (this.p & 7))) & 1; this.p++; return v; }
  lire(n) { let v = 0; while (n--) v = v * 2 + this.bit(); return v; }
  ue() { let z = 0; while (!this.bit() && z < 32) z++; return (2 ** z) - 1 + this.lire(z); }
  se() { const v = this.ue(); return v & 1 ? (v + 1) / 2 : -v / 2; }
}
function lireSps(nal) {
  const b = new BitsExp(sansEchappement(nal.subarray(1))), profil = b.lire(8);
  b.lire(16); b.ue();
  let chroma = 1;
  if ([100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135].includes(profil)) {
    chroma = b.ue(); if (chroma === 3) b.bit(); b.ue(); b.ue(); b.bit();
    if (b.bit()) for (let i = 0; i < (chroma !== 3 ? 8 : 12); i++) if (b.bit()) { let d = 8, s = 8; for (let j = 0; j < (i < 6 ? 16 : 64); j++) { if (s) s = (d + b.se() + 256) % 256; d = s || d; } }
  }
  b.ue();
  const poc = b.ue();
  if (poc === 0) b.ue(); else if (poc === 1) { b.bit(); b.se(); b.se(); const n = b.ue(); for (let i = 0; i < n; i++) b.se(); }
  b.ue(); b.bit();
  const lm = b.ue() + 1, hm = b.ue() + 1, cadre = b.bit();
  if (!cadre) b.bit();
  b.bit();
  let cg = 0, cd = 0, ch = 0, cb = 0;
  if (b.bit()) { cg = b.ue(); cd = b.ue(); ch = b.ue(); cb = b.ue(); }
  const ux = chroma === 0 || chroma === 3 ? 1 : 2, uy = (chroma === 1 ? 2 : 1) * (2 - cadre);
  return { l: lm * 16 - (cg + cd) * ux, h: (2 - cadre) * hm * 16 - (ch + cb) * uy };
}
// Unités d'une image H.264 en « Annex B » (00 00 01) → liste des unités.
function* unites(d) {
  let i = 0, debut = -1;
  const n = d.length;
  while (i + 2 < n) {
    if (d[i] === 0 && d[i + 1] === 0 && d[i + 2] === 1) { if (debut >= 0) { let f = i; while (f > debut && d[f - 1] === 0) f--; yield d.subarray(debut, f); } i += 3; debut = i; continue; }
    i++;
  }
  if (debut >= 0 && debut < n) yield d.subarray(debut, n);
}
// Ces octets commencent-ils par le début d'une image (séparateur, réglages, ou première tranche) ?
function commenceImage(d) {
  let i = 0;
  while (i < 8 && d[i] === 0) i++;
  if (i < 2 || d[i] !== 1 || d.length < i + 3) return false;
  const k = d[i + 1] & 31;
  return (k >= 6 && k <= 9) || (k >= 1 && k <= 5 && (d[i + 2] & 0x80) !== 0);
}
const TAILLES_AC3 = [[64, 69, 96], [64, 70, 96], [80, 87, 120], [80, 88, 120], [96, 104, 144], [96, 105, 144], [112, 121, 168], [112, 122, 168], [128, 139, 192], [128, 140, 192], [160, 174, 240], [160, 175, 240], [192, 208, 288], [192, 209, 288], [224, 243, 336], [224, 244, 336], [256, 278, 384], [256, 279, 384], [320, 348, 480], [320, 349, 480], [384, 417, 576], [384, 418, 576], [448, 487, 672], [448, 488, 672], [512, 557, 768], [512, 558, 768], [640, 696, 960], [640, 697, 960], [768, 835, 1152], [768, 836, 1152], [896, 975, 1344], [896, 976, 1344], [1024, 1114, 1536], [1024, 1115, 1536], [1152, 1253, 1728], [1152, 1254, 1728], [1280, 1393, 1920], [1280, 1394, 1920]];
const LANGUE_TS = (b) => LATIN(b).replace(/\0/g, '').trim() || 'und';

class Ts {
  constructor(src) { this.src = src; this.pistes = []; this.duree = 0; this.morceaux = []; this.choix = new Map(); this.file = []; this.pes = new Map(); this.reperes = new Map(); this.origine = null; }
  // Taille d'un paquet et place du premier.
  async regler() {
    const b = await this.src.lire(0, 1024);
    for (const [pas, o] of [[188, 0], [192, 4], [204, 0]]) if (b[o] === 0x47 && b[o + pas] === 0x47 && b[o + 2 * pas] === 0x47) { this.pas = pas; this.decal = o; return; }
    throw Object.assign(new Error('format'), { format: 'inconnu' });
  }
  async ouvrir() {
    await this.regler();
    let pmt = -1, flux = null, p = 0;
    const lim = Math.min(this.src.total || Infinity, 24e6), config = new Map();
    // On lit le début jusqu'à connaître chaque piste : réglages de l'image, première trame de chaque son.
    while (p < lim) {
      const b = await this.src.lire(p, Math.min(1 << 18, lim - p));
      if (b.length < this.pas) break;
      for (let i = 0; i + this.pas <= b.length; i += this.pas) {
        const k = b.subarray(i + this.decal, i + this.decal + 188);
        if (k[0] !== 0x47) continue;
        const pid = ((k[1] & 31) << 8) | k[2], debut = (k[1] & 64) !== 0, af = (k[3] >> 4) & 3;
        let o = 4; if (af & 2) o += 1 + k[4]; if (!(af & 1) || o >= 188) continue;
        const charge = k.subarray(o);
        if (pid === 0 && debut && pmt < 0) { const t = charge.subarray(1 + charge[0]); for (let j = 8; j + 4 <= 3 + (((t[1] & 15) << 8) | t[2]) - 4; j += 4) { const prog = (t[j] << 8) | t[j + 1]; if (prog) { pmt = ((t[j + 2] & 31) << 8) | t[j + 3]; break; } } continue; }
        if (pid === pmt && debut && !flux) { flux = this.lirePmt(charge.subarray(1 + charge[0])); continue; }
        if (flux && flux.has(pid)) this.accumuler(pid, debut, charge, (pes) => { const piste = flux.get(pid); if (this.origine == null && pes.pts != null) this.origine = pes.pts; if (!config.has(pid)) this.assembler(piste, pes, (x) => { if (!config.has(pid)) this.apprendre(piste, x, config); }); });
      }
      p += b.length - (b.length % this.pas);
      if (flux && [...flux.values()].every((x) => config.has(x.pid) || x.type === 'texte' || !x.codec)) break;
    }
    if (!flux) throw Object.assign(new Error('format'), { format: 'inconnu' });
    for (const x of flux.values()) if (x.type !== 'texte' && (config.has(x.pid) || !x.codec)) this.pistes.push(x);
    this.oublier();
    this.debutOctets = 0;
    this.pos = 0;
    return { duree: this.duree, pistes: this.pistes };
  }
  lirePmt(t) {
    const flux = new Map(), long = ((t[1] & 15) << 8) | t[2], fin = 3 + long - 4, info = ((t[10] & 15) << 8) | t[11];
    let id = 1;
    for (let j = 12 + info; j + 5 <= fin;) {
      const type = t[j], pid = ((t[j + 1] & 31) << 8) | t[j + 2], n = ((t[j + 3] & 15) << 8) | t[j + 4], d = t.subarray(j + 5, j + 5 + n);
      j += 5 + n;
      let langue = 'und', genre = { 0x1b: 'avc1', 0x24: 'hvc1', 0x0f: 'mp4a', 0x11: 'latm', 0x81: 'ac-3', 0x87: 'ec-3', 0x03: 'mpa', 0x04: 'mpa' }[type] || '';
      for (let q = 0; q + 2 <= d.length; q += 2 + d[q + 1]) {
        const tag = d[q], v = d.subarray(q + 2, q + 2 + d[q + 1]);
        if (tag === 0x0a) langue = LANGUE_TS(v.subarray(0, 3));
        if (type === 0x06 && tag === 0x6a) genre = 'ac-3';
        if (type === 0x06 && tag === 0x7a) genre = 'ec-3';
        if (type === 0x06 && (tag === 0x59 || tag === 0x56)) genre = 'sous';
      }
      const video = genre === 'avc1' || genre === 'hvc1', son = ['mp4a', 'latm', 'ac-3', 'ec-3', 'mpa'].includes(genre);
      if (!video && !son) continue;
      const p = { id: id++, pid, type: video ? 'video' : 'audio', langue, nom: '', defaut: true, force: false, codecId: genre, nomCodec: { hvc1: 'HEVC dans un fichier TS', latm: 'AAC LATM', mpa: 'MP2' }[genre] || genre };
      p.codec = genre === 'avc1' || genre === 'mp4a' || genre === 'ac-3' || genre === 'ec-3' || genre === 'mpa' ? genre : '';
      flux.set(pid, p);
    }
    return flux;
  }
  // Réglages d'une piste d'après son premier paquet.
  apprendre(p, pes, config) {
    const d = pes.data;
    if (p.codec === 'avc1') {
      let sps = null, pps = null;
      for (const u of unites(d)) { const t = u[0] & 31; if (t === 7 && !sps) sps = u; if (t === 8 && !pps) pps = u; }
      if (!sps || !pps) return;
      Object.assign(p, lireSps(sps), { config: coller(u8(1, sps[1], sps[2], sps[3], 0xff, 0xe1), n16(sps.length), sps, u8(1), n16(pps.length), pps), dureeImage: 0 });
    } else if (p.codec === 'mp4a') {
      if (d[0] !== 0xff || (d[1] & 0xf0) !== 0xf0) return;
      const objet = (d[2] >> 6) + 1, fi = (d[2] >> 2) & 15;
      let canaux = ((d[2] & 1) << 2) | (d[3] >> 6);
      // « 0 » : la disposition est décrite au début de la trame (5.1 écrit par ffmpeg, souvent). On en déduit le réglage standard.
      if (!canaux) {
        const b = new BitsExp(d.subarray(d[1] & 1 ? 7 : 9));
        if (b.lire(3) === 5) {
          b.lire(10); const nf = b.lire(4), ns = b.lire(4), nb = b.lire(4), nl = b.lire(2); b.lire(7);
          for (let i = 0; i < 3; i++) if (b.bit()) b.lire(i === 2 ? 3 : 4);
          let n = nl;
          for (let i = 0; i < nf + ns + nb; i++) { n += b.bit() ? 2 : 1; b.lire(4); }
          canaux = n === 8 ? 7 : n <= 6 ? n : 0;
        }
      }
      Object.assign(p, { freq: FREQS[fi] || 48000, canaux: canaux || 2, config: n16((objet << 11) | (fi << 7) | ((canaux || 2) << 3)) });
    } else if (p.codec === 'ac-3' || p.codec === 'ec-3') {
      if (d[0] !== 0x0b || d[1] !== 0x77) return;
      const a = p.codec === 'ac-3' ? lireAc3(d) : lireEac3(d);
      if (!a) return;
      Object.assign(p, { freq: a.freq, canaux: a.canaux });
    } else if (p.codec === 'mpa') {
      if (d[0] !== 0xff || (d[1] & 0xe0) !== 0xe0) return;
      const couche = 4 - ((d[1] >> 1) & 3), v1 = (d[1] >> 3) & 1;
      if (couche !== 3) { p.codec = ''; p.nomCodec = 'MP2'; config.set(p.pid, true); return; }
      Object.assign(p, { codec: 'mp3', freq: [[11025, 12000, 8000], [44100, 48000, 32000]][v1][(d[2] >> 2) & 3] || 44100, canaux: (d[3] >> 6) === 3 ? 1 : 2 });
    }
    config.set(p.pid, true);
  }
  // Reconstitue les paquets PES d'une piste ; « fini » reçoit chaque paquet complet.
  accumuler(pid, debut, charge, fini) {
    let e = this.pes.get(pid);
    if (debut) {
      if (e && e.morceaux.length) this.sortir(e, fini, (charge[7] & 0x80) !== 0 && commenceImage(charge.subarray(9 + charge[8])));
      if (charge[0] !== 0 || charge[1] !== 0 || charge[2] !== 1) { this.pes.delete(pid); return; }
      const drap = charge[7], tete = 9 + charge[8], lire = (o) => ((charge[o] & 0x0e) * 2 ** 29) + (charge[o + 1] << 22) + ((charge[o + 2] & 0xfe) << 14) + (charge[o + 3] << 7) + (charge[o + 4] >> 1);
      const pts = drap & 0x80 ? lire(9) : null, dts = drap & 0x40 ? lire(14) : pts;
      e = { pid, pts, dts, morceaux: [charge.subarray(tete)], octets: this.octets };
      this.pes.set(pid, e);
    } else if (e) e.morceaux.push(charge);
  }
  // « net » : le paquet suivant commence sur une nouvelle image, celui-ci finit donc la sienne.
  sortir(e, fini, net = true) {
    const data = e.morceaux.length === 1 ? e.morceaux[0].slice() : coller(...e.morceaux);
    e.morceaux = [];
    fini({ pts: e.pts, dts: e.dts, data, octets: e.octets, net });
  }
  oublier() { this.pes.clear(); for (const p of [...this.pistes, ...this.choix.values()]) { p.reste = null; p.tampon = null; } }
  // Une image par paquet le plus souvent. Certains fichiers les coupent n'importe où : la fin d'une image est alors au début du paquet suivant.
  // L'heure d'un paquet est celle de la première image qui y commence.
  assembler(p, x, fini) {
    const t = p.tampon;
    if (p.type !== 'video' || (!t && x.net && commenceImage(x.data))) { fini(x); return; }
    const d = t ? coller(t.data, x.data) : x.data, limite = t ? t.data.length : 0;
    let i = t ? t.vu : 0, im = t ? t.im : null, a = 0, ancienne = t ? t.heure : null, neuve = x.pts != null ? { pts: x.pts, dts: x.dts, octets: x.octets } : null;
    for (; i + 4 < d.length; i++) {
      if (d[i] !== 0 || d[i + 1] !== 0 || d[i + 2] !== 1) continue;
      const k = d[i + 3] & 31, tranche = k >= 1 && k <= 5;
      if ((!im || im.tranche) && ((k >= 6 && k <= 9) || (tranche && (d[i + 4] & 0x80)))) {
        let h = null;
        if (i < limite && ancienne) { h = ancienne; ancienne = null; } else if (neuve) { h = neuve; neuve = null; }
        if (h) { // sans heure à elle, c'est la seconde moitié d'une image entrelacée : elle reste avec la première
          if (im) fini({ ...im.heure, data: d.slice(a, i) });
          im = { heure: h, tranche: false }; a = i;
        }
      }
      if (im && tranche) im.tranche = true;
      i += 2;
    }
    if (x.net) { if (im) fini({ ...im.heure, data: d.slice(a) }); p.tampon = null; return; }
    if (!im) a = Math.max(0, d.length - 4);
    p.tampon = { data: d.slice(a), vu: Math.max(0, i - a), im, heure: neuve || (im ? null : ancienne) };
  }
  // Heure en secondes depuis le début du film ; les horloges TS repartent de zéro toutes les 26 heures.
  heureDe(x) {
    if (x == null) return null;
    if (this.origine == null) this.origine = x;
    let d = x - this.origine;
    if (d < -(2 ** 32)) d += 2 ** 33; else if (d > 2 ** 32) d -= 2 ** 33;
    return d / 90000;
  }
  choisir(ids) { this.choix = new Map(this.pistes.filter((p) => ids.has(p.id)).map((p) => [p.pid, p])); }
  index() { return Promise.resolve(null); }

  // Première heure d'image clé trouvée à partir d'un endroit, ou null. « apart » : sans déplacer la lecture.
  async heureVers(p, apart, limite = 4e6) {
    p = Math.floor(p / this.pas) * this.pas;
    const video = this.pistes.find((x) => x.type === 'video'), fin = Math.min(this.src.total || Infinity, p + limite);
    while (p < fin) {
      const b = await this.src.lire(p, Math.min(1 << 18, fin - p), apart);
      if (b.length < this.pas) return null;
      for (let i = 0; i + this.pas <= b.length; i += this.pas) {
        const k = b.subarray(i + this.decal, i + this.decal + 188);
        if (k[0] !== 0x47 || !(k[1] & 64) || !video || (((k[1] & 31) << 8) | k[2]) !== video.pid) continue;
        const af = (k[3] >> 4) & 3; let o = 4; if (af & 2) o += 1 + k[4];
        const c = k.subarray(o);
        if (o >= 188 || c[0] || c[1] || c[2] !== 1 || !(c[7] & 0x80)) continue;
        const pts = ((c[9] & 0x0e) * 2 ** 29) + (c[10] << 22) + ((c[11] & 0xfe) << 14) + (c[12] << 7) + (c[13] >> 1), t = this.heureDe(pts);
        // Image clé : drapeau « accès aléatoire » de l'en-tête, sinon on accepte le premier paquet d'image.
        if ((af & 2) && k[4] && (k[5] & 0x40)) return { p: p + i, t };
        if (!(af & 2) || !k[4]) return { p: p + i, t, douteux: true };
      }
      p += b.length - (b.length % this.pas);
    }
    return null;
  }
  async placer(t) {
    this.file = []; this.oublier(); this.premiere = true;
    if (t <= 0.5) { this.pos = 0; this.approx = false; return; }
    const duree = this.duree || this.dureeEstimee();
    // Taille du fichier inconnue (l'iPhone ne voit pas cet en-tête chez un autre site) : on l'estime au débit du début.
    let total = this.src.total;
    if (!total && duree) { const d = await this.debit(); if (d) total = Math.round(d * duree); }
    let a = 0, ta = 0, z = total, tz = duree;
    for (const [pos, x] of this.reperes) if (x <= t && pos > a) { a = pos; ta = x; } else if (x > t && pos < z) { z = pos; tz = x; }
    this.pos = a;
    if (!total || !duree) return;
    // Trois essais au plus, en visant un peu avant : on accepte d'arriver jusqu'à 20 secondes plus tôt.
    for (let k = 0; k < (this.src.total ? 4 : 6) && z - a > 2e6; k++) {
      const vise = t - 6, p = Math.max(a, Math.min(z - 1e6, a + (z - a) * Math.max(0, vise - ta) / Math.max(1, tz - ta)));
      const r = await this.heureVers(p, true);
      if (!r) { z = p; continue; }
      this.reperes.set(r.p, r.t);
      if (r.t <= t && t - r.t < 20) { this.pos = r.p; break; }
      if (r.t <= t) { a = this.pos = r.p; ta = r.t; } else { z = p; tz = r.t; }
    }
    // Arrivé presque au bout bien avant l'heure voulue : le fichier est plus court que la durée annoncée.
    if (this.src.total && t - ta > 30 && total - this.pos < total * 0.03 && this.pos > 0) { this.duree = ta * total / this.pos; this.dureeChangee = true; }
  }
  // Octets par seconde de film, d'après les images clés déjà vues ; sinon une image clé lue à 4 Mo du début.
  async debit() {
    let mp = 0, m = 0;
    for (const [p, t] of this.reperes) if (p > mp && t > 1) { mp = p; m = t; }
    if (mp < 2e6) { const r = await this.heureVers(4e6, true, 2e6).catch(() => null); if (r && r.t > 1) { this.reperes.set(r.p, r.t); mp = r.p; m = r.t; } }
    return mp >= 2e6 && m > 1 ? mp / m : 0;
  }
  dureeEstimee() { let m = 0, mp = 0; for (const [p, t] of this.reperes) if (p > mp) { mp = p; m = t; } return mp > 2e7 && this.src.total ? m * this.src.total / mp : 0; }

  async suivant() {
    for (;;) {
      if (this.file.length) return this.file.shift();
      const b = this.src.vue(this.pos, this.pas * 64) || await this.src.lire(this.pos, this.pas * 64);
      if (b.length < this.pas) {
        // Fin du fichier : les derniers paquets partent tels quels.
        for (const e of [...this.pes.values()]) if (e.morceaux.length) this.sortir(e, (x) => { const q = this.choix.get(e.pid); if (q) this.assembler(q, x, (y) => this.decouper(q, y)); });
        this.pes.clear();
        return this.file.length ? this.file.shift() : null;
      }
      for (let i = 0; i + this.pas <= b.length; i += this.pas) {
        const k = b.subarray(i + this.decal, i + this.decal + 188);
        if (k[0] !== 0x47) continue;
        const pid = ((k[1] & 31) << 8) | k[2], piste = this.choix.get(pid);
        if (!piste) continue;
        const af = (k[3] >> 4) & 3; let o = 4; if (af & 2) o += 1 + k[4];
        if (!(af & 1) || o >= 188) continue;
        this.octets = this.pos + i;
        this.accumuler(pid, (k[1] & 64) !== 0, k.subarray(o), (x) => this.assembler(piste, x, (y) => this.decouper(piste, y)));
      }
      this.pos += b.length - (b.length % this.pas);
    }
  }
  // Un paquet PES devient une image, ou une suite de trames de son.
  decouper(p, x) {
    const t = this.heureDe(x.pts);
    if (t == null || !p) return;
    if (p.type === 'video') {
      const nal = [];
      let cle = false;
      for (const u of unites(x.data)) { const k = u[0] & 31; if (k === 9 || k === 7 || k === 8 || !u.length) continue; if (k === 5) cle = true; nal.push(n32(u.length), u); }
      if (!nal.length) return;
      if (cle) this.reperes.set(x.octets, t);
      this.file.push({ piste: p, t, dts: this.heureDe(x.dts), cle, data: coller(...nal), duree: 0 });
      return;
    }
    // Une trame peut être coupée entre deux paquets : le reste attend le paquet suivant.
    const reste = p.reste, d = reste ? coller(reste, x.data) : x.data;
    p.reste = null;
    if (p.codec !== 'mp4a' && p.codec !== 'ac-3') { this.file.push({ piste: p, t, cle: true, data: d, duree: 0 }); return; }
    const aac = p.codec === 'mp4a', ech = aac ? 1024 : 1536;
    let o = 0, n = 0;
    while (o + 7 <= d.length) {
      let l, tete = 0;
      if (aac) { if (d[o] !== 0xff || (d[o + 1] & 0xf0) !== 0xf0) { o++; continue; } l = ((d[o + 3] & 3) << 11) | (d[o + 4] << 3) | (d[o + 5] >> 5); tete = d[o + 1] & 1 ? 7 : 9; if (l <= tete) { o++; continue; } }
      else { if (d[o] !== 0x0b || d[o + 1] !== 0x77) { o++; continue; } l = ((TAILLES_AC3[d[o + 4] & 63] || [])[d[o + 4] >> 6] || 0) * 2; if (!l) { o++; continue; } }
      if (o + l > d.length) break;
      this.file.push({ piste: p, t: t + n * ech / p.freq, cle: true, data: d.slice(o + tete, o + l), duree: ech / p.freq, suite: n > 0 || Boolean(reste) });
      o += l; n++;
    }
    if (o < d.length && d.length - o < 8192) p.reste = d.slice(o);
  }
}

// ---------- Sous-titres ----------

const nettoyer = (s) => s.replace(/\{[^}]*\}/g, '').replace(/<\/?(?:font|c|v|lang|ruby|rt|b|u|i|s)[^>]*>/gi, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').trim();
function sousTitre(codec, data) {
  if (codec === 'tx3g') { const n = (data[0] << 8) | data[1]; return nettoyer(UTF8.decode(data.subarray(2, 2 + n))); }
  let s = UTF8.decode(data);
  if (codec === 'ass') s = s.split(',').slice(8).join(',').replace(/\\N|\\n/g, '\n').replace(/\\h/g, ' ');
  return nettoyer(s);
}

async function ouvrirFichier(src) {
  const e = await src.lire(0, 12);
  if (e.length < 12) throw Object.assign(new Error('vide'), { format: 'vide' });
  if (entier(e.subarray(0, 4)) === 0x1a45dfa3) return new Mkv(src);
  const nom = LATIN(e.subarray(4, 8));
  if (/^(ftyp|moov|free|skip|wide|mdat|styp)$/.test(nom)) return new Mp4(src);
  if (e[0] === 0x47 || e[4] === 0x47) return new Ts(src);
  const riff = LATIN(e.subarray(0, 4)) === 'RIFF';
  throw Object.assign(new Error('format'), { format: riff ? 'AVI' : e[0] === 0x47 ? 'ts' : e[0] === 0x3c || e[0] === 0x7b ? 'page' : 'inconnu' });
}

if (typeof module !== 'undefined') module.exports = { Mkv, Mp4, Ts, ouvrirFichier, sousTitre };
