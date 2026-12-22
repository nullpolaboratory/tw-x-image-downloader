// ---- X(旧Twitter)の画面(DOM)の「新UI」と「旧UI」の違いを吸収する共通部品 ----
// 3つの拡張機能(x_img_dl・x_video_dl・x_post_copy_save)で、同一の内容を持つ。
//
// 旧UI: 投稿は article[data-testid="tweet"]。アクションバー(返信・リポスト・いいね…)は div[role="group"]。
// 新UI: data-testid は使われていない。投稿は次の2種類。
//   (1) タイムライン・検索・返信欄の投稿 … div[role="article"][data-href="/ユーザー名/status/ID"]
//   (2) 個別ポストのページで、いちばん上に大きく表示される投稿 … div[data-navigation-stop][tabindex="-1"] の直下の article
//       (role も data-href も付かない)
//   アクションバーは、data-engagement-action="like"(いいね)を持つ要素の親。
//   新UIには role="group" が付かない投稿もあるため、group には頼らない。
//   (動画プレーヤーも role="group" を持つので、group で探すと動画の枠をバーと取り違える)
// 新旧共通: 引用ポストと、記事に埋め込まれたポストは div[role="link"][tabindex="0"] で包まれる。
const XDOM = (() => {
    const OLD_POST = 'article[data-testid="tweet"]';
    const NEW_POST = 'div[role="article"][data-href], div[data-navigation-stop][tabindex="-1"] > article';
    const POST_SELECTOR = `${OLD_POST}, ${NEW_POST}`;
    const EMBED_SELECTOR = 'div[role="link"][tabindex="0"]';
    // 投稿そのもののURL(/ユーザー名/status/ID)。/photo/1 や /analytics などが付いたものは含めない
    const STATUS_PATH = /^\/([^/]+)\/status\/(\d+)\/?$/;
    // 編集済み投稿の個別ページでは日時リンクが無く、本体IDは付随リンクにだけ現れることがある。
    // その場合だけ使う接尾辞。history/analytics/quotes は media より強く扱う。
    const STATUS_SUFFIX_PATH = /^\/([^/]+)\/status\/(\d+)\/(history|analytics|quotes|photo\/\d+|video\/\d+)\/?$/;

    // 旧UIの投稿なら false、新UIの投稿なら true
    function isNewPost(post) {
        return !post.matches(OLD_POST);
    }

    // 別の投稿や、引用・埋め込みの枠の「中」にある投稿か(その場合、ボタンは付けない)
    function isNestedPost(post) {
        const parent = post.parentElement;
        if (!parent) {
            return false;
        }
        if (!isNewPost(post)) {
            return !!parent.closest(OLD_POST); // 旧UIは、これまでの判定のまま
        }
        return !!(parent.closest(NEW_POST) || parent.closest(EMBED_SELECTOR));
    }

    // el が、post の中の「引用・埋め込みの枠」の内側にあるか
    function isInsideEmbed(post, el) {
        const embed = el.closest(EMBED_SELECTOR);
        return !!(embed && post.contains(embed));
    }

    // アクションバー(ボタンを並べる行)を返す。見つからなければ null
    function findActionBar(post) {
        if (!isNewPost(post)) {
            return post.querySelector('div[role="group"]'); // 旧UIは、これまでの探し方のまま
        }
        for (const like of post.querySelectorAll('[data-engagement-action="like"]')) {
            if (isInsideEmbed(post, like)) {
                continue; // 記事に埋め込まれたポストにも、いいねボタンがある
            }
            return like.parentElement;
        }
        return null;
    }

    // 画像(img)が動画プレーヤーの中のサムネイルか(新UIでは、動画のサムネイルも /media/ のURLのことがある)
    function isInsideVideoPlayer(img) {
        return !!img.closest('[data-press-control]');
    }

    // 表示名などの文字列を読む。絵文字が画像(img の alt)で描かれていても、文字として拾う
    function readText(el) {
        const clone = el.cloneNode(true);
        clone.querySelectorAll('img[alt]').forEach((img) => img.replaceWith(img.alt));
        return clone.textContent.replace(/\s+/g, ' ').trim();
    }

    // 新UIの投稿から、投稿ID・ユーザー名・表示名を取り出す。取れなければ null
    // (投稿時刻は画面に <time> が無いので、呼び出し側が投稿IDから求める)
    function extractNewInfo(post) {
        let match = null;
        // 一覧の投稿は、自分自身のURLを data-href に持つ(リポストされた投稿も、元の投稿のURLになる)
        const ownHref = post.getAttribute('data-href');
        if (ownHref) {
            match = STATUS_PATH.exec(ownHref.split('?')[0]);
        }
        // 個別ポストの主役の投稿は data-href が無いので、日時のリンクなどから探す。
        // 本文の中に別の投稿へのリンクがあると、それを自分の投稿と取り違えるため、
        // 本文(div[dir="auto"].whitespace-pre-wrap)の中のリンクは除く。
        // 日時のリンクは相対URL(/ユーザー名/status/ID)なので、そちらを優先する。
        if (!match) {
            let fallback = null;
            const suffixCandidates = new Map();
            for (const a of post.querySelectorAll('a[href*="/status/"]')) {
                if (isInsideEmbed(post, a)) {
                    continue;
                }
                const body = a.closest('div[dir="auto"]');
                if (body && body.classList.contains('whitespace-pre-wrap')) {
                    continue;
                }
                const href = a.getAttribute('href') || '';
                const pathname = new URL(href, location.origin).pathname;
                const candidate = STATUS_PATH.exec(pathname);
                if (candidate) {
                    // 初回版・途中版のページでは、自分の日時リンクの後ろに
                    // 「最新ポストを表示」の正確なリンクも現れる。出現順の最初を本体とする。
                    if (href.startsWith('/')) {
                        match = candidate;
                        break;
                    }
                    if (!fallback) {
                        fallback = candidate;
                    }
                    continue;
                }
                const suffix = STATUS_SUFFIX_PATH.exec(pathname);
                if (!suffix) {
                    continue;
                }
                const key = `${suffix[1].toLowerCase()}/${suffix[2]}`;
                const prev = suffixCandidates.get(key) || {
                    match: [suffix[0], suffix[1], suffix[2]],
                    strong: 0,
                    media: 0,
                    first: suffixCandidates.size
                };
                if (suffix[3].startsWith('photo/') || suffix[3].startsWith('video/')) {
                    prev.media++;
                } else {
                    prev.strong++;
                }
                suffixCandidates.set(key, prev);
            }
            if (!match) {
                match = fallback;
            }
            if (!match && suffixCandidates.size > 0) {
                // 付随リンク(history/analytics/quotes)が複数あるIDを最優先し、
                // 次にメディアリンクの数、最後に出現順で決める。
                const best = Array.from(suffixCandidates.values()).sort((a, b) =>
                    b.strong - a.strong || b.media - a.media || a.first - b.first)[0];
                match = best.match;
            }
        }
        if (!match) {
            return null;
        }
        const username = match[1];
        const tweetId = match[2];

        // 表示名は、投稿者のページへのリンク(/ユーザー名)の中の div[dir="auto"] にある。
        // 「〇〇さんがリポストしました」のリンクには div[dir="auto"] が無いので、取り違えない。
        let displayName = username;
        const handlePath = `/${username}`.toLowerCase();
        for (const a of post.querySelectorAll('a[href]')) {
            if (a.getAttribute('href').toLowerCase() !== handlePath || isInsideEmbed(post, a)) {
                continue;
            }
            const nameEl = a.querySelector('div[dir="auto"]');
            const text = nameEl ? readText(nameEl) : '';
            if (text) {
                displayName = text;
                break;
            }
        }
        return { tweetId, username, displayName };
    }

    return {
        POST_SELECTOR,
        EMBED_SELECTOR,
        // 新UIで、投稿の作り直し(再利用)を知るために見る属性
        OBSERVED_ATTRIBUTES: ['data-href', 'role'],
        isNewPost,
        isNestedPost,
        isInsideEmbed,
        findActionBar,
        isInsideVideoPlayer,
        extractNewInfo
    };
})();
