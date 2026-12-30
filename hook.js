// 記事の画像URLを、Xのページがすでに受け取ったデータから控える。
// 記事本文の画像はスクロールするまでDOMに現れないことがあるため、
// 画像ボタンを押した時点でDOMだけを見ると取りこぼす。
// ここでは新たにXのサーバーへ問い合わせず、初回読み込みデータと
// ページ自身のGraphQL通信のレスポンスだけを横から読む。
(() => {
    'use strict';

    const articleImages = new Map();
    const MAX_ARTICLES = 50;
    const GRAPHQL_RE = /\/graphql\//;

    function remember(tweetId, urls) {
        if (!tweetId || !urls.length) return;
        const key = String(tweetId);
        if (!articleImages.has(key) && articleImages.size >= MAX_ARTICLES) {
            articleImages.delete(articleImages.keys().next().value);
        }
        const prev = articleImages.get(key) || [];
        const merged = Array.from(new Set(prev.concat(urls)));
        articleImages.set(key, merged);
    }

    function imageUrlsOf(article) {
        const byMediaId = new Map();
        for (const m of (Array.isArray(article.media_entities) ? article.media_entities : [])) {
            const info = m && m.media_info;
            if (m && m.media_id != null && info && info.__typename === 'ApiImage'
                && typeof info.original_img_url === 'string') {
                byMediaId.set(String(m.media_id), info.original_img_url);
            }
        }

        const urls = [];
        const cover = article.cover_media
            || (article.cover_media_results && article.cover_media_results.result);
        const coverInfo = cover && cover.media_info;
        if (coverInfo && typeof coverInfo.original_img_url === 'string') {
            urls.push(coverInfo.original_img_url);
        }

        // 本文に出る順序(entity_map の MEDIA)に並べる
        const cs = article.content_state || {};
        const em = cs.entity_map || cs.entityMap;
        const entityByKey = new Map();
        if (Array.isArray(em)) {
            for (const item of em) if (item) entityByKey.set(String(item.key), item.value);
        } else if (em && typeof em === 'object') {
            for (const [key, value] of Object.entries(em)) entityByKey.set(String(key), value);
        }
        const entities = [];
        for (const block of (Array.isArray(cs.blocks) ? cs.blocks : [])) {
            for (const range of (block.entity_ranges || block.entityRanges || [])) {
                const entity = entityByKey.get(String(range.key));
                if (entity) entities.push(entity);
            }
        }
        for (const entity of entities) {
            if (!entity || entity.type !== 'MEDIA') continue;
            const data = entity.data || {};
            const items = data.media_items || data.mediaItems || [];
            for (const item of items) {
                const mediaId = item && (item.media_id != null ? item.media_id : item.mediaId);
                const url = mediaId != null ? byMediaId.get(String(mediaId)) : null;
                if (url) urls.push(url);
            }
        }
        for (const url of byMediaId.values()) urls.push(url);
        return Array.from(new Set(urls));
    }

    function scan(root) {
        const stack = [{ value: root, tweetId: null }];
        const seen = new WeakSet();
        while (stack.length) {
            const { value, tweetId } = stack.pop();
            if (!value || typeof value !== 'object' || seen.has(value)) continue;
            seen.add(value);
            if (Array.isArray(value)) {
                for (const item of value) stack.push({ value: item, tweetId });
                continue;
            }
            const currentTweetId = value.rest_id || tweetId;
            const article = value.article && value.article.article_results
                && value.article.article_results.result;
            if (currentTweetId && article && article.content_state) {
                remember(currentTweetId, imageUrlsOf(article));
            }
            for (const child of Object.values(value)) {
                if (child && typeof child === 'object') {
                    stack.push({ value: child, tweetId: currentTweetId });
                }
            }
        }
    }

    function handleText(text) {
        try {
            if (typeof text !== 'string' || text.indexOf('content_state') === -1) return;
            scan(JSON.parse(text));
        } catch (e) {
            // 無視(元の通信には影響させない)
        }
    }

    function subscribeEmbeddedData(listener) {
        try {
            let hub = window.__xextEmbeddedHub;
            if (hub) {
                hub.listeners.push(listener);
                return;
            }
            hub = { listeners: [listener], seen: new WeakSet(), seenStreamTexts: new Set() };
            window.__xextEmbeddedHub = hub;

            const notifyText = (text) => {
                // '{"data":' で始まるものだけ(通信のレスポンス本文と同じ形)
                if (typeof text !== 'string' || text.charCodeAt(0) !== 123
                    || text.indexOf('"data"') < 0 || text.indexOf('"data"') > 3) return;
                hub.listeners.forEach((fn) => {
                    try { fn(text); } catch (e) { /* 無視 */ }
                });
            };

            const notify = (entry) => {
                try {
                    if (!entry || typeof entry !== 'object' || typeof entry.value !== 'string') return;
                    if (hub.seen.has(entry)) return;
                    hub.seen.add(entry);
                    notifyText(entry.value);
                } catch (e) {
                    // 無視
                }
            };

            // 新形式: [{ kind: 0, name: 'ArticleByTweetId' },
            //          { kind: 1, result: { kind: 0, value: { data: … } } }, …]
            // ページ自身がイベントで渡し、あとから drain イベントでも同じ文字列を渡すことがあるため、
            // 同じ文字列は1回だけ処理する。preventDefault はしない(ページ側の受け取りを止めない)。
            const notifyStream = (event) => {
                try {
                    const text = event && event.detail;
                    if (typeof text !== 'string' || hub.seenStreamTexts.has(text)) return;
                    if (hub.seenStreamTexts.size > 100) hub.seenStreamTexts.clear();
                    hub.seenStreamTexts.add(text);
                    const entries = JSON.parse(text);
                    if (!Array.isArray(entries)) return;
                    for (const entry of entries) {
                        const value = entry && entry.result && entry.result.value;
                        if (value && typeof value === 'object' && value.data) {
                            notifyText(JSON.stringify(value));
                        }
                    }
                } catch (e) {
                    // 無視
                }
            };
            document.addEventListener('x-web:graphql-request-stream', notifyStream);
            document.addEventListener('x-web:graphql-request-stream-drain', notifyStream);

            // 配列への代入(= $R.tsr[n] = …)を見張る。すでに入っている分も渡す
            const watch = (arr) => {
                if (!arr || typeof arr !== 'object') return arr;
                try {
                    for (let i = 0; i < arr.length; i++) notify(arr[i]);
                } catch (e) {
                    // 無視
                }
                return new Proxy(arr, {
                    set(target, key, value) {
                        const ok = Reflect.set(target, key, value);
                        notify(value);
                        return ok;
                    }
                });
            };

            const existing = window.$R;
            const holder = (existing && typeof existing === 'object') ? existing : {};
            let tsr = watch(holder.tsr);
            Object.defineProperty(holder, 'tsr', {
                configurable: true,
                enumerable: true,
                get() { return tsr; },
                set(value) { tsr = watch(value); }
            });
            if (!existing) {
                // ページが (self.$R = self.$R || {})["tsr"] = [] と書くので、$R は先に用意しておく。
                // 代入されたものは、用意したオブジェクトに取り込む。
                Object.defineProperty(window, '$R', {
                    configurable: true,
                    enumerable: true,
                    get() { return holder; },
                    set(value) {
                        if (value && value !== holder && typeof value === 'object') {
                            for (const key of Object.keys(value)) holder[key] = value[key];
                        }
                    }
                });
            }
        } catch (e) {
            // 無視(仕掛けに失敗しても、通信の傍受は動く)
        }
    }

    subscribeEmbeddedData(handleText);

    try {
        const originalFetch = window.fetch;
        window.fetch = function (...args) {
            const promise = originalFetch.apply(this, args);
            try {
                const input = args[0];
                const url = typeof input === 'string' ? input : (input && input.url);
                if (GRAPHQL_RE.test(String(url))) {
                    promise.then((res) => res.clone().text()).then(handleText).catch(() => {});
                }
            } catch (e) {
                // 無視
            }
            return promise;
        };
    } catch (e) {
        // 無視
    }

    window.addEventListener('message', (event) => {
        if (event.source !== window) return;
        const data = event.data;
        if (!data || data.__ximg !== 'req' || typeof data.reqId !== 'string') return;
        const urls = articleImages.get(String(data.id)) || [];
        window.postMessage({ __ximg: 'res', reqId: data.reqId, urls: urls.slice() }, location.origin);
    });
})();
