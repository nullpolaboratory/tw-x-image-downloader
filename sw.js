// 画像のダウンロード要求を受けて、1枚ずつ chrome.downloads で保存する。
// ファイル名の組み立て(テンプレートの検証・置換)は filename.js(XFN)が担当する。
importScripts('filename.js', 'history.js');

// 履歴(「済み」マーク)の書き換え依頼(Shift+クリック・オプションページ)を受け付ける
XHIST.installMessageHandler();

// ダウンロード対象は https://pbs.twimg.com/ の画像だけに限定する
// (画像のURLはページのDOMから取っているので、想定外のURLが紛れても保存しないようにする)
function isAllowedImageUrl(url) {
    try {
        const u = new URL(url);
        return u.protocol === 'https:' && u.hostname === 'pbs.twimg.com';
    } catch (e) {
        return false;
    }
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action !== "downloadMedia") {
        return;
    }

    const media = (Array.isArray(request.media) ? request.media : [])
        .filter((m) => m && typeof m.url === 'string' && isAllowedImageUrl(m.url));
    if (media.length === 0) {
        sendResponse({ status: "No media to download" });
        return;
    }

    // ダウンロード日時は、保存操作を受け取った時点で1回だけ決める(複数枚でも同じ時刻になる)
    const downloadTimestamp = Date.now();

    // 履歴(「済み」マーク)には、ダウンロードの要求を出す時点で記録する。
    // 保存ダイアログが出る設定でキャンセルしても「済み」になる(その場合は、Shift+クリックなどで解除できる)。
    recordHistory(request.tweetInfo);

    startDownloads(request.tweetInfo, media, downloadTimestamp);
    sendResponse({ status: "Download initiated" });
});

function recordHistory(tweetInfo) {
    if (!tweetInfo || tweetInfo.tweetId == null) {
        return;
    }
    XHIST.add(String(tweetInfo.tweetId)).catch((e) => console.warn('Failed to record the history:', e));
}

async function startDownloads(tweetInfo, media, downloadTimestamp) {
    const settings = await XFN.loadSettings({ multiFile: true });

    media.forEach((mediaItem, index) => {
        const filename = generateFilename(settings.template, tweetInfo, mediaItem, index, downloadTimestamp, settings.timeZone);
        chrome.downloads.download({
            url: mediaItem.url,
            filename: filename,
            saveAs: settings.saveAs
        }, () => {
            if (chrome.runtime.lastError) {
                console.error(`Download failed for ${filename}:`, chrome.runtime.lastError.message);
            }
        });
    });
}

function getFileExtension(url) {
    try {
        const urlObject = new URL(url);
        const params = new URLSearchParams(urlObject.search);
        if (params.has('format')) {
            return params.get('format').replace(/[^a-zA-Z0-9]/g, '');
        }
        const pathname = urlObject.pathname;
        const lastDotIndex = pathname.lastIndexOf('.');
        if (lastDotIndex !== -1) {
            return pathname.substring(lastDotIndex + 1).replace(/[^a-zA-Z0-9]/g, '');
        }
    } catch (e) {
        console.warn("Could not parse URL for extension:", url, e);
    }
    return 'bin';
}

function generateFilename(template, tweetInfo, mediaItem, index, downloadTimestamp, timeZone) {
    return XFN.generateFilename(template, {
        displayName: tweetInfo.displayName || tweetInfo.username,
        account: tweetInfo.username,
        tweetId: tweetInfo.tweetId,
        postTimestamp: tweetInfo.timestamp,
        downloadTimestamp: downloadTimestamp,
        serial: index + 1
    }, getFileExtension(mediaItem.url), { multiFile: true, timeZone: timeZone });
}
