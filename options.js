// オプションページ: ファイル名テンプレート・時刻の基準・保存ダイアログ・言語・設定のJSON出力/読み込み。
// 検証・プレビューの計算は filename.js(XFN)を使う。保存時の処理と同じ関数なので、プレビューと実際の結果が一致する。
// 表示文言は i18n.js(I18N)の辞書から取る。
(function () {
    'use strict';

    // この拡張機能ごとの違い
    const CONFIG = {
        appId: 'x_img_dl',
        name: 'X Image Downloader',
        multiFile: true,      // 1回の操作で複数ファイルを保存し得るか(連番の警告に使う)
        sampleExt: 'jpg',   // プレビューに付ける拡張子
        hasQuoted: true,      // 「引用ツイート画像も含む」の設定を持つか(x_img_dl だけ)
        hasSaveTime: false   // 「保存時刻を末尾に入れる」の設定を持つか(x_post_copy_save だけ)
    };
    const KNOWN_APPS = ['x_img_dl', 'x_video_dl', 'x_post_copy_save'];
    const SCHEMA_VERSION = 1;
    const MAX_IMPORT_BYTES = 6000000;   // 履歴(最大100,000件で約2.3MB)も入るので、大きめにしてある

    I18N.extend({"ja": {"ext.optDesc": "ツイートの画像を保存するときのファイル名と、保存ダイアログの表示を設定します。", "ext.saveNote": "初期値は「表示しない」です。複数枚の投稿を保存すると、1枚ごとにダイアログが表示されます。", "ext.quoted.heading": "保存する画像"}, "en": {"ext.optDesc": "Settings for the file names and the save dialog used when saving images from posts.", "ext.saveNote": "The default is off. When a post has several images, the dialog appears for each image.", "ext.quoted.heading": "Images to save"}});
    I18N.extend({
        ja: { 'opt.sampleName': 'テスト太郎😀' },
        en: { 'opt.sampleName': 'Test Taro😀' }
    });

    const t = (key, params) => I18N.t(key, params);
    const $ = (id) => document.getElementById(id);
    const input = $('template');
    const saveButton = $('save');
    const statusEl = $('status');
    const saveAsCheckbox = $('saveAs');
    const quotedCheckbox = $('includeQuoted');   // x_img_dl 以外では null
    const saveTimeCheckbox = $('appendSaveTime');   // x_post_copy_save 以外では null
    const languageSelect = $('language');

    const KEYS = XFN.STORAGE_KEYS;

    // ダウンロード履歴の項目(history-options.js)。文言に差し込む、この拡張機能ごとの言葉を渡す
    HISTUI.init({
        words: {
            ja: { action: 'ダウンロード', done: 'ダウンロード済み', button: '画像ダウンロードのボタン(緑のアイコン)', Action: 'ダウンロード' },
            en: { action: 'download', Action: 'Download', done: 'downloaded', button: 'the image download button (green icon)' }
        }
    });

    // ---- フォームの値 ----

    function getTimeZone() {
        return $('tzJst').checked ? 'jst' : 'device';
    }

    function setTimeZone(value) {
        $('tzJst').checked = value === 'jst';
        $('tzDevice').checked = value !== 'jst';
    }

    function validate() {
        return XFN.validateTemplate(input.value, { multiFile: CONFIG.multiFile });
    }

    // ---- ボタン・仕様表(言語が変わるたびに作り直す) ----

    function insertAtCursor(text) {
        const start = input.selectionStart == null ? input.value.length : input.selectionStart;
        const end = input.selectionEnd == null ? start : input.selectionEnd;
        input.focus();
        input.setRangeText(text, start, end, 'end');
        refresh();
    }

    function buildButtons() {
        const containers = { info: $('btnsInfo'), post: $('btnsPost'), dl: $('btnsDl') };
        Object.values(containers).forEach((c) => { c.textContent = ''; });
        XFN.PLACEHOLDERS.forEach((p) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = t(`ph.${p.name}.label`);
            button.title = `?${p.name}? : ${t(`ph.${p.name}.desc`)}`;
            button.addEventListener('click', () => insertAtCursor(`?${p.name}?`));
            containers[p.group].appendChild(button);
        });

        $('presets').textContent = '';
        XFN.PRESETS.forEach((preset) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = t(preset.key);
            button.title = preset.template;
            button.addEventListener('click', () => {
                input.value = preset.template;
                refresh();
            });
            $('presets').appendChild(button);
        });
    }

    function buildSpecTables() {
        for (const [id, lang] of [['specTableJa', 'ja'], ['specTableEn', 'en']]) {
            const tbody = $(id);
            tbody.textContent = '';
            XFN.PLACEHOLDERS.forEach((p) => {
                const tr = document.createElement('tr');
                const tdName = document.createElement('td');
                const code = document.createElement('code');
                code.textContent = `?${p.name}?`;
                tdName.appendChild(code);
                const tdDesc = document.createElement('td');
                tdDesc.textContent = I18N.tIn(lang, `ph.${p.name}.desc`);
                tr.append(tdName, tdDesc);
                tbody.appendChild(tr);
            });
        }
    }

    // ---- 検証とプレビュー ----

    function renderMessages(listEl, messages, labelKey) {
        listEl.textContent = '';
        messages.forEach((m) => {
            const li = document.createElement('li');
            const label = document.createElement('span');
            label.className = 'label';
            label.textContent = t(labelKey);
            li.append(label, document.createTextNode(t(m.key, m.params)));
            listEl.appendChild(li);
        });
    }

    function refresh() {
        statusEl.textContent = '';

        const result = validate();
        const warnings = result.warnings.slice();
        const previewEl = $('preview');
        const noteEl = $('previewNote');

        if (result.errors.length === 0) {
            const sample = {
                displayName: t('opt.sampleName'),
                account: 'taro',
                tweetId: '1796962823793',
                postTimestamp: Date.parse('2026-12-11T04:20:41Z'),
                downloadTimestamp: Date.parse('2026-12-12T00:05:07Z'),
                serial: 1
            };
            const name = XFN.generateFilename(input.value, sample, CONFIG.sampleExt, {
                multiFile: CONFIG.multiFile,
                timeZone: getTimeZone()
            });
            previewEl.textContent = name;
            noteEl.textContent = t('opt.previewLength', { n: [...name].length });
            const lengthWarn = XFN.lengthWarning(name);
            if (lengthWarn) warnings.push(lengthWarn);
        } else {
            previewEl.textContent = t('opt.previewError');
            noteEl.textContent = '';
        }

        renderMessages($('errors'), result.errors, 'opt.errorLabel');
        renderMessages($('warnings'), warnings, 'opt.warnLabel');
        input.classList.toggle('invalid', result.errors.length > 0);
        saveButton.disabled = result.errors.length > 0;
    }

    // 言語が変わったときに、画面全体を作り直す
    function renderAll() {
        I18N.applyDom();
        document.title = t('opt.title', { name: CONFIG.name });
        $('title').textContent = t('opt.title', { name: CONFIG.name });
        languageSelect.value = I18N.getLanguage();
        buildButtons();
        buildSpecTables();
        HISTUI.renderTexts();
        refresh();
    }

    input.addEventListener('input', refresh);
    $('tzDevice').addEventListener('change', refresh);
    $('tzJst').addEventListener('change', refresh);
    saveAsCheckbox.addEventListener('change', () => { statusEl.textContent = ''; });
    if (saveTimeCheckbox) saveTimeCheckbox.addEventListener('change', () => { statusEl.textContent = ''; });
    languageSelect.addEventListener('change', () => { I18N.setLanguage(languageSelect.value); });

    $('reset').addEventListener('click', () => {
        input.value = XFN.DEFAULT_TEMPLATE;
        saveAsCheckbox.checked = XFN.DEFAULT_SAVE_AS;
        setTimeZone(XFN.DEFAULT_TIME_ZONE);
        HISTUI.reset();
        if (saveTimeCheckbox) saveTimeCheckbox.checked = XFN.DEFAULT_APPEND_SAVE_TIME;
        refresh();
    });

    // ---- 読み込みと保存 ----

    function normalizedTimeZone(value) {
        return XFN.TIME_ZONES.includes(value) ? value : XFN.DEFAULT_TIME_ZONE;
    }

    async function load() {
        const stored = await chrome.storage.local.get([KEYS.template, KEYS.saveAs, KEYS.timeZone, KEYS.includeQuotedImages, KEYS.appendSaveTime]);
        input.value = typeof stored[KEYS.template] === 'string' ? stored[KEYS.template] : XFN.DEFAULT_TEMPLATE;
        saveAsCheckbox.checked = typeof stored[KEYS.saveAs] === 'boolean' ? stored[KEYS.saveAs] : XFN.DEFAULT_SAVE_AS;
        setTimeZone(normalizedTimeZone(stored[KEYS.timeZone]));
        if (quotedCheckbox) quotedCheckbox.checked = !!stored[KEYS.includeQuotedImages];
        if (saveTimeCheckbox) saveTimeCheckbox.checked = typeof stored[KEYS.appendSaveTime] === 'boolean' ? stored[KEYS.appendSaveTime] : XFN.DEFAULT_APPEND_SAVE_TIME;
        refresh();
        await HISTUI.fill();
    }

    saveButton.addEventListener('click', async () => {
        // 保存の直前にも検証する(エラーがあれば保存しない)
        if (validate().errors.length > 0) {
            refresh();
            return;
        }
        // 履歴の保存件数(不正な入力なら保存しない。履歴が消える場合は確認する)
        const historyPrepared = await HISTUI.prepareSave();
        if (!historyPrepared) return;
        const values = {
            [KEYS.template]: input.value,
            [KEYS.saveAs]: saveAsCheckbox.checked,
            [KEYS.timeZone]: getTimeZone()
        };
        if (quotedCheckbox) values[KEYS.includeQuotedImages] = quotedCheckbox.checked;
        if (saveTimeCheckbox) values[KEYS.appendSaveTime] = saveTimeCheckbox.checked;
        Object.assign(values, historyPrepared.values);
        try {
            await chrome.storage.local.set(values);
            await HISTUI.afterSave(historyPrepared);   // 件数を減らしたときは、古い履歴をここで消す
            statusEl.textContent = t('opt.saved');
        } catch (e) {
            console.error('Failed to save settings:', e);
            statusEl.textContent = '';
            alert(t('opt.saveFailed', { error: e.message }));
        }
    });

    // ポップアップ側で「引用ツイート画像も含む」が変更されたら、こちらにも反映する
    if (quotedCheckbox) {
        chrome.storage.onChanged.addListener((changes, area) => {
            if (area === 'local' && changes[KEYS.includeQuotedImages]) {
                quotedCheckbox.checked = !!changes[KEYS.includeQuotedImages].newValue;
            }
        });
    }

    // ---- 設定のJSON出力・読み込み ----

    function showJsonMessages(items) {
        const list = $('jsonMsg');
        list.textContent = '';
        items.forEach((item) => {
            const li = document.createElement('li');
            if (item.ok) li.className = 'ok';
            li.textContent = item.text;
            list.appendChild(li);
        });
    }

    async function exportJson() {
        if (validate().errors.length > 0) {
            showJsonMessages([{ text: t('opt.json.exportBlocked') }]);
            return;
        }
        const now = Date.now();
        const settings = {
            [KEYS.template]: input.value,
            [KEYS.saveAs]: saveAsCheckbox.checked,
            [KEYS.timeZone]: getTimeZone(),
            [KEYS.language]: I18N.getLanguage()
        };
        if (quotedCheckbox) settings[KEYS.includeQuotedImages] = quotedCheckbox.checked;
        if (saveTimeCheckbox) settings[KEYS.appendSaveTime] = saveTimeCheckbox.checked;
        const historySettings = HISTUI.exportSettings();
        if (!historySettings.ok) {
            showJsonMessages([{ text: t('hist.limit.invalid', { max: XHIST.MAX_LIMIT.toLocaleString() }) }]);
            return;
        }
        Object.assign(settings, historySettings.settings);
        const historyIds = await XHIST.load();
        const data = {
            app: CONFIG.appId,
            schemaVersion: SCHEMA_VERSION,
            exportedAt: new Date(now).toISOString(),
            settings
        };
        const fileName = `${CONFIG.appId}_settings_${XFN.formatStamp(now, getTimeZone())}.json`;
        const blob = new Blob([HISTUI.stringify(data, historyIds)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        showJsonMessages([
            { text: t('opt.json.exported', { file: fileName }), ok: true },
            { text: t('hist.json.exportedCount', { n: historyIds.length.toLocaleString() }), ok: true }
        ]);
    }

    // JSONの文字列を検証して、反映できる項目だけを取り出す
    function parseImport(text) {
        if (text.length > MAX_IMPORT_BYTES) return { error: 'opt.json.tooBig' };
        let data;
        try {
            data = JSON.parse(text);
        } catch (e) {
            return { error: 'opt.json.badJson' };
        }
        const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
        if (!isObject(data) || !isObject(data.settings) || !KNOWN_APPS.includes(data.app)) {
            return { error: 'opt.json.notSettings' };
        }
        if (typeof data.schemaVersion !== 'number') return { error: 'opt.json.notSettings' };
        if (data.schemaVersion > SCHEMA_VERSION) return { error: 'opt.json.newer' };

        const s = data.settings;
        const applied = {};
        const skipped = [];

        if (KEYS.template in s) {
            const ok = typeof s[KEYS.template] === 'string' &&
                XFN.validateTemplate(s[KEYS.template], { multiFile: CONFIG.multiFile }).errors.length === 0;
            if (ok) applied[KEYS.template] = s[KEYS.template]; else skipped.push(KEYS.template);
        }
        if (KEYS.saveAs in s) {
            if (typeof s[KEYS.saveAs] === 'boolean') applied[KEYS.saveAs] = s[KEYS.saveAs]; else skipped.push(KEYS.saveAs);
        }
        if (KEYS.timeZone in s) {
            if (XFN.TIME_ZONES.includes(s[KEYS.timeZone])) applied[KEYS.timeZone] = s[KEYS.timeZone]; else skipped.push(KEYS.timeZone);
        }
        if (KEYS.language in s) {
            if (s[KEYS.language] === 'ja' || s[KEYS.language] === 'en') applied[KEYS.language] = s[KEYS.language]; else skipped.push(KEYS.language);
        }
        if (CONFIG.hasQuoted && KEYS.includeQuotedImages in s) {
            if (typeof s[KEYS.includeQuotedImages] === 'boolean') applied[KEYS.includeQuotedImages] = s[KEYS.includeQuotedImages]; else skipped.push(KEYS.includeQuotedImages);
        }
        if (CONFIG.hasSaveTime && KEYS.appendSaveTime in s) {
            if (typeof s[KEYS.appendSaveTime] === 'boolean') applied[KEYS.appendSaveTime] = s[KEYS.appendSaveTime]; else skipped.push(KEYS.appendSaveTime);
        }
        HISTUI.parseSettings(s, applied, skipped);
        const history = HISTUI.parseHistory(data, skipped);
        return { applied, skipped, app: data.app, history };
    }

    async function importJson(file) {
        const messages = [];
        let text = '';
        try {
            text = await file.text();
        } catch (e) {
            showJsonMessages([{ text: t('opt.json.badJson') }]);
            return;
        }
        const result = parseImport(text);
        if (result.error) {
            showJsonMessages([{ text: t(result.error) }]);
            return;
        }
        const { applied, skipped } = result;
        const hasHistory = !!(result.history && result.history.length > 0);
        if (Object.keys(applied).length === 0) {
            if (!hasHistory) messages.push({ text: t('opt.json.nothing') });
        } else {
            if (KEYS.template in applied) input.value = applied[KEYS.template];
            if (KEYS.saveAs in applied) saveAsCheckbox.checked = applied[KEYS.saveAs];
            if (KEYS.timeZone in applied) setTimeZone(applied[KEYS.timeZone]);
            if (quotedCheckbox && KEYS.includeQuotedImages in applied) quotedCheckbox.checked = applied[KEYS.includeQuotedImages];
            if (saveTimeCheckbox && KEYS.appendSaveTime in applied) saveTimeCheckbox.checked = applied[KEYS.appendSaveTime];
            HISTUI.applyImported(applied);
            if (KEYS.language in applied) await I18N.setLanguage(applied[KEYS.language]);   // 言語だけは、すぐに切り替えて保存する
            refresh();
            messages.push({ text: t('opt.json.imported'), ok: true });
        }
        if (result.app !== CONFIG.appId) {
            messages.push({ text: t('opt.json.otherApp', { app: result.app }) });
        }
        // 履歴は、設定とは別に、すぐ今の履歴へ追加する(同じ拡張機能のJSONのときだけ)
        messages.push(...await HISTUI.importHistory(result.history, result.app === CONFIG.appId));
        if (skipped.length > 0) {
            messages.push({ text: t('opt.json.skipped', { items: skipped.map((k) => t(`opt.json.item.${k}`)).join(', ') }) });
        }
        showJsonMessages(messages);
    }

    $('exportJson').addEventListener('click', exportJson);
    $('importJson').addEventListener('click', () => $('importFile').click());
    $('importFile').addEventListener('change', async (event) => {
        const file = event.target.files && event.target.files[0];
        event.target.value = '';   // 同じファイルをもう一度選べるようにする
        if (file) await importJson(file);
    });

    // ---- 起動 ----

    I18N.onChange(() => {
        showJsonMessages([]);
        renderAll();
    });
    I18N.watch();

    (async () => {
        await I18N.load();
        renderAll();
        await load();
    })();
})();
