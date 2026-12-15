// 表示言語(日本語 / English)の切り替え。3つの拡張機能に同じ内容のものを同梱する。
// chrome.i18n はブラウザの言語に自動で従うだけで、拡張機能の側から切り替えられないため、
// 独自の辞書を持ち、設定(chrome.storage.local の language)で切り替える。デフォルトは日本語。
// 拡張機能ごとの文言は、各ファイルで I18N.extend({ ja: {...}, en: {...} }) して追加する。
(function (global) {
    'use strict';

    const LANG_KEY = 'language';
    const DEFAULT_LANG = 'ja';

    const dict = { ja: {}, en: {} };
    let lang = DEFAULT_LANG;
    const listeners = [];

    function extend(strings) {
        for (const l of ['ja', 'en']) {
            Object.assign(dict[l], (strings && strings[l]) || {});
        }
    }

    function normalize(value) {
        return value === 'en' ? 'en' : 'ja';
    }

    // {name} の形の部分を params の値で置き換える
    function t(key, params) {
        let s = dict[lang][key];
        if (s === undefined) s = dict.ja[key];
        if (s === undefined) return key;
        if (params) {
            s = s.replace(/\{(\w+)\}/g, (m, name) => (name in params ? String(params[name]) : m));
        }
        return s;
    }

    // 現在の言語に関係なく、指定した言語で取り出す(2言語を同時に載せる仕様表で使う)
    function tIn(language, key, params) {
        const saved = lang;
        lang = normalize(language);
        const s = t(key, params);
        lang = saved;
        return s;
    }

    function getLanguage() {
        return lang;
    }

    function setLanguageLocal(value) {
        const next = normalize(value);
        if (next === lang) return;
        lang = next;
        listeners.forEach((cb) => {
            try { cb(lang); } catch (e) { console.error(e); }
        });
    }

    // 保存済みの言語を読む(読めなければ日本語)
    async function load() {
        try {
            const stored = await chrome.storage.local.get([LANG_KEY]);
            lang = normalize(stored[LANG_KEY]);
        } catch (e) {
            console.warn('Failed to read language setting:', e);
        }
        return lang;
    }

    // 言語を切り替えて保存する(オプションページ用)
    async function setLanguage(value) {
        setLanguageLocal(value);
        try {
            await chrome.storage.local.set({ [LANG_KEY]: lang });
        } catch (e) {
            console.error('Failed to save language setting:', e);
        }
    }

    // 言語が変わったときに呼ばれる関数を登録する
    function onChange(cb) {
        listeners.push(cb);
    }

    // 他のタブ・ページで言語が変更されたときに追従する
    function watch() {
        try {
            chrome.storage.onChanged.addListener((changes, area) => {
                if (area === 'local' && changes[LANG_KEY]) {
                    setLanguageLocal(changes[LANG_KEY].newValue);
                }
            });
        } catch (e) {
            console.warn('Cannot watch language changes:', e);
        }
    }

    // data-i18n(文字)、data-i18n-html(自前の辞書の HTML)、data-i18n-title(ツールチップ)を反映する
    function applyDom(root) {
        const scope = root || document;
        scope.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
        scope.querySelectorAll('[data-i18n-html]').forEach((el) => { el.innerHTML = t(el.dataset.i18nHtml); });
        scope.querySelectorAll('[data-i18n-title]').forEach((el) => { el.title = t(el.dataset.i18nTitle); });
        if (scope === document) {
            document.documentElement.lang = lang;
            document.documentElement.dataset.lang = lang;
        }
    }

    // ---- 共通の文言 ----

    // プレースホルダの名前・説明(年月日などは単位の表から組み立てる)
    const units = {
        year:   { ja: '年', en: 'year',   digits: 4 },
        month:  { ja: '月', en: 'month',  digits: 2 },
        day:    { ja: '日', en: 'day',    digits: 2 },
        hour:   { ja: '時', en: 'hour',   digits: 2, h24: true },
        minute: { ja: '分', en: 'minute', digits: 2 },
        second: { ja: '秒', en: 'second', digits: 2 }
    };
    const phJa = {};
    const phEn = {};
    for (const unit of Object.keys(units)) {
        const u = units[unit];
        const h24ja = u.h24 ? '・24時間表記' : '';
        const h24en = u.h24 ? ', 24-hour' : '';
        phJa[`ph.${unit}.label`] = `投稿:${u.ja}`;
        phEn[`ph.${unit}.label`] = `Post: ${u.en}`;
        phJa[`ph.${unit}.desc`] = `投稿タイムスタンプの${u.ja}(${u.digits}桁${h24ja})`;
        phEn[`ph.${unit}.desc`] = `${u.en[0].toUpperCase()}${u.en.slice(1)} of the post timestamp (${u.digits} digits${h24en})`;
        phJa[`ph.dl${unit}.label`] = `DL:${u.ja}`;
        phEn[`ph.dl${unit}.label`] = `DL: ${u.en}`;
        phJa[`ph.dl${unit}.desc`] = `ダウンロード時刻の${u.ja}(${u.digits}桁${h24ja})`;
        phEn[`ph.dl${unit}.desc`] = `${u.en[0].toUpperCase()}${u.en.slice(1)} of the download time (${u.digits} digits${h24en})`;
    }

    extend({
        ja: Object.assign(phJa, {
            'ph.username.label': '表示名',
            'ph.username.desc': '表示されている名前(絵文字などは除去)',
            'ph.account.label': 'アカウント',
            'ph.account.desc': '@の付いているアカウント名(@は付かない)',
            'ph.tweetid.label': 'ツイートID',
            'ph.tweetid.desc': '投稿URLの status/ の後ろの数字',
            'ph.serialnum.label': '連番',
            'ph.serialnum.desc': '複数の画像・動画に付ける2桁の連番(01, 02…)',

            'preset.default': '現行形式',
            'preset.id': 'ID重視',
            'preset.datetime': '日時重視',

            // 検証メッセージ
            'v.empty': 'テンプレートが空です。',
            'v.unknownSuggest': '「{token}」は使えないプレースホルダです。「?{suggest}?」のことではありませんか?',
            'v.unknown': '「{token}」は使えないプレースホルダです。下のボタンから入力してください。',
            'v.strayQ': '{pos}文字目の「?」が単独で残っています。「?」はファイル名に使えません。?名前? の形になっているか(片方の「?」が抜けていないか)確認してください。',
            'v.badChars': 'ファイル名に使えない文字が入力されています: {chars}',
            'v.badControl': 'ファイル名に使えない制御文字が入力されています。',
            'v.badFolder': 'フォルダ区切り(/ と \\)は使えません。サブフォルダの指定はできません。',
            'v.noSerial': '連番(?serialnum?)が含まれていません。複数枚の投稿を保存すると同じ名前になり、Chromeが末尾に「(1)」のような番号を付けて保存します。',
            'v.noTweetId': 'ツイートID(?tweetid?)が含まれていません。別の投稿でも同じ名前になる可能性があります。',
            'v.loose': '「{word}」が ? で囲まれずに文字としてそのまま入っています。プレースホルダのつもりなら「?{word}?」と入力してください。',
            'v.long': 'ファイル名が {len} 文字あります({limit}文字超)。Windowsでは、保存先フォルダを含むパス全体が約260文字を超えると保存に失敗することがあります。',

            // オプションページ
            'opt.title': '{name} 設定',
            'opt.errorLabel': 'エラー:',
            'opt.warnLabel': '警告:',
            'opt.pattern.heading': 'ファイル名パターン',
            'opt.pattern.lead': '下の入力欄にテンプレートを書きます。<code>?名前?</code> の部分が、保存時に実際の値へ置き換わります。ボタンを押すと、入力欄のカーソル位置にプレースホルダが入ります。区切りの「_」や「-」などは、そのまま入力できます。',
            'opt.group.info': '投稿の情報',
            'opt.group.post': '投稿日時',
            'opt.group.dl': 'ダウンロード日時',
            'opt.presets': 'プリセット:',
            'opt.reset': '初期状態に戻す',
            'opt.preview': 'プレビュー(サンプルの値で表示)',
            'opt.previewError': '(エラーがあるためプレビューできません)',
            'opt.previewLength': '{n} 文字(拡張子を含む)',
            'opt.tz.heading': '時刻の基準',
            'opt.tz.device': '端末のタイムゾーン',
            'opt.tz.jst': '日本時間(JST、UTC+9)',
            'opt.tz.note': 'ファイル名の日時(投稿・ダウンロード)と、設定JSONのファイル名に使います。「設定を保存」で確定します。',
            'opt.dialog.heading': '保存ダイアログ',
            'opt.dialog.label': '保存のたびに「名前を付けて保存」ダイアログを表示する',
            'opt.dialog.notice': '<strong>ブラウザ側の設定が優先されます。</strong>Chromeの設定「ダウンロード」にある「ダウンロード前に各ファイルの保存場所を確認する」がONの場合は、ここで「表示しない」にしていても、保存ダイアログが表示されます。拡張機能からブラウザの設定を上書きすることはできません。ダイアログを出さずに保存したいときは、ブラウザ側の設定をOFFにしてください。',
            'opt.lang.heading': '言語 / Language',
            'opt.lang.note': '選ぶとすぐに切り替わり、保存されます。(<code>chrome://extensions</code> の一覧に出る拡張機能の名前と説明は切り替わりません。)',
            'opt.quoted.label': '引用ツイート画像も含む',
            'opt.save': '設定を保存',
            'opt.saved': '設定を保存しました',
            'opt.saveFailed': '設定を保存できませんでした: {error}',
            'opt.json.heading': '設定のバックアップ(JSON)',
            'opt.json.lead': '設定をJSONファイルに出力して保存し、あとから読み込めます。拡張機能を削除して入れ直すと設定は初期化されるので、その前に出力しておくと便利です。',
            'opt.json.export': '設定をJSONで出力',
            'opt.json.import': '設定をJSONから読み込み',
            'opt.json.exportNote': '入力欄に表示されている内容(未保存の変更を含む)を出力します。',
            'opt.json.exported': '{file} を出力しました。',
            'opt.json.exportBlocked': 'テンプレートにエラーがあるため、出力できません。',
            'opt.json.imported': '読み込みました。内容を確認して、「設定を保存」を押すと確定します。',
            'opt.json.otherApp': '別の拡張機能({app})の設定ファイルです。共通の項目だけを読み込みました。',
            'opt.json.skipped': '次の項目は読み込めなかったため、無視しました: {items}',
            'opt.json.nothing': '読み込める項目がありませんでした。',
            'opt.json.badJson': 'JSONファイルとして読み込めませんでした。',
            'opt.json.notSettings': 'この拡張機能の設定ファイルではありません。',
            'opt.json.newer': 'より新しいバージョンで出力された設定ファイルのため、読み込めません。',
            'opt.json.tooBig': 'ファイルが大きすぎるため、読み込めません。',
            'opt.json.item.filenameTemplate': 'ファイル名テンプレート',
            'opt.json.item.saveAs': '保存ダイアログ',
            'opt.json.item.timeZone': '時刻の基準',
            'opt.json.item.language': '言語',
            'opt.json.item.includeQuotedImages': '引用ツイート画像',
            'opt.json.item.appendSaveTime': '保存時刻の追記',
            'opt.spec.heading': '仕様・注意事項',

            'popup.open': 'ファイル名・保存の設定を開く'
        }),
        en: Object.assign(phEn, {
            'ph.username.label': 'Display name',
            'ph.username.desc': 'The displayed name (emoji etc. removed)',
            'ph.account.label': 'Account',
            'ph.account.desc': 'The account name shown with @ (without the @)',
            'ph.tweetid.label': 'Post ID',
            'ph.tweetid.desc': 'The number after status/ in the post URL',
            'ph.serialnum.label': 'Serial no.',
            'ph.serialnum.desc': 'Two-digit serial number for multiple files (01, 02…)',

            'preset.default': 'Current format',
            'preset.id': 'ID-focused',
            'preset.datetime': 'Date-focused',

            'v.empty': 'The template is empty.',
            'v.unknownSuggest': '"{token}" is not a valid placeholder. Did you mean "?{suggest}?"?',
            'v.unknown': '"{token}" is not a valid placeholder. Use the buttons below to insert one.',
            'v.strayQ': 'A lone "?" remains at character {pos}. "?" cannot be used in file names. Check that every placeholder has the form ?name? (a "?" may be missing on one side).',
            'v.badChars': 'These characters cannot be used in file names: {chars}',
            'v.badControl': 'Control characters cannot be used in file names.',
            'v.badFolder': 'Folder separators (/ and \\) cannot be used. Subfolders are not supported.',
            'v.noSerial': 'The serial number (?serialnum?) is not included. Saving a post with several files produces identical names, and Chrome appends a number like "(1)".',
            'v.noTweetId': 'The post ID (?tweetid?) is not included. Different posts may end up with the same name.',
            'v.loose': '"{word}" appears as plain text, not enclosed in ?. If you meant a placeholder, type "?{word}?".',
            'v.long': 'The file name is {len} characters long (over {limit}). On Windows, saving may fail when the whole path including the folder exceeds about 260 characters.',

            'opt.title': '{name} Settings',
            'opt.errorLabel': 'Error:',
            'opt.warnLabel': 'Warning:',
            'opt.pattern.heading': 'File name pattern',
            'opt.pattern.lead': 'Write a template in the box below. Each <code>?name?</code> is replaced with the actual value when saving. Press a button to insert a placeholder at the cursor. Separators such as "_" and "-" can be typed as they are.',
            'opt.group.info': 'Post info',
            'opt.group.post': 'Post date & time',
            'opt.group.dl': 'Download date & time',
            'opt.presets': 'Presets:',
            'opt.reset': 'Reset to defaults',
            'opt.preview': 'Preview (with sample values)',
            'opt.previewError': '(Cannot preview because of errors)',
            'opt.previewLength': '{n} characters (including the extension)',
            'opt.tz.heading': 'Time zone',
            'opt.tz.device': "This device's time zone",
            'opt.tz.jst': 'Japan Standard Time (JST, UTC+9)',
            'opt.tz.note': 'Used for the dates and times in file names (post and download) and in the settings JSON file name. Applied when you press "Save settings".',
            'opt.dialog.heading': 'Save dialog',
            'opt.dialog.label': 'Show the "Save as" dialog every time',
            'opt.dialog.notice': '<strong>The browser\'s own setting takes priority.</strong> If "Ask where to save each file before downloading" is ON in Chrome\'s Downloads settings, the dialog appears even when this option is off. An extension cannot override the browser\'s setting. To save without the dialog, turn that browser setting OFF.',
            'opt.lang.heading': '言語 / Language',
            'opt.lang.note': 'Changes immediately and is saved right away. (The extension name and description shown in <code>chrome://extensions</code> do not change.)',
            'opt.quoted.label': 'Include quoted-tweet images',
            'opt.save': 'Save settings',
            'opt.saved': 'Settings saved',
            'opt.saveFailed': 'Could not save the settings: {error}',
            'opt.json.heading': 'Settings backup (JSON)',
            'opt.json.lead': 'Export your settings to a JSON file and import them later. Removing and reinstalling the extension resets the settings, so exporting first is handy.',
            'opt.json.export': 'Export settings (JSON)',
            'opt.json.import': 'Import settings (JSON)',
            'opt.json.exportNote': 'Exports what is shown in the form (including unsaved changes).',
            'opt.json.exported': 'Exported {file}.',
            'opt.json.exportBlocked': 'Cannot export because the template has errors.',
            'opt.json.imported': 'Imported. Check the values and press "Save settings" to apply them.',
            'opt.json.otherApp': 'This is a settings file from another extension ({app}). Only the shared items were imported.',
            'opt.json.skipped': 'These items could not be imported and were ignored: {items}',
            'opt.json.nothing': 'There was nothing to import.',
            'opt.json.badJson': 'The file could not be read as JSON.',
            'opt.json.notSettings': 'This is not a settings file of this extension.',
            'opt.json.newer': 'This settings file was exported by a newer version and cannot be imported.',
            'opt.json.tooBig': 'The file is too large to import.',
            'opt.json.item.filenameTemplate': 'File name template',
            'opt.json.item.saveAs': 'Save dialog',
            'opt.json.item.timeZone': 'Time zone',
            'opt.json.item.language': 'Language',
            'opt.json.item.includeQuotedImages': 'Quoted-tweet images',
            'opt.json.item.appendSaveTime': 'Save time line',
            'opt.spec.heading': 'Specifications and notes',

            'popup.open': 'Open filename & save settings'
        })
    });

    global.I18N = { extend, t, tIn, getLanguage, load, setLanguage, onChange, watch, applyDom, normalize, LANG_KEY, DEFAULT_LANG };
})(typeof self !== 'undefined' ? self : this);
