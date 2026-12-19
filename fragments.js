'use strict';
/* Remet images et son dans l'emballage que l'iPhone accepte (MP4 fragmenté). Rien n'est réencodé : mêmes images, même son. */

const ECH_VIDEO = 90000;
const BASE = 10; // secondes ajoutées partout, retirées par le lecteur : aucune heure ne devient négative

const u8 = (...x) => Uint8Array.from(x);
const n16 = (v) => u8((v >> 8) & 255, v & 255);
const n32 = (v) => u8((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
const ascii = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const zeros = (n) => new Uint8Array(n);
function coller(...p) { let n = 0; for (const x of p) n += x.length; const o = new Uint8Array(n); n = 0; for (const x of p) { o.set(x, n); n += x.length; } return o; }
const boite = (nom, ...p) => { const c = coller(...p); return coller(n32(c.length + 8), ascii(nom), c); };
const pleine = (nom, v, f, ...p) => boite(nom, u8(v, (f >> 16) & 255, (f >> 8) & 255, f & 255), ...p);
const MATRICE = coller(n32(0x10000), zeros(12), n32(0x10000), zeros(12), n32(0x40000000));

class Bits {
  constructor(b, p = 0) { this.b = b; this.p = p * 8; }
  lire(n) { let v = 0; for (; n > 0; n--, this.p++) v = v * 2 + (((this.b[this.p >> 3] || 0) >> (7 - (this.p & 7))) & 1); return v; }
}

// ---------- Noms de codecs attendus par le navigateur ----------

const hex = (v) => v.toString(16).toUpperCase().padStart(2, '0');
function mimeVideo(p) {
  const c = p.config;
  if (p.codec === 'avc1') return `video/mp4; codecs="avc1.${hex(c[1])}${hex(c[2])}${hex(c[3])}"`;
  if (p.codec === 'hvc1') {
    let compat = 0;
    for (let i = 0; i < 32; i++) if (c[2 + (i >> 3)] & (0x80 >> (i & 7))) compat += 2 ** i;
    const contraintes = [...c.subarray(6, 12)];
    while (contraintes.length && !contraintes[contraintes.length - 1]) contraintes.pop();
    return `video/mp4; codecs="hvc1.${['', 'A', 'B', 'C'][c[1] >> 6]}${c[1] & 31}.${compat.toString(16).toUpperCase()}.${c[1] & 32 ? 'H' : 'L'}${c[12]}${contraintes.map((x) => '.' + x.toString(16).toUpperCase()).join('')}"`;
  }
  if (p.codec === 'av01') return `video/mp4; codecs="av01.${c[1] >> 5}.${String(c[1] & 31).padStart(2, '0')}${c[2] & 128 ? 'H' : 'M'}.${c[2] & 64 ? '10' : '08'}"`;
  return '';
}
const FREQS = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
function lireAsc(c) {
  const b = new Bits(c), type = () => { const t = b.lire(5); return t === 31 ? 32 + b.lire(6) : t; }, freq = () => { const i = b.lire(4); return i === 15 ? b.lire(24) : FREQS[i] || 48000; };
  let objet = type(); const f = freq(), canaux = b.lire(4), annonce = objet;
  if (objet === 5 || objet === 29) { freq(); objet = type(); }
  return { objet: annonce, freq: f, canaux, trame: b.lire(1) ? 960 : 1024 };
}
function fabriquerAsc(p) { const i = Math.max(0, FREQS.indexOf(p.freq)), v = (2 << 11) | (i << 7) | (Math.min(7, p.canaux === 8 ? 7 : p.canaux) << 3); return n16(v); }
function mimeAudio(p) {
  if (p.codec === 'mp4a') { if (!p.config || p.config.length < 2) p.config = fabriquerAsc(p); p.asc = lireAsc(p.config); return `audio/mp4; codecs="mp4a.40.${p.asc.objet}"`; }
  if (p.codec === 'ac-3' || p.codec === 'ec-3') return `audio/mp4; codecs="${p.codec}"`;
  if (p.codec === 'mp3') return 'audio/mp4; codecs="mp4a.6B"';
  if (p.codec === 'Opus') return 'audio/mp4; codecs="opus"';
  if (p.codec === 'fLaC') return 'audio/mp4; codecs="flac"';
  return '';
}

// ---------- Dolby Digital : réglages lus dans la première trame ----------

const DEBITS_AC3 = [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384, 448, 512, 576, 640];
function lireAc3(d) {
  const b = new Bits(d, 4), fscod = b.lire(2), taille = b.lire(6), bsid = b.lire(5), bsmod = b.lire(3), acmod = b.lire(3);
  if ((acmod & 1) && acmod !== 1) b.lire(2);
  if (acmod & 4) b.lire(2);
  if (acmod === 2) b.lire(2);
  const lfe = b.lire(1);
  return { freq: [48000, 44100, 32000, 48000][fscod], trame: 1536, canaux: [2, 1, 2, 3, 3, 4, 4, 5][acmod] + lfe, debit: DEBITS_AC3[taille >> 1] || 640,
    dac3: u8((fscod << 6) | (bsid << 1) | (bsmod >> 2), ((bsmod & 3) << 6) | (acmod << 3) | (lfe << 2) | (taille >> 4), ((taille >> 1) & 7) << 5) };
}
// E-AC-3 : un paquet peut contenir plusieurs trames (flux principal et canaux supplémentaires).
function* tramesEac3(d) {
  for (let p = 0; p + 8 <= d.length && d[p] === 0x0b && d[p + 1] === 0x77;) {
    const b = new Bits(d, p + 2), genre = b.lire(2), sous = b.lire(3), octets = (b.lire(11) + 1) * 2, fscod = b.lire(2);
    let blocs = 6, freq = [48000, 44100, 32000][fscod];
    if (fscod === 3) freq = [24000, 22050, 16000, 24000][b.lire(2)]; else blocs = [1, 2, 3, 6][b.lire(2)];
    const acmod = b.lire(3), lfe = b.lire(1), bsid = b.lire(5);
    yield { genre, sous, octets, fscod, blocs, freq, acmod, lfe, bsid, b };
    p += octets;
  }
}
const dureeEac3 = (d) => { let n = 0; for (const t of tramesEac3(d)) if (t.genre !== 1 && t.sous === 0) n += t.blocs; return (n || 6) * 256; };
function lireEac3(d) {
  let un = null, dep = 0, place = 0, total = 0;
  for (const t of tramesEac3(d)) {
    total += t.octets;
    if (t.genre !== 1) { if (!un) un = t; continue; }
    dep++;
    for (let i = 0; i < (t.acmod ? 1 : 2); i++) { t.b.lire(5); if (t.b.lire(1)) t.b.lire(8); }
    place |= t.b.lire(1) ? (t.b.lire(16) >> 5) & 0x1f : t.acmod;
  }
  if (!un) return null;
  const debit = Math.min(8191, Math.round(total * 8 * un.freq / dureeEac3(d) / 1000));
  const bits = [[debit, 13], [0, 3], [un.fscod, 2], [un.bsid, 5], [0, 1], [0, 1], [0, 3], [un.acmod, 3], [un.lfe, 1], [0, 3], [dep, 4], ...(dep ? [[place, 9]] : [[0, 1]])];
  let s = bits.map(([v, n]) => v.toString(2).padStart(n, '0')).join('');
  s = s.padEnd(Math.ceil(s.length / 8) * 8, '0');
  return { freq: un.freq, trame: dureeEac3(d), canaux: [2, 1, 2, 3, 3, 4, 4, 5][un.acmod] + un.lfe, dec3: Uint8Array.from(s.match(/.{8}/g), (x) => parseInt(x, 2)) };
}

// ---------- En-têtes ----------

const descripteur = (tag, ...p) => { const c = coller(...p); return coller(u8(tag, 0x80, 0x80, 0x80, c.length), c); };
const entreeSon = (nom, canaux, freq, ...p) => boite(nom, zeros(6), n16(1), zeros(8), n16(canaux), n16(16), zeros(4), n16(freq < 65536 ? freq : 0), n16(0), ...p);
function mouvement(stsd, ech, { l = 0, h = 0 } = {}) {
  const video = l > 0;
  return boite('moov',
    pleine('mvhd', 0, 0, zeros(8), n32(1000), zeros(4), n32(0x10000), n16(0x100), zeros(10), MATRICE, zeros(24), n32(2)),
    boite('trak',
      pleine('tkhd', 0, 3, zeros(8), n32(1), zeros(4), zeros(4), zeros(8), n16(0), n16(0), n16(video ? 0 : 0x100), n16(0), MATRICE, n32(l * 65536), n32(h * 65536)),
      boite('mdia',
        pleine('mdhd', 0, 0, zeros(8), n32(ech), zeros(4), n16(0x55c4), n16(0)),
        pleine('hdlr', 0, 0, zeros(4), ascii(video ? 'vide' : 'soun'), zeros(12), ascii(video ? 'V\0' : 'S\0')),
        boite('minf', video ? pleine('vmhd', 0, 1, zeros(8)) : pleine('smhd', 0, 0, zeros(4)),
          boite('dinf', pleine('dref', 0, 0, n32(1), pleine('url ', 0, 1))),
          boite('stbl', pleine('stsd', 0, 0, n32(1), stsd), pleine('stts', 0, 0, zeros(4)), pleine('stsc', 0, 0, zeros(4)), pleine('stsz', 0, 0, zeros(8)), pleine('stco', 0, 0, zeros(4)))))),
    boite('mvex', pleine('trex', 0, 0, n32(1), n32(1), zeros(12))));
}
const FTYP = () => boite('ftyp', ascii('iso6'), n32(1), ascii('iso6'), ascii('mp41'), ascii('hvc1'));

function initVideo(p) {
  let entree = p.entree;
  if (!entree) {
    const plus = [];
    if (p.couleur && (p.couleur.primaires !== 2 || p.couleur.transfert !== 2)) plus.push(boite('colr', ascii('nclx'), n16(p.couleur.primaires), n16(p.couleur.transfert), n16(p.couleur.matrice), u8(p.couleur.plage === 2 ? 128 : 0)));
    // Pixels non carrés (vieux DVD) : la forme d'affichage vient du fichier.
    if (p.dl && p.dh && !p.du && Math.abs(p.dl / p.dh - p.l / p.h) > 0.01) plus.push(boite('pasp', n32(p.dl * p.h), n32(p.dh * p.l)));
    entree = boite(p.codec, zeros(6), n16(1), zeros(16), n16(p.l), n16(p.h), n32(0x480000), n32(0x480000), zeros(4), n16(1), zeros(32), n16(24), n16(0xffff), boite({ avc1: 'avcC', hvc1: 'hvcC', av01: 'av1C' }[p.codec], p.config), ...plus);
  }
  return coller(FTYP(), mouvement(entree, ECH_VIDEO, { l: p.l, h: p.h }));
}
// Fréquence, nombre d'échantillons par trame et en-tête du son, d'après la piste et sa première trame.
function reglerSon(p, premiere) {
  if (p.codec === 'ac-3') { const a = lireAc3(premiere); return { ech: a.freq, trame: () => a.trame, init: entreeSon('ac-3', a.canaux, a.freq, boite('dac3', a.dac3)) }; }
  if (p.codec === 'ec-3') { const a = lireEac3(premiere); if (!a) return null; return { ech: a.freq, trame: dureeEac3, init: entreeSon('ec-3', a.canaux, a.freq, boite('dec3', a.dec3)) }; }
  if (p.codec === 'mp4a' || p.codec === 'mp3') {
    const mp3 = p.codec === 'mp3', a = mp3 ? { freq: p.freq, canaux: p.canaux, trame: p.freq < 32000 ? 576 : 1152 } : p.asc || lireAsc(p.config);
    const esds = pleine('esds', 0, 0, descripteur(3, n16(1), u8(0), descripteur(4, u8(mp3 ? 0x6b : 0x40, 0x15, 0, 0, 0), zeros(8), ...(mp3 ? [] : [descripteur(5, p.config)])), descripteur(6, u8(2))));
    return { ech: a.freq, trame: () => a.trame, init: entreeSon('mp4a', a.canaux || p.canaux || 2, a.freq, esds) };
  }
  if (p.codec === 'Opus') {
    const c = p.config || new Uint8Array(19), v = new DataView(c.buffer, c.byteOffset);
    const entree = p.entree || entreeSon('Opus', c[9] || 2, 48000, boite('dOps', u8(0, c[9] || 2), n16(v.getUint16(10, true)), n32(v.getUint32(12, true)), n16(v.getUint16(16, true)), c.subarray(18)));
    return { ech: 48000, trame: (d) => { const t = d[0] >> 3, l = t < 12 ? [480, 960, 1920, 2880][t & 3] : t < 16 ? [480, 960][t & 1] : [120, 240, 480, 960][t & 3], k = d[0] & 3; return l * (k === 0 ? 1 : k === 3 ? d[1] & 63 : 2); }, init: entree };
  }
  if (p.codec === 'fLaC') return { ech: p.freq, trame: () => 4096, init: p.entree || entreeSon('fLaC', p.canaux, p.freq, pleine('dfLa', 0, 0, p.config.subarray(4))) };
  return null;
}
const initSon = (r) => coller(FTYP(), mouvement(r.init, r.ech));

// ---------- Fragments ----------

// e : { data, duree, cle, ecart } ; duree et ecart dans l'échelle de la piste.
function fragment(seq, base, e) {
  const n = e.length;
  let octets = 0;
  for (const x of e) octets += x.data.length;
  const moof = 88 + 16 * n, out = new Uint8Array(moof + 8 + octets), v = new DataView(out.buffer);
  let p = 0;
  const w32 = (x) => { v.setUint32(p, x); p += 4; }, nom = (s) => { for (let i = 0; i < 4; i++) out[p++] = s.charCodeAt(i); };
  w32(moof); nom('moof');
  w32(16); nom('mfhd'); w32(0); w32(seq);
  w32(moof - 24); nom('traf');
  w32(16); nom('tfhd'); w32(0x020000); w32(1);
  w32(20); nom('tfdt'); w32(0x01000000); w32(Math.floor(base / 2 ** 32)); w32(base % 2 ** 32);
  w32(20 + 16 * n); nom('trun'); w32(0x01000f01); w32(n); w32(moof + 8);
  for (const x of e) { w32(x.duree); w32(x.data.length); w32(x.cle ? 0x02000000 : 0x01010000); v.setInt32(p, x.ecart || 0); p += 4; }
  w32(8 + octets); nom('mdat');
  for (const x of e) { out.set(x.data, p); p += x.data.length; }
  return out.buffer;
}

// Images : le MKV ne donne que l'heure d'affichage ; l'heure de décodage se déduit de l'ordre du fichier.
const RECUL = 16; // nombre maximal d'images réordonnées en H.264 et HEVC
class Images {
  constructor(piste) { this.piste = piste; this.vider(); }
  vider() { this.attente = []; this.tri = []; this.prets = []; this.decal = null; this.dernier = -1; this.premier = null; }
  ajouter(x) {
    const pts = Math.round((x.t + BASE) * ECH_VIDEO);
    if (this.premier == null) { if (!x.cle) return false; this.premier = pts; }
    else if (pts < this.premier) return false; // images d'avant le point de départ : leurs références manquent
    const e = { data: x.data, cle: x.cle, pts, dts: x.dts != null ? Math.round((x.dts + BASE) * ECH_VIDEO) : null, t: x.t };
    if (e.dts != null) { this.prets.push(e); return true; }
    this.attente.push(e);
    let i = this.tri.length;
    while (i && this.tri[i - 1] > pts) i--;
    this.tri.splice(i, 0, pts);
    if (this.attente.length > RECUL) this.sortir(false);
    return true;
  }
  sortir(tout) {
    if (this.decal == null) { this.decal = 0; this.attente.forEach((e, i) => { this.decal = Math.max(this.decal, this.tri[i] - e.pts); }); }
    while (this.attente.length > (tout ? 0 : RECUL)) {
      const e = this.attente.shift();
      e.dts = Math.max(this.dernier + 1, this.tri.shift() - this.decal);
      this.dernier = e.dts;
      this.prets.push(e);
    }
  }
  // Les images prêtes à partir, sauf la dernière : sa durée n'est connue qu'avec la suivante.
  couper(n) {
    const lot = this.prets.splice(0, n), suite = this.prets[0];
    const defaut = Math.round((this.piste.dureeImage || 1 / 25) * ECH_VIDEO);
    return lot.map((e, i) => ({ data: e.data, cle: e.cle, dts: e.dts, duree: Math.max(1, (i + 1 < lot.length ? lot[i + 1].dts : suite ? suite.dts : e.dts + defaut) - e.dts), ecart: e.pts - e.dts }));
  }
}

// Son : les heures du MKV sont arrondies à la milliseconde, on recompte trame par trame et on ne corrige que les vrais écarts.
class Son {
  constructor(piste) { this.piste = piste; this.regle = null; this.vider(); }
  vider() { this.prets = []; this.prochain = null; }
  ajouter(x) {
    if (!this.regle) { this.regle = reglerSon(this.piste, x.data); if (!this.regle) return; }
    const r = this.regle, ech = r.ech, vrai = Math.round((x.t + BASE) * ech), duree = this.piste.ech && x.duree ? Math.round(x.duree * ech) : r.trame(x.data);
    let pts = vrai;
    if (this.prochain != null && (x.suite || Math.abs(vrai - this.prochain) < ech * 0.025)) pts = this.prochain;
    else if (this.prochain != null && vrai < this.prochain) return; // trame déjà passée
    this.prets.push({ data: x.data, pts, duree });
    this.prochain = pts + duree;
  }
  // « depuis » : heure de la première image. Un son qui commence plus tard (générique muet) est prolongé vers l'avant, sinon l'iPhone attendrait.
  couper(depuis) {
    const lot = this.prets;
    this.prets = [];
    if (!lot.length) return null;
    if (depuis != null) { const d = Math.round(depuis * this.regle.ech / ECH_VIDEO); if (lot[0].pts - d > this.regle.ech * 0.02) lot.unshift({ data: lot[0].data, pts: d, duree: lot[0].pts - d }); }
    return lot.map((e, i) => ({ data: e.data, cle: true, dts: e.pts, duree: Math.max(1, i + 1 < lot.length ? lot[i + 1].pts - e.pts : e.duree), ecart: 0 }));
  }
}

if (typeof module !== 'undefined') module.exports = { ECH_VIDEO, BASE, mimeVideo, mimeAudio, initVideo, initSon, fragment, Images, Son };
