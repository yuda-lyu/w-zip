# 狀態(現況)

本檔記當前已開發功能之最新狀態:各功能做到哪裡、對應之規則帳本條目與測試檔、已知缺口與待辦、最近一次驗證或發布之版本.只記現況,不寫過程(過程見經驗檔).更新:2026-12-19.

- 套件:`w-zip`(zip 與 7z 之壓縮與解壓縮);`package.json` 版本 1.0.116(1.0.114 含排程第 1324 項之改動);依賴 wsemi `^1.9.118`、`@zip.js/zip.js` `^2.25.1`,開發依賴 w-package-tools `^1.1.41`.排程第 1366 項(連結辨識改用 wsemi)為晚於 1.0.114 之改動;第 1370 項下游(暫存名之截短改經 wsemi `strleft`)為晚於 1.0.116 之改動.
- 指引文件:`sgud/rule/rulebook.md`(規則帳本)、`sgud/exp/experience.md`(經驗)、本檔、`sgud/feedback/feedback.md`.

## 功能與規則對照

| 功能 | 規則帳本 | 測試檔 | 狀態 |
|---|---|---|---|
| 路徑「位於其內」之判定(目標安全檢查、暫存與既有目標之排除)一律經 wsemi `isPathInside`(基準夾本身亦為內者用 `opt.includeSelf`);解壓與讀取之項目名逃逸檢查由 zip.js | R10 | `test/unit-replaceTarget.test.mjs` RT01–RT22、`test/unit-mZip.test.mjs` UZ06、UZ10、`test/unit-zipRead.test.mjs` P04f;變異 `test/tools/mutateReplaceTarget.mjs` M1–M23 | 已套:`src/replaceTarget.mjs` `isSameOrInside` |
| 目標與來源、工作目錄之位置判定於字面路徑與實體路徑(`realPathOf`:連結、8.3 短名、subst 磁碟與 Windows 本機管理共用〔`\\localhost\C$` 等〕換算;不存在之尾段接回最近之既存上層;自訂共用名與遠端網路磁碟無從判定)各判一次,祖先為連結之別名不得繞過;`mZip.zipFolder`、`m7z.zipFolder` 排除位於來源內之既有目標與暫存時,目標與暫存先換算為來源之字面寫法(`inFrame`)(README〈Breaking changes〉) | R10 | `test/unit-pathAlias.test.mjs` PA01–PA11;變異 M44–M49、M58–M61 | 已套:`src/replaceTarget.mjs`、`src/mZip.mjs`、`src/m7z.mjs` |
| `m7z.zipFolder` 排除既有目標以 7z 補名後之實際落點(`getLanding`)組成,無副檔名之目標第二次壓縮不再含舊壓縮檔(README〈Breaking changes〉) | R10、R12 | `test/unit-m7z.test.mjs` MZ21、`test/unit-pathAlias.test.mjs` PA09;變異 M50–M53 | 已套:`src/m7z.mjs` |
| `mZip.zipFolder` 排除既有目標以同一路徑判定(Windows 不分大小寫) | R10 | `test/unit-mZip.test.mjs` TG08–TG10 | 已套:`src/mZip.mjs` |
| `m7z.zipFile`、`zipFolder` 之來源解析為絕對路徑後交給 7z(壓縮檔內以來源名稱起始,與來源寫法無關;README〈Breaking changes〉) | R10 | `test/unit-m7z.test.mjs` TG08、TG09、MZ18 | 已套:`src/m7z.mjs` `zip()` |
| `m7z.unzip` 之壓縮檔與輸出路徑解析為絕對路徑後交給 7z(README〈Breaking changes〉) | R10 | `test/unit-m7z.test.mjs` MZ19;解壓落點守門 MZ11、MZ20 | 已套:`src/m7z.mjs` `unzip` |
| `mZip` 之單檔項目名與資料夾根目錄名取解析後來源路徑之末段;根目錄為來源時無根目錄項(README〈Breaking changes〉) | R10 | `test/unit-mZip.test.mjs` ZF14、ZD11、ZD12 | 已套:`src/mZip.mjs` `zipFile`、`zipFolder` |
| `zipFolder` 遞迴列舉來源資料夾之全部層級(wsemi 1.9.80 起省略第 2 參數即窮舉) | R9 | `test/unit-mZip.test.mjs` ZD10、ZD01;`test/unit-zipStream.test.mjs` ED02、EQ01–EQ04 | 已套:`src/mZip.mjs` 與凍結對照檔 `test/tools/mZipV1047.mjs` 皆 `fsTreeFolder(fpSrc)` |
| `zipFolder`(mZip、m7z)之來源內含指向資料夾之連結(junction、目錄符號連結、掛載點型目錄連結)或懸空連結時整批 reject 固定訊息(不帶路徑),指向檔案之連結照收內容,指向處判不出之連結與實際位置判不出之子資料夾亦 reject;檢查於建立任何資料夾前(README〈Breaking changes〉) | R13 | `test/unit-srcLinks.test.mjs` S01–S16、`test/unit-zipStream.test.mjs` ER08 | 已套:`src/chkSrcLinks.mjs`(1.0.114;晚於 1.0.114 起以 wsemi `useLinkKind` 判定)、`src/mZip.mjs`、`src/m7z.mjs` |
| posix 之來源檔名含反斜線時 `mZip.zipFolder` 之項目名保留反斜線(只轉路徑分隔字元),正規化後重名者 reject;`mZip.unzip` 與 `readZip`／`listEntries` 之項目名反斜線一律轉 `/`(README〈Breaking changes〉) | R14 | `test/unit-entryName.test.mjs` E01–E05(posix 以 `test/tools/posixProbe.mjs` 替身模擬) | 已套:`src/mZip.mjs`(1.0.114) |
| opt 之讀取與檢測單一擁有者 `src/readOpt.mjs`(`pw`、`level`、`type` 給了而無效即 reject 固定字串;`null`、`undefined` 取預設;opt 非一般物件 reject;`filename` 以 `isestr`、記憶體來源以 `isu8arr`、來源以 `fsExists`＋`fsIsFile`／`fsIsFolder`;README〈Breaking changes〉) | R11 | `test/unit-inputCheck.test.mjs` IC01–IC13、`test/unit-zipRead.test.mjs` P04e、P04g;變異 M24–M33、M54–M57 | 已套:`src/readOpt.mjs`、`src/mZip.mjs`、`src/m7z.mjs` |
| 取代目標之種類(壓縮目標為檔案、解壓目標為資料夾,種類不合與連結一律 reject,先於任何建立、刪除、改名與寫出)、7z 補名後之實際落點檢查、目標含 NUL 先於建立上層資料夾即拒、備份與暫存之刪除經 wsemi 安全刪除函數並檢查結果(README〈Breaking changes〉) | R12、R5 | `test/unit-targetKind.test.mjs` TK01–TK13、`test/unit-replaceTarget.test.mjs` RT17、RT22–RT25;變異 M34–M43 | 已套:`src/replaceTarget.mjs` |
| 取代目標之改名:檔案先以 wsemi `fsRenameFileSafe` 覆蓋取代,失敗再移開再就位;資料夾移開再就位;短暫占用有界重試,最終失敗 reject `failed to replace fpTar`(帶原錯誤碼),還原失敗不蓋掉原錯誤、備份保留(README〈Breaking changes〉);流程由本套件組合 wsemi 單步改名,不用其整合之覆蓋選項(理由見 R5) | R5 | `test/unit-busyTarget.test.mjs` B01–B11、`test/unit-mZip.test.mjs` TG04、`test/unit-m7z.test.mjs` TG04、`test/unit-replaceTarget.test.mjs` RT23–RT25 | 已套:`src/replaceTarget.mjs`(1.0.114) |
| 長檔名:暫存與備份名稱之目標名部分依 UTF-8 位元組截短(不切斷碼位),整名不超過 255 位元組;磁碟區 GUID(`\\?\Volume{…}`)與裝置命名空間(`\\.\`)形式之目標換算為磁碟機形式(換算不到者以原生改名寫出,暫存與備份殘留) | R5 | `test/unit-longName.test.mjs` L01–L07、`test/unit-busyTarget.test.mjs` B06 | 已套:`src/replaceTarget.mjs`(1.0.114;晚於 1.0.116 起截短經 wsemi `strleft` 之 `opt.byUtf8Bytes`) |
| 壓縮寫出側串流、項目大小已知、產物不變、關閉與失敗處理 | R1–R5 | `test/unit-zipStream.test.mjs`、`test/unit-mZip.test.mjs` | 已套 |

## 測試

- `npm test`(`mocha --parallel "test/*.test.mjs" --timeout 180000`):2026-12-19(本機 Windows、wsemi 1.9.117、7-Zip 26.01)連跑 3 次皆 301 案通過、5 案略過(SP06 與 S08 需建立檔案符號連結之權限;ED04、ED07 需 `WZIP_TEST_BIG=1`);ESLint(`npx eslint --ext .mjs src test`)0 錯誤;變異:`src/chkSrcLinks.mjs` 之改動行 22 項 21 轉紅、1 項等價;`test/tools/mutateReplaceTarget.mjs` M1–M61 於 2026-12-18 全數轉紅(`src/replaceTarget.mjs` 其後未改).

- 第 1370 項下游之驗證(2026-12-19,wsemi 1.9.118):`npm test` 連跑 2 次皆 302 案通過、5 案略過;ESLint(`src`、`test`)0 錯誤;改動行之機械變異 14 項全轉紅;改版前之自寫截短與 `strleft` 逐值對拍於呼叫端範圍(上限 214～229)0 相異.

## 已知缺口與待辦

- 讀取側(`unzip` 整檔讀入、單項須放得進記憶體)見規則帳本 R8.
- 同一路徑與位於其內之判定依 Node 之 `path.relative`(Windows 下以小寫比較):小寫相同而檔案系統視為不同之檔名亦視為同一路徑(接受,見規則帳本 R10).
- posix 上來源含「符號連結後接 `..`」時,`path.resolve` 之字面解析與作業系統之解析可能指向不同資料夾(未實測).
- 清理(備份與暫存之刪除)失敗時殘留於目標同層(名稱含 `.wzip-old-`、`.wzip-tmp-`),不使呼叫失敗(R12 已知限制).
- 位置判定之實體路徑換算為本套件自行實作(`realPathOf`);wsemi `isPathInside(…, { real: true })` 與 `fsRealPath` 對懸空連結之結果與本套件不同,未改用;`realPathOf` 與改名之間有極短空窗(跨行程,R12 已知限制⑦).
- `m7z` 補 `.7z` 之規則(目標檔名不含 `.` 時補)為對 7-Zip 26.01 之實測(R12 已知限制⑥);7z 升版後 MZ21 轉紅即須重驗.
- `zipFolder` 之來源連結檢查與寫出各列舉一次,其間來源被他行程變動不受檢查涵蓋(R13).
- 換算不到磁碟機形式之目標(磁碟區 GUID 根下、無磁碟代號之磁碟區):寫得出,暫存與備份殘留(R5).
- 未測:指向檔案之真實符號連結(本機無建立權限,以 `lstat` 替身代之)、`realpathSync.native` 因權限不足而失敗之別名(退回字面判定,不致比字面判定更寬)、Linux/macOS 實跑(posix 檔名以替身模擬).
- `dist/` 為發布時自動產製,本輪未重建.
