# 狀態(現況)

本檔記當前已開發功能之最新狀態:各功能做到哪裡、對應之規則帳本條目與測試檔、已知缺口與待辦、最近一次驗證或發布之版本.只記現況,不寫過程(過程見經驗檔).更新:2026-12-06.

- 套件:`w-zip`(zip 與 7z 之壓縮與解壓縮);`package.json` 版本 1.0.100,本輪(排程第 951 項)未升版、未發布;依賴 wsemi `^1.9.104`.
- 指引文件:`sgud/rule/rulebook.md`(規則帳本)、`sgud/exp/experience.md`(經驗)、本檔、`sgud/feedback/feedback.md`.

## 功能與規則對照

| 功能 | 規則帳本 | 測試檔 | 狀態 |
|---|---|---|---|
| 路徑「位於其內」之判定(目標安全檢查、暫存與既有目標之排除)一律經 wsemi `isPathInside`(基準夾本身亦為內者用 `opt.includeSelf`);解壓與讀取之項目名逃逸檢查由 zip.js | R10 | `test/unit-replaceTarget.test.mjs` RT01–RT22、`test/unit-mZip.test.mjs` UZ06、UZ10、`test/unit-zipRead.test.mjs` P04f;變異 `test/tools/mutateReplaceTarget.mjs` M1–M23 | 已套:`src/replaceTarget.mjs` `isSameOrInside`(未發布) |
| 目標與來源、工作目錄之位置判定於字面路徑與實體路徑(`realPathOf`:連結、8.3 短名、subst 磁碟與 Windows 本機管理共用〔`\\localhost\C$` 等〕換算;不存在之尾段接回最近之既存上層;自訂共用名與遠端網路磁碟無從判定)各判一次,祖先為連結之別名不得繞過;`mZip.zipFolder`、`m7z.zipFolder` 排除位於來源內之既有目標與暫存時,目標與暫存先換算為來源之字面寫法(`inFrame`)(README〈Breaking changes〉) | R10 | `test/unit-pathAlias.test.mjs` PA01–PA11;變異 M44–M49、M58–M61 | 已套:`src/replaceTarget.mjs`、`src/mZip.mjs`、`src/m7z.mjs`(未發布) |
| `m7z.zipFolder` 排除既有目標以 7z 補名後之實際落點(`getLanding`)組成,無副檔名之目標第二次壓縮不再含舊壓縮檔(README〈Breaking changes〉) | R10、R12 | `test/unit-m7z.test.mjs` MZ21、`test/unit-pathAlias.test.mjs` PA09;變異 M50–M53 | 已套:`src/m7z.mjs`(未發布) |
| `mZip.zipFolder` 排除既有目標以同一路徑判定(Windows 不分大小寫) | R10 | `test/unit-mZip.test.mjs` TG08–TG10 | 已套:`src/mZip.mjs`(未發布) |
| `m7z.zipFile`、`zipFolder` 之來源解析為絕對路徑後交給 7z(壓縮檔內以來源名稱起始,與來源寫法無關;README〈Breaking changes〉) | R10 | `test/unit-m7z.test.mjs` TG08、TG09、MZ18 | 已套:`src/m7z.mjs` `zip()`(未發布) |
| `m7z.unzip` 之壓縮檔與輸出路徑解析為絕對路徑後交給 7z(README〈Breaking changes〉) | R10 | `test/unit-m7z.test.mjs` MZ19;解壓落點守門 MZ11、MZ20 | 已套:`src/m7z.mjs` `unzip`(未發布) |
| `mZip` 之單檔項目名與資料夾根目錄名取解析後來源路徑之末段;根目錄為來源時無根目錄項(README〈Breaking changes〉) | R10 | `test/unit-mZip.test.mjs` ZF14、ZD11、ZD12 | 已套:`src/mZip.mjs` `zipFile`、`zipFolder`(未發布) |
| `zipFolder` 遞迴列舉來源資料夾之全部層級(wsemi 1.9.80 起省略第 2 參數即窮舉) | R9 | `test/unit-mZip.test.mjs` ZD10、ZD01;`test/unit-zipStream.test.mjs` ED02、EQ01–EQ04 | 已套:`src/mZip.mjs` 與凍結對照檔 `test/tools/mZipV1047.mjs` 皆 `fsTreeFolder(fpSrc)` |
| 壓縮寫出側串流、項目大小已知、產物不變、關閉與失敗處理 | R1–R5 | `test/unit-zipStream.test.mjs`、`test/unit-mZip.test.mjs` | 已套 |
| opt 之讀取與檢測單一擁有者 `src/readOpt.mjs`(`pw`、`level`、`type` 給了而無效即 reject 固定字串〔V16:參數檢測類一律字串,檔案操作失敗之 reject 值維持修前原狀〕、訊息不含輸入值、先於任何副作用;`null`、`undefined` 取預設;opt 非一般物件 reject;`filename` 以 `isestr`、記憶體來源以 `isu8arr`、來源以 `fsExists`＋`fsIsFile`／`fsIsFolder`;README〈Breaking changes〉) | R11 | `test/unit-inputCheck.test.mjs` IC01–IC13、`test/unit-zipRead.test.mjs` P04e、P04g;變異 M24–M33、M54–M57 | 已套:`src/readOpt.mjs`、`src/mZip.mjs`、`src/m7z.mjs`(未發布) |
| 取代目標之種類(壓縮目標為檔案、解壓目標為資料夾,種類不合與連結一律 reject,先於任何建立、刪除、改名與寫出)、7z 補名後之實際落點檢查、目標含 NUL 先於建立上層資料夾即拒、備份與暫存之刪除經 wsemi 安全刪除函數並檢查結果(README〈Breaking changes〉) | R12、R5 | `test/unit-targetKind.test.mjs` TK01–TK13、`test/unit-replaceTarget.test.mjs` RT17、RT22–RT25;變異 M34–M43 | 已套:`src/replaceTarget.mjs`(未發布) |

## 測試

- `npm test`(`mocha --parallel "test/*.test.mjs" --timeout 180000`):2026-12-06(本機 Windows、wsemi 1.9.104、7-Zip 26.01)225 案通過、3 案略過(SP06 需建立符號連結之權限;ED04、ED07 需 `WZIP_TEST_BIG=1`);連跑 5 次皆同,另於鏡像工作目錄跑 1 次相同;`unit-pathAlias`、`unit-inputCheck`、`unit-targetKind` 連跑 20 次皆 41 通過;模擬未安裝 7-Zip(`has7z()` 回 false)時 `unit-inputCheck`、`unit-targetKind` 為 22 通過、7 略過;變異 `test/tools/mutateReplaceTarget.mjs` M1–M61 全數轉紅、`test/tools/mutateZip.mjs` M1–M9 全數轉紅(M4 逾時 600 s 為既有現象,紅燈 ER03、ER04).

## 已知缺口與待辦

- 讀取側(`unzip` 整檔讀入、單項須放得進記憶體)見規則帳本 R8.
- 同一路徑與位於其內之判定依 Node 之 `path.relative`(Windows 下以小寫比較):小寫相同而檔案系統視為不同之檔名亦視為同一路徑(接受,見規則帳本 R10).
- posix 上來源含「符號連結後接 `..`」時,`path.resolve` 之字面解析與作業系統之解析可能指向不同資料夾(未實測).
- `m7z.setProg` 以 `fs.statSync` 跟隨連結判斷 7z 執行檔(wsemi `fsIsFile` 尚無 followLink,併 wsemi 第 917 項,本輪不改);備份與暫存名稱產生(`genName`)併 wsemi 第 920 項(`genTmpFilePath`),本輪不改.
- `src/` 已無 `lodash-es` 之引用(原 `get` 經 wsemi 間接帶入、未宣告於 `package.json`,2026-12-06 移除);`dist/` 為發布時自動產製,本輪未重建,新增之 wsemi 引用(`getOptReader`、`chkPath`、`fsDelete*Safe` 等)於發布建置時才會納入.
- 清理(備份與暫存之刪除)失敗時殘留於目標同層(名稱含 `.wzip-old-`、`.wzip-tmp-`),不使呼叫失敗(R12 已知限制).
- 位置判定之實體路徑換算為本套件自行實作(`realPathOf`),wsemi 之解析連結選項(排程第 917 項 `isPathInside` 實體路徑判定)發布後再收斂;`realPathOf` 與改名之間有極短空窗(跨行程,R12 已知限制⑦).
- `m7z` 補 `.7z` 之規則(目標檔名不含 `.` 時補)為對 7-Zip 26.01 之實測(R12 已知限制⑥);7z 升版後 MZ21 轉紅即須重驗.
- 未測:指向檔案之符號連結(本機無建立權限)、`realpathSync.native` 因權限不足而失敗之別名(退回字面判定,不致比字面判定更寬)、Linux/macOS 實跑.
