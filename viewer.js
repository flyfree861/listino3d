// Visore foto interno all'app + registro dei log (diagnostica).
// Le foto si aprono sopra la pagina, sempre una alla volta: niente nuove finestre del browser
// (aprire più finestre con foto pesanti faceva chiudere l'app sul telefono).

// ---------------------------------------------------------------------------
// Log: restano salvati sul telefono anche se l'app si chiude, così si leggono dopo
// ---------------------------------------------------------------------------
const LOG_KEY = 'listino3d-log';
const MAX_LOG = 400;
let LOGS = [];
try { LOGS = JSON.parse(localStorage.getItem(LOG_KEY) || '[]'); } catch { LOGS = []; }

function save() { try { localStorage.setItem(LOG_KEY, JSON.stringify(LOGS.slice(-MAX_LOG))); } catch { /* memoria piena */ } }

export function log(level, ...args) {
  const msg = args.map((a) => (a instanceof Error ? `${a.name}: ${a.message}` : typeof a === 'object' ? safeJson(a) : String(a))).join(' ');
  const line = `${new Date().toLocaleString('it-IT')} [${level}] ${msg}`;
  LOGS.push(line);
  if (LOGS.length > MAX_LOG) LOGS = LOGS.slice(-MAX_LOG);
  save();
  (level === 'ERRORE' ? console.error : level === 'AVVISO' ? console.warn : console.log)(line);
}
function safeJson(o) { try { return JSON.stringify(o).slice(0, 300); } catch { return String(o); } }
export const getLogs = () => LOGS.slice();
export function clearLogs() { LOGS = []; save(); }

// Memoria usata (solo dove il browser la espone)
export function memInfo() {
  const m = performance && performance.memory;
  return m ? `memoria JS ${Math.round(m.usedJSHeapSize / 1048576)}/${Math.round(m.jsHeapSizeLimit / 1048576)} MB` : '';
}

// Errori non gestiti e chiusure
window.addEventListener('error', (e) => log('ERRORE', e.message, e.filename ? `${e.filename.split('/').pop()}:${e.lineno}` : ''));
window.addEventListener('unhandledrejection', (e) => log('ERRORE', 'Promise:', e.reason));
window.addEventListener('pagehide', () => log('INFO', 'pagina chiusa o nascosta', memInfo()));

// ---------------------------------------------------------------------------
// Visore foto (lightbox)
// ---------------------------------------------------------------------------
let box = null, img = null, isOpen = false, openedAt = 0;

function build() {
  box = document.createElement('div');
  box.id = 'lightbox';
  box.setAttribute('role', 'dialog');
  box.style.cssText = 'position:fixed;inset:0;z-index:50;background:rgba(0,0,0,.92);display:none;align-items:center;justify-content:center;touch-action:pinch-zoom;';
  box.innerHTML = '<img alt="Foto" style="max-width:100%;max-height:100%;object-fit:contain;"><button aria-label="Chiudi" style="position:absolute;top:calc(12px + env(safe-area-inset-top));right:12px;width:44px;height:44px;border-radius:50%;border:0;background:rgba(255,255,255,.18);color:#fff;font-size:22px;">✕</button>';
  img = box.querySelector('img');
  img.addEventListener('error', () => log('ERRORE', 'la foto non si apre (dati danneggiati?)'));
  box.addEventListener('click', (e) => { if (e.target !== img) closePhoto(); });
  document.body.appendChild(box);
  // il tasto "indietro" del telefono chiude la foto invece di uscire dall'app
  window.addEventListener('popstate', () => { if (isOpen) closePhoto(true); });
}

export function openPhoto(src) {
  if (!src) return;
  const now = Date.now();
  if (isOpen || now - openedAt < 400) { log('INFO', 'tocco ripetuto sulla foto ignorato'); return; }
  if (!box) build();
  openedAt = now;
  isOpen = true;
  log('INFO', `apro foto (${Math.round(src.length / 1024)} KB)`, memInfo());
  img.src = src;
  box.style.display = 'flex';
  try { history.pushState({ foto: true }, ''); } catch { /* niente */ }
}

export function closePhoto(fromBack) {
  if (!isOpen) return;
  isOpen = false;
  box.style.display = 'none';
  img.removeAttribute('src');   // libera la memoria della foto
  log('INFO', 'chiudo foto');
  if (!fromBack) { try { if (history.state && history.state.foto) history.back(); } catch { /* niente */ } }
}

// Un solo gestore per tutta la pagina: qualunque elemento con data-photo apre la foto
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-photo]');
  if (!el) return;
  e.preventDefault(); e.stopPropagation();
  openPhoto(el.dataset.photo || el.getAttribute('src'));
}, true);
