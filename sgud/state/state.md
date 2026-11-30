# 狀態(現況)

本檔記當前已開發功能之最新狀態:各功能做到哪裡、對應之規則帳本條目與測試檔、已知缺口與待辦、最近一次驗證或發布之版本.只記現況,不寫過程(過程見經驗檔).更新:2026-11-30.

- 套件:`w-zip`(zip 與 7z 之壓縮與解壓縮);`package.json` 版本 1.0.91,本輪未發布.
- 指引文件:`sgud/rule/rulebook.md`(規則帳本)、`sgud/exp/experience.md`(經驗)、本檔、`sgud/feedback/feedback.md`.

## 功能與規則對照

| 功能 | 規則帳本 | 測試檔 | 狀態 |
|---|---|---|---|
| 路徑「位於其內」之判定(目標安全檢查、暫存與既有目標之排除)一律經 wsemi `isPathInside`;解壓與讀取之項目名逃逸檢查由 zip.js | R10 | `test/unit-replaceTarget.test.mjs`、`test/unit-mZip.test.mjs` UZ06、UZ10、`test/unit-zipRead.test.mjs` P04f;變異 `test/tools/mutateReplaceTarget.mjs` | 已套:`src/replaceTarget.mjs` `isSameOrInside`(未發布) |
| `mZip.zipFolder` 排除既有目標以同一路徑判定(Windows 不分大小寫) | R10 | `test/unit-mZip.test.mjs` TG08–TG10 | 已套:`src/mZip.mjs:238`(未發布) |
| `m7z.zipFile`、`zipFolder` 之來源解析為絕對路徑後交給 7z(壓縮檔內以來源名稱起始,與來源寫法無關;README〈Breaking changes〉) | R10 | `test/unit-m7z.test.mjs` TG08、TG09、MZ18 | 已套:`src/m7z.mjs` `zip()`(未發布) |
| `m7z.unzip` 之壓縮檔與輸出路徑解析為絕對路徑後交給 7z(README〈Breaking changes〉) | R10 | `test/unit-m7z.test.mjs` MZ19;解壓落點守門 MZ11、MZ20 | 已套:`src/m7z.mjs` `unzip`(未發布) |
| `mZip` 之單檔項目名與資料夾根目錄名取解析後來源路徑之末段;根目錄為來源時無根目錄項(README〈Breaking changes〉) | R10 | `test/unit-mZip.test.mjs` ZF14、ZD11、ZD12 | 已套:`src/mZip.mjs` `zipFile`、`zipFolder`(未發布) |
| `zipFolder` 遞迴列舉來源資料夾之全部層級(wsemi 1.9.80 起省略第 2 參數即窮舉) | R9 | `test/unit-mZip.test.mjs` ZD10、ZD01;`test/unit-zipStream.test.mjs` ED02、EQ01–EQ04 | 已套:`src/mZip.mjs:236` 與凍結對照檔 `test/tools/mZipV1047.mjs:254` 皆 `fsTreeFolder(fpSrc)` |
| 壓縮寫出側串流、項目大小已知、產物不變、關閉與失敗處理 | R1–R5 | `test/unit-zipStream.test.mjs`、`test/unit-mZip.test.mjs` | 已套 |

## 測試

- `npm test`(`mocha --parallel "test/*.test.mjs" --timeout 180000`):2026-11-30(本機 Windows、wsemi 1.9.87)179 案通過、3 案略過(SP06 需建立符號連結之權限;ED04、ED07 需 `WZIP_TEST_BIG=1`).

## 已知缺口與待辦

- 讀取側(`unzip` 整檔讀入、單項須放得進記憶體)見規則帳本 R8.
- 同一路徑與位於其內之判定依 Node 之 `path.relative`(Windows 下以小寫比較):小寫相同而檔案系統視為不同之檔名亦視為同一路徑(接受,見規則帳本 R10).
- posix 上來源含「符號連結後接 `..`」時,`path.resolve` 之字面解析與作業系統之解析可能指向不同資料夾(未實測).
