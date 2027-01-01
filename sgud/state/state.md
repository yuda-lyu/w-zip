# 狀態(現況)

本檔記當前已開發功能之最新狀態:各功能做到哪裡、對應之規則帳本條目與測試檔、已知缺口與待辦、最近一次驗證或發布之版本.只記現況,不寫過程(過程見經驗檔).更新:2027-01-01.

- 套件:`w-zip`(zip 與 7z 之壓縮與解壓縮);`package.json` 版本 1.0.126;依賴 wsemi `^1.9.137`、`@zip.js/zip.js` `^2.27.0`,開發依賴 w-package-tools `^1.1.51`.晚於 1.0.125 之行為改動見 README〈Breaking changes〉末段;晚於 1.0.126 者只有註解與測試(〈測試〉第一段),行為不變.
- 指引文件:`sgud/rule/rulebook.md`(規則帳本)、`sgud/exp/experience.md`(經驗)、本檔、`sgud/feedback/feedback.md`.

## 功能與規則對照

| 功能 | 規則帳本 | 測試檔 | 狀態 |
|---|---|---|---|
| 路徑「位於其內」之判定(目標安全檢查、暫存與既有目標之排除)一律經 wsemi `isPathInside`(基準夾本身亦為內者用 `opt.includeSelf`);解壓與讀取之項目名逃逸檢查由 zip.js | R10 | `test/unit-replaceTarget.test.mjs` RT01–RT22、`test/unit-mZip.test.mjs` UZ06、UZ10、`test/unit-zipRead.test.mjs` P04f;變異 `test/tools/mutateReplaceTarget.mjs` M1–M23 | 已套:`src/replaceTarget.mjs` `isSameOrInside` |
| 目標為磁碟或分享之根者 reject,含 `\\?\C:\`、`\\.\`、`\\?\UNC\伺服器\分享` 之寫法與經連結指到者(README〈Breaking changes〉) | R10 | `test/unit-landing.test.mjs` LD08、LD09;變異 M164 | 已套:`src/replaceTarget.mjs` `isRoot`(刻意不改用 wsemi `fsIsRoot`,理由見 R10 該列;故掛載於資料夾之磁碟區與 `\\?\GLOBALROOT\…` 之磁碟區根不在拒收之列) |
| 目標與來源、工作目錄之位置判定於字面路徑與實體路徑(`realPathOf`:連結、8.3 短名、subst 磁碟與 Windows 本機管理共用〔`\\localhost\C$` 等〕換算;不存在之尾段接回最近之既存上層;換算不出之層以上不論何種錯誤碼皆照舊往上層找至換算得出者;自訂共用名、遠端網路磁碟與無磁碟機代號之磁碟區內之項目換算不出)各判一次,並另以檔案識別(wsemi `fsIsSameFile`:`dev` 與 `ino`)比對路徑比對認不出者(來源以原字串取;硬連結亦視為同一檔),祖先為連結之別名不得繞過;`mZip.zipFolder`、`m7z.zipFolder` 排除位於來源內之既有目標與暫存時,目標與暫存先換算為來源之字面寫法(`inFrame`)(README〈Breaking changes〉) | R10 | `test/unit-pathAlias.test.mjs` PA01–PA11、PA16、PA18、PA20–PA30;變異 M44–M49、M58–M61、M72、M75、M87–M90、M96、M98–M105 | 已套:`src/replaceTarget.mjs`、`src/mZip.mjs`、`src/m7z.mjs` |
| `m7z` 壓縮之實際落點(`getLanding`:不含 `.` 者補 `.7z`,Windows 去除尾端之點與空白)於產出前決定並檢查;`zipFolder` 排除該處之既有目標;結果以 `fpTar` 給出實際產出之絕對路徑(README〈用法〉、〈Breaking changes〉) | R10、R12 | `test/unit-landing.test.mjs` LD01–LD03、LD10、LD11、LD13(六個對外函數之目標末段為 Windows 不保留之名稱者)、`test/unit-m7z.test.mjs` MZ21、`test/unit-pathAlias.test.mjs` PA09;變異 M50–M53、M156–M158 | 已套:`src/m7z.mjs`、`src/replaceTarget.mjs` |
| 交給 7z 之參數:路徑含 `*`、`?` 者照字面處理;執行檔存設定當下之絕對路徑;7z 之失敗不以錯誤值之真假判定(README〈Breaking changes〉) | R17 | `test/unit-m7zArgs.test.mjs` MA01–MA09;變異 M139、M171–M176 | 已套:`src/get7zArgs.mjs`、`src/m7z.mjs` |
| 不改 zip.js 之全域設定,逐次關閉 web worker(README〈Breaking changes〉) | R1 | `test/unit-m7zArgs.test.mjs` MA10;變異 M177 | 已套:`src/mZip.mjs` |
| 目標之上層資料夾由本次建立者不收入壓縮檔,失敗時移除其中仍為空者(README〈Breaking changes〉) | R5 | `test/unit-srcScope.test.mjs` SV01、`test/unit-landing.test.mjs` LD04、LD05、`test/unit-m7zArgs.test.mjs` MA06;變異 M159–M161 | 已套:`src/replaceTarget.mjs`、`src/m7z.mjs` |
| 檔案系統之原生錯誤不外拋:寫出側(含寫入已開啟之檔案時磁碟滿等)為 `failed to replace fpTar`,讀來源檔案為 `can not read the state of fpSrc`,皆帶 `code`(README〈Breaking changes〉) | R5、R15 | `test/unit-landing.test.mjs` LD06、LD07、LD12、`test/unit-srcScope.test.mjs` SV06、SV07、`test/unit-zipStream.test.mjs` ER03、ER04、ER10;變異 M162、M163、M196、M197 | 已套:`src/replaceTarget.mjs` `hidePath`、`src/mZip.mjs` `rejectSrc` |
| `mZip.zipFolder` 排除既有目標以同一路徑判定(Windows 不分大小寫) | R10 | `test/unit-mZip.test.mjs` TG08–TG10 | 已套:`src/mZip.mjs` |
| `m7z.zipFile`、`zipFolder` 之來源解析為絕對路徑後交給 7z(壓縮檔內以來源名稱起始,與來源寫法無關;README〈Breaking changes〉) | R10 | `test/unit-m7z.test.mjs` TG08、TG09、MZ18 | 已套:`src/m7z.mjs` `zip()` |
| `m7z.unzip` 之壓縮檔與輸出路徑解析為絕對路徑後交給 7z(README〈Breaking changes〉) | R10 | `test/unit-m7z.test.mjs` MZ19;解壓落點守門 MZ11、MZ20 | 已套:`src/m7z.mjs` `unzip` |
| `mZip` 之單檔項目名與資料夾根目錄名取解析後來源路徑之末段;根目錄為來源時無根目錄項(README〈Breaking changes〉) | R10 | `test/unit-mZip.test.mjs` ZF14、ZD11、ZD12 | 已套:`src/mZip.mjs` `zipFile`、`zipFolder` |
| `zipFolder` 遞迴列舉來源資料夾之全部層級(wsemi 1.9.80 起不給 `levelLimit` 即窮舉) | R9 | `test/unit-mZip.test.mjs` ZD10、ZD01;`test/unit-zipStream.test.mjs` ED02、EQ01–EQ04 | 已套:`src/chkSrcLinks.mjs` `treeSrc` 與凍結對照檔 `test/tools/mZipV1047.mjs` 皆不給 `levelLimit` |
| `zipFolder`(mZip、m7z)之來源內含指向資料夾之連結(junction、目錄符號連結、掛載點型目錄連結)或懸空連結時整批 reject 固定訊息(不帶路徑),指向檔案之連結照收內容,指向處判不出之連結亦 reject(子資料夾讀不到者見 R15 該列);含 FIFO、socket、裝置者亦整批 reject 其固定訊息;檢查於建立任何資料夾前(README〈Breaking changes〉) | R13 | `test/unit-srcLinks.test.mjs` S01–S21、`test/unit-zipStream.test.mjs` ER08 | 已套:`src/chkSrcLinks.mjs`(1.0.114;晚於 1.0.114 起以 wsemi `useLinkKind` 判定)、`src/mZip.mjs`、`src/m7z.mjs` |
| posix 之來源檔名含反斜線時 `mZip.zipFolder` 之項目名保留反斜線(只轉路徑分隔字元),正規化後位置相同者(含檔案與資料夾)與還原不了之名稱(以反斜線結尾等)於寫出前 reject;`mZip.unzip` 與 `readZip`／`listEntries` 之項目名反斜線一律轉 `/`(README〈Breaking changes〉) | R14 | `test/unit-entryName.test.mjs` E01–E05、`test/unit-srcScope.test.mjs` SV08、SV09(posix 以 `test/tools/posixProbe.mjs` 替身模擬);變異 M165–M170、M178 | 已套:`src/mZip.mjs`、`src/chkNames.mjs` |
| opt 之讀取與檢測單一擁有者 `src/readOpt.mjs`(`pw`、`level`、`type` 給了而無效即 reject 固定字串;`null`、`undefined` 取預設;opt 非一般物件 reject;`filename` 以 `isestr`、記憶體來源以 `isu8arr`、來源以 `fsExists`＋`fsIsFile`／`fsIsFolder`;README〈Breaking changes〉) | R11 | `test/unit-inputCheck.test.mjs` IC01–IC14、`test/unit-zipRead.test.mjs` P04a、P04b(訊息不帶輸入值)、P04e、P04g;變異 M24–M33、M54–M57、M198、M199 | 已套:`src/readOpt.mjs`、`src/mZip.mjs`、`src/m7z.mjs` |
| 取代目標之種類(壓縮目標為檔案、解壓目標為資料夾,種類不合與連結一律 reject,先於任何建立、刪除、改名與寫出)、7z 補名後之實際落點檢查、目標含 NUL 先於建立上層資料夾即拒、備份與暫存之刪除經 wsemi 安全刪除函數並檢查結果(README〈Breaking changes〉) | R12、R5 | `test/unit-targetKind.test.mjs` TK01–TK13、`test/unit-replaceTarget.test.mjs` RT17、RT22–RT25;變異 M34–M43 | 已套:`src/replaceTarget.mjs` |
| 目標之狀態讀不到(權限、占用、開檔數過多等,非不存在)時不當成不存在或種類不合:入口與實際落點 reject `can not read the state of fpTar`,取代前之備份判定 reject `failed to replace fpTar`,系統有提供錯誤碼時帶於 `code`,既有目標不變;目標、來源、工作目錄之實體路徑讀不到者同樣 reject,不退回字面路徑;目標移開後才讀不到者還原至原位;目標任一段逾 255 個字元者於入口即拒(README〈Breaking changes〉) | R15、R10、R5 | `test/unit-targetKind.test.mjs` TK14–TK25、`test/unit-pathAlias.test.mjs` PA12–PA15、PA17、PA19;變異 M62–M71、M73、M74、M76–M80、M106–M108 | 已套:`src/replaceTarget.mjs` `getKind`、`getKindError`、`realPathOf`、`chkLayer`、`restoreOldFile`、`restoreOldFolder` |
| 解壓縮:不同項目落在同一位置(只差大小寫、原名不同而正規化後同名、檔案與資料夾同位置)、`mZip.unzip` 之沒有名稱之檔案項,於取代目標前 reject 固定訊息;沒有名稱之資料夾項(`./` 等)略過;`m7z.unzip` 於解壓前以 7z 列出項目判定,項目名稱含控制字元者 reject 固定訊息(README〈Breaking changes〉) | R16 | `test/unit-mZip.test.mjs` UZ11–UZ17、`test/unit-m7z.test.mjs` MZ22–MZ27;變異 M126–M152 | 已套:`src/placeEntry.mjs`、`src/mZip.mjs`、`src/m7z.mjs` |
| `mZip.unzip` 於寫出任何項目之前檢查全部項目名,任一段於執行之平台不可作檔名(Windows 之 `<>:"\|?*` 與控制字元,各平台之 NUL)者整批 reject 固定訊息;此類壓縮檔於 Windows 可改用 `m7z.unzip`(README〈Breaking changes〉) | R16 | `test/unit-entryName.test.mjs` E06–E10;變異 M180–M187 | 已套:`src/chkNames.mjs` `getEntryNameError`、`src/mZip.mjs` |
| 以相對路徑給定之來源於呼叫當下轉為絕對路徑,其後改變工作目錄不影響(八個入口;README〈Breaking changes〉) | R10 | `test/unit-srcCwd.test.mjs` CW01–CW05;變異 M188–M195 | 已套:`src/getAbsSrc.mjs`、`src/mZip.mjs`、`src/m7z.mjs` |
| 目標可否使用之檢查可於壓縮、解壓縮之前單獨執行:`m7z.checkTarget`、`mZip.checkTarget`(同步、不讀寫檔案內容,只看寫法;查不出錯誤者回空字串,否則回該入口會用之同一訊息;README〈用法〉) | R18 | `test/unit-checkTarget.test.mjs` CT01–CT07;變異 M200–M206 | 已套:`src/checkTargetForm.mjs`、`src/replaceTarget.mjs` `getTargetFormError` |
| `zipFolder`(mZip、m7z)不收本套件使用中之暫存(由名稱樣式、建立者之行程與變動時間辨認;含同行程另一份套件與他行程者),殘留者照收(README〈Breaking changes〉) | R4b | `test/unit-srcScope.test.mjs` SV02–SV05、`test/unit-replaceTarget.test.mjs` RT20、RT26、RT27、`test/unit-zipStream.test.mjs` ER09;變異 M10、M11、M118–M122、M153–M155 | 已套:`src/replaceTarget.mjs` `isActiveTemp`、`src/chkSrcLinks.mjs` `readSrc` |
| `zipFolder` 之來源資料夾或子資料夾讀不到狀態或內容時不得回成功而漏收內容或漏檢連結;列舉失敗,或列舉後複核讀不到子資料夾者 reject `can not read the state of fpSrc`(系統有提供錯誤碼時帶於 `code`),與含連結之訊息分開(README〈Breaking changes〉) | R15、R13 | `test/unit-srcLinks.test.mjs` S15、S17、S18、`test/unit-zipStream.test.mjs` ER08;`test/unit-srcState.test.mjs` SS01、SS02(已安裝之 wsemi 早於 1.9.128 時略過);變異 M81–M85、M91–M95 | 已套:列舉拋錯與複核讀不到之處置(`src/chkSrcLinks.mjs` `treeSrc`、`isBadLink`);單次讀不到狀態者由 wsemi 1.9.128 起之列舉拋錯(早於 1.9.128 者仍會漏收且回成功) |
| 取代目標之改名:檔案先以 wsemi `fsRenameFileSafe` 覆蓋取代,失敗再移開再就位;資料夾移開再就位;短暫占用有界重試,最終失敗 reject `failed to replace fpTar`(帶原錯誤碼),還原失敗不蓋掉原錯誤、備份保留;檔案目標以硬連結還原(不蓋掉他行程放入之項目);失敗而暫存或備份清不掉者,錯誤帶 `leftovers`(README〈Breaking changes〉);流程由本套件組合 wsemi 單步改名,不用其整合之覆蓋選項(理由見 R5) | R5 | `test/unit-busyTarget.test.mjs` B01–B12、`test/unit-targetKind.test.mjs` TK20、TK21、TK23、TK24、`test/unit-mZip.test.mjs` TG04、`test/unit-m7z.test.mjs` TG04、`test/unit-replaceTarget.test.mjs` RT23–RT25、RT28–RT30;變異 M109–M117 | 已套:`src/replaceTarget.mjs` |
| 長檔名:暫存與備份名稱之目標名部分依 UTF-8 位元組截短(不切斷碼位),整名不超過 255 位元組;磁碟區 GUID(`\\?\Volume{…}`)與裝置命名空間(`\\.\`)形式之目標換算為磁碟機形式(換算不到者以原生改名寫出,暫存與備份殘留) | R5 | `test/unit-longName.test.mjs` L01–L07、`test/unit-busyTarget.test.mjs` B06 | 已套:`src/replaceTarget.mjs`(1.0.114;晚於 1.0.116 起截短經 wsemi `strleft` 之 `opt.byUtf8Bytes`) |
| 壓縮寫出側串流、項目大小已知、產物不變、關閉與失敗處理 | R1–R5 | `test/unit-zipStream.test.mjs`、`test/unit-mZip.test.mjs` | 已套 |

## 測試

- 指令:`npm test`(`mocha --parallel "test/*.test.mjs" --timeout 180000`)、`npx eslint --ext .mjs src test`、`node test/tools/mutateReplaceTarget.mjs`、`node test/tools/mutateZip.mjs`.略過之案:SP06、S08 需建立檔案符號連結之權限;ED04、ED07 需 `WZIP_TEST_BIG=1`;PA23、S19、E09、CW05 只在 posix 成立.

- **kp2068(2027-01-01,wsemi 1.9.136〔2027-01-02 以 1.9.137 重跑同此數〕,zip.js 2.27.0,7-Zip 26.01)**:查證 `isRoot` 不改用 wsemi `fsIsRoot`、`getAbsSrc` 不改用 `fsGetAbsPath`(R10),補目標末段為 Windows 不保留之名稱之案(R12,LD13);`src/` 只改註解.`npm test` 全套 429 passing、0 failing、9 pending(SP06、S08 兩案、ED04、ED07、PA23、S19、E09、CW05).
- **目標檢查獨立成函數(2026-12-31,wsemi 1.9.132,zip.js 2.27.0,7-Zip 26.01)**:`checkTarget`(R18)、`opt.pw` 含 NUL 之訊息(R11)、工作目錄已不存在時之處置與非 Windows 上來源含 `..` 者取作業系統所指之處(R10).`npm test` 全套 428 passing、0 failing、9 pending(SP06、S08 兩案、ED04、ED07、PA23、S19、E09、CW05).逐項改回:受影響之 M6–M9、M24–M26、M40、M44、M47–M49、M56、M99、M100、M157、M188、M191、M194、M195、M200–M206 皆轉紅.Linux 容器(無 7z)另跑受影響之 9 個測試檔,皆無失敗.
- **zp1892 第二輪(2026-12-30,wsemi 1.9.131,zip.js 2.27.0,7-Zip 26.01)**:名稱不可用之項目、相對路徑之解析時點、寫出途中之系統錯誤、固定字串(R5、R10、R11、R16).`npm test` 全套 420 passing、0 failing、8 pending(SP06、S08 兩案、ED04、ED07、PA23、S19、E09).逐項改回:受影響與新增之 M20、M26、M27、M30、M55–M57、M162、M163、M180–M199 與 `mutateZip` 全表皆轉紅;其餘 M 項為第一輪之結果.機械變異 56 項,55 項轉紅,1 項等價.離線 Linux 容器(Node 24):`unit-entryName`、`unit-srcCwd`、`unit-landing`、`unit-zipRead` 0 failing,修前原始碼 16 failing;其餘 13 個測試檔除〈已知缺口與待辦〉所列 6 案外 0 failing(需 7-Zip 之案略過).
- **zp1892 第一輪(2026-12-30,wsemi 1.9.130,zip.js 2.27.0,7-Zip 26.01)**:外審兩件之修正(R1、R4b、R5、R10、R12–R17).`npm test` 全套 399 passing、0 failing、7 pending(SP06、S08 兩案、ED04、ED07、PA23、S19).逐項改回 M1–M179(M86 除外)與 `mutateZip` 全表皆轉紅;機械變異抽樣 200 項,188 項轉紅,其餘 12 項補案或由未選之既有案轉紅 9、等價 3. 新增之案對修前原始碼皆轉紅(只驗新函數之 SV05、MA01–MA04 除外,修前沒有該函數).posix 之檔名(反斜線、非 UTF-8、`*`、`?`)另於離線 Linux 容器(Node 24)以真檔案系統實測新舊兩版.Linux 版 7-Zip 未實測.

- 目標狀態與實體路徑讀不到(R15)之驗證(2026-12-25,wsemi 1.9.124,7-Zip 26.01):只跑受影響之測試檔,未跑全套——`unit-targetKind` 26、`unit-pathAlias` 23、`unit-replaceTarget` 25、`unit-busyTarget` 17、`unit-longName` 22、`unit-m7z` 41、`unit-mZip` 46、`unit-inputCheck` 13、`unit-srcLinks` 34、`unit-zipStream` 26、`unit-entryName` 5、`unit-zipRead` 49 案通過,0 失敗,8 案略過(5 案同上,`unit-srcState` 3 案待 wsemi 1.9.128);變異 M1–M96 共 96 項全數轉紅;`realPathOf` 最近一次改動(換算不出之層以上不論何種錯誤碼皆往上層退)後重跑者為 `unit-pathAlias`、`unit-replaceTarget`、`unit-busyTarget`、`unit-targetKind`、`unit-longName` 與變異 M44–M49、M58–M61、M71–M80、M87–M90、M96,其餘為該次改動前之結果;修前原始碼 TK20 兩式、PA12–PA15、PA17、PA18、S17、ER08 轉紅,PA20–PA22、S15、S18 各於其對應之改動前之原始碼轉紅.以子資料夾讀不到即拋錯之 wsemi(1.9.128 之行為)另跑 `unit-pathAlias`、`unit-srcLinks`、`unit-srcState`、`unit-targetKind` 與 ER08,皆 0 失敗且 SS01、SS02 有執行.

- 檔案識別、解壓項目同一位置、還原與殘留(R10、R16、R5、R4b、R13)之驗證(2026-12-26,wsemi 1.9.124,7-Zip 26.01):其後以 `npm test` 跑全套:357 passing、0 failing、10 pending(3 案待 wsemi 1.9.128,其餘為本機權限、平台或大檔開關所限);逐檔結果——`unit-pathAlias` 30、`unit-targetKind` 29、`unit-replaceTarget` 31、`unit-busyTarget` 18、`unit-longName` 22、`unit-m7z` 45、`unit-mZip` 53、`unit-inputCheck` 13、`unit-srcLinks` 36、`unit-zipStream` 26、`unit-entryName` 5、`unit-zipRead` 49 案通過,0 失敗,10 案略過(8 案同上,PA23、S19 只在 posix 成立);變異 M1–M147 全數轉紅(M58、M104 初次存活,補 PA30 與 PA24 之格後轉紅);其後 `src/placeEntry.mjs` 與 `mZip.unzip` 再改(原名之比對、資料夾項之略過),改後重跑者為 `unit-longName`、`unit-srcLinks`、`unit-srcState` 以外之各檔(皆 0 失敗)與變異 M126–M152(皆轉紅;M133 因該次改動一度存活,MZ23 補試寫次數之斷言後轉紅).Linux(離線容器,Node 24):PA23–PA29、S19–S21 於現行原始碼 10 案皆通過,於改動前之原始碼除對照案 PA26 外 9 案皆轉紅;`unit-mZip` 之 UZ07、UZ10–UZ17 於分大小寫之磁碟 9 案皆通過.ESLint(`src`、`test`)0 錯誤.

- wsemi 1.9.128 之驗證(2026-12-26,以其發布前之編譯複本代換,7-Zip 26.01,逐檔執行):全部 13 個測試檔 361 passing、0 failing、7 pending(SS01、SS02、TK26 有執行;略過者為本機權限、平台或大檔開關所限);`src` 不須改.
- `m7z.unzip` 之失敗改與其他入口相同(R5)之驗證(2026-12-27,wsemi 1.9.128,7-Zip 26.01):`npm test` 361 passing、0 failing、7 pending;改回轉為字串者使 9 案轉紅(TK14、TK16、PA12、B07 等).

## 已知缺口與待辦

- 來源子資料夾單次讀不到狀態時之漏收與漏檢(R15 已知限制③):只見於 wsemi 早於 1.9.128 者;1.9.128 起 SS01、SS02、TK26 自動啟用,PA15 之期望值自動改用新版者.
- Windows 上其他程式開不了之目標名稱(尾端為點或空白、無副檔名之保留裝置名)於產出前拒收,其訊息同取代失敗,看不出是名稱之問題(R12 已知限制⑧).
- 檔案系統不提供檔案識別(`ino` 為 0)者,路徑比對認不出之別名(無磁碟機代號之磁碟區內之項目以兩種寫法給定、換算不出之層本身為連結或 8.3 短名等)仍看不出(R10 已知限制).
- 目標位於來源資料夾內時,殘留之 `.wzip-old-` 項目與已非使用中之 `.wzip-tmp-` 資料夾會被後一次 `zipFolder` 收入,須先刪除;不只以名稱排除(使用者名稱相似之項目會漏收而無訊息;R4b,README 已載).
- 讀取側(`unzip` 整檔讀入、單項須放得進記憶體)見規則帳本 R8.
- 同一路徑與位於其內之判定依 Node 之 `path.relative`(Windows 下以小寫比較):小寫相同而檔案系統視為不同之檔名亦視為同一路徑(接受,見規則帳本 R10).
- posix 上**目標**寫成「連結後接 `..`」時,依字面消去 `..` 後之位置寫出,不是作業系統所指之位置(來源則取作業系統所指者,CW05);檢查與寫出為同一處,不會取代未檢查過之項目.
- 清理(備份與暫存之刪除)失敗時殘留於目標同層(名稱含 `.wzip-old-`、`.wzip-tmp-`),不使呼叫失敗(R12 已知限制).
- 位置判定之實體路徑換算為本套件自行實作(`realPathOf`);wsemi `isPathInside(…, { real: true })` 與 `fsRealPath` 對懸空連結之結果與本套件不同,未改用;`realPathOf` 與改名之間有極短空窗(跨行程,R12 已知限制⑦).
- `m7z` 補 `.7z` 之規則(目標檔名不含 `.` 時補)為對 7-Zip 26.01 之實測(R12 已知限制⑥);7z 升版後 MZ21 轉紅即須重驗.
- `m7z.zipFolder` 之 7z 起動後才由同行程他呼叫建立之暫存無從排除(R4b 已知限制).
- `zipFolder` 之來源於寫出前列舉一次,其後被他行程變動者不受檢查涵蓋;`m7z` 由 7z 自行列舉,其間新增者仍可能收入(R13).
- 資料夾數多時列舉耗時由 wsemi `fsTreeFolder` 累積結果之方式主導(R13 已知限制;由 wsemi 處理).
- 於 Linux 執行測試時既有 6 案不通過,屬測試未分平台:`unit-longName` L01、L02(各兩案)與 L07(檔名逾 255 位元組上限)、`unit-targetKind` TK25(過長名稱之上層尚不存在時,Linux 於寫出時才以 `failed to replace fpTar`、`code` 為 `ENAMETOOLONG` 拒絕,無殘留).
- `test/unit-zipRead.test.mjs`、`test/unit-mZip.test.mjs` 以 `equal` 直接比對 `readEntry` 之文字結果;`readEntry` 若誤回 `Uint8Array`,這些案失敗時展開差異而使測試行程記憶體逾 4 GB(以改壞 `type` 預設值實測).改動 `opt.type` 之預設值或回傳型態時,先單跑 `test/unit-inputCheck.test.mjs`(IC11 直接驗型態,不展開差異).
- Linux 版 7-Zip 未實測:`*`、`?` 檔名之參數只驗到所交出之內容(R17 已知限制).
- 換算不到磁碟機形式之目標(磁碟區 GUID 根下、無磁碟代號之磁碟區):寫得出,暫存與備份殘留(R5).
- 未測:指向檔案之真實符號連結(本機無建立權限,以 `lstat` 替身代之)、取實體路徑時回 `EISDIR` 與不存在以外錯誤碼之特殊磁碟(R15 已知限制②)、對其內每一層皆換算不出(`EISDIR`)之真實檔案系統(以替身代之,PA20–PA22)、以無磁碟機代號之真實磁碟區為來源之整次壓縮(以替身代之,PA18)、macOS 實跑、分大小寫之磁碟上之 `m7z.unzip`;Linux 只跑過 `unit-pathAlias`、`unit-srcLinks` 之 posix 限定案與 `unit-mZip` 之解壓項目各案.
- `dist/` 為發布時自動產製,本輪未重建.
