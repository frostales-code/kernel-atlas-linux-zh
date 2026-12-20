'use strict';

const files = {
  "index.html": "b50664b2cc3fc9a26b16ead0a2781cd0472f1792a5642c451bb7962de53879ae",
  "manifest.webmanifest": "fd16c797db0381d721e45ed26b9f31f06e8e51470c24f3d73bf7f92f5a49ab28",
  "icons/kernel-atlas-180.png": "b3b84fd3fb716680d112da98f809527e9422ba3b2e28de4ff005b798c3a461c1",
  "icons/kernel-atlas-192.png": "df2edab267d3a0a8684511d979be89cf21e35d69f501ce4afe69c80cafc01f38",
  "icons/kernel-atlas-512.png": "0cf892c491948435ee55d18f3c84403c059cb97bd939cb03dadfd5b068fb06ab"
};
const release = 'f5d15f1cf1f16d6b4fb21976';
const base = self.registration.scope;
const family = 'kernel-atlas-pwa:' + encodeURIComponent(base) + ':';
const cacheName = family + release;
const indexURL = new URL('index.html', base).href;
const appURL = new URL(base);
const assets = new Map(Object.entries(files).map(([name, digest]) => [new URL(name, base).href, digest]));

async function downloadAsset(url, expected) {
  const response = await fetch(new Request(url, {cache: 'reload', credentials: 'same-origin', redirect: 'error'}));
  if (!response.ok) throw new Error('无法下载课程文件 ' + new URL(url).pathname);
  const contents = await response.clone().arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', contents));
  const hex = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  if (hex !== expected) throw new Error('课程文件版本不一致，请重试。');
  return [url, response];
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    // Validate the entire release before publishing anything for this worker.
    const ready = await Promise.all(Array.from(assets, pair => downloadAsset(pair[0], pair[1])));
    const cache = await caches.open(cacheName);
    try {
      await Promise.all(ready.map(([url, response]) => cache.put(url, response)));
    } catch (error) {
      await caches.delete(cacheName);
      throw error;
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await self.clients.claim();
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith(family) && k !== cacheName).map(k => caches.delete(k)));
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== appURL.origin) return;
  const canonical = url.origin + url.pathname;
  const indexNavigation = request.mode === 'navigate' && (canonical === base || canonical === indexURL);
  const asset = indexNavigation ? indexURL : canonical;
  if (!assets.has(asset)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const saved = await cache.match(asset);
    if (saved) return saved;
    // The OS may evict browser data. Repair only an approved, verified local asset.
    const [verifiedURL, fresh] = await downloadAsset(asset, assets.get(asset));
    await cache.put(verifiedURL, fresh.clone());
    return fresh;
  })());
});

self.addEventListener('message', event => {
  const repair = event.data === 'kernel-atlas-offline-repair';
  if ((!repair && event.data !== 'kernel-atlas-offline-status') || !event.ports[0]) return;
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(cacheName);
      const saved = new Set((await cache.keys()).map(request => request.url));
      const missing = Array.from(assets).filter(([url]) => !saved.has(url));
      if (repair && missing.length) {
        const restored = await Promise.all(missing.map(([url, digest]) => downloadAsset(url, digest)));
        await Promise.all(restored.map(([url, response]) => cache.put(url, response)));
      }
      const ready = repair || missing.length === 0;
      event.ports[0].postMessage({ready, release, scope:base});
    } catch (error) {
      event.ports[0].postMessage({ready:false, release, scope:base});
    }
  })());
});
