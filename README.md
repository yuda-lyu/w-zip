# w-zip
A compression tool with zip and 7z.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-zip.svg?style=flat)](https://npmjs.org/package/w-zip) 
[![license](https://img.shields.io/npm/l/w-zip.svg?style=flat)](https://npmjs.org/package/w-zip) 
[![npm download](https://img.shields.io/npm/dt/w-zip.svg)](https://npmjs.org/package/w-zip) 
[![npm download](https://img.shields.io/npm/dm/w-zip.svg)](https://npmjs.org/package/w-zip) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-zip.svg)](https://www.jsdelivr.com/package/npm/w-zip)

## 定位

zip與7z檔案壓縮、解壓縮及zip內容讀取之套件

## 何時用 / 不適用

- 適用:以純 JavaScript 壓縮與解壓 zip(`mZip`),可設密碼,不需外部程式
- 適用:不解壓即列出 zip 內之項目,或讀出單一項目之內容(`mZip.listEntries`、`mZip.readEntry`)
- 適用:需要 7z 格式(`m7z`),執行環境已安裝 7-Zip
- 不適用:依設定檔備份檔案資料夾並清理過期備份,請用 w-backup
- 不適用:解壓結果要併入既有資料夾(`unzip` 會整個取代目標資料夾)
- 不適用:瀏覽器端壓縮(本套件以 Node.js 檔案系統運作)

## API 一覽
<!-- wpt:api:start files=WZip.mjs -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| WZip.mZip.zipFile | fpSrc, fpTar, [opt], [opt.level], [opt.pw] | 壓縮檔案 |
| WZip.mZip.zipFolder | fpSrc, fpTar, [opt], [opt.level], [opt.pw] | 壓縮資料夾 |
| WZip.mZip.unzip | fpSrc, fpTar, [opt], [opt.pw] | 解壓縮檔案至資料夾 |
| WZip.mZip.listEntries | src | 列出壓縮檔內項目，不解壓至資料夾 |
| WZip.mZip.readEntry | src, filename, [opt], [opt.type], [opt.pw] | 讀取壓縮檔內單一項目，不解壓至資料夾 |
| WZip.mZip.checkTarget | func, fpSrc, fpTar | 只看寫法檢查目標，不讀寫檔案系統 |
| WZip.m7z.setProg | [path7zexe] | 設定7z執行檔位置 |
| WZip.m7z.zipFile | fpSrc, fpTar, [opt], [opt.level], [opt.pw] | 壓縮檔案 |
| WZip.m7z.zipFolder | fpSrc, fpTar, [opt], [opt.level], [opt.pw] | 壓縮資料夾 |
| WZip.m7z.unzip | fpSrc, fpTar, [opt], [opt.pw] | 解壓縮檔案至資料夾 |
| WZip.m7z.checkTarget | func, fpSrc, fpTar | 只看寫法檢查目標，不讀寫檔案系統 |

<!-- wpt:api:end -->

## Core
> If you want to use `7z` on windows, it needs to install `7z`.

## Installation

### Using npm(ES6 module):
```alias
npm i w-zip
```

#### Example for ZIP:
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-zip/blob/master/g_zip.mjs)]
```alias
import wz from 'w-zip'

let fpUnzip = './test/outputZip'
let fpUnzipExtract = fpUnzip + '/extract'

let fpSrc1 = './test/input/file1(中文).txt'
let fpZip1 = fpUnzip + '/test1.zip'

let fpSrc2 = './test/input/folder1'
let fpZip2 = fpUnzip + '/test2.zip'
let fpZip2PW = fpUnzip + '/test2PW.zip'
let pw = 'abc'

async function test() {

    //zipFile
    console.log('zipFile before')
    console.log('zipFile', await wz.mZip.zipFile(fpSrc1, fpZip1))
    console.log('zipFile after')

    //zipFolder
    console.log('zipFolder before')
    console.log('zipFolder', await wz.mZip.zipFolder(fpSrc2, fpZip2))
    console.log('zipFolder after')

    //zipFolder with password
    console.log('zipFolder with password before')
    console.log('zipFolder with password', await wz.mZip.zipFolder(fpSrc2, fpZip2PW, { pw }))
    console.log('zipFolder with password after')

    //unzip
    console.log('unzip1 before')
    console.log('unzip1', await wz.mZip.unzip(fpZip1, fpUnzipExtract + '/test1'))
    console.log('unzip1 after')

    //unzip
    console.log('unzip2 before')
    console.log('unzip2', await wz.mZip.unzip(fpZip2, fpUnzipExtract + '/test2'))
    console.log('unzip2 after')

    //unzip with password
    console.log('unzip2 with password before')
    console.log('unzip2 with password', await wz.mZip.unzip(fpZip2PW, fpUnzipExtract + '/test2PW', { pw }))
    console.log('unzip2 with password after')

    //listEntries
    console.log('listEntries before')
    console.log('listEntries', (await wz.mZip.listEntries(fpZip2)).map((v) => v.filename))
    console.log('listEntries after')

    //readEntry
    console.log('readEntry before')
    console.log('readEntry', JSON.parse(await wz.mZip.readEntry(fpZip1, 'file1(中文).txt')).name)
    console.log('readEntry after')

    //readEntry with password
    console.log('readEntry with password before')
    console.log('readEntry with password', (await wz.mZip.readEntry(fpZip2PW, 'folder1/f1-1.xlsx', { type: 'u8', pw })).length)
    console.log('readEntry with password after')

}
test()
    .catch((err) => {
        console.log(err)
    })

// zipFile before
// zipFile done: test1.zip
// zipFile after
// zipFolder before
// zipFolder done: test2.zip
// zipFolder after
// zipFolder with password before
// zipFolder with password done: test2PW.zip
// zipFolder with password after
// unzip1 before
// unzip1 done: test1
// unzip1 after
// unzip2 before
// unzip2 done: test2
// unzip2 after
// unzip2 with password before
// unzip2 with password done: test2PW
// unzip2 with password after
// listEntries before
// listEntries [
//   'folder1/',
//   'folder1/f1-1.xlsx',
//   'folder1/f1-2.xlsx',
//   'folder1/folder2/',
//   'folder1/folder2/f2-1.xlsx',
//   'folder1/folder2/f2-2.xlsx',
//   'folder1/folder2/f2-3(中文).xlsx'
// ]
// listEntries after
// readEntry before
// readEntry w-backup
// readEntry after
// readEntry with password before
// readEntry with password 6663
// readEntry with password after
```

#### Example for 7z:
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-zip/blob/master/g_7z.mjs)]
```alias
import wz from 'w-zip'

let fpUnzip = './test/output7z'
let fpUnzipExtract = fpUnzip + '/extract'

let fpSrc1 = './test/input/file1(中文).txt'
let fpZip1 = fpUnzip + '/test1.7z'

let fpSrc2 = './test/input/folder1'
let fpZip2 = fpUnzip + '/test2.7z'
let fpZip2PW = fpUnzip + '/test2PW.7z'
let pw = 'abc'

async function test() {

    // //setProg
    // let path7zexe = 'path of 7zEXE'
    // wz.m7z.setProg(path7zexe)

    //zipFile
    console.log('zipFile before')
    console.log('zipFile', await wz.m7z.zipFile(fpSrc1, fpZip1))
    console.log('zipFile after')

    //zipFolder
    console.log('zipFolder before')
    console.log('zipFolder', await wz.m7z.zipFolder(fpSrc2, fpZip2))
    console.log('zipFolder after')

    //zipFolder with password
    console.log('zipFolder with password before')
    console.log('zipFolder with password', await wz.m7z.zipFolder(fpSrc2, fpZip2PW, { pw }))
    console.log('zipFolder with password after')

    //unzip
    console.log('unzip1 before')
    console.log('unzip1', await wz.m7z.unzip(fpZip1, fpUnzipExtract + '/test1'))
    console.log('unzip1 after')

    //unzip
    console.log('unzip2 before')
    console.log('unzip2', await wz.m7z.unzip(fpZip2, fpUnzipExtract + '/test2'))
    console.log('unzip2 after')

    //unzip with password
    console.log('unzip2 with password before')
    console.log('unzip2 with password', await wz.m7z.unzip(fpZip2PW, fpUnzipExtract + '/test2PW', { pw }))
    console.log('unzip2 with password after')

}
test()
    .catch((err) => {
        console.log(err)
    })
    
// zipFile before
// zipFile finish: test1.7z
// zipFile after
// zipFolder before
// zipFolder finish: test2.7z
// zipFolder after
// zipFolder with password before
// zipFolder with password finish: test2PW.7z
// zipFolder with password after
// unzip1 before
// unzip1 finish: test1
// unzip1 after
// unzip2 before
// unzip2 finish: test2
// unzip2 after
// unzip2 with password before
// unzip2 with password finish: test2PW
// unzip2 with password after
```

## 用法


壓縮、列出、讀取與解壓 zip(改寫自 `g_zip.mjs`,樣本檔由範例自行建立):

```js
import fs from 'fs'
import wz from 'w-zip'

async function test() {

    //準備樣本
    fs.mkdirSync('./demo/src/sub', { recursive: true })
    fs.writeFileSync('./demo/src/a.txt', 'abc')
    fs.writeFileSync('./demo/src/sub/b.txt', '中文內容')

    //zipFolder, 加密碼
    console.log(await wz.mZip.zipFolder('./demo/src', './demo/src.zip', { pw: 'abc' }))

    //listEntries, 不解壓即列出內容
    console.log((await wz.mZip.listEntries('./demo/src.zip')).map((v) => v.filename))

    //readEntry, 讀單一項目
    console.log(await wz.mZip.readEntry('./demo/src.zip', 'src/sub/b.txt', { pw: 'abc' }))

    //unzip, 解壓至資料夾(目標資料夾既有內容會整個取代)
    console.log(await wz.mZip.unzip('./demo/src.zip', './demo/out', { pw: 'abc' }))

}
test()
    .catch((err) => {
        console.log(err)
    })
```

壓縮檔之檔名:

- `mZip.zipFile`、`mZip.zipFolder` 產出之檔名即輸入之 `fpTar`,不補副檔名,結果為字串.
- `m7z.zipFile`、`m7z.zipFolder` 於檔名不含 `.` 時補 `.7z`(`20200104` → `20200104.7z`);其餘於 Windows 去除檔名尾端之 `.` 與空白(`20200104.` → `20200104`).實際產出之檔案之絕對路徑在結果之 `fpTar`,其後要讀取、搬移或比對該檔者用此值,不用輸入之路徑:

```js
let r = await wz.m7z.zipFolder('./demo/src', './demo/20200104')
console.log(r.fpTar) // <工作目錄>/demo/20200104.7z
```

執行之前先檢查目標(晚於 1.0.125 之版本起):

- `mZip.checkTarget(func, fpSrc, fpTar)`、`m7z.checkTarget(func, fpSrc, fpTar)` 只看寫法,不讀寫檔案系統,供執行一批步驟之前先擋下必定失敗之目標.`func` 為將執行之函數名稱 `'zipFile'`、`'zipFolder'`、`'unzip'`.
- 有誤時回傳之字串與執行時 reject 之訊息相同(執行時以 `Error` 給出者,為其 `message`);查不出錯誤時回傳空字串.`m7z` 壓縮時以補名後之實際產出位置一併檢查.
- 來源不須已存在.`fpSrc` 給 `null` 時不檢查目標是否為來源本身或其上層,供執行前還不知道來源者使用.
- **回傳空字串不代表執行必定成功**:既有項目之種類(例如壓縮目標處已有資料夾)與經連結才成立之位置,於執行時才判定.

```js
console.log(wz.mZip.checkTarget('zipFolder', './demo/src', './demo/src.zip')) // ''
console.log(wz.mZip.checkTarget('zipFolder', './demo/src', './demo')) // 'unsafe fpTar', 目標為來源之上層
console.log(wz.m7z.checkTarget('unzip', null, '.')) // 'unsafe fpTar', 目標為工作目錄
```

## Breaking changes

- `m7z.zipFile` and `m7z.zipFolder` pass the resolved absolute source path to 7-Zip, so entry names no longer depend on how the source path is written: they start at the source file or folder name. The archive layout changes when the source is given as:
  - a relative path with at least one folder in front of the name and no `.` or `..` segment (e.g. `a/b/src`, `a\b\src`): the whole relative path used to be stored (`a/b/src/...`); entries now start at `src/...` (for `zipFile`, the file name only).
  - a path ending in `.` or `..` (e.g. `.`, `./`, `a/src/.`, `sub/..`): the folder contents used to be stored at the archive root; they are now stored under the folder name.

  When the target archive is inside the source folder, an existing target is now excluded for these paths too. A relative source file name starting with `-` or `@` is now compressed instead of being rejected.
- `mZip.zipFolder` names the archive root folder after the last segment of the resolved source path. A source ending in `.` or `..` (e.g. `.`, `./`, `..`, `a/src/.`) used to produce a `./` entry with the contents at the archive root, or entry names starting with `../` that `unzip` and `listEntries` reject; entries are now stored under the folder name. When the source is a drive root or the file system root, there is no root folder entry (previously a `/` entry) and the contents are stored at the archive root.
- `mZip.zipFile` names the entry after the resolved source file, so a path such as `a/f.txt/.` or `a/f.txt/x/..` (accepted on Windows) now yields the entry `f.txt` instead of `.` or `..`.
- `m7z.unzip` passes resolved absolute paths to 7-Zip. A relative archive path with repeated separators (e.g. `a//b.7z`) or a file name starting with `-` is now extracted instead of being rejected. The 7-Zip output returned in `msg7z` shows the absolute archive path.
- `opt.pw` of `mZip.zipFile`, `mZip.zipFolder`, `mZip.unzip`, `mZip.readEntry`, `m7z.zipFile`, `m7z.zipFolder` and `m7z.unzip` must be a string. `undefined` and `null` mean `''` (no password, no encryption); any other type (number, boolean, object, wrapper object, ...) is now rejected with `invalid opt.pw: must be a string` before anything is created, changed or deleted. Previously `m7z` turned `null`, `false` and `123` into `-pnull`, `-pfalse` and `-p123` (the archive was silently encrypted with that text, and `m7z.unzip` with `pw: null` opened an archive encrypted with the string `null`), and `mZip` silently ignored `null`, `false` and `0` (no encryption) while a numeric password failed late inside zip.js. A numeric password such as `123` must now be given as `'123'`.
- `opt` itself must be a plain object (`undefined` and `null` still mean `{}`). An array, string, number, boolean, function or class instance is now rejected with `invalid opt: must be a readable object` (previously ignored). `opt.level` accepts an integer from 0 to 9 or a digit string (`'5'`); `undefined` and `null` mean the default; anything else is rejected with `invalid opt.level: must be an integer from 0 to 9` (previously an `Error` whose message was `Invalid level (must be integer 0..9)`; `level: null` used to be rejected). `mZip.readEntry`: `opt.type: null` now means `'text'`; an invalid `opt.type` is rejected with `invalid opt.type: must be 'text' or 'u8'` (previously `'invalid opt.type'`; `type: null` used to be rejected) and an invalid `opt.pw` with `invalid opt.pw: must be a string` (previously `'invalid opt.pw'`).
- Every rejection caused by an invalid argument or option (`invalid opt…`, `invalid fpTar…`, `unsafe fpTar`, `invalid filename`, `invalid src`, `invalid path of source file`, `path of source is not file`, `path of source is not folder`) is a fixed string that never contains the given value. Failures of the file operations themselves (reading, writing, 7-Zip, zip.js) keep the value they had before this release (file-system and zip.js failures are `Error` objects, 7-Zip failures are the 7-Zip text). The rejections of an invalid `opt.level` and of a non-string `opt.pw` given to the `mZip` functions used to be `Error` objects (from this package and from zip.js) and are now these strings.
- The compression target (`mZip.zipFile`, `mZip.zipFolder`, `m7z.zipFile`, `m7z.zipFolder`) is a file. A target that is an existing folder (empty or not) or a link (including a link to a folder or a dangling link) is now rejected with `invalid fpTar: must be a file or not exist` before anything is created, renamed or deleted; previously the folder was removed with all its content and replaced by the archive. Replacing an existing file is unchanged. For `m7z`, the real output path is checked as well: 7-Zip appends `.7z` to a target without an extension, and that final path (e.g. `x/data` becomes `x/data.7z`) must not be the source, a parent of the source or an existing folder (`unsafe fpTar` or the message above).
- The extraction target (`mZip.unzip`, `m7z.unzip`) is a folder. An existing folder is still replaced as a whole; an existing file or a link is now rejected with `invalid fpTar: must be a folder or not exist` (previously it was replaced by the extracted folder). A target path containing a NUL character is now rejected as `invalid fpTar` before any parent folder is created (previously the parent folders were created first and Node's `ERR_INVALID_ARG_VALUE` was returned).
- Source checks no longer follow links: a dangling link given as source is rejected as `path of source is not file` or `path of source is not folder` (previously `invalid path of source file`), and a mount-point-type junction (reported as a directory by `lstat` but located elsewhere) is no longer accepted as a source folder. `mZip.listEntries` and `mZip.readEntry` accept a `Uint8Array` from another realm (`vm`, iframe) as in-memory source.
- Source and target positions are compared by real path. The rules "the target must not be the file system root, the source itself, a parent of the source, nor the working directory or a parent of it" used to compare the written paths only, so a link (junction or symbolic link) in one of the parent folders could hide the relation: with `link` pointing to `real`, `mZip.unzip('real/src/a.zip', 'link/src')` replaced `real/src` as a whole and deleted the archive it was reading. Now the real path of the source, the target and the working directory (the nearest existing parent for a path that does not exist yet, then the missing tail) is compared in addition to the written path, and such a call is rejected with `unsafe fpTar` before anything is changed. The same applies to 8.3 short names, `subst` drives and the local administrative shares of Windows (`\\localhost\C$\...`, `\\127.0.0.1\C$\...`, `\\<host name>\C$\...`). The source, the target, the working directory and their parent folders are also compared by file identity (device and file number), so the same file or folder is recognised when its real location cannot be worked out, for example on a volume without a drive letter. The source is identified by the path string exactly as given, which is the one used to open it; this matters for a link followed by `..` on platforms other than Windows. Because of this comparison, a target that is a hard link to the source file is now rejected with `unsafe fpTar` too, and so is a target inside the source folder of `zipFolder` when its place in that folder cannot be worked out. Not recognised: two spellings of the same item whose real location cannot be known (custom shares, network drives mapped to another computer, volumes without a drive letter) on a file system that does not report file numbers. `mZip.zipFolder` and `m7z.zipFolder` also recognise an existing target (and the temporary folder) that lies inside the source folder when it is written through a link.
- `m7z.zipFolder`: when the target has no extension and lies inside the source folder (e.g. `zipFolder('x/src', 'x/src/out')`), 7-Zip writes `out.7z`; the exclusion of the existing target now covers that real output file. Previously the second run packed the first archive (`src/out.7z`) into the new one, and a temporary folder could be packed as well when the target was written through a link. Archives of every other input are unchanged.
- `mZip.zipFolder` and `m7z.zipFolder` reject a source folder that contains, at any depth, a link to a folder (junction, directory symbolic link, mount point) or a broken link, with `invalid fpSrc: must not contain a link to a folder or a broken link`, before anything is created. Previously `mZip` resolved with only an empty folder entry for a folder link (its content was silently missing) or rejected with a `ENOENT` error containing the full path for a broken link, and `m7z` packed the content of the linked folder (possibly outside the source) or failed with a 7-Zip message containing paths. Links to files are followed as before. A link whose target cannot be examined (for example no permission) is rejected the same way. The source folder is now listed once before writing. If the source folder or one of its sub-folders cannot be listed, or the state or the real location of a sub-folder cannot be read (for example no permission, or in use), both functions reject an `Error` with the message `can not read the state of fpSrc`, with the system error in `code` when it is known, and the existing target is left as it is (previously both functions rejected an `Error` with the message `operation failed (code ...)` when a folder could not be listed, or `invalid fd: must be an existing folder` when the source folder itself could not be read after the first check, and a sub-folder whose state or real location could not be read was reported with the message about links). When the installed wsemi is earlier than 1.9.128, a sub-folder whose state cannot be read at that moment may still be listed as empty.
- Replacing a target that is in use by another process is retried for a short time; if it still fails, the call rejects an `Error` with the message `failed to replace fpTar`, with the system error in `code` when the system provides one, instead of the system error that contained full paths. The retries wait synchronously (about 0.3 s per rename step). If restoring the previous target also fails, the first error is kept and the previous content stays next to the target with `.wzip-old-` in its name (listed in `leftovers`, see below). A previous target that is a file is put back by creating a hard link, so an item that another process has placed there in the meantime is never overwritten; on a file system without hard links the previous content stays next to the target in the same way. A target that another process holds open in a way that allows renaming, or that is read-only, is still replaced.
- A target whose state cannot be read (for example no permission, in use, or too many open files; a path that does not exist is not in this group) is no longer treated as missing or as another kind of item. The same applies when the real path of the target, the source or the working directory cannot be read (for a path that does not exist yet, its nearest existing parent). Every function that writes a target (`mZip.zipFile`, `mZip.zipFolder`, `mZip.unzip`, `m7z.zipFile`, `m7z.zipFolder`, `m7z.unzip`) now rejects an `Error` with the message `can not read the state of fpTar`, with the system error in `code` when the system provides one, and the existing target is left as it is. If the state becomes unreadable at the moment of replacing and stays unreadable, the call rejects `failed to replace fpTar` in the same way, and the existing target is either not moved or put back in its place; if it can be read again right away, the call completes as usual. Previously such a call went on as if the target did not exist, compared the written paths only (so a target that is the source written through a link could be replaced), or was rejected with `invalid fpTar: must be a ... or not exist`. What to do: treat this message as a temporary or permission problem, not as an invalid argument, and run the call again once the paths can be read. Two codes are not temporary, and running the call again gives the same result: `ENAMETOOLONG` (the path is too long for the system, or a file or folder name in it is longer than 255 characters; on Windows the latter is now checked before any parent folder is created) and `ELOOP` (links in the path point to each other); use another path. Items with `.wzip-tmp-` or `.wzip-old-` in their name may remain next to the target if they could not be read or removed either; later calls do not use them, and they can be deleted once the target itself is in its place. When the target lies inside the source folder, delete them before the next `zipFolder` call: that call packs `.wzip-old-` items, and `.wzip-tmp-` folders that are no longer in use, into the archive like any other item. They are not left out by name alone, because an item of yours whose name contains the same text would then be missing from the archive without any message.
- A target with a long name (close to the 255 limit of the file system) is now accepted: the temporary and backup names keep only the leading part of the target name so that they stay within 255 UTF-8 bytes. Previously the call rejected with `EINVAL: invalid argument, mkdir ...`.
- A target written as `\\?\Volume{...}\...` or `\\.\...` is handled through its drive form. Previously such a call succeeded but left temporary folders and backups next to the target. A target that cannot be converted (for example one located directly in the root of a volume GUID path) is renamed with the plain system call as before: it is written, but temporary folders and backups remain next to it. On platforms where `\` is a normal character, a target name ending with `\` is now rejected with `failed to replace fpTar`.
- `mZip.unzip` treats `\` in entry names as `/`, like `listEntries` and `readEntry` (before the unsafe-path check). On Windows an entry such as `dir\` without the directory attribute is now extracted as a folder (previously as a file named `dir`); on other platforms `a\b` is extracted as the file `b` in the folder `a` (previously a file named `a\b`).
- `mZip.zipFolder` keeps `\` in file and folder names on platforms where it is a normal character (previously it was turned into sub-folders). Windows is unaffected. Because `unzip` and `listEntries` read `\` as `/`, a source that holds two files whose names become equal that way (a file `a\b` next to the file `a/b`) is rejected with `File already exists`, as before. Versions after 1.0.124 reject a file and a folder whose names become equal the same way, before anything is created; previously the archive was written and `unzip` rejected it.
- `mZip.unzip` and `m7z.unzip` reject an archive in which different entries end up at the same location, with `invalid fpSrc: must not contain different entries for the same location`, and the existing target is left as it is. This covers two file entries whose names differ but are the same on that disk (for example only in letter case on Windows), and a file entry at the same location as a folder entry or as a parent folder of another entry, in either order. Previously the later entry silently replaced the earlier one, or the result depended on the order. Only entries whose names in the archive are exactly the same still resolve to the last one; two file entries such as `a/b` and `a\b`, which `mZip.unzip` reads as the same name, are rejected by it. `m7z.unzip` lists the entries with 7-Zip before extracting (versions after 1.0.124: 7-Zip is started three times, two of them at the same time), and also covers names that become equal only after 7-Zip has replaced the characters not allowed on Windows. To extract such an archive, rename the entries in it, or, when the names differ in letter case only, extract it on a case-sensitive disk.
- `mZip.unzip` rejects an archive with a file entry whose name is empty or stands for the output folder itself, with `invalid fpSrc: must not contain an entry without a name`, and the existing target is left as it is. Previously such file entries were skipped. A folder entry of that kind (for example the `./` entry that some tools write when they pack the current folder) is still skipped, and the other entries are extracted. `m7z.unzip` accepts both.
- `mZip.zipFolder` and `m7z.zipFolder` reject a source folder that contains, at any depth, an item other than files, folders and links (a named pipe, a socket or a device), with `invalid fpSrc: must not contain an item other than files and folders`, before anything is created. Previously `mZip.zipFolder` could wait for a named pipe without end.
- `mZip.zipFolder` and `m7z.zipFolder` leave out every temporary folder of this package that is in use (compressing or extracting, `mZip` or `m7z`) when it lies inside the source folder. Versions 1.0.122 to 1.0.124 left out only those of calls made through the same loaded copy of this package, and earlier versions only those of `mZip` compressions; the unfinished content of any other call was packed, or made the call fail. Versions after 1.0.124 recognise such a folder by its full name pattern (`<name>.wzip-tmp-<process id>-<time>-<random text>`), so calls through another copy of this package and calls in another process are covered too. It counts as in use while the process that created it is running, or while the folder or an item directly in it has changed within the last 10 minutes. A folder that is no longer in use, and an item whose name only resembles the pattern, are packed like any other item. For `m7z.zipFolder`, a temporary folder created after 7-Zip has started is not left out.
- When a call fails and its temporary folder or the backup of the previous target remains next to the target, the rejected `Error` has a `leftovers` property: an array with the absolute path of each remaining item. The message and `code` are unchanged, and the property is absent when nothing remains. Rejections that are strings (fixed strings and failures of 7-Zip itself) do not carry it; look for names containing `.wzip-tmp-` or `.wzip-old-` next to the target.
- On Windows, a target path with a name that ends with a dot or a space, or that is a reserved device name without an extension (`NUL`, `CON`, `COM1`, ...), is rejected with `failed to replace fpTar` (without `code`) when the installed wsemi is 1.9.128 or later, and an existing target is left as it is. Previously such an item was written, but most other programs can not open or delete it. Names such as `con.zip` are accepted. For `m7z.zipFile` and `m7z.zipFolder` the name that is written counts (`NUL` becomes `NUL.7z`, and dots and spaces at the end of the file name are removed, see `fpTar` below). Versions after 1.0.124 reject such a target before anything is created; before that, only a parent folder with such a name was rejected that early. What to do: change the name.
- `m7z.unzip` rejects failures of the file operations as `Error` objects with `code` and `leftovers`, like the other functions (versions after 1.0.122). Version 1.0.122 and earlier rejected the text of the error as a string (`Error: failed to replace fpTar`), so the system error code and the items left next to the target were lost. Fixed strings and failures of 7-Zip itself are still strings. What to do: read `message` and `code` of the rejected value when it is an `Error`; `String(err)` gives the same text as before.
- `m7z.setProg` returns `{ error: 'invalid path of 7z' }` when the state of the path cannot be read, as for a path that does not exist (previously the underlying error could be thrown).

The following apply to versions after 1.0.124:

- `m7z.zipFile` and `m7z.zipFolder` resolve an object with one more property, `fpTar`: the absolute path of the archive that was written. `state` and `msg7z` are unchanged, and `state` still shows the path as given. The archive can have another name than the given target: `.7z` is appended to a file name without a dot, and on Windows dots and spaces at the end of other file names are removed. The removal of spaces is new: a target such as `a.7z ` used to be rejected with `failed to replace fpTar` after compressing, and is now written as `a.7z`, like `a.7z.` before. What to do: use `fpTar` of the result wherever the archive is used afterwards. The results of `mZip` are unchanged; it writes exactly the given name.
- `zipFolder` (both) no longer packs the parent folders of the target that the call itself creates. With a target such as `src/backup/2020/o.zip` inside the source folder `src`, the archive used to contain empty `src/backup/` and `src/backup/2020/` folders when they did not exist before. Folders that existed before the call are packed as before. What to do: nothing, unless your code expects these folders in the archive; in that case create them before the call.
- When a call that writes a target fails, the parent folders it created are removed again if they are still empty (previously they remained). Parent folders that existed before, or that hold another item, are kept. What to do: when a parent folder has to remain after a failure, create it before the call.
- `mZip.zipFolder` lists the source folder once, before writing (previously twice). An item added to the source folder after that is not packed. What to do: finish writing the source folder before the call.
- `mZip.zipFile` and `mZip.zipFolder` reject a source with a file or folder name that can not be restored from the archive, with `invalid fpSrc: must not contain a name that can not be restored`, before anything is created. This concerns platforms where `\` is a normal character: names that end with `\` (previously the archive listed the file as a folder, and its content was missing after `unzip`), and names that contain a `..` part, start with `/` or a drive letter, or consist only of `.` parts, once `\` is read as `/` (previously `unzip` rejected the whole archive). What to do: rename the item.
- A source file that can not be opened or read is rejected with an `Error` whose message is `can not read the state of fpSrc`, with the system error in `code` (previously the system error, whose message contained the full path). This applies to `mZip.zipFile`, `mZip.zipFolder`, `mZip.unzip`, `mZip.listEntries` and `mZip.readEntry`. A file inside a source folder whose name is not valid UTF-8 is reported this way too (`mZip.zipFolder`, `code` is `ENOENT`); when such a file is itself given as the source, the call is rejected with the fixed string `invalid path of source file`, as for a file that does not exist. What to do: compare `code`, not the text of the message.
- Failures of the file system while writing (for example no space left, or no permission to create the parent folder) are rejected with an `Error` whose message is `failed to replace fpTar`, with the system error in `code` (previously the system error, whose message contained the full path). What to do: as above.
- `m7z.unzip` rejects an archive with an entry whose name contains a control character (U+0001 to U+001F, for example a line break), with `invalid fpSrc: must not contain an entry whose name has a control character`, and the existing target is left as it is. What to do: rename the entry in the archive, or, for a zip file, use `mZip.unzip` on a platform that allows such names.
- `m7z.setProg` resolves a relative path when it is called. Previously the path was resolved again at every call of 7-Zip, so a later `process.chdir` made every call fail. The returned text is unchanged. What to do: when your code relied on the later resolving, call `setProg` again after changing the working directory.
- This package no longer calls `configure` of `@zip.js/zip.js`; it turns web workers off for its own reading and writing only. What to do: when your code uses `@zip.js/zip.js` itself and relied on web workers being turned off by importing this package, call `configure({ useWebWorkers: false })` yourself.
- The root of a share written as `\\?\UNC\server\share` or `\\.\UNC\server\share` is rejected as a target with `unsafe fpTar`, like `\\server\share` before. What to do: give a path below the root of the share.
- On platforms where `*` and `?` are normal characters in names, `m7z` treats them literally in the paths of the source, the target and the archive. Previously 7-Zip read them as patterns: other files could be left out of the archive, or the content could be extracted to another folder. For such paths only, the 7-Zip version must know the switch `-spd`. What to do: update 7-Zip when it reports an unknown switch.
- A failure of 7-Zip that comes with an empty message is rejected (previously `m7z.zipFile` and `m7z.zipFolder` treated it as a success when an archive file was there). What to do: handle the rejection; its value is that empty message.
- `mZip.unzip` rejects an archive with an entry whose name can not be used as a file name on the system it runs on, with `invalid fpSrc: must not contain an entry whose name can not be used on this system`, before any entry is written, and the existing target is left as it is. On Windows this concerns a file or folder name with `<`, `>`, `:`, `"`, `|`, `?`, `*` or a control character in any part of the path; on every platform, a name with a NUL character. Reserved device names and names that end with a dot or a space are extracted as before. `mZip.zipFile` and `mZip.zipFolder` still pack such names on platforms that allow them, and `mZip.unzip` restores them there. What to do: on Windows, extract the archive with `m7z.unzip`, which writes `_` in place of these characters (an entry with a control character is rejected there as well), or rename the entry.
- `mZip.readEntry` rejects a missing entry with `entry not found` and a folder entry with `entry is directory`; both are fixed strings that no longer end with the given name. What to do: compare the whole string, and take the name from your own argument.
- A relative source path is resolved when the function is called. Previously a `process.chdir` right after the call could make some functions read another file or reject the target. What to do: when your code changed the working directory on purpose after the call, change it before the call.

The following apply to versions after 1.0.125:

- `m7z.zipFile`, `m7z.zipFolder` and `m7z.unzip` reject a password that contains a NUL character with `invalid opt.pw: must not contain a NUL character`, before anything is created. Such a password was never usable with 7-Zip; previously the message only gave the position of an argument (`invalid args[6]: ...`). `mZip` accepts such a password as before. What to do: nothing, unless your code compares the old message.
- On Linux and macOS, when the current working directory no longer exists, `zipFile`, `zipFolder` and `unzip` of both libraries work with absolute paths (previously they were rejected with the underlying `ENOENT` error of `process.cwd`). A relative `fpTar` cannot be resolved in that state and is rejected with `invalid fpTar`. What to do: nothing.
- On Linux and macOS, a source written as a link followed by `..` (e.g. `link/../data`) is the item that the operating system opens, in every function. Previously the existence check used that item, but the path was then shortened as text: `mZip.zipFolder` was rejected with `can not read the state of fpSrc` or named the archive root folder after another folder, and `m7z.zipFile` and `m7z.zipFolder` passed another path to 7-Zip. Because the source is now known by its real path, a target inside such a source folder is accepted, as for any other source folder. Windows shortens `..` as text itself, so nothing changes there. What to do: nothing; recreate archives that were made with `m7z` from such a source.

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-zip/mZip.html).
