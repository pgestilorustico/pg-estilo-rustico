/* Service worker: permite instalar la app y abrirla aunque falle la conexión.
   Los datos (pedidos, clientes, etc.) los guarda Firebase, no este archivo. */
const CACHE = 'pg-app-v122';
const SHELL = ['./index.html', './firebase-config.js', './manifest-v5.webmanifest', './icon-v5-192.png', './icon-v5-512.png', './logo-anim-cuerpo.webp', './logo-anim-cinta.webp'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, {cache: 'reload'})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== 'pg-avisos' && k !== 'pg-libs' && k !== 'pg-img').map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
/* Avisos en el celular: Android despierta a la app más o menos 1 o 2 veces por día */
function hoyISO(){ const d = new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
function dias(f){ const a = f.split('-'), b = hoyISO().split('-'); return Math.round((Date.UTC(+a[0],a[1]-1,+a[2]) - Date.UTC(+b[0],b[1]-1,+b[2]))/86400000); }
async function revisarAvisos(){
  const c = await caches.open('pg-avisos');
  const r = await c.match('./__avisos.json'); if (!r) return;
  const data = await r.json(), hoy = hoyISO();
  const ya = await c.match('./__avisado.txt'); if (ya && (await ya.text()) === hoy) return;
  const L = [];
  (data.items || []).forEach(it => {
    const d = dias(it.f), add = (t, b) => L.push({ t, b, id: it.id || '', tag: 'pg-av-' + it.tipo + '-' + (it.id || L.length) });
    if (it.tipo === 'entrega' && d <= 1) add(d < 0 ? '⏰ Entrega atrasada' : d === 0 ? '🚚 Hoy entregás' : '🚚 Mañana entregás', it.ped + ' · ' + it.nom);
    if (it.tipo === 'pago' && d <= 1) add(d < 0 ? '💰 Pago vencido' : d === 0 ? '💰 Hoy te paga ' + it.nom : '💰 Mañana te paga ' + it.nom, it.nom + ' · ' + it.monto);
    if (it.tipo === 'compra' && d <= 3 && d >= 0) add('🛒 Falta comprar material', 'Para ' + it.nom + ' · ' + it.ped);
    if (it.tipo === 'presu' && d <= 0 && d >= -10) add('📩 Presupuesto sin respuesta', it.nom + ' · ' + it.ped);
  });
  if (!L.length) return;
  /* v122: una notificación por aviso; al tocarla se abre ese pedido */
  for (const a of L.slice(0, 4)) await self.registration.showNotification(a.t, { body: a.b + '\nTocá para verlo', icon: 'notif-icon.png', badge: 'notif-badge.png', tag: a.tag, data: { id: a.id } });
  if (L.length > 4) await self.registration.showNotification('PG Estilo Rústico · ' + (L.length - 4) + ' avisos más', { body: 'Tocá para ver todos los avisos', icon: 'notif-icon.png', badge: 'notif-badge.png', tag: 'pg-avisos', data: { id: '' } });
  await c.put('./__avisado.txt', new Response(hoy));
}
self.addEventListener('periodicsync', e => { if (e.tag === 'pg-avisos') e.waitUntil(revisarAvisos()); });
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const id = (e.notification.data && e.notification.data.id) || '';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    for (const c of cs) { if ('focus' in c) { c.postMessage({ tipo: 'aviso', id }); return c.focus(); } }
    return self.clients.openWindow('./?aviso=' + encodeURIComponent(id || 'todos'));
  }));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  /* Librerías de Firebase y fuentes: no cambian nunca, se guardan para que la app abra rápido */
  if (url.hostname === 'www.gstatic.com' && url.pathname.indexOf('/firebasejs/') === 0 || url.hostname === 'fonts.gstatic.com' || url.hostname === 'fonts.googleapis.com') {
    e.respondWith(caches.open('pg-libs').then(c => c.match(req).then(r => r || fetch(req).then(res => { if (res.ok || res.type === 'opaque') c.put(req, res.clone()); return res; }))));
    return;
  }
  if (url.origin !== location.origin) return;           // Firebase (datos) y Google: directo a internet
  if (/\.mp4$/i.test(url.pathname) || req.headers.has('range')) return;   // videos: directo, sin guardar
  /* v119: abre al instante con lo guardado y actualiza por detrás (la versión nueva llega con sw.js) */
  const esImg = /\.(webp|jpe?g|png|gif|svg)$/i.test(url.pathname);
  const nombre = esImg ? 'pg-img' : CACHE;
  const clave = req.mode === 'navigate' ? new Request(url.origin + url.pathname.replace(/\/$/, '/index.html')) : req;
  e.respondWith(caches.open(nombre).then(c => c.match(clave, {ignoreSearch: true}).then(guardado => {
    const red = fetch(req.mode === 'navigate' ? url.href : req, esImg ? {} : {cache: 'no-cache', credentials: 'same-origin'}).then(res => { if (res.ok) c.put(clave, res.clone()); return res; });
    if (guardado) { if (!esImg) e.waitUntil(red.catch(() => {})); return guardado; }
    return red.catch(() => caches.match(clave).then(r => r || Response.error()));
  })));
});
