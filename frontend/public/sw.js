/* Service worker tối giản cho CRM Y Tế — chỉ để CÀI ĐƯỢC (PWA) + vỏ app chạy offline.
   KHÔNG cache /api (dữ liệu bệnh nhân nhạy cảm — PHI) để tránh lưu lại dữ liệu đã giải mã.
   Chiến lược: tài nguyên tĩnh dùng cache-first (có bản sao thì trả ngay, không thì tải mạng
   rồi lưu); điều hướng (mở trang) dùng network-first, mất mạng thì trả vỏ app đã cache. */
const CACHE = 'crm-shell-v1';
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/icon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api')) return; // không bao giờ cache API (PHI)

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.match('/index.html').then((r) => r || caches.match('/'))),
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      }).catch(() => cached);
    }),
  );
});
