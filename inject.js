// ---- 表示言語(設定で切り替え。既定は日本語) ----
// ツールチップは作成時に data-xext-title へ辞書のキーを控え、言語が変わったら付け直す。
// (I18N.applyDom は <html> の属性を書き換えるので、Xのページ側では使わない)
I18N.extend({"ja": {"ext.tip.download": "画像をダウンロード", "ext.tip.done": "ダウンロード済み(もう一度押すと再ダウンロード)", "ext.tip.doneShift": "ダウンロード済み(Shift+クリックで済みを解除 / 押すと再ダウンロード)"}, "en": {"ext.tip.download": "Download images", "ext.tip.done": "Downloaded (click to download again)", "ext.tip.doneShift": "Downloaded (Shift+click to unmark / click to download again)"}});
function applyXextTooltips() {
    document.querySelectorAll('[data-xext-title]').forEach((el) => {
        el.title = I18N.t(el.dataset.xextTitle);
    });
}
I18N.load().then(applyXextTooltips);
I18N.watch();
I18N.onChange(applyXextTooltips);


// 設定: 引用ツイート画像も含めてダウンロードするか（デフォルトは含めない）
let includeQuotedImages = false;

chrome.storage.local.get(['includeQuotedImages'], (result) => {
    includeQuotedImages = !!result.includeQuotedImages;
});

chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && changes.includeQuotedImages) {
        includeQuotedImages = !!changes.includeQuotedImages.newValue;
    }
});

// ---- ダウンロード履歴(「済み」マーク) ----
// 履歴はポストのIDで覚えている(history.js)。済みのポストは、ボタンの右下のバッジが「青い四角+白いチェック」になる。
// 履歴が変わったとき(ダウンロードした・別のタブで消した・オプションで件数を変えた、など)は、表示中のポストのマークを付け直す。
// 同じフレームに集中した変更は、次の描画の直前に1回だけ処理する。
let markRefreshScheduled = false;
function scheduleMarkRefresh() {
    if (markRefreshScheduled) {
        return;
    }
    markRefreshScheduled = true;
    requestAnimationFrame(() => {
        markRefreshScheduled = false;
        document.querySelectorAll(TWEET_SELECTOR).forEach(updateMark);
    });
}
const historyState = XHIST.createClientState(scheduleMarkRefresh);

// ---- ボタン並び順の統一 (3つの拡張機能で同一の処理を共有) ----
// 順序: 画像DL(10) → 動画DL(20) → コピー(30) → 保存(31) → リンクコピー(32)
// どの拡張機能が先に読み込まれても、挿入のたびに順序番号どおりへ並べ直すため結果は同じになる。
function sortXExtButtons(actionsBar) {
    const children = Array.from(actionsBar.children);
    const extButtons = children.filter(el => el.dataset && el.dataset.xextOrder);
    if (extButtons.length === 0) {
        return;
    }
    // 拡張機能のボタンではない最後の要素(=共有ボタン)の直前に並べる
    const anchor = children.slice().reverse().find(el => !(el.dataset && el.dataset.xextOrder)) || null;
    const sorted = extButtons.slice().sort((a, b) => Number(a.dataset.xextOrder) - Number(b.dataset.xextOrder));

    // すでに「順序どおり かつ 共有ボタンの直前に連続」なら何もしない(不要なDOM操作を避ける)
    const startIndex = anchor ? children.indexOf(anchor) - sorted.length : children.length - sorted.length;
    const alreadySorted = sorted.every((el, i) => children[startIndex + i] === el);
    if (alreadySorted) {
        return;
    }
    sorted.forEach(el => actionsBar.insertBefore(el, anchor));
}

function injectDownloadButton(tweetElement) {
    if (XDOM.isNestedPost(tweetElement)) {
        return; // Skip quoted tweets
    }
    if (tweetElement.querySelector('.download-button-x-extension')) {
        // ボタンがあっても、Xが要素を使い回して中身が別の投稿に変わっていることがあるので、「済み」の表示は確かめ直す
        updateMark(tweetElement);
        return; // Skip if button already exists
    }

    const actionsBar = XDOM.findActionBar(tweetElement);
    if (!actionsBar) {
        return;
    }

    const downloadButtonContainer = createDownloadButton();
    if (XDOM.isNewPost(tweetElement)) {
        downloadButtonContainer.style.flexShrink = '0'; // 新UIのバーは幅が詰まると縮むので、ボタンは縮めない
    }
    downloadButtonContainer.addEventListener('click', (event) => {
        event.stopPropagation();
        event.preventDefault();
        // Shift+クリック: ダウンロードはせず、このポストの「済み」を付け外しする(オプションでオフにできる)
        if (event.shiftKey && historyState.isShiftEnabled()) {
            toggleDone(tweetElement);
            return;
        }
        handleDownloadClick(tweetElement);
    });

    const lastChild = actionsBar.lastElementChild;
    if (lastChild) {
        actionsBar.insertBefore(downloadButtonContainer, lastChild);
    } else {
        actionsBar.appendChild(downloadButtonContainer);
    }
    sortXExtButtons(actionsBar);
    updateMark(tweetElement);
}

// SVG の mask は id で参照されるため、ツイートごとに同じ id が並ばないよう連番で一意にする
let maskSequence = 0;

// 済みマークの色(3つの拡張機能で共通の青)
const DONE_COLOR = '#1d9bf0';

// アイコンの本体(枠など)。右下のバッジだけを、「済み」かどうかで差し替える。
const ICON_BODY = `
        <rect x="2.5" y="3.5" width="15" height="13" rx="2" fill="none" stroke="#00ba7c" stroke-width="1.8"></rect>
        <circle cx="7.3" cy="8" r="1.5" fill="#00ba7c"></circle>
        <path d="M3.5 14.5l4-4 3 3 2.2-2.2 3.8 3.7" fill="none" stroke="#00ba7c" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"></path>
        `;

// ボタンのアイコンのSVG。
// 通常は、右下が「#00ba7c の丸+ダウンロード矢印」のバッジ。済み(done)のときは、同じ位置が「青い四角+白いチェック」になる。
// バッジの周囲はマスクで抜いて、背景色に関係なく重なりをくっきり見せる。
function buildIconSvg(done) {
    const maskId = `xext-img-mask-${++maskSequence}`;
    const cutout = done
        ? '<rect x="10.5" y="10.5" width="14" height="14" rx="3.5" fill="black"></rect>'
        : '<circle cx="17.5" cy="17.5" r="7" fill="black"></circle>';
    const badge = done
        ? `<rect x="12" y="12" width="11" height="11" rx="2.5" fill="${DONE_COLOR}"></rect>
            <path d="M14.6 17.7l2.1 2.1 3.7-3.9" fill="none" stroke="#ffffff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"></path>`
        : `<circle cx="17.5" cy="17.5" r="5.5" fill="#00ba7c"></circle>
            <path d="M17.5 14.6v5.6M15.1 18l2.4 2.4 2.4-2.4" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"></path>`;
    return `
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" style="width: 24px; height: 24px;">
            <defs>
                <mask id="${maskId}">
                    <rect width="24" height="24" fill="white"></rect>
                    ${cutout}
                </mask>
            </defs>
            <g mask="url(#${maskId})">${ICON_BODY}</g>
            ${badge}
        </svg>
    `;
}

function renderButtonIcon(button, done) {
    button.innerHTML = buildIconSvg(done);
    button.dataset.xextDone = done ? '1' : '0';
}

// ボタンの「済み」の表示(アイコンとツールチップ)を、状態に合わせる。変わっていなければ何もしない。
function setButtonDone(button, done) {
    if (button.dataset.xextDone !== (done ? '1' : '0')) {
        renderButtonIcon(button, done);
    }
    const titleKey = done
        ? (historyState.isShiftEnabled() ? 'ext.tip.doneShift' : 'ext.tip.done')
        : 'ext.tip.download';
    if (button.dataset.xextTitle !== titleKey) {
        button.dataset.xextTitle = titleKey;
        button.title = I18N.t(titleKey);
    }
}

// このポストのボタンの「済み」の表示を、履歴に合わせて更新する
function updateMark(tweetElement) {
    const button = tweetElement.querySelector('.download-button-x-extension');
    if (!button) {
        return;
    }
    let done = false;
    if (historyState.isEnabled()) {
        const info = extractTweetInfo(tweetElement);
        done = !!info && historyState.isMarked(info.tweetId);
    }
    setButtonDone(button, done);
}

// Shift+クリック: 「済み」なら外し、「済み」でなければ付ける(履歴の書き換えはサービスワーカーに頼む。結果は、履歴の変更として全タブに反映される)
function toggleDone(tweetElement) {
    const info = extractTweetInfo(tweetElement);
    if (!info) {
        return;
    }
    XHIST.request('toggle', { id: info.tweetId }).catch((e) => console.warn('Failed to update the history:', e));
}

function createDownloadButton() {
    const downloadButtonContainer = document.createElement('div');
    downloadButtonContainer.className = 'download-button-x-extension';
    downloadButtonContainer.dataset.xextOrder = '10'; // 並び順: 画像DLが最初
    downloadButtonContainer.dataset.xextTitle = 'ext.tip.download';
    downloadButtonContainer.title = I18N.t('ext.tip.download');
    Object.assign(downloadButtonContainer.style, {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
        width: '32px',
        height: '32px',
        borderRadius: '50%',
        transition: 'background-color 0.2s'
    });

    renderButtonIcon(downloadButtonContainer, false);

    downloadButtonContainer.onmouseover = () => downloadButtonContainer.style.backgroundColor = 'rgba(29, 155, 240, 0.1)';
    downloadButtonContainer.onmouseout = () => downloadButtonContainer.style.backgroundColor = '';

    return downloadButtonContainer;
}

function extractTweetInfo(tweetElement) {
    // 新UI(data-testid が無い画面)は、xdom.js で取り出す。投稿時刻は画面に <time> が無いので、投稿IDから求める
    if (XDOM.isNewPost(tweetElement)) {
        const info = XDOM.extractNewInfo(tweetElement);
        if (!info) {
            return null;
        }
        const fromId = XFN.timestampFromTweetId(info.tweetId);
        return { ...info, timestamp: fromId !== null ? fromId : Date.now() };
    }

    // Find all permalink anchors that contain a time element.
    const permalinkAnchors = Array.from(tweetElement.querySelectorAll('a[href*="/status/"]')).filter(a => a.querySelector('time'));

    // The last one in the DOM is the one for the main tweet, not the quoted one.
    const mainPermalinkAnchor = permalinkAnchors.length > 0 ? permalinkAnchors[permalinkAnchors.length - 1] : null;

    if (!mainPermalinkAnchor) {
        return null;
    }

    const permalinkPath = new URL(mainPermalinkAnchor.href).pathname;
    const urlParts = permalinkPath.split('/');

    const statusIndex = urlParts.indexOf('status');
    if (statusIndex === -1 || urlParts.length <= statusIndex + 1) {
        return null;
    }

    const username = urlParts[statusIndex - 1];
    const tweetId = urlParts[statusIndex + 1].split('?')[0];

    let displayName = username;
    // Find the user name within the tweet element, but we need to be careful not to grab the quoted one.
    // Let's find all and take the first one, which is usually the main tweet's author.
    const userNameSpans = tweetElement.querySelectorAll('div[data-testid="User-Name"] span');
    for (const span of userNameSpans) {
        if (span.textContent && !span.textContent.startsWith('@')) {
            displayName = span.textContent;
            break; // Found the main display name, stop.
        }
    }

    const timeElement = mainPermalinkAnchor.querySelector('time');
    // 投稿時刻は画面の <time> から取る。取れなければ投稿IDから求め、それも無理なら現在時刻で代用する。
    let timestamp = timeElement ? new Date(timeElement.dateTime).getTime() : NaN;
    if (isNaN(timestamp)) {
        const fromId = XFN.timestampFromTweetId(tweetId);
        timestamp = fromId !== null ? fromId : Date.now();
    }

    return { tweetId, username, displayName, timestamp };
}

// pbs.twimg.com の画像URLをオリジナル解像度用に書き換える。
// 記事データのURL(…/ID.jpg)は、そのままでは縮小版が返ることがあるため、
// ツイート保存のMarkdown保存と同じ ?format=拡張子&name=orig の形にする。
function toOriginalImageUrl(imageUrl) {
    try {
        const u = new URL(imageUrl);
        const extMatch = /\.([a-zA-Z0-9]+)$/.exec(u.pathname);
        if (extMatch) {
            return `${u.origin}${u.pathname.slice(0, -extMatch[0].length)}?format=${extMatch[1]}&name=orig`;
        }
        const format = u.searchParams.get('format');
        if (format) {
            return `${u.origin}${u.pathname}?format=${format}&name=orig`;
        }
        u.searchParams.set('name', 'orig');
        return u.toString();
    } catch (e) {
        return imageUrl;
    }
}

function extractMediaUrls(tweetElement) {
    const mediaUrls = [];

    // 引用元ツイートのプレビュー全体は <div tabindex="0" role="link"> で
    // 囲まれている（本体側にはこの組み合わせの要素は存在しない）。
    // これを引用元プレビューのコンテナとみなして除外対象にする。
    // ただし設定で「引用ツイート画像も含む」がONの場合は除外しない。
    const quotedContainers = includeQuotedImages
        ? []
        : Array.from(tweetElement.querySelectorAll('div[role="link"][tabindex="0"]'));

    const isInsideQuotedContainer = (img) => quotedContainers.some(container => container.contains(img));

    const allImages = tweetElement.querySelectorAll('img[src*="/media/"]');
    const isNewDom = XDOM.isNewPost(tweetElement);

    allImages.forEach(img => {
        // 引用元プレビューの中にある画像は除外する
        if (isInsideQuotedContainer(img)) {
            return;
        }
        // 新UIでは、動画のサムネイルも /media/ のURLのことがある。動画プレーヤーの中の画像は、画像として保存しない
        if (isNewDom && XDOM.isInsideVideoPlayer(img)) {
            return;
        }

        mediaUrls.push({ url: toOriginalImageUrl(img.src), type: 'image' });
    });

    return mediaUrls;
}

// 記事の画像は、スクロールするまでDOMに現れないことがある。
// hook.js が控えた、ページがすでに受け取った記事データの画像URLを問い合わせる。
// 新たにXのサーバーへ問い合わせることはない。
function queryArticleImages(tweetId) {
    return new Promise((resolve) => {
        const reqId = `ximg-${Date.now()}-${Math.random()}`;
        const timer = setTimeout(() => {
            window.removeEventListener('message', onMessage);
            resolve([]);
        }, 300);
        function onMessage(event) {
            if (event.source !== window) return;
            const data = event.data;
            if (!data || data.__ximg !== 'res' || data.reqId !== reqId) return;
            clearTimeout(timer);
            window.removeEventListener('message', onMessage);
            resolve(Array.isArray(data.urls) ? data.urls.filter((u) => typeof u === 'string') : []);
        }
        window.addEventListener('message', onMessage);
        window.postMessage({ __ximg: 'req', reqId, id: String(tweetId) }, location.origin);
    });
}

function mediaKey(url) {
    try {
        const u = new URL(url);
        return u.pathname.replace(/\.[a-zA-Z0-9]+$/, '');
    } catch (e) {
        return url;
    }
}

async function handleDownloadClick(tweetElement) {
    const tweetInfo = extractTweetInfo(tweetElement);
    if (!tweetInfo) {
        console.error('Could not extract tweet info.');
        return;
    }

    const domMedia = extractMediaUrls(tweetElement);
    const articleUrls = await queryArticleImages(tweetInfo.tweetId);
    const seen = new Set();
    const media = [];
    // 記事データ側(カバー→本文の順)を先にし、DOMでしか取れない分を後ろへ足す
    for (const rawUrl of articleUrls.concat(domMedia.map((m) => m.url))) {
        const url = toOriginalImageUrl(rawUrl);
        const key = mediaKey(url);
        if (seen.has(key)) continue;
        seen.add(key);
        media.push({ url, type: 'image', tweetId: tweetInfo.tweetId });
    }

    if (media.length > 0) {
        chrome.runtime.sendMessage({ action: "downloadMedia", tweetInfo, media });
    } else {
        console.log('No media found in this tweet.');
    }
}

// ---- ツイートの監視と(再)注入 ----
// Xはタイムラインを仮想化し、記事(article)やアクションバーを作り直すことがある。
// 「article が追加されたとき」だけでなく「article の中身が追加されたとき」も対象にし、
// ボタンが無ければ付け直す(injectDownloadButton はボタンの有無を確認するので、何度呼んでも安全)。
// 同じフレームに集中した変更は Set でまとめ、次の描画の直前に1回だけ処理する。
// 監視対象は document.body 全体。primaryColumn は画面遷移で作り直されることがあり、
// 古い要素を監視し続けるとボタンが付かなくなるため。
// 投稿の目印は、旧UIと新UIの両方(xdom.js)
const TWEET_SELECTOR = XDOM.POST_SELECTOR;
const pendingTweets = new Set();
let flushScheduled = false;

function flushPendingTweets() {
    flushScheduled = false;
    const tweets = Array.from(pendingTweets);
    pendingTweets.clear();
    tweets.forEach(tweet => {
        if (tweet.isConnected) {
            injectDownloadButton(tweet);
        }
    });
}

function queueTweet(tweet) {
    pendingTweets.add(tweet);
    if (!flushScheduled) {
        flushScheduled = true;
        requestAnimationFrame(flushPendingTweets);
    }
}

function queueTweetsIn(node) {
    if (node.nodeType !== Node.ELEMENT_NODE) {
        return;
    }
    const owner = node.closest(TWEET_SELECTOR); // node 自身、または node を含む article
    if (owner) {
        queueTweet(owner);
    }
    node.querySelectorAll(TWEET_SELECTOR).forEach(queueTweet);
}

// 新UIは、読み込み中の枠(スケルトン)を先に出し、あとから投稿の中身に差し替える。
// 枠の段階では data-href などが付いていないことがあるので、それらの属性が付いたとき・変わったときも対象にする。
const tweetObserver = new MutationObserver(mutations => {
    for (const mutation of mutations) {
        if (mutation.type === 'attributes') {
            queueTweetsIn(mutation.target);
            continue;
        }
        mutation.addedNodes.forEach(queueTweetsIn);
    }
});
tweetObserver.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: XDOM.OBSERVED_ATTRIBUTES
});

// すでに表示されているツイートには、すぐ注入する
document.querySelectorAll(TWEET_SELECTOR).forEach(tweet => injectDownloadButton(tweet));
