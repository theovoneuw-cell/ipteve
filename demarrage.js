'use strict';
/* Connexion et démarrage. */

function montrerConnexion(garde, texte) {
  $('#app').hidden = true;
  const c = $('#connexion'), f = $('#formulaire');
  c.hidden = false;
  if (garde) { f.server.value = garde.server || ''; f.user.value = garde.user || ''; f.pass.value = garde.pass || ''; }
  $('#erreur').textContent = texte || '';
  // L'appli posée sur l'écran d'accueil a sa propre mémoire : se connecter dans Safari ne servirait à rien.
  $('#installer').hidden = APPLI;
}

// Nouvelle version en ligne : on la prend au lancement ou au retour dans l'appli, jamais pendant une lecture ou un téléchargement.
let verifieA = 0;
async function verifierVersion() {
  if (Date.now() - verifieA < 600000) return;
  verifieA = Date.now();
  try {
    const { v } = await (await fetch('version.json', { cache: 'no-store' })).json();
    if (!v || String(v) === VERSION || Lecteur.actif || Telechargements.cours || sessionStorage.getItem('version') === String(v)) return;
    sessionStorage.setItem('version', String(v)); // une seule tentative par version
    await fetch('./', { cache: 'reload' });
    location.reload();
  } catch {}
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) verifierVersion(); });
verifierVersion();
function entrer() {
  $('#connexion').hidden = true;
  $('#app').hidden = false;
  loadFavs();
  Nav.ouvrir('accueil');
  Amorce.etape(2, 'Vos films');
  const suivi = setInterval(() => { const mo = S.got.vod / 1e6; if (mo > 0.2) Amorce.etape(3, mo >= 1 ? `Vos films, ${fmtNum(Math.round(mo))} Mo` : 'Vos films'); }, 200);
  loadMode('vod').then(() => Amorce.etape(5, 'Vos affiches'), () => {});
  Promise.race([Pret.attente, attendre(9000)]).then(() => { clearInterval(suivi); Amorce.finir(); });
  Relais.ecouter();
  Telechargements.reprendre();
}
function deconnecter() {
  const p = S.profile;
  Lecteur.fermer();
  Telechargements.arreter();
  Relais.couper();
  Nav.vider();
  viderCatalogue();
  Catalogue.oublier();
  store.del('profil');
  montrerConnexion({ server: p.server, user: p.user });
}

const formulaire = $('#formulaire');
// Collage d'un lien M3U complet : l'adresse, l'identifiant et le mot de passe se remplissent d'un coup.
formulaire.server.addEventListener('input', (e) => {
  const a = lireAdresse(e.target.value);
  if (a.user && a.pass) { formulaire.user.value = a.user; formulaire.pass.value = a.pass; e.target.value = a.server; formulaire.pass.blur(); e.target.blur(); }
});
$('#voir-mdp').addEventListener('click', (e) => { const i = formulaire.pass, on = i.type === 'password'; i.type = on ? 'text' : 'password'; e.target.textContent = on ? 'Masquer' : 'Afficher'; });
formulaire.addEventListener('submit', async (e) => {
  e.preventDefault();
  const profil = { server: lireAdresse(formulaire.server.value).server, user: formulaire.user.value.trim(), pass: formulaire.pass.value.trim() };
  const b = formulaire.querySelector('.cta');
  if (document.activeElement) document.activeElement.blur();
  b.disabled = true; b.textContent = 'Connexion…';
  $('#erreur').textContent = '';
  try {
    await connect(profil);
    store.set('profil', profil);
    entrer();
  } catch (err) {
    $('#erreur').textContent = err.message === 'auth' || err.code ? 'Le serveur refuse cet identifiant ou ce mot de passe.'
      : location.protocol === 'https:' && profil.server.startsWith('http:') ? 'Ouvrez cette page avec une adresse en http:// : en https, l’iPhone bloque votre fournisseur.'
      : 'Serveur injoignable. Vérifiez l’adresse et le port.';
  } finally { b.disabled = false; b.textContent = 'Se connecter'; }
});

// Vérifie un par un les points dont dépend la lecture, pour savoir lequel manque.
async function diagnostic(dire, encore = () => true) {
  const ui = await slots();
  dire(ui ? 'Compte reconnu.' : 'Le serveur ne répond pas.', Boolean(ui));
  if (!ui) return;
  dire(MS ? 'Lecteur vidéo de l’iPhone disponible.' : 'Cet iPhone ne propose pas le lecteur nécessaire : il faut iOS 17.1 ou plus.', Boolean(MS));
  dire(sait('video/mp4; codecs="hvc1.2.4.L153.90"') ? 'Films 4K lisibles.' : 'Films 4K non lisibles sur cet appareil.', sait('video/mp4; codecs="hvc1.2.4.L153.90"'));
  const base = await new Promise((ok) => { try { const r = indexedDB.open('ipteve-essai'); r.onsuccess = () => { r.result.close(); indexedDB.deleteDatabase('ipteve-essai'); ok(true); }; r.onerror = () => ok(false); } catch { ok(false); } });
  dire(base ? 'Mémoire de l’iPhone disponible.' : 'L’iPhone refuse de garder des fichiers (navigation privée ?).', base);
  if (Lecteur.actif || Telechargements.cours) return;
  await loadMode('vod').catch(() => {});
  const g = S.byId.vod && S.byId.vod.values().next().value, v = g && g.v[0];
  if (!v) { dire('Aucun film dans le catalogue pour essayer.', false); return; }
  // Un petit morceau, lu jusqu'au bout : une réponse coupée en route pourrait laisser la place comptée un moment.
  const c = new AbortController(), t = setTimeout(() => c.abort(), 15000);
  try {
    const r = await fetch(streamUrl('movie', v.id, v.ext), { headers: { Range: 'bytes=1048576-1114111' }, signal: c.signal, cache: 'no-store', credentials: 'omit' });
    if (r.status === 206) { const n = (await r.arrayBuffer()).byteLength; dire(n ? 'Un film répond.' : 'Le film répond, mais vide.', Boolean(n)); dire('Reprise en cours de film possible.', true); }
    else if (r.ok) { dire('Un film répond.', true); dire('Le serveur ne permet pas de sauter dans un film.', false); }
    else dire(REFUSE.has(r.status) ? `Le fournisseur refuse : il compte déjà une lecture sur ce compte (code ${r.status}).` : `Le film est refusé (code ${r.status}).`, false);
    if (REFUSE.has(r.status)) { clearTimeout(t); await surveillerPlace(dire, encore); return; }
  } catch { dire('Le film ne répond pas.', false); }
  clearTimeout(t); c.abort();
}

// Qui occupe la place ? Le serveur ne le dit pas, mais son compteur le montre tant que l'appli ne lit rien :
// libérée puis reprise aussitôt, c'est une autre lecture ; libérée pour de bon, c'était le reste d'une lecture finie.
async function surveillerPlace(dire, encore) {
  const heure = () => new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }), debut = Date.now();
  let libreA = 0;
  dire('Je regarde qui occupe la place. Gardez cette page ouverte, 5 minutes au plus.', true);
  while (encore() && Date.now() - debut < 300000) {
    await pause(3000);
    if (Lecteur.actif || Telechargements.cours) { dire('Surveillance arrêtée : une lecture a commencé ici.', true); return; }
    if (document.hidden) continue;
    const p = await slots();
    if (!p || !p.max) continue;
    if (p.active < p.max) {
      if (!libreA) { libreA = Date.now(); dire(`Place libérée à ${heure()}.`, true); }
      else if (Date.now() - libreA > 20000) { dire('Elle reste libre : c’était la fin d’une lecture précédente, que le fournisseur comptait encore. Vous pouvez lancer un film.', true); return; }
    } else if (libreA) { dire(`Reprise à ${heure()} par une autre lecture. Elle ne vient pas de cet iPhone : un autre appareil ou une autre personne utilise ces codes en ce moment.`, false); return; }
  }
  if (encore()) dire('La place est restée prise 5 minutes sans interruption. Si aucun de vos appareils ne lit, quelqu’un d’autre utilise ces codes, ou le compteur du fournisseur est bloqué : contactez-le.', false);
}

document.addEventListener('touchstart', () => {}, { passive: true }); // sans cet abonné, Safari n'applique pas :active
(async () => {
  const garde = store.get('profil', null);
  Amorce.etape(1);
  if (!garde) { montrerConnexion(); Amorce.finir(); return; }
  // On entre tout de suite avec le catalogue gardé ; le compte est vérifié en coulisse.
  S.profile = garde;
  entrer();
  try { await connect(garde); } catch (err) {
    if (err.message === 'auth') { deconnecter(); montrerConnexion(garde, 'Le serveur refuse cet identifiant ou ce mot de passe.'); }
  }
})();
