const CACHE='remy-shell-v4';
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(['/offline.html','/remy-logo.png'])));self.skipWaiting()});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('remy-')&&k!==CACHE).map(k=>caches.delete(k)))));self.clients.claim()});
// Never cache authenticated pages, API responses, photos, or personal records.
self.addEventListener('fetch',event=>{
  if(event.request.mode==='navigate')event.respondWith(fetch(event.request).catch(()=>caches.match('/offline.html')));
  else if(event.request.method==='GET'&&event.request.url===new URL('/remy-logo.png',self.location.origin).href)
    event.respondWith(caches.open(CACHE).then(async cache=>(await cache.match(event.request))??fetch(event.request)));
});
