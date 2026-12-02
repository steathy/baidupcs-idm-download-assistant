# 网盘直链下载助手IDM修复版

An unofficial fork of [网盘直链下载助手](https://www.youxiaohou.com/) (PanLinker) v6.2.7 that makes its
**API下载** mode on Baidu Netdisk hand downloads to **Internet Download Manager (IDM)** again.
It also sends Baidu downloads to aria2-compatible servers without the separate 网盘助手 extension.
With the custom MDM server changes described below, it can refresh an unfinished download's address and
resume its saved progress.

## Install

**Install link: <https://tinyurl.com/baidupcs-idm-fix>**

Backup (direct GitHub link):
<https://github.com/steathy/baidupcs-idm-download-assistant/raw/refs/heads/main/panlinker-idm.user.js>

1. In Tampermonkey, disable or remove the original 网盘直链下载助手. Two copies would both add a "下载助手"
   button and both handle clicks.
2. Open the install link above. Tampermonkey shows its install page; click **Install**.
3. Reload `pan.baidu.com`. Tampermonkey treats this as a new script, so it starts with empty settings and
   re-authorises with Baidu on first use. There is no activation-code prompt.
4. Select a file → **下载助手 → API下载** → click the file's link. IDM takes the download over.

IDM has to be set up as follows:

- IDM is running.
- **Options → General → Use advanced browser integration** is enabled (used for everything except video/audio).
- The **IDM Integration Module** extension is enabled in the browser (used for video/audio, and for any file
  the advanced integration does not take).
- The file's extension is listed in **Options → File types**. IDM ignores types that are not listed.

Tested in November 2026 with Chrome 157, Tampermonkey 5.5.0, IDM 6.43 build 15 and IDM Integration Module 6.43.18.

## Configuration

### Interface language

Open **下载助手 → 助手设置 → 界面语言 / Language** and choose **简体中文** or **English**. Close settings to
reload the page and apply the selection. Chinese is the default, including the RPC download and resume
dialogs. The preference is saved with the script's settings and shared across supported sites.

The switch translates assistant-owned menus, settings, download dialog controls, status messages and the
resume choice. File names, links, commands, RPC data, server-provided error messages and the cloud-drive
website itself are not translated. Existing RPC settings are preserved when changing language.

### IDM hand-off

One constant near the top of the script:

```js
const IDM_HANDOFF = 'auto';   // 'auto' | 'http' | 'browser'
```

- `auto` (default): video/audio → `browser`, everything else → `http`.
- `http`: always the plain-HTTP route first; a file IDM does not take that way goes the `browser` route.
  Never works for video/audio.
- `browser`: always a normal HTTPS browser download. Keeps everything encrypted and needs only IDM's browser
  extension.

The two routes are explained under [What this fork changes](#what-this-fork-changes).

## Send to aria2 / Mister Download Manager (RPC下载)

**RPC下载** pushes Baidu files to any program that speaks aria2's JSON-RPC: aria2 itself, Motrix, or
[Mister Download Manager](https://github.com/anefzaoui/misterdownloadmanager) (MDM) running on a server or NAS,
which then downloads them there.

1. Turn on the program's RPC. MDM needs a build containing its aria2 RPC support; the official v0.5.2 release
   does not include it. Tested with upstream commit
   [`ee96b2b373a7`](https://github.com/anefzaoui/misterdownloadmanager/commit/ee96b2b373a790947de998d05074f6457c72d381).
   For MDM in Docker: `MDM_ARIA2=on`, `MDM_ARIA2_NETWORK=on`, a secret of at least 16 characters without
   whitespace in `MDM_ARIA2_SECRET`, and port 6800 published (MDM's `docs/aria2-rpc.md`).
2. Select files → **下载助手 → RPC下载 → 设置 RPC 参数**:
   - RPC主机 `http://<server address>`, RPC端口 `6800`, RPC路径 `/jsonrpc`, RPC密钥 the secret.
   - 保存路径: a folder **on the server**, for example `/downloads/baidu` for MDM in Docker (it must be inside
     MDM's downloads folder), or empty to let the program choose.
3. Closing settings reloads the page. Select your files again and reopen **下载助手 → RPC下载**, then click
   **推送到 RPC 下载器** on a file, or **发送全部链接**.

What is sent: the file's download link, which carries your Baidu access token, the file name, and the
`User-Agent: pan.baidu.com` header the link needs. Your Baidu login cookie (BDUSS) is not sent, and the
author's 网盘助手 extension is not needed. The program keeps the link, and so the token, in its download list:
send only to a program you control on your own network. The RPC settings are shared by every site the script
supports.

If a send fails, the button shows the program's answer, for example `发送失败：Unauthorized` (wrong RPC密钥)
or `发送失败：dir: a folder's whole path` (保存路径 is not an absolute path on the server).

Once **every link has been sent successfully**, clicking outside the RPC dialog closes it. Unsent links,
pending requests, failures, or an open resume choice keep it open so you can finish or retry. The close
button remains available. This waits for the downloader to accept the tasks, not for file transfers to finish.

### Resume an unfinished download with a fresh link

**This v1.2.0 feature requires changes to both the userscript and MDM. Updating the script alone does not
add address refresh to a stock MDM server.** Basic RPC sending works with the upstream build linked above;
refresh/resume requires a custom server build providing both `mdm.findResumable` and `mdm.refreshUri`.

| Component | Responsibility |
|---|---|
| This userscript | Passes the filename and raw byte size, detects the server's supported methods, and presents the Resume / Start new choice. |
| Patched MDM server | Finds an eligible stopped task, rechecks it before changing anything, updates its URL and saved resume state, and starts that same task with its partial data. |

The MDM source changes are maintained as a separate server patch, `patches/0001-rpc-refresh-resume.patch`,
in the server's build repository. They are not included in this userscript repository and are not standard
aria2 methods. The custom Docker image must be rebuilt with that patch; the userscript does not install it.

To refresh a link:

1. Keep the unfinished task and its partial files in MDM. If it is still running, pause it first.
2. Return to Baidu, select the same file, reopen **下载助手 → RPC下载**, and push it again to obtain and send a
   fresh address.
3. If its exact filename and known byte size match an unfinished **paused or failed** file download, choose
   **Resume** to update that task's address, or **Start new** to create a separate task.

The choice dialog follows the selected language (Chinese by default) and has equal-sized buttons:
**继续下载 / Resume** and **新建下载 / Start new**. **Resume is the default**, automatically
accepted after **60 seconds**. A thin bar at the bottom shrinks from right to left and changes from blue
to red, with the remaining seconds in the bottom-right corner. Resume keeps the existing task and its
downloaded data; MDM still checks the file's validators and overlapping bytes before continuing.

Active and completed downloads are not matched. If several stopped tasks match, MDM offers the one with
the most downloaded bytes (the newest task breaks a tie). Closing the download window cancels the pending
choice and remaining queued sends. **发送全部链接** handles files one at a time so dialogs do not overlap.
This serializes sending and decisions, not the downloads themselves; accepted tasks may download concurrently.

The script discovers support through `system.listMethods`. Ordinary aria2, Motrix and MDM builds without
both extensions continue to receive new tasks as before. An unknown file size also follows the normal
new-task path. Refresh errors are shown without silently creating a duplicate.

This is a user-triggered refresh: the script does not periodically renew Baidu links or guarantee that
network errors are fixed. Filename and size matching is not a cryptographic file-identity check.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| RPC下载 button says `发送失败：Unauthorized` | The RPC密钥 in 设置 RPC 参数 does not match the program's secret. |
| RPC下载 button says `发送失败：网络错误` | Wrong RPC主机/端口, the program is not running, or its RPC does not answer the network (MDM: `MDM_ARIA2_NETWORK=on` and port 6800 published). |
| RPC下载 says `发送成功`, but the file later fails | Send success means the download program accepted the task. Check that program's task status and error; resume or retry the failed download there. |
| Sending the same file shows no Resume dialog | The server needs both custom MDM refresh methods, and a stopped unfinished task must have the exact filename and known byte size. Active/completed tasks are not candidates. |
| Row says "后台请求未被 IDM 接管，已改为浏览器下载…" | IDM's advanced integration did not take that file. It skips one now and then, and always does if it is off or the file type is not in IDM's **File types** list. The file went to IDM's browser extension instead. |
| A file keeps downloading in the browser (Chrome's download bar) | IDM's browser extension is disabled or not connected to IDM, or the type is not in IDM's **File types** list. |
| Row shows "未能获取可被 IDM 接管的直链，使用自带浏览器下载" and a progress bar | The redirect lookup failed or timed out; the file is downloaded inside the page as in the original. |
| Clicking outside the "API下载" dialog does nothing | Not every file in it has been handed to IDM yet. Close it with ✕. |
| Two "下载助手" buttons | The original script is still enabled next to this fork. |
| The install link shows the script's source text instead of an install page | Tampermonkey is disabled or not installed in this browser. |

## Why the hand-off broke

With the original script, clicking a link in the "API下载" dialog no longer invokes IDM: it shows
"未发现IDM，使用自带浏览器下载" and the file is downloaded inside the browser. Nothing is wrong with
Tampermonkey, the original script or IDM. Baidu changed where its download link redirects to.

- In "API下载" mode the script fetches the file in the background (`GM_xmlhttpRequest`) and reports
  "已成功唤起IDM" only when that request comes back as `HTTP 204 Intercepted by the IDM Advanced Integration`.
- That reply is injected by IDM's **network driver** ("Use advanced browser integration"), not by IDM's browser
  extension. The driver can only see **plain-HTTP** traffic.
- Baidu's download link used to leave HTTPS on the second hop. It no longer does:

  ```
  until mid-2025:  https://d.pcs.baidu.com/file/…  -> 302 ->  http://<node>.baidupcs.com/…   IDM sees it
  now:             https://d.pcs.baidu.com/file/…  -> 302 -> https://<node>.baidupcs.com/…   IDM is blind
  ```

- The CDN node still serves the very same signed link over `http://`, and the link is not tied to a
  particular User-Agent. That is what the fix uses.
- Separate IDM rule: the driver never takes over **video/audio** responses of background requests, whatever
  the scheme. Those need a real browser download, which IDM's browser extension takes over.

## What this fork changes

All changes are marked `IDM fix` or `Fork:` in the code.

1. **IDM hand-off (Baidu "API下载").** On each click the script first asks Baidu over HTTPS (one byte only)
   where the link redirects to, then hands that final CDN link to IDM:

   | Route | Used for (`IDM_HANDOFF = 'auto'`) | How IDM gets the download |
   |---|---|---|
   | `http` | everything except video/audio | The final link is fetched over `http://`, so IDM's network driver intercepts the request as it did until 2025. The row shows "已成功唤起IDM，请查看IDM下载框！". |
   | `browser` | video/audio, and any file the `http` route did not get to IDM | A normal HTTPS browser download of the final link is started in a hidden frame. IDM's browser extension takes it over like any other download; if it does not, the browser downloads the file itself. |

   IDM's network driver does not take every background request: in a browser without IDM's extension it took
   only the first one per browser session, and with the extension it still skips one now and then. When IDM
   does not answer, the script stops the request as soon as the response headers arrive and hands the file to
   the `browser` route. The original script downloaded such a file inside the page instead.

   If the final link cannot be determined, the original link is used, which is the pre-fix behaviour.
   The access token never leaves HTTPS: a link that still carries it is never sent over plain HTTP or to a
   browser download. On the `http` route only the signed, per-file CDN link (and the file content) travel over
   plain HTTP, which is how the hand-off worked before Baidu's change.

2. **Updates come only from this repository.** `@updateURL` / `@downloadURL` point at this repository, and the
   original's "new version" menu entry is hidden, so the original can never replace this script through an
   update.

3. **Own identity and version.** Separate `@name` / `@namespace` and its own version numbers. The author's
   configuration service is still called with the upstream version this fork is based on (`6.2.7`).

4. **No activation-code dialog.** The original shows a dimmed button on first use and asks for a code
   ("请输入本助手开源协议"). This fork shows the working download button straight away.

5. **The "API下载" dialog closes on a click outside it** once every file in it has been handed to IDM (or to a
   browser download). Until then, and while a file still downloads inside the page, only ✕ closes it, so a
   stray click cannot cancel a running download.

6. **RPC下载 on Baidu works without the author's 网盘助手 extension** (v1.1.0). It sends the download link with
   the `pan.baidu.com` User-Agent and no BDUSS cookie, and the button shows the RPC program's error when a send
   fails. See [Send to aria2 / Mister Download Manager](#send-to-aria2--mister-download-manager-rpc下载).
   The "查看下载任务" button is gone on every site: it opened the author's website with your RPC address and
   secret in the link.

7. **Refresh and resume stopped MDM downloads** (v1.2.0). With the separately patched MDM server, a matching
   filename and byte size opens a Resume / Start new dialog. Resume preserves progress and is
   accepted after a 60-second countdown. Bulk sends process choices in sequence; closing cancels pending
   work. See [Resume an unfinished download with a fresh link](#resume-an-unfinished-download-with-a-fresh-link).

8. **Chinese/English UI and completed RPC dialog closing** (v1.3.0). Choose the interface language in
   Assistant settings; Chinese remains the default, including the resume dialog. Once all RPC rows have
   been sent successfully, clicking outside closes the dialog. Pending or failed sends remain visible.

## Limitations

- The `http` route relies on Baidu's CDN nodes still answering on port 80; the `browser` route relies on the
  final link not being tied to the `pan.baidu.com` User-Agent. Both hold as of November 2026.
- Like the original, the script fetches its configuration (API endpoints, texts) from the original author's
  service at run time. Pinning the code here does not pin that.
- Download speed is whatever Baidu grants the account; this fork does not change it.

## Releasing an update

Bump `@version` in `panlinker-idm.user.js`, commit, tag (`vX.Y.Z`) and push. Tampermonkey picks the new
version up from this repository on its next update check.

To take over a newer upstream release, re-apply the marked changes (`IDM fix`, `Fork:` and the metadata
block) to the new upstream file and set the upstream version constant accordingly.

## Credits and license

Original script: 网盘直链下载助手 © YouXiaoHou, <https://github.com/syhyz1990/baiduyun>, licensed
AGPL-3.0-or-later. This fork is distributed under the same license; see [LICENSE](LICENSE). The script file
carries a notice describing what was modified and when.
