/**
 * SLOKASU 711 - Service Worker
 * キャッシュ戦略：
 *   HTML  → Network First（常に最新を取得、失敗時はキャッシュ）
 *   Assets → Cache First（JS/CSS/画像/音声は高速キャッシュ）
 */

const CACHE_NAME = 'slokasu-v1.0.0';
const CACHE_ASSETS = 'slokasu-assets-v1.0.0';

// 事前キャッシュするアセット一覧
const PRECACHE_URLS = [
  '/index.html',
  '/admin.html',
  '/pwa/manifest.json',
];

// =======================================
// インストール：事前キャッシュ
// =======================================
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      console.log('[SW] 事前キャッシュ開始');
      return cache.addAll(PRECACHE_URLS).catch(err => {
        // 一部ファイルが存在しなくてもインストール続行
        console.warn('[SW] 一部ファイルのキャッシュ失敗:', err);
      });
    }).then(() => {
      // 即座にアクティベート（待機スキップ）
      return self.skipWaiting();
    })
  );
});

// =======================================
// アクティベート：古いキャッシュ削除
// =======================================
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => {
      return Promise.all(
        keys
          .filter(key => key !== CACHE_NAME && key !== CACHE_ASSETS)
          .map(key => {
            console.log('[SW] 古いキャッシュ削除:', key);
            return caches.delete(key);
          })
      );
    }).then(() => {
      // すぐに全クライアントをコントロール
      return self.clients.claim();
    })
  );
});

// =======================================
// フェッチ：リクエスト横取り
// =======================================
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);

  // 外部リソース（Google Fonts等）はそのまま通す
  if (url.origin !== self.location.origin) {
    return;
  }

  // HTMLリクエスト → Network First
  if (event.request.headers.get('accept')?.includes('text/html')) {
    event.respondWith(networkFirst(event.request));
    return;
  }

  // アセット（JS/CSS/画像/音声）→ Cache First
  if (isAsset(url.pathname)) {
    event.respondWith(cacheFirst(event.request));
    return;
  }

  // その他 → Network First
  event.respondWith(networkFirst(event.request));
});

// =======================================
// ストラテジー関数
// =======================================

/** Network First: ネットワーク優先、失敗時キャッシュ */
async function networkFirst(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(request, response.clone());
    }
    return response;
  } catch (err) {
    const cached = await caches.match(request);
    if (cached) return cached;
    // オフラインフォールバック
    return offlineFallback(request);
  }
}

/** Cache First: キャッシュ優先、なければネットワーク */
async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(CACHE_ASSETS);
      cache.put(request, response.clone());
    }
    return response;
  } catch (err) {
    console.warn('[SW] アセット取得失敗:', request.url);
    throw err;
  }
}

/** オフラインフォールバック */
function offlineFallback(request) {
  if (request.headers.get('accept')?.includes('text/html')) {
    return caches.match('/index.html').then(r =>
      r || new Response('<h1>OFFLINE</h1><p>インターネット接続を確認してください</p>', {
        headers: { 'Content-Type': 'text/html; charset=utf-8' }
      })
    );
  }
  return new Response('Offline', { status: 503 });
}

/** アセット判定 */
function isAsset(pathname) {
  return /\.(js|css|png|jpg|jpeg|gif|webp|svg|ico|woff|woff2|mp3|ogg|wav|mp4|webm)$/i.test(pathname);
}

// =======================================
// メッセージ受信（強制アップデート等）
// =======================================
self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
  if (event.data?.type === 'CLEAR_CACHE') {
    caches.keys().then(keys =>
      Promise.all(keys.map(k => caches.delete(k)))
    ).then(() => {
      event.ports[0]?.postMessage({ success: true });
    });
  }
});
