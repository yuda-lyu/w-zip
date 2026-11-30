# w-zip
A compression tool with zip and 7z.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-zip.svg?style=flat)](https://npmjs.org/package/w-zip) 
[![license](https://img.shields.io/npm/l/w-zip.svg?style=flat)](https://npmjs.org/package/w-zip) 
[![npm download](https://img.shields.io/npm/dt/w-zip.svg)](https://npmjs.org/package/w-zip) 
[![npm download](https://img.shields.io/npm/dm/w-zip.svg)](https://npmjs.org/package/w-zip) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-zip.svg)](https://www.jsdelivr.com/package/npm/w-zip)

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-zip/mZip.html).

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

## Breaking changes

- `m7z.zipFile` and `m7z.zipFolder` pass the resolved absolute source path to 7-Zip, so entry names no longer depend on how the source path is written: they start at the source file or folder name. The archive layout changes when the source is given as:
  - a relative path with at least one folder in front of the name and no `.` or `..` segment (e.g. `a/b/src`, `a\b\src`): the whole relative path used to be stored (`a/b/src/...`); entries now start at `src/...` (for `zipFile`, the file name only).
  - a path ending in `.` or `..` (e.g. `.`, `./`, `a/src/.`, `sub/..`): the folder contents used to be stored at the archive root; they are now stored under the folder name.

  When the target archive is inside the source folder, an existing target is now excluded for these paths too. A relative source file name starting with `-` or `@` is now compressed instead of being rejected.
- `mZip.zipFolder` names the archive root folder after the last segment of the resolved source path. A source ending in `.` or `..` (e.g. `.`, `./`, `..`, `a/src/.`) used to produce a `./` entry with the contents at the archive root, or entry names starting with `../` that `unzip` and `listEntries` reject; entries are now stored under the folder name. When the source is a drive root or the file system root, there is no root folder entry (previously a `/` entry) and the contents are stored at the archive root.
- `mZip.zipFile` names the entry after the resolved source file, so a path such as `a/f.txt/.` or `a/f.txt/x/..` (accepted on Windows) now yields the entry `f.txt` instead of `.` or `..`.
- `m7z.unzip` passes resolved absolute paths to 7-Zip. A relative archive path with repeated separators (e.g. `a//b.7z`) or a file name starting with `-` is now extracted instead of being rejected. The 7-Zip output returned in `msg7z` shows the absolute archive path.
