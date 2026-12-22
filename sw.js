'use strict';
const repoPath = new URL(self.registration.scope).pathname;
const REV = '20261222-study-sync-v1';
const CACHE = 'study-hub-' + REV;
const prefixes = ["study-hub-", "learning-hub-"];
const legacy = () => caches.keys().then(keys => keys.reverse().filter(key => key !== CACHE && prefixes.some(prefix => key.startsWith(prefix)) && !key.startsWith('study-english-pronunciations')));
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

function keyFor(url) {
  const result = new URL(url);
  if (result.pathname.endsWith('/')) result.pathname += 'index.html';
  ['release', 'repair', 'v', 't', 'update-check'].forEach(k => result.searchParams.delete(k));
  return result.href;
}
async function cached(cache, request, url, key, page) {
  if (cache) { const hit = await cache.match(key).catch(() => null); if (hit) return hit; }
  for (const name of await legacy().catch(() => [])) {
    const old = await caches.open(name).catch(() => null); if (!old) continue;
    const hit = await old.match(page ? keyFor(url.origin + url.pathname) : request).catch(() => null);
    if (hit) return hit;
  }
  return null;
}
function offline(nav) {
  const body = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>课程暂未加载</title><main style="max-width:520px;margin:40px auto;padding:24px;color:#183d33;font:17px/1.8 sans-serif"><h1>课程暂未加载</h1><p>网络暂未返回这门课，且本机没有它的缓存。联网后请重试，不需要清除学习记录。</p><p><button onclick="location.reload()">重试本页</button></p><a href="/learning-hub/update.html">检查课程连接</a> · <a href="/learning-hub/">返回学习空间</a></main></html>';
  return new Response(nav ? body : 'Resource temporarily unavailable', {status:503,headers:{'Content-Type':nav?'text/html; charset=utf-8':'text/plain; charset=utf-8','Cache-Control':'no-store'}});
}
self.addEventListener('fetch', event => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith(repoPath)) return;
  
  if (req.headers.has('range') || /\.(mp3|mp4|m4a|ogg|wav|aac|m3u8|ts|m4s|vtt)(\?.*)?$/i.test(url.pathname)) return;
  if (url.pathname.startsWith(repoPath+'xiaoyuan/')) return;
  const guoxuePath = repoPath+'chinese/guoxue/';
  if (url.pathname.startsWith(guoxuePath) && !(req.mode === 'navigate' && (url.pathname === guoxuePath || url.pathname === guoxuePath+'index.html'))) return;
  // The diagnostics request must see the server, not an offline copy.
  if (url.searchParams.has('update-check') || url.pathname.endsWith('/release.json')) return;
  // Account pages/config always go to network; learning caches never receive auth traffic.
  if (url.pathname.startsWith(repoPath+'sync/')) return;
  const nav = req.mode === 'navigate';
  const page = nav || /\.(html|webmanifest|json)$/i.test(url.pathname);
  const key = page ? keyFor(url.href) : req;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE).catch(() => null);
    const fallback = () => cached(cache, req, url, key, page);
    // New versioned assets get a new request URL. Previously loaded assets remain usable offline.

    async function network() {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 18000);
    try {
      const response = await fetch(req, { cache: page ? 'no-cache' : 'default', signal: controller.signal });
      if (response.ok && cache && response.type !== 'opaque') {
        // Do not hold the page (or its response stream) until CacheStorage finishes writing.
        event.waitUntil(cache.put(key, response.clone()).catch(() => {}));
      }
      if (response.status >= 500) return (await fallback()) || (nav && url.pathname.startsWith(guoxuePath) ? offline(true) : response);
      return response;
    } catch (e) {
      return (await fallback()) || offline(nav);
    } finally { clearTimeout(timer); }
    }
    if (!page) { const hit = await fallback(); if (hit) { event.waitUntil(network().catch(() => {})); return hit; } }
    return network();
  })());
});
