/* 여행 플래너 오프라인 지원 (서비스 워커)
   - index.html 옆에 이 파일(sw.js)을 같은 폴더에 올려 두어야 동작합니다.
   - 온라인일 때는 항상 서버의 최신 파일을 받아 오고(업데이트가 바로 반영됨),
     연결이 없거나 4초 안에 응답이 없을 때만 저장해 둔 사본으로 앱을 엽니다.
   - 위키백과 장소 사진은 한 번 본 것을 보관해 오프라인에서도 보여 줍니다.
   - 그 밖의 다른 사이트 요청(AI, 환율, GitHub 동기화, 지도)은 건드리지 않습니다. */
const CACHE = 'trip-planner-shell-v1';
const NETWORK_TIMEOUT_MS = 4000;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.add(new Request('./', { cache: 'reload' }));
    /* 아이콘은 없어도 설치가 실패하지 않게 따로 시도 */
    await cache.add(new Request('./apple-touch-icon.png', { cache: 'reload' })).catch(() => {});
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(n => n !== CACHE && n.startsWith('trip-planner-shell-')).map(n => caches.delete(n)));
    await self.clients.claim();
  })());
});

async function networkFirst(request, fallbackKey) {
  const cache = await caches.open(CACHE);
  const fromNetwork = fetch(request, { cache: 'no-cache' }).then(res => {
    if (res && res.ok) cache.put(fallbackKey || request, res.clone());
    return res;
  });
  const timeout = new Promise(resolve => setTimeout(() => resolve(null), NETWORK_TIMEOUT_MS));
  try {
    const res = await Promise.race([fromNetwork, timeout]);
    if (res && res.ok) return res;
  } catch (e) { /* 아래에서 저장된 사본으로 */ }
  const cached = await cache.match(fallbackKey || request, { ignoreSearch: true });
  if (cached) return cached;
  return fromNetwork;   // 저장된 사본도 없으면 네트워크 결과(또는 오류)를 그대로
}

const PHOTO_CACHE = 'trip-planner-photos-v1';
const PHOTO_LIMIT = 150;

async function photoCacheFirst(request) {
  const cache = await caches.open(PHOTO_CACHE);
  const cached = await cache.match(request.url);
  if (cached) return cached;
  const res = await fetch(request);
  /* 내용을 읽을 수 있는 정상 응답만 보관 (읽을 수 없는 응답은 저장 공간을 크게 차지함) */
  if (res.ok && res.type !== 'opaque') {
    await cache.put(request.url, res.clone());
    const keys = await cache.keys();
    if (keys.length > PHOTO_LIMIT) await Promise.all(keys.slice(0, keys.length - PHOTO_LIMIT).map(k => cache.delete(k)));
  }
  return res;
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname === 'upload.wikimedia.org') {
    /* 한 번 본 장소 사진은 기기에 보관해 오프라인에서도 보이게 함 (최대 PHOTO_LIMIT장, 오래된 것부터 정리) */
    event.respondWith(photoCacheFirst(req));
    return;
  }
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    /* 앱 화면: 주소에 ?source=pwa 같은 꼬리가 붙어도 같은 사본을 씀 */
    event.respondWith(networkFirst(req, new URL('./', self.location).href));
    return;
  }
  if (url.pathname.endsWith('/apple-touch-icon.png')) {
    event.respondWith(networkFirst(req));
  }
});
