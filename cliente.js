// Pagina del cliente: vede solo i suoi ordini attivi (avanzamento, ETA, foto), mai i costi.
import { log } from './viewer.js';
import { firebaseConfig, ALLOWED_EMAILS } from './firebase-config.js';
import { AVANZAMENTO, AV_BY_ID } from './calc.js';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {
  getAuth, onAuthStateChanged, signInWithPopup, signInWithRedirect, getRedirectResult, GoogleAuthProvider, signOut
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {
  getFirestore, collection, query, where, onSnapshot, getDocs
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dateLong = (iso) => new Date(iso + 'T00:00').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
const when = (ms) => new Date(ms).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

// Se esce una versione nuova della pagina, si ricarica da sola quando il cliente torna sulla pagina
let firstVersion = null;
async function checkVersion() {
  try {
    const { v } = await (await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' })).json();
    if (firstVersion === null) firstVersion = v; else if (v !== firstVersion) location.reload();
  } catch { /* offline */ }
}
checkVersion();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkVersion(); });

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const fs = getFirestore(app);
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });
let unsub = null;

function showLogin(err) {
  $('logout').classList.add('hidden');
  $('main').innerHTML = `<div class="card">
    <h2>Segui il tuo ordine</h2>
    <p class="note">Accedi con l'account Google che hai comunicato quando hai fatto l'ordine: vedrai a che punto è la lavorazione, la data di consegna prevista e le foto.</p>
    <button id="g" style="width:100%;margin-top:10px">Accedi con Google</button>
    ${err ? `<div class="err">${esc(err)}</div>` : ''}
  </div>`;
  $('g').onclick = async () => {
    try { await signInWithPopup(auth, provider); }
    catch (e) {
      if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/cancelled-popup-request'].includes(e.code)) return signInWithRedirect(auth, provider);
      if (e.code !== 'auth/popup-closed-by-user') showLogin('Accesso non riuscito: ' + (e.code || e.message));
    }
  };
}

async function loadMedia(projectId, email, owner) {
  const q = owner
    ? query(collection(fs, 'media'), where('projectId', '==', projectId))
    : query(collection(fs, 'media'), where('projectId', '==', projectId), where('clientEmail', '==', email));
  const snap = await getDocs(q);
  const groups = {};
  for (const d of snap.docs) {
    const m = d.data();
    const g = groups[m.groupId] = groups[m.groupId] || { kind: m.kind, name: m.name, mime: m.mime, createdAt: m.createdAt, parts: [] };
    g.parts[m.part] = m.data;
  }
  return Object.values(groups).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

function orderCard(id, o) {
  const cur = AV_BY_ID[o.avanzamento] || AV_BY_ID.ricevuto;
  const reached = {};
  for (const t of o.timeline || []) reached[t.step] = t.at;
  // "Da approvare" e "Da rifare" si vedono solo se il progetto ci è passato
  const steps = AVANZAMENTO.filter((a) => !['approvazione', 'darifare'].includes(a.id) || reached[a.id] || o.avanzamento === a.id);
  return `<div class="card" id="o-${esc(id)}">
    <h2>${esc(o.nome)}</h2>
    <div class="muted">${o.pezzi ? `${o.pezzi} pezzi` : ''}</div>
    <div class="status"><span class="ic">${cur.icon}</span><div><small class="muted">Stato attuale</small><br><b>${esc(cur.cliente)}</b></div></div>
    ${o.eta && o.avanzamento !== 'consegnato' ? `<div class="eta"><small>Consegna prevista (ETA)</small><b>${esc(dateLong(o.eta))}</b></div>` : ''}
    ${o.note ? `<div class="msg">${esc(o.note)}</div>` : ''}
    <ul class="steps">${steps.map((a) => {
      const done = AV_BY_ID[a.id].i < cur.i, now = a.id === cur.id;
      return `<li class="${done ? 'done' : now ? 'now' : ''}"><span class="dot">${done ? '✓' : now ? '•' : ''}</span>
        <div>${esc(a.cliente)}${reached[a.id] ? `<small>${esc(when(reached[a.id]))}</small>` : ''}</div></li>`;
    }).join('')}</ul>
    <div class="media" data-media="${esc(id)}"></div>
  </div>`;
}

async function fillMedia(container, id, email, owner) {
  try {
    const groups = await loadMedia(id, email, owner);
    const imgs = groups.filter((g) => g.kind === 'img');
    container.innerHTML = imgs.length ? `<div class="gallery">${imgs.map((g) => `<img data-photo src="data:${g.mime};base64,${g.parts[0]}" alt="Foto del tuo ordine" style="cursor:pointer">`).join('')}</div>` : '';
  } catch (e) { log('ERRORE', 'foto ordine:', e.code || '', e); container.innerHTML = ''; }
}

function watch(user) {
  const email = String(user.email || '').toLowerCase();
  const owner = ALLOWED_EMAILS.map((e) => e.toLowerCase()).includes(email);
  $('logout').classList.remove('hidden');
  const q = owner ? collection(fs, 'portal') : query(collection(fs, 'portal'), where('clientEmail', '==', email));
  if (unsub) unsub();
  unsub = onSnapshot(q, (snap) => {
    const docs = snap.docs.map((d) => [d.id, d.data()]).sort((a, b) => (a[1].eta || '9').localeCompare(b[1].eta || '9'));
    if (!docs.length) {
      $('main').innerHTML = `<div class="card empty"><h2>Nessun ordine in corso</h2>
        <p class="note">Non ci sono ordini attivi per <b>${esc(email)}</b>.<br>Se hai appena ricevuto il link, controlla di aver usato lo stesso account Google che hai comunicato. Quando un ordine è consegnato non compare più qui.</p></div>`;
      return;
    }
    $('main').innerHTML = (owner ? '<div class="card note">👁️ Anteprima: stai vedendo le pagine di tutti i clienti (solo voi lo vedete così).</div>' : '') +
      `<p class="note">Ciao! Ecco ${docs.length > 1 ? 'i tuoi ordini' : 'il tuo ordine'}. La pagina si aggiorna da sola.</p>` +
      docs.map(([id, o]) => (owner ? `<div class="note" style="margin:0 4px 4px">Per: ${esc(o.clientEmail)}</div>` : '') + orderCard(id, o)).join('');
    document.querySelectorAll('[data-media]').forEach((c) => fillMedia(c, c.dataset.media, email, owner));
  }, (e) => {
    console.error(e);
    $('main').innerHTML = `<div class="card"><div class="err">Non riesco a leggere i dati (${esc(e.code || e.message)}).</div></div>`;
  });
}

$('logout').onclick = async () => { if (unsub) unsub(); await signOut(auth); };
getRedirectResult(auth).catch((e) => showLogin('Accesso non riuscito: ' + (e.code || e.message)));
onAuthStateChanged(auth, (user) => { if (user) watch(user); else showLogin(); });
