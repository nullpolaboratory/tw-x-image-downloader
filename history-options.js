// オプションページの「ダウンロード履歴」の項目(件数・Shift+クリック・削除・JSONへの出力と取り込み)。
// 3つの拡張機能に同じ内容のものを同梱する。拡張機能ごとの違い(「ダウンロード」「設定を保存」などの言葉)は、init() の words で渡す。
// 履歴そのものの読み書きは history.js(XHIST)が担当する。履歴を書き換える操作は、サービスワーカーに頼む。
//
// 保存の考え方: 「履歴の保存件数」と「Shift+クリック」は、ほかの設定と同じく「設定を保存」ボタンで確定する。
//              履歴の削除と、JSONからの履歴の取り込みは、データの操作なので、押した時点ですぐ実行する。
(function (global) {
    'use strict';

    const K = XHIST.KEYS;
    const $ = (id) => document.getElementById(id);

    let words = {};

    // 言葉({action} など)を差し込んで取り出す
    function t(key, params) {
        const w = words[I18N.getLanguage()] || words.ja || {};
        return I18N.t(key, Object.assign({}, w, params || {}));
    }

    function fmt(n) {
        return Number(n).toLocaleString(I18N.getLanguage() === 'en' ? 'en-US' : 'ja-JP');
    }

    I18N.extend({
        ja: {
            'hist.heading': '{action}履歴(「済み」マーク)',
            'hist.lead': '{action}した投稿を覚えておき、{button}のアイコンの右下に、青い四角のチェックマークを表示します。マークが付いていても、そのボタンを押せば、もう一度{action}できます。履歴は、この拡張機能の中(このブラウザ)だけに保存され、外部には送信されません。',
            'hist.limit.label': '履歴の保存件数',
            'hist.limit.unit': '件',
            'hist.count': '現在の履歴: {n}件',
            'hist.limit.note': '初期値は {def}件、最大は {max}件です。<strong>0 にすると、履歴機能がオフになります(「済み」マークは表示されず、{action}しても記録しません)。</strong>件数を超えた分は、古いものから消えます。',
            'hist.limit.invalid': '履歴の保存件数は、0〜{max}の整数で指定してください。',
            'hist.dialog.notice': '{action}の要求を出した時点で記録します。そのため、保存ダイアログが表示される設定でキャンセルした場合も、「済み」になります(下記の方法で解除できます)。',
            'hist.shift.label': 'Shift+クリックで、「済み」を付け外しする',
            'hist.shift.note': '他の拡張機能のShift+クリックの動作と衝突する場合は、オフにしてください。オフにすると、Shift+クリックは通常のクリックと同じ({action})になります。その場合も、下記の「IDまたはURLを指定して削除」などで、履歴を消せます。',
            'hist.del.heading': '履歴の消しかた',
            'hist.del.l1': '<strong>投稿の画面で、{button}を Shift+クリック</strong>: その投稿1件の「済み」を解除します(1件だけ消したいときは、これが一番簡単です)。「済み」でない投稿を Shift+クリックすると、手動で「済み」を付けられます。上の設定でオフにすることもできます。',
            'hist.del.l2': '下の欄に、<strong>投稿のIDまたはURLを貼って削除</strong>します(複数の場合は、改行かスペースで区切ります)。',
            'hist.del.l3': '<strong>最新の○件をまとめて削除</strong>します(最近{done}にした分を、まとめて取り消したいときなど)。',
            'hist.del.l4': '<strong>すべて削除</strong>します。',
            'hist.del.note': '消えるのは履歴(「済み」マーク)だけで、{action}したファイルは消えません。この操作は、「設定を保存」を押さなくても、すぐに実行されます。',
            'hist.ids.label': 'IDまたはURLを指定して削除',
            'hist.ids.placeholder': '例: https://x.com/user/status/1234567890123456789  または  1234567890123456789',
            'hist.ids.button': '削除',
            'hist.latest.pre': '最新の',
            'hist.latest.post': '件を',
            'hist.latest.button': '削除',
            'hist.clear.button': '履歴をすべて削除',
            'hist.msg.noInput': 'IDまたはURLを入力してください。',
            'hist.msg.removed': '{removed}件を履歴から削除しました。',
            'hist.msg.notFound': '履歴に無かったもの: {n}件',
            'hist.msg.invalid': 'IDまたはURLとして読み取れなかったもの: {items}',
            'hist.msg.latestInvalid': '件数は、1以上の整数で指定してください。',
            'hist.msg.empty': '履歴は空です。',
            'hist.msg.latestDone': '最新の{removed}件を履歴から削除しました。',
            'hist.msg.cleared': '履歴をすべて削除しました({removed}件)。',
            'hist.msg.error': '履歴の操作に失敗しました: {error}',
            'hist.confirm.latest': '最新の{n}件を履歴から削除します。元に戻せません。よろしいですか?',
            'hist.confirm.all': '履歴({n}件)をすべて削除します。元に戻せません。よろしいですか?',
            'hist.confirm.limit': '保存件数を{limit}件にすると、古い履歴{removed}件が削除されます。元に戻せません。保存しますか?',
            'hist.confirm.limitZero': '保存件数を0にすると、履歴機能がオフになり、履歴{removed}件がすべて削除されます。元に戻せません。保存しますか?',
            'hist.json.note': '履歴(投稿IDの一覧)も出力します。<strong>履歴の件数が多いほど、出力するJSONファイルは大きくなります</strong>(10,000件で約220KB、100,000件で約2.2MBです)。読み込むと、履歴は今の履歴に追加されます(重複は除きます)。',
            'hist.json.exportedCount': '履歴 {n}件を含めて出力しました。',
            'hist.json.imported': '履歴を{added}件取り込みました(履歴はすぐに反映されます)。',
            'hist.json.importedTrimmed': '履歴の保存件数を超えた、古い{trimmed}件は削除されました。',
            'hist.json.otherApp': '別の拡張機能の設定ファイルのため、履歴は取り込みませんでした。',
            'hist.json.limitZero': '履歴の保存件数が0のため、履歴は取り込みませんでした。',
            'opt.json.item.historyLimit': '履歴の保存件数',
            'opt.json.item.historyShiftClick': 'Shift+クリック',
            'opt.json.item.history': '履歴'
        },
        en: {
            'hist.heading': '{Action} history ("done" mark)',
            'hist.lead': 'Remembers the posts you have {done} and shows a blue square check mark at the bottom right of {button}. Even when the mark is shown, pressing the button {action}s the post again. The history is kept only inside this extension (in this browser) and is never sent anywhere.',
            'hist.limit.label': 'Number of entries to keep',
            'hist.limit.unit': 'entries',
            'hist.count': 'Current history: {n} entries',
            'hist.limit.note': 'The default is {def}; the maximum is {max}. <strong>Setting it to 0 turns the history off (no "done" mark is shown and nothing is recorded).</strong> When the limit is exceeded, the oldest entries are removed first.',
            'hist.limit.invalid': 'Enter a whole number from 0 to {max} for the number of history entries.',
            'hist.dialog.notice': 'A post is recorded as soon as the {action} request is made. So even if you cancel the save dialog (when it is set to appear), the post is marked as done. You can unmark it with the methods below.',
            'hist.shift.label': 'Shift+click to mark / unmark as done',
            'hist.shift.note': 'Turn this off if it conflicts with the Shift+click behavior of another extension. When off, Shift+click works like a normal click ({action}). You can still delete history with "Delete by ID or URL" and the other methods below.',
            'hist.del.heading': 'How to delete history',
            'hist.del.l1': '<strong>On the post, Shift+click {button}</strong>: removes the "done" mark of that single post (the easiest way to remove just one). Shift+clicking a post that is not marked adds the mark manually. You can turn this off in the setting above.',
            'hist.del.l2': '<strong>Paste post IDs or URLs below and delete</strong> them (separate several with line breaks or spaces).',
            'hist.del.l3': '<strong>Delete the latest N entries at once</strong> (for example, to undo what you recently {done}).',
            'hist.del.l4': '<strong>Delete all</strong> entries.',
            'hist.del.note': 'Only the history (the "done" marks) is removed; the files you {done} are not deleted. These actions take effect immediately, without pressing "Save settings".',
            'hist.ids.label': 'Delete by ID or URL',
            'hist.ids.placeholder': 'e.g. https://x.com/user/status/1234567890123456789  or  1234567890123456789',
            'hist.ids.button': 'Delete',
            'hist.latest.pre': 'The latest',
            'hist.latest.post': 'entries',
            'hist.latest.button': 'Delete',
            'hist.clear.button': 'Delete all history',
            'hist.msg.noInput': 'Enter a post ID or URL.',
            'hist.msg.removed': 'Removed {removed} entries from the history.',
            'hist.msg.notFound': 'Not in the history: {n}',
            'hist.msg.invalid': 'Could not read as an ID or URL: {items}',
            'hist.msg.latestInvalid': 'Enter a whole number of 1 or more.',
            'hist.msg.empty': 'The history is empty.',
            'hist.msg.latestDone': 'Removed the latest {removed} entries from the history.',
            'hist.msg.cleared': 'Deleted all history ({removed} entries).',
            'hist.msg.error': 'The history operation failed: {error}',
            'hist.confirm.latest': 'This removes the latest {n} entries from the history. It cannot be undone. Continue?',
            'hist.confirm.all': 'This deletes all {n} history entries. It cannot be undone. Continue?',
            'hist.confirm.limit': 'Setting the limit to {limit} will delete the oldest {removed} history entries. It cannot be undone. Save anyway?',
            'hist.confirm.limitZero': 'Setting the limit to 0 turns the history off and deletes all {removed} history entries. It cannot be undone. Save anyway?',
            'hist.json.note': 'The history (a list of post IDs) is exported too. <strong>The more entries the history has, the larger the exported JSON file gets</strong> (about 220 KB for 10,000 entries, 2.2 MB for 100,000). When imported, the history is added to your current history (duplicates are skipped).',
            'hist.json.exportedCount': 'Included {n} history entries.',
            'hist.json.imported': 'Imported {added} history entries (the history is applied immediately).',
            'hist.json.importedTrimmed': 'The oldest {trimmed} entries beyond the history limit were removed.',
            'hist.json.otherApp': 'This is a settings file from another extension, so its history was not imported.',
            'hist.json.limitZero': 'The history limit is 0, so the history was not imported.',
            'opt.json.item.historyLimit': 'History limit',
            'opt.json.item.historyShiftClick': 'Shift+click',
            'opt.json.item.history': 'History'
        }
    });

    // ---- 画面の文言 ----

    function setHtml(id, key, params) {
        const el = $(id);
        if (el) el.innerHTML = t(key, params);
    }

    function setText(id, key, params) {
        const el = $(id);
        if (el) el.textContent = t(key, params);
    }

    function renderTexts() {
        const limits = { def: fmt(XHIST.DEFAULT_LIMIT), max: fmt(XHIST.MAX_LIMIT) };
        setText('histHeading', 'hist.heading');
        setText('histLead', 'hist.lead');
        setText('histLimitLabel', 'hist.limit.label');
        setText('histLimitUnit', 'hist.limit.unit');
        setHtml('histLimitNote', 'hist.limit.note', limits);
        setText('histDialogNotice', 'hist.dialog.notice');
        setText('histShiftLabel', 'hist.shift.label');
        setText('histShiftNote', 'hist.shift.note');
        setText('histDelHeading', 'hist.del.heading');
        ['l1', 'l2', 'l3', 'l4'].forEach((k) => setHtml(`histDel_${k}`, `hist.del.${k}`));
        setText('histDelNote', 'hist.del.note');
        setText('histIdsLabel', 'hist.ids.label');
        $('histIds').placeholder = t('hist.ids.placeholder');
        setText('histIdsDelete', 'hist.ids.button');
        setText('histLatestPre', 'hist.latest.pre');
        setText('histLatestPost', 'hist.latest.post');
        setText('histLatestDelete', 'hist.latest.button');
        setText('histClear', 'hist.clear.button');
        setHtml('histJsonNote', 'hist.json.note');
        $('histLimitError').textContent = '';
        updateCount();
    }

    async function updateCount() {
        try {
            const ids = await XHIST.load();
            setText('histCount', 'hist.count', { n: fmt(ids.length) });
        } catch (e) {
            $('histCount').textContent = '';
        }
    }

    // 操作の結果の表示(オプションページの「設定のJSON」と同じ見た目)
    function showMessages(items) {
        const list = $('histMsg');
        list.textContent = '';
        items.forEach((item) => {
            const li = document.createElement('li');
            if (item.ok) li.className = 'ok';
            li.textContent = item.text;
            list.appendChild(li);
        });
    }

    // ---- フォーム(件数とShift+クリック。「設定を保存」で確定する) ----

    // 件数の入力欄を読む。0〜最大値の整数でなければ ok: false にして、入力欄の下にエラーを出す。
    function readLimit(showError) {
        const raw = $('historyLimit').value.trim();
        const n = Number(raw);
        const ok = /^\d+$/.test(raw) && n <= XHIST.MAX_LIMIT;
        const errorEl = $('histLimitError');
        errorEl.textContent = '';
        if (!ok && showError) {
            const li = document.createElement('li');
            li.textContent = t('hist.limit.invalid', { max: fmt(XHIST.MAX_LIMIT) });
            errorEl.appendChild(li);
        }
        return { ok, value: ok ? n : null };
    }

    async function fill() {
        const settings = await XHIST.loadSettings();
        $('historyLimit').value = String(settings.limit);
        $('historyShiftClick').checked = settings.shiftClick;
        $('histLimitError').textContent = '';
        await updateCount();
    }

    function reset() {
        $('historyLimit').value = String(XHIST.DEFAULT_LIMIT);
        $('historyShiftClick').checked = XHIST.DEFAULT_SHIFT_CLICK;
        $('histLimitError').textContent = '';
    }

    // 「設定を保存」の前に呼ぶ。入力を検証し、履歴が消えてしまう場合は確認する。
    // 戻り値: 保存する値と、保存後に古い履歴を消す必要があるか。中止するときは null。
    async function prepareSave() {
        const limit = readLimit(true);
        if (!limit.ok) return null;
        const ids = await XHIST.load();
        const trim = ids.length > limit.value;
        if (trim) {
            const message = limit.value === 0
                ? t('hist.confirm.limitZero', { removed: fmt(ids.length) })
                : t('hist.confirm.limit', { limit: fmt(limit.value), removed: fmt(ids.length - limit.value) });
            if (!confirm(message)) return null;
        }
        return {
            values: { [K.limit]: limit.value, [K.shiftClick]: $('historyShiftClick').checked },
            trim
        };
    }

    // 「設定を保存」のあとに呼ぶ。件数を減らしたときは、古い履歴を消す。
    async function afterSave(prepared) {
        if (prepared && prepared.trim) {
            await XHIST.request('applyLimit');
        }
        await updateCount();
    }

    // ---- 削除(押した時点ですぐ実行する) ----

    function reportError(e) {
        showMessages([{ text: t('hist.msg.error', { error: (e && e.message) || String(e) }) }]);
    }

    async function deleteByIds() {
        const parsed = XHIST.parseIdInput($('histIds').value);
        if (parsed.ids.length === 0 && parsed.invalid.length === 0) {
            showMessages([{ text: t('hist.msg.noInput') }]);
            return;
        }
        const messages = [];
        try {
            if (parsed.ids.length > 0) {
                const result = await XHIST.request('remove', { ids: parsed.ids });
                if (result.removed > 0) messages.push({ text: t('hist.msg.removed', { removed: fmt(result.removed) }), ok: true });
                if (result.notFound > 0) messages.push({ text: t('hist.msg.notFound', { n: fmt(result.notFound) }) });
            }
        } catch (e) {
            reportError(e);
            return;
        }
        if (parsed.invalid.length > 0) {
            const shown = parsed.invalid.slice(0, 3).map((s) => (s.length > 40 ? s.slice(0, 40) + '…' : s));
            const items = shown.join(' , ') + (parsed.invalid.length > 3 ? ` …(${parsed.invalid.length})` : '');
            messages.push({ text: t('hist.msg.invalid', { items }) });
        } else {
            $('histIds').value = '';   // すべて処理できたら、入力欄を空にする
        }
        showMessages(messages);
    }

    async function deleteLatest() {
        const raw = $('histLatestN').value.trim();
        const n = Number(raw);
        if (!/^\d+$/.test(raw) || n < 1) {
            showMessages([{ text: t('hist.msg.latestInvalid') }]);
            return;
        }
        try {
            const ids = await XHIST.load();
            if (ids.length === 0) {
                showMessages([{ text: t('hist.msg.empty') }]);
                return;
            }
            const count = Math.min(n, ids.length);
            if (!confirm(t('hist.confirm.latest', { n: fmt(count) }))) return;
            const result = await XHIST.request('removeLatest', { count });
            showMessages([{ text: t('hist.msg.latestDone', { removed: fmt(result.removed) }), ok: true }]);
        } catch (e) {
            reportError(e);
        }
    }

    async function deleteAll() {
        try {
            const ids = await XHIST.load();
            if (ids.length === 0) {
                showMessages([{ text: t('hist.msg.empty') }]);
                return;
            }
            if (!confirm(t('hist.confirm.all', { n: fmt(ids.length) }))) return;
            const result = await XHIST.request('clear');
            showMessages([{ text: t('hist.msg.cleared', { removed: fmt(result.removed) }), ok: true }]);
        } catch (e) {
            reportError(e);
        }
    }

    // ---- 設定のJSON(出力と取り込み) ----

    // 出力する設定のうち、履歴に関わる2項目(入力欄の値)。件数が不正なら ok: false。
    function exportSettings() {
        const limit = readLimit(true);
        if (!limit.ok) return { ok: false };
        return { ok: true, settings: { [K.limit]: limit.value, [K.shiftClick]: $('historyShiftClick').checked } };
    }

    // 設定のJSONの文字列にする。履歴は、IDを1行に10件ずつ並べる(100,000件でも、読みやすく、サイズも抑える)。
    function stringify(data, ids) {
        const head = JSON.stringify(data, null, 2);
        const body = head.slice(0, head.lastIndexOf('}')).replace(/\s+$/, '');
        let list = '[]';
        if (ids.length > 0) {
            const rows = [];
            for (let i = 0; i < ids.length; i += 10) {
                rows.push('    ' + ids.slice(i, i + 10).map((id) => JSON.stringify(id)).join(', '));
            }
            list = '[\n' + rows.join(',\n') + '\n  ]';
        }
        return `${body},\n  "history": ${list}\n}\n`;
    }

    // 読み込んだJSONの settings から、履歴に関わる2項目を取り出す
    function parseSettings(s, applied, skipped) {
        if (K.limit in s) {
            const v = s[K.limit];
            if (Number.isInteger(v) && v >= 0 && v <= XHIST.MAX_LIMIT) applied[K.limit] = v; else skipped.push(K.limit);
        }
        if (K.shiftClick in s) {
            if (typeof s[K.shiftClick] === 'boolean') applied[K.shiftClick] = s[K.shiftClick]; else skipped.push(K.shiftClick);
        }
    }

    // 読み込んだJSONから、履歴(IDの配列)を取り出す。無ければ null。形式が不正なら skipped に入れて null。
    function parseHistory(data, skipped) {
        if (!('history' in data)) return null;
        if (!Array.isArray(data.history)) {
            skipped.push('history');
            return null;
        }
        return XHIST.cleanIds(data.history);
    }

    // 読み込んだ2項目を、入力欄に反映する(「設定を保存」を押すまで確定しない)
    function applyImported(applied) {
        if (K.limit in applied) $('historyLimit').value = String(applied[K.limit]);
        if (K.shiftClick in applied) $('historyShiftClick').checked = applied[K.shiftClick];
    }

    // 読み込んだ履歴を、今の履歴に足す(すぐに反映される)。表示するメッセージの配列を返す。
    async function importHistory(ids, sameApp) {
        if (!ids || ids.length === 0) return [];
        if (!sameApp) return [{ text: t('hist.json.otherApp') }];
        try {
            const form = readLimit(false);
            const limit = form.ok ? form.value : (await XHIST.loadSettings()).limit;
            if (limit === 0) return [{ text: t('hist.json.limitZero') }];
            const result = await XHIST.request('merge', { ids, limit });
            const messages = [{ text: t('hist.json.imported', { added: fmt(result.added) }), ok: true }];
            if (result.trimmed > 0) messages.push({ text: t('hist.json.importedTrimmed', { trimmed: fmt(result.trimmed) }) });
            return messages;
        } catch (e) {
            return [{ text: t('hist.msg.error', { error: (e && e.message) || String(e) }) }];
        }
    }

    // ---- 起動 ----

    // config.words: { ja: { action, Action, done, button }, en: { ... } } 拡張機能ごとの言葉
    function init(config) {
        words = (config && config.words) || {};
        $('histIdsDelete').addEventListener('click', deleteByIds);
        $('histLatestDelete').addEventListener('click', deleteLatest);
        $('histClear').addEventListener('click', deleteAll);
        $('historyLimit').addEventListener('input', () => { $('histLimitError').textContent = ''; });
        // 履歴が変わったら(ポストの画面での操作や、別のタブでの変更を含めて)、件数の表示を更新する
        chrome.storage.onChanged.addListener((changes, area) => {
            if (area === 'local' && changes[K.history]) updateCount();
        });
        renderTexts();
    }

    global.HISTUI = {
        init,
        renderTexts,
        fill,
        reset,
        prepareSave,
        afterSave,
        exportSettings,
        stringify,
        parseSettings,
        parseHistory,
        applyImported,
        importHistory
    };
})(typeof self !== 'undefined' ? self : this);
