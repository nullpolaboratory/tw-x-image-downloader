// ファイル名テンプレートの共通処理。日時の基準(端末のタイムゾーン / 日本時間)も、ここで扱う。
// サービスワーカー(importScripts)とオプションページ(<script>)の両方から使うため、
// グローバルに XFN という名前で公開する。3つの拡張機能に同じ内容のものを同梱する。
(function (global) {
    'use strict';

    // ---- 定数 ----

    // 現行の命名規則と同じ結果になるテンプレート(初期値)
    const DEFAULT_TEMPLATE = '?year??month??day??hour??minute??second?_?username?_?account?_?tweetid?_?serialnum?';
    const DEFAULT_SAVE_AS = false;

    // 日時の基準: 'device' = 端末のタイムゾーン、'jst' = 日本時間(UTC+9)
    const TIME_ZONES = ['device', 'jst'];
    const DEFAULT_TIME_ZONE = 'device';

    // chrome.storage.local に保存するキー(language は i18n.js が読み書きする。includeQuotedImages は x_img_dl だけ、appendSaveTime は x_post_copy_save だけが使う)
    const STORAGE_KEYS = {
        template: 'filenameTemplate',
        saveAs: 'saveAs',
        timeZone: 'timeZone',
        language: 'language',
        includeQuotedImages: 'includeQuotedImages',
        appendSaveTime: 'appendSaveTime'
    };
    const DEFAULT_APPEND_SAVE_TIME = false;

    // ファイル名(拡張子を含む)がこの文字数を超えたら警告する
    const LENGTH_WARN_LIMIT = 150;

    // プレースホルダ一覧。name は ?name? の形でテンプレートに書く。
    // 表示名・説明は i18n.js の辞書(ph.<name>.label / ph.<name>.desc)にある。
    const PLACEHOLDERS = [
        'username', 'account', 'tweetid', 'serialnum'
    ].map((name) => ({ name, group: 'info' }))
        .concat(['year', 'month', 'day', 'hour', 'minute', 'second'].map((name) => ({ name, group: 'post' })))
        .concat(['dlyear', 'dlmonth', 'dlday', 'dlhour', 'dlminute', 'dlsecond'].map((name) => ({ name, group: 'dl' })));

    const PRESETS = [
        { key: 'preset.default', template: DEFAULT_TEMPLATE },
        { key: 'preset.id', template: '?account?_?tweetid?_?serialnum?' },
        { key: 'preset.datetime', template: '?year?-?month?-?day?_?hour?-?minute?-?second?_?account?_?serialnum?' }
    ];

    // ファイル名に使えない文字: Windowsで使えない記号と制御文字(?は含む)
    const INVALID_CHARS_RE = /[<>:"/\\|?*\x00-\x1F]/g;

    // 表示名から除く文字: 絵文字(肌色・国旗・ZWJ・異体字セレクタ・キーキャップの構成要素を含む)と書式制御文字。
    // \p{Emoji} は半角数字・#・* も絵文字扱いするため、表示名の数字が消えてしまう。そのため使わない。
    const EMOJI_LIKE_RE = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u{FE0F}\u{20E3}\p{Cf}]/gu;

    const KNOWN_NAMES = new Set(PLACEHOLDERS.map((p) => p.name));

    // ---- 検証 ----

    function levenshtein(a, b) {
        const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
        for (let j = 1; j <= b.length; j++) dp[0][j] = j;
        for (let i = 1; i <= a.length; i++) {
            for (let j = 1; j <= b.length; j++) {
                dp[i][j] = Math.min(
                    dp[i - 1][j] + 1,
                    dp[i][j - 1] + 1,
                    dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
                );
            }
        }
        return dp[a.length][b.length];
    }

    // 似た名前のプレースホルダを探す(大文字小文字違い、または2文字以内の違い)
    function suggestName(name) {
        const lower = name.toLowerCase();
        let best = null;
        let bestDist = 3;
        for (const known of KNOWN_NAMES) {
            const d = known === lower ? 0 : levenshtein(known, lower);
            if (d < bestDist) {
                best = known;
                bestDist = d;
            }
        }
        return best;
    }

    // テンプレートを「文字列」と「プレースホルダ」に分解する。
    // 解釈できない箇所(未知の名前、単独の ?)は errors に入れる。
    function parseTemplate(template) {
        const tokens = [];
        const errors = [];
        let literal = '';
        const flush = () => {
            if (literal) {
                tokens.push({ type: 'literal', text: literal });
                literal = '';
            }
        };

        let i = 0;
        while (i < template.length) {
            const ch = template[i];
            if (ch === '?') {
                const m = /^\?([A-Za-z0-9_]+)\?/.exec(template.slice(i));
                if (m) {
                    if (KNOWN_NAMES.has(m[1])) {
                        flush();
                        tokens.push({ type: 'placeholder', name: m[1] });
                    } else {
                        const s = suggestName(m[1]);
                        errors.push(s
                            ? { key: 'v.unknownSuggest', params: { token: m[0], suggest: s } }
                            : { key: 'v.unknown', params: { token: m[0] } });
                    }
                    i += m[0].length;
                    continue;
                }
                errors.push({ key: 'v.strayQ', params: { pos: i + 1 } });
                i += 1;
                continue;
            }
            literal += ch;
            i += 1;
        }
        flush();
        return { tokens, errors };
    }

    // テンプレートを検証する。errors があるときは保存できない。warnings は保存できるが注意が必要なもの。
    // options.multiFile: 1回の操作で複数ファイルを保存し得るか(画像・動画は true、テキスト保存は false)
    function validateTemplate(template, options) {
        const multiFile = !(options && options.multiFile === false);
        const errors = [];
        const warnings = [];

        if (typeof template !== 'string' || template.trim() === '') {
            return { errors: [{ key: 'v.empty' }], warnings: [], tokens: [] };
        }

        const parsed = parseTemplate(template);
        errors.push(...parsed.errors);

        // 直接入力された文字のうち、ファイル名に使えないもの(「?」は parseTemplate が報告済み)
        const badChars = new Set();
        let hasControl = false;
        for (const t of parsed.tokens) {
            if (t.type !== 'literal') continue;
            for (const ch of t.text) {
                if (/[\x00-\x1F]/.test(ch)) hasControl = true;
                else if (/[<>:"/\\|*]/.test(ch)) badChars.add(ch);
            }
        }
        if (badChars.size > 0) {
            errors.push({ key: 'v.badChars', params: { chars: [...badChars].join(' ') } });
        }
        if (hasControl) {
            errors.push({ key: 'v.badControl' });
        }
        if (badChars.has('/') || badChars.has('\\')) {
            errors.push({ key: 'v.badFolder' });
        }

        const names = new Set(parsed.tokens.filter((t) => t.type === 'placeholder').map((t) => t.name));

        if (multiFile && !names.has('serialnum')) {
            warnings.push({ key: 'v.noSerial' });
        }
        if (!names.has('tweetid')) {
            warnings.push({ key: 'v.noTweetId' });
        }

        // ?…? で囲まれていないプレースホルダ名(例: ?hour?minute?second? の minute)
        const looseNames = new Set();
        for (const t of parsed.tokens) {
            if (t.type !== 'literal') continue;
            for (const word of t.text.match(/[A-Za-z]+/g) || []) {
                if (KNOWN_NAMES.has(word)) looseNames.add(word);
            }
        }
        for (const word of looseNames) {
            warnings.push({ key: 'v.loose', params: { word } });
        }

        return { errors, warnings, tokens: parsed.tokens };
    }

    // ファイル名(拡張子を含む)が長すぎる場合の警告({key, params})。問題なければ null。
    function lengthWarning(filename) {
        const len = [...filename].length;
        if (len <= LENGTH_WARN_LIMIT) return null;
        return { key: 'v.long', params: { len, limit: LENGTH_WARN_LIMIT } };
    }

    // ---- 値の組み立て ----

    // 指定した基準(端末のタイムゾーン または 日本時間)の年月日時分秒を文字列で返す。
    // 不正な値のときは現在時刻で代用する。
    function zonedParts(timestamp, timeZone) {
        let date = new Date(timestamp);
        if (isNaN(date.getTime())) {
            console.warn('Invalid timestamp, falling back to current time:', timestamp);
            date = new Date();
        }
        const p2 = (n) => String(n).padStart(2, '0');
        if (timeZone === 'jst') {
            // JST は UTC+9。9時間進めた時刻を、UTC として読み取る
            const j = new Date(date.getTime() + 9 * 60 * 60 * 1000);
            return {
                year: String(j.getUTCFullYear()),
                month: p2(j.getUTCMonth() + 1),
                day: p2(j.getUTCDate()),
                hour: p2(j.getUTCHours()),
                minute: p2(j.getUTCMinutes()),
                second: p2(j.getUTCSeconds())
            };
        }
        // 端末のタイムゾーン(夏時間などもブラウザが考慮する)
        return {
            year: String(date.getFullYear()),
            month: p2(date.getMonth() + 1),
            day: p2(date.getDate()),
            hour: p2(date.getHours()),
            minute: p2(date.getMinutes()),
            second: p2(date.getSeconds())
        };
    }

    // YYYYMMDDHHMMSS 形式(設定JSONのファイル名などに使う)
    function formatStamp(timestamp, timeZone) {
        const p = zonedParts(timestamp, timeZone);
        return `${p.year}${p.month}${p.day}${p.hour}${p.minute}${p.second}`;
    }

    // 絵文字を除き、前後の空白と末尾のドットを取り除く。
    function cleanDisplayName(name) {
        return String(name || '')
            .replace(EMOJI_LIKE_RE, '')
            .trim()
            .replace(/[.\s]+$/, '');
    }

    function replaceInvalidChars(text) {
        return text.replace(INVALID_CHARS_RE, '_');
    }

    // ctx: { displayName, account, tweetId, postTimestamp, downloadTimestamp, serial }
    function buildValues(ctx, timeZone) {
        const account = String(ctx.account || '').replace(/^@/, '');
        const post = zonedParts(ctx.postTimestamp, timeZone);
        const dl = zonedParts(ctx.downloadTimestamp, timeZone);
        // 表示名が空(絵文字だけだった場合など)になったらアカウント名で代用する
        const username = cleanDisplayName(ctx.displayName) || account;
        const serial = String(ctx.serial == null ? 1 : ctx.serial).padStart(2, '0');

        return {
            username: replaceInvalidChars(username),
            account: replaceInvalidChars(account),
            tweetid: replaceInvalidChars(String(ctx.tweetId == null ? '' : ctx.tweetId)),
            serialnum: serial,
            year: post.year,
            month: post.month,
            day: post.day,
            hour: post.hour,
            minute: post.minute,
            second: post.second,
            dlyear: dl.year,
            dlmonth: dl.month,
            dlday: dl.day,
            dlhour: dl.hour,
            dlminute: dl.minute,
            dlsecond: dl.second
        };
    }

    // 検証済みテンプレートに値を当てはめて、拡張子なしのファイル名を作る。
    function renderBody(template, ctx, timeZone) {
        const values = buildValues(ctx, timeZone);
        const parsed = parseTemplate(template);
        const body = parsed.tokens
            .map((t) => (t.type === 'literal' ? t.text : values[t.name]))
            .join('');
        return replaceInvalidChars(body);
    }

    // 保存に使うファイル名(拡張子つき)を作る。
    // テンプレートにエラーがある、または結果が空になる場合は、現行形式で作る。
    // options: { multiFile, timeZone }
    function generateFilename(template, ctx, ext, options) {
        const timeZone = options && TIME_ZONES.includes(options.timeZone) ? options.timeZone : DEFAULT_TIME_ZONE;
        let body = '';
        if (validateTemplate(template, options).errors.length === 0) {
            body = renderBody(template, ctx, timeZone);
        }
        if (body.trim() === '') {
            body = renderBody(DEFAULT_TEMPLATE, ctx, timeZone);
        }
        const safeExt = String(ext || '').replace(/[^a-zA-Z0-9]/g, '');
        return safeExt ? `${body}.${safeExt}` : body;
    }

    // ---- 日時の表示(保存・コピーするテキスト用) ----

    // 「端末のタイムゾーンの時刻 (UTC+09:00) / UTCの時刻 (UTC)」の形にする。例:
    //   2026-12-11 13:20:41 (UTC+09:00) / 2026-12-11 04:20:41 (UTC)
    // 端末の時刻は、ファイル名の「時刻の基準」の設定とは関係なく、常に端末のタイムゾーンで表示する。
    function formatDeviceAndUtc(timestamp) {
        let date = new Date(timestamp);
        if (isNaN(date.getTime())) date = new Date();
        const p2 = (n) => String(n).padStart(2, '0');
        const minutesEast = -date.getTimezoneOffset();   // UTC より進んでいる分(日本なら +540)
        const sign = minutesEast >= 0 ? '+' : '-';
        const abs = Math.abs(minutesEast);
        const offset = `UTC${sign}${p2(Math.floor(abs / 60))}:${p2(abs % 60)}`;
        const local = `${date.getFullYear()}-${p2(date.getMonth() + 1)}-${p2(date.getDate())} ` +
            `${p2(date.getHours())}:${p2(date.getMinutes())}:${p2(date.getSeconds())}`;
        const utc = `${date.getUTCFullYear()}-${p2(date.getUTCMonth() + 1)}-${p2(date.getUTCDate())} ` +
            `${p2(date.getUTCHours())}:${p2(date.getUTCMinutes())}:${p2(date.getUTCSeconds())}`;
        return `${local} (${offset}) / ${utc} (UTC)`;
    }

    // 投稿ID(Snowflake ID)から、投稿時刻(Unixミリ秒・UTC)を求める。
    // 画面から投稿時刻を取れなかったときの代わりに使う。求められなければ null。
    //   ミリ秒 = (ID を右に22ビットシフト) + 1288834974657(Xの基準時刻 2010-11-04 01:42:54.657 UTC)
    // ID は Number では精度が足りないので BigInt で計算する。
    function timestampFromTweetId(tweetId) {
        try {
            const text = String(tweetId == null ? '' : tweetId);
            if (!/^\d{1,20}$/.test(text)) return null;
            const id = BigInt(text);
            // Snowflake 導入前(2010年11月より前)の ID には、時刻が含まれていない
            if (id < 29700859247n) return null;
            const ms = Number((id >> 22n) + 1288834974657n);
            // 未来の日時になる(IDとして不自然な)場合は使わない
            if (!Number.isFinite(ms) || ms > Date.now() + 24 * 60 * 60 * 1000) return null;
            return ms;
        } catch (e) {
            return null;
        }
    }

    // ---- 設定の読み込み ----

    // 保存済みの設定を読む。テンプレートが不正なら現行形式に戻す。
    async function loadSettings(options) {
        let stored = {};
        try {
            stored = await chrome.storage.local.get([STORAGE_KEYS.template, STORAGE_KEYS.saveAs, STORAGE_KEYS.timeZone, STORAGE_KEYS.appendSaveTime]);
        } catch (e) {
            console.warn('Failed to read settings, using defaults:', e);
        }

        let template = typeof stored[STORAGE_KEYS.template] === 'string'
            ? stored[STORAGE_KEYS.template]
            : DEFAULT_TEMPLATE;
        if (validateTemplate(template, options).errors.length > 0) {
            console.warn('Saved filename template is invalid, using default:', template);
            template = DEFAULT_TEMPLATE;
        }

        const saveAs = typeof stored[STORAGE_KEYS.saveAs] === 'boolean'
            ? stored[STORAGE_KEYS.saveAs]
            : DEFAULT_SAVE_AS;

        const timeZone = TIME_ZONES.includes(stored[STORAGE_KEYS.timeZone])
            ? stored[STORAGE_KEYS.timeZone]
            : DEFAULT_TIME_ZONE;

        const appendSaveTime = typeof stored[STORAGE_KEYS.appendSaveTime] === 'boolean'
            ? stored[STORAGE_KEYS.appendSaveTime]
            : DEFAULT_APPEND_SAVE_TIME;

        return { template, saveAs, timeZone, appendSaveTime };
    }

    global.XFN = {
        DEFAULT_TEMPLATE,
        DEFAULT_SAVE_AS,
        TIME_ZONES,
        DEFAULT_TIME_ZONE,
        DEFAULT_APPEND_SAVE_TIME,
        STORAGE_KEYS,
        LENGTH_WARN_LIMIT,
        PLACEHOLDERS,
        PRESETS,
        validateTemplate,
        lengthWarning,
        zonedParts,
        formatStamp,
        formatDeviceAndUtc,
        timestampFromTweetId,
        generateFilename,
        loadSettings
    };
})(typeof self !== 'undefined' ? self : this);
