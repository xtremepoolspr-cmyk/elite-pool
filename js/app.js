/* Elite Pool Service PR — PWA (sin dependencias). Estado local en IndexedDB, funciona offline. */
'use strict';

/* Retorno de Google para la app del teléfono: este navegador recibe el permiso y se lo pasa a la app por un enlace directo. */
(function () {
  const h = location.hash || '';
  if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) return;
  if (!/state=epapk/.test(h) || !/access_token=|error=/.test(h)) return;
  const link = 'com.elitepoolservice.pr://drive?' + h.slice(1);
  const ilink = 'intent://drive?' + h.slice(1) + '#Intent;scheme=com.elitepoolservice.pr;package=com.elitepoolservice.pr;end';
  try { history.replaceState(null, '', location.pathname); } catch (e) { /* nada */ }
  const bs = 'display:block;box-sizing:border-box;width:100%;margin:12px 0;background:#0284c7;color:#fff;padding:16px;border:0;border-radius:14px;font-size:18px;font-weight:700;text-decoration:none;text-align:center';
  document.documentElement.innerHTML = '<head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Elite Pool</title></head><body style="font-family:system-ui,sans-serif;text-align:center;padding:40px 20px;background:#0b1f3a;color:#fff;max-width:520px;margin:auto"><h2>✅ Listo</h2><p>Toca el botón para volver a la app y terminar de subir el respaldo.</p><a href="' + ilink.replace(/"/g, '&quot;') + '" style="' + bs + '">Volver a Elite Pool</a><p style="margin-top:28px;opacity:.85;font-size:14px">¿No se abrió la app? Toca «Copiar código», abre Elite Pool → Ajustes → Respaldo y pégalo en la casilla.</p><button id="cp" style="' + bs + ';background:#334155">Copiar código</button><p id="cpm"></p></body>';
  document.getElementById('cp').onclick = async () => { try { await navigator.clipboard.writeText(link); document.getElementById('cpm').textContent = '✅ Código copiado'; } catch (e) { const t = document.createElement('textarea'); t.value = link; document.body.appendChild(t); t.select(); document.execCommand('copy'); document.getElementById('cpm').textContent = '✅ Código copiado'; } };
  setTimeout(() => { location.href = ilink; }, 400);
  throw new Error('relay'); // no seguir cargando la app en este navegador
})();

const APP_VERSION = 'v72 · Respaldo ligero (sin fotos)';
const API_URL = null; // pon aquí la URL de tu backend para sincronizar de verdad (ver README)
const COL = { water: '#0284c7', ok: '#10b981', warn: '#f59e0b', bad: '#ef4444', pending: '#94a3b8' };
const TABS = [['routes', '📍', 'Rutas'], ['clients', '👥', 'Clientes'], ['chem', '🧪', 'Químicos'], ['orders', '📋', 'Órdenes'], ['shop', '🛒', 'Compras'], ['invoices', '🧾', 'Facturas'], ['msg', '⚙️', 'Ajustes']];

const S = { lock: null, db: null, queue: [], lastSync: null, settings: mergeSettings(null), demoPurged: false, lastBackup: null };
const UI = {
  tab: 'routes', view: null, q: '', clientFilter: 'ACTIVE', orderFilter: 'ALL', shop: { status: 'ALL', tech: 'ALL', client: 'ALL' },
  invFilter: 'ALL', chem: { clientId: '', wbId: '', gal: '', n: 0 }, drafts: {}, form: null, dispatch: null, simOffline: false,
  installEvt: null, syncing: false, msg: { tpl: 'feriado', area: 'ALL', subject: null, body: null, sent: {} },
};
const T = (k) => S.db[k];
/** Nombres del equipo (editables en Ajustes → Equipo de trabajo), separados por coma. */
const techList = () => (S.settings.biz.team || '').split(',').map((x) => x.trim()).filter(Boolean);
const find = (t, id) => S.db[t].find((r) => r.id === id);
const $ = (s) => document.querySelector(s);
const online = () => navigator.onLine && !UI.simOffline;

/* ---------- almacenamiento (IndexedDB) ---------- */
const idb = () => new Promise((res, rej) => { const r = indexedDB.open('epspr', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const idbGet = async (k) => { const d = await idb(); return new Promise((res) => { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(undefined); }); };
const idbSet = async (k, v) => { const d = await idb(); return new Promise((res) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => res(); t.onerror = () => res(); }); };
/* Lectura estricta y copias internas de seguridad (una por día, las últimas 7) */
const idbGetStrict = async (k) => { const d = await idb(); return new Promise((res, rej) => { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); };
const idbKeys = async () => { try { const d = await idb(); return await new Promise((res) => { const q = d.transaction('kv').objectStore('kv').getAllKeys(); q.onsuccess = () => res(q.result || []); q.onerror = () => res([]); }); } catch (e) { return []; } };
const idbDel = async (k) => { try { const d = await idb(); return await new Promise((res) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').delete(k); t.oncomplete = () => res(); t.onerror = () => res(); }); } catch (e) { /* nada */ } };
const snapCounts = (db) => ({ clients: (db.clients || []).length, properties: (db.properties || []).length, invoices: (db.invoices || []).length });
async function makeSnap(force) {
  try {
    if (!S.db || S.loadFailed || !(S.db.clients.length || S.db.properties.length)) return;
    const key = 'snap_' + todayISO(), have = await idbGet(key);
    if (have && !force) return;
    await idbSet(key, { ts: new Date().toISOString(), db: S.db, settings: S.settings, counts: snapCounts(S.db) });
    const old = (await idbKeys()).filter((k) => /^snap_\d{4}-/.test(k)).sort().reverse().slice(7);
    for (const k of old) await idbDel(k);
  } catch (e) { /* nada */ }
}
let persistTimer = null, snapAt = 0;
const persist = () => { if (S.loadFailed) return; scheduleNotifs(); clearTimeout(persistTimer); persistTimer = setTimeout(() => idbSet('state', { db: S.db, queue: S.queue, lastSync: S.lastSync, settings: S.settings, demoPurged: S.demoPurged, lastBackup: S.lastBackup, lock: S.lock }).then(() => { if (Date.now() - snapAt > 20 * 60e3) { snapAt = Date.now(); makeSnap(true); } }).catch(() => {}), 300); };

/* ---------- mutaciones + cola de sincronización ---------- */
let renderQueued = false;
const scheduleRender = () => { if (renderQueued) return; renderQueued = true; requestAnimationFrame(() => { renderQueued = false; render(); }); };
function changed() { persist(); scheduleRender(); maybeSync(); }
const enqueue = (op) => S.queue.push({ id: uid('op'), ts: new Date().toISOString(), ...op });
function upsert(table, row) {
  const list = S.db[table], i = list.findIndex((r) => r.id === row.id);
  const prev = i >= 0 ? list[i] : null;
  if (i >= 0) list[i] = row; else list.push(row);
  if (table === 'properties' && prev && JSON.stringify([prev.service_days, prev.dates, prev.freq, prev.freq_from, prev.freq_weeks]) !== JSON.stringify([row.service_days, row.dates, row.freq, row.freq_from, row.freq_weeks])) setTimeout(() => syncRoutes(row), 0);
  enqueue({ table, op: 'upsert', rowId: row.id, payload: table === 'photos' ? { ...row, uri: '[local]' } : (table === 'properties' && row.photo ? { ...row, photo: { ...row.photo, uri: '[local]' } } : row) });
  changed();
}
function remove(table, id) { S.db[table] = S.db[table].filter((r) => r.id !== id); enqueue({ table, op: 'delete', rowId: id }); changed(); }
function removeClient(id) {
  const db = S.db, props = db.properties.filter((p) => p.client_id === id).map((p) => p.id);
  const wbs = db.waterBodies.filter((w) => props.includes(w.property_id)).map((w) => w.id);
  const stops = db.stops.filter((s) => props.includes(s.property_id)).map((s) => s.id);
  const wos = db.workOrders.filter((w) => w.client_id === id).map((w) => w.id);
  db.clients = db.clients.filter((c) => c.id !== id);
  db.properties = db.properties.filter((p) => !props.includes(p.id));
  db.waterBodies = db.waterBodies.filter((w) => !wbs.includes(w.id));
  db.equipment = db.equipment.filter((e) => !wbs.includes(e.water_body_id));
  db.stops = db.stops.filter((s) => !stops.includes(s.id));
  db.readings = db.readings.filter((r) => !wbs.includes(r.water_body_id));
  db.dosages = db.dosages.filter((d) => !stops.includes(d.stop_id));
  db.workOrders = db.workOrders.filter((w) => w.client_id !== id);
  db.shoppingItems = db.shoppingItems.filter((i) => i.client_id !== id);
  db.invoices = db.invoices.filter((i) => i.client_id !== id);
  db.payments = (db.payments || []).filter((p) => p.client_id !== id);
  db.quotes = db.quotes.filter((q) => q.client_id !== id);
  db.dispatchLog = db.dispatchLog.filter((l) => l.client_id !== id);
  db.photos = db.photos.filter((p) => !stops.includes(p.owner_id) && !wos.includes(p.owner_id));
  enqueue({ table: 'clients', op: 'delete', rowId: id, cascade: true });
  changed();
}

/** Quita los clientes de ejemplo que traían las versiones anteriores (ids c1–c6 con correo example.com) y todo lo suyo. */
function purgeDemo() {
  const ids = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'].filter((id) => { const c = find('clients', id); return c && /example\.com$/i.test(c.email || ''); });
  if (!ids.length) return;
  const props = S.db.properties.filter((p) => ids.includes(p.client_id)).map((p) => p.id);
  const routeIds = [...new Set(S.db.stops.filter((s) => props.includes(s.property_id)).map((s) => s.route_id))];
  ids.forEach(removeClient);
  S.db.routes = S.db.routes.filter((r) => !routeIds.includes(r.id) || S.db.stops.some((s) => s.route_id === r.id));
  S.queue = [];
}

let syncTimer = null;
function maybeSync() { if (online() && S.queue.length && !UI.syncing && !syncTimer) syncTimer = setTimeout(() => { syncTimer = null; syncNow(); }, 1200); }
async function syncNow() {
  if (UI.syncing || !online()) return;
  UI.syncing = true; scheduleRender();
  try {
    const ops = S.queue.slice();
    if (API_URL) {
      const res = await fetch(`${API_URL}/sync`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ops }) });
      if (!res.ok) throw new Error(res.status);
      const { acked } = await res.json();
      S.queue = S.queue.filter((o) => !acked.includes(o.id));
    } else {
      await new Promise((r) => setTimeout(r, 600)); // nube simulada
      const sent = new Set(ops.map((o) => o.id));
      S.queue = S.queue.filter((o) => !sent.has(o.id));
    }
    S.lastSync = new Date().toISOString();
  } catch (e) { /* se reintenta al volver la señal */ }
  UI.syncing = false; persist(); scheduleRender();
}

/* ---------- helpers de HTML ---------- */
const dat = (o) => Object.entries(o).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('');
const chip = (label, on, act, data = {}, color) => `<button class="chip${on ? ' on' : ''}" data-act="${act}"${dat(data)}${color ? ` style="--c:${color}"` : ''}>${esc(label)}</button>`;
const btn = (label, act, data = {}, cls = '') => `<button class="btn ${cls}" data-act="${act}"${dat(data)}>${label}</button>`;
const badge = (l, c) => `<span class="badge" style="--c:${c}">${esc(l)}</span>`;
const seg = (value, opts, act, data = {}) => `<div class="seg">${opts.map(([v, l]) => `<button class="${v === value ? 'on' : ''}" data-act="${act}" data-v="${esc(v)}"${dat(data)}>${esc(l)}</button>`).join('')}</div>`;
const empty = (t) => `<div class="empty">${esc(t)}</div>`;
const muted = (t, cls = '') => `<div class="muted ${cls}">${t}</div>`;
const fld = (label, inner) => `<div class="fld"><label>${esc(label)}</label>${inner}</div>`;
const input = (id, val = '', extra = '') => `<input id="${id}" value="${esc(val)}" ${extra}>`;
const clientName = (id) => (find('clients', id) || {}).name || '—';
const activeClients = () => T('clients').filter((c) => c.status === 'ACTIVE');
const optList = (items, sel) => items.map(([v, l]) => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(l)}</option>`).join('');
const CHANNELS = [['WHATSAPP', 'WhatsApp'], ['EMAIL', 'Email'], ['BOTH', 'Ambos']];
const FORMATS = [['PDF', 'Solo PDF'], ['TEXT', 'Solo texto'], ['BOTH', 'PDF + Texto']];
const prefText = (c) => `${{ BOTH: 'WhatsApp + Email', WHATSAPP: 'WhatsApp', EMAIL: 'Email' }[c.dispatch_channel_pref]} · ${{ BOTH: 'PDF + Texto', PDF: 'Solo PDF', TEXT: 'Solo texto' }[c.dispatch_format_pref]}`;

function toast(msg) {
  const el = document.createElement('div'); el.className = 'toast'; el.textContent = msg; document.body.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

/* =====================================================================
   1. RUTAS
   ===================================================================== */
const ST_COLOR = { PENDING: COL.pending, IN_PROGRESS: COL.warn, DONE: COL.ok };
const ST_LABEL = { PENDING: 'Pendiente', IN_PROGRESS: 'En progreso', DONE: 'Completada' };
const DAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const DAYS_S = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const routeDate = () => UI.routeDate || todayISO();
const dow = (iso) => new Date(iso + 'T12:00:00').getDay();
const curRoute = () => T('routes').find((r) => r.date === routeDate() && r.technician_id === ME);
const activeProps = () => { const ids = new Set(activeClients().map((c) => c.id)); return T('properties').filter((p) => ids.has(p.client_id)); };
/** Los días de servicio son POR PROPIEDAD. */
/** Pausa: {from, until, reason}. `until` = fecha en que se REANUDA el servicio (null = hasta nuevo aviso). */
const pauseHit = (pz, iso) => !!(pz && (!pz.from || iso >= pz.from) && (!pz.until || iso < pz.until));
const isPaused = (p, iso) => pauseHit(p.pause, iso) || pauseHit((find('clients', p.client_id) || {}).pause, iso);
const pauseLabel = (pz) => `⏸ En pausa${pz.from && pz.from > todayISO() ? ' desde el ' + fmtDate(pz.from) : ''} · ${pz.until ? 'reanuda el ' + fmtDate(pz.until) : 'hasta nuevo aviso'}${pz.reason ? ' · ' + pz.reason : ''}`;
const pauseActive = (pz) => !!(pz && (!pz.until || pz.until > todayISO()));
const scheduledProps = (iso) => activeProps().filter((p) => isSched(p, iso) && !isPaused(p, iso) && !(p.skip_dates || []).includes(iso));
const daysText = (o) => (o && o.service_days && o.service_days.length ? [...o.service_days].sort().map((d) => DAYS_S[d]).join(', ') : 'sin días asignados');
const clientDaysText = (c) => { const u = new Set(); T('properties').filter((p) => p.client_id === c.id).forEach((p) => (p.service_days || []).forEach((d) => u.add(d))); return u.size ? [...u].sort().map((d) => DAYS_S[d]).join(', ') : 'sin días asignados'; };
/** Datos viejos: los días que estaban en el cliente pasan a cada una de sus propiedades (una sola vez). */
function migrateDb(db) {
  TABLES.forEach((t) => { if (!Array.isArray(db[t])) db[t] = []; });
  db.properties.forEach((p) => {
    if (!Array.isArray(p.dates)) p.dates = [];
    if (!Array.isArray(p.service_days)) { const c = db.clients.find((x) => x.id === p.client_id); p.service_days = c && Array.isArray(c.service_days) ? [...c.service_days] : []; }
  });
  return db;
}

const isSched = (p, iso) => ((p.service_days || []).includes(dow(iso)) && freqOk(p, iso)) || (p.dates || []).some((x) => x.d === iso);
/** Si cambias los días de una propiedad, quita sus paradas PENDIENTES (hoy o futuras) de las rutas de días que ya no le tocan.
 *  No toca paradas hechas, en progreso, ni las que moviste/añadiste a mano (manual). */
function syncRoutes(p) {
  const today = todayISO(); let n = 0;
  T('routes').filter((r) => r.technician_id === ME && r.date >= today).forEach((r) => {
    T('stops').filter((s) => s.route_id === r.id && s.property_id === p.id && s.status === 'PENDING' && !s.manual && (!isSched(p, r.date) || isPaused(p, r.date))).forEach((s) => { remove('stops', s.id); n++; });
    if (!T('stops').some((s) => s.route_id === r.id)) remove('routes', r.id);
  });
  if (n) toast(`Se quitó de ${n} ruta(s) el día que ya no le toca o está en pausa`);
}
/** Recuerda que quitaste/moviste esta parada ese día, para que la ruta automática no la vuelva a poner. */
function skipStop(s) {
  const r = find('routes', s.route_id), p = find('properties', s.property_id);
  if (!r || !p || s.manual || !isSched(p, r.date) || (p.skip_dates || []).includes(r.date)) return;
  const keep = (p.skip_dates || []).filter((d) => d >= addDays(todayISO(), -30));
  upsert('properties', { ...p, skip_dates: [...keep, r.date] });
}
/** Rutas automáticas: crea/completa la ruta de cada día de hoy en adelante según los días de servicio de las propiedades. */
function autoRoutes(dates) {
  const today = todayISO(), max = addDays(today, 60);
  dates.filter((d) => d >= today && d <= max).forEach((date) => {
    const sched = scheduledProps(date); if (!sched.length) return;
    let r = T('routes').find((x) => x.date === date && x.technician_id === ME);
    if (!r) { r = { id: uid('r'), date, technician_id: ME, status: 'PLANNED' }; upsert('routes', r); }
    const have = new Set(T('stops').filter((s) => s.route_id === r.id).map((s) => s.property_id));
    const add = sched.filter((p) => !have.has(p.id));
    if (add.length) addStopsFor(r.id, add, T('stops').filter((s) => s.route_id === r.id).length);
  });
}
/** Mueve paradas PENDIENTES a la ruta de otra fecha (la crea si no existe). */
function moveStops(ids, to) {
  let route = T('routes').find((r) => r.date === to && r.technician_id === ME);
  if (!route) { route = { id: uid('r'), date: to, technician_id: ME, status: 'PLANNED' }; upsert('routes', route); }
  let moved = 0, dup = 0, next = routeStops(route).length;
  ids.map((id) => find('stops', id)).filter((s) => s && s.status === 'PENDING').forEach((s) => {
    const from = s.route_id;
    if (from === route.id) return;
    skipStop(s);
    if (T('stops').some((x) => x.route_id === route.id && x.property_id === s.property_id)) { remove('stops', s.id); dup++; }
    else { upsert('stops', { ...s, route_id: route.id, order_index: next++, manual: true }); moved++; }
    if (!T('stops').some((x) => x.route_id === from)) remove('routes', from);
  });
  return { moved, dup };
}
const stepDays = (iso) => `${DAYS_S[dow(iso)]} ${+iso.slice(8)}`;
function moveSheet(ids) {
  const today = todayISO(), list = ids.map((id) => find('stops', id)).filter((s) => s && s.status === 'PENDING');
  if (!list.length) return toast('No hay paradas pendientes para mover');
  const opts = [1, 2, 3].map((k) => addDays(today, k)), who = list.length === 1 ? (() => { const p = find('properties', list[0].property_id); return p ? p.address : 'parada'; })() : `${list.length} paradas pendientes`;
  let nextSvc = '';
  if (list.length === 1) { const p = find('properties', list[0].property_id); for (let k = 1; k <= 14 && p; k++) { const d = addDays(today, k); if (isSched(p, d)) { nextSvc = d; break; } } }
  const idsAttr = list.map((s) => s.id).join(',');
  openSheet('Pasar a otro día', `${muted('Mover: ' + esc(who))}<div class="btns mt-s" style="flex-direction:column;align-items:stretch">${opts.map((d, i) => btn(`${['Mañana', 'Pasado mañana', 'En 3 días'][i]} · ${stepDays(d)}`, 'doMove', { ids: idsAttr, to: d }, 'ghost')).join('')}${nextSvc ? btn(`Su próximo día de servicio · ${stepDays(nextSvc)}`, 'doMove', { ids: idsAttr, to: nextSvc }, 'ghost') : ''}</div><div class="fld mt"><label>O escoge una fecha</label><input type="date" id="mv_date" min="${today}"></div>${btn('Mover a esa fecha', 'doMoveDate', { ids: idsAttr })}${muted('Solo se cambia ese día. Los días de servicio de la propiedad no se modifican.', 'mt-s')}`);
}
function carryHtml() {
  const today = todayISO(), old = T('routes').filter((r) => r.technician_id === ME && r.date < today && r.date >= addDays(today, -14)).map((r) => r.id);
  const miss = T('stops').filter((s) => old.includes(s.route_id) && s.status === 'PENDING');
  if (!miss.length) return '';
  const ids = miss.map((s) => s.id).join(',');
  return `<div class="card" style="border-left:6px solid ${COL.warn || '#f59e0b'}"><b>⚠️ ${miss.length} parada(s) sin hacer de días anteriores</b>${muted(esc(miss.map((s) => { const p = find('properties', s.property_id); return p ? p.address : ''; }).filter(Boolean).slice(0, 6).join(' · ')) + (miss.length > 6 ? ' …' : ''))}<div class="btns mt-s">${btn('Pasarlas a hoy', 'doMove', { ids, to: today })}${btn('Otro día', 'moveSheet', { ids }, 'ghost')}${btn('Descartar', 'dropStops', { ids }, 'sm ghost')}</div></div>`;
}
function addStopsFor(rid, propList, offset) {
  const have = new Set(T('stops').filter((s) => s.route_id === rid).map((s) => s.property_id));
  const props = propList.filter((p) => !have.has(p.id));
  const draft = props.map((p) => ({ id: uid('s'), route_id: rid, property_id: p.id, order_index: 0, check_in_time: null, check_out_time: null, check_in_lat: null, check_in_lng: null, status: 'PENDING', manual: !isSched(p, (find('routes', rid) || {}).date || ''), checklist: [], active_water_body_ids: T('waterBodies').filter((w) => w.property_id === p.id).slice(0, 1).map((w) => w.id) }));
  const order = optimizeOrder(draft, T('properties'));
  draft.forEach((s) => upsert('stops', { ...s, order_index: offset + order.indexOf(s.id), checklist: buildChecklist(s.id, S.settings.taskLib) }));
  return draft.length;
}
function weekStrip() {
  const d = routeDate(), start = addDays(d, -dow(d));
  const chips = Array.from({ length: 7 }, (_, i) => {
    const iso = addDays(start, i), has = T('routes').some((r) => r.date === iso && r.technician_id === ME);
    return chip(`${DAYS_S[i]} ${+iso.slice(8)}${has ? ' •' : ''}`, iso === d, 'setRouteDate', { v: iso });
  }).join('');
  return `<div class="chips">${chips}</div><div class="btns" style="margin:0 0 12px">${btn('‹ Semana', 'setRouteDate', { v: addDays(d, -7) }, 'sm ghost')}${btn('Ayer', 'setRouteDate', { v: addDays(todayISO(), -1) }, 'sm ghost')}${btn('Hoy', 'setRouteDate', { v: todayISO() }, 'sm ghost')}${btn('Semana ›', 'setRouteDate', { v: addDays(d, 7) }, 'sm ghost')}</div>${d < todayISO() ? `<div class="card" style="border-left:6px solid ${COL.warn}"><b>📅 Estás en una fecha pasada (${fmtDate(d)})</b>${muted('Lo que completes aquí queda con esa fecha: en la factura, el informe y el historial. Si no hay ruta, usa «Crear ruta» abajo.')}</div>` : ''}`;
}
/** Hora para sellar una visita: si la ruta es de un día pasado, se registra con esa fecha (y la hora actual). */
function stampFor(routeId) {
  const r = T('routes').find((x) => x.id === routeId), now = new Date();
  if (!r || !r.date || r.date >= todayISO()) return now.toISOString();
  const p = (n) => String(n).padStart(2, '0');
  return new Date(`${r.date}T${p(now.getHours())}:${p(now.getMinutes())}:${p(now.getSeconds())}`).toISOString();
}
const routeStops = (r) => (r ? T('stops').filter((s) => s.route_id === r.id).sort((a, b) => a.order_index - b.order_index) : []);

const mapPoints = (stops) => stops.map((s) => ({ s, p: find('properties', s.property_id) })).filter((x) => x.p);
const mapHtml = (stops) => (mapPoints(stops).length
  ? '<div class="map" id="map"><div class="layers"><div class="tiles"></div><div class="mk"></div></div><div class="cap">Sin internet: se muestran solo las paradas</div><div class="zc"><button type="button" data-zoom="1" aria-label="Acercar">+</button><button type="button" data-zoom="-1" aria-label="Alejar">−</button></div><div class="attr">© OpenStreetMap</div></div>'
  : '');

/* ---- mapa con mosaicos OpenStreetMap (sin librerías) ---- */
const TILE = 256;
const mercX = (lng, z) => ((lng + 180) / 360) * TILE * 2 ** z;
const mercY = (lat, z) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * TILE * 2 ** z; };
const unX = (x, z) => (x / (TILE * 2 ** z)) * 360 - 180;
const unY = (y, z) => { const n = Math.PI - (2 * Math.PI * y) / (TILE * 2 ** z); return (180 / Math.PI) * Math.atan(Math.sinh(n)); };
function fitView(pts, w, h) {
  const lats = pts.map((x) => x.p.lat), lngs = pts.map((x) => x.p.lng);
  const [la0, la1, ln0, ln1] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  let z = 17;
  for (; z > 3; z--) if (mercX(ln1, z) - mercX(ln0, z) <= w - 80 && mercY(la0, z) - mercY(la1, z) <= h - 80) break;
  return { z, lat: unY((mercY(la0, z) + mercY(la1, z)) / 2, z), lng: unX((mercX(ln0, z) + mercX(ln1, z)) / 2, z) };
}
function initMap() {
  if (UI.mapCleanup) { UI.mapCleanup(); UI.mapCleanup = null; }
  const el = document.getElementById('map');
  if (!el) return;
  const pts = mapPoints(routeStops(curRoute()));
  const w = el.clientWidth, h = el.clientHeight;
  if (!pts.length || !w) return;
  const key = pts.map((x) => x.p.id).join();
  if (!UI.map || UI.map.key !== key) UI.map = { key, ...fitView(pts, w, h) };
  const m = UI.map, layers = el.querySelector('.layers'), tiles = el.querySelector('.tiles'), mk = el.querySelector('.mk');
  const draw = () => {
    const cx = mercX(m.lng, m.z), cy = mercY(m.lat, m.z), left = cx - w / 2, top = cy - h / 2, n = 2 ** m.z;
    let t = '';
    for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + h) / TILE); ty++) {
      if (ty < 0 || ty >= n) continue;
      for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + w) / TILE); tx++) {
        t += `<img class="tile" alt="" draggable="false" src="https://tile.openstreetmap.org/${m.z}/${((tx % n) + n) % n}/${ty}.png" style="left:${Math.round(tx * TILE - left)}px;top:${Math.round(ty * TILE - top)}px" onerror="this.parentNode.parentNode.parentNode.classList.add('notiles');this.remove()" onload="this.parentNode.parentNode.parentNode.classList.remove('notiles')">`;
      }
    }
    tiles.innerHTML = t;
    mk.innerHTML = pts.map(({ s, p }) => `<div class="dot" data-act="openStop" data-id="${s.id}" style="left:${(mercX(p.lng, m.z) - left).toFixed(1)}px;top:${(mercY(p.lat, m.z) - top).toFixed(1)}px;background:${ST_COLOR[s.status]}">${s.order_index + 1}</div>`).join('');
  };
  draw();
  let drag = false, moved = false, sx = 0, sy = 0;
  const move = (e) => {
    if (!drag) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.abs(dx) + Math.abs(dy) > 6) moved = true;
    if (moved) layers.style.transform = `translate(${dx}px,${dy}px)`;
  };
  const up = (e) => {
    if (!drag) return;
    drag = false;
    if (!moved) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    m.lng = unX(mercX(m.lng, m.z) - dx, m.z);
    m.lat = unY(mercY(m.lat, m.z) - dy, m.z);
    layers.style.transform = '';
    draw();
    setTimeout(() => { moved = false; }, 0);
  };
  el.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; drag = true; moved = false; sx = e.clientX; sy = e.clientY; });
  el.addEventListener('click', (e) => { if (moved) { e.stopPropagation(); e.preventDefault(); } }, true);
  el.querySelectorAll('[data-zoom]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); m.z = Math.max(3, Math.min(18, m.z + +b.dataset.zoom)); draw(); }));
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  UI.mapCleanup = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
}

function pausedNote(date) {
  const ps = activeProps().filter((p) => isSched(p, date)).filter((p) => isPaused(p, date));
  return ps.length ? muted('⏸ En pausa ese día: ' + esc(ps.map((p) => clientName(p.client_id) + ' — ' + p.address).join(' · ')), 'mt-s') : '';
}

/* ---------- Resumen del día, aviso diario, WhatsApp de la ruta y guardado al terminar ---------- */
const padN = (n) => String(n).padStart(2, '0');
function dayProps(iso) {
  const route = T('routes').find((r) => r.date === iso && r.technician_id === ME), out = [], seen = new Set();
  const add = (p) => { if (p && !seen.has(p.id)) { seen.add(p.id); out.push(p); } };
  if (route) routeStops(route).filter((s) => s.status !== 'SKIPPED').forEach((s) => add(find('properties', s.property_id)));
  scheduledProps(iso).forEach(add);
  return out;
}
const propLine = (p, i) => `${i + 1}. ${clientName(p.client_id)} — ${p.address}${p.municipality ? ', ' + p.municipality : ''}`;
function routeText(iso) {
  const ps = dayProps(iso);
  if (!ps.length) return '';
  return `🏊 *Ruta del ${DAYS[dow(iso)]} ${fmtDate(iso)}* — ${ps.length} piscina(s)\n\n` + ps.map(propLine).join('\n');
}
let notifTimer = null;
function scheduleNotifs() { clearTimeout(notifTimer); notifTimer = setTimeout(doScheduleNotifs, 1500); }
async function doScheduleNotifs() {
  const N = window.EP_NATIVE; if (!N || !S.db || S.loadFailed) return;
  try {
    const n = S.settings.notify || {};
    if (!n.on) { await N.cancelAll(); return; }
    const [hh, mm] = String(n.time || '05:00').split(':').map(Number), now = Date.now(), list = [];
    for (let i = 0; i < 14; i++) {
      const iso = addDays(todayISO(), i), at = new Date(`${iso}T${padN(hh || 0)}:${padN(mm || 0)}:00`);
      if (at.getTime() <= now + 5000) continue;
      const ps = dayProps(iso); if (!ps.length) continue;
      list.push({ id: 1000 + i, at: at.toISOString(), title: `🏊 Hoy: ${ps.length} piscina${ps.length === 1 ? '' : 's'}`, body: ps.map(propLine).join('\n') });
    }
    const r = await N.schedule(list);
    if (r === 'denied' && !UI.notifWarned) { UI.notifWarned = true; toast('Activa el permiso de notificaciones para esta app en los ajustes de Android'); }
  } catch (e) { /* nada */ }
}
function notifCard() {
  const n = S.settings.notify || {}, nat = !!window.EP_NATIVE;
  return `<h2>🔔 Aviso diario de la ruta</h2><div class="card">${nat ? `<div style="font-weight:700;color:${n.on ? COL.ok : COL.warn}">${n.on ? 'Activado' : 'Desactivado'}</div>
    ${fld('Hora del aviso', `<input type="time" data-setv="notify.time" value="${esc(n.time || '05:00')}">`)}
    <div class="btns">${btn(n.on ? 'Desactivar aviso' : 'Activar aviso', 'toggleNotify', {}, n.on ? 'ghost' : '')}${btn('Probar ahora', 'testNotify', {}, 'ghost')}</div>
    ${muted('Cada día a esa hora te avisa cuántas piscinas tienes y las direcciones. El aviso se prepara con la ruta de los próximos 14 días cada vez que cambias algo en la app.', 'mt-s')}` : muted('El aviso diario funciona en la app instalada (APK). Aquí en el navegador no está disponible.')}</div>`;
}
/* ---------- Google Drive (respaldo en la nube) ----------
   Usa el inicio de sesión de Google (GIS) con permiso «drive.file»: la app solo ve la carpeta que ella misma crea. */
const DRV = { token: null, exp: 0, busy: false };
const driveOn = () => !!(S.settings.drive.clientId || '').trim();
const DRIVE_WEB = 'https://xtremepoolspr-cmyk.github.io/elite-pool/';
const driveRedirect = () => (window.EP_NATIVE ? DRIVE_WEB : location.origin + location.pathname);
const isApk = () => !!window.EP_NATIVE;
function driveGo(prompt, mode) {
  const apk = !!window.EP_NATIVE, st = (apk ? 'epapk' : 'ep') + Math.random().toString(36).slice(2, 10);
  try { localStorage.setItem('ep_drv_state', st); localStorage.setItem('ep_drv_pending', '1'); localStorage.setItem('ep_drv_mode', mode); if (mode === 'auto') localStorage.setItem('ep_drv_try', todayISO()); } catch (e) { /* sin almacenamiento */ }
  const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: S.settings.drive.clientId.trim(), redirect_uri: driveRedirect(), response_type: 'token', scope: 'https://www.googleapis.com/auth/drive.file', include_granted_scopes: 'true', state: st, prompt });
  if (apk) { toast('Abriendo Google en tu navegador…'); window.open(url, '_blank'); } else location.href = url;
}
/** Inicio de sesión por redirección (funciona en el navegador y en la app instalada; las ventanas emergentes de Google se quedan trabadas en el teléfono). */
async function driveToken(interactive) {
  if (DRV.token && Date.now() < DRV.exp - 60000) return DRV.token;
  try { const j = JSON.parse(localStorage.getItem('ep_drv') || 'null'); if (j && j.t && Date.now() < j.exp - 60000) { DRV.token = j.t; DRV.exp = j.exp; return j.t; } } catch (e) { /* sin almacenamiento */ }
  if (!interactive) throw new Error('Sin sesión de Google: toca «Subir respaldo ahora» en Ajustes.');
  driveGo(S.settings.drive.last ? 'none' : 'consent', interactive === 'auto' ? 'auto' : 'manual');
  return new Promise(() => {}); // la página se va a Google y vuelve
}
/** Al volver de Google: guarda el permiso y sube el respaldo. */
function driveReturn() {
  const h = location.hash || ''; if (!/access_token=|error=/.test(h) || !/state=ep/.test(h)) return;
  history.replaceState(null, '', location.pathname + location.search);
  driveGot(new URLSearchParams(h.slice(1)));
}
/** Procesa la respuesta de Google (viene de la página o, en la app, del enlace directo). */
function driveGot(q) {
  let st = ''; try { st = localStorage.getItem('ep_drv_state') || ''; } catch (e) { /* nada */ }
  if (q.get('state') !== st) return;
  if (q.get('error')) {
    let mode = ''; try { mode = localStorage.getItem('ep_drv_mode') || ''; } catch (e) { /* nada */ }
    if (/interaction_required|login_required|consent_required|account_selection_required/.test(q.get('error'))) { if (mode === 'manual') UI.driveRetry = true; else UI.driveErr = 'Google pide que vuelvas a entrar: toca «Subir respaldo ahora».'; }
    else UI.driveErr = 'Google respondió: ' + q.get('error');
    return;
  }
  DRV.token = q.get('access_token'); DRV.exp = Date.now() + (+q.get('expires_in') || 3600) * 1000;
  try { localStorage.setItem('ep_drv', JSON.stringify({ t: DRV.token, exp: DRV.exp })); localStorage.removeItem('ep_drv_state'); } catch (e) { /* nada */ }
  UI.driveBack = true;
}
/** Enlace directo recibido en la app: com.elitepoolservice.pr://drive?access_token=… */
async function driveDeep(url) {
  if (/^com\.elitepoolservice\.pr:\/\/measure/.test(String(url))) {
    for (let i = 0; i < 40 && !(S.db && S.settings); i++) await new Promise((r) => setTimeout(r, 250));
    const q = new URLSearchParams(String(url).split('?')[1] || ''); return arBack(q.get('l'), q.get('w'));
  }
  if (!/^com\.elitepoolservice\.pr:\/\/drive/.test(String(url))) return;
  for (let i = 0; i < 40 && !(S.db && S.settings && S.settings.drive); i++) await new Promise((r) => setTimeout(r, 250));
  driveGot(new URLSearchParams(String(url).split('?')[1] || ''));
  if (UI.driveRetry) { UI.driveRetry = false; return driveGo('select_account', 'manual'); }
  if (UI.driveBack) { UI.driveBack = false; await driveAfter(); } else render();
}
async function driveAfter() {
  UI.view = null; UI.tab = 'msg'; UI.setTab = 'respaldo';
  toast('Conectado a Drive. Subiendo respaldo…');
  const ok = await driveUpload(false); toast(ok ? '☁️ Respaldo subido a Google Drive' : 'No se pudo subir a Drive');
  if (ok && S.settings.drive.photos !== false) { const n = await driveUploadPhotos(false); if (n) toast(`📷 ${n} foto(s) subidas a Drive`); }
  render();
}
window.addEventListener('ep-deeplink', (e) => driveDeep(e.detail));
if (window.EP_DEEP) setTimeout(() => driveDeep(window.EP_DEEP), 0);
async function driveApi(tok, url, opt = {}) {
  const r = await fetch(url, { ...opt, headers: { Authorization: 'Bearer ' + tok, ...(opt.headers || {}) } });
  if (!r.ok) throw new Error('Drive respondió ' + r.status + ': ' + (await r.text()).slice(0, 160));
  return r.json();
}
async function driveFolder(tok) {
  const D = S.settings.drive;
  if (D.folderId) { try { const f = await driveApi(tok, `https://www.googleapis.com/drive/v3/files/${D.folderId}?fields=id,trashed`); if (f && !f.trashed) return D.folderId; } catch (e) { /* se crea otra */ } }
  const q = encodeURIComponent("name='Elite Pool Respaldos' and mimeType='application/vnd.google-apps.folder' and trashed=false");
  const l = await driveApi(tok, `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)`);
  let id = l.files && l.files[0] && l.files[0].id;
  if (!id) id = (await driveApi(tok, 'https://www.googleapis.com/drive/v3/files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Elite Pool Respaldos', mimeType: 'application/vnd.google-apps.folder' }) })).id;
  D.folderId = id; persist(); return id;
}
async function driveUpload(interactive) {
  if (!driveOn() || DRV.busy) return false;
  DRV.busy = true;
  try {
    const tok = await driveToken(interactive), folder = await driveFolder(tok);
    const name = `respaldo-elite-pool-${todayISO()}.json`, body = await backupBlob().text();
    const q = encodeURIComponent(`name='${name}' and '${folder}' in parents and trashed=false`);
    const ex = await driveApi(tok, `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)`);
    const fid = ex.files && ex.files[0] && ex.files[0].id, bd = 'epb' + Date.now();
    const meta = fid ? { name } : { name, parents: [folder] };
    const mp = `--${bd}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${bd}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${bd}--`;
    await driveApi(tok, fid ? `https://www.googleapis.com/upload/drive/v3/files/${fid}?uploadType=multipart&fields=id` : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: fid ? 'PATCH' : 'POST', headers: { 'Content-Type': `multipart/related; boundary=${bd}` }, body: mp });
    S.settings.drive.last = new Date().toISOString(); persist(); markBackup();
    return true;
  } catch (e) { UI.driveErr = e.message || String(e); return false; } finally { DRV.busy = false; }
}

/* ---------- Fotos en Drive: «Elite Pool Fotos» / Cliente / AAAA-MM-DD ---------- */
const driveQ = (v) => String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
async function driveSub(tok, name, parent, cache) {
  const key = (parent || 'root') + '/' + name; if (cache[key]) return cache[key];
  const q = encodeURIComponent(`name='${driveQ(name)}' and mimeType='application/vnd.google-apps.folder' and trashed=false${parent ? ` and '${parent}' in parents` : ''}`);
  const l = await driveApi(tok, `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)`);
  let id = l.files && l.files[0] && l.files[0].id;
  if (!id) id = (await driveApi(tok, 'https://www.googleapis.com/drive/v3/files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', ...(parent ? { parents: [parent] } : {}) }) })).id;
  return (cache[key] = id);
}
/** Fotos de paradas aún no subidas, con su cliente y fecha. */
function pendingDrivePhotos() {
  const stops = new Map(T('stops').map((x) => [x.id, x])), routes = new Map(T('routes').map((x) => [x.id, x]));
  return T('photos').filter((ph) => !ph.drive && ph.uri && ph.owner_type === 'STOP' && stops.has(ph.owner_id)).map((ph) => {
    const st = stops.get(ph.owner_id), pr = find('properties', st.property_id), r = routes.get(st.route_id);
    return { ph, client: pr ? clientName(pr.client_id) : 'Sin cliente', addr: pr ? pr.address : '', date: (r && r.date) || (ph.taken_at || todayISO()).slice(0, 10) };
  });
}
async function driveUploadPhotos(interactive) {
  if (!driveOn() || DRV.busy) return 0;
  const list = pendingDrivePhotos(); if (!list.length) return 0;
  DRV.busy = true; let n = 0;
  try {
    const tok = await driveToken(interactive), cache = {};
    const root = await driveSub(tok, 'Elite Pool Fotos', null, cache);
    for (const it of list) {
      const cf = await driveSub(tok, it.client.replace(/[\/\\]/g, '-'), root, cache), df = await driveSub(tok, it.date, cf, cache);
      const blob = await (await fetch(it.ph.uri)).blob(), bd = 'epp' + Date.now() + n;
      const name = `${it.ph.kind === 'BEFORE' ? 'antes' : 'despues'}-${(it.ph.taken_at || '').slice(11, 16).replace(':', '') || n}-${it.ph.id}.jpg`;
      const meta = { name, parents: [df], description: `${it.client} · ${it.addr} · ${it.date}` };
      const head = new Blob([`--${bd}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${bd}\r\nContent-Type: ${blob.type || 'image/jpeg'}\r\n\r\n`]), tail = new Blob([`\r\n--${bd}--`]);
      await driveApi(tok, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${bd}` }, body: new Blob([head, blob, tail]) });
      it.ph.drive = 1; n++;
      if (n % 5 === 0) persist();
    }
    return n;
  } catch (e) { UI.driveErr = e.message || String(e); return n; } finally { if (n) { S.settings.drive.photosLast = new Date().toISOString(); persist(); } DRV.busy = false; }
}

/* ---------- Fotos por la hoja de compartir (Drive manual): nombres «Cliente_fecha_antes-1.jpg» ---------- */
const PH_CHUNK = 15;
function photosList(days) {
  const lim = days ? new Date(Date.now() - days * 864e5).toISOString().slice(0, 10) : '';
  return pendingDrivePhotos0().filter((x) => !lim || x.date >= lim).sort((a, b) => (a.client + a.date).localeCompare(b.client + b.date));
}
function pendingDrivePhotos0() {
  const stops = new Map(T('stops').map((x) => [x.id, x])), routes = new Map(T('routes').map((x) => [x.id, x]));
  return T('photos').filter((ph) => ph.uri && ph.owner_type === 'STOP' && stops.has(ph.owner_id)).map((ph) => {
    const st = stops.get(ph.owner_id), pr = find('properties', st.property_id), r = routes.get(st.route_id);
    return { ph, client: pr ? clientName(pr.client_id) : 'Sin cliente', date: (r && r.date) || (ph.taken_at || todayISO()).slice(0, 10) };
  });
}
function photosSheet(days) {
  const L = photosList(days), n = Math.ceil(L.length / PH_CHUNK);
  openSheet('📷 Enviar fotos a Drive', `${muted('Elige el período. Se envían por la hoja de compartir en grupos de ' + PH_CHUNK + ' fotos: en cada grupo elige Drive (y la carpeta). Cada foto lleva el nombre del cliente y la fecha.')}
    <div class="btns mt-s">${[[1, 'Hoy'], [7, '7 días'], [30, '30 días'], [0, 'Todas']].map(([d, l]) => btn(l, 'photosOpen', { d }, 'sm ' + ((days || 0) === d ? '' : 'ghost'))).join('')}</div>
    <div class="mt-s"></div>${L.length ? muted(`${L.length} foto(s) → ${n} grupo(s)`) + Array.from({ length: n }, (_, i) => `<div class="mt-s"></div>${btn(`📤 Grupo ${i + 1} de ${n} (${Math.min(PH_CHUNK, L.length - i * PH_CHUNK)} fotos)`, 'photosSend', { d: days || 0, i })}`).join('') : empty('No hay fotos en ese período')}`);
}
async function photosSend(days, i) {
  const L = photosList(days).slice(i * PH_CHUNK, (i + 1) * PH_CHUNK), files = [];
  const safe = (t) => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '');
  for (let k = 0; k < L.length; k++) {
    const it = L[k], b = await (await fetch(it.ph.uri)).blob();
    files.push(new File([b], `${safe(it.client)}_${it.date}_${it.ph.kind === 'BEFORE' ? 'antes' : 'despues'}-${i * PH_CHUNK + k + 1}.jpg`, { type: b.type || 'image/jpeg' }));
  }
  if (!files.length) return;
  if (navigator.canShare && navigator.canShare({ files })) {
    try { await navigator.share({ files, title: 'Fotos Elite Pool' }); toast('Fotos enviadas'); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  files.forEach((f) => downloadBlob(f, f.name)); toast('Fotos guardadas en Descargas');
}

/* ---------- Calculadora de volumen: medidas, satélite (mapa) y cámara (AR) ---------- */
const PC0 = () => ({ shape: 'RECT', unit: 'ft', L: '', W: '', W2: '', d1: '', d2: '', area: 0 });
const pcProp = () => { const c = UI.pcCtx || {}; const w = c.id && find('waterBodies', c.id); return find('properties', w ? w.property_id : c.parent); };
function pcResultHtml() {
  const r = poolGallons(UI.pc);
  if (!r) return muted('Escribe las medidas y la profundidad para ver el volumen.');
  return `<div style="font-size:26px;font-weight:800;color:${COL.water}">${r.gal.toLocaleString('es-PR')} galones</div>${muted(`Superficie ≈ ${r.area_ft2.toLocaleString('es-PR')} pies² (${(r.area_ft2 / 10.7639).toFixed(1)} m²) · profundidad promedio ${r.avgD_ft} pies · ${(r.gal * 3.78541 / 1000).toFixed(1)} m³`)}`;
}
function pcSheet() {
  const c = UI.pc, u = c.unit, sh = c.shape;
  const num = (k, l, ph) => fld(l + ` (${u === 'm' ? 'm' : 'pies'})`, `<input data-pc="${k}" value="${esc(c[k])}" inputmode="decimal" placeholder="${ph || ''}">`);
  openSheet('📐 Volumen de la piscina', `
    <div class="chips">${POOL_SHAPES.map(([k, l]) => chip(l, sh === k, 'pcShape', { v: k })).join('')}</div>
    <div class="seg mt-s">${[['ft', 'Pies'], ['m', 'Metros']].map(([k, l]) => `<button type="button" class="${u === k ? 'on' : ''}" data-act="pcUnit" data-v="${k}">${l}</button>`).join('')}</div>
    ${sh === 'FREE' ? `<div class="mt-s">${muted(c.area ? `Área medida en el mapa: ${Math.round(c.area).toLocaleString('es-PR')} pies²` : 'Toca «Dibujar en el mapa» para medir el contorno.')}</div>` : `
      ${num('L', sh === 'ROUND' ? 'Diámetro' : 'Largo', sh === 'ROUND' ? '15' : '30')}
      ${sh === 'ROUND' ? '' : num('W', sh === 'KIDNEY' ? 'Ancho en un extremo' : 'Ancho', '15')}
      ${sh === 'KIDNEY' ? num('W2', 'Ancho en el otro extremo', '10') : ''}`}
    <div class="row2">${num('d1', 'Profundidad poca', '3.5')}${num('d2', 'Profundidad honda', '6')}</div>
    <div class="card" id="pc_res" style="margin-top:8px">${pcResultHtml()}</div>
    <div class="btns mt-s">${btn('🗺️ Dibujar en el mapa (satélite)', 'pcMap', {}, 'ghost')}${btn('📷 Medir con la cámara (AR)', 'pcAr', {}, 'ghost')}</div>
    <div class="mt-s"></div>${btn('✅ Usar estos galones', 'pcUse')}
    ${muted('Estimado: la forma real, los escalones y el fondo inclinado cambian el resultado. Para un número más exacto, mide con cinta o con la cámara.')}`);
}
/* mapa satélite (Esri World Imagery) con mira al centro */
const CM_Z = 19, ESRI = (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
function cmStats() {
  const m = UI.cmap; if (!m || m.pts.length < 3) return null;
  const r = m.pts[0], k = (156543.03392 / 2 ** 20) * Math.cos((r.lat * Math.PI) / 180);
  return polyStats(m.pts.map((p) => [(mercX(p.lng, 20) - mercX(r.lng, 20)) * k, (mercY(p.lat, 20) - mercY(r.lat, 20)) * k]));
}
function cmapSheet() {
  const m = UI.cmap;
  openSheet('🗺️ Medir en el mapa', `${muted('Mueve el mapa hasta que la mira (+) quede sobre una esquina o punto del borde de la piscina y toca «Punto aquí». Sigue el contorno. Necesita internet y que la piscina se vea desde arriba.')}
    <div id="cmap" style="position:relative;height:48vh;min-height:260px;overflow:hidden;border-radius:12px;background:#223;touch-action:none;margin-top:8px"><div class="ctiles" style="position:absolute;inset:0"></div><svg class="cpoly" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none"></svg><div style="position:absolute;left:50%;top:50%;width:26px;height:26px;margin:-13px 0 0 -13px;pointer-events:none;border:2px solid #fff;border-radius:50%;box-shadow:0 0 0 1px #000"></div><div style="position:absolute;left:50%;top:50%;width:2px;height:2px;margin:-1px;background:#f43;pointer-events:none"></div><div style="position:absolute;right:6px;bottom:4px;font-size:10px;color:#fff;text-shadow:0 0 3px #000;pointer-events:none">Imágenes © Esri</div></div>
    <div class="card" id="cm_res" style="margin-top:8px"></div>
    <div class="btns mt-s">${btn('＋ Punto aquí', 'cmAdd', {}, 'sm')}${btn('↩ Deshacer', 'cmUndo', {}, 'sm ghost')}${btn('🗑 Limpiar', 'cmClear', {}, 'sm ghost')}${btn('📍 Mi ubicación', 'cmGps', {}, 'sm ghost')}${btn('➖', 'cmZoom', { d: -1 }, 'sm ghost')}${btn('➕', 'cmZoom', { d: 1 }, 'sm ghost')}</div>
    <div class="mt-s"></div>${btn('✅ Usar estas medidas', 'cmUse')}`);
  initCmap();
}
function initCmap() {
  const el = document.getElementById('cmap'); if (!el) return;
  const m = UI.cmap, tiles = el.querySelector('.ctiles'), svg = el.querySelector('.cpoly'), res = document.getElementById('cm_res');
  const w = el.clientWidth, h = el.clientHeight;
  const draw = () => {
    const cx = mercX(m.lng, m.z), cy = mercY(m.lat, m.z), left = cx - w / 2, top = cy - h / 2, n = 2 ** m.z; let t = '';
    for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + h) / TILE); ty++) {
      if (ty < 0 || ty >= n) continue;
      for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + w) / TILE); tx++) t += `<img alt="" draggable="false" src="${ESRI(m.z, ((tx % n) + n) % n, ty)}" style="position:absolute;width:${TILE}px;height:${TILE}px;left:${Math.round(tx * TILE - left)}px;top:${Math.round(ty * TILE - top)}px">`;
    }
    tiles.innerHTML = t;
    const P = m.pts.map((p) => [mercX(p.lng, m.z) - left, mercY(p.lat, m.z) - top]);
    svg.innerHTML = (P.length > 1 ? `<polygon points="${P.map((q) => q.map((v) => v.toFixed(1)).join(',')).join(' ')}" fill="rgba(2,132,199,.25)" stroke="#22d3ee" stroke-width="2"/>` : '') + P.map((q, i) => `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="5" fill="#fff" stroke="#0284c7" stroke-width="2"/>${i === 0 ? '' : ''}`).join('');
    const st = cmStats();
    res.innerHTML = st ? `<b>≈ ${st.L_ft} × ${st.W_ft} pies</b> · área ${Math.round(st.area_ft2).toLocaleString('es-PR')} pies²` + muted(`${m.pts.length} puntos`) : muted(m.pts.length ? `${m.pts.length} punto(s). Necesitas al menos 3.` : 'Aún no hay puntos.');
  };
  UI.cmDraw = draw; draw();
  let drag = false, sx = 0, sy = 0, c0x = 0, c0y = 0;
  el.onpointerdown = (e) => { drag = true; sx = e.clientX; sy = e.clientY; c0x = mercX(m.lng, m.z); c0y = mercY(m.lat, m.z); try { el.setPointerCapture(e.pointerId); } catch (x) { /* nada */ } };
  el.onpointermove = (e) => { if (!drag) return; m.lng = unX(c0x - (e.clientX - sx), m.z); m.lat = unY(c0y - (e.clientY - sy), m.z); draw(); };
  el.onpointerup = el.onpointercancel = () => { drag = false; };
}
/* retorno de la medición con la cámara */
function pcRestore(L, W) {
  let st = null; try { st = JSON.parse(localStorage.getItem('ep_calc') || 'null'); } catch (e) { /* nada */ }
  if (!st) return false;
  UI.pc = { ...PC0(), ...st.calc, unit: 'm', L: String(L), W: String(W) }; if (UI.pc.shape === 'ROUND' || UI.pc.shape === 'FREE') UI.pc.shape = 'RECT';
  UI.pcCtx = st.ctx; UI.wbDraft = st.draft || null;
  try { localStorage.removeItem('ep_calc'); } catch (e) { /* nada */ }
  UI.tab = 'clients'; UI.view = null; render(); pcSheet(); return true;
}
function arBack(L, W) { if (+L > 0 && +W > 0 && !pcRestore(+L, +W)) toast('Medida recibida, pero no encontré la piscina. Vuelve a abrir la calculadora.'); }
/** Subida sin molestar: solo si hay sesión de Google activa; si no, queda para hacerla a mano. */
async function driveAuto() {
  if (!driveOn() || !S.settings.drive.auto || !navigator.onLine) return;
  let tried = ''; try { tried = localStorage.getItem('ep_drv_try') || ''; } catch (e) { /* nada */ }
  let ok = await driveUpload(false);
  if (!ok && /Sin sesión de Google/.test(UI.driveErr || '') && tried !== todayISO()) { UI.driveErr = ''; await driveUpload('auto'); return; } // renueva el permiso sin pantallas (una vez al día)
  if (ok) toast('☁️ Respaldo subido a Google Drive');
  if (ok && S.settings.drive.photos !== false) { const n = await driveUploadPhotos(false); if (n) toast(`📷 ${n} foto(s) subidas a Drive por cliente y fecha`); }
}
function driveCard() {
  const D = S.settings.drive;
  return `<h2>☁️ Respaldo en Google Drive</h2><div class="card">${muted('Sube tu respaldo (clientes, historial y facturas) a una carpeta «Elite Pool Respaldos» en tu Google Drive. La app solo puede ver esa carpeta.')}
    ${fld('ID de cliente de Google (se crea una sola vez; te guío)', `<input data-setv="drive.clientId" value="${esc(D.clientId)}" placeholder="xxxx.apps.googleusercontent.com" autocapitalize="off">`)}
    <div class="chk"><span class="t">Subir también las fotos, en carpetas por cliente y fecha</span><label class="sw"><input type="checkbox" data-set="drive.photos"${D.photos !== false ? ' checked' : ''}><i></i></label></div>
    ${D.photos !== false ? `${muted('Carpeta «Elite Pool Fotos» → cliente → fecha de la visita. Fotos pendientes de subir: ' + pendingDrivePhotos().length)}${D.photosLast ? muted('Última subida de fotos: ' + fmtDateTime(D.photosLast)) : ''}${pendingDrivePhotos().length && driveOn() ? btn('📷 Subir fotos ahora', 'drivePhotosNow', {}, 'sm ghost') : ''}` : ''}
    <div class="chk"><span class="t">Subir solo al terminar la ruta y una vez al día</span><label class="sw"><input type="checkbox" data-set="drive.auto"${D.auto ? ' checked' : ''}><i></i></label></div>
    <div class="mt-s" style="font-weight:700;color:${D.last ? COL.ok : COL.warn}">${D.last ? 'Última subida a Drive: ' + fmtDateTime(D.last) : 'Aún no has subido nada a Drive'}</div>
    ${UI.driveErr ? `<div class="mt-s" style="color:${COL.bad}">⚠️ ${esc(UI.driveErr)}</div>` : ''}
    ${muted('Dirección de retorno que debes registrar en Google (copia exacta): ' + esc(driveRedirect()))}
    <div class="mt-s"></div>${driveOn() ? btn(D.last ? '☁️ Subir respaldo ahora' : '🔗 Conectar Google Drive y subir', 'driveNow') : muted('Escribe tu ID de cliente para activar el botón.')}
    ${isApk() ? `${muted('Si al volver de Google la app no se abre sola, toca «Copiar código» en esa página y pégalo aquí:')}<div class="fld"><input id="drv_paste" placeholder="Pega aquí el código" autocomplete="off"></div>${btn('Usar código pegado', 'drivePaste', {}, 'sm ghost')}${muted('También puedes usar «Enviar / guardar en Drive» de abajo: elige Drive y listo.')}` : ''}</div>`;
}
async function autoSaveEnd() {
  try {
    await makeSnap(true);
    const N = window.EP_NATIVE; let where = '';
    if (N && N.saveFile) where = await N.saveFile(`respaldo-elite-pool-${todayISO()}.json`, await backupBlob().text());
    toast(where ? '✅ Ruta terminada: copia guardada en el teléfono' : '✅ Ruta terminada: copia interna guardada');
    setTimeout(driveAuto, 1500);
  } catch (e) { /* nada */ }
}
function routesTab() {
  const wk = addDays(routeDate(), -dow(routeDate()));
  autoRoutes(Array.from({ length: 7 }, (_, i) => addDays(wk, i)).concat([routeDate()]));
  const date = routeDate(), isToday = date === todayISO(), dn = DAYS[dow(date)];
  const route = curRoute(), stops = routeStops(route), done = stops.filter((s) => s.status === 'DONE').length;
  const title = isToday ? 'Ruta de hoy' : `Ruta del ${dn}`;
  const sub = `${dn} ${fmtDate(date)}${route ? ` · ${done} de ${stops.length} completadas` : ''}`;
  const right = UI.installEvt ? btn('📲 Instalar', 'install', {}, 'sm') : '';
  if (!route) {
    const sched = scheduledProps(date);
    return { title, sub, right, body: backupBanner() + (isToday ? carryHtml() : '') + weekStrip() + `<div class="card">${sched.length
      ? `<b>${sched.length} propiedad(es) programadas el ${dn}</b>${muted(esc(sched.map((p) => clientName(p.client_id) + ' — ' + p.address).join(' · ')))}<div class="mt"></div>${btn('Crear ruta del ' + dn, 'createRoute', { all: '0' })}`
      : empty(`No hay servicios programados el ${dn}. Las rutas se arman solas según los días de servicio de cada propiedad (pestaña Clientes).`)}${pausedNote(date)}<div class="mt-s"></div>${btn('Crear ruta con todas las propiedades activas', 'createRoute', { all: '1' }, 'ghost')}<div class="mt-s"></div>${btn('+ Añadir un cliente a este día (trabajo especial)', 'addToRouteSheet', {}, 'ghost')}</div>` };
  }
  const pending = stops.filter((s) => s.status !== 'DONE').map((s) => find('properties', s.property_id)).filter(Boolean);
  const url = routeUrl(pending);
  const inRoute = new Set(stops.map((s) => s.property_id));
  const missing = scheduledProps(date).filter((p) => !inRoute.has(p.id));
  let h = backupBanner() + (isToday ? carryHtml() : '') + weekStrip() + `<div class="progress"><i style="width:${stops.length ? (done / stops.length) * 100 : 0}%"></i></div>${mapHtml(stops)}`;
  h += `<div class="btns" style="margin:0 0 12px">${btn('↕ Optimizar ruta', 'optimize', {}, 'sm ghost')}${url ? `<a class="btn sm ghost" href="${esc(url)}" target="_blank" rel="noopener">🗺 Abrir en Mapas</a>` : ''}${btn('📲 Enviarme la ruta', 'sendRouteWa', {}, 'sm ghost')}${stops.some((s) => s.status === 'PENDING') ? btn('↪ Pasar pendientes a otro día', 'moveSheet', { ids: stops.filter((s) => s.status === 'PENDING').map((s) => s.id).join(',') }, 'sm ghost') : ''}</div>`;
  h += pausedNote(date) ? `<div class="mb">${pausedNote(date)}</div>` : '';
  if (missing.length) h += `<div class="mb">${btn(`+ Añadir ${missing.length} propiedad(es) programadas que faltan`, 'addMissing', {}, 'ghost')}</div>`;
  h += '<div class="cols">' + stops.map((s) => {
    const p = find('properties', s.property_id), c = p && find('clients', p.client_id);
    if (!p || !c) return '';
    const actions = s.status === 'PENDING' ? `<div class="btns">${btn('▶ Iniciar parada', 'startStop', { id: s.id })}${btn('💬 En camino', 'otw', { id: s.id }, 'ghost')}${btn('↪ Otro día', 'moveSheet', { ids: s.id }, 'ghost')}</div>`
      : s.status === 'IN_PROGRESS' ? `<div class="btns">${btn('Abrir', 'openStop', { id: s.id }, 'ghost')}${btn('✓ Completar', 'completeStop', { id: s.id, send: '0' }, 'ok')}</div>`
      : `<div class="btns">${btn('📤 Enviar informe', 'sendStop', { id: s.id }, 'sm ghost')}${btn('↩ Reabrir', 'reopenStop', { id: s.id }, 'sm ghost')}</div>`;
    return `<div class="card bar tap" style="border-left-color:${ST_COLOR[s.status]}" data-act="openStop" data-id="${s.id}">
      <div class="row"><div class="dot" style="position:static;margin:0;background:${ST_COLOR[s.status]}">${s.order_index + 1}</div>
      <div class="grow"><b>${esc(c.name)}</b>${muted(esc(p.address + ', ' + p.municipality))}${muted('Días: ' + esc(propDaysText(p)))}${(dateEntry(p, routeDate()) || {}).t ? `<div class="stamp" style="font-weight:700;color:${COL.water}">🕒 Servicio a las ${fmtHM(dateEntry(p, routeDate()).t)}</div>` : ''}</div>${badge(ST_LABEL[s.status], ST_COLOR[s.status])}</div>
      ${s.check_in_time ? muted(`Entrada ${fmtTime(s.check_in_time)}${s.check_out_time ? ' · Salida ' + fmtTime(s.check_out_time) : ''}`, 'mt-s') : ''}
      <div class="mt">${actions}</div></div>`;
  }).join('') + '</div>';
  h += `<div class="mt" style="text-align:center">${btn('+ Añadir otro cliente a este día', 'addToRouteSheet', {}, 'sm ghost')}</div>`;
  return { title, sub, right, body: h };
}

/* --- lecturas (compartido con pestaña Químicos) --- */
const draftOf = (key, r) => (UI.drafts[key] ||= Object.fromEntries(PARAMS.map((p) => [p.key, r && r[p.key] != null ? String(r[p.key]) : ''])));
const numOf = (s) => (s === '' || s == null ? null : toNum(s));
const numTargets = () => Object.fromEntries(Object.keys(DEFAULT_TARGETS).map((k) => [k, toNum(S.settings.targets[k])]).filter(([, v]) => v != null));
function chemOpts(wbId) {
  const w = wbId && find('waterBodies', wbId), p = w && find('properties', w.property_id);
  return { prefs: chemPrefs(S.settings.chem, p && p.chem), targets: numTargets() };
}
function doseHtml(doses, applyBtn) {
  return doses.map((d, i) => `<div class="it"><div class="grow"><b>${esc(d.chemical_name)}</b>${d.amount == null ? '' : `<div class="amt">${d.amount} ${d.unit}</div>`}${muted(esc(d.reason))}</div>${d.amount == null ? '' : applyBtn(d, i)}</div>`).join('');
}
function sugHtml(key, gal, vals, ctx, wbId) {
  const nums = Object.fromEntries(PARAMS.map((p) => [p.key, numOf(vals[p.key])]));
  const doses = suggestDoses(nums, gal, chemOpts(wbId || (ctx && ctx.wb)));
  if (!doses.length) return '';
  const applied = ctx ? T('dosages').filter((d) => d.stop_id === ctx.stop && d.water_body_id === ctx.wb).map((d) => d.chemical_name) : [];
  return `<div class="card dose"><b>Dosis sugerida (${gal.toLocaleString('es-PR')} gal)</b>${doseHtml(doses, (d, i) => (ctx ? btn(applied.includes(d.chemical_name) ? '✓ Aplicado' : 'Aplicar', 'applyDose', { key, i, stop: ctx.stop, wb: ctx.wb }, 'sm ' + (applied.includes(d.chemical_name) ? 'ok' : 'ghost')) : ''))}
    ${muted('Estimado de campo: verifica la etiqueta del producto, aplica en dosis divididas si el ajuste es grande y vuelve a medir.', 'mt-s')}</div>`;
}
function readingForm(key, gal, vals, ctx, saveAct, saveData, saveLabel, wbId) {
  const fields = PARAMS.map((p) => {
    const lv = classify(p.key, numOf(vals[p.key]));
    return `<div class="fld"><label>${esc(p.label)}${p.unit ? ` (${p.unit})` : ''}</label><input id="rf_${key}_${p.key}" data-rf="${key}" data-p="${p.key}" inputmode="decimal" value="${esc(vals[p.key])}" placeholder="${p.ok[0]}–${p.ok[1]}" class="${lv ? 'lv-' + lv : ''}"><div class="lvl ${lv || ''}" id="lv_${key}_${p.key}">${lv ? '● ' + LEVEL_LABEL[lv] : ''}</div></div>`;
  }).join('');
  return `<div class="g2">${fields}</div><div id="sg_${key}" data-gal="${gal}" data-wbp="${wbId || (ctx && ctx.wb) || ''}"${ctx ? ` data-stop="${ctx.stop}" data-wb="${ctx.wb}"` : ''}>${sugHtml(key, gal, vals, ctx, wbId)}</div>${btn(saveLabel, saveAct, saveData)}`;
}

/** Problemas que se repiten en las últimas visitas completadas de la misma propiedad. */
function repeatIssues(stop, prop) {
  const prev = T('stops').filter((x) => x.property_id === prop.id && x.id !== stop.id && x.status === 'DONE').sort((a, b) => (b.completed_at || '').localeCompare(a.completed_at || '')).slice(0, 3);
  const cur = (stop.issues || []).map((i) => i.type), all = [...prev, ...(stop.status === 'DONE' ? [] : [stop])];
  const types = new Set(all.flatMap((x) => (x.issues || []).map((i) => i.type)));
  return [...types].map((type) => ({ type, n: all.filter((x) => (x.issues || []).some((i) => i.type === type)).length, of: all.length })).filter((r) => r.n >= 2 && (cur.includes(r.type) || stop.status !== 'DONE'));
}
function stopView(id) {
  const stop = find('stops', id), prop = stop && find('properties', stop.property_id), client = prop && find('clients', prop.client_id);
  if (!stop || !prop || !client) return { title: '—', body: empty('Parada no encontrada.') };
  const wbs = T('waterBodies').filter((w) => w.property_id === prop.id), locked = stop.status === 'DONE';
  let h = `<div class="card"><div class="row between"><b>${esc(client.name)}</b>${badge(ST_LABEL[stop.status], ST_COLOR[stop.status])}</div>
    <div class="mt-s"><a href="${esc(navUrl(prop))}" target="_blank" rel="noopener">📍 ${esc(prop.address)}, ${esc(prop.municipality)}</a></div>
    ${client.phone ? `<div class="mt-s"><a href="tel:${digits(client.phone)}">📞 ${esc(client.phone)}</a></div>` : ''}
    ${muted(`Check-in: ${fmtTime(stop.check_in_time)} · Check-out: ${fmtTime(stop.check_out_time)}`, 'mt-s')}</div>
    ${stop.status === 'PENDING' ? `<div class="card"><div class="btns">${btn('↪ Pasar a otro día', 'moveSheet', { ids: stop.id }, 'ghost')}${btn('Quitar de esta ruta', 'dropStops', { ids: stop.id, back: '1' }, 'sm ghost')}</div></div>` : ''}
    ${prop.photo && prop.photo.uri ? `<div class="card"><b>Foto de referencia</b><img class="refimg mt-s" src="${prop.photo.uri}" alt="Foto de la propiedad" data-act="viewRef" data-id="${prop.id}"></div>` : `<div class="card"><b>Foto de referencia</b>${muted('Aún no hay foto del frente.')}<div class="btns"><label class="btn sm">📷 Tomar foto del frente<input type="file" accept="image/*" capture="environment" hidden data-ref="${prop.id}"></label></div></div>`}
    <div class="card note"><b>Notas de acceso</b><div>🔑 Portón: ${esc(prop.gate_code || 'sin código')}</div><div>${esc(prop.access_notes || 'Sin notas.')}</div>${client.notes ? muted('Cliente: ' + esc(client.notes), 'mt-s') : ''}</div>`;
  const poolStop = isPoolClient(client);
  if (poolStop) { const rep = repeatIssues(stop, prop); if (rep.length) h += `<div class="card" style="border-color:${COL.bad};background:#fef2f2"><b>⚠️ Problema repetido</b>${rep.map((r) => `<div>${esc(r.type)} — ${r.n} de las últimas ${r.of} visitas</div>`).join('')}${muted('Considera una solución de fondo y avisa al cliente.')}</div>`; }
  if (poolStop) h += '<h2>Cuerpos de agua en esta parada</h2><div class="chips">' + wbs.map((w) => chip(`${w.name} · ${w.gallons.toLocaleString('es-PR')} gal`, stop.active_water_body_ids.includes(w.id), locked ? 'noop' : 'toggleWb', { stop: stop.id, wb: w.id })).join('') + '</div>';
  (poolStop ? wbs : []).filter((w) => stop.active_water_body_ids.includes(w.id)).forEach((w) => {
    const r = T('readings').find((x) => x.stop_id === stop.id && x.water_body_id === w.id);
    const key = `${stop.id}_${w.id}`;
    h += `<h2>🧪 ${esc(w.name)}</h2>` + readingForm(key, w.gallons, draftOf(key, r), { stop: stop.id, wb: w.id }, 'saveStopReading', { stop: stop.id, wb: w.id, key }, 'Guardar lecturas');
    const pv = stop.phos && stop.phos[w.id], pl = phosLevel(pv), plT = { ok: 'Normal', warn: 'Elevado', bad: 'Alto: riesgo de algas' }[pl];
    h += `<div class="card"><b>🧫 Prueba de fosfato</b>${fld('Fosfatos (ppb) — déjalo vacío si no se hizo la prueba', `<input data-phos="${stop.id}" data-wb="${w.id}" inputmode="decimal" value="${pv != null ? esc(pv) : ''}" placeholder="0–100 normal">`)}${pl ? `<div style="color:${pl === 'ok' ? COL.ok : pl === 'warn' ? COL.warn : COL.bad};font-weight:700">● ${plT}</div>` : ''}${pl && pl !== 'ok' ? `<div class="mt-s">${btn('Proponer removedor de fosfato al cliente', 'propSheet', { stop: stop.id, name: 'Removedor de fosfato' }, 'sm ghost')}</div>` : ''}</div>`;
  });
  if (poolStop) {
    const iss = stop.issues || [];
    h += `<h2>⚠️ Problemas encontrados</h2><div class="card">${iss.length ? iss.map((i) => `<div class="mb"><div class="row between"><b>${esc(i.type)}</b>${btn('Quitar', 'delIssue', { stop: stop.id, id: i.id }, 'sm ghost')}</div>${i.causes && i.causes.length ? muted('Causa: ' + esc(i.causes.join(', '))) : ''}${i.actions && i.actions.length ? muted('Acción: ' + esc(i.actions.join(', '))) : ''}${i.note ? muted(esc(i.note)) : ''}</div>`).join('') : muted('Sin problemas registrados.')}<div class="mt-s">${btn('+ Registrar problema', 'issueSheet', { stop: stop.id }, 'sm ghost')}</div></div>`;
  }
  h += '<h2>Lista de verificación</h2>' + checklistHtml(stop, 'stop');
  h += '<h2>Fotos Antes / Después</h2>' + photoStrip('STOP', stop.id);
  h += `<h2>Observaciones para el cliente</h2><div class="card"><textarea id="note_${stop.id}" data-note="${stop.id}" style="width:100%;min-height:84px;padding:10px 14px;border:1.5px solid var(--border);border-radius:12px" placeholder="Ej. Se limpió la canasta de la bomba. Se recomienda…">${esc(stop.client_note || '')}</textarea>${muted('Aparece en el informe PDF y en el texto enviado.', 'mt-s')}</div>`;
  const allParts = T('shoppingItems').filter((i) => i.stop_id === stop.id), parts = allParts.filter((i) => !i.approval), props = allParts.filter((i) => i.approval);
  h += `<h2>Piezas requeridas</h2><div class="card">${parts.map((p) => `<div>• ${esc(p.item_name)} ${muted('(' + SHOP_LABEL[p.status] + ')')}</div>`).join('')}
    <div class="fld mt-s">${input('part_name', '', 'placeholder="Ej. O-ring de la tapa de la bomba"')}</div>${btn('+ Requerir pieza', 'addPart', { stop: stop.id }, 'sm ghost')}</div>`;
  h += `<h2>🧴 Productos para aprobación del cliente</h2><div class="card">${props.length ? props.map((i) => { const ap = i.approval, colr = ap === 'APPROVED' ? COL.ok : ap === 'REJECTED' ? COL.bad : COL.warn; return `<div class="mb"><div class="row between"><b>${esc(i.item_name)}</b><b>${money(i.price)}</b></div><div style="color:${colr};font-weight:700">● ${APPROVAL_TXT[ap]}</div>${ap === 'PENDING' ? `<div class="btns mt-s">${btn('📲 Enviar al cliente', 'sendProp', { id: i.id }, 'sm')}${btn('✅ Aprobó', 'setApproval', { id: i.id, v: 'APPROVED' }, 'sm ok')}${btn('✖ Rechazó', 'setApproval', { id: i.id, v: 'REJECTED' }, 'sm ghost')}</div>` : ''}${ap === 'APPROVED' && i.status !== 'INSTALLED' && i.status !== 'INVOICED' ? muted('Cuando lo apliques, márcalo instalado en Compras para que se cobre en la factura.') : ''}<div class="mt-s">${btn('Quitar', 'delItem', { id: i.id }, 'sm ghost')}</div></div>`; }).join('') : muted('Para fosfato, herbicida, alguicida u otro producto que necesite el visto bueno del cliente.')}<div class="mt-s">${btn('+ Proponer producto', 'propSheet', { stop: stop.id }, 'sm ghost')}</div></div>`;
  const footer = stop.status === 'PENDING' ? btn('▶ Iniciar parada (Check-In GPS)', 'startStop', { id: stop.id })
    : stop.status === 'IN_PROGRESS' ? btn('✓ Completar y enviar (1 toque)', 'completeStop', { id: stop.id, send: '1' }, 'ok') + btn('Completar sin enviar', 'completeStop', { id: stop.id, send: '0' }, 'ghost')
    : btn('📤 Enviar informe al cliente', 'sendStop', { id: stop.id }) + btn('↩ Reabrir servicio (corregir)', 'reopenStop', { id: stop.id }, 'ghost');
  return { title: client.name, body: h, footer };
}

/** Checklist con grupos (un interruptor marca todo el grupo), preguntas con motivo y botón para añadir más tareas. */
function checklistHtml(row, kind) {
  const sw = (c) => `<label class="sw"><input type="checkbox" data-chk="${kind}" data-owner="${row.id}" data-id="${c.id}"${c.done ? ' checked' : ''}><i></i></label>`;
  const item = (c) => `<div class="chk"><span class="t ${c.done ? 'done' : ''}">${esc(c.label)}${c.ask ? muted('¿Se hizo? Márcalo y elige el motivo.') : ''}</span>${sw(c)}</div>${c.ask && c.done ? `<div class="chips mb">${SUPER_REASONS.map((r) => chip(r, c.reason === r, 'chkReason', { kind, owner: row.id, id: c.id, v: r })).join('')}</div>` : ''}`;
  const order = [], map = {};
  row.checklist.forEach((c) => { const g = c.group || ''; if (!(g in map)) { map[g] = []; order.push(g); } map[g].push(c); });
  const body = order.map((g) => {
    const list = map[g], all = list.every((c) => c.done);
    const head = g && list.length > 1 ? `<div class="chk" style="background:var(--bg2,#f1f5f9);border-radius:8px;padding:4px 8px"><b>${esc(g)} <span class="muted">${list.filter((c) => c.done).length}/${list.length}</span></b><label class="sw"><input type="checkbox" data-chkgroup="${kind}" data-owner="${row.id}" data-g="${esc(g)}"${all ? ' checked' : ''}><i></i></label></div>` : '';
    return head + list.map(item).join('');
  }).join('');
  return `<div class="card">${body || muted('Sin tareas todavía.')}<div class="mt-s">${btn('+ Agregar tareas', 'taskSheet', { kind, owner: row.id }, 'sm ghost')}</div></div>`;
}
function taskLibCard() {
  const lib = S.settings.taskLib;
  return `<h2>✅ Tareas y grupos</h2>${muted('Crea grupos de tareas (ej. «Mantenimiento regular», «Lavado a presión»). En la parada, marcar el grupo marca todas sus tareas. Una tarea por línea; si empieza con ? se pregunta «¿se hizo?» y el motivo (ej. ?Supercloración). Los grupos con «incluir en cada parada» se añaden solos a las rutas nuevas; los demás los agregas con «+ Agregar tareas» en una parada u orden.')}
  ${lib.map((g, i) => `<div class="card mt-s">${fld('Nombre del grupo', `<input data-setv="taskLib.${i}.name" value="${esc(g.name)}">`)}${fld('Tareas (una por línea)', `<textarea data-tasks="${i}" rows="6">${esc(g.tasks.join('\n'))}</textarea>`)}<div class="chk"><span class="t">Incluir en cada parada nueva</span><label class="sw"><input type="checkbox" data-set="taskLib.${i}.auto"${g.auto ? ' checked' : ''}><i></i></label></div>${btn('Eliminar grupo', 'delTaskGroup', { i }, 'sm ghost')}</div>`).join('')}
  <div class="mt">${btn('+ Nuevo grupo de tareas', 'addTaskGroup', {}, 'ghost')}</div>${muted('Los cambios aplican a las paradas que se creen desde ahora; las paradas ya creadas conservan sus tareas.')}`;
}
function photoStrip(ownerType, ownerId) {
  const photos = T('photos').filter((p) => p.owner_type === ownerType && p.owner_id === ownerId);
  const inp = (kind, cam) => `<input type="file" accept="image/*"${cam ? ' capture="environment"' : ' multiple'} hidden data-photo="${kind}" data-owner="${ownerType}" data-id="${ownerId}">`;
  const group = (kind, title) => {
    const list = photos.filter((p) => p.kind === kind);
    return `<div class="card"><div class="row between"><b>${title} (${list.length})</b></div>
      <div class="btns mt-s"><label class="btn sm ghost">📷 Tomar foto${inp(kind, true)}</label><label class="btn sm ghost">🖼 Elegir varias${inp(kind, false)}</label></div>
      ${list.length ? `<div class="photos mt-s">${list.map((p) => `<div><img src="${p.uri}" alt="${p.kind}"><button class="btn sm ghost mt-s" data-act="delPhoto" data-id="${p.id}">Eliminar</button></div>`).join('')}</div>` : ''}</div>`;
  };
  return `${photos.length ? '' : muted('Puedes añadir todas las fotos que quieras. El sello de fecha, hora y GPS se imprime dentro de la foto.')}${group('BEFORE', 'Antes')}${group('AFTER', 'Después')}`;
}

/* =====================================================================
   2. CLIENTES
   ===================================================================== */
function clientsTab() {
  const q = UI.q.toLowerCase();
  const list = T('clients').filter((c) => (UI.clientFilter === 'ALL' || c.status === UI.clientFilter) && c.name.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
  let h = `<div class="fld">${input('cl_q', UI.q, 'placeholder="Buscar cliente…" autocomplete="off"')}</div><div class="chips">
    ${chip('Activos', UI.clientFilter === 'ACTIVE', 'setClientFilter', { v: 'ACTIVE' })}${chip('Archivados', UI.clientFilter === 'ARCHIVED', 'setClientFilter', { v: 'ARCHIVED' })}${chip('Todos', UI.clientFilter === 'ALL', 'setClientFilter', { v: 'ALL' })}</div>`;
  h += list.length ? '<div class="cols">' + list.map((c) => {
    const props = T('properties').filter((p) => p.client_id === c.id);
    const wbc = T('waterBodies').filter((w) => props.some((p) => p.id === w.property_id)).length;
    return `<div class="card tap" data-act="openClient" data-id="${c.id}"><div class="row between"><b>${esc(c.name)}</b>${badge(c.status === 'ACTIVE' ? 'Activo' : 'Archivado', c.status === 'ACTIVE' ? COL.ok : COL.pending)}</div>
      ${muted(esc(props.map((p) => p.municipality).filter(Boolean).join(', ') || 'Sin propiedad') + ` · ${wbc} cuerpo(s) de agua · ${feeLabel(c)}`, 'mt-s')}${muted('Envío: ' + esc(prefText(c)))}${muted('Días de servicio: ' + esc(clientDaysText(c)))}</div>`;
  }).join('') + '</div>' : empty(T('clients').length ? 'No hay clientes en esta vista.' : 'Aún no tienes clientes. Toca «+ Nuevo» para agregar el primero (puedes usar el GPS estando frente a la casa).');
  return { title: 'Clientes', sub: `${activeClients().length} activos`, right: btn('+ Nuevo', 'newClient', {}, 'sm'), body: h };
}

function refBlock(p) {
  const inp = (cap, label, cls) => `<label class="btn sm ${cls}">${label}<input type="file" accept="image/*" ${cap ? 'capture="environment"' : ''} hidden data-ref="${p.id}"></label>`;
  if (p.photo && p.photo.uri) return `<div class="mt-s"><img class="refimg" src="${p.photo.uri}" alt="Foto de la propiedad" data-act="viewRef" data-id="${p.id}"></div><div class="btns">${inp(true, '📷 Nueva foto', 'ghost')}${inp(false, '🖼 Galería', 'ghost')}${btn('Quitar foto', 'delRef', { id: p.id }, 'sm danger')}</div>`;
  return `<div class="mt-s">${muted('Sin foto de referencia del frente.')}</div><div class="btns">${inp(true, '📷 Foto del frente', '')}${inp(false, '🖼 Galería', 'ghost')}</div>`;
}
function clientView(id) {
  const c = find('clients', id);
  if (!c) return { title: '—', body: empty('Cliente no encontrado.') };
  let h = `<div class="card"><div>📞 ${esc(c.phone || '—')}</div><div>✉️ ${esc(c.email || '—')}</div><div>💵 ${feeLabel(c)}</div>${pauseActive(c.pause) ? `<div class="mt-s"><b style="color:${COL.warn}">${esc(pauseLabel(c.pause))}</b></div>` : ''}<div class="mt-s">${btn(pauseActive(c.pause) ? '⏸ Editar pausa del cliente' : '⏸ Pausar servicio', 'pauseSheet', { t: 'c', id: c.id }, 'sm ghost')}</div><div class="mt-s">${seg(c.fee_type || 'MONTHLY', [['MONTHLY', 'Cobro mensual'], ['PER_SERVICE', 'Por servicio']], 'setPref', { id: c.id, f: 'fee_type' })}</div>${c.notes ? muted(esc(c.notes), 'mt-s') : ''}${c.tags.length ? muted('Etiquetas: ' + esc(c.tags.join(', ')), 'mt-s') : ''}</div>
    ${pendingCard(c)}
    <div class="mb">${btn('📄 Estado de cuenta (PDF / WhatsApp)', 'statementSheet', { id: c.id }, 'ghost')}</div>
    ${photosCard(c)}
    ${payCard(c)}
    <h2>Informe al cliente</h2><div class="card"><div class="chk"><span class="t">Mostrar hora de llegada y salida en el informe</span><label class="sw"><input type="checkbox" data-cflag="hide_times" data-id="${c.id}"${c.hide_times ? '' : ' checked'}><i></i></label></div>${muted('Las horas siempre quedan guardadas en tu registro; esto solo decide si salen en el PDF y el texto que le envías a este cliente.')}</div>
    <h2>Preferencias de envío guardadas</h2><div class="card">${muted('Canal predeterminado')}${seg(c.dispatch_channel_pref, CHANNELS, 'setPref', { id: c.id, f: 'dispatch_channel_pref' })}
    <div class="mt">${muted('Formato predeterminado')}</div>${seg(c.dispatch_format_pref, FORMATS, 'setPref', { id: c.id, f: 'dispatch_format_pref' })}
    ${muted('Se guarda al instante. Los informes y facturas se envían con estas opciones en 1 solo toque.', 'mt')}</div>
    <div class="row between"><h2>Propiedades</h2>${btn('+ Propiedad', 'newProp', { c: c.id }, 'sm ghost')}</div>`;
  T('properties').filter((p) => p.client_id === c.id).forEach((p) => {
    h += `<div class="card"><b>${esc(p.address)}</b>${muted(esc(p.municipality) + ' · Portón: ' + esc(p.gate_code || 'sin código'))}${muted('💵 ' + propFeeLabel(p, c))}${muted('🧪 ' + SANITIZERS[chemPrefs(S.settings.chem, p.chem).sanitizer].name)}${p.access_notes ? muted(esc(p.access_notes)) : ''}
      <div class="mt-s"><b style="font-size:13px">Días de servicio de esta propiedad</b><div class="chips mt-s">${DAYS.map((n, i) => chip(DAYS_S[i], (p.service_days || []).includes(i), 'togglePropDay', { id: p.id, d: i })).join('')}</div></div>
      <div class="mt-s"><b style="font-size:13px">Frecuencia</b><select data-freq="${p.id}" class="mt-s">${FREQS.map(([k, l]) => `<option value="${k}"${(p.freq || 'W1') === k ? ' selected' : ''}>${l}</option>`).join('')}</select>
        ${(p.freq || '')[0] === 'N' ? `<div class="fld mt-s"><label>Primera semana de servicio (cualquier día de esa semana)</label><input type="date" data-freqfrom="${p.id}" value="${esc(p.freq_from || '')}"></div>` : ''}
        ${p.freq === 'MW' ? `<div class="chips mt-s">${[[1, '1.ª'], [2, '2.ª'], [3, '3.ª'], [4, '4.ª'], [5, 'Última']].map(([n, l]) => chip(l, (p.freq_weeks || [1]).includes(n), 'toggleFreqWeek', { id: p.id, w: n })).join('')}</div>${muted('Elige las semanas del mes en que toca. Ej.: 1.ª y 3.ª = quincenal; solo 1.ª = mensual. Se usan los días de la semana marcados arriba.')}` : ''}</div>
      <div class="mt-s">${btn('📅 Airbnb / fechas específicas' + ((p.dates || []).length ? ` (${(p.dates || []).length})` : ''), 'openCal', { id: p.id }, 'sm ghost')}${(p.dates || []).filter((x) => x.d >= todayISO()).length ? muted('Próximas: ' + esc((p.dates || []).filter((x) => x.d >= todayISO()).slice(0, 4).map((x) => fmtDate(x.d).replace(/ \d{4}$/, '') + (x.t ? ' ' + fmtHM(x.t) : '')).join(' · ')) + ((p.dates || []).filter((x) => x.d >= todayISO()).length > 4 ? ' …' : ''), 'mt-s') : ''}</div>
      ${pauseActive(p.pause) ? `<div class="mt-s"><b style="color:${COL.warn}">${esc(pauseLabel(p.pause))}</b></div>` : ''}
      <div class="mt-s">${btn(pauseActive(p.pause) ? '⏸ Editar pausa' : '⏸ Pausar', 'pauseSheet', { t: 'p', id: p.id }, 'sm ghost')}</div>
      ${tierHint(p, c)}
      ${refBlock(p)}
      <div class="btns">${btn('🧪 Productos', 'propChem', { id: p.id }, 'sm ghost')}${btn('Editar', 'editProp', { id: p.id, c: c.id }, 'sm ghost')}${btn('🗑', 'delProp', { id: p.id }, 'sm ghost')}${btn('+ Cuerpo de agua', 'newWb', { p: p.id }, 'sm')}</div>`;
    T('waterBodies').filter((w) => w.property_id === p.id).forEach((w) => {
      h += `<div class="mt" style="padding-left:12px;border-left:3px solid ${COL.water}"><b>💧 ${esc(w.name)}</b> ${muted('· ' + w.gallons.toLocaleString('es-PR') + ' gal')}
        ${T('equipment').filter((e) => e.water_body_id === w.id).map((e) => `<div data-act="editEquip" data-id="${e.id}" style="padding:4px 0">⚙️ ${esc(e.category)}: ${esc(e.brand)} ${esc(e.model)} <b style="color:${e.status === 'OK' ? COL.ok : e.status === 'Atención' ? COL.warn : COL.bad}">[${esc(e.status)}]</b> <a data-act="delEquip" data-id="${e.id}" style="color:${COL.bad};margin-left:6px">eliminar</a></div>`).join('')}
        <div class="btns">${btn('Editar', 'editWb', { id: w.id, p: p.id }, 'sm ghost')}${btn('🗑', 'delWb', { id: w.id }, 'sm ghost')}${btn('+ Equipo', 'newEquip', { w: w.id }, 'sm ghost')}</div></div>`;
    });
    h += '</div>';
  });
  h += `<h2>Acciones</h2>${btn('✏️ Editar cliente', 'editClient', { id: c.id }, 'ghost')}<div class="mt-s"></div>
    ${btn(c.status === 'ACTIVE' ? '📦 Archivar / desactivar (conserva historial)' : '♻️ Reactivar cliente', 'toggleArchive', { id: c.id }, 'dark')}<div class="mt-s"></div>${btn('🗑 Eliminar cliente', 'delClient', { id: c.id }, 'danger')}`;
  return { title: c.name, body: h };
}

/* formularios genéricos (hoja inferior) */
const CLIENT_F = [
  { k: 'name', l: 'Nombre', req: 1 }, { k: 'phone', l: 'Teléfono (WhatsApp)', t: 'tel', ph: '787-555-0100' }, { k: 'email', l: 'Email', t: 'email' },
  { k: 'fee_type', l: 'Tipo de cobro', t: 'choice', o: [['MONTHLY', 'Mensual'], ['PER_SERVICE', 'Por servicio'], ['JOBS', 'Solo trabajos (lavado a presión, pintura, etc.; sin ruta)']] }, { k: 'service_name', l: 'Servicio que se le hace (déjalo vacío si es piscina)', ph: 'Ej.: Lavado a presión' }, { k: 'monthly_fee', l: 'Monto ($): por mes o por cada visita (déjalo en 0 si es solo trabajos)', t: 'number' }, { k: 'bill_split', l: 'Si tiene varias propiedades: facturar', t: 'choice', o: [['ALL', 'Todo en una factura'], ['PROP', 'Una factura por propiedad']] }, { k: 'billing', l: 'Si cobras por servicio: cuándo facturar', t: 'choice', o: [['EOM', 'Acumulado (a fin de mes)'], ['EACH', 'Cada servicio, el mismo día']] }, { k: 'tags', l: 'Etiquetas (separadas por coma)', ph: 'Caguas, Residencial' },
  { k: 'channel', l: 'Canal de envío predeterminado', t: 'choice', o: CHANNELS }, { k: 'format', l: 'Formato de envío predeterminado', t: 'choice', o: FORMATS }, { k: 'notes', l: 'Notas', t: 'area' },
];
const PROP_F = [
  { k: 'address', l: 'Dirección', req: 1 }, { k: 'municipality', l: 'Municipio / zona', ph: 'Caguas, San Juan, Guaynabo, Dorado, Montehiedra…' }, { k: 'gate_code', l: 'Código de portón' }, { k: 'service_days', l: 'Días de servicio de esta propiedad (puedes marcar varios)', t: 'days' }, { k: 'fee', l: 'Precio de ESTA propiedad ($) — déjalo vacío para usar el precio del cliente', t: 'number', ph: 'Ej. 85' }, 
  { k: 'access_notes', l: 'Notas de acceso (mascotas, cuarto de bombas)', t: 'area' }, { k: 'gps', t: 'gps' }, { k: 'lat', l: 'Latitud', t: 'number', ph: '18.2341' }, { k: 'lng', l: 'Longitud', t: 'number', ph: '-66.0485' },
];
const NEWCLIENT_PROP_F = [{ k: 'address', l: 'Dirección de la propiedad (opcional)' }, { k: 'municipality', l: 'Municipio / zona', ph: 'Caguas, San Juan, Guaynabo, Dorado…' }, { k: 'gate_code', l: 'Código de portón' }, { k: 'service_days', l: 'Días de servicio de esta propiedad', t: 'days' }, { k: 'fee', l: 'Precio de ESTA propiedad ($) — déjalo vacío para usar el precio del cliente', t: 'number', ph: 'Ej. 85' }, { k: 'gps', t: 'gps' }, { k: 'lat', l: 'Latitud', t: 'number' }, { k: 'lng', l: 'Longitud', t: 'number' }];
const WB_F = [{ k: 'name', l: 'Nombre', req: 1, ph: 'Piscina Principal, Jacuzzi, Espejo de Agua' }, { k: 'type', l: 'Tipo', t: 'choice', o: [['Pool', 'Piscina'], ['Jacuzzi', 'Jacuzzi'], ['Commercial', 'Comercial']] }, { k: 'gallons', l: 'Volumen (galones)', t: 'number', req: 1 }, { k: '_calc', t: 'calc' }];
const EQ_F = [{ k: 'category', l: 'Categoría', req: 1, ph: 'Bomba, Filtro, Calentador, Clorador salino, Automatización' }, { k: 'brand', l: 'Marca' }, { k: 'model', l: 'Modelo' }, { k: 'serial_number', l: 'Serial' }, { k: 'status', l: 'Estado', t: 'choice', o: [['OK', 'OK'], ['Atención', 'Atención'], ['Averiado', 'Averiado']] }];

function formFieldHtml(f, val) {
  if (f.t === 'gps') return `<div class="fld"><button type="button" class="btn dark" data-act="useGps">📍 Usar mi ubicación actual</button><div class="muted mt-s" id="gps_msg">Párate frente a la casa y toca el botón: guarda las coordenadas exactas${online() ? ' y propone la dirección' : ''}.</div></div>`;
  if (f.t === 'calc') return `<div class="fld"><button type="button" class="btn ghost" data-act="pcOpen">📐 Calcular volumen (medidas, satélite o cámara)</button></div>`;
  if (f.t === 'hdr') return '<h2>📍 Propiedad y ubicación</h2>';
  if (f.t === 'days') {
    const sel = String(val || '').split(',').filter((x) => x !== '');
    return `<div class="fld"><label>${esc(f.l)}</label><input type="hidden" name="${f.k}" value="${esc(sel.join(','))}"><div class="chips">${DAYS.map((n, i) => `<button type="button" class="chip${sel.includes(String(i)) ? ' on' : ''}" data-act="toggleDay" data-v="${i}">${DAYS_S[i]}</button>`).join('')}</div></div>`;
  }
  if (f.t === 'choice') return `<div class="fld"><label>${esc(f.l)}</label><input type="hidden" name="${f.k}" value="${esc(val || '')}"><div class="seg">${f.o.map(([v, l]) => `<button type="button" class="${v === val ? 'on' : ''}" data-act="pick" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div></div>`;
  const common = `name="${f.k}" value="${esc(val ?? '')}" placeholder="${esc(f.ph || '')}"`;
  const inner = f.t === 'area' ? `<textarea name="${f.k}">${esc(val ?? '')}</textarea>` : `<input ${common} ${f.t === 'number' ? 'inputmode="decimal"' : f.t === 'tel' ? 'type="tel"' : f.t === 'email' ? 'type="email"' : ''}>`;
  return `<div class="fld"><label>${esc(f.l)}${f.req ? ' *' : ''}</label>${inner}</div>`;
}
function openForm(kind, id, parent) {
  const defs = { client: [CLIENT_F, 'cliente'], prop: [PROP_F, 'propiedad'], wb: [WB_F, 'cuerpo de agua'], equip: [EQ_F, 'equipo'] }[kind];
  let v = {};
  if (kind === 'client') { const c = id && find('clients', id); v = c ? { name: c.name, phone: c.phone, email: c.email, fee_type: c.fee_type || 'MONTHLY', service_name: c.service_name || '', bill_split: c.bill_split === 'PROP' ? 'PROP' : 'ALL', monthly_fee: c.monthly_fee, tags: c.tags.join(', '), channel: c.dispatch_channel_pref, format: c.dispatch_format_pref, notes: c.notes } : { channel: 'WHATSAPP', format: 'TEXT', fee_type: 'MONTHLY', monthly_fee: 0 }; }
  if (kind === 'prop') { const p = id && find('properties', id); v = p ? { ...p } : {}; }
  if (kind === 'wb') { const w = id && find('waterBodies', id); v = w ? { ...w } : { type: 'Pool' }; if (UI.wbDraft && UI.wbDraft.id === (id || '') && UI.wbDraft.parent === (parent || '')) v = { ...v, ...UI.wbDraft.v }; }
  if (kind === 'equip') { const e = id && find('equipment', id); v = e ? { ...e } : { status: 'OK' }; }
  const fields = kind === 'client' && !id ? [...defs[0], { k: '_h', t: 'hdr' }, ...NEWCLIENT_PROP_F] : defs[0];
  UI.form = { kind, id, parent, fields };
  openSheet(`${id ? 'Editar' : 'Nuevo'} ${defs[1]}`, `<form id="frm" onsubmit="return false">${fields.map((f) => formFieldHtml(f, v[f.k])).join('')}${btn('Guardar', 'submitForm')}</form>`);
}
const daysOf = (str) => String(str || '').split(',').filter((x) => x !== '').map(Number).sort();
function submitForm() {
  const F = UI.form, g = (k) => { const el = document.querySelector(`#frm [name="${k}"]`); return el ? el.value.trim() : ''; };
  if (!F) return;
  const miss = F.fields.find((f) => f.req && !g(f.k));
  if (miss) { toast(`Falta: ${miss.l}`); return; }
  if (F.kind === 'client') {
    const old = F.id && find('clients', F.id);
    const cid = old ? old.id : uid('c');
    upsert('clients', { ...(old || {}), id: cid, name: g('name'), phone: g('phone'), email: g('email'), dispatch_channel_pref: g('channel') || 'WHATSAPP', dispatch_format_pref: g('format') || 'TEXT', status: old ? old.status : 'ACTIVE', notes: g('notes'), fee_type: ['PER_SERVICE', 'JOBS'].includes(g('fee_type')) ? g('fee_type') : 'MONTHLY', bill_split: g('bill_split') === 'PROP' ? 'PROP' : 'ALL', service_name: g('service_name').trim(), monthly_fee: toNum(g('monthly_fee')) || 0, tags: g('tags').split(',').map((t) => t.trim()).filter(Boolean) });
    if (!old && (g('address') || g('lat'))) {
      upsert('properties', { id: uid('p'), client_id: cid, fee: toNum(g('fee')) ?? null, address: g('address') || 'Sin dirección', municipality: g('municipality'), gate_code: g('gate_code'), access_notes: '', service_days: daysOf(g('service_days')), lat: toNum(g('lat')) ?? DEPOT.lat, lng: toNum(g('lng')) ?? DEPOT.lng });
    }
  } else if (F.kind === 'prop') {
    const old = F.id && find('properties', F.id);
    upsert('properties', { ...(old || {}), id: old ? old.id : uid('p'), client_id: old ? old.client_id : F.parent, fee: toNum(g('fee')) ?? null, address: g('address'), municipality: g('municipality'), gate_code: g('gate_code'), access_notes: g('access_notes'), service_days: daysOf(g('service_days')), lat: toNum(g('lat')) ?? DEPOT.lat, lng: toNum(g('lng')) ?? DEPOT.lng });
  } else if (F.kind === 'wb') {
    const old = F.id && find('waterBodies', F.id);
    UI.wbDraft = null; UI.pc = null;
    upsert('waterBodies', { id: old ? old.id : uid('w'), property_id: old ? old.property_id : F.parent, name: g('name'), type: g('type') || 'Pool', gallons: Math.round(toNum(g('gallons')) || 0) });
  } else {
    const old = F.id && find('equipment', F.id);
    upsert('equipment', { id: old ? old.id : uid('e'), water_body_id: old ? old.water_body_id : F.parent, category: g('category'), brand: g('brand'), model: g('model'), serial_number: g('serial_number'), status: g('status') || 'OK' });
  }
  closeSheet();
}

/* =====================================================================
   3. QUÍMICOS
   ===================================================================== */
function chemTab() {
  const clients = activeClients();
  if (!UI.chem.clientId || !find('clients', UI.chem.clientId)) UI.chem.clientId = (clients[0] || {}).id || '';
  const wbs = T('waterBodies').filter((w) => T('properties').some((p) => p.id === w.property_id && p.client_id === UI.chem.clientId));
  const wb = wbs.find((w) => w.id === UI.chem.wbId) || wbs[0];
  let h = btn('🧮 Calculadora de dosis (con valores meta)', 'openCalc', {}, 'ghost') + '<div class="mt-s"></div>' + muted('Cliente', 'mb') + '<div class="chips">' + clients.map((c) => chip(c.name, c.id === UI.chem.clientId, 'chemClient', { id: c.id })).join('') + '</div>';
  if (!wb) return { title: 'Químicos', sub: 'Lecturas, dosis sugerida e historial', body: h + empty('Este cliente no tiene cuerpos de agua registrados.') };
  const gal = toNum(UI.chem.gal) || wb.gallons;
  h += muted('Cuerpo de agua', 'mb') + '<div class="chips">' + wbs.map((w) => chip(`${w.name} · ${w.gallons.toLocaleString('es-PR')} gal`, w.id === wb.id, 'chemWb', { id: w.id })).join('') + '</div>';
  h += fld('Volumen para el cálculo (galones)', input('chem_gal', UI.chem.gal, `inputmode="decimal" placeholder="${wb.gallons}"`));
  const key = `chem_${wb.id}_${UI.chem.n}`;
  h += readingForm(key, gal, draftOf(key, null), null, 'saveChemReading', { key, wb: wb.id }, 'Guardar lectura en el historial', wb.id);
  const hist = T('readings').filter((r) => r.water_body_id === wb.id).sort((a, b) => b.created_at.localeCompare(a.created_at));
  h += '<h2>Historial químico</h2>' + (hist.length ? hist.map((r) => `<div class="card"><b>${fmtDateTime(r.created_at)}</b>${muted(r.stop_id ? 'Tomada en una parada' : 'Lectura manual')}
    <div class="row wrap mt-s" style="gap:14px">${PARAMS.map((p) => (r[p.key] == null ? '' : `<div><div class="muted" style="font-size:11px">${esc(p.label)}</div><b style="color:${COL[classify(p.key, r[p.key])]}">${r[p.key]}</b></div>`)).join('')}</div></div>`).join('') : empty('Sin lecturas todavía.'));
  return { title: 'Químicos', sub: 'Lecturas, dosis sugerida e historial', body: h };
}

/* =====================================================================
   4. ÓRDENES
   ===================================================================== */
const WO_LABEL = { OPEN: 'Abierta', IN_PROGRESS: 'En curso', DONE: 'Completada', INVOICED: 'Facturada' };
const WO_COLOR = { OPEN: COL.pending, IN_PROGRESS: COL.warn, DONE: COL.ok, INVOICED: COL.water };

function ordersTab() {
  const list = T('workOrders').filter((w) => UI.orderFilter === 'ALL' || w.status === UI.orderFilter).sort((a, b) => b.created_at.localeCompare(a.created_at));
  let h = '<div class="chips">' + chip('Todas', UI.orderFilter === 'ALL', 'setOrderFilter', { v: 'ALL' }) + Object.keys(WO_LABEL).map((s) => chip(WO_LABEL[s], UI.orderFilter === s, 'setOrderFilter', { v: s }, WO_COLOR[s])).join('') + '</div>';
  h += list.length ? '<div class="cols">' + list.map((w) => `<div class="card bar tap" style="border-left-color:${WO_COLOR[w.status]}" data-act="openOrder" data-id="${w.id}"><div class="row between"><b>${esc(w.type)}</b>${badge(WO_LABEL[w.status], WO_COLOR[w.status])}</div>
    ${muted(esc(clientName(w.client_id) + (w.description ? ' · ' + w.description : '')), 'mt-s')}${muted(`Tareas ${w.checklist.filter((i) => i.done).length}/${w.checklist.length} · ${money(w.price)}`)}</div>`).join('') + '</div>' : empty('No hay órdenes en esta vista.');
  return { title: 'Órdenes', sub: 'Órdenes de trabajo y listas de tareas', right: btn('+ Nueva', 'newOrder', {}, 'sm'), body: h };
}
function orderView(id) {
  const w = find('workOrders', id);
  if (!w) return { title: '—', body: empty('Orden no encontrada.') };
  const h = `<div class="card"><b>${esc(clientName(w.client_id))}</b>${muted(esc((find('properties', w.property_id) || {}).address || ''))}${w.description ? `<div class="mt-s">${esc(w.description)}</div>` : ''}<div class="mt-s">${badge(WO_LABEL[w.status], WO_COLOR[w.status])}</div></div>
    <h2>Tareas</h2>${checklistHtml(w, 'order')}
    <h2>Evidencia fotográfica</h2>${photoStrip('WORK_ORDER', w.id)}
    <h2>Precio y nota para el cliente</h2>${fld('Precio ($)', input('wo_price', w.price, 'inputmode="decimal"'))}${muted('Por pie cuadrado: llena precio por pie² y pies; al guardar se calcula el precio.')}${fld('Precio por pie² ($)', input('wo_rate', w.rate || '', 'inputmode="decimal"'))}${fld('Pies cuadrados', input('wo_qty', w.qty || '', 'inputmode="decimal"'))}${fld('Comentario para el cliente', `<textarea id="wo_note" placeholder="Qué se hizo, recomendaciones…">${esc(w.client_note)}</textarea>`)}${btn('Guardar precio y nota', 'saveOrderNote', { id: w.id }, 'ghost')}`;
  const footer = w.status === 'OPEN' ? btn('▶ Iniciar orden', 'setOrderStatus', { id: w.id, v: 'IN_PROGRESS' }) : w.status === 'IN_PROGRESS' ? btn('✓ Completar orden', 'setOrderStatus', { id: w.id, v: 'DONE' }, 'ok') : w.status === 'DONE' ? muted('Completada: se cobrará en la próxima factura del cliente.') : '';
  return { title: w.type, body: h, footer };
}
const sqftPrice = (rate, qty) => (rate > 0 && qty > 0 ? r2(rate * qty) : null);
function renderIssue() {
  const I = UI.iss, b = document.getElementById('issbox'); if (!b) return;
  const nv = document.getElementById('iss_note'); if (nv) I.note = nv.value;
  const help = ISSUE_HELP[I.type];
  b.innerHTML = `${muted('¿Qué encontraste?')}<div class="chips">${Object.keys(ISSUE_HELP).map((t) => chip(t, I.type === t, 'issType', { v: t })).join('')}</div>
    ${help && help.causes.length ? `${muted('Causa probable (marca las que apliquen)', 'mt')}<div class="chips">${help.causes.map((c) => chip(c, I.causes.includes(c), 'issTog', { k: 'causes', v: c })).join('')}</div>` : ''}
    ${help && help.actions.length ? `${muted('Acción tomada o recomendada', 'mt')}<div class="chips">${help.actions.map((c) => chip(c, I.actions.includes(c), 'issTog', { k: 'actions', v: c })).join('')}</div>` : ''}
    ${I.type ? `${fld('Nota (opcional)', `<input id="iss_note" value="${esc(I.note || '')}">`)}${btn('Guardar problema', 'saveIssue')}` : ''}`;
}
function newOrderSheet() {
  const cl = activeClients();
  const props = T('properties').filter((p) => p.client_id === (cl[0] || {}).id);
  openSheet('Nueva orden de trabajo', `${fld('Cliente', `<select id="o_client">${optList(cl.map((c) => [c.id, c.name]))}</select>`)}
    ${fld('Propiedad', `<select id="o_prop">${optList(props.map((p) => [p.id, p.address]))}</select>`)}
    ${fld('Tipo de orden', `<select id="o_type">${optList([...Object.keys(WORK_ORDER_TEMPLATES), ...S.settings.jobTypes.filter((t) => !WORK_ORDER_TEMPLATES[t])].map((t) => [t, t]), 'Reparación de Equipos')}</select>`)}${fld('¿Otro tipo? Escríbelo aquí (se guarda para la próxima vez)', '<input id="o_newtype" placeholder="Ej.: Jardinería, Impermeabilización…">')}
    ${fld('Descripción', '<textarea id="o_desc"></textarea>')}${fld('Precio ($) — o calcúlalo abajo', input('o_price', '', 'inputmode="decimal"'))}${muted('¿Se cobra por pie cuadrado? Llena estos dos y el precio se calcula solo.')}${fld('Precio por pie² ($)', input('o_rate', '', 'inputmode="decimal" placeholder="0.25"'))}${fld('Pies cuadrados', input('o_sqft', '', 'inputmode="decimal"'))}${btn('Crear orden', 'createOrder')}`);
}

/* =====================================================================
   5. COMPRAS
   ===================================================================== */
const SHOP_FLOW = ['REQUIRED', 'PURCHASED', 'INSTALLED', 'INVOICED'];
const SHOP_LABEL = { REJECTED: 'Rechazado', REQUIRED: 'Requerido', PURCHASED: 'Comprado', INSTALLED: 'Instalado', INVOICED: 'Facturado' };
const SHOP_COLOR = { REJECTED: '#94a3b8', REQUIRED: COL.bad, PURCHASED: COL.warn, INSTALLED: COL.water, INVOICED: COL.ok };

function shopTab() {
  const f = UI.shop;
  const items = T('shoppingItems').filter((i) => i.status !== 'REJECTED' && (f.status === 'ALL' || i.status === f.status) && (f.tech === 'ALL' || i.assigned_to === f.tech) && (f.client === 'ALL' || i.client_id === f.client)).sort((a, b) => SHOP_FLOW.indexOf(a.status) - SHOP_FLOW.indexOf(b.status));
  let h = '<div class="chips">' + chip('Todos', f.status === 'ALL', 'shopF', { k: 'status', v: 'ALL' }) + SHOP_FLOW.map((s) => chip(SHOP_LABEL[s], f.status === s, 'shopF', { k: 'status', v: s }, SHOP_COLOR[s])).join('') + '</div>';
  h += muted('Técnico', 'mb') + '<div class="chips">' + chip('Todos', f.tech === 'ALL', 'shopF', { k: 'tech', v: 'ALL' }) + [...new Set([...techList(), ...T('shoppingItems').map((i) => i.assigned_to).filter(Boolean)])].map((t) => chip(t, f.tech === t, 'shopF', { k: 'tech', v: t })).join('') + '</div>';
  h += `<div class="mb">${btn('✏️ Editar nombres del equipo', 'openPdfSettings', {}, 'sm ghost')}</div>`;
  h += muted('Cliente', 'mb') + '<div class="chips">' + chip('Todos', f.client === 'ALL', 'shopF', { k: 'client', v: 'ALL' }) + activeClients().map((c) => chip(c.name, f.client === c.id, 'shopF', { k: 'client', v: c.id })).join('') + '</div>';
  h += items.length ? '<div class="cols">' + items.map((i) => `<div class="card bar tap" style="border-left-color:${SHOP_COLOR[i.status]}" data-act="editItem" data-id="${i.id}"><div class="row between"><b>${esc(i.item_name)}</b>${badge(SHOP_LABEL[i.status], SHOP_COLOR[i.status])}</div>
    ${muted(esc(clientName(i.client_id) + ' · ' + i.assigned_to), 'mt-s')}${muted(`Costo ${money(i.cost)} · Precio ${money(i.price)} · Margen ${money(i.price - i.cost)}`)}
    ${i.approval === 'PENDING' ? muted('⏳ Esperando aprobación del cliente', 'mt-s') : ''}${(i.status === 'REQUIRED' || i.status === 'PURCHASED') && i.approval !== 'PENDING' ? `<div class="mt">${btn(i.status === 'REQUIRED' ? '🛍 Marcar comprado' : '🔧 Marcar instalado', 'advanceItem', { id: i.id })}</div>` : ''}
    ${i.status === 'INSTALLED' ? muted('Se cobrará en la próxima factura del cliente.', 'mt-s') : ''}</div>`).join('') + '</div>' : empty('No hay piezas con estos filtros.');
  return { title: 'Compras', sub: 'Requerido → Comprado → Instalado → Facturado', right: btn('+ Pieza', 'newItem', {}, 'sm'), body: h };
}
function itemSheet(id) {
  const i = id && find('shoppingItems', id);
  UI.editItem = id || null;
  openSheet(id ? 'Editar pieza' : 'Nueva pieza', `${fld('Pieza / repuesto *', input('i_name', i ? i.item_name : ''))}
    ${fld('Cliente', `<select id="i_client">${optList(activeClients().map((c) => [c.id, c.name]), i && i.client_id)}</select>`)}
    <div class="g2">${fld('Costo ($)', input('i_cost', i ? i.cost : '', 'inputmode="decimal"'))}${fld('Precio al cliente ($)', input('i_price', i ? i.price : '', 'inputmode="decimal"'))}</div>
    ${fld('Técnico asignado', `<select id="i_tech">${optList([...new Set([...techList(), ...(i && i.assigned_to ? [i.assigned_to] : [])])].map((t) => [t, t]), i && i.assigned_to)}</select>`)}${btn('Guardar', 'saveItem')}
    ${id ? `<div class="mt-s"></div>${btn('Eliminar pieza', 'delItem', { id }, 'danger')}` : ''}`);
}

/* =====================================================================
   6. FACTURACIÓN
   ===================================================================== */
const INV_COLOR = { PENDING: COL.pending, SENT: COL.water, PAID: COL.ok, OVERDUE: COL.bad, CARRIED: '#a78bfa' };
const invView = (i) => effectiveStatus(i, todayISO());


/* ---------- pagos / saldo a favor ---------- */
const payMethodSel = (id) => `<select id="${id}">${Object.entries(PAY_METHODS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>`;
function payRows(inv) {
  const paid = invPaid(inv, S.db); if (!(paid > 0) && !inv.carried_to) return '';
  if (inv.carried_to) { const n = find('invoices', inv.carried_to); return `<div class="muted mt-s">↪ El saldo pasó a la factura ${esc(n ? invNumber(n, S.db) : '')}</div>`; }
  if (inv.status === 'PAID') return '';
  return `<div class="row between" style="padding-top:6px"><span class="muted">Abonos recibidos</span><b style="color:${COL.ok}">-${money(paid)}</b></div><div class="row between"><b>Balance pendiente</b><span class="amount" style="color:${COL.bad}">${money(invBalance(inv, S.db))}</span></div>`;
}
function payList(list) {
  return list.slice().sort((a, b) => (b.date + b.created_at).localeCompare(a.date + a.created_at)).map((p) => `<div class="row between" style="padding:5px 0"><span>${fmtDate(p.date)} · ${esc(PAY_METHODS[p.method] || p.method)}${p.note ? ' · ' + esc(p.note) : ''}</span><span><b>${money(p.amount)}</b> <button class="x" data-act="sendReceipt" data-id="${p.id}" aria-label="Enviar recibo" title="Enviar recibo">🧾</button> <button class="x" data-act="delPayment" data-id="${p.id}" aria-label="Quitar pago">✕</button></span></div>`).join('');
}
function payHistory(inv) {
  const l = T('payments').filter((p) => p.invoice_id === inv.id); if (!l.length) return '';
  return `<h2>Pagos de esta factura</h2><div class="card">${payList(l)}</div>`;
}
function payCard(c) {
  const credit = clientCredit(S.db, c.id), owed = clientOwed(S.db, c.id), l = T('payments').filter((p) => p.client_id === c.id);
  return `<div class="row between"><h2>Pagos y saldo</h2>${btn('+ Pago adelantado', 'payAdvance', { id: c.id }, 'sm ghost')}</div>
    <div class="card"><div class="row"><div class="grow">${muted('Saldo a favor')}<div class="big" style="color:${COL.ok}">${money(credit)}</div></div><div class="grow">${muted('Por cobrar')}<div class="big" style="color:${owed > 0 ? COL.bad : COL.ok}">${money(owed)}</div></div></div>
    ${credit > 0 ? muted('El saldo a favor se descuenta solo en la próxima factura.', 'mt-s') : ''}${l.length ? `<div class="mt-s">${payList(l.slice(0, 6))}</div>${l.length > 6 ? muted('… y ' + (l.length - 6) + ' pagos más (Excel → hoja Pagos)') : ''}` : muted('Sin pagos registrados.', 'mt-s')}</div>`;
}
/** Registra un pago. Si es de factura y se pasa del balance, el sobrante queda como saldo a favor. */
function addPayment({ client_id, amount, date, method, note, invoice_id }) {
  amount = Math.round(+amount * 100) / 100; if (!(amount > 0)) return false;
  const mk = (amt, inv) => { const id = uid('pay'); upsert('payments', { id, client_id, amount: amt, date: date || todayISO(), method: method || 'ATH_MOVIL', note: note || '', invoice_id: inv || null, created_at: new Date().toISOString() }); return id; };
  if (invoice_id) {
    const inv = find('invoices', invoice_id), bal = invBalance(inv, S.db), now = Math.min(amount, bal), extra = Math.round((amount - now) * 100) / 100;
    let pid = null;
    if (now > 0) pid = mk(now, invoice_id);
    if (extra > 0) { const x = mk(extra, null); pid = pid || x; }
    const cur = find('invoices', invoice_id);
    if (invBalance({ ...cur, status: 'X' }, S.db) <= 0.005) upsert('invoices', { ...cur, status: 'PAID' });
    return { extra, id: pid };
  }
  return { extra: 0, id: mk(amount, null) };
}
/** Abre el envío del recibo (misma pulsación del usuario). Un toque en «Enviar» y listo. */
function offerReceipt(payId) {
  if (!payId || !S.settings.receipt || !S.settings.receipt.ask) return;
  const p = find('payments', payId), c = p && find('clients', p.client_id);
  if (c) openDispatch(c.id, 'RECEIPT', buildReceiptDoc(c, p, S.settings, S.db));
}
function paySheet(title, hint, defAmt, act, data) {
  openSheet(title, `${hint ? muted(hint) : ''}<div class="fld mt-s"><label>Monto ($)</label><input id="pay_amt" inputmode="decimal" value="${defAmt ? defAmt : ''}" placeholder="0.00"></div><div class="fld"><label>Fecha</label><input type="date" id="pay_date" value="${todayISO()}"></div><div class="fld"><label>Método</label>${payMethodSel('pay_method')}</div><div class="fld"><label>Nota (opcional)</label><input id="pay_note" placeholder="Ej. 3 meses por adelantado"></div>${btn('Guardar pago', act, data)}`);
}
/* ---- Quién me debe ---- */
function debtors() {
  const today = todayISO(), by = {};
  T('invoices').filter((i) => effectiveStatus(i, today) === 'OVERDUE').forEach((i) => { const b = invBalance(i, S.db); if (b > 0) (by[i.client_id] ||= []).push({ i, b }); });
  return Object.entries(by).map(([cid, arr]) => ({ c: find('clients', cid), arr, total: r2(arr.reduce((s, x) => s + x.b, 0)), days: Math.max(...arr.map((x) => Math.round((new Date(today + 'T12:00:00') - new Date(x.i.due_date + 'T12:00:00')) / 864e5))) })).filter((d) => d.c).sort((x, y) => y.days - x.days);
}
function reminderDoc(d) {
  const first = d.c.name.split(' ')[0], biz = S.settings.biz.name || 'Elite Pool Service';
  const facts = d.arr.map((x) => `• Factura ${invNumber(x.i, S.db)} (venció el ${fmtDate(x.i.due_date)}): ${money(x.b)}`).join('\n');
  const pm = (d.arr[0].i.payment_method) || 'ATH_MOVIL';
  const body = `Hola ${first}, le escribimos de ${biz} para recordarle amablemente que tiene un balance vencido de ${money(d.total)}:\n${facts}\n\n${paymentInstructionsAll(d.arr[0].i, S.settings)}\n\nSi ya realizó el pago, ignore este mensaje y gracias. Quedamos atentos.`;
  return buildBroadcastDoc(d.c, body, 'Recordatorio de pago', S.settings);
}
function debtorsHtml() {
  const list = debtors(); if (!list.length) return '';
  const tot = r2(list.reduce((s, d) => s + d.total, 0));
  return `<h2>💸 Quién me debe (${list.length})</h2><div class="card" style="border-left:6px solid ${COL.bad}">${muted('Vencido en total: ' + money(tot))}` + list.map((d) => `<div class="row between" style="padding:8px 0;border-top:1px solid var(--border);margin-top:8px"><div class="grow"><b>${esc(d.c.name)}</b>${muted(`${money(d.total)} · ${d.days} día(s) de atraso${d.c.last_reminder ? ' · recordado ' + fmtDate(d.c.last_reminder) : ''}`)}</div>${btn('📲 Recordar', 'remind', { id: d.c.id }, 'sm')}</div>`).join('') + `${muted('Se abre WhatsApp (o tu canal preferido) con el mensaje listo; solo toca enviar.', 'mt-s')}</div>`;
}
const driveStale = () => { const D = S.settings && S.settings.drive; return !!(D && D.auto && driveOn() && T('clients').length && (!D.last || Date.now() - new Date(D.last).getTime() > 30 * 36e5)); };
const backupBanner = () => (driveStale() && !UI.bkSnooze ? `<div class="card" style="border-left:6px solid ${COL.water}"><b>☁️ Respaldo en Drive pendiente</b>${muted(S.settings.drive.last ? 'Última subida: ' + fmtDateTime(S.settings.drive.last) + '. Google pide confirmar de vez en cuando; toca el botón.' : 'Aún no has subido nada a Drive.')}${UI.driveErr ? muted('⚠️ ' + esc(UI.driveErr)) : ''}<div class="btns mt-s">${btn('☁️ Subir a Drive ahora', 'driveNow', {}, 'sm')}</div></div>` : '') + (S.loadFailed ? `<div class="card" style="border-left:6px solid ${COL.bad}"><b>⚠️ No pude leer tus datos guardados</b>${muted('Para no pisarlos, la app NO está guardando nada ahora. Cierra la app por completo y ábrela de nuevo. Si sigue igual, no hagas cambios y avísame.')}</div>` : '') + ((backupStale() || dayDoneUnsaved()) && !UI.bkSnooze && T('clients').length ? `<div class="card" style="border-left:6px solid ${COL.warn}"><b>💾 ${!backupStale() ? '¡Terminaste la ruta de hoy! Respáldala ahora' : S.lastBackup ? 'Hace ' + Math.max(1, Math.round((Date.now() - new Date(S.lastBackup).getTime()) / 864e5)) + ' día(s) sin respaldo' : 'Aún no has hecho un respaldo'}</b>${muted('Tus datos viven solo en este teléfono. Envíatelo por correo, WhatsApp o Drive: toma 10 segundos.')}<div class="btns mt-s">${btn('📤 Respaldar ahora', 'shareBackup', {}, 'sm')}${btn('Más tarde', 'snoozeBackup', {}, 'sm ghost')}</div></div>` : '');
/** Último día del mes con servicio programado para el cliente (todas sus propiedades activas, sin pausas). */
function lastServiceDate(c, period) {
  const [y, m] = period.split('-').map(Number), n = new Date(y, m, 0).getDate(), props = activeProps().filter((p) => p.client_id === c.id);
  for (let d = n; d >= 1; d--) { const iso = `${period}-${String(d).padStart(2, '0')}`; if (props.some((p) => isSched(p, iso) && !isPaused(p, iso))) return iso; }
  return null;
}
/** Lo que el cliente tiene acumulado sin facturar (visitas hechas, piezas, órdenes). */
/** Propiedades por las que se factura por separado (null = una sola factura con todo). */
const splitProps = (c) => (c.bill_split === 'PROP' ? T('properties').filter((p) => p.client_id === c.id) : []);
function pendingFor(c) {
  const period = todayISO().slice(0, 7), sp = splitProps(c);
  const one = (prop) => {
    if (c.fee_type !== 'PER_SERVICE' && c.fee_type !== 'JOBS' && T('invoices').some((i) => i.client_id === c.id && i.period === period && (!prop || i.property_id === prop.id))) return { n: 0, amt: 0, has: false };
    const { invoice, stopIds } = buildInvoice(c, S.db, period, todayISO(), prop);
    return { n: stopIds.length, amt: r2(invoice.lines.filter((l) => l.kind !== 'PREV' && l.kind !== 'CREDIT').reduce((s, l) => s + (+l.amt || +l.amount || 0), 0)), has: invoice.newCount > 0 };
  };
  if (!sp.length) return one(null);
  const rs = sp.map(one);
  return { n: rs.reduce((a, r) => a + r.n, 0), amt: r2(rs.reduce((a, r) => a + r.amt, 0)), has: rs.some((r) => r.has), parts: rs.filter((r) => r.has).length };
}
function clientPhotos(c) {
  const pids = new Set(T('properties').filter((p) => p.client_id === c.id).map((p) => p.id)), sm = new Map(T('stops').filter((s) => pids.has(s.property_id)).map((s) => [s.id, s]));
  return T('photos').filter((p) => p.owner_type === 'STOP' && sm.has(p.owner_id)).map((p) => ({ ...p, prop: sm.get(p.owner_id).property_id })).sort((x, y) => (y.taken_at || '').localeCompare(x.taken_at || ''));
}
function photosCard(c) {
  const all = clientPhotos(c), open = UI.photoOpen === c.id;
  const head = `<div class="card tap" data-act="togglePhotos" data-id="${c.id}" style="display:flex;justify-content:space-between;align-items:center"><b>📷 Fotos de servicios (${all.length})</b><span>${open ? '▲' : '▼'}</span></div>`;
  if (!open) return head;
  if (!all.length) return head + `<div class="card">${muted('Aún no hay fotos de este cliente. Las que tomes en cada parada (antes/después) aparecerán aquí.')}</div>`;
  const list = UI.photoAll === c.id ? all : all.slice(0, 8);
  return head + `<div class="card"><div class="photos">${list.map((p) => `<div data-act="viewPhoto" data-id="${p.id}" style="cursor:zoom-in"><img src="${p.uri}" alt="${p.kind}" loading="lazy"><div class="muted" style="font-size:12px">${p.kind === 'BEFORE' ? 'Antes' : 'Después'} · ${fmtDate((p.taken_at || '').slice(0, 10))}</div></div>`).join('')}</div>${all.length > 8 ? `<div class="mt-s">${btn(UI.photoAll === c.id ? 'Ver menos' : 'Ver todas (' + all.length + ')', 'photoAll', { id: c.id }, 'sm ghost')}</div>` : ''}</div>`;
}
function pendingCard(c) {
  const p = pendingFor(c), per = c.fee_type === 'PER_SERVICE';
  return `<h2>🧾 Por facturar</h2><div class="card">${p.has ? `<div><b>${per ? p.n + ' servicio(s) realizado(s)' : c.fee_type === 'JOBS' ? 'Trabajos completados' : 'Cuota del mes'}</b> sin facturar · <b>${money(p.amt)}</b>${p.parts ? ` · ${p.parts} factura(s) por propiedad` : ''}</div>${muted('Se van acumulando. Cuando quieras cobrar (hoy, cada 2 semanas o a fin de mes) genera la factura y envíala por WhatsApp.')}<div class="mt-s">${btn('🧾 Generar factura ahora', 'genInv', { id: c.id })}</div>` : muted('No hay nada pendiente de facturar.')}</div>`;
}
/** Crea (como borrador) la factura de cuota mensual el último día de servicio del mes (o al abrir la app después). */
function autoInvoices() {
  const a = S.settings.auto, today = todayISO(), period = today.slice(0, 7);
  if (a && !a.v43) { a.v43 = true; a.invoices = false; persist(); return; }
  if (!a || !a.invoices || !activeClients().length) return;
  const targets = activeClients().filter((c) => {
    if ((c.fee_type || 'MONTHLY') !== 'MONTHLY' || T('invoices').some((i) => i.client_id === c.id && i.period === period)) return false;
    const d = lastServiceDate(c, period); return d && today >= d;
  });
  const n = targets.filter(createInvoiceFor).length;
  if (n) { persist(); toast(`Se crearon ${n} factura(s) de ${period} como borrador (hoy fue el último servicio del mes). Revísalas en Facturas.`); }
}

/* =====================================================================
   Reportes: ganancia por cliente, millaje y químicos por piscina
   ===================================================================== */
function reportsTab() {
  const per = UI.repPer || 'month', [from, to] = reportRange(per, todayISO()), mi = S.settings.mileage || {};
  const P = profitReport(S.db, from, to), M = mileageReport(S.db, from, to, toNum(mi.extraMi) || 0, toNum(mi.rate) || 0), C = chemUsageReport(S.db, from, to);
  let h = invModeSeg() + `<div class="mt"></div>${seg(per, [['month', 'Este mes'], ['last', 'Mes pasado'], ['year', 'Año']], 'setRepPer')}${muted(`${fmtDate(from)} al ${fmtDate(to)}`, 'mt-s')}`;
  h += `<h2>💰 Ganancia por cliente</h2><div class="card"><div class="row between"><span>Facturado</span><b>${money(P.income)}</b></div><div class="row between"><span>Químicos comprados (recibos)</span><b>${money(P.chem)}</b></div><div class="row between"><span>Visitas hechas</span><b>${P.visits}</b></div>${muted(P.visits ? `El gasto en químicos se reparte por visita (≈ ${money(P.perVisit)} cada una). Es un estimado: sirve para comparar clientes, no es contabilidad.` : 'Aún no hay visitas completadas en este periodo.', 'mt-s')}</div>`;
  h += P.rows.length ? P.rows.map((r) => `<div class="card bar" style="border-left-color:${r.profit < 0 ? COL.bad : COL.ok}"><div class="row between"><b>${esc(r.name)}</b><b style="color:${r.profit < 0 ? COL.bad : COL.ok}">${money(r.profit)}</b></div>${muted(`Facturado ${money(r.income)} · ${r.visits} visita(s) · químicos ≈ ${money(r.cost)}${r.perHour != null ? ` · ${money(r.perHour)} por hora en sitio` : ''}`)}</div>`).join('') : empty('Sin facturas ni visitas en este periodo.');
  h += `<h2>🚗 Millaje</h2><div class="card"><div class="g2">${fld('Millas extra por día de trabajo (casa ↔ ruta)', `<input data-setv="mileage.extraMi" inputmode="decimal" value="${esc(mi.extraMi || '')}" placeholder="0">`)}${fld('Tarifa por milla ($)', `<input data-setv="mileage.rate" inputmode="decimal" value="${esc(mi.rate || '')}" placeholder="Opcional">`)}</div>${btn('↻ Recalcular', 'repRefresh', {}, 'sm ghost')}
    <div class="row between mt"><span>Total del periodo</span><b>${M.mi.toLocaleString('es-PR')} mi · ${M.km.toLocaleString('es-PR')} km</b></div>${M.deduction != null ? `<div class="row between"><span>Deducción estimada</span><b>${money(M.deduction)}</b></div>` : ''}
    ${M.days.length ? `<div class="mt-s">${M.days.map((d) => `<div class="row between" style="padding:4px 0;border-bottom:1px solid var(--border)"><span>${fmtDate(d.date)} · ${d.stops} parada(s)</span><b>${d.mi.toLocaleString('es-PR')} mi</b></div>`).join('')}</div>` : muted('Sin rutas completadas en este periodo.', 'mt-s')}
    ${muted('Se calcula con la distancia entre las paradas en el orden de la ruta (con un ajuste por calles). Es un estimado: para deducir el vehículo confirma el método con tu contador.', 'mt-s')}</div>`;
  h += `<h2>🧪 Químicos aplicados por piscina</h2>` + (C.length ? C.map((p) => `<div class="card"><b>${esc(p.label)}</b>${p.items.map((i) => `<div class="row between" style="padding:3px 0"><span>${esc(i.name)}</span><b>${i.amount.toLocaleString('es-PR')} ${esc(i.unit)}</b></div>`).join('')}</div>`).join('') : empty('Aún no hay dosis aplicadas en este periodo. Se llenan al tocar «Aplicar» en las dosis sugeridas de cada parada.'));
  return { title: 'Reportes', sub: 'Ganancia, millaje y químicos', body: h };
}
function invoicesTab() {
  if (UI.invMode === 'quotes') return quotesTab();
  if (UI.invMode === 'expenses') return expensesTab();
  if (UI.invMode === 'reports') return reportsTab();
  const period = todayISO().slice(0, 7);
  const list = T('invoices').filter((i) => UI.invFilter === 'ALL' || invView(i) === UI.invFilter).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const owed = T('invoices').reduce((s, i) => s + invBalance(i, S.db), 0), paid = T('invoices').reduce((s, i) => s + (i.status === 'PAID' ? i.total_amount : invPaid(i, S.db)), 0);
  let h = `<div class="row mb"><div class="card grow" style="margin:0">${muted('Por cobrar')}<div class="big" style="color:${COL.bad}">${money(owed)}</div></div><div class="card grow" style="margin:0">${muted('Cobrado')}<div class="big" style="color:${COL.ok}">${money(paid)}</div></div></div>
    ${btn('⚡ Procesar facturación del mes (1 toque)', 'bulkInvoices', {}, 'dark')}<div class="mt"></div>${debtorsHtml()}
    <div class="chips">${chip('Todas', UI.invFilter === 'ALL', 'setInvFilter', { v: 'ALL' })}${Object.keys(STATUS_LABEL).map((s) => chip(STATUS_LABEL[s], UI.invFilter === s, 'setInvFilter', { v: s }, INV_COLOR[s])).join('')}</div>`;
  h += list.length ? '<div class="cols">' + list.map((i) => `<div class="card bar tap" style="border-left-color:${INV_COLOR[invView(i)]}" data-act="openInvoice" data-id="${i.id}"><div class="row between"><b>${esc(clientName(i.client_id))}</b>${badge(STATUS_LABEL[invView(i)], INV_COLOR[invView(i)])}</div>${muted(`${i.period} · vence ${fmtDate(i.due_date)}`, 'mt-s')}<div class="amount">${money(i.total_amount)}</div>${invPaid(i, S.db) > 0 && i.status !== 'PAID' && !i.carried_to ? muted('Abonado ' + money(invPaid(i, S.db)) + ' · balance ' + money(invBalance(i, S.db))) : ''}</div>`).join('') + '</div>' : empty('No hay facturas en esta vista.');
  return { title: 'Facturación', sub: `Periodo ${period}`, right: btn('+ Factura', 'newInvoice', {}, 'sm'), body: invModeSeg() + '<div class="mt"></div>' + h + `<div class="mt"></div>${btn('🎨 Cambiar plantilla de factura y cotización', 'openTemplates', {}, 'sm ghost')}` };
}
function invoiceView(id) {
  const inv = find('invoices', id), c = inv && find('clients', inv.client_id);
  if (!inv || !c) return { title: '—', body: empty('Factura no encontrada.') };
  const h = `<div class="card"><b>${esc(c.name)}</b>${muted('Vence ' + fmtDate(inv.due_date) + (termsLabel(inv.terms) ? ' · ' + termsLabel(inv.terms) : ''))}${inv.status !== 'PAID' && !inv.carried_to ? `<div class="fld mt-s"><label>Condiciones de pago</label><select data-invterms="${inv.id}"><option value="">${inv.terms ? '' : 'Escoge…'}</option>${optList(TERMS, inv.terms)}</select></div>` : ''}<div class="mt-s">${badge(STATUS_LABEL[invView(inv)], INV_COLOR[invView(inv)])}</div></div>
    <h2>Desglose</h2><div class="card">${inv.lines.map((l) => `<div class="row between" style="padding:6px 0"><span>${l.kind === 'FEE' || l.kind === 'VISIT' ? '🗓' : l.kind === 'PART' ? '🔧' : l.kind === 'PREV' ? '↩️' : l.kind === 'CREDIT' ? '💚' : '📋'} ${esc(l.description)}</span><b>${money(l.amount)}</b></div>`).join('')}
    <div class="row between" style="border-top:1px solid var(--border);margin-top:6px;padding-top:8px"><b style="font-size:18px">Total</b><span class="amount">${money(inv.total_amount)}</span></div>${payRows(inv)}</div>
    ${payHistory(inv)}
    <h2>Métodos de pago aceptados</h2>${muted('Toca varios para ofrecerlos todos en la misma factura. El primero que marques es el principal.')}<div class="chips mt-s">${[['ATH_MOVIL', 'ATH Business'], ['ATH_PERSONAL', 'ATH Personal'], ['PAYPAL', 'PayPal'], ['ZELLE', 'Zelle'], ['CHECK', 'Cheque'], ['CASH', 'Efectivo'], ['CARD', 'Tarjeta'], ['STRIPE', 'Stripe'], ['TRANSFER', 'Transf.']].map(([k, l]) => chip(l, invMethods(inv).includes(k), 'togPayment', { id: inv.id, v: k })).join('')}</div>
    <div class="card mt" style="background:#f0f9ff;border-color:${COL.water}">${invMethods(inv).map((m) => `<div class="mt-s"><b>${esc(PAYMENT_LABEL[m] || m)}</b>${m === 'ATH_MOVIL' && athUrl(S.settings) ? `<div><a href="${esc(athUrl(S.settings))}" target="_blank" rel="noopener" style="word-break:break-all">${esc(athUrl(S.settings))}</a></div>` : ''}<div>${esc(paymentInstructions(m, S.settings))}</div></div>`).join('')}</div>
    <div class="mt"></div>${btn('🎨 Personalizar factura y logo', 'openPdfSettings', {}, 'ghost')}
    ${invPhotos(inv, S.db).length ? `<div class="chk mt"><span class="t">📷 Añadir fotos de las visitas (${invPhotos(inv, S.db).length})</span><label class="sw"><input type="checkbox" data-invphotos="${inv.id}"${inv.with_photos ? ' checked' : ''}><i></i></label></div>` : ''}
    ${inv.status === 'DRAFT' ? btn('Eliminar borrador', 'delDraft', { id: inv.id }, 'sm danger') : ''}`;
  const footer = btn('📤 Enviar factura (preferencia del cliente)', 'sendInvoice', { id: inv.id }) + btn('✏️ Cambiar número de factura', 'renumInvoice', { id: inv.id }, 'sm ghost') + (inv.status !== 'PAID' && !inv.carried_to ? btn('💵 Registrar pago / abono', 'payInvoice', { id: inv.id }, 'ok') + btn('✓ Marcar como pagada (todo)', 'markPaid', { id: inv.id }, 'ghost') : '');
  return { title: `Factura ${invNumber(inv, S.db)}`, body: h, footer };
}
function createInvoiceFor(c) {
  const sp = splitProps(c);
  return (sp.length ? sp : [null]).map((p) => createInvoiceOne(c, p)).some(Boolean);
}
function createInvoiceOne(c, prop) {
  const period = todayISO().slice(0, 7);
  if (c.fee_type !== 'PER_SERVICE' && c.fee_type !== 'JOBS' && T('invoices').some((i) => i.client_id === c.id && i.period === period && (!prop || i.property_id === prop.id))) return false;
  const { invoice, itemIds, orderIds, stopIds, carryIds } = buildInvoice(c, S.db, period, todayISO(), prop);
  if (!invoice.newCount) return false;
  delete invoice.newCount;
  if (!prop) delete invoice.property_id;
  const ns = parseInt(S.settings.invoice.nextNo, 10);
  if (ns > 0) { invoice.number = (S.settings.invoice.numPrefix || '') + ns; S.settings.invoice.nextNo = String(ns + 1); }
  else invoice.number = invoice.number.replace(/\d{3}$/, String(T('invoices').filter((i) => i.period === period).length + 1).padStart(3, '0'));
  invoice.terms = c.terms || S.settings.invoice.termsCode || 'NET15';
  invoice.due_date = dueFor(invoice.terms, invoice.issue_date);
  upsert('invoices', invoice);
  carryIds.forEach((id) => upsert('invoices', { ...find('invoices', id), carried_to: invoice.id }));
  itemIds.forEach((id) => upsert('shoppingItems', { ...find('shoppingItems', id), status: 'INVOICED' }));
  orderIds.forEach((id) => upsert('workOrders', { ...find('workOrders', id), status: 'INVOICED' }));
  stopIds.forEach((id) => upsert('stops', { ...find('stops', id), invoice_id: invoice.id }));
  return true;
}

/* =====================================================================
   7. MENSAJERÍA
   ===================================================================== */
const SIGN = '\n\n— Elite Pool Service PR';
const TEMPLATES = [
  { id: 'feriado', label: 'Cambio de ruta (feriado)', subject: 'Aviso de cambio de ruta por día feriado', body: `Hola {nombre}, por el día feriado de esta semana su servicio de piscina se moverá al siguiente día laborable. Gracias por su comprensión.${SIGN}` },
  { id: 'huracan', label: 'Alerta tormenta / huracán', subject: 'Alerta de tormenta: preparación de su piscina', body: `Hola {nombre}, se anticipa mal tiempo en Puerto Rico. Para proteger su piscina: no la vacíe, retire muebles y objetos sueltos del área y, si hay riesgo de inundación, apague los equipos desde el panel eléctrico. Coordinaremos el tratamiento del agua antes y después del evento cuando sea seguro hacerlo.${SIGN}` },
  { id: 'filtros', label: 'Mantenimiento de filtros', subject: 'Recordatorio de mantenimiento de filtros', body: `Hola {nombre}, le recordamos que es momento de la limpieza profunda del filtro de su piscina para mantener el agua cristalina y proteger su equipo. Responda este mensaje para coordinar la fecha.${SIGN}` },
  { id: 'custom', label: 'Mensaje libre', subject: 'Aviso de Elite Pool Service PR', body: 'Hola {nombre}, ' },
];
const AREAS = ['Caguas', 'San Juan', 'Guaynabo', 'Dorado', 'Montehiedra', 'Comercial', 'Residencial', ...DAYS];

function msgRecipients() {
  const a = UI.msg.area.toLowerCase(), di = DAYS.indexOf(UI.msg.area);
  return activeClients().filter((c) => UI.msg.area === 'ALL' || T('properties').some((p) => p.client_id === c.id && p.municipality.toLowerCase() === a) || c.tags.some((t) => t.toLowerCase() === a) || (di >= 0 && T('properties').some((p) => p.client_id === c.id && (p.service_days || []).includes(di))));
}
/** Respaldo ligero (sin los archivos de las fotos, para no agotar la memoria del teléfono) o completo (full=true). */
const photoBytes = () => T('photos').reduce((n, p) => n + (p.uri ? p.uri.length * 0.75 : 0), 0);
const photoMB = () => Math.round(photoBytes() / 1048576);
function backupBlob(full) {
  const db = full ? S.db : { ...S.db, photos: (S.db.photos || []).map((p) => (p.uri ? { ...p, uri: '', uri_omitted: true } : p)) };
  return new Blob([JSON.stringify({ app: 'elite-pool-pwa', format: 1, light: !full, exported_at: new Date().toISOString(), db, settings: S.settings })], { type: 'application/json' });
}
const backupStale = () => !S.lastBackup || Date.now() - new Date(S.lastBackup).getTime() > 2 * 864e5;
/** Servicios terminados desde el último respaldo; avisa al cerrar la ruta del día. */
function dayDoneUnsaved() {
  const t = todayISO(), rs = T('routes').filter((r) => r.date === t).map((r) => r.id), st = T('stops').filter((s) => rs.includes(s.route_id) && s.status !== 'SKIPPED');
  if (!st.length || st.some((s) => s.status !== 'DONE')) return 0;
  const since = S.lastBackup ? new Date(S.lastBackup).getTime() : 0;
  return st.filter((s) => !s.completed_at || new Date(s.completed_at).getTime() > since).length;
}
function markBackup(msg) { S.lastBackup = new Date().toISOString(); persist(); render(); toast(msg); }
async function restoreBackup(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch (e) { return alert('Ese archivo no es un respaldo válido.'); }
  if (!data || data.app !== 'elite-pool-pwa' || !data.db || !Array.isArray(data.db.clients)) return alert('Ese archivo no es un respaldo de Elite Pool Service PR.');
  const n = data.db.clients.length;
  if (!confirm(`Se reemplazarán TODOS los datos actuales por el respaldo (${n} cliente(s), guardado el ${fmtDateTime(data.exported_at)}). ¿Continuar?`)) return;
  if (S.db && !S.loadFailed && (S.db.clients.length || S.db.properties.length)) await idbSet('snap_before_restore', { ts: new Date().toISOString(), db: S.db, settings: S.settings, counts: snapCounts(S.db) });
  S.loadFailed = false; S.db = migrateDb(data.db); S.settings = mergeSettings(data.settings); S.queue = []; S.demoPurged = true; UI.drafts = {}; UI.view = null;
  persist(); makeSnap(true); render(); toast(`Respaldo restaurado: ${n} cliente(s)`);
}
async function openSnaps() {
  openSheet('🛟 Copias internas de seguridad', '<div id="snapbox">Cargando…</div>');
  const keys = (await idbKeys()).filter((k) => /^snap_/.test(k)).sort().reverse(), rows = [];
  for (const k of keys) { const s = await idbGet(k); if (s && s.db) rows.push([k, s]); }
  const b = document.getElementById('snapbox'); if (!b) return;
  b.innerHTML = `${muted('El teléfono guarda una copia por día (las últimas 7). Sirven si la app se vacía o se daña. Si borras los datos del navegador, estas copias también se borran: por eso hay que respaldar fuera del teléfono.')}<div class="mt"></div>` +
    (rows.length ? rows.map(([k, s]) => `<div class="card" style="padding:10px"><b>${esc(k === 'snap_before_restore' ? 'Antes de la última restauración' : fmtDate(k.slice(5)))}</b>${muted(`${s.counts ? s.counts.clients : (s.db.clients || []).length} cliente(s) · ${s.counts ? s.counts.properties : (s.db.properties || []).length} propiedad(es) · ${s.counts ? s.counts.invoices : (s.db.invoices || []).length} factura(s)`)}<div class="mt-s">${btn('Recuperar esta copia', 'snapRestore', { k }, 'sm')}</div></div>`).join('') : muted('Todavía no hay copias. Se crea una la primera vez que abres la app cada día.')) + `<div class="mt-s"></div>${btn('Cerrar', 'closeSheet')}`;
}
/* ---------- Gastos: recibos con lectura automática ---------- */
const expRange = () => {
  const per = UI.expPer || 'month', m = UI.expMonth || todayISO().slice(0, 7), y = m.slice(0, 4);
  if (per === 'all') return { from: '0000-01-01', to: '9999-12-31', label: 'Todo el historial' };
  if (per === 'year') return { from: `${y}-01-01`, to: `${y}-12-31`, label: `Año ${y}` };
  const MN = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  return { from: `${m}-01`, to: `${m}-31`, label: `${MN[+m.slice(5) - 1]} ${y}` };
};
function expensesTab() {
  const R = expRange(), sm = expenseSummary(S.db, R.from, R.to), per = UI.expPer || 'month';
  const cobrado = r2(T('payments').filter((p) => p.date >= R.from && p.date <= R.to).reduce((s, p) => s + (+p.amount || 0), 0));
  let h = invModeSeg() + `<div class="mt"></div>${seg(per, [['month', 'Mes'], ['year', 'Año'], ['all', 'Todo']], 'expPer')}`;
  if (per !== 'all') h += `<div class="row between mt-s">${btn('◀', 'expShift', { d: -1 }, 'sm ghost')}<b>${esc(R.label)}</b>${btn('▶', 'expShift', { d: 1 }, 'sm ghost')}</div>`;
  h += `<div class="mt"></div><label class="btn dark" style="display:flex;align-items:center;justify-content:center;min-height:48px;cursor:pointer">📷 Escanear recibo<input type="file" accept="image/*" capture="environment" data-expfile="1" hidden></label><div class="mt-s"></div>${btn('✍️ Añadir gasto a mano', 'expManual', {}, 'ghost')}`;
  h += `<div class="row mb mt"><div class="card grow" style="margin:0">${muted('Gastos')}<div class="big" style="color:${COL.bad}">${money(sm.total)}</div></div><div class="card grow" style="margin:0">${muted('IVU pagado')}<div class="big">${money(sm.tax)}</div></div></div>
    <div class="row mb"><div class="card grow" style="margin:0">${muted('Cobrado')}<div class="big" style="color:${COL.ok}">${money(cobrado)}</div></div><div class="card grow" style="margin:0">${muted('Cobrado − gastos')}<div class="big">${money(cobrado - sm.total)}</div></div></div>`;
  if (sm.types.length) {
    h += `<h2>🧪 Compras por producto</h2><div class="card">` + sm.types.map((t) => `<div class="row between" style="padding:6px 0;border-bottom:1px solid var(--border)"><div class="grow"><b>${esc(t.type)}</b>${muted(`${t.units} unidad(es)${measureLabel(t.measure) ? ' · ' + measureLabel(t.measure) : ''} · ${t.receipts} recibo(s)`)}</div><b>${money(t.amount)}</b></div>`).join('') + `</div>`;
    h += `<h2>📊 Por categoría</h2><div class="card">` + sm.cats.map((c) => `<div class="row between" style="padding:5px 0"><span>${esc(c.cat)}</span><b>${money(c.amount)}</b></div>`).join('') + `</div>`;
  }
  h += `<h2>🧾 Recibos (${sm.list.length})</h2>` + (sm.list.length ? sm.list.slice().sort((x, y) => y.date.localeCompare(x.date)).map((e) => `<div class="card" data-act="expOpen" data-id="${e.id}" style="cursor:pointer"><div class="row between"><div><b>${esc(e.vendor || 'Sin comercio')}</b>${muted(fmtDate(e.date) + ' · ' + (e.items || []).length + ' renglón(es)' + (e.photo ? ' · 📷' : ''))}</div><b>${money(e.total)}</b></div></div>`).join('') : empty('Aún no hay recibos en este período. Toma la foto de un recibo para empezar.'));
  h += muted('La lectura automática puede equivocarse: revisa siempre los datos antes de guardar. Esto es un registro de control, no sustituye a tu contador.', 'mt');
  return { title: 'Gastos', sub: R.label, right: '', body: h };
}
async function loadOcr() {
  if (window.Tesseract) return;
  await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js'; s.onload = res; s.onerror = () => rej(new Error('No se pudo descargar el lector')); document.head.appendChild(s); setTimeout(() => rej(new Error('Tiempo agotado')), 45000); });
}
async function ocrNative(file, onProg) {
  onProg('Leyendo el texto con el lector de Android…');
  let bmp; try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { bmp = await createImageBitmap(file); }
  const sc = Math.min(1, 2200 / Math.max(bmp.width, bmp.height)), cv = document.createElement('canvas');
  cv.width = Math.round(bmp.width * sc); cv.height = Math.round(bmp.height * sc);
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  const b64 = cv.toDataURL('image/jpeg', 0.92).split(',')[1];
  return rowsFromBoxes(await window.EP_NATIVE.ocr(b64));
}
async function ocrImage(file, onProg) {
  if (window.EP_NATIVE && window.EP_NATIVE.ocr) { try { const t = await ocrNative(file, onProg); if (t && t.trim().length > 15) return t; } catch (e) { /* si falla, usa el lector de internet */ } }
  await loadOcr();
  let bmp; try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { bmp = await createImageBitmap(file); }
  const sc = Math.min(1, 1800 / Math.max(bmp.width, bmp.height)), cv = document.createElement('canvas');
  cv.width = Math.round(bmp.width * sc); cv.height = Math.round(bmp.height * sc);
  const cx = cv.getContext('2d'); cx.drawImage(bmp, 0, 0, cv.width, cv.height);
  const im = cx.getImageData(0, 0, cv.width, cv.height), d = im.data; let lo = 255, hi = 0;
  for (let i = 0; i < d.length; i += 4) { const g = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) | 0; d[i] = d[i + 1] = d[i + 2] = g; if (g < lo) lo = g; if (g > hi) hi = g; }
  const k = hi > lo ? 255 / (hi - lo) : 1; for (let i = 0; i < d.length; i += 4) { const g = Math.max(0, Math.min(255, (d[i] - lo) * k)); d[i] = d[i + 1] = d[i + 2] = g; }
  cx.putImageData(im, 0, 0);
  const r = await window.Tesseract.recognize(cv, 'spa+eng', { logger: (m) => { if (m.status === 'recognizing text') onProg(`Leyendo el texto… ${Math.round(m.progress * 100)}%`); else onProg('Preparando el lector… ' + (m.status || '')); } });
  return r.data.text || '';
}
async function scanReceipt(file) {
  openSheet('📷 Leyendo recibo', '<div id="ocrmsg" class="big" style="font-size:16px">Preparando…</div>' + muted('En la app instalada usa el lector de Android (sin internet). En el navegador descarga un lector la primera vez: necesita internet y puede tardar un minuto.', 'mt-s'));
  const say = (m) => { const e = document.getElementById('ocrmsg'); if (e) e.textContent = m; };
  let photo = null, text = '', note = '';
  try { photo = await processRef(file, 1400); } catch (e) { closeSheet(); return alert('No se pudo leer la imagen: ' + e.message); }
  try { text = await ocrImage(file, say); } catch (e) { note = 'No pude leer el recibo automáticamente (' + e.message + '). Llena los datos a mano; la foto queda guardada.'; }
  const p = parseReceipt(text);
  if (!note && !p.items.length) note = 'Leí muy poco del recibo. Revisa y completa los datos.';
  UI.xd = { id: null, date: p.date || todayISO(), vendor: p.vendor, subtotal: p.subtotal != null ? String(p.subtotal) : '', tax: p.tax != null ? String(p.tax) : '', total: p.total != null ? String(p.total) : '', method: p.method || '', note: '', photo, raw: text, items: p.items.map((i) => ({ ...i, qty: String(i.qty), amount: String(i.amount) })), warn: note };
  renderX();
}
const xTypeSel = (i, cur) => `<select data-xlt="${i}">${EXP_CATS.map((c) => `<optgroup label="${c}">${EXP_TYPES[c].map((t) => `<option${t === cur ? ' selected' : ''}>${esc(t)}</option>`).join('')}</optgroup>`).join('')}</select>`;
function renderX() {
  const X = UI.xd, sum = r2(X.items.reduce((s, i) => s + (+i.amount || 0), 0)), sub = X.subtotal === '' ? sum : +X.subtotal;
  const mismatch = Math.abs(sum - sub) > 0.05, chk = X.total !== '' && Math.abs(r2(sub + (+X.tax || 0)) - +X.total) > 0.05;
  openSheet(X.id ? '🧾 Recibo' : '🧾 Revisar recibo', `${X.warn ? `<div class="card" style="border-left:6px solid ${COL.warn}">${esc(X.warn)}</div>` : ''}
    ${X.photo ? `<img src="${X.photo.uri}" style="width:100%;max-height:150px;object-fit:contain;border-radius:8px;background:#f1f5f9">` : ''}
    <div class="row mt-s"><div class="grow">${fld('Comercio', `<input data-xf="vendor" value="${esc(X.vendor)}" placeholder="Ej. Home Depot">`)}</div><div style="width:150px">${fld('Fecha', `<input type="date" data-xf="date" value="${esc(X.date)}">`)}</div></div>
    <h2>Renglones del recibo</h2>
    ${X.items.map((it, i) => `<div class="card" style="padding:10px"><div class="fld"><input data-xl="${i}:desc" value="${esc(it.desc)}" placeholder="Producto"></div><div class="row" style="align-items:center"><div class="fld" style="width:80px"><input data-xl="${i}:qty" inputmode="decimal" value="${esc(it.qty)}" placeholder="Cant."></div><div class="fld grow"><input data-xl="${i}:amount" inputmode="decimal" value="${esc(it.amount)}" placeholder="Monto $"></div>${btn('✕', 'xDelLine', { i }, 'sm ghost')}</div><div class="fld">${xTypeSel(i, it.type)}</div></div>`).join('') || muted('Sin renglones.')}
    ${btn('+ Añadir renglón', 'xAddLine', {}, 'ghost')}
    <h2>Totales</h2>
    <div class="row"><div class="grow">${fld('Subtotal', `<input inputmode="decimal" data-xf="subtotal" value="${esc(X.subtotal)}" placeholder="${sum.toFixed(2)}">`)}</div><div class="grow">${fld('IVU', `<input inputmode="decimal" data-xf="tax" value="${esc(X.tax)}">`)}</div><div class="grow">${fld('Total', `<input inputmode="decimal" data-xf="total" value="${esc(X.total)}">`)}</div></div>
    ${mismatch ? `<div style="color:${COL.warn}">⚠️ Los renglones suman ${money(sum)} y el subtotal dice ${money(sub)}. Falta o sobra algún renglón.</div>` : ''}${chk ? `<div style="color:${COL.warn}">⚠️ Subtotal + IVU no da el total del recibo.</div>` : ''}
    ${btn('Recalcular totales con los renglones', 'xRecalc', {}, 'ghost sm')}
    ${fld('Método de pago', `<select data-xf="method"><option value="">—</option>${Object.entries(PAY_METHODS).map(([k, v]) => `<option value="${k}"${X.method === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>`)}
    ${fld('Nota (opcional)', `<input data-xf="note" value="${esc(X.note)}" placeholder="Ej. para la piscina de Ana">`)}
    ${X.raw ? `<details class="mt-s"><summary class="muted">Ver texto leído de la foto</summary><pre style="white-space:pre-wrap;font-size:11px">${esc(X.raw)}</pre></details>` : ''}
    <div class="btns mt">${btn('Guardar recibo', 'xSave', {})}${X.id ? btn('Eliminar', 'xDel', {}, 'ghost danger') : ''}</div>`, true);
  UI.xOpen = true;
}
function openExpense(e) {
  UI.xd = { ...JSON.parse(JSON.stringify(e)), items: (e.items || []).map((i) => ({ ...i, qty: String(i.qty), amount: String(i.amount) })), subtotal: String(e.subtotal ?? ''), tax: String(e.tax ?? ''), total: String(e.total ?? ''), warn: '' };
  renderX();
}
function msgTab() {
  const M = UI.msg, tpl = TEMPLATES.find((t) => t.id === M.tpl);
  if (M.subject === null) { M.subject = tpl.subject; M.body = tpl.body; }
  const act = activeClients(), combo = (ch, f) => act.filter((c) => c.dispatch_channel_pref === ch && c.dispatch_format_pref === f).length;
  const rec = msgRecipients();
  let h = `<h2>Documentos PDF</h2><div class="card">Logo, datos del negocio, <b>plantilla de factura y cotización</b> y qué secciones salen en cada PDF.${S.settings.logo ? muted('Logo cargado ✓', 'mt-s') : ''}<div class="mt-s"></div>${btn('🎨 Personalizar PDF y logo', 'openPdfSettings', {}, 'ghost')}</div>
    <h2>Motor de envío híbrido</h2><div class="card">Cada informe y factura sale por el canal (WhatsApp / Email / Ambos) y en el formato (PDF / Texto / Ambos) guardados en la ficha del cliente.
    ${muted('Clientes activos por preferencia', 'mt-s')}${['WHATSAPP', 'EMAIL', 'BOTH'].map((ch) => `<div>${{ WHATSAPP: 'WhatsApp', EMAIL: 'Email', BOTH: 'Ambos' }[ch]}: PDF ${combo(ch, 'PDF')} · Texto ${combo(ch, 'TEXT')} · Ambos ${combo(ch, 'BOTH')}</div>`).join('')}</div>
    <h2>Aviso masivo</h2>${muted('Plantilla', 'mb')}<div class="chips">${TEMPLATES.map((t) => chip(t.label, M.tpl === t.id, 'setTpl', { id: t.id })).join('')}</div>
    ${muted('Audiencia (zona, etiqueta o día de servicio)', 'mb')}<div class="chips">${chip('Todos', M.area === 'ALL', 'setArea', { v: 'ALL' })}${AREAS.map((a) => chip(a, M.area === a, 'setArea', { v: a })).join('')}</div>
    ${fld('Asunto (email)', input('m_subject', M.subject))}${fld('Mensaje ({nombre} se reemplaza por el nombre)', `<textarea id="m_body" style="min-height:140px">${esc(M.body)}</textarea>`)}
    <b>Destinatarios (${rec.length})</b><div class="mt-s"></div>`;
  h += rec.length ? rec.map((c) => `<div class="card"><div class="row"><div class="grow"><b>${M.sent[c.id] ? '✅ ' : ''}${esc(c.name)}</b>${muted(esc(prefText(c).split(' · ')[0]))}</div>${btn(M.sent[c.id] ? 'Reenviar' : 'Enviar', 'sendBroadcast', { id: c.id }, 'sm' + (M.sent[c.id] ? ' ghost' : ''))}</div></div>`).join('') : empty('Ningún cliente activo coincide con esta audiencia.');
  h += muted('El teléfono abre WhatsApp / Correo con el mensaje listo para cada cliente; hay que tocar «enviar» en cada uno.');
  const log = [...T('dispatchLog')].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);
  h += '<h2>Últimos envíos</h2>' + (log.length ? log.map((l) => `<div class="card"><b>${esc(l.who || clientName(l.client_id))}</b>${muted(`${{ REPORT: 'Informe', INVOICE: 'Factura', BROADCAST: 'Aviso', QUOTE: 'Cotización', STATEMENT: 'Estado de cuenta' }[l.kind]} · ${l.channel} · ${l.format} · ${fmtDateTime(l.at)}`)}</div>`).join('') : empty('Aún no hay envíos registrados.'));
  h += notifCard();
  h += driveCard();
  h += `<h2>💾 Respaldo de datos</h2><div class="card">Tus datos viven solo en este teléfono. Guarda un respaldo seguido (y súbelo a Drive o envíatelo por WhatsApp/correo).
    <div class="mt-s" style="font-weight:700;color:${backupStale() ? COL.warn : COL.ok}">${S.lastBackup ? 'Último respaldo: ' + fmtDateTime(S.lastBackup) : 'Aún no has hecho ningún respaldo'}</div>
    <div class="mt-s"></div>${btn('💾 Guardar respaldo en el teléfono', 'backupJson')}<div class="mt-s"></div>${btn('📤 Enviar / guardar en Drive o WhatsApp', 'shareBackup', {}, 'ghost')}<div class="mt-s"></div>${btn('📷 Enviar fotos a Drive (manual)', 'photosOpen', {}, 'ghost')}<div class="mt-s"></div>${btn('📦 Respaldo completo con fotos (pesado)', 'backupFull', {}, 'ghost')}<div class="mt-s"></div>${btn('📊 Exportar a Excel (.xlsx)', 'exportXlsx', {}, 'ghost')}
    ${muted(`El archivo .json es el respaldo (clientes, historial, facturas, logo) y se puede restaurar. NO lleva las fotos, porque pesan mucho (ahora ~${photoMB()} MB) y pueden trabar el teléfono: las fotos van a Drive por cliente y fecha, o con «Enviar fotos». El Excel es para consultar o imprimir: clientes, facturas y lecturas.`, 'mt-s')}
    <div class="mt"></div><label class="btn ghost">♻️ Restaurar desde un respaldo (.json)<input type="file" accept=".json,application/json" hidden data-restore="1"></label></div>
    <h2>🔒 Clave de acceso</h2><div class="card">${S.lock ? `<b style="color:${COL.ok}">● Clave activa</b>${muted('Bloquear la app después de salir por:', 'mt-s')}<div class="chips mt-s">${AUTO_OPTS.map(([v, l]) => chip(l, (S.lock.auto ?? 5) === v, 'setAutoLock', { v })).join('')}</div>${UI.bioOk ? `<div class="chk mt-s"><span class="t">Entrar con huella dactilar</span><label class="sw"><input type="checkbox" data-biotog="1"${S.lock.bio ? ' checked' : ''}><i></i></label></div>${muted('La clave sigue funcionando siempre como respaldo.')}` : ''}${btn('🔒 Bloquear ahora', 'lockNow', {}, 'dark')}<div class="btns"><button class="btn sm ghost" data-act="openPinSetup">Cambiar clave</button><button class="btn sm ghost" data-act="openPinRemove">Quitar clave</button></div>` : `Pide una clave de 4 a 6 números cada vez que se abre la app, para que nadie más haga cambios.<div class="mt-s"></div>${btn('Crear clave', 'openPinSetup', {}, 'dark')}`}
    ${muted('Es una protección sencilla contra curiosos: no cifra los datos. Mantén también el bloqueo de pantalla del teléfono.', 'mt-s')}</div>
    <h2>Sistema y sincronización</h2><div class="card"><b style="color:${online() ? COL.ok : COL.warn}">${online() ? '● En línea' : '● Modo offline'}</b>${muted(`${S.queue.length} cambio(s) pendientes · Última sincronización: ${S.lastSync ? fmtDateTime(S.lastSync) : 'nunca'}`)}
    <div class="row between mt"><span>Simular modo sin conexión (prueba)</span><label class="sw"><input type="checkbox" data-sim="1"${UI.simOffline ? ' checked' : ''}><i></i></label></div>
    <div class="mt"></div>${btn(UI.syncing ? 'Sincronizando…' : 'Sincronizar ahora', 'syncNow', {}, 'ghost')}${muted('Versión de la app: ' + APP_VERSION + (UI.apk ? ' · APK ' + UI.apk : ''), 'mt-s')}${UI.installEvt ? '<div class="mt-s"></div>' + btn('📲 Instalar app en este teléfono', 'install', {}, 'dark') : ''}</div>`;
  const SET_TABS = [['negocio', '🏢', 'Negocio'], ['facturas', '🧾', 'Facturas'], ['cotiz', '📝', 'Cotizaciones'], ['informe', '📄', 'Informes'], ['quimicos', '🧪', 'Químicos'], ['tareas', '✅', 'Tareas'], ['mensajes', '💬', 'Mensajes'], ['avisos', '🔔', 'Avisos'], ['respaldo', '💾', 'Respaldo'], ['sistema', '⚙️', 'Sistema']];
  const groups = pdfGroups();
  groups.tareas = taskLibCard();
  h.split(/(?=<h2)/).forEach((part) => {
    const t = part.replace(/<[^>]+>/g, '').slice(0, 30);
    const k = /^Documentos PDF/.test(t) ? null : /Motor|Aviso masivo|Últimos envíos/.test(t) ? 'mensajes' : /Aviso diario/.test(t) ? 'avisos' : /Respaldo/.test(t) ? 'respaldo' : /Clave|Sistema/.test(t) ? 'sistema' : null;
    if (k) groups[k] = (groups[k] || '') + part;
  });
  const st = SET_TABS.some((x) => x[0] === UI.setTab) ? UI.setTab : 'negocio';
  let out = `<div class="chips mb">${SET_TABS.map(([k, i, l]) => chip(i + ' ' + l, st === k, 'setTab', { v: k })).join('')}</div>` + (groups[st] || '');
  if (st === 'facturas') out += `<div class="btns mt">${btn('👁 Ver factura de ejemplo', 'previewPdf', { kind: 'invoice' }, 'ghost')}</div>`;
  if (st === 'informe') out += `<div class="btns mt">${btn('👁 Ver informe de ejemplo', 'previewPdf', { kind: 'report' }, 'ghost')}</div>`;
  return { title: 'Ajustes', sub: SET_TABS.find((x) => x[0] === st)[2], body: out };
}

/* =====================================================================
   Envío en 1 toque (hoja de despacho)
   ===================================================================== */
function openDispatch(clientId, kind, doc, opts = {}) {
  const c = opts.pseudo || find('clients', clientId);
  if (!c || !doc) return;
  UI.dispatch = { pseudo: opts.pseudo || null, clientId, kind, doc, forceFormat: opts.forceFormat || null, channel: c.dispatch_channel_pref, format: opts.forceFormat || c.dispatch_format_pref, done: [], edit: false, after: opts.after || null };
  renderDispatch();
  execDispatch(0); // misma pulsación del usuario: necesario para abrir WhatsApp / compartir
}
const dispActions = () => planDispatch(UI.dispatch.channel, UI.dispatch.forceFormat || UI.dispatch.format, !!(UI.dispatch.doc.photos && UI.dispatch.doc.photos.length));
async function execDispatch(i) {
  const D = UI.dispatch, a = D && dispActions()[i];
  if (!a) return;
  try {
    const r = await runAction(a, D.pseudo || find('clients', D.clientId), D.doc);
    if (UI.dispatch !== D) return;
    if (r !== 'cancelled' && !D.done.includes(a.id)) {
      const first = D.done.length === 0;
      D.done.push(a.id);
      upsert('dispatchLog', { id: uid('dl'), client_id: D.clientId || null, who: D.pseudo ? D.pseudo.name : undefined, kind: D.kind, channel: a.channel, format: a.format, at: new Date().toISOString(), summary: D.doc.title });
      if (first && D.after) D.after();
    }
    if (r === 'downloaded') toast('PDF descargado: adjúntalo desde tus descargas');
    renderDispatch();
  } catch (e) { alert('No se pudo enviar: ' + e.message); }
}
function renderDispatch() {
  const D = UI.dispatch;
  if (!D) return;
  const c = D.pseudo || find('clients', D.clientId), acts = dispActions(), rem = acts.findIndex((a) => !D.done.includes(a.id));
  const html = `<div class="card">${muted('Preferencia guardada del cliente')}<b>${esc(prefText({ ...c, dispatch_format_pref: D.forceFormat || c.dispatch_format_pref }))}</b></div>
    ${acts.map((a, i) => `<div class="row mb"><span class="grow"><b>${D.done.includes(a.id) ? '✅ ' : i + 1 + '. '}${esc(a.label)}</b></span>${btn(D.done.includes(a.id) ? 'Reenviar' : 'Enviar', 'dispSend', { i }, 'sm' + (D.done.includes(a.id) ? ' ghost' : ''))}</div>`).join('')}
    ${rem >= 0 && D.done.length ? btn('Siguiente: ' + esc(acts[rem].label), 'dispSend', { i: rem }) : ''}${rem < 0 && acts.length ? btn('Listo', 'closeSheet', {}, 'ok') : ''}
    <div class="mt"></div>${D.edit ? `${muted('Canal (solo este envío)')}${seg(D.channel, CHANNELS, 'dispChannel')}${D.forceFormat ? '' : `<div class="mt"></div>${muted('Formato (solo este envío)')}${seg(D.format, FORMATS, 'dispFormat')}`}` : btn('Cambiar solo por esta vez', 'dispEdit', {}, 'sm ghost')}`;
  openSheet(`Enviar a ${c.name}`, html, true);
}

/* =====================================================================
   Shell, vistas y render
   ===================================================================== */
const TAB_FN = { routes: routesTab, clients: clientsTab, chem: chemTab, orders: ordersTab, shop: shopTab, invoices: invoicesTab, msg: msgTab };

/* =====================================================================
   Personalizar PDF (logo, datos del negocio y secciones)
   ===================================================================== */
const INV_OPTS = [['logo', 'Logo'], ['showName', 'Nombre del negocio junto al logo (apágalo si tu logo ya trae el nombre)'], ['bizInfo', 'Datos del negocio (dirección, teléfono, correo)'], ['number', 'Número de factura'], ['dates', 'Fechas de emisión y vencimiento'], ['clientInfo', 'Datos del cliente'], ['itemType', 'Columna «Tipo» (servicio / pieza / orden)'], ['subtotals', 'Subtotales por categoría'], ['payBox', 'Recuadro del método de pago'], ['instructions', 'Instrucciones de pago'], ['terms', 'Términos y condiciones'], ['stamp', 'Sello PAGADA / VENCIDA'], ['footer', 'Pie de página']];
const REP_OPTS = [['logo', 'Logo'], ['showName', 'Nombre del negocio junto al logo (apágalo si tu logo ya trae el nombre)'], ['bizInfo', 'Datos del negocio'], ['clientBlock', 'Datos del cliente y visita'], ['times', 'Hora de entrada y salida'], ['tech', 'Nombre del técnico'], ['readings', 'Tabla de lecturas químicas'], ['ideal', 'Rango ideal'], ['previous', 'Lectura de la visita anterior'], ['summary', 'Resumen de alertas'], ['doses', 'Productos químicos aplicados'], ['equipment', 'Equipos de la piscina'], ['checklist', 'Trabajo realizado'], ['notes', 'Observaciones'], ['parts', 'Piezas requeridas'], ['photos', 'Fotos antes / después'], ['footer', 'Pie de página']];
const getPath = (o, path) => path.split('.').reduce((a, k) => (a ? a[k] : undefined), o);
const setPath = (o, path, v) => { const ks = path.split('.'), last = ks.pop(); let t = o; ks.forEach((k) => { t = t[k]; }); t[last] = v; };
function pdfParts() {
  const st = S.settings, tgl = (grp, list) => list.map(([k, l]) => `<div class="chk"><span class="t">${esc(l)}</span><label class="sw"><input type="checkbox" data-set="${grp}.${k}"${st[grp][k] ? ' checked' : ''}><i></i></label></div>`).join('');
  const tx = (path, label, ph = '') => fld(label, `<input data-setv="${path}" value="${esc(getPath(st, path) || '')}" placeholder="${esc(ph)}">`);
  const body = `<h2>Logo</h2><div class="card">${st.logo ? `<div style="background:#fff;border:1px solid var(--border);border-radius:12px;padding:10px;text-align:center"><img src="${st.logo.data}" alt="Logo" style="max-width:100%;max-height:110px"></div><div class="btns"><label class="btn sm ghost">Cambiar logo<input type="file" accept="image/*" hidden data-logo="1"></label>${btn('Quitar', 'delLogo', {}, 'sm danger')}</div>` : `${muted('Sube tu logo (PNG o JPG). Se reduce y se guarda en el teléfono.')}<div class="mt-s"></div><label class="btn">📷 Subir logo<input type="file" accept="image/*" hidden data-logo="1"></label>`}
    ${muted('El logo sale en la factura. En el informe de servicio se activa con su propio interruptor.', 'mt-s')}</div>
    <h2>💳 Cobros y métodos de pago</h2><div class="card">${fld('Enlace de pago ATH Móvil Business', `<input data-setv="pay.athLink" type="url" inputmode="url" autocapitalize="off" value="${esc(st.pay.athLink)}" placeholder="https://…">`)}${tx('pay.athPhone', 'Número ATH Móvil Business (opcional)', '939-405-7458')}${tx('pay.athPersonalPhone', 'Número ATH Móvil personal (opcional)', '787-000-0000')}${tx('pay.paypal', 'PayPal: correo o enlace paypal.me (opcional)', 'correo@ejemplo.com')}${tx('pay.zelle', 'Zelle: correo o teléfono (opcional)', '787-000-0000')}${tx('pay.checkTo', 'Cheques a nombre de (opcional)', 'Elite Pool Service PR')}${tx('pay.bankInfo', 'Datos para transferencia bancaria (opcional)', 'Banco, ruta y cuenta')}${muted('El número personal se usa cuando eliges «ATH Personal» como método en una factura, para saber a cuál cuenta enviaron el dinero. Pega aquí tu enlace de ATH Móvil Business. Sale en la factura (PDF clicable y texto de WhatsApp) y en la pantalla de la factura. Si lo dejas vacío, solo se muestra el número.')}${st.pay.athLink ? `<div class="mt-s"><a href="${esc(athUrl(st))}" target="_blank" rel="noopener">Probar enlace ↗</a></div>` : ''}</div>
    <h2>👷 Equipo de trabajo</h2><div class="card">${tx('biz.team', 'Nombres separados por coma', 'Carlos, Luis')}${muted('Se usan en Compras para asignar quién compra o instala cada pieza. Si trabajas solo, déjalo con un nombre.')}</div>
    <h2>Datos del negocio</h2><div class="card">${tx('biz.name', 'Nombre')}${tx('biz.tagline', 'Lema (opcional)', 'Mantenimiento de piscinas')}${tx('biz.address', 'Dirección', 'Caguas, Puerto Rico')}${tx('biz.phone', 'Teléfono')}${tx('biz.email', 'Correo')}${tx('biz.regId', 'Registro / Núm. comerciante (opcional)')}${tx('biz.tech', 'Técnico por defecto (informe)')}</div>
    <h2>🧪 Productos químicos que uso</h2><div class="card">${chemSelects(chemPrefs(st.chem), 'data-setv-chem')}${muted('Son los productos predeterminados para calcular dosis. Cada propiedad puede tener los suyos (botón 🧪 en la propiedad).', 'mt-s')}</div>
    <h2>🎯 Valores meta predeterminados</h2><div class="card"><div class="g2">${PARAMS.map((p) => fld(p.label, `<input data-setv="targets.${p.key}" inputmode="decimal" value="${esc(st.targets[p.key])}">`)).join('')}</div></div>
    <h2 id="tpl_sec">🎨 Plantilla de factura y cotización</h2><div class="card"><div class="tplgrid">${DOC_TEMPLATES.map(([k, n, d]) => `<button class="tplc${st.invoice.template === k ? ' on' : ''}" data-act="setTemplate" data-v="${k}" style="--c:${esc(st.invoice.accent || '#0284c7')}">${tplMini(k)}<b>${n}</b><span>${d}</span></button>`).join('')}</div>
    ${muted('Color de acento', 'mt')}<div class="chips mt-s">${ACCENTS.map((c) => `<button class="swatch${(st.invoice.accent || '#0284c7') === c ? ' on' : ''}" data-act="setAccent" data-v="${c}" style="background:${c}" aria-label="${c}"></button>`).join('')}</div>${muted('Usa «👁 Factura» abajo para ver cómo queda.', 'mt-s')}</div>
    <h2>📐 Distribución de la factura</h2><div class="card"><div class="tplgrid">${INV_LAYOUTS.map(([k, n, d]) => `<button class="tplc${(INV_LAYOUTS.some((x) => x[0] === st.invoice.layout) ? st.invoice.layout : 'twocol') === k ? ' on' : ''}" data-act="setLayout" data-v="${k}" style="--c:${esc(st.invoice.accent || '#0284c7')}">${layMini(k)}<b>${n}</b><span>${d}</span></button>`).join('')}</div>
    <div class="fld mt"><label>Numeración de facturas: próximo número (vacío = automático)</label><input data-setv="invoice.nextNo" type="number" inputmode="numeric" min="1" value="${esc(st.invoice.nextNo || '')}" placeholder="Ej.: 1000"></div><div class="fld"><label>Prefijo (opcional)</label><input data-setv="invoice.numPrefix" value="${esc(st.invoice.numPrefix || '')}" placeholder="Ej.: F-"></div>${muted('Escribe el número con el que quieres que arranque la próxima factura y de ahí sigue sumando de 1 en 1 (ej.: 1000, 1001, 1002…). Las facturas ya creadas no cambian; a cada una puedes cambiarle el número desde su pantalla.')}
    <div class="fld mt"><label>Condiciones de pago por defecto (se pueden cambiar en cada factura)</label><select data-setv="invoice.termsCode">${optList(TERMS, st.invoice.termsCode || 'NET15')}</select></div>${muted('«Vence a la entrega» = vence el mismo día que se emite. «Fin de mes» = último día del mes de emisión. Se muestra en la factura y en el mensaje.', 'mt-s')}</div>
    <h2>🧾 Recibo de pago</h2><div class="card">${tgl('receipt', [['ask', 'Ofrecer enviar un recibo al marcar pagada / registrar un pago']])}${fld('Mensaje al final del recibo', `<input data-setv="receipt.msg" value="${esc(st.receipt.msg)}">`)}${muted('Al registrar un pago se abre el envío con el recibo listo (PDF o texto, según la preferencia del cliente). Solo tocas Enviar. Si lo apagas, puedes enviarlo con el botón 🧾 de cada pago.', 'mt-s')}</div>
    <h2>📝 Cotizaciones</h2><div class="card">${fld('Días de vigencia por defecto', `<input data-setv="quote.validDays" inputmode="numeric" value="${esc(st.quote.validDays)}">`)}${fld('Condiciones (salen al final del PDF)', `<textarea data-setv="quote.terms" style="min-height:70px">${esc(st.quote.terms)}</textarea>`)}${fld('Por qué elegirnos (una razón por línea; revísalas: que sean ciertas para tu negocio)', `<textarea data-setv="quote.why" style="min-height:110px">${esc(st.quote.why)}</textarea>`)}${fld('Texto del pie', `<input data-setv="quote.footerText" value="${esc(st.quote.footerText)}">`)}<div class="chk"><span class="t">Línea de firma «Aceptada por»</span><label class="sw"><input type="checkbox" data-set="quote.accept"${st.quote.accept ? ' checked' : ''}><i></i></label></div></div>
    <h2>🧾 Factura — qué incluir</h2><div class="card">${tgl('auto', [['invoices', 'Crear sola la factura de cuota mensual el último día de servicio del mes (desactivado por defecto; normalmente generas tú la factura desde el cliente)']])}${tgl('invoice', INV_OPTS)}
    ${fld('Términos', `<textarea data-setv="invoice.termsText" style="min-height:70px">${esc(st.invoice.termsText)}</textarea>`)}${fld('Texto del pie', `<input data-setv="invoice.footerText" value="${esc(st.invoice.footerText)}">`)}</div>
    <h2>📄 Informe de servicio — qué incluir</h2><div class="card">${tgl('report', REP_OPTS)}
    ${fld('Texto del pie', `<input data-setv="report.footerText" value="${esc(st.report.footerText)}">`)}</div>
    ${btn('Restaurar opciones originales', 'resetPdf', {}, 'sm ghost')}`;
  const footer = `<div class="btns" style="margin-top:0">${btn('👁 Factura', 'previewPdf', { kind: 'invoice' })}${btn('👁 Informe', 'previewPdf', { kind: 'report' }, 'ghost')}</div>`;
  return { body, footer };
}
function pdfGroups() {
  const g = { negocio: '', facturas: '', cotiz: '', informe: '', quimicos: '' }; let cur = 'negocio';
  pdfParts().body.split(/(?=<h2)/).forEach((part) => {
    const t = part.replace(/<[^>]+>/g, '').slice(0, 45);
    if (/^Logo|Equipo de trabajo|Datos del negocio/.test(t)) cur = 'negocio';
    else if (/Productos químicos|Valores meta/.test(t)) cur = 'quimicos';
    else if (/ATH|Plantilla|Distribución|Recibo de pago|Factura — qué incluir/.test(t)) cur = 'facturas';
    else if (/Cotizaciones/.test(t)) cur = 'cotiz';
    else if (/Informe de servicio/.test(t)) cur = 'informe';
    g[cur] += part;
  });
  return g;
}
function pdfView() { const p = pdfParts(); return { title: 'Ajustes, equipo y PDF', ...p }; }

/* =====================================================================
   Cotizaciones
   ===================================================================== */
const Q_COLOR = { DRAFT: COL.pending, SENT: COL.water, APPROVED: COL.ok, REJECTED: COL.bad, EXPIRED: COL.warn };
const invModeSeg = () => seg(UI.invMode || 'invoices', [['invoices', '🧾 Facturas'], ['quotes', '📝 Cotizaciones'], ['expenses', '💸 Gastos'], ['reports', '📊 Reportes']], 'setInvMode');
function quotesTab() {
  const f = UI.qFilter || 'ALL', all = T('quotes');
  const list = all.filter((q) => f === 'ALL' || quoteStatus(q) === f).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const sum = (arr) => arr.reduce((s, q) => s + quoteTotals(q).total, 0);
  const pend = all.filter((q) => ['DRAFT', 'SENT'].includes(quoteStatus(q))), won = all.filter((q) => q.status === 'APPROVED');
  const daysAgo = (iso) => Math.floor((Date.now() - new Date(iso).getTime()) / 864e5);
  const follow = all.filter((q) => quoteStatus(q) === 'SENT' && daysAgo(q.sent_at || q.created_at) >= 3 && !(q.last_followup && daysAgo(q.last_followup + 'T12:00:00') < 3));
  let h = invModeSeg() + (follow.length ? `<div class="card" style="border-left:6px solid ${COL.warn}"><b>⏰ Dar seguimiento (${follow.length})</b>${muted('Cotizaciones enviadas hace 3 días o más sin respuesta.', 'mb')}${follow.map((q) => { const w = quoteWho(q, S.db); return `<div class="row between" style="padding:6px 0;border-top:1px solid var(--border)"><div class="grow"><b>${esc(w.name)}</b>${muted(`${esc(q.number)} · ${money(quoteTotals(q).total)} · hace ${daysAgo(q.sent_at || q.created_at)} días`)}</div>${btn('💬 Seguimiento', 'followQuote', { id: q.id }, 'sm')}</div>`; }).join('')}</div>` : '') + `<div class="row mb mt"><div class="card grow" style="margin:0">${muted('Pendientes (' + pend.length + ')')}<div class="big" style="color:${COL.water}">${money(sum(pend))}</div></div><div class="card grow" style="margin:0">${muted('Aprobadas (' + won.length + ')')}<div class="big" style="color:${COL.ok}">${money(sum(won))}</div></div></div>
    ${btn('📋 Catálogo de servicios y precios', 'openCatalog', {}, 'ghost')}<div class="mt-s"></div>${btn('📦 Catálogo de equipos (bombas, calentadores…)', 'openEquip', {}, 'ghost')}<div class="mt-s"></div>${btn('💧 Precio por galones', 'openTiers', {}, 'ghost')}<div class="mt-s"></div>${btn('🛟 Copias internas de seguridad', 'openSnaps', {}, 'ghost')}<div class="mt"></div>
    <div class="chips">${chip('Todas', f === 'ALL', 'setQFilter', { v: 'ALL' })}${Object.keys(QUOTE_LABEL).map((s) => chip(QUOTE_LABEL[s], f === s, 'setQFilter', { v: s }, Q_COLOR[s])).join('')}</div>`;
  h += list.length ? '<div class="cols">' + list.map((q) => { const st = quoteStatus(q), w = quoteWho(q, S.db); return `<div class="card bar tap" style="border-left-color:${Q_COLOR[st]}" data-act="openQuote" data-id="${q.id}"><div class="row between"><b>${esc(w.name)}${q.client_id ? '' : ' <span class="muted">(prospecto)</span>'}</b>${badge(QUOTE_LABEL[st], Q_COLOR[st])}</div>${muted(esc(q.number) + ' · vigencia ' + fmtDate(q.valid_until))}<div class="amount mt-s">${money(quoteTotals(q).total)}</div></div>`; }).join('') + '</div>'
    : empty(all.length ? 'No hay cotizaciones con este estado.' : 'Aún no hay cotizaciones. Toca «+ Cotización» para crear la primera.');
  h += `<div class="mt"></div>${btn('🎨 Cambiar plantilla de factura y cotización', 'openTemplates', {}, 'sm ghost')}`;
  return { title: 'Cotizaciones', sub: `${all.length} en total`, right: btn('+ Cotización', 'newQuote', {}, 'sm'), body: h };
}
function quoteView(id) {
  const q = find('quotes', id);
  if (!q) return { title: '—', body: empty('Cotización no encontrada.') };
  const w = quoteWho(q, S.db), t = quoteTotals(q), st = quoteStatus(q), o = q.order_id && find('workOrders', q.order_id);
  let h = `<div class="card"><div class="row between"><b>${esc(w.name)}</b>${badge(QUOTE_LABEL[st], Q_COLOR[st])}</div>${q.client_id ? '' : muted('Prospecto (todavía no es cliente)', 'mt-s')}
    ${w.phone ? `<div class="mt-s">📞 ${esc(w.phone)}</div>` : ''}${w.email ? `<div>✉️ ${esc(w.email)}</div>` : ''}${w.address ? `<div>📍 ${esc(w.address)}</div>` : ''}
    ${muted('Vigencia hasta ' + fmtDate(q.valid_until), 'mt-s')}</div>
    <h2>Detalle</h2><div class="card">${q.lines.map((l) => `<div class="row between" style="padding:6px 0"><span>${esc(l.description)}${+l.qty !== 1 ? muted(l.qty + ' × ' + money(l.price)) : ''}</span><b>${money((+l.qty || 0) * (+l.price || 0))}</b></div>`).join('')}
    ${t.disc > 0 ? `<div class="row between" style="padding:6px 0;color:var(--muted)"><span>Descuento</span><span>-${money(t.disc)}</span></div>` : ''}
    <div class="row between" style="border-top:1px solid var(--border);margin-top:6px;padding-top:8px"><b style="font-size:18px">Total</b><span class="amount">${money(t.total)}</span></div></div>
    ${q.notes ? `<div class="card note"><b>Notas</b><div>${esc(q.notes)}</div></div>` : ''}
    <h2>Estado</h2>${seg(q.status, [['DRAFT', 'Borrador'], ['SENT', 'Enviada'], ['APPROVED', 'Aprobada'], ['REJECTED', 'Rechazada']], 'setQuoteStatus', { id: q.id })}${st === 'EXPIRED' ? muted('La vigencia ya pasó. Edita la fecha para reactivarla.', 'mt-s') : ''}`;
  if (q.status === 'APPROVED') h += `<div class="card mt" style="border-color:${COL.ok}"><b>✅ Aprobada</b>${o ? muted('Orden de trabajo creada (pestaña Órdenes).') : muted('Conviértela en trabajo para llevar el seguimiento y cobrarlo en la factura.')}<div class="mt-s"></div>${q.client_id ? (o ? '' : btn('🛠 Crear orden de trabajo', 'quoteToOrder', { id: q.id })) : btn('👤 Guardar prospecto como cliente', 'quoteToClient', { id: q.id })}</div>`;
  h += `<div class="mt"></div><div class="btns">${btn('✏️ Editar', 'editQuote', { id: q.id }, 'sm ghost')}${btn('⧉ Duplicar', 'dupQuote', { id: q.id }, 'sm ghost')}${btn('👁 PDF', 'previewQuote', { id: q.id }, 'sm ghost')}</div><div class="mt-s"></div>${btn('Eliminar cotización', 'delQuote', { id: q.id }, 'sm danger')}`;
  return { title: `Cotización ${q.number}`, body: h, footer: btn('📤 Enviar cotización', 'sendQuote', { id: q.id }) };
}
const qdNew = () => ({ id: null, mode: activeClients().length ? 'client' : 'prospect', client_id: '', prospect: { name: '', phone: '', email: '', address: '' }, lines: [{ description: '', qty: '1', price: '' }], discount: '', notes: '', valid_until: addDays(todayISO(), +S.settings.quote.validDays || 15), tpl: 'blank', title: '', intro: '', scope: '', freq: '', chem: '', why: true, eqCat: '' });
function openQuoteForm(id) {
  const q = id && find('quotes', id);
  UI.qd = q ? { id: q.id, mode: q.client_id ? 'client' : 'prospect', client_id: q.client_id || '', prospect: { name: '', phone: '', email: '', address: '', ...(q.prospect || {}) }, lines: q.lines.map((l) => ({ description: l.description, qty: String(l.qty), price: String(l.price) })), discount: q.discount ? String(q.discount) : '', notes: q.notes || '', valid_until: q.valid_until, tpl: 'edit', title: q.title || '', intro: q.intro || '', scope: q.scope || '', freq: q.freq || '', chem: q.chem || '', why: q.why !== false } : qdNew();
  openSheet(q ? 'Editar cotización' : 'Nueva cotización', '<div id="qbox"></div>');
  renderQ();
}
const qdTotal = () => { const Q = UI.qd; return quoteTotals({ lines: Q.lines.map((l) => ({ qty: toNum(l.qty) || 0, price: toNum(l.price) || 0 })), discount: toNum(Q.discount) || 0 }).total; };
function renderQ() {
  const b = document.getElementById('qbox'), Q = UI.qd; if (!b || !Q) return;
  const act = activeClients(); if (Q.mode === 'client' && !Q.client_id && act.length) Q.client_id = act[0].id;
  const pf = (k, l, ex = '') => `<div class="fld"><label>${l}</label><input data-qp="${k}" value="${esc(Q.prospect[k])}" ${ex}></div>`;
  b.innerHTML = `${seg(Q.mode, [['client', 'Cliente existente'], ['prospect', 'Prospecto nuevo']], 'qMode')}<div class="mt"></div>
    ${Q.mode === 'client' ? fld('Cliente', `<select id="q_client">${optList(act.map((c) => [c.id, c.name]), Q.client_id)}</select>`) : `${pf('name', 'Nombre *')}${pf('phone', 'Teléfono (WhatsApp)', 'type="tel"')}${pf('email', 'Email', 'type="email"')}${pf('address', 'Dirección del servicio')}`}
    <h2>Tipo de propuesta</h2>
    ${Q.tpl === 'edit' ? '' : `${muted('Elige una plantilla y se llena sola: tú solo pones el cliente y los precios.')}<div class="chips mt-s">${Object.entries(QUOTE_TPLS).map(([k, t]) => chip(t.name, Q.tpl === k, 'qTpl', { k })).join('')}</div>`}
    ${fld('Título de la propuesta', `<input data-qf="title" value="${esc(Q.title)}" placeholder="Ej. Propuesta de mantenimiento de piscina comercial">`)}
    ${fld('Introducción (usa {cliente} para el nombre)', `<textarea data-qf="intro" style="min-height:80px">${esc(Q.intro)}</textarea>`)}
    ${fld('Qué incluye (una cosa por línea)', `<textarea data-qf="scope" style="min-height:130px">${esc(Q.scope)}</textarea>`)}
    ${fld('Frecuencia', `<input data-qf="freq" value="${esc(Q.freq)}" placeholder="Ej. 2 visitas por semana">`)}
    <div class="fld"><label>Productos químicos</label><div class="chips">${[['', 'No mencionar'], ['incl', 'Incluidos en el precio'], ['extra', 'Se facturan aparte']].map(([v, l]) => chip(l, Q.chem === v, 'qChem', { v })).join('')}</div></div>
    <div class="chk"><span class="t">Incluir «Por qué elegirnos» (se edita en Ajustes)</span><label class="sw"><input type="checkbox" data-qwhy="1"${Q.why ? ' checked' : ''}><i></i></label></div>
    <h2>Equipos y materiales</h2>
    ${muted('Toca una categoría y luego el producto: se añade con tu precio de venta (si ya pusiste el costo).')}<div class="chips mt-s">${EQ_CATS.map((c) => chip(c, Q.eqCat === c, 'qEqCat', { c })).join('')}</div>
    ${Q.eqCat ? `<div class="chips mt-s">${S.settings.equip.filter((e) => e.cat === Q.eqCat && (e.name || '').trim()).map((e) => chip(`${e.name}${eqPrice(e, S.settings) ? ' · ' + money(eqPrice(e, S.settings)) : ''}`, false, 'qAddEq', { id: e.id })).join('')}</div>` : ''}
    <h2>Servicios y precios</h2>
    ${S.settings.catalog.length ? `${muted('Toca para añadir del catálogo')}<div class="chips mt-s">${S.settings.catalog.map((x, i) => chip(`${x.name} · ${money(x.price)}`, false, 'qAddCat', { i })).join('')}</div>` : ''}
    ${Q.lines.map((l, i) => `<div class="card" style="padding:10px"><div class="fld" style="margin-bottom:8px"><label>Descripción</label><input data-ql="${i}:description" value="${esc(l.description)}" placeholder="Ej. Cambio de arena del filtro"></div>
      <div class="g2"><div class="fld" style="margin:0"><label>Cantidad</label><input data-ql="${i}:qty" inputmode="decimal" value="${esc(l.qty)}"></div><div class="fld" style="margin:0"><label>Precio ($)</label><input data-ql="${i}:price" inputmode="decimal" value="${esc(l.price)}"></div></div>
      ${Q.lines.length > 1 ? `<button class="btn sm ghost mt-s" data-act="qDel" data-i="${i}">Quitar línea</button>` : ''}</div>`).join('')}
    ${btn('+ Línea en blanco', 'qAddLine', {}, 'sm ghost')}
    <h2>Detalles</h2>${fld('Descuento ($, opcional)', `<input id="q_disc" inputmode="decimal" value="${esc(Q.discount)}">`)}${fld('Válida hasta', `<input id="q_valid" type="date" value="${esc(Q.valid_until)}">`)}${fld('Notas para el cliente (opcional)', `<textarea id="q_notes">${esc(Q.notes)}</textarea>`)}
    <div class="card"><div class="row between"><b>Total</b><span class="amount" id="q_tot">${money(qdTotal())}</span></div></div>${btn('Guardar cotización', 'saveQuote')}`;
}
/* ---- Catálogo de equipos ---- */
const eqInfo = (e) => { const p = eqPrice(e, S.settings); if (!p) return 'Pon tu costo del suplidor y te calculo el precio de venta'; const g = r2(p - e.cost); return `Venta sugerida <b>${money(p)}</b> · ganancia ${money(g)} (${Math.round((g / p) * 100)}% del precio)`; };
function openEquip() { UI.eq = true; UI.eqCat = UI.eqCat || EQ_CATS[0]; openSheet('📦 Catálogo de equipos', '<div id="eqbox"></div>'); renderEq(); }
function renderEq() {
  const b = document.getElementById('eqbox'); if (!b) return;
  const items = S.settings.equip.filter((e) => e.cat === UI.eqCat);
  b.innerHTML = `${muted('Escribe lo que te cobra el suplidor y la app calcula el precio de venta con tu porcentaje de ganancia. Los modelos son una lista de partida: corrígelos o añade los tuyos.')}
    <div class="fld mt"><label>Ganancia general sobre el costo (%)</label><input data-eqg="1" inputmode="decimal" value="${S.settings.markup}"></div>
    <div class="chips">${EQ_CATS.map((c) => chip(c, UI.eqCat === c, 'eqCat', { c })).join('')}</div><div class="mt-s"></div>
    ${items.map((e) => `<div class="card" style="padding:10px"><div class="fld" style="margin-bottom:8px"><label>Producto (marca y modelo)</label><input data-eq="${e.id}:name" value="${esc(e.name)}"></div><div class="g2"><div class="fld" style="margin:0"><label>Costo del suplidor ($)</label><input data-eq="${e.id}:cost" inputmode="decimal" value="${e.cost === '' ? '' : e.cost}"></div><div class="fld" style="margin:0"><label>Ganancia % (vacío = general)</label><input data-eq="${e.id}:markup" inputmode="decimal" value="${e.markup === '' ? '' : e.markup}" placeholder="${S.settings.markup}"></div></div><div class="row between mt-s"><span id="eqp_${e.id}" class="muted" style="font-size:12px">${eqInfo(e)}</span><button class="btn sm ghost" data-act="eqDel" data-id="${e.id}">Quitar</button></div></div>`).join('') || empty('Sin productos en esta categoría.')}
    ${btn('+ Añadir en ' + UI.eqCat, 'eqAdd', {}, 'ghost')}<div class="mt-s"></div>${btn('Listo', 'closeSheet')}`;
}
function openTiers() { UI.tiers = true; openSheet('💧 Precio por galones', '<div id="tierbox"></div>'); renderTiers(); }
function renderTiers() {
  const b = document.getElementById('tierbox'); if (!b) return;
  b.innerHTML = `${muted('Precio por servicio semanal según los galones de la piscina. En cada propiedad verás el precio sugerido con un botón para aplicarlo. Si una piscina pasa del último rango, se cotiza aparte.')}<div class="mt"></div>
    ${S.settings.tiers.map((t, i) => `<div class="card" style="padding:10px"><div class="g2"><div class="fld" style="margin:0"><label>Hasta (galones)</label><input data-tier="${i}:upTo" inputmode="numeric" value="${t.upTo || ''}"></div><div class="fld" style="margin:0"><label>Precio por servicio ($)</label><input data-tier="${i}:price" inputmode="decimal" value="${t.price || ''}"></div></div><div class="mt-s"><button class="btn sm ghost" data-act="tierDel" data-i="${i}">Quitar</button></div></div>`).join('')}
    ${btn('+ Añadir rango', 'tierAdd', {}, 'ghost')}<div class="mt-s"></div>${btn('Listo', 'closeSheet')}`;
}
/** Sugerencia de precio de una propiedad según sus galones totales. */
function tierHint(p, c) {
  const gal = T('waterBodies').filter((w) => w.property_id === p.id).reduce((s, w) => s + (+w.gallons || 0), 0); if (!gal) return '';
  const per = tierPrice(gal, S.settings.tiers), g = gal.toLocaleString('es-PR');
  if (per == null) return muted(`💧 ${g} galones: pasa del último rango de tu tabla, cotízala aparte.`, 'mt-s');
  const monthly = c.fee_type === 'PER_SERVICE' ? per : Math.round(per * Math.max(1, (p.service_days || []).length) * freqPerMonth(p)), val = c.fee_type === 'PER_SERVICE' ? per : monthly;
  const cur = p.fee != null && p.fee !== '' ? +p.fee : null;
  const txt = c.fee_type === 'PER_SERVICE' ? `${money(per)} por servicio` : `${money(per)} por servicio → ${money(monthly)}/mes (${Math.round(Math.max(1, (p.service_days || []).length) * freqPerMonth(p))} visitas)`;
  return `<div class="mt-s">${muted(`💧 ${g} galones: sugerido ${txt}`)}${cur === val ? muted('✓ Ya usa el precio de la tabla') : btn('Aplicar ' + money(val), 'applyTier', { id: p.id, v: val }, 'sm ghost')}</div>`;
}
function openCatalog() { UI.cat = true; openSheet('📋 Catálogo de servicios', '<div id="catbox"></div>'); renderCat(); }
function renderCat() {
  const b = document.getElementById('catbox'); if (!b) return;
  b.innerHTML = `${muted('Tus servicios y precios de siempre. Al cotizar los añades con un toque (luego puedes cambiar el precio en esa cotización).')}<div class="mt"></div>
    ${S.settings.catalog.map((x, i) => `<div class="card" style="padding:10px"><div class="fld" style="margin-bottom:8px"><label>Servicio</label><input data-cat="${i}:name" value="${esc(x.name)}" placeholder="Ej. Limpieza profunda de piscina"></div><div class="g2"><div class="fld" style="margin:0"><label>Precio ($)</label><input data-cat="${i}:price" inputmode="decimal" value="${x.price || ''}"></div><div style="display:flex;align-items:flex-end"><button class="btn sm ghost" data-act="catDel" data-i="${i}" style="width:100%">Quitar</button></div></div></div>`).join('') || empty('El catálogo está vacío.')}
    ${btn('+ Añadir servicio', 'catAdd', {}, 'ghost')}<div class="mt-s"></div>${btn('Listo', 'closeSheet')}`;
}
const layMini = (k) => {
  const g = '<i style="display:block;height:4px;border-radius:2px;background:#e2e8f0;margin:3px 0"></i>', ac = 'var(--c)', bar = `<i style="display:block;height:6px;background:${ac};margin:4px 0"></i>`;
  const two = '<div style="display:flex;gap:4px"><i style="flex:1;height:14px;background:#eef2f7;border-radius:2px"></i><i style="flex:1;height:14px;background:#eef2f7;border-radius:2px"></i></div>';
  if (k === 'summary') return `<div class="tm"><i style="display:block;height:9px;background:${ac};margin-bottom:4px"></i>${two}${bar}${g}${g}</div>`;
  if (k === 'plain') return `<div class="tm"><div style="display:flex;gap:4px"><i style="flex:1;height:12px;border:1px solid #cbd5e1;border-radius:2px"></i><i style="flex:1;height:12px;border:1px solid #cbd5e1;border-radius:2px"></i></div><i style="display:block;height:1px;background:#334155;margin:6px 0"></i>${g}${g}<i style="display:block;height:1px;width:45%;margin-left:55%;background:#334155;margin-top:5px"></i></div>`;
  if (k === 'side') return `<div class="tm">${two}${bar}${g}${g}<div style="display:flex;gap:6px;margin-top:4px"><i style="flex:1;height:12px;background:#eef2f7;border:1px solid #cbd5e1"></i><i style="flex:1;height:12px;background:${ac}"></i></div></div>`;
  return `<div class="tm">${two}${bar}${g}${g}<i style="display:block;height:7px;width:50%;margin-left:50%;background:${ac};margin-top:4px"></i></div>`;
};
const tplMini = (k) => {
  const g = '<i style="display:block;height:4px;border-radius:2px;background:#e2e8f0;margin:3px 0"></i>', ac = 'var(--c)';
  if (k === 'side') return `<div class="tm" style="border-left:7px solid ${ac};padding-left:4px"><i style="display:block;height:5px;width:45%;background:#334155;border-radius:2px"></i><i style="display:block;height:1px;background:${ac};margin:5px 0"></i>${g}<i style="display:block;height:7px;background:${ac};margin:4px 0"></i>${g}</div>`;
  if (k === 'frame') return `<div class="tm"><div style="background:#eef6fb;border:1px solid #bcd9ea;border-bottom:3px solid ${ac};height:20px;margin-bottom:6px"></div>${g}<i style="display:block;height:7px;background:${ac};margin:4px 0"></i>${g}</div>`;
  if (k === 'bold') return `<div class="tm"><div style="display:flex;justify-content:space-between;align-items:center"><i style="display:block;height:10px;width:52%;background:${ac};border-radius:2px"></i><i style="display:block;height:8px;width:20%;background:#cbd5e1;border-radius:3px"></i></div><i style="display:block;height:3px;background:${ac};margin:5px 0"></i>${g}<i style="display:block;height:7px;background:${ac};margin:4px 0"></i>${g}</div>`;
  return `<div class="tm"><i style="display:block;height:5px;width:45%;background:#334155;border-radius:2px"></i><i style="display:block;height:3px;background:${ac};margin:5px 0"></i>${g}<i style="display:block;height:7px;background:${ac};margin:4px 0"></i>${g}</div>`;
};

/* --- calculadora de dosis --- */
const calcState = () => (UI.calc ||= { propId: '', gal: '', vals: {}, targets: {}, prefs: null });
function calcPrefs() { const c = calcState(), p = c.propId && find('properties', c.propId); return c.prefs || chemPrefs(S.settings.chem, p && p.chem); }
function calcOutHtml() {
  const c = calcState(), gal = toNum(c.gal);
  if (!gal) return muted('Escribe los galones de la piscina para calcular.', 'mt');
  const nums = Object.fromEntries(PARAMS.map((p) => [p.key, numOf(c.vals[p.key])]));
  if (PARAMS.every((p) => nums[p.key] == null)) return muted('Escribe al menos una lectura del agua.', 'mt');
  const tg = { ...numTargets(), ...Object.fromEntries(Object.entries(c.targets).map(([k, v]) => [k, toNum(v)]).filter(([, v]) => v != null)) };
  const doses = suggestDoses(nums, gal, { prefs: calcPrefs(), targets: tg, exact: true });
  if (!doses.length) return `<div class="card dose mt"><b>✅ Todo está en la meta</b>${muted('No hace falta agregar nada con estos valores.')}</div>`;
  return `<div class="card dose mt"><b>Qué echarle (${gal.toLocaleString('es-PR')} gal)</b>${doseHtml(doses, () => '')}${muted('Estimado de campo: verifica la etiqueta del producto, aplica en dosis divididas si el ajuste es grande, deja circular y vuelve a medir. Con el agua en movimiento, no mezcles productos entre sí.', 'mt-s')}</div>`;
}
function chemSelects(prefsObj, attr, pre) {
  return CHEM_CATS.map((c) => fld(c.l, `<select ${attr}="${c.k}">${pre ? `<option value="">${esc(pre(c))}</option>` : ''}${optList(Object.entries(c.list).map(([k, v]) => [k, v.name]), prefsObj[c.k])}</select>`)).join('');
}
function calcView() {
  const c = calcState(), props = T('properties').filter((p) => { const cl = find('clients', p.client_id); return cl && cl.status === 'ACTIVE'; });
  const propSel = `<select data-calcprop="1"><option value="">— Sin propiedad (valores generales) —</option>${optList(props.map((p) => [p.id, `${(find('clients', p.client_id) || {}).name} — ${p.address}`]), c.propId)}</select>`;
  const tg = numTargets();
  const body = `${muted('Escribe cómo está el agua, a dónde quieres llevarla y qué productos usas. Te digo cuánto echarle.')}
    <div class="card">${fld('Propiedad (opcional: usa sus productos y su volumen)', propSel)}${fld('Galones de la piscina', `<input data-calc="gal" inputmode="decimal" value="${esc(c.gal)}" placeholder="Ej. 15000">`)}</div>
    <h2>Lecturas actuales</h2><div class="card"><div class="g2">${PARAMS.map((p) => fld(`${p.label}${p.unit ? ' (' + p.unit + ')' : ''}`, `<input data-calc="v.${p.key}" inputmode="decimal" value="${esc(c.vals[p.key] ?? '')}" placeholder="${p.ok[0]}–${p.ok[1]}">`)).join('')}</div></div>
    <h2>A dónde quiero llevarlos (meta)</h2><div class="card"><div class="g2">${PARAMS.map((p) => fld(p.label, `<input data-calc="t.${p.key}" inputmode="decimal" value="${esc(c.targets[p.key] ?? '')}" placeholder="${tg[p.key] ?? DEFAULT_TARGETS[p.key]}">`)).join('')}</div>${muted('Si lo dejas vacío usa la meta de Ajustes (por defecto: pH 7.4, cloro 3, alcalinidad 90, CYA 40, calcio 300, sal 3200).', 'mt-s')}</div>
    <h2>Productos que uso</h2><div class="card">${chemSelects(calcPrefs(), 'data-calcp')}${muted('Se llenan con tus productos predeterminados (Ajustes) o los de la propiedad. Aquí puedes cambiarlos solo para este cálculo.', 'mt-s')}</div>
    <div id="calc_out">${calcOutHtml()}</div>
    <div class="mt"></div>${btn('Limpiar', 'calcReset', {}, 'ghost')}`;
  return { title: '🧮 Calculadora de dosis', body };
}
const VIEW_FN = { calc: calcView, stop: stopView, client: clientView, order: orderView, invoice: invoiceView, pdf: pdfView, quote: quoteView };

const bannerHtml = () => (!online() ? `<div class="banner off">Modo Offline Activo - Datos guardados localmente${S.queue.length ? ` (${S.queue.length} por sincronizar)` : ''}</div>` : S.queue.length ? `<div class="banner">${UI.syncing ? 'Sincronizando' : 'En cola de sincronización:'} ${S.queue.length} cambio(s)…</div>` : '');
const page = (b) => `<div class="page" id="page">${b}</div>`;

function shellHtml() {
  const t = TAB_FN[UI.tab]();
  return `<div class="shell"><div class="side"><div class="brand">Elite Pool Service PR</div><small>Skimmer Mobile Edition</small>${TABS.map(([k, i, l]) => `<button class="${UI.tab === k ? 'on' : ''}" data-act="tab" data-v="${k}"><span style="font-size:20px">${i}</span>${l}</button>`).join('')}</div>
    <div class="main">${bannerHtml()}<div class="top"><div class="grow"><h1>${esc(t.title)}</h1>${t.sub ? `<div class="muted">${esc(t.sub)}</div>` : ''}</div>${t.right || ''}</div>${page(t.body)}
    <nav class="nav">${TABS.map(([k, i, l]) => `<button class="${UI.tab === k ? 'on' : ''}" data-act="tab" data-v="${k}"><span class="ic">${i}</span>${l}</button>`).join('')}</nav></div></div>`;
}
function viewHtml() {
  const v = VIEW_FN[UI.view.type](UI.view.id);
  return `<div class="view">${bannerHtml()}<div class="hd"><button class="back" data-act="back">‹ Volver</button><div class="ttl">${esc(v.title)}</div></div>${page(v.body)}${v.footer ? `<div class="ft">${v.footer}</div>` : ''}</div>`;
}
let lastKey = '';
function render() {
  const app = $('#app');
  if (!app || !S.db) return;
  if (UI.locked) { lockRender(); return; }
  const key = UI.view ? UI.view.type + UI.view.id : UI.tab;
  const old = document.getElementById('page'), st = old && lastKey === key ? old.scrollTop : 0;
  const ae = document.activeElement, fid = ae && ae.id && app.contains(ae) ? ae.id : null, sel = fid && ae.selectionStart;
  app.innerHTML = UI.view ? viewHtml() : shellHtml();
  const np = document.getElementById('page');
  if (np) np.scrollTop = st;
  lastKey = key;
  initMap();
  if (fid) { const el = document.getElementById(fid); if (el) { el.focus(); try { el.setSelectionRange(sel, sel); } catch (e) { /* tipo sin selección */ } } }
}
function openSheet(title, html, noReset) {
  $('#layer').innerHTML = `<div class="back-drop" data-act="closeSheet"></div><div class="sheet"><div class="sh"><b>${esc(title)}</b><button class="x" data-act="closeSheet">✕</button></div>${html}</div>`;
  if (!noReset) UI.dispatch = null;
}
function closeSheet() {
  if (UI.eq) { UI.eq = false; S.settings.equip = S.settings.equip.filter((e) => (e.name || '').trim()); persist(); }
  if (UI.tiers) { UI.tiers = false; S.settings.tiers = S.settings.tiers.filter((t) => +t.upTo > 0 && +t.price > 0).sort((x, y) => x.upTo - y.upTo); persist(); }
  UI.xd = null; $('#layer').innerHTML = ''; UI.dispatch = null; UI.form = null; UI.cal = null; UI.qd = null; if (UI.cat) { UI.cat = false; S.settings.catalog = S.settings.catalog.filter((x) => (x.name || '').trim()); persist(); } }
const sheetOpen = () => !!($('#layer') && $('#layer').firstChild);
function go(type, id) { UI.view = { type, id }; render(); }

/* =====================================================================
   Acciones (clics)
   ===================================================================== */

/* =====================================================================
   Clave de acceso (pantalla de bloqueo)
   Protege contra curiosos o cambios accidentales; los datos no se cifran.
   ===================================================================== */
const toHex = (u) => [...u].map((b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (h) => new Uint8Array(h.match(/../g).map((x) => parseInt(x, 16)));
async function hashPin(pin, saltHex) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return toHex(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(saltHex), iterations: 120000 }, key, 256)));
}
const AUTO_OPTS = [[1, '1 min'], [5, '5 min'], [15, '15 min'], [-1, 'Solo al abrir']];
function lockNow() { if (!S.lock) return; UI.bioTried = false; UI.locked = true; UI.pin = ''; UI.pinErr = ''; UI.view = null; closeSheet(); render(); }
function lockHtml() {
  const L = S.lock, wait = Math.max(0, Math.ceil(((L.until || 0) - Date.now()) / 1000));
  const dots = Array.from({ length: L.len }, (_, i) => `<i class="${i < UI.pin.length ? 'on' : ''}"></i>`).join('');
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((k) => (k === '' ? (S.lock.bio && UI.bioOk && !wait ? '<button type="button" class="pk bio" data-k="bio" aria-label="Huella">👆</button>' : '<span></span>') : `<button type="button" class="pk" data-k="${k}"${wait ? ' disabled' : ''}>${k}</button>`)).join('');
  return `<div class="lockscr"><img class="lk-logo" src="icons/icon-192.png" alt=""><h1>Elite Pool Service PR</h1><div class="muted">${wait ? 'Demasiados intentos' : 'Escribe tu clave'}</div>
    <div class="dots" id="lk_dots">${dots}</div><div class="lk-err" id="lk_err">${wait ? `Espera ${wait} s para volver a intentar.` : esc(UI.pinErr || '')}</div><div class="keypad">${keys}</div>
    <details class="lk-help"><summary>Olvidé mi clave</summary>La clave no se puede recuperar. Si tienes un respaldo (.json), borra los datos del sitio en Chrome (Configuración → Configuración de sitios → Todos los sitios → este sitio → Borrar y restablecer), abre la app y usa «Restaurar desde un respaldo».</details></div>`;
}
function lockRender() {
  const app = $('#app'); if (!app) return;
  app.innerHTML = lockHtml();
  if (S.lock && S.lock.bio && UI.bioOk && !UI.bioTried && !(S.lock.until > Date.now())) { UI.bioTried = true; setTimeout(bioUnlock, 400); }
  clearInterval(UI.lockTimer); UI.lockTimer = null;
  if (S.lock && S.lock.until > Date.now()) UI.lockTimer = setInterval(() => { if (!UI.locked || S.lock.until <= Date.now()) { clearInterval(UI.lockTimer); UI.lockTimer = null; } if (UI.locked) lockRender(); }, 1000);
}
const lkDots = () => document.querySelectorAll('#lk_dots i').forEach((el, i) => el.classList.toggle('on', i < UI.pin.length));
const lkErr = (t) => { const e = document.getElementById('lk_err'); if (e) e.textContent = t || ''; };
function pinPress(k) {
  if (k === 'bio') return bioUnlock();
  if (UI.checking || !S.lock || !UI.locked) return;
  if (S.lock.until > Date.now()) return;
  if (k === '⌫') UI.pin = UI.pin.slice(0, -1); else if (/^\d$/.test(k) && UI.pin.length < S.lock.len) UI.pin += k; else return;
  UI.pinErr = ''; lkErr(''); lkDots();
  try { if (navigator.vibrate) navigator.vibrate(8); } catch (e) { /* sin vibración */ }
  if (UI.pin.length === S.lock.len) tryPin();
}
/** Las teclas responden al instante (pointerdown) y la pantalla no se redibuja en cada toque. */
function setupLockInput() {
  document.addEventListener('pointerdown', (e) => {
    const b = e.target.closest && e.target.closest('.keypad .pk'); if (!b || b.disabled) return;
    e.preventDefault(); b.classList.add('press'); setTimeout(() => b.classList.remove('press'), 120); pinPress(b.dataset.k);
  }, { passive: false });
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('.keypad .pk')) e.preventDefault(); });
  document.addEventListener('keydown', (e) => { if (!UI.locked) return; if (e.key === 'Backspace') pinPress('⌫'); else if (/^\d$/.test(e.key)) pinPress(e.key); });
}
function unlockApp() {
  const L = S.lock; if (L) { L.fails = 0; L.until = 0; }
  UI.locked = false; UI.pin = ''; UI.pinErr = ''; UI.bioTried = false; clearInterval(UI.lockTimer); UI.lockTimer = null; persist(); render();
}
/** Huella dactilar (solo en la app del teléfono). La clave siempre sigue funcionando. */
async function bioUnlock() {
  if (!UI.locked || !S.lock || !S.lock.bio || !window.EP_NATIVE || !EP_NATIVE.bioAuth || UI.checking) return;
  UI.checking = true;
  let ok = false;
  try { ok = await EP_NATIVE.bioAuth(); } catch (e) { ok = false; }
  UI.checking = false;
  if (ok) unlockApp(); else lkErr('Usa tu clave');
}
async function tryPin() {
  const L = S.lock; if (!L || UI.checking) return;
  UI.checking = true;
  const dotsEl = document.getElementById('lk_dots'); if (dotsEl) dotsEl.classList.add('chk');
  const okp = (await hashPin(UI.pin, L.salt)) === L.hash;
  UI.checking = false;
  if (okp) { unlockApp(); return; }
  L.fails = (L.fails || 0) + 1; UI.pin = '';
  if (L.fails % 5 === 0) { L.until = Date.now() + Math.min(900, 30 * 2 ** (L.fails / 5 - 1)) * 1000; UI.pinErr = ''; }
  else UI.pinErr = `Clave incorrecta (${5 - (L.fails % 5)} intento(s) antes de esperar)`;
  persist();
  try { if (navigator.vibrate) navigator.vibrate([40, 40, 40]); } catch (e) { /* sin vibración */ }
  if (L.until > Date.now()) { lockRender(); return; }
  const d2 = document.getElementById('lk_dots'); if (d2) { d2.classList.remove('chk'); d2.classList.add('shake'); setTimeout(() => d2.classList.remove('shake'), 400); }
  lkDots(); lkErr(UI.pinErr);
}
function pinSheet(mode) { // 'set' | 'change' | 'remove'
  const cur = mode !== 'set' ? fld('Clave actual', '<input id="lk_cur" type="password" inputmode="numeric" maxlength="6" autocomplete="off">') : '';
  const nw = mode !== 'remove' ? fld('Clave nueva (4 a 6 números)', '<input id="lk_a" type="password" inputmode="numeric" maxlength="6" autocomplete="off">') + fld('Repite la clave', '<input id="lk_b" type="password" inputmode="numeric" maxlength="6" autocomplete="off">') : '';
  openSheet(mode === 'set' ? 'Crear clave' : mode === 'change' ? 'Cambiar clave' : 'Quitar clave', `${cur}${nw}${mode === 'set' ? muted('Si la olvidas no hay forma de recuperarla; mantén tu respaldo al día.') : ''}<div class="mt"></div>${btn(mode === 'remove' ? 'Quitar clave' : 'Guardar clave', 'savePin', { mode }, mode === 'remove' ? 'danger' : '')}`);
}
function setupAutoLock() {
  document.addEventListener('visibilitychange', () => {
    if (!S.lock) return;
    if (document.hidden) { UI.hiddenAt = Date.now(); return; }
    const mins = S.lock.auto ?? 5;
    if (!UI.locked && mins >= 0 && UI.hiddenAt && Date.now() - UI.hiddenAt >= mins * 60000) lockNow();
  });
}

/* =====================================================================
   Fechas específicas (Airbnb / renta a corto plazo): calendario del mes
   p.dates = [{ d: 'AAAA-MM-DD', t: 'HH:MM' | '' }]   (se suman a los días fijos de la semana)
   ===================================================================== */
const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const fmtHM = (t) => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${pad2(m)} ${h < 12 ? 'a. m.' : 'p. m.'}`; };
const dateEntry = (p, iso) => (p.dates || []).find((x) => x.d === iso);
const propDaysText = (p) => { const w = (p.service_days || []).length ? daysText(p) + (freqLabel(p) ? ' · ' + freqLabel(p) : '') : '', n = (p.dates || []).filter((x) => x.d >= todayISO()).length; return [w, n ? `${n} fecha(s) específicas` : ''].filter(Boolean).join(' · ') || 'sin días asignados'; };
function calHtml() {
  const C = UI.cal, p = C && find('properties', C.pid); if (!p) return '';
  const iso = (d) => `${C.y}-${pad2(C.m + 1)}-${pad2(d)}`, dim = new Date(C.y, C.m + 1, 0).getDate(), lead = new Date(C.y, C.m, 1).getDay(), today = todayISO();
  let cells = ''.padStart(0); for (let i = 0; i < lead; i++) cells += '<span></span>';
  for (let d = 1; d <= dim; d++) { const on = !!dateEntry(p, iso(d)); cells += `<button class="cd${on ? ' on' : ''}${iso(d) === today ? ' td' : ''}" data-act="calDay" data-d="${iso(d)}">${d}</button>`; }
  const mine = (p.dates || []).filter((x) => x.d.startsWith(`${C.y}-${pad2(C.m + 1)}`)).sort((a, b) => a.d.localeCompare(b.d));
  return `${muted(esc(p.address))}
    <div class="row between mt"><button class="btn sm ghost" data-act="calNav" data-v="-1">‹</button><b>${MONTHS[C.m]} ${C.y}</b><button class="btn sm ghost" data-act="calNav" data-v="1">›</button></div>
    <div class="calw">${DAYS_S.map((x) => `<i>${x}</i>`).join('')}</div><div class="calg">${cells}</div>
    ${muted('Toca los días en que se le da servicio. Toca otra vez para quitarlo.', 'mt-s')}
    <div class="fld mt"><label>Hora para las fechas nuevas (opcional)</label><input type="time" id="cal_def" value="${esc(p.def_time || '')}"></div>
    <b>Fechas de ${MONTHS[C.m].toLowerCase()} (${mine.length})</b>
    ${mine.length ? mine.map((x) => `<div class="row mt-s"><span class="grow">${DAYS_S[new Date(x.d + 'T12:00:00').getDay()]} ${+x.d.slice(8)}</span><input type="time" data-caltime="${x.d}" value="${esc(x.t || '')}" style="min-height:44px;padding:6px 10px;border:1.5px solid var(--border);border-radius:10px"><button class="x" data-act="calDay" data-d="${x.d}" style="font-size:18px;color:var(--bad);padding:6px 10px">✕</button></div>`).join('') : muted('Aún no hay fechas este mes.', 'mt-s')}
    ${mine.length ? `<div class="mt"></div>${btn('Quitar todas las de este mes', 'calClear', {}, 'sm ghost')}` : ''}`;
}
function openCal(pid) {
  const d = new Date(); UI.cal = { pid, y: d.getFullYear(), m: d.getMonth() };
  const p = find('properties', pid);
  openSheet('📅 Airbnb / fechas específicas', '<div id="calbox"></div>');
  const b = document.getElementById('calbox'); if (b) b.innerHTML = calHtml();
}
function renderCal() { const b = document.getElementById('calbox'); if (b) b.innerHTML = calHtml(); }
function saveDates(p, dates) { upsert('properties', { ...p, dates: dates.sort((a, b) => a.d.localeCompare(b.d)) }); renderCal(); }

const A = {
  noop() {},
  statementSheet: (d) => {
    const c = find('clients', d.id); if (!c) return;
    openSheet('Estado de cuenta — ' + c.name, `${muted('Resumen de visitas, facturas, pagos y balance del periodo. Se envía con la preferencia de envío del cliente.')}<div class="btns mt">${btn('Este mes', 'sendStatement', { id: c.id, m: 'month' })}${btn('Mes pasado', 'sendStatement', { id: c.id, m: 'last' }, 'ghost')}${btn('Todo el año', 'sendStatement', { id: c.id, m: 'year' }, 'ghost')}</div>`);
  },
  sendStatement: (d) => {
    const c = find('clients', d.id); if (!c) return;
    const [from, to] = reportRange(d.m, todayISO());
    closeSheet();
    setTimeout(() => openDispatch(c.id, 'STATEMENT', buildStatementDoc(c, from, to, S.settings, S.db)), 50);
  },
  setRepPer: (d) => { UI.repPer = d.v; render(); },
  repRefresh: () => render(),
  setInvMode: (d) => { UI.invMode = d.v; render(); },
  remind: (d) => {
    const dt = debtors().find((x) => x.c.id === d.id); if (!dt) return toast('Ya no tiene balance vencido');
    openDispatch(dt.c.id, 'BROADCAST', reminderDoc(dt), { forceFormat: 'TEXT', after: () => upsert('clients', { ...find('clients', dt.c.id), last_reminder: todayISO() }) });
  },
  snoozeBackup: () => { UI.bkSnooze = true; render(); },
  setQFilter: (d) => { UI.qFilter = d.v; render(); },
  setLayout: (d) => { S.settings.invoice.layout = d.v; persist(); render(); },
  setTemplate: (d) => { S.settings.invoice.template = d.v; persist(); render(); },
  setAccent: (d) => { S.settings.invoice.accent = d.v; persist(); render(); },
  qTpl: (d) => {
    const Q = UI.qd, t = QUOTE_TPLS[d.k]; Q.tpl = d.k;
    Q.title = t.title; Q.intro = t.intro; Q.scope = t.scope; Q.freq = t.freq;
    if (d.k !== 'blank' || !Q.lines.some((l) => l.description.trim() || l.price)) Q.lines = (t.lines.length ? t.lines : [{ description: '', qty: '1', price: '' }]).map((l) => ({ ...l }));
    renderQ();
  },
  qChem: (d) => { UI.qd.chem = d.v; renderQ(); },
  newQuote: () => openQuoteForm(), editQuote: (d) => openQuoteForm(d.id), openQuote: (d) => go('quote', d.id),
  qMode: (d) => { UI.qd.mode = d.v; renderQ(); },
  qAddLine: () => { UI.qd.lines.push({ description: '', qty: '1', price: '' }); renderQ(); },
  qAddCat: (d) => { const x = S.settings.catalog[+d.i], L = UI.qd.lines; if (L.length === 1 && !L[0].description && !L[0].price) L.length = 0; L.push({ description: x.name, qty: '1', price: String(x.price || '') }); renderQ(); },
  qDel: (d) => { UI.qd.lines.splice(+d.i, 1); renderQ(); },
  saveQuote: () => {
    const Q = UI.qd, lines = Q.lines.map((l) => ({ description: (l.description || '').trim(), qty: toNum(l.qty) || 0, price: toNum(l.price) || 0 })).filter((l) => l.description);
    if (Q.mode === 'prospect' && !Q.prospect.name.trim()) return toast('Falta el nombre del prospecto');
    if (Q.mode === 'client' && !Q.client_id) return toast('Elige un cliente');
    if (!lines.length) return toast('Agrega al menos un servicio con descripción');
    const old = Q.id && find('quotes', Q.id), pr = Q.prospect;
    const q = { id: old ? old.id : uid('q'), number: old ? old.number : nextQuoteNumber(S.db), client_id: Q.mode === 'client' ? Q.client_id : null, prospect: Q.mode === 'prospect' ? { name: pr.name.trim(), phone: pr.phone.trim(), email: pr.email.trim(), address: pr.address.trim() } : null, lines, discount: toNum(Q.discount) || 0, notes: Q.notes.trim(), valid_until: Q.valid_until || addDays(todayISO(), 15), status: old ? old.status : 'DRAFT', created_at: old ? old.created_at : new Date().toISOString(), order_id: old ? old.order_id : null, title: Q.title.trim(), intro: Q.intro.trim(), scope: Q.scope.trim(), freq: Q.freq.trim(), chem: Q.chem, why: Q.why };
    upsert('quotes', q); closeSheet(); go('quote', q.id);
  },
  setQuoteStatus: (d) => upsert('quotes', { ...find('quotes', d.id), status: d.v, ...(d.v === 'SENT' ? { sent_at: new Date().toISOString() } : {}) }),
  followQuote: (d, el, ev) => {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    const q = find('quotes', d.id), w = q && quoteWho(q, S.db); if (!q) return;
    if (!digits(w.phone)) return alert((w.name || 'Este cliente') + ' no tiene teléfono guardado.');
    upsert('quotes', { ...q, last_followup: todayISO() });
    window.open(waLink(w.phone, `Hola ${String(w.name).split(' ')[0]}, le escribe ${S.settings.biz.name || 'Elite Pool Service PR'}. Le escribo para dar seguimiento a la cotización ${q.number} por ${money(quoteTotals(q).total)}. ¿Tiene alguna pregunta o desea que coordinemos para comenzar? ¡Quedo atento!`), '_blank');
    render();
  },
  sendQuote: (d) => {
    const q = find('quotes', d.id), w = quoteWho(q, S.db);
    openDispatch(q.client_id || null, 'QUOTE', buildQuoteDoc(q, S.settings, S.db), { pseudo: w.client ? null : { name: w.name, phone: w.phone, email: w.email, dispatch_channel_pref: 'WHATSAPP', dispatch_format_pref: 'BOTH' }, after: () => { const cur = find('quotes', q.id); if (cur && cur.status === 'DRAFT') upsert('quotes', { ...cur, status: 'SENT', sent_at: new Date().toISOString() }); } });
  },
  previewQuote: (d) => { const doc = buildQuoteDoc(find('quotes', d.id), S.settings, S.db); downloadBlob(new Blob([buildPdf(doc.title, doc.lines, doc.opts)], { type: 'application/pdf' }), doc.fileName); toast('PDF generado (revisa Descargas)'); },
  dupQuote: (d) => { const q = find('quotes', d.id), n = { ...JSON.parse(JSON.stringify(q)), id: uid('q'), number: nextQuoteNumber(S.db), status: 'DRAFT', created_at: new Date().toISOString(), valid_until: addDays(todayISO(), +S.settings.quote.validDays || 15), order_id: null }; upsert('quotes', n); go('quote', n.id); toast('Cotización duplicada'); },
  delQuote: (d) => { if (!confirm('¿Eliminar esta cotización?')) return; remove('quotes', d.id); UI.view = null; render(); },
  quoteToClient: (d) => {
    const q = find('quotes', d.id), pr = q.prospect || {}, cid = uid('c');
    upsert('clients', { id: cid, name: pr.name, phone: pr.phone || '', email: pr.email || '', dispatch_channel_pref: 'WHATSAPP', dispatch_format_pref: 'BOTH', status: 'ACTIVE', notes: 'Creado desde la cotización ' + q.number, fee_type: 'MONTHLY', monthly_fee: 0, tags: [], service_days: [] });
    if (pr.address) upsert('properties', { id: uid('p'), client_id: cid, address: pr.address, municipality: '', gate_code: '', access_notes: '', service_days: [], dates: [], lat: DEPOT.lat, lng: DEPOT.lng });
    upsert('quotes', { ...q, client_id: cid }); toast('Guardado como cliente');
  },
  quoteToOrder: (d) => {
    const q = find('quotes', d.id), props = T('properties').filter((p) => p.client_id === q.client_id);
    if (!props.length) return alert('Este cliente no tiene propiedades. Agrega una primero en su ficha.');
    if (props.length === 1) return A.quoteOrderAt({ id: q.id, p: props[0].id });
    openSheet('¿En qué propiedad?', `<div class="chips">${props.map((p) => chip(p.address, false, 'quoteOrderAt', { id: q.id, p: p.id })).join('')}</div>`);
  },
  quoteOrderAt: (d) => {
    const q = find('quotes', d.id), id = uid('wo'), t = quoteTotals(q);
    closeSheet();
    upsert('workOrders', { id, client_id: q.client_id, property_id: d.p, type: 'Reparación de Equipos', status: 'OPEN', description: `Cotización ${q.number}: ` + q.lines.map((l) => l.description).join('; '), price: t.total, checklist: mkChecklist(id, q.lines.map((l) => l.description)), client_note: '', created_at: new Date().toISOString() });
    upsert('quotes', { ...find('quotes', q.id), order_id: id }); toast('Orden de trabajo creada (pestaña Órdenes)');
  },
  openCatalog, openEquip, openTiers,
  openSnaps: () => openSnaps(),
  expPer: (d) => { UI.expPer = d.v; render(); },
  expShift: (d) => { const m = UI.expMonth || todayISO().slice(0, 7); let y = +m.slice(0, 4), mo = +m.slice(5); if ((UI.expPer || 'month') === 'year') y += +d.d; else { mo += +d.d; if (mo < 1) { mo = 12; y--; } if (mo > 12) { mo = 1; y++; } } UI.expMonth = `${y}-${String(mo).padStart(2, '0')}`; render(); },
  expManual: () => { UI.xd = { id: null, date: todayISO(), vendor: '', subtotal: '', tax: '', total: '', method: '', note: '', photo: null, raw: '', items: [{ desc: '', qty: '1', amount: '', cat: 'Otros', type: 'Sin clasificar' }], warn: '' }; renderX(); },
  expOpen: (d) => { const e = find('expenses', d.id); if (e) openExpense(e); },
  xAddLine: () => { UI.xd.items.push({ desc: '', qty: '1', amount: '', cat: 'Otros', type: 'Sin clasificar' }); renderX(); },
  xDelLine: (d) => { UI.xd.items.splice(+d.i, 1); renderX(); },
  xRecalc: () => { const X = UI.xd, sum = r2(X.items.reduce((s, i) => s + (+i.amount || 0), 0)); X.subtotal = sum.toFixed(2); X.total = r2(sum + (+X.tax || 0)).toFixed(2); renderX(); },
  xSave: () => {
    const X = UI.xd, items = X.items.filter((i) => (i.desc || '').trim() || +i.amount).map((i) => ({ desc: (i.desc || '').trim(), qty: +i.qty || 1, amount: r2(i.amount), cat: EXP_TYPE_CAT[i.type] || i.cat || 'Otros', type: i.type || 'Sin clasificar' }));
    const sum = r2(items.reduce((s, i) => s + i.amount, 0)), subtotal = X.subtotal === '' ? sum : r2(X.subtotal), tax = r2(X.tax), total = X.total === '' ? r2(subtotal + tax) : r2(X.total);
    if (!X.date) return toast('Falta la fecha');
    if (!total && !items.length) return toast('Falta el total o algún renglón');
    upsert('expenses', { id: X.id || uid('x'), date: X.date, vendor: (X.vendor || '').trim(), subtotal, tax, total, method: X.method, note: (X.note || '').trim(), photo: X.photo || null, items, created_at: X.created_at || new Date().toISOString() });
    UI.xd = null; closeSheet(); toast('Recibo guardado'); render();
  },
  xDel: () => { if (!confirm('¿Eliminar este recibo?')) return; remove('expenses', UI.xd.id); UI.xd = null; closeSheet(); render(); toast('Recibo eliminado'); },
  snapRestore: async (d) => {
    const s = await idbGet(d.k); if (!s || !s.db) return toast('Esa copia no se pudo leer');
    if (!confirm(`Se reemplazarán los datos actuales por la copia (${snapCounts(s.db).clients} cliente(s)). Antes se guarda una copia de lo que hay ahora. ¿Continuar?`)) return;
    if (S.db && (S.db.clients.length || S.db.properties.length) && !S.loadFailed) await idbSet('snap_before_restore', { ts: new Date().toISOString(), db: S.db, settings: S.settings, counts: snapCounts(S.db) });
    S.loadFailed = false; S.db = migrateDb(s.db); S.settings = mergeSettings(s.settings); S.queue = []; S.demoPurged = true; UI.drafts = {}; UI.view = null;
    persist(); closeSheet(); render(); toast('Copia recuperada');
  },
  eqCat: (d) => { UI.eqCat = d.c; renderEq(); },
  eqAdd: () => { S.settings.equip.push({ id: uid('e'), cat: UI.eqCat, name: '', cost: '', markup: '' }); renderEq(); },
  eqDel: (d) => { S.settings.equip = S.settings.equip.filter((e) => e.id !== d.id); persist(); renderEq(); },
  tierAdd: () => { S.settings.tiers.push({ upTo: '', price: '' }); renderTiers(); },
  tierDel: (d) => { S.settings.tiers.splice(+d.i, 1); persist(); renderTiers(); },
  applyTier: (d) => { const p = find('properties', d.id); upsert('properties', { ...p, fee: +d.v }); toast('Precio aplicado a la propiedad'); },
  qEqCat: (d) => { UI.qd.eqCat = UI.qd.eqCat === d.c ? '' : d.c; renderQ(); },
  qAddEq: (d) => { const e = S.settings.equip.find((x) => x.id === d.id), L = UI.qd.lines; if (!e) return; if (L.length === 1 && !L[0].description && !L[0].price) L.length = 0; L.push({ description: e.name, qty: '1', price: eqPrice(e, S.settings) ? String(eqPrice(e, S.settings)) : '' }); renderQ(); },
  catAdd: () => { S.settings.catalog.push({ name: '', price: 0 }); renderCat(); },
  catDel: (d) => { S.settings.catalog.splice(+d.i, 1); persist(); renderCat(); },
  openCal: (d) => openCal(d.id),
  calNav: (d) => { const C = UI.cal; C.m += +d.v; if (C.m < 0) { C.m = 11; C.y--; } if (C.m > 11) { C.m = 0; C.y++; } renderCal(); },
  calDay: (d) => { const p = find('properties', UI.cal.pid), has = dateEntry(p, d.d); saveDates(p, has ? p.dates.filter((x) => x.d !== d.d) : [...(p.dates || []), { d: d.d, t: p.def_time || '' }]); },
  calClear: () => { const p = find('properties', UI.cal.pid), pre = `${UI.cal.y}-${pad2(UI.cal.m + 1)}`; saveDates(p, (p.dates || []).filter((x) => !x.d.startsWith(pre))); },
  lockNow,
  pinKey: (d) => { if (UI.checking || !S.lock) return; if (d.k === '⌫') UI.pin = UI.pin.slice(0, -1); else if (UI.pin.length < S.lock.len) UI.pin += d.k; UI.pinErr = ''; lockRender(); if (UI.pin.length === S.lock.len) tryPin(); },
  openPinSetup: () => pinSheet(S.lock ? 'change' : 'set'), openPinRemove: () => pinSheet('remove'),
  setAutoLock: (d) => { S.lock.auto = +d.v; persist(); render(); },
  savePin: async (d) => {
    const v = (id) => ((document.getElementById(id) || {}).value || '').trim();
    if (d.mode !== 'set' && (await hashPin(v('lk_cur'), S.lock.salt)) !== S.lock.hash) return toast('La clave actual no es correcta');
    if (d.mode === 'remove') { S.lock = null; persist(); closeSheet(); render(); return toast('Clave eliminada'); }
    const a = v('lk_a');
    if (!/^\d{4,6}$/.test(a)) return toast('La clave debe tener de 4 a 6 números');
    if (a !== v('lk_b')) return toast('Las dos claves no coinciden');
    const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
    S.lock = { salt, hash: await hashPin(a, salt), len: a.length, auto: S.lock ? S.lock.auto : 5, bio: S.lock ? !!S.lock.bio : false, fails: 0, until: 0 };
    persist(); closeSheet(); render(); toast('Clave guardada');
  },
  useGps: async () => {
    const msg = document.getElementById('gps_msg'), set = (t) => { if (msg) msg.textContent = t; };
    const la = document.querySelector('#frm [name="lat"]'), ln = document.querySelector('#frm [name="lng"]');
    if (!la || !ln) return;
    set('Buscando señal GPS… espera unos segundos.');
    const f = await getFix(30000, { goal: 8, onProgress: (b) => set(`Afinando señal GPS… precisión actual ±${Math.round(b.acc)} m (espera hasta que baje de 10 m)`) });
    if (f.err) return set(f.err === 'denied' ? 'Chrome no tiene permiso de ubicación. Toca el candado junto a la dirección → Permisos → Ubicación → Permitir.' : 'No se pudo obtener la ubicación. Revisa que el GPS del teléfono esté encendido y sal a cielo abierto.');
    la.value = f.lat.toFixed(6); ln.value = f.lng.toFixed(6);
    const acc = Math.round(f.acc), weak = acc > 20 ? ' Precisión baja: aléjate de techos o árboles y vuelve a tocar el botón.' : '';
    set(`✓ Ubicación guardada (precisión ±${acc} m).${weak}`);
    if (!online()) return;
    const ad = document.querySelector('#frm [name="address"]'), mu = document.querySelector('#frm [name="municipality"]');
    const g = await reverseGeocode(f.lat, f.lng);
    if (g) {
      let filled = false;
      if (ad && !ad.value.trim() && g.address) { ad.value = g.address; filled = true; }
      if (mu && !mu.value.trim() && g.municipality) { mu.value = g.municipality; filled = true; }
      if (filled) set(`✓ Ubicación guardada (±${acc} m). Dirección sugerida: revísala y corrígela si hace falta.${weak}`);
    }
  },
  openCalc: () => { UI.calc = null; go('calc', 'x'); },
  calcReset: () => { UI.calc = null; render(); },
  propChem: (d) => {
    const p = find('properties', d.id); if (!p) return;
    const def = chemPrefs(S.settings.chem), cur = p.chem || {};
    openSheet('🧪 Productos de ' + p.address, `${muted('Elige qué productos usas en ESTA propiedad. Con «predeterminado» usa lo que pusiste en Ajustes.')}<div class="mt-s"></div>${CHEM_CATS.map((c) => fld(c.l, `<select data-pchem="${p.id}:${c.k}"><option value="">${esc('Predeterminado: ' + c.list[def[c.k]].name)}</option>${optList(Object.entries(c.list).map(([k, v]) => [k, v.name]), cur[c.k])}</select>`)).join('')}<div class="mt"></div>${btn('Listo', 'closeSheet')}`);
  },
  openPdfSettings: () => { UI.tab = 'msg'; UI.setTab = 'facturas'; UI.view = null; render(); },
  setTab: (d) => { UI.setTab = d.v; render(); },
  openTemplates: () => { UI.tab = 'msg'; UI.setTab = 'facturas'; UI.view = null; render(); setTimeout(() => { const e = document.getElementById('tpl_sec'); if (e) e.scrollIntoView(); }, 60); },
  viewRef: (d) => { const p = find('properties', d.id); if (p && p.photo) openSheet(esc(p.address), `<img class="refbig" src="${p.photo.uri}" alt="">`); },
  delRef: (d) => { const p = find('properties', d.id); if (p && confirm('¿Quitar la foto de esta propiedad?')) { const q = { ...p }; delete q.photo; upsert('properties', q); } },
  delLogo: () => { S.settings.logo = null; persist(); render(); },
  resetPdf: () => { if (confirm('Se restauran las opciones de PDF (el logo y los datos del negocio se conservan).')) { const d = mergeSettings(null); S.settings.invoice = d.invoice; S.settings.report = d.report; persist(); render(); } },
  previewPdf: async (d) => {
    let doc = null;
    if (d.kind === 'invoice') {
      const inv = [...T('invoices')].sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))[0], c = inv && find('clients', inv.client_id);
      if (c) doc = buildInvoiceDoc(c, inv, S.settings, S.db);
    } else {
      const st = [...T('stops')].filter((x) => x.status !== 'PENDING').pop() || T('stops')[0];
      if (st) doc = buildStopDoc(S.db, st.id, S.settings);
    }
    if (!doc) return toast(d.kind === 'invoice' ? 'Crea una factura primero para ver la vista previa.' : 'Crea una ruta con paradas para ver la vista previa.');
    const blob = new Blob([buildPdf(doc.title, doc.lines, doc.opts)], { type: 'application/pdf' });
    downloadBlob(blob, 'vista-previa-' + doc.fileName);
    toast('Vista previa generada (revisa Descargas)');
  },
  tab: (d) => { UI.tab = d.v; UI.view = null; render(); },
  back: () => { UI.view = null; render(); },
  closeSheet,
  install: async () => { const e = UI.installEvt; if (!e) return; e.prompt(); await e.userChoice; UI.installEvt = null; render(); },
  sendRouteWa: () => {
    const txt = routeText(routeDate()); if (!txt) return toast('No hay paradas en esta fecha');
    const ph = (S.settings.biz && S.settings.biz.phone) || '';
    window.open(digits(ph).length >= 10 ? waLink(ph, txt) : 'https://wa.me/?text=' + encodeURIComponent(txt), '_blank');
  },
  otw: (d, el, ev) => {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    const s = find('stops', d.id), p = s && find('properties', s.property_id), c = p && find('clients', p.client_id);
    if (!c) return;
    if (!digits(c.phone)) return alert(c.name + ' no tiene teléfono guardado.');
    window.open(waLink(c.phone, `Hola ${c.name}, le escribe ${S.settings.biz.name || 'Elite Pool Service PR'}. Voy en camino para el servicio de hoy. ¡Hasta pronto!`), '_blank');
  },
  reopenStop: (d, el, ev) => {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    const s = find('stops', d.id); if (!s || s.status !== 'DONE') return;
    if (s.invoice_id && find('invoices', s.invoice_id)) return alert('Esta visita ya está en una factura. Elimina primero el borrador de la factura (o no la reabras).');
    if (!confirm('¿Reabrir este servicio para corregirlo? Volverá a "en progreso".')) return;
    upsert('stops', { ...s, status: 'IN_PROGRESS', check_out_time: null, completed_at: null });
    const r = find('routes', s.route_id); if (r && r.status === 'DONE') upsert('routes', { ...r, status: 'IN_PROGRESS' });
    toast('Servicio reabierto'); render();
  },
  toggleNotify: async () => {
    const n = S.settings.notify; n.on = !n.on; persist();
    if (n.on && window.EP_NATIVE) { const r = await window.EP_NATIVE.askPermission(); if (r !== 'ok') { n.on = false; persist(); toast('Permiso de notificaciones denegado: actívalo en los ajustes de Android'); } else toast('Aviso diario activado'); }
    render();
  },
  testNotify: async () => {
    const N = window.EP_NATIVE; if (!N) return;
    const ps = dayProps(todayISO());
    const r = await N.test('🏊 Prueba de aviso', ps.length ? ps.map(propLine).join('\n') : 'Así se verá tu aviso diario.');
    toast(r === 'ok' ? 'En unos 5 segundos llega el aviso de prueba' : 'Permiso de notificaciones denegado');
  },
  syncNow,
  drivePaste: () => { const v = (document.getElementById('drv_paste') || {}).value || ''; if (!/^com\.elitepoolservice\.pr:\/\/drive/.test(v.trim())) { toast('Ese código no es válido. Cópialo de nuevo.'); return; } driveDeep(v.trim()); },
  drivePhotosNow: async () => { UI.driveErr = ''; toast('Subiendo fotos…'); const n = await driveUploadPhotos(true); toast(n ? `📷 ${n} foto(s) subidas a Drive` : (UI.driveErr ? 'No se pudo subir' : 'No hay fotos pendientes')); render(); },
  driveNow: async () => { UI.driveErr = ''; toast('Conectando con Google…'); const ok = await driveUpload(true); toast(ok ? '☁️ Respaldo subido a Google Drive' : 'No se pudo subir a Drive'); if (ok && S.settings.drive.photos !== false) { const n = await driveUploadPhotos(true); if (n) toast(`📷 ${n} foto(s) subidas a Drive`); } render(); },
  backupJson: () => { downloadBlob(backupBlob(), `respaldo-elite-pool-${todayISO()}.json`); markBackup('Respaldo guardado en Descargas'); },
  backupFull: () => { if (!confirm(`Este respaldo lleva las fotos (~${photoMB()} MB) y puede trabar el teléfono si hay muchas. ¿Continuar?`)) return; downloadBlob(backupBlob(true), `respaldo-completo-elite-pool-${todayISO()}.json`); markBackup('Respaldo completo guardado'); },
  shareBackup: async () => {
    const file = new File([backupBlob()], `respaldo-elite-pool-${todayISO()}.json`, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Respaldo Elite Pool Service PR' }); markBackup('Respaldo enviado'); return; } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    downloadBlob(file, file.name); markBackup('Respaldo guardado en Descargas');
  },
  pcOpen: () => {
    const g = (k) => { const e = document.querySelector(`#frm [name="${k}"]`); return e ? e.value.trim() : ''; };
    const F = UI.form || {};
    UI.pcCtx = { id: F.id || '', parent: F.parent || '' };
    UI.wbDraft = { id: F.id || '', parent: F.parent || '', v: { name: g('name'), type: g('type') || 'Pool', gallons: g('gallons') } };
    if (!UI.pc) UI.pc = PC0();
    pcSheet();
  },
  pcShape: (d) => { UI.pc.shape = d.v; pcSheet(); },
  pcUnit: (d) => { UI.pc.unit = d.v; pcSheet(); },
  pcUse: () => {
    const r = poolGallons(UI.pc); if (!r) { toast('Faltan medidas o profundidad'); return; }
    const c = UI.pcCtx || {}; UI.wbDraft = { id: c.id || '', parent: c.parent || '', v: { ...((UI.wbDraft || {}).v || {}), gallons: String(r.gal) } };
    openForm('wb', c.id || '', c.parent || ''); toast('Volumen puesto: ' + r.gal.toLocaleString('es-PR') + ' gal');
  },
  pcMap: () => {
    const p = pcProp(), has = p && p.lat && !(Math.abs(p.lat - DEPOT.lat) < 1e-6 && Math.abs(p.lng - DEPOT.lng) < 1e-6);
    UI.cmap = UI.cmap || { lat: has ? p.lat : DEPOT.lat, lng: has ? p.lng : DEPOT.lng, z: CM_Z, pts: [] };
    if (has && !UI.cmap.pts.length) { UI.cmap.lat = p.lat; UI.cmap.lng = p.lng; UI.cmap.z = CM_Z; }
    cmapSheet(); if (!has && !UI.cmap.pts.length) toast('Esta propiedad no tiene GPS: toca «Mi ubicación» estando en la casa');
  },
  cmAdd: () => { const m = UI.cmap; m.pts.push({ lat: m.lat, lng: m.lng }); UI.cmDraw(); },
  cmUndo: () => { UI.cmap.pts.pop(); UI.cmDraw(); },
  cmClear: () => { UI.cmap.pts = []; UI.cmDraw(); },
  cmZoom: (d) => { const m = UI.cmap; m.z = Math.max(15, Math.min(CM_Z, m.z + (+d.d))); UI.cmDraw(); },
  cmGps: () => {
    if (!navigator.geolocation) { toast('Este teléfono no da ubicación'); return; }
    navigator.geolocation.getCurrentPosition((pos) => { UI.cmap.lat = pos.coords.latitude; UI.cmap.lng = pos.coords.longitude; UI.cmap.z = CM_Z; UI.cmDraw(); }, () => toast('No pude obtener la ubicación'), { enableHighAccuracy: true, timeout: 15000 });
  },
  cmUse: () => {
    const st = cmStats(); if (!st) { toast('Marca al menos 3 puntos'); return; }
    Object.assign(UI.pc, { shape: 'FREE', unit: 'ft', area: st.area_ft2, L: String(st.L_ft), W: String(st.W_ft) }); pcSheet();
  },
  pcAr: () => {
    try { localStorage.setItem('ep_calc', JSON.stringify({ calc: UI.pc, ctx: UI.pcCtx, draft: UI.wbDraft })); } catch (e) { /* nada */ }
    const apk = !!window.EP_NATIVE, url = (apk ? DRIVE_WEB : new URL('./', location.href).href) + 'ar.html' + (apk ? '?app=1' : '');
    if (apk) window.open(url, '_blank'); else location.href = url;
  },
  photosOpen: (d) => photosSheet(+d.d || 0),
  photosSend: (d) => photosSend(+d.d || 0, +d.i || 0),
  exportXlsx: () => { downloadBlob(buildXlsx(backupSheets(S.db)), `clientes-elite-pool-${todayISO()}.xlsx`); toast('Excel guardado en Descargas'); },
  pick: (d, el) => { const seg = el.parentElement; seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === el)); seg.previousElementSibling.value = d.v; },
  submitForm,

  /* rutas */
  createRoute: (d) => {
    const date = routeDate(), rid = uid('r');
    upsert('routes', { id: rid, date, technician_id: ME, status: 'PLANNED' });
    const n = addStopsFor(rid, d.all === '1' ? activeProps() : scheduledProps(date), 0);
    toast(n ? `Ruta creada con ${n} parada(s)` : 'Ruta creada sin paradas');
  },
  moveSheet: (d) => moveSheet(d.ids.split(',')),
  pauseSheet: (d) => {
    const o = d.t === 'c' ? find('clients', d.id) : find('properties', d.id), pz = o.pause || {}, today = todayISO();
    const who = d.t === 'c' ? 'Todas las propiedades de ' + o.name : o.address;
    openSheet('⏸ Pausar servicio', `${muted(esc(who))}<div class="fld mt"><label>Desde (primer día sin servicio)</label><input type="date" id="pz_from" value="${esc(pz.from || today)}"></div>
      <div class="fld"><label>Reanudar el (fecha exacta en que vuelve el servicio)</label><input type="date" id="pz_until" value="${esc(pz.until || '')}"></div>
      <div class="fld"><label>Motivo (opcional)</label><input id="pz_reason" value="${esc(pz.reason || '')}" placeholder="Ej.: de viaje, piscina cerrada"></div>
      ${muted('Deja «Reanudar el» vacío para pausar hasta nuevo aviso. Ese día el servicio vuelve solo a las rutas.')}
      <div class="btns mt">${btn('Guardar pausa', 'savePause', { t: d.t, id: d.id })}${o.pause ? btn('Terminar pausa', 'endPause', { t: d.t, id: d.id }, 'ghost') : ''}</div>`);
  },
  savePause: (d) => {
    const from = ($('#pz_from') || {}).value || todayISO(), until = ($('#pz_until') || {}).value || null, reason = (($('#pz_reason') || {}).value || '').trim();
    if (until && until <= from) return toast('La fecha de reanudar debe ser después de «Desde»');
    const o = d.t === 'c' ? find('clients', d.id) : find('properties', d.id);
    upsert(d.t === 'c' ? 'clients' : 'properties', { ...o, pause: { from, until, reason } });
    closeSheet(); toast('Pausa guardada'); setTimeout(() => (d.t === 'c' ? T('properties').filter((p) => p.client_id === d.id) : [find('properties', d.id)]).forEach(syncRoutes), 0);
  },
  endPause: (d) => {
    const o = d.t === 'c' ? find('clients', d.id) : find('properties', d.id), { pause, ...rest } = o;
    upsert(d.t === 'c' ? 'clients' : 'properties', rest); closeSheet(); toast('Pausa terminada: vuelve a las rutas');
  },
  doMove: (d) => { const r = moveStops(d.ids.split(','), d.to); closeSheet(); if (UI.view && UI.view.type === 'stop') UI.view = null; toast(`${r.moved + r.dup} parada(s) pasadas al ${stepDays(d.to)}`); render(); },
  doMoveDate: (d) => { const v = ($('#mv_date') || {}).value; if (!v) return toast('Escoge una fecha'); A.doMove({ ids: d.ids, to: v }); },
  dropStops: (d) => {
    const ids = d.ids.split(','); if (!confirm(`¿Quitar ${ids.length} parada(s) de la ruta? (La propiedad no se borra)`)) return;
    ids.forEach((id) => { const s = find('stops', id); if (s && s.status === 'PENDING') { skipStop(s); remove('stops', id); if (!T('stops').some((x) => x.route_id === s.route_id)) remove('routes', s.route_id); } });
    if (d.back) UI.view = null; toast('Parada(s) quitadas de la ruta'); render();
  },
  addMissing: () => {
    const r = curRoute(), n = addStopsFor(r.id, scheduledProps(routeDate()), routeStops(r).length);
    toast(`${n} parada(s) añadidas`);
  },
  setRouteDate: (d) => { UI.routeDate = d.v === todayISO() ? null : d.v; UI.map = null; render(); },
  toggleDay: (d, el) => {
    el.classList.toggle('on');
    const wrap = el.parentElement, hid = wrap.previousElementSibling;
    hid.value = [...wrap.querySelectorAll('.chip.on')].map((b) => b.dataset.v).join(',');
  },
  toggleFreqWeek: (d) => { const p = find('properties', d.id), n = +d.w, cur = p.freq_weeks && p.freq_weeks.length ? p.freq_weeks : [1]; const nx = cur.includes(n) ? cur.filter((x) => x !== n) : [...cur, n].sort(); upsert('properties', { ...p, freq_weeks: nx.length ? nx : [n] }); },
  togglePropDay: (d) => {
    const p = find('properties', d.id), n = +d.d, cur = p.service_days || [];
    upsert('properties', { ...p, service_days: cur.includes(n) ? cur.filter((x) => x !== n) : [...cur, n].sort() });
  },
  optimize: async () => {
    const stops = routeStops(curRoute()), fixed = stops.filter((s) => s.status !== 'PENDING'), pend = stops.filter((s) => s.status === 'PENDING');
    if (!pend.length) return toast('No hay paradas pendientes');
    toast('Buscando tu ubicación…');
    const f = await getFix(12000, { goal: 20 });
    let start = null, src = '';
    if (!f.err) { start = { lat: f.lat, lng: f.lng }; UI.lastPos = start; src = 'desde tu ubicación actual'; }
    else if (UI.lastPos) { start = UI.lastPos; src = 'desde tu última ubicación conocida'; }
    else { const lastDone = fixed.map((s) => find('properties', s.property_id)).filter(Boolean).pop(); start = lastDone || DEPOT; src = lastDone ? 'desde la última parada hecha (sin GPS)' : 'sin GPS: desde el punto base'; }
    const props = T('properties'), before = pend.map((s) => find('properties', s.property_id)).filter(Boolean);
    const order = optimizeOrder(pend, props, start);
    const km0 = routeKm(before, start), km1 = routeKm(order.map((id) => find('properties', find('stops', id).property_id)).filter(Boolean), start);
    [...fixed.map((s) => s.id), ...order].forEach((id, i) => { const s = find('stops', id); if (s.order_index !== i) upsert('stops', { ...s, order_index: i }); });
    toast(`Ruta optimizada ${src} · ≈${km1.toFixed(1)} km en línea recta${km0 - km1 > 0.2 ? ` (ahorras ≈${(km0 - km1).toFixed(1)} km)` : ''}`);
  },
  viewPhoto: (d) => { const p = find('photos', d.id); if (!p) return; const pr = find('properties', (T('stops').find((s) => s.id === p.owner_id) || {}).property_id); openSheet(`${p.kind === 'BEFORE' ? 'Antes' : 'Después'} · ${fmtDate((p.taken_at || '').slice(0, 10))}`, `<img class="refbig" src="${p.uri}" alt="">${pr ? muted(esc(pr.address), 'mt-s') : ''}<div class="btns mt-s">${p.owner_type === 'STOP' ? btn('Abrir la visita', 'openStop', { id: p.owner_id }, 'sm ghost') : ''}</div>`); },
  togglePhotos: (d) => { UI.photoOpen = UI.photoOpen === d.id ? null : d.id; UI.photoAll = null; render(); },
  photoAll: (d) => { UI.photoAll = UI.photoAll === d.id ? null : d.id; render(); },
  openStop: (d) => go('stop', d.id),
  startStop: async (d) => {
    toast('Registrando ubicación…');
    const c = await getCoords(), s = find('stops', d.id), r = curRoute();
    upsert('stops', { ...s, status: 'IN_PROGRESS', check_in_time: stampFor(s.route_id), check_in_lat: c ? c.lat : null, check_in_lng: c ? c.lng : null });
    if (r && r.status === 'PLANNED') upsert('routes', { ...r, status: 'IN_PROGRESS' });
    if (!c) toast('Check-in sin GPS (permiso denegado o sin señal)');
  },
  completeStop: (d) => {
    const s = find('stops', d.id), send = d.send === '1';
    const hasR = s.active_water_body_ids.some((w) => T('readings').some((r) => r.stop_id === s.id && r.water_body_id === w));
    const pool = isPoolClient(find('clients', find('properties', s.property_id).client_id));
    if (pool && !hasR && !confirm('No guardaste lecturas químicas en esta parada. ¿Completar de todos modos?')) return;
    if (s.status !== 'DONE') {
      upsert('stops', { ...s, status: 'DONE', check_out_time: stampFor(s.route_id), completed_at: new Date().toISOString() });
      const r = curRoute();
      if (r && routeStops(r).every((x) => x.status === 'DONE')) { upsert('routes', { ...r, status: 'DONE' }); autoSaveEnd(); }
    }
    UI.view = null; render();
    if (send) A.sendStop({ id: s.id });
  },
  sendStop: (d) => {
    const s = find('stops', d.id), p = find('properties', s.property_id);
    openDispatch(p.client_id, 'REPORT', buildStopDoc(S.db, s.id, S.settings));
  },
  toggleWb: (d) => {
    const s = find('stops', d.stop), ids = s.active_water_body_ids.includes(d.wb) ? s.active_water_body_ids.filter((x) => x !== d.wb) : [...s.active_water_body_ids, d.wb];
    upsert('stops', { ...s, active_water_body_ids: ids });
  },
  saveStopReading: (d) => {
    const v = UI.drafts[d.key] || {}, ex = T('readings').find((r) => r.stop_id === d.stop && r.water_body_id === d.wb);
    upsert('readings', { id: ex ? ex.id : `rd_${d.stop}_${d.wb}`, stop_id: d.stop, water_body_id: d.wb, ...Object.fromEntries(PARAMS.map((p) => [p.key, numOf(v[p.key])])), created_at: new Date().toISOString() });
    toast('Lecturas guardadas');
  },
  saveChemReading: (d) => {
    const v = UI.drafts[d.key] || {};
    upsert('readings', { id: uid('rd'), stop_id: null, water_body_id: d.wb, ...Object.fromEntries(PARAMS.map((p) => [p.key, numOf(v[p.key])])), created_at: new Date().toISOString() });
    delete UI.drafts[d.key]; UI.chem.n++; UI.chem.gal = '';
    toast('Lectura guardada en el historial');
  },
  applyDose: (d) => {
    const wb = find('waterBodies', d.wb), v = UI.drafts[d.key] || {};
    const dose = suggestDoses(Object.fromEntries(PARAMS.map((p) => [p.key, numOf(v[p.key])])), wb.gallons, chemOpts(d.wb))[+d.i];
    if (!dose || dose.amount == null) return;
    const dup = T('dosages').find((x) => x.stop_id === d.stop && x.water_body_id === d.wb && x.chemical_name === dose.chemical_name);
    if (dup) remove('dosages', dup.id);
    else upsert('dosages', { id: uid('ds'), stop_id: d.stop, water_body_id: d.wb, chemical_name: dose.chemical_name, amount: dose.amount, unit: dose.unit });
  },
  addToRouteSheet: () => {
    const r = curRoute(), have = new Set(r ? routeStops(r).map((x) => x.property_id) : []);
    const list = activeProps().filter((p) => !have.has(p.id)).sort((a, b) => clientName(a.client_id).localeCompare(clientName(b.client_id)));
    openSheet('Añadir a la ruta del ' + fmtDate(routeDate()), `${muted('Sirve para un trabajo especial o un día completo de otro servicio (lavado a presión, pintura…). Los clientes de «otros servicios» no muestran químicos.')}
      ${list.length ? `<div class="cols">${list.map((p) => `<div class="card tap" data-act="addToRoute" data-pid="${p.id}"><b>${esc(clientName(p.client_id))}</b>${muted(esc(p.address) + (isPoolClient(find('clients', p.client_id)) ? '' : ' · otro servicio'))}</div>`).join('')}</div>` : empty('No hay más propiedades para añadir.')}`);
  },
  addToRoute: (d) => {
    const p = find('properties', d.pid); if (!p) return;
    let r = curRoute(); if (!r) { r = { id: uid('r'), date: routeDate(), technician_id: ME, status: 'PLANNED' }; upsert('routes', r); }
    if (r.status === 'DONE') upsert('routes', { ...r, status: 'PLANNED' });
    addStopsFor(r.id, [p], routeStops(r).length);
    T('stops').filter((x) => x.route_id === r.id && x.property_id === p.id).forEach((x) => upsert('stops', { ...x, manual: true }));
    closeSheet(); toast('Añadido a la ruta');
  },
  propSheet: (d) => {
    openSheet('Proponer producto al cliente', `${fld('Producto *', input('pp_name', d.name || '', 'placeholder="Ej. Alguicida, herbicida, removedor de fosfato"'))}
      <div class="g2">${fld('Cantidad (opcional)', input('pp_qty', '', 'placeholder="Ej. 1 galón"'))}${fld('Precio al cliente ($)', input('pp_price', '', 'inputmode="decimal"'))}</div>
      ${fld('Mi costo ($, opcional)', input('pp_cost', '', 'inputmode="decimal"'))}${muted('Se guarda como «pendiente de aprobación»: no se cobra hasta que el cliente apruebe y lo marques instalado.')}${btn('Guardar propuesta', 'saveProp', { stop: d.stop })}`);
  },
  saveProp: (d) => {
    const name = $('#pp_name').value.trim(), qty = $('#pp_qty').value.trim(), s = find('stops', d.stop);
    if (!name) return toast('Escribe el producto');
    upsert('shoppingItems', { id: uid('sh'), stop_id: s.id, client_id: find('properties', s.property_id).client_id, item_name: qty ? `${name} (${qty})` : name, cost: toNum($('#pp_cost').value) || 0, price: toNum($('#pp_price').value) || 0, status: 'REQUIRED', approval: 'PENDING', assigned_to: techList()[0] || '', created_at: new Date().toISOString() });
    closeSheet(); toast('Propuesta guardada');
  },
  sendProp: (d) => {
    const i = find('shoppingItems', d.id), c = find('clients', i.client_id);
    if (!digits(c.phone)) return alert(c.name + ' no tiene teléfono guardado.');
    window.open(waLink(c.phone, `Hola ${c.name}, le escribe ${S.settings.biz.name || 'Elite Pool Service PR'}. Durante el servicio de su piscina recomendamos este producto:\n\n🧴 ${i.item_name}\nPrecio: ${money(i.price)}\n\n¿Nos autoriza a aplicarlo? Responda SÍ para aprobarlo o NO si prefiere no hacerlo. ¡Gracias!`), '_blank');
  },
  setApproval: (d) => {
    const i = find('shoppingItems', d.id);
    upsert('shoppingItems', { ...i, approval: d.v, status: d.v === 'REJECTED' ? 'REJECTED' : i.status });
    toast(d.v === 'APPROVED' ? 'Aprobado: aplícalo y márcalo instalado en Compras' : 'Rechazado por el cliente');
  },
  issueSheet: (d) => {
    UI.iss = { stop: d.stop, type: '', causes: [], actions: [] };
    openSheet('Registrar problema', '<div id="issbox"></div>'); renderIssue();
  },
  issType: (d) => { UI.iss.type = d.v; UI.iss.causes = []; UI.iss.actions = []; renderIssue(); },
  issTog: (d) => { const a = UI.iss[d.k], i = a.indexOf(d.v); if (i >= 0) a.splice(i, 1); else a.push(d.v); renderIssue(); },
  saveIssue: () => {
    const I = UI.iss, s = find('stops', I.stop), note = (($('#iss_note') || {}).value || '').trim();
    if (!I.type) return toast('Elige el problema');
    upsert('stops', { ...s, issues: [...(s.issues || []), { id: uid('is'), type: I.type, causes: I.causes, actions: I.actions, note }] });
    closeSheet(); toast('Problema registrado');
  },
  delIssue: (d) => { const s = find('stops', d.stop); upsert('stops', { ...s, issues: (s.issues || []).filter((i) => i.id !== d.id) }); },
  addPart: (d) => {
    const el = $('#part_name'), name = el && el.value.trim(), s = find('stops', d.stop);
    if (!name) return;
    upsert('shoppingItems', { id: uid('sh'), stop_id: s.id, client_id: find('properties', s.property_id).client_id, item_name: name, cost: 0, price: 0, status: 'REQUIRED', assigned_to: techList()[0] || '', created_at: new Date().toISOString() });
  },
  delPhoto: (d) => { if (confirm('¿Quitar esta foto?')) remove('photos', d.id); },

  /* clientes */
  setClientFilter: (d) => { UI.clientFilter = d.v; render(); },
  newClient: () => openForm('client'), openClient: (d) => go('client', d.id), editClient: (d) => openForm('client', d.id),
  setPref: (d) => upsert('clients', { ...find('clients', d.id), [d.f]: d.v }),
  toggleArchive: (d) => { const c = find('clients', d.id); upsert('clients', { ...c, status: c.status === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE' }); },
  delClient: (d) => { if (confirm('¿Estás seguro de eliminar este cliente y todo su historial de piscinas asociado?')) { removeClient(d.id); UI.view = null; render(); } },
  newProp: (d) => openForm('prop', null, d.c), editProp: (d) => openForm('prop', d.id, d.c),
  newWb: (d) => openForm('wb', null, d.p), editWb: (d) => openForm('wb', d.id, d.p),
  newEquip: (d) => openForm('equip', null, d.w), editEquip: (d) => openForm('equip', d.id),
  delProp: (d) => {
    if (T('stops').some((s) => s.property_id === d.id)) return alert('Esta propiedad tiene historial de paradas. Archiva al cliente para conservar el historial.');
    if (!confirm('¿Eliminar esta propiedad con sus cuerpos de agua y equipos?')) return;
    T('waterBodies').filter((w) => w.property_id === d.id).forEach((w) => { T('equipment').filter((e) => e.water_body_id === w.id).forEach((e) => remove('equipment', e.id)); remove('waterBodies', w.id); });
    remove('properties', d.id);
  },
  delWb: (d) => {
    if (T('readings').some((r) => r.water_body_id === d.id)) return alert('Este cuerpo de agua tiene lecturas históricas. Archiva al cliente para conservarlas.');
    if (!confirm('¿Eliminar este cuerpo de agua y sus equipos?')) return;
    T('equipment').filter((e) => e.water_body_id === d.id).forEach((e) => remove('equipment', e.id));
    remove('waterBodies', d.id);
  },
  delEquip: (d, el, ev) => { ev.stopPropagation(); if (confirm('¿Eliminar este equipo?')) remove('equipment', d.id); },

  /* químicos */
  chemClient: (d) => { UI.chem = { clientId: d.id, wbId: '', gal: '', n: UI.chem.n + 1 }; render(); },
  chemWb: (d) => { UI.chem.wbId = d.id; UI.chem.gal = ''; UI.chem.n++; render(); },

  /* órdenes */
  chkReason: (d) => { const tbl = d.kind === 'stop' ? 'stops' : 'workOrders', row = find(tbl, d.owner); upsert(tbl, { ...row, checklist: row.checklist.map((c) => (c.id === d.id ? { ...c, reason: c.reason === d.v ? '' : d.v } : c)) }); },
  taskSheet: (d) => {
    const row = find(d.kind === 'stop' ? 'stops' : 'workOrders', d.owner), have = new Set(row.checklist.map((c) => c.group));
    openSheet('Agregar tareas', `${S.settings.taskLib.map((g, i) => `<div class="row between mt-s"><div><b>${esc(g.name)}</b>${muted(g.tasks.length + ' tarea(s)')}</div>${have.has(g.name) ? muted('ya está') : btn('Agregar', 'addTaskGroupTo', { kind: d.kind, owner: d.owner, i }, 'sm')}</div>`).join('')}
      <h2>Tarea suelta</h2>${fld('Escribe la tarea', '<input id="t_new" placeholder="Ej.: Lavar la acera del frente">')}${btn('Agregar tarea', 'addTaskOne', { kind: d.kind, owner: d.owner })}`);
  },
  addTaskGroupTo: (d) => { const tbl = d.kind === 'stop' ? 'stops' : 'workOrders', row = find(tbl, d.owner), g = S.settings.taskLib[+d.i]; upsert(tbl, { ...row, checklist: [...row.checklist, ...groupToItems(row.id, g, 'x' + uid('')).filter(Boolean)] }); closeSheet(); },
  addTaskOne: (d) => { const v = $('#t_new').value.trim(); if (!v) return toast('Escribe la tarea'); const tbl = d.kind === 'stop' ? 'stops' : 'workOrders', row = find(tbl, d.owner); upsert(tbl, { ...row, checklist: [...row.checklist, { id: uid('t'), label: v, done: false }] }); closeSheet(); },
  addTaskGroup: () => { S.settings.taskLib.push({ id: uid('g'), name: 'Nuevo grupo', auto: false, tasks: [] }); persist(); render(); },
  delTaskGroup: (d) => { if (confirm('¿Eliminar este grupo de tareas?')) { S.settings.taskLib.splice(+d.i, 1); persist(); render(); } },
  setOrderFilter: (d) => { UI.orderFilter = d.v; render(); },
  openOrder: (d) => go('order', d.id), newOrder: newOrderSheet,
  createOrder: () => {
    const g = (id) => $('#' + id).value, cid = g('o_client'), pid = g('o_prop'), custom = g('o_newtype').trim(), type = custom || g('o_type');
    if (!cid || !pid) return toast('Elige cliente y propiedad');
    const id = uid('wo');
    if (custom && !WORK_ORDER_TEMPLATES[custom] && !S.settings.jobTypes.includes(custom)) S.settings.jobTypes.push(custom);
    upsert('workOrders', { id, client_id: cid, property_id: pid, type, status: 'OPEN', description: g('o_desc').trim(), price: sqftPrice(toNum(g('o_rate')), toNum(g('o_sqft'))) ?? (toNum(g('o_price')) || 0), rate: toNum(g('o_rate')) || 0, qty: toNum(g('o_sqft')) || 0, checklist: mkChecklist(id, WORK_ORDER_TEMPLATES[type] || WORK_ORDER_TEMPLATES['Otro servicio']), client_note: '', created_at: new Date().toISOString() });
    closeSheet();
  },
  setOrderStatus: (d) => upsert('workOrders', { ...find('workOrders', d.id), status: d.v }),
  saveOrderNote: (d) => { const rate = toNum($('#wo_rate').value) || 0, qty = toNum($('#wo_qty').value) || 0, pr = sqftPrice(rate, qty); upsert('workOrders', { ...find('workOrders', d.id), rate, qty, price: pr ?? (toNum($('#wo_price').value) || 0), client_note: $('#wo_note').value }); toast(pr != null ? `Guardado: ${qty} pies² × ${money(rate)} = ${money(pr)}` : 'Guardado'); render(); },

  /* compras */
  shopF: (d) => { UI.shop[d.k] = d.v; render(); },
  newItem: () => itemSheet(), editItem: (d) => itemSheet(d.id),
  saveItem: () => {
    const name = $('#i_name').value.trim();
    if (!name) return toast('Falta el nombre de la pieza');
    const old = UI.editItem && find('shoppingItems', UI.editItem);
    upsert('shoppingItems', { id: old ? old.id : uid('sh'), stop_id: old ? old.stop_id : null, client_id: $('#i_client').value, item_name: name, cost: toNum($('#i_cost').value) || 0, price: toNum($('#i_price').value) || 0, status: old ? old.status : 'REQUIRED', assigned_to: $('#i_tech').value, created_at: old ? old.created_at : new Date().toISOString() });
    closeSheet();
  },
  delItem: (d) => { if (confirm('¿Eliminar esta pieza?')) { remove('shoppingItems', d.id); closeSheet(); } },
  advanceItem: (d) => {
    const i = find('shoppingItems', d.id), next = i.status === 'REQUIRED' ? 'PURCHASED' : 'INSTALLED';
    if (next === 'INSTALLED' && i.price <= 0) { toast('Ponle precio a la pieza antes de instalarla'); return itemSheet(i.id); }
    upsert('shoppingItems', { ...i, status: next });
  },

  /* facturas */
  setInvFilter: (d) => { UI.invFilter = d.v; render(); },
  openInvoice: (d) => go('invoice', d.id),
  bulkInvoices: () => {
    const period = todayISO().slice(0, 7), targets = activeClients().filter((c) => c.fee_type === 'JOBS' ? pendingFor(c).has : !T('invoices').some((i) => i.client_id === c.id && i.period === period && !c.bill_split));
    if (!targets.length) return alert(`Todos los clientes activos ya tienen factura de ${period}.`);
    if (confirm(`Se crearán ${targets.length} factura(s) de ${period} (cuota o visitas realizadas + piezas instaladas + órdenes completadas).`)) targets.forEach(createInvoiceFor);
  },
  newInvoice: () => openSheet('Factura individual', `${muted('Elige el cliente (periodo ' + todayISO().slice(0, 7) + ')')}<div class="chips mt-s">${activeClients().map((c) => chip(c.name, false, 'invFor', { id: c.id })).join('')}</div>`),
  genInv: (d) => { const c = find('clients', d.id); if (!createInvoiceFor(c)) return alert('No hay nada pendiente de facturar.'); const mine = T('invoices').filter((i) => i.client_id === c.id); const inv = mine.slice(-1)[0]; persist(); (inv && !c.bill_split) ? go('invoice', inv.id) : (toast('Se crearon las facturas por propiedad. Revísalas en Facturas.'), render()); },
  invFor: (d) => { closeSheet(); if (!createInvoiceFor(find('clients', d.id))) alert('Ese cliente ya tiene factura de este periodo o no tiene nada que facturar.'); },
  setPayment: (d) => upsert('invoices', { ...find('invoices', d.id), payment_method: d.v, payment_methods: [d.v] }),
  togPayment: (d) => {
    const inv = find('invoices', d.id), cur = invMethods(inv).slice(), i = cur.indexOf(d.v);
    if (i >= 0) { if (cur.length === 1) return; cur.splice(i, 1); } else cur.push(d.v);
    upsert('invoices', { ...inv, payment_method: cur[0], payment_methods: cur });
  },
  sendReceipt: (d) => { const p = find('payments', d.id), c = p && find('clients', p.client_id); if (c) openDispatch(c.id, 'RECEIPT', buildReceiptDoc(c, p, S.settings, S.db)); },
  markPaid: (d) => {
    const inv = find('invoices', d.id), bal = invBalance(inv, S.db);
    if (bal > 0) { const r = addPayment({ client_id: inv.client_id, amount: bal, method: PAY_METHODS[inv.payment_method] ? inv.payment_method : 'ATH_MOVIL', invoice_id: inv.id }); render(); offerReceipt(r && r.id); }
    else upsert('invoices', { ...inv, status: 'PAID' });
  },
  renumInvoice: (d) => { const inv = find('invoices', d.id), n = prompt('Nuevo número para esta factura:', invNumber(inv, S.db)); if (n && n.trim()) { upsert('invoices', { ...inv, number: n.trim() }); persist(); render(); } },
  payInvoice: (d) => { const inv = find('invoices', d.id); paySheet('Registrar pago / abono', `Factura ${invNumber(inv, S.db)} · balance ${money(invBalance(inv, S.db))}. Si pagan menos, queda el balance; si pagan más, el sobrante queda como saldo a favor.`, invBalance(inv, S.db), 'savePay', { id: inv.id }); const m = $('#pay_method'); if (m && PAY_METHODS[inv.payment_method]) m.value = inv.payment_method; },
  payAdvance: (d) => paySheet('Pago adelantado', `Cliente: ${find('clients', d.id).name}. Se descontará solo en sus próximas facturas.`, '', 'savePay', { c: d.id }),
  savePay: (d) => {
    const g = (i) => ($('#' + i) || {}).value || '', amount = parseFloat(g('pay_amt').replace(',', '.'));
    if (!(amount > 0)) return toast('Escribe el monto');
    const inv = d.id ? find('invoices', d.id) : null, cid = inv ? inv.client_id : d.c;
    const r = addPayment({ client_id: cid, amount, date: g('pay_date'), method: g('pay_method'), note: g('pay_note'), invoice_id: inv ? inv.id : null });
    closeSheet(); toast(r && r.extra > 0 ? `Pago guardado · ${money(r.extra)} quedó como saldo a favor` : 'Pago guardado'); render();
    offerReceipt(r && r.id);
  },
  delPayment: (d) => {
    const p = find('payments', d.id); if (!p || !confirm('¿Quitar este pago?')) return;
    remove('payments', p.id);
    const inv = p.invoice_id && find('invoices', p.invoice_id);
    if (inv && inv.status === 'PAID' && invBalance({ ...inv, status: 'X' }, S.db) > 0.005) upsert('invoices', { ...inv, status: 'SENT' });
  },
  sendInvoice: (d) => {
    const inv = find('invoices', d.id), c = find('clients', inv.client_id);
    openDispatch(c.id, 'INVOICE', buildInvoiceDoc(c, inv, S.settings, S.db), { after: () => { const cur = find('invoices', inv.id); if (cur && cur.status === 'DRAFT') upsert('invoices', { ...cur, status: 'SENT' }); } });
  },
  delDraft: (d) => {
    const inv = find('invoices', d.id);
    if (!confirm('Las visitas, piezas y órdenes incluidas volverán a quedar pendientes de facturar.')) return;
    inv.lines.forEach((l) => {
      if (l.kind === 'PART' && find('shoppingItems', l.ref_id)) upsert('shoppingItems', { ...find('shoppingItems', l.ref_id), status: 'INSTALLED' });
      if (l.kind === 'WORK_ORDER' && find('workOrders', l.ref_id)) upsert('workOrders', { ...find('workOrders', l.ref_id), status: 'DONE' });
    });
    inv.lines.filter((l) => l.kind === 'PREV' && find('invoices', l.ref_id)).forEach((l) => upsert('invoices', { ...find('invoices', l.ref_id), carried_to: null }));
    T('stops').filter((s) => s.invoice_id === inv.id).forEach((s) => upsert('stops', { ...s, invoice_id: null }));
    remove('invoices', inv.id); UI.view = null; render();
  },

  /* mensajería */
  setTpl: (d) => { const t = TEMPLATES.find((x) => x.id === d.id); UI.msg.tpl = d.id; UI.msg.subject = t.subject; UI.msg.body = t.body; render(); },
  setArea: (d) => { UI.msg.area = d.v; render(); },
  sendBroadcast: (d) => {
    const c = find('clients', d.id);
    if (!UI.msg.body.trim()) return toast('Escribe el mensaje');
    openDispatch(c.id, 'BROADCAST', buildBroadcastDoc(c, UI.msg.body, UI.msg.subject, S.settings), { forceFormat: 'TEXT', after: () => { UI.msg.sent[c.id] = true; scheduleRender(); } });
  },

  /* despacho */
  dispSend: (d) => execDispatch(+d.i),
  dispEdit: () => { UI.dispatch.edit = true; renderDispatch(); },
  dispChannel: (d) => { UI.dispatch.channel = d.v; UI.dispatch.done = []; renderDispatch(); },
  dispFormat: (d) => { UI.dispatch.format = d.v; UI.dispatch.done = []; renderDispatch(); },
};

/* ---------- eventos ---------- */
function onClick(e) {
  const el = e.target.closest('[data-act]');
  if (!el || !A[el.dataset.act]) return;
  if (el.tagName === 'A') e.preventDefault();
  A[el.dataset.act](el.dataset, el, e);
}
function onInput(e) {
  const t = e.target;
  if (t.dataset.rf) { // lectura química: actualiza color y dosis sin redibujar
    const key = t.dataset.rf, v = draftOf(key, null);
    v[t.dataset.p] = t.value;
    const lv = classify(t.dataset.p, numOf(t.value));
    t.className = lv ? 'lv-' + lv : '';
    const lb = document.getElementById(`lv_${key}_${t.dataset.p}`);
    if (lb) { lb.className = 'lvl ' + (lv || ''); lb.textContent = lv ? '● ' + LEVEL_LABEL[lv] : ''; }
    const sg = document.getElementById('sg_' + key);
    if (sg) sg.innerHTML = sugHtml(key, +sg.dataset.gal, v, sg.dataset.stop ? { stop: sg.dataset.stop, wb: sg.dataset.wb } : null, sg.dataset.wbp);
  } else if (t.dataset.calc) {
    const c = calcState(), [a, k] = t.dataset.calc.split('.');
    if (a === 'gal') c.gal = t.value; else if (a === 'v') c.vals[k] = t.value; else c.targets[k] = t.value;
    const o = document.getElementById('calc_out'); if (o) o.innerHTML = calcOutHtml();
  } else if (t.dataset.calcp) {
    const c = calcState(); c.prefs = { ...calcPrefs(), [t.dataset.calcp]: t.value };
    const o = document.getElementById('calc_out'); if (o) o.innerHTML = calcOutHtml();
  } else if (t.dataset.ql) { const [i, k] = t.dataset.ql.split(':'); UI.qd.lines[+i][k] = t.value; const e = document.getElementById('q_tot'); if (e) e.textContent = money(qdTotal()); }
  else if (t.dataset.qp) UI.qd.prospect[t.dataset.qp] = t.value;
  else if (t.dataset.xf) UI.xd[t.dataset.xf] = t.value;
  else if (t.dataset.xl) { const [i, f] = t.dataset.xl.split(':'); UI.xd.items[+i][f] = t.value; if (f === 'desc' && !UI.xd.items[+i].man) { const c = classifyItem(t.value); UI.xd.items[+i].type = c.type; UI.xd.items[+i].cat = c.cat; const sel = document.querySelector(`[data-xlt="${i}"]`); if (sel) sel.value = c.type; } }
  else if (t.dataset.pc) { UI.pc[t.dataset.pc] = t.value; const r = document.getElementById('pc_res'); if (r) r.innerHTML = pcResultHtml(); }
  else if (t.dataset.qf) UI.qd[t.dataset.qf] = t.value;
  else if (t.id === 'q_disc') { UI.qd.discount = t.value; const e = document.getElementById('q_tot'); if (e) e.textContent = money(qdTotal()); }
  else if (t.id === 'q_valid') UI.qd.valid_until = t.value;
  else if (t.id === 'q_notes') UI.qd.notes = t.value;
  else if (t.dataset.eqg) { S.settings.markup = Math.max(0, toNum(t.value) || 0); persist(); S.settings.equip.filter((e) => e.cat === UI.eqCat).forEach((e) => { const el = document.getElementById('eqp_' + e.id); if (el) el.innerHTML = eqInfo(e); }); }
  else if (t.dataset.eq) { const [id, k] = t.dataset.eq.split(':'); const e = S.settings.equip.find((x) => x.id === id); if (e) { e[k] = k === 'name' ? t.value : (t.value.trim() === '' ? '' : toNum(t.value) || 0); persist(); const el = document.getElementById('eqp_' + id); if (el) el.innerHTML = eqInfo(e); } }
  else if (t.dataset.tier) { const [i, k] = t.dataset.tier.split(':'); const x = S.settings.tiers[+i]; if (x) { x[k] = t.value.trim() === '' ? '' : toNum(t.value) || 0; persist(); } }
  else if (t.dataset.cat) { const [i, k] = t.dataset.cat.split(':'); const it = S.settings.catalog[+i]; if (it) { it[k] = k === 'price' ? toNum(t.value) || 0 : t.value; persist(); } }
  else if (t.id === 'cl_q') { UI.q = t.value; scheduleRender(); }
  else if (t.id === 'chem_gal') { UI.chem.gal = t.value; const sg = document.querySelector('[id^="sg_chem_"]'); if (sg) { const wb = find('waterBodies', UI.chem.wbId) || T('waterBodies').find((w) => T('properties').some((p) => p.id === w.property_id && p.client_id === UI.chem.clientId)); const gal = toNum(t.value) || (wb && wb.gallons) || 0; sg.dataset.gal = gal; sg.innerHTML = sugHtml(sg.id.slice(3), gal, draftOf(sg.id.slice(3), null), null, sg.dataset.wbp); } }
  else if (t.dataset.invterms) { const inv = find('invoices', t.dataset.invterms); if (inv && t.value) { upsert('invoices', { ...inv, terms: t.value, due_date: dueFor(t.value, inv.issue_date || (inv.created_at || '').slice(0, 10) || todayISO()) }); toast('Condiciones: ' + termsLabel(t.value)); } }
  else if (t.dataset.setvChem) { S.settings.chem[t.dataset.setvChem] = t.value; persist(); }
  else if (t.dataset.setv) { setPath(S.settings, t.dataset.setv, t.value); persist(); }
  else if (t.dataset.note) { const row = find('stops', t.dataset.note); if (row) { row.client_note = t.value; persist(); } }
  else if (t.id === 'm_subject') UI.msg.subject = t.value;
  else if (t.id === 'm_body') UI.msg.body = t.value;
}
async function onChange(e) {
  const t = e.target;
  if (t.dataset.freq) { const p = find('properties', t.dataset.freq); if (p) { upsert('properties', { ...p, freq: t.value, freq_from: t.value[0] === 'N' ? (p.freq_from || todayISO()) : p.freq_from, freq_weeks: p.freq_weeks || [1] }); toast('Frecuencia guardada'); } return; }
  if (t.dataset.freqfrom) { const p = find('properties', t.dataset.freqfrom); if (p && t.value) upsert('properties', { ...p, freq_from: t.value }); return; }
  if (t.dataset.invphotos) { const iv = find('invoices', t.dataset.invphotos); if (iv) upsert('invoices', { ...iv, with_photos: t.checked }); return; }
  if (t.dataset.qwhy) { UI.qd.why = t.checked; return; }
  if (t.dataset.expfile && t.files && t.files[0]) { const f = t.files[0]; t.value = ''; return scanReceipt(f); }
  if (t.dataset.xlt) { const it = UI.xd.items[+t.dataset.xlt]; it.type = t.value; it.cat = EXP_TYPE_CAT[t.value] || 'Otros'; it.man = true; return; }
  if (t.dataset.xf === 'method') { UI.xd.method = t.value; return; }
  if (t.dataset.biotog) {
    if (t.checked) { let ok = false; try { ok = await EP_NATIVE.bioAuth(); } catch (e) { ok = false; } if (!ok) { t.checked = false; return toast('No se pudo verificar la huella'); } S.lock.bio = true; toast('Huella activada'); }
    else { S.lock.bio = false; toast('Huella desactivada'); }
    persist(); render();
  } else if (t.dataset.phos) {
    const st = find('stops', t.dataset.phos), v = t.value.trim() === '' ? null : toNum(t.value);
    upsert('stops', { ...st, phos: { ...(st.phos || {}), [t.dataset.wb]: v } });
  } else if (t.dataset.chkgroup) {
    const tbl = t.dataset.chkgroup === 'stop' ? 'stops' : 'workOrders', row = find(tbl, t.dataset.owner);
    upsert(tbl, { ...row, checklist: row.checklist.map((c) => ((c.group || '') === t.dataset.g ? { ...c, done: t.checked } : c)) });
  } else if (t.dataset.tasks != null && t.dataset.tasks !== '') {
    S.settings.taskLib[+t.dataset.tasks].tasks = t.value.split('\n').map((x) => x.trim()).filter(Boolean); persist();
  } else if (t.dataset.chk) { // checklist de parada u orden
    const tbl = t.dataset.chk === 'stop' ? 'stops' : 'workOrders', row = find(tbl, t.dataset.owner);
    upsert(tbl, { ...row, checklist: row.checklist.map((c) => (c.id === t.dataset.id ? { ...c, done: t.checked } : c)) });
  } else if (t.dataset.restore && t.files && t.files[0]) { const f = t.files[0]; t.value = ''; restoreBackup(f);
  } else if (t.dataset.caltime) { const p = UI.cal && find('properties', UI.cal.pid); if (p) saveDates(p, p.dates.map((x) => (x.d === t.dataset.caltime ? { ...x, t: t.value } : x)));
  } else if (t.id === 'cal_def') { const p = UI.cal && find('properties', UI.cal.pid); if (p) upsert('properties', { ...p, def_time: t.value });
  } else if (t.dataset.cflag) { const c = find('clients', t.dataset.id); if (c) upsert('clients', { ...c, [t.dataset.cflag]: !t.checked });
  } else if (t.dataset.set) { setPath(S.settings, t.dataset.set, t.checked); persist(); }
  else if (t.dataset.note) { const row = find('stops', t.dataset.note); if (row) upsert('stops', { ...row, client_note: t.value }); }
  else if (t.dataset.calcprop) {
    const c = calcState(); c.propId = t.value; c.prefs = null;
    const w = T('waterBodies').filter((x) => x.property_id === t.value);
    if (w.length) c.gal = String(w.reduce((a, x) => a + (+x.gallons || 0), 0));
    render();
  } else if (t.dataset.pchem) {
    const [pid, k] = t.dataset.pchem.split(':'), p = find('properties', pid);
    if (p) { const chem = { ...(p.chem || {}) }; if (t.value) chem[k] = t.value; else delete chem[k]; upsert('properties', { ...p, chem }); toast('Guardado'); }
  }
  else if (t.dataset.ref && t.files && t.files[0]) {
    const f = t.files[0]; t.value = '';
    try { const p = find('properties', t.dataset.ref); if (p) { upsert('properties', { ...p, photo: await processRef(f) }); toast('Foto guardada'); } } catch (err) { alert('No se pudo leer la imagen: ' + err.message); }
  }
  else if (t.dataset.logo && t.files && t.files[0]) {
    const f = t.files[0]; t.value = '';
    try { S.settings.logo = await processLogo(f); persist(); render(); toast('Logo guardado'); } catch (err) { alert('No se pudo leer la imagen: ' + err.message); }
  } else if (t.dataset.sim) { UI.simOffline = t.checked; render(); maybeSync(); }
  else if (t.dataset.photo && t.files && t.files[0]) {
    const files = [...t.files], kind = t.dataset.photo, owner = t.dataset.owner, oid = t.dataset.id;
    t.value = '';
    toast(files.length > 1 ? `Procesando ${files.length} fotos…` : 'Procesando foto…');
    try {
      let c = await getCoords(4000);
      if (!c && owner === 'STOP') { const s = find('stops', oid); if (s && s.check_in_lat != null) c = { lat: s.check_in_lat, lng: s.check_in_lng }; }
      for (const file of files) {
        const img = await processPhoto(file, kind, c);
        upsert('photos', { id: uid('ph'), owner_type: owner, owner_id: oid, kind, uri: img.uri, w: img.w, h: img.h, taken_at: new Date().toISOString(), lat: c ? c.lat : null, lng: c ? c.lng : null });
      }
    } catch (err) { alert('No se pudo procesar la foto: ' + err.message); }
  } else if (t.id === 'q_client') { UI.qd.client_id = t.value;
  } else if (t.id === 'o_client') {
    const props = T('properties').filter((p) => p.client_id === t.value);
    $('#o_prop').innerHTML = optList(props.map((p) => [p.id, p.address]));
  }
}

/** Un paso hacia atrás dentro de la app: hoja → detalle → pestaña → Rutas. Devuelve false si ya estás en Rutas. */
function handleBack() {
  if (UI.locked) return true;
  if (sheetOpen()) { closeSheet(); return true; }
  if (UI.view) { UI.view = null; render(); return true; }
  if (UI.tab !== 'routes') { UI.tab = 'routes'; render(); return true; }
  return false;
}
window.EP_BACK = handleBack;
/* botón «atrás» de Android: cierra hoja / detalle en vez de salir de la app */
function setupBack() {
  if (window.EP_NATIVE) return; // en el APK lo maneja el botón nativo (ver apk-shim.js)
  history.replaceState({ root: 1 }, '');
  history.pushState({ app: 1 }, '');
  window.addEventListener('popstate', () => {
    if (sheetOpen()) closeSheet();
    else if (UI.view) { UI.view = null; render(); }
    else if (UI.tab !== 'routes') { UI.tab = 'routes'; render(); }
    history.pushState({ app: 1 }, '');
  });
}

async function boot() {
  document.addEventListener('click', onClick);
  document.addEventListener('input', onInput);
  document.addEventListener('change', onChange);
  window.addEventListener('online', () => { render(); maybeSync(); });
  driveReturn();
  { const mm = /[#&]medida=([\d.]+),([\d.]+)/.exec(location.hash || ''); if (mm) { history.replaceState(null, '', location.pathname + location.search); setTimeout(async () => { for (let i = 0; i < 25 && !(S.db && S.settings); i++) await new Promise((r) => setTimeout(r, 200)); arBack(mm[1], mm[2]); }, 600); } }
  if (UI.driveRetry) { UI.driveRetry = false; setTimeout(async () => { for (let i = 0; i < 25 && !(S.settings && S.settings.drive); i++) await new Promise((r) => setTimeout(r, 200)); driveGo('select_account', 'manual'); }, 500); }
  if (window.EP_NATIVE && EP_NATIVE.bioAvailable) EP_NATIVE.bioAvailable().then((v) => { UI.bioOk = !!v; if (UI.locked) lockRender(); }).catch(() => {});
  if (UI.driveBack) { UI.driveBack = false; setTimeout(async () => { for (let i = 0; i < 25 && !(S.db && S.settings && S.settings.drive); i++) await new Promise((r) => setTimeout(r, 200)); driveAfter(); }, 800); }
  setTimeout(() => { const D = S.settings && S.settings.drive; if (D && D.auto && driveOn() && (!D.last || Date.now() - new Date(D.last).getTime() > 20 * 36e5)) driveAuto(); }, 9000);
  window.addEventListener('offline', render);
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); UI.installEvt = e; render(); });
  window.addEventListener('appinstalled', () => { UI.installEvt = null; render(); });
  setupBack(); setupAutoLock(); setupLockInput();
  if (window.EP_NATIVE && window.EP_NATIVE.info) window.EP_NATIVE.info().then((i) => { UI.apk = `${i.version} (build ${i.build})`; }).catch(() => {});
  try {
    const saved = await idbGetStrict('state');
    if (saved && saved.db) { S.db = saved.db; S.queue = saved.queue || []; S.lastSync = saved.lastSync || null; S.settings = mergeSettings(saved.settings); S.demoPurged = !!saved.demoPurged; S.lastBackup = saved.lastBackup || null; S.lock = saved.lock || null; if (S.lock) { UI.locked = true; UI.pin = ''; } migrateDb(S.db); }
    if (!saved && (await idbKeys()).some((k) => /^snap_/.test(k))) UI.recoverOffer = true;
  } catch (e) { S.loadFailed = true; /* no se pudo leer: NO se guarda nada para no pisar tus datos */ }
  if (!S.db) { S.db = emptyDb(); S.demoPurged = true; }
  if (!S.demoPurged) { purgeDemo(); S.demoPurged = true; persist(); }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.db) { autoInvoices(); scheduleRender(); } });
  autoInvoices(); render(); maybeSync();
  makeSnap(); if (UI.recoverOffer) setTimeout(() => { alert('No encontré tus datos actuales, pero sí hay copias internas de seguridad. Te las muestro para que recuperes la más reciente.'); openSnaps(); }, 300);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
if (typeof window !== 'undefined' && !window.__TEST__) boot();
