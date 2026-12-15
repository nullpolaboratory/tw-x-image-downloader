// ダウンロード履歴(「済み」マーク用)の共通処理。
// サービスワーカー(importScripts)・ページに注入するスクリプト・オプションページ(<script>)のすべてから使うため、
// グローバルに XHIST という名前で公開する。3つの拡張機能に同じ内容のものを同梱する。
//
// 履歴の持ち方:
//   - 投稿のID(文字列)を、古い順に並べた配列として chrome.storage.local に保存する。
//     IDは19桁あり、JavaScriptの数値では正確に扱えないので、必ず文字列で扱う。
//   - 同じ投稿をもう一度記録したら、履歴の中で最新の位置に移す。件数の上限を超えたら、古いものから消す。
//   - 履歴の書き込みは、すべてサービスワーカー側で、順番に1つずつ行う(複数のタブから同時に操作しても、欠けないようにするため)。
//     画面側(注入スクリプト・オプションページ)は、読み取りは直接行い、変更はメッセージでサービスワーカーに頼む。
(function (global) {
    'use strict';

    // ---- 定数 ----

    // chrome.storage.local に保存するキー
    const KEYS = {
        history: 'dlHistory',              // 投稿IDの配列(古い順)
        limit: 'historyLimit',             // 履歴の保存件数。0 で履歴機能オフ
        shiftClick: 'historyShiftClick'    // Shift+クリックで「済み」を付け外しするか
    };

    // 初期値 10,000件: 1件は約22バイトなので約220KB。1日30件保存しても約1年分になる。
    const DEFAULT_LIMIT = 10000;
    // 最大 100,000件: 約2.2MB。chrome.storage.local の容量(5MB以上)に収まり、書き込みのたびに配列全体を保存し直しても重くならない上限。
    const MAX_LIMIT = 100000;
    const DEFAULT_SHIFT_CLICK = true;

    // 投稿ID(数字だけ。Snowflake導入前の古いIDは桁が少ない)
    const ID_RE = /^\d{1,25}$/;

    // ---- 値の検証 ----

    function isValidId(value) {
        return typeof value === 'string' && ID_RE.test(value);
    }

    // 保存件数を 0〜MAX_LIMIT の整数にそろえる。数として読めなければ初期値にする。
    function normalizeLimit(value) {
        if (value === undefined || value === null || value === '') return DEFAULT_LIMIT;
        const n = Number(value);
        if (!Number.isFinite(n)) return DEFAULT_LIMIT;
        return Math.min(MAX_LIMIT, Math.max(0, Math.floor(n)));
    }

    // IDの配列から、不正なものと重複を除く(重複は、あとのほう=新しい位置を残す)。
    function cleanIds(list) {
        if (!Array.isArray(list)) return [];
        const seen = new Set();
        const out = [];
        for (let i = list.length - 1; i >= 0; i--) {
            const value = list[i];
            if (isValidId(value) && !seen.has(value)) {
                seen.add(value);
                out.push(value);
            }
        }
        return out.reverse();
    }

    // 入力欄に貼られた文字列から、投稿IDを取り出す。
    // 空白・改行・カンマで区切った複数の項目を受け付け、各項目は「IDだけ」または「…/status/ID を含むURL」。
    // 戻り値: { ids: 読み取れたID(重複なし), invalid: 読み取れなかった項目 }
    function parseIdInput(text) {
        const tokens = String(text == null ? '' : text).split(/[\s,、;]+/).filter(Boolean);
        const ids = [];
        const invalid = [];
        const seen = new Set();
        for (const token of tokens) {
            let id = null;
            const m = /status(?:es)?\/(\d{1,25})/.exec(token);
            if (m) {
                id = m[1];
            } else if (ID_RE.test(token)) {
                id = token;
            }
            if (id === null) {
                invalid.push(token);
            } else if (!seen.has(id)) {
                seen.add(id);
                ids.push(id);
            }
        }
        return { ids, invalid };
    }

    // ---- 読み取り(どこからでも使える) ----

    async function load() {
        const stored = await chrome.storage.local.get([KEYS.history]);
        return cleanIds(stored[KEYS.history]);
    }

    async function loadSettings() {
        const stored = await chrome.storage.local.get([KEYS.limit, KEYS.shiftClick]);
        return {
            limit: normalizeLimit(stored[KEYS.limit]),
            shiftClick: typeof stored[KEYS.shiftClick] === 'boolean' ? stored[KEYS.shiftClick] : DEFAULT_SHIFT_CLICK
        };
    }

    // ---- 書き込み(サービスワーカーで使う) ----

    // 書き込みは1つずつ順番に行う(読み取り→変更→書き込みの途中に、別の書き込みが割り込まないようにする)
    let queue = Promise.resolve();
    function enqueue(task) {
        const run = queue.then(task, task);
        queue = run.catch(() => {});
        return run;
    }

    async function readState() {
        const stored = await chrome.storage.local.get([KEYS.history, KEYS.limit]);
        return { ids: cleanIds(stored[KEYS.history]), limit: normalizeLimit(stored[KEYS.limit]) };
    }

    async function writeIds(ids) {
        await chrome.storage.local.set({ [KEYS.history]: ids });
    }

    // 古いものから消して、件数を limit 以内にする
    function trimToLimit(ids, limit) {
        if (ids.length <= limit) return ids;
        return limit <= 0 ? [] : ids.slice(ids.length - limit);
    }

    // 1件を最新の位置に記録する。履歴機能がオフ(件数0)のときは何もしない。
    function add(id) {
        return enqueue(async () => {
            if (!isValidId(id)) return { marked: false };
            const { ids, limit } = await readState();
            if (limit === 0) return { marked: false, disabled: true };
            if (ids[ids.length - 1] === id) return { marked: true };   // すでに最新なら書き込まない
            const index = ids.indexOf(id);
            if (index !== -1) ids.splice(index, 1);
            ids.push(id);
            await writeIds(trimToLimit(ids, limit));
            return { marked: true };
        });
    }

    // 「済み」なら外し、「済み」でなければ付ける(Shift+クリック)
    function toggle(id) {
        return enqueue(async () => {
            if (!isValidId(id)) return { marked: false };
            const { ids, limit } = await readState();
            if (limit === 0) return { marked: false, disabled: true };
            const index = ids.indexOf(id);
            if (index !== -1) {
                ids.splice(index, 1);
                await writeIds(ids);
                return { marked: false };
            }
            ids.push(id);
            await writeIds(trimToLimit(ids, limit));
            return { marked: true };
        });
    }

    // 指定したIDを消す。戻り値: { removed: 消した件数, notFound: 履歴に無かった件数 }
    function remove(list) {
        return enqueue(async () => {
            const targets = new Set(cleanIds(list));
            const { ids } = await readState();
            const kept = ids.filter((id) => !targets.has(id));
            const removed = ids.length - kept.length;
            if (removed > 0) await writeIds(kept);
            return { removed, notFound: targets.size - removed };
        });
    }

    // 最新の count 件を消す(履歴の末尾から)
    function removeLatest(count) {
        return enqueue(async () => {
            const n = Math.floor(Number(count));
            if (!Number.isFinite(n) || n < 1) return { removed: 0 };
            const { ids } = await readState();
            const removed = Math.min(n, ids.length);
            if (removed > 0) await writeIds(ids.slice(0, ids.length - removed));
            return { removed };
        });
    }

    function clear() {
        return enqueue(async () => {
            const { ids } = await readState();
            await writeIds([]);
            return { removed: ids.length };
        });
    }

    // JSONから取り込んだ履歴を、今の履歴に足す。取り込んだ分は古い側に並べ、重複は今の履歴の位置を残す。
    // limit: 取り込み後の保存件数(オプション画面の入力欄の値)。省略したら保存済みの値。
    // 戻り値: { added: 新しく増えた件数, total: 取り込み後の件数, trimmed: 上限を超えて消えた件数 }
    function merge(importedIds, limit) {
        return enqueue(async () => {
            const state = await readState();
            const effectiveLimit = limit === undefined ? state.limit : normalizeLimit(limit);
            const imported = cleanIds(importedIds);
            const existing = new Set(state.ids);
            const added = imported.filter((id) => !existing.has(id)).length;
            const combined = cleanIds(imported.concat(state.ids));
            const finalIds = trimToLimit(combined, effectiveLimit);
            await writeIds(finalIds);
            return { added, total: finalIds.length, trimmed: combined.length - finalIds.length };
        });
    }

    // 保存済みの件数の上限に合わせて、古いものを消す(オプションで件数を変えたあとに呼ぶ)
    function applyLimit() {
        return enqueue(async () => {
            const { ids, limit } = await readState();
            if (ids.length <= limit) return { removed: 0 };
            await writeIds(trimToLimit(ids, limit));
            return { removed: ids.length - Math.max(limit, 0) };
        });
    }

    // サービスワーカーで1回だけ呼ぶ。画面側(注入スクリプト・オプションページ)からのメッセージを受けて、履歴を書き換える。
    function installMessageHandler() {
        chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
            if (!request || typeof request.action !== 'string' || !request.action.startsWith('xhist:')) {
                return;
            }
            let task;
            switch (request.action) {
                case 'xhist:toggle': task = toggle(String(request.id)); break;
                case 'xhist:remove': task = remove(request.ids); break;
                case 'xhist:removeLatest': task = removeLatest(request.count); break;
                case 'xhist:clear': task = clear(); break;
                case 'xhist:merge': task = merge(request.ids, request.limit); break;
                case 'xhist:applyLimit': task = applyLimit(); break;
                default: return;
            }
            task.then(sendResponse).catch((err) => sendResponse({ error: String((err && err.message) || err) }));
            return true;   // 非同期で応答する
        });
    }

    // ---- 画面側(注入スクリプト・オプションページ)から、サービスワーカーに頼む ----

    function request(action, payload) {
        return new Promise((resolve, reject) => {
            chrome.runtime.sendMessage(Object.assign({ action: `xhist:${action}` }, payload || {}), (response) => {
                if (chrome.runtime.lastError) {
                    reject(new Error(chrome.runtime.lastError.message));
                } else if (response && response.error) {
                    reject(new Error(response.error));
                } else {
                    resolve(response || {});
                }
            });
        });
    }

    // ---- 画面に注入するスクリプト用: 履歴の状態を保持し、変わったら知らせる ----
    // 「済み」かどうかの判定はメモリ上の Set で行うので、ポストごとに storage を読みに行くことはない。
    function createClientState(onChange) {
        let marked = new Set();
        let limit = DEFAULT_LIMIT;
        let shiftClick = DEFAULT_SHIFT_CLICK;

        function notify() {
            try {
                if (typeof onChange === 'function') onChange();
            } catch (e) {
                console.error('History change handler failed:', e);
            }
        }

        try {
            chrome.storage.local.get([KEYS.history, KEYS.limit, KEYS.shiftClick], (stored) => {
                if (chrome.runtime.lastError || !stored) return;
                marked = new Set(Array.isArray(stored[KEYS.history]) ? stored[KEYS.history] : []);
                limit = normalizeLimit(stored[KEYS.limit]);
                shiftClick = typeof stored[KEYS.shiftClick] === 'boolean' ? stored[KEYS.shiftClick] : DEFAULT_SHIFT_CLICK;
                notify();
            });
            chrome.storage.onChanged.addListener((changes, area) => {
                if (area !== 'local') return;
                let changed = false;
                if (changes[KEYS.history]) {
                    const value = changes[KEYS.history].newValue;
                    marked = new Set(Array.isArray(value) ? value : []);
                    changed = true;
                }
                if (changes[KEYS.limit]) {
                    limit = normalizeLimit(changes[KEYS.limit].newValue);
                    changed = true;
                }
                if (changes[KEYS.shiftClick]) {
                    const value = changes[KEYS.shiftClick].newValue;
                    shiftClick = typeof value === 'boolean' ? value : DEFAULT_SHIFT_CLICK;
                    changed = true;
                }
                if (changed) notify();
            });
        } catch (e) {
            console.warn('Could not read the download history:', e);
        }

        return {
            // 履歴機能がオン(件数が1以上)か
            isEnabled: () => limit > 0,
            // この投稿IDは「済み」か(履歴機能がオフなら常に false)
            isMarked: (id) => limit > 0 && marked.has(id),
            // Shift+クリックで付け外しできる状態か(履歴機能がオンで、設定もオン)
            isShiftEnabled: () => limit > 0 && shiftClick
        };
    }

    global.XHIST = {
        KEYS,
        DEFAULT_LIMIT,
        MAX_LIMIT,
        DEFAULT_SHIFT_CLICK,
        isValidId,
        normalizeLimit,
        cleanIds,
        parseIdInput,
        load,
        loadSettings,
        add,
        toggle,
        remove,
        removeLatest,
        clear,
        merge,
        applyLimit,
        installMessageHandler,
        request,
        createClientState
    };
})(typeof self !== 'undefined' ? self : this);
