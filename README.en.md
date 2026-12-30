# Twitter Image Downloader

[日本語](README.md) | English

A Chrome extension that downloads the images attached to X (formerly Twitter) posts in their original resolution. It adds a button to a post's action bar and saves all images of the post with one click.

## Features

- Adds an image download button to the post's action bar (the tooltip reads "Download images", or "画像をダウンロード" in Japanese).
- Saves images at their original size (`name=orig`). If a post has several images, all of them are saved at once.
- Images of quoted posts are not saved by default. "Include quoted-tweet images" switches this on.
- The file name template, the time zone for dates (this device / Japan time), the save dialog and the display language (日本語 / English) can be set on the options page. Settings can also be exported to and imported from JSON.
- Works on `x.com` and `twitter.com`.

## Installation

Load it as an unpacked extension in Chrome. It is not published on the Chrome Web Store.

1. Clone this repository, or download it with "Code" → "Download ZIP" and extract it.
2. Open `chrome://extensions` in Chrome and turn on "Developer mode" (top right).
3. Click "Load unpacked" and select the folder that contains `manifest.json`.
4. If X is already open in a tab, reload it.

Chrome is the intended browser. Operation in other Chromium-based browsers such as Microsoft Edge is not guaranteed.

### Updating

Overwrite the files and reload the extension with the update button on `chrome://extensions`. If it misbehaves after an update, remove the extension once and load it again (the settings are reset, so export them first with "Settings backup (JSON)").

## Usage

1. Open a post on X. On a post with images, a download button appears in the action bar (the row with reply, repost and so on).
2. Press the button to download the post's images. They go to Chrome's usual download folder.
3. Click the toolbar icon to open the popup. You can:
   - Check "Include quoted-tweet images" to also save images attached to a quoted post.
   - Press "Open filename & save settings" to open the options page.

### Order of buttons with the other extensions

This extension can be used together with its sister extensions, [Twitter Video Downloader](https://github.com/nullpolaboratory/tw-x-video-downloader) and [Twitter Tweet Save](https://github.com/nullpolaboratory/tw-x-tweet-save). When they are used together, the buttons are lined up in the order "download images → download video → copy → save → copy link", no matter which extension loads first.

## Settings

Settings are on the options page. Open it with the "Open filename & save settings" button in the popup that appears when you click the toolbar icon (or via "Extension options" in the extension's details on `chrome://extensions`).

- **File name pattern**: Decide the names of saved files with a template.
- **Time zone**: Choose the time zone used for dates and times in file names: "This device's time zone" (default) or "Japan Standard Time (JST, UTC+9)".
- **Save dialog**: Choose whether the "Save as" dialog is shown (default: not shown).
- **Include quoted-tweet images**: Also saves the images attached to a quoted post (can also be switched in the popup).
- **Download history ("done" mark)**: Marks the posts you have downloaded with a blue square check mark. You can set the number of entries to keep (default 10,000, maximum 100,000; 0 turns it off) and whether Shift+click marks / unmarks a post. See "Download history" below.
- **Language**: Choose the display language, "日本語" (default) or "English".
- **Settings backup (JSON)**: Export and import your settings as a JSON file.

Press "Save settings" to apply the settings. Only the language changes immediately and is saved right away when you select it.

### File name pattern

- Write a template in the text box. Each `?name?` is replaced with the actual value when saving.
- Press a button below the box to insert a placeholder at the cursor. Separators such as "_" and "-" can be typed as they are.
- A preview of the resulting file name is shown with sample values.
- The "Presets" buttons fill in the "Current format", "ID-focused" and "Date-focused" templates. "Reset to defaults" restores the template, the save dialog and the time zone (and the save-time line) to their defaults (the language is not changed).

#### Placeholders

| Input | Replaced with |
|---|---|
| `?username?` | Display name (emoji etc. removed) |
| `?account?` | Account name (without the `@`) |
| `?tweetid?` | Post ID (the number after `status/` in the post URL) |
| `?serialnum?` | Two-digit serial number (`01`, `02`…) |
| `?year?` `?month?` `?day?` | Year, month and day of the post |
| `?hour?` `?minute?` `?second?` | Hour, minute and second of the post (24-hour clock) |
| `?dlyear?` `?dlmonth?` `?dlday?` | Year, month and day of the download |
| `?dlhour?` `?dlminute?` `?dlsecond?` | Hour, minute and second of the download (24-hour clock) |

The default template is the following, which gives the same result as the original naming rule.

```
?year??month??day??hour??minute??second?_?username?_?account?_status_?tweetid?_?serialnum?
```

```
Example: 20261211132041_Test Taro_taro_status_1796962823793_01.jpg
```

#### Value rules

- Dates and times follow the "Time zone" setting. Years have 4 digits; months, days, hours, minutes and seconds have 2 digits (zero-padded).
- The post date and time is the post's timestamp. The download date and time is the moment you pressed the button; when one action saves several files, they all share the same time.
- The post time is read from the time shown on the screen. If it cannot be read, it is calculated from the post ID (Snowflake ID); if that is not possible either (for example, IDs of very old posts), the current time is used instead.
- `?username?` has emoji etc. removed, and leading/trailing whitespace and trailing dots trimmed. If nothing is left, the value of `?account?` is used instead.
- `?serialnum?` is a two-digit serial number: `01` for the first image, then `02`, `03`….
- The extension is added automatically (taken from the original image URL, such as `jpg` or `png`). Do not write it in the template.
- For a post that contains a quoted post, the outer (original) post is used for the file name.
- If a file with the same name already exists, Chrome appends a number such as "(1)".

#### Characters that cannot be used

- File names cannot contain `< > : " / \ | ? *` or control characters. Typing them directly into the template is an error and the template cannot be saved. Folder separators are included, so subfolders cannot be specified.
- If such characters appear inside a value (for example in a display name), they are replaced with `_`.

#### Errors and warnings

- **Errors** (the Save button is disabled): an unknown placeholder (e.g. `?minut?`; a similar name is suggested if there is one), a lone `?` (e.g. one `?` missing in `?minute??second?`), characters that cannot be used, or an empty template.
- **Warnings** (you can still save): no `?serialnum?`, so a post with several images gets identical names (Chrome appends "(1)"); no `?tweetid?`, so different posts may get the same name; a placeholder name not enclosed in `?` and written as plain text (such as `minute`); a file name longer than 150 characters.
- If the saved settings are somehow invalid, the file name is built with the default template.

#### File name length (Windows)

On Windows, saving may fail when the whole path including the destination folder exceeds about 260 characters. The options page shows a warning when the preview file name (including the extension) is longer than 150 characters. File names are never shortened automatically.

### Save dialog

You can choose on the options page whether the "Save as" dialog is shown. The default is off. If you turn it on, a post with several images shows the dialog for each image.

> [!IMPORTANT]
> If "Ask where to save each file before downloading" is ON in Chrome's Downloads settings, the dialog appears even when this option is off. An extension cannot override the browser's setting. To save without the dialog, turn that browser setting OFF.
> Conversely, if you turn the dialog on in the extension, it is shown regardless of the browser's setting.

### Download history ("done" mark)

The extension remembers the posts you have downloaded and changes the bottom right of the image download button (green icon) to a blue square check mark. The colors and shapes stay the same (only the badge at the bottom right changes). Even when the mark is shown, pressing the button downloads the post again.

- **When it is recorded**: A post is recorded as soon as the download request is made. So even if you cancel the save dialog (when it is set to appear), the post is marked as done. You can unmark it with the methods below.
- **Number of entries**: Set it on the options page. The default is 10,000 and the maximum is 100,000. **Setting it to 0 turns the history off** (no "done" mark is shown and nothing is recorded). When the limit is exceeded, the oldest entries are removed first. One entry takes about 22 bytes, so 10,000 entries are about 220 KB.
- **How to delete history**:
  1. On the post, **Shift+click the icon**: removes the "done" mark of that single post (Shift+clicking a post that is not marked adds the mark manually).
  2. On the options page, **paste post IDs or URLs and delete** them (separate several with line breaks or spaces).
  3. On the options page, **delete the latest N entries at once** (to undo what you recently downloaded).
  4. On the options page, **delete all** entries.
- **Turning Shift+click on or off**: If it conflicts with the Shift+click behavior of another extension, turn it off on the options page (default: on). When off, Shift+click works like a normal click (download).
- Only the history (the "done" marks) is removed; the files you downloaded are not deleted. Delete operations take effect immediately, without pressing "Save settings".
- The history is stored only in the browser (`chrome.storage.local`) and is never sent anywhere. Each extension has its own history; they are not shared with the others.

### Language

You can choose "日本語" (default) or "English" with the language selector on the options page. The change is applied and saved immediately.

- **Changes**: the options page, the popup, and the tooltips of the buttons added to the page.
- **Does not change**: the extension name and description shown on `chrome://extensions` (they come from `manifest.json`).

### Settings backup (JSON)

"Export settings (JSON)" and "Import settings (JSON)" on the options page let you save your settings to a file and load them later. Removing and reinstalling the extension resets the settings, so exporting first is handy.

- The export contains the file name template, the save dialog, the time zone and the language, and the quoted-tweet images setting. It exports what is in the form (including unsaved changes) and is blocked while the template has errors.
- The history limit, the Shift+click setting and the history itself (a list of post IDs) are exported too. **The more entries the history has, the larger the exported JSON file gets** (about 220 KB for 10,000 entries, 2.2 MB for 100,000). When imported, the history is added to your current history (duplicates are skipped) and applied immediately. Only the history from this extension's own JSON is imported.
- The file name is `x_img_dl_settings_YYYYMMDDHHMMSS.json`, with the export time (following the time zone setting).
- Importing fills in the form. Nothing is applied until you press "Save settings" (only the language switches and is saved immediately).
- You can also import the JSON of the other extensions (Twitter Image Downloader, Twitter Video Downloader, Twitter Tweet Save); only the shared items (template, save dialog, time zone, language) are read.
- If the template has errors, or an item has the wrong format, that item is ignored.
- Example:

```json
{
  "app": "x_img_dl",
  "schemaVersion": 1,
  "exportedAt": "2026-12-11T04:20:41.000Z",
  "settings": {
    "filenameTemplate": "?account?_?tweetid?_?serialnum?",
    "saveAs": false,
    "timeZone": "device",
    "language": "en",
    "includeQuotedImages": false,
    "historyLimit": 10000,
    "historyShiftClick": true
  },
  "history": [
    "1796962823793000003", "1796962823793000002", "1796962823793000001"
  ]
}
```

## Permissions

| Permission | Why it is needed |
|---|---|
| `downloads` | To save the images to the download folder |
| `storage` | To store the settings and the history (file name template, time zone, save dialog, language, quoted-image option) |
| Host (`x.com`, `twitter.com`) | To add the button to posts and read the image URLs |

Settings are stored only in the browser (`chrome.storage.local`). Nothing is sent to any external server.

## Files

| File | Description |
|---|---|
| `manifest.json` | Extension definition |
| `inject.js` | Adds the download button to X pages |
| `sw.js` | Runs the downloads (service worker) |
| `filename.js` | Validates the template, builds file names, and holds the shared time helpers (dual time display, time from the post ID) |
| `history.js` | Shared code for the download history ("done" mark): recording and deleting post IDs and managing the limit |
| `i18n.js` | Display language switching (日本語 / English) |
| `xdom.js` | Shared code that absorbs the differences between X's new and old page structures |
| `options.html / options.js` | Options page |
| `history-options.js` | The history section of the options page (limit, Shift+click setting, deletion, JSON export and import) |
| `popup.html / popup.js / popup.css` | Toolbar popup |
| `icons/` | Icons |

## Notes

- This is an unofficial extension and is not affiliated with X Corp.
- It may stop working when X changes its page structure or network behavior.
- You are responsible for how you use what you save. Respect the copyright of posts and X's Terms of Service.
- The author is not liable for any damage resulting from the use of this extension.

## Changelog

Versions 1.1.0 and 1.2.0 were local test versions and were not released.

### v1.3.3

- Fixed article images not being captured before scrolling through the article.

### v1.3.2

- Fixed the main post not being identified on the individual page of an edited post.

### v1.3.1

- Fixed a case where a link to another post inside the post text could be mistaken for the main post.

### v1.3.0

- Added support for X's new UI by fixing how posts and the action bar are detected.
- Added `xdom.js`, shared code that absorbs the differences between the new and old page structures.

### v1.0.0

- Initial release.

## License

[CC0 1.0 Universal](LICENSE) (public domain)
