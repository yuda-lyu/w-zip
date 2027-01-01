# 規則帳本

本檔為套件設計與開發階段之規則帳本,為要求程式碼須長成什麼樣,或由規格產出之測試(項目/說明/流程)有哪些,包含軸、單一擁有者、已知限制、破壞性變更紀錄,以及對應是哪些測試檔案或指令等,由agent自行編列、擴充與維護.

## 分冊索引

2026-12-26 起依類型分冊(只搬移,條號、節號、標題與內容不變).他處所引之「rulebook.md 之某條」依下表找到所在之檔.新增規則時編號續用、寫入所屬分冊,並更新本表.

| 檔 | 內容 | 條號或節 |
|---|---|---|
| `rulebook.md`(本檔) | 總說明、壓縮寫出側之記憶體與產物、輸入空間表、列舉層數、讀取側盤點、opt 讀取、變更紀錄 | R1～R4、R4b、R6、R7、R9、R8、R11、〈變更紀錄〉 |
| `rulebook_path.md` | 不同項目落在同一位置、來源內連結、反斜線與還原不了之名稱、路徑判定與逃逸檢查、交給 7z 之參數 | R16、R13、R14、R10、R17 |
| `rulebook_target.md` | replaceTarget 機制、目標種類與落點、狀態讀不到、執行前只看寫法之檢查 | R5、R12、R15、R18 |

## R1 壓縮寫出側不得整包組於記憶體(記憶體用量不隨總容量增加)

- 規格來源:`建議w-zip調整.md`(Gitea issue #10)「zipFolder(與 zipFile)改以串流寫出…各檔以…分段讀取加入,記憶體用量不隨總容量增加」.
- 規則:`zipFile`/`zipFolder` 一律經 `writeZip`(`Writable.toWeb(fs.createWriteStream(fpOut))` 接 `ZipWriter`)寫出;來源檔案一律經 `addFile`(`createFileReader` 分段讀取)加入.寫出側不得使用 `Uint8ArrayWriter`、不得 `fs.writeFileSync` 整包寫、來源側不得 `fs.readFileSync`/`Uint8ArrayReader` 整檔讀入.
- 盤點指令與站點全集(2026-10-20,`src/mZip.mjs`):

  | 指令 | 站點 | 判準 |
  |---|---|---|
  | `Grep "Uint8ArrayWriter" src/mZip.mjs` | `unzip` 之 `entry.getData(new Uint8ArrayWriter())`、`readEntry` 之 `type:'u8'` | 讀取側,見 R8,刻意不套(本輪不改) |
  | `Grep "readFileSync\|writeFileSync" src/mZip.mjs` | `unzip` 之 `fs.readFileSync(fpSrc)`(整個壓縮檔)與 `fs.writeFileSync(p, u8)`(整個項目) | 讀取側,見 R8,待處理(未套) |
  | `Grep "new ZipWriter" src/mZip.mjs` | 僅 `writeZip` 1 處 | 已套 |
  | `Grep "zipWriter.add" src/mZip.mjs` | `zipFolder` 之目錄項(無內容)、`addFile` 之檔案 | 已套 |

- 規則(2026-12-30 起):不以 zip.js 之 `configure` 設定,改於每次建立讀寫元件時給 `useWebWorkers: false`(`writeZip`、`unzip`、`readZip` 三處,值取自 `src/mZip.mjs` 之 `useWebWorkers`):`configure` 為全域設定,載入本套件即改掉同行程其他使用者之設定,他人改回者亦會使本套件用起 web worker.盤點:`git grep -nE "configure|useWebWorkers" -- src`(`configure` 只出現於註解).測試:`unit-m7zArgs.test.mjs` MA10(`test/tools/wiringWorkers.mjs`:他人開啟 web worker 時本套件各函數建立 0 個,其後他人直接使用仍會建立);變異 M177.
- 對應測試:`test/unit-zipStream.test.mjs` MEM01(zipFolder 64→256 MB)、MEM02(zipFile 64→256 MB)、MEM03(zipFolder+密碼 384 MB)、ED04(選用 `WZIP_TEST_BIG=1`,單檔 2 GiB+1 位元組);指令 `npx mocha --no-parallel test/unit-zipStream.test.mjs --timeout 180000 --grep MEM`.
- 變異:`node test/tools/mutateZip.mjs [M編號]`(M1–M7、M9,各自須使至少一條測試轉紅;M8 於 2026-12-30 移除,使用中之暫存之排除改由 `mutateReplaceTarget.mjs` M10、M11、M118–M122 驗;2026-10-20 全數轉紅:M1 輸出整包組於記憶體→MEM01–03 等、M2 輸入整檔讀入→MEM02 等、M3 不關閉讀取代號、M4 不 destroy、M5 不等 close、M6 未知大小串流→EQ01、M7→ED06、M8→ER09、M9→ER10).`src/mZip.mjs` 改動後樣式可能不再命中而丟錯,須同步更新該工具之樣式;變異版之相對匯入由工具一律改指 `src/`,新增匯入不需改工具.

## R2 項目大小須於加入前已知(產物不變:不得強制 zip64)

- 規則:加入檔案項目之 Reader 須帶 `size`(`createFileReader` 之 `init` 設定);不得以無大小之 `ReadableStream` 加入.
- 對應測試:EQ01(逐位元組相同)、EQ02/EQ03(`zip64` 欄位與舊產物相同,`summEntries`);變異 M6 須轉紅.

## R3 產物不變:以凍結之 1.0.47 為對照

- 規則:`test/tools/mZipV1047.mjs` 為 1.0.47(`967736a`)之 `src/mZip.mjs` 原樣凍結,其相依 `checkLevel.mjs`、`replaceTarget.mjs` 亦原樣凍結為同資料夾之 `checkLevelV1047.mjs`、`replaceTargetV1047.mjs`(僅 import 路徑不同),**三檔皆不得修改**(唯一例外:`mZipV1047.mjs` 之 `fsTreeFolder` 之層數參數隨 wsemi 之變更同步,2026-11-17 由 `null` 改 `4294967295`、2026-11-26 由 `4294967295` 改為省略第 2 參數,見 R9,皆僅傳值之變更,語意仍為窮舉全部層級).無密碼:凍結時間下新舊產物逐位元組相同;有密碼:結構(`summEntries`)相同、互相可解、錯誤密碼 reject、7z 可解.
- 對應測試:EQ01–EQ05.已知差異:無(項目時間取壓縮當下,與舊版相同,EQ05).
- 若 zip.js 升版使 EQ01 紅:先確認新舊於同一 zip.js 下是否仍相同(兩者同用一份 zip.js,理應相同);不同則為本套件寫出行為改變,須回查.

## R4 檔案代號與串流之關閉(成功與失敗路徑)

- 規則:`addFile` 於加入失敗時須關閉讀取代號且 reject 原始錯誤(不得被關閉錯誤取代);`createFileReader.close()` 冪等;`writeZip` 之 `catch` 必 `stream.destroy()`、`finally` 必 `await closed`(確認 `'close'` 後才返回).
- 對應測試:ER01(寫出中途失敗)、ER02(既有目標壓縮檔位元組不變)、ER03(讀取來源中途失敗)、ER04(來源無法開啟)、ER05(成功)、ER06(前置檢查失敗不開串流)、ER07(同時多個與同一目標並發)、ED03(3000 檔);ER08(`fun` 拋出壓縮器以外之錯誤,串流仍關閉);ER10(讀取失敗又關閉失敗時為原始錯誤);ER11(關閉後才改名);ER12(結束階段失敗).變異 M3(不關閉讀取代號)、M4(不 destroy)、M5(不等 close)、M9(關閉錯誤覆蓋原始錯誤)須轉紅.

## R4b 同行程並發之暫存排除與虛擬檔案

- 規則(2026-12-30 起):`mZip.zipFolder`、`m7z.zipFolder` 壓縮來源時須排除其內**使用中**之暫存資料夾,不只自己的,亦不限同一份模組或同一行程.由名稱辨認,單一擁有者為 `src/replaceTarget.mjs` 之 `isActiveTemp(fd)`:①名稱合於 `RE_TEMP`(`genName` 所產生之完整樣式:`.wzip-tmp-<pid>-<13 位毫秒時間>-<隨機碼>` 結尾);且②樣式內之行程仍在(wsemi `isPidAlive`),或其本身或第一層內容於 10 分鐘(`MS_RECENT`)內有變動,或讀不到.兩個 `zipFolder` 經 `src/chkSrcLinks.mjs` 之 `readSrc` 取得:`items` 不含使用中之暫存與其內容,`temps` 為其路徑.
  - 不以模組內之變數登記(原 `activeTemps`,已移除):同行程載入兩份本套件(原始碼與打包檔、不同版本)時彼此看不到,他份未完成之內容會被收入或使壓縮失敗(SV02).
  - 與殘留之處置不相反:行程已結束且久未變動者為殘留,照來源之一般內容收入(SV03);不只看名稱,名稱相似而不合樣式者為使用者之資料(SV03、RT26,變異 M122、M154).暫存內若有連結,不因之拒收整個來源(SV04).
  - 測試:`unit-srcScope.test.mjs` SV02–SV05、`unit-replaceTarget.test.mjs` RT20、RT26、RT27、ER09;變異 M10、M11、M118–M122、M153–M155.
- 站點:`chkSrcLinks.mjs` `readSrc`(列舉後濾除,兩入口共用)、`m7z.mjs` `getExcludes`(每個使用中之暫存各一個 `-x!<壓縮檔內路徑>`,7z 自行列舉來源故須以參數排除;本次目標不在來源內者亦排除).已知限制:7z 起動之後才由他呼叫建立之暫存無從排除;建立者在他機或他容器(pid 查不到)而暫存逾 10 分鐘沒有變動者視為殘留;pid 已被他行程重用者視為使用中,該殘留於該行程結束前不收入.
- 規則:`addFile` 以 `createFileReader(fp, true)`,大小為 0 之檔案讀至檔尾(ED06,變異 M7);`readZip` 不用此選項.

## R6 測試資料

- 測試資料於 `test/_tmp/zipStream/` 生成、`after` 刪除;大型測資總量 ≤ 2 GB 且用完即刪(MEM 單次最大 384 MB 輸入 + 約同大輸出;ED04 約 2.1 GB 為選用).測試程式不用 `./tmp/`.

## R7 輸入空間表(zipFile/zipFolder 寫出側)

| 軸 | 成員 | 已測 | 刻意不測/已知不修 |
|---|---|---|---|
| 函數 | zipFile、zipFolder | 全部 | — |
| 密碼 | 無、ZipCrypto;未給(undefined、null)、非字串(數字、布林、物件、包裝物件) | EQ03、MEM03、ER02、ER05;IC01–IC06(R11) | AES(套件不提供) |
| level | 0、1、6、9、無效;null、數字字串 | EQ01、ER05、既有 ZF05/ZD09;IC08、IC09(R11) | 2–5、7–8(與已測同路徑) |
| 檔案大小 | 0、1、256 KiB±1、512 KiB±1、1 MiB(±1)、3 MiB、64–384 MB、2 GiB+1、stat 回報 0 但有內容 | EQ/ED01/MEM/ED04/ED06 | 單項 ≥ 4 GiB(zip64,磁碟與時間成本,未測) |
| 項目數 | 3000、66067(≥ 65535,zip64 中央目錄) | ED03、ED07(`WZIP_TEST_BIG=1`) | 數十萬項(`fsTreeFolder` 清單為 O(項目數),舊版同) |
| 結構 | 根空資料夾、巢狀空資料夾、深層 12 層、3000 檔、中文與特殊字元檔名;來源內之連結(R13) | EQ02、ED02、ED03、既有 ZD03/ZD04;S01–S16(R13) | 指向檔案之真實符號連結(本機無建立權限,S08 略過,以 lstat 替身之 S07 代之) |
| 來源於壓縮期間變動 | 讀取中縮短 | ED05 | 增長(以開啟時大小為界)、原地改寫(非一致快照,已寫入 JSDoc) |
| 失敗點 | 寫出中途、結束階段、讀取中途、開啟失敗、關閉失敗、列舉失敗、前置檢查、改名失敗;失敗後暫存或備份清不掉(R5);檔案系統之原生錯誤(上層、暫存、寫出、讀來源;R5、R15) | ER01–ER12、既有 TG04;RT28–RT30、TK21、TK23、TK24、B08;LD04–LD07、LD12、SV06、SV07 | 磁碟真滿(以 mock 寫出失敗代之)、行程被強制終止(暫存殘留,已寫入 JSDoc) |
| 並發 | 單一、多目標同時、同一目標同時、同一來源且目標在來源內;他呼叫(六個入口)之暫存在來源內,含同行程另一份套件(R4b) | ER07、ER09;RT26、RT27;SV02–SV05 | 他行程同時寫同一目標(replaceTarget 既有限制) |
| 平台 | Windows 11(本機);CI 為 ubuntu(7z 相關測試於非 Windows 略過) | 全部於 Windows 跑過;R14、R15、R17 之 posix 檔名於離線 Linux 容器以一次性探針實測(2026-12-30) | Linux 之全套與真 7-Zip、macOS 未跑 |
| 目標 | 已存在(檔案)、不存在、位於來源內(含上層尚不存在者,SV01、MA06);檔名無副檔名、尾端為點或空白、保留裝置名(LD01–LD03、LD11、LD13);分享之根(LD08、LD09);既有資料夾(空、非空)、連結(指向資料夾、懸空)、含 NUL(R12);狀態讀不到(R15);祖先為連結或 8.3 短名之別名(R10) | ER01/ER02、既有 ZF09/ZD08/TG08;TK01–TK13(R12);TK14–TK19(R15);PA01–PA11(R10) | 指向檔案之連結(本機無建立符號連結之權限,測試略過;與其他連結同走 `getKind` 之 `other` 分支)、目標為特殊項目(具名管道等);來源內之特殊項目見 R13 |

## R9 遞迴列舉資料夾須窮舉者不給第 2 參數(wsemi 1.9.80 起),限層才給 `{ levelLimit: n }`,不得給數字

- 規格來源:wsemi 破壞性變更第 83 項(1.9.80):`fsTreeFolder`、`fsTreeFolderWithHash`、`fsGetFilesInFolder`、`fsGetFilesWithHashInFolder`、`fsGetFoldersInFolder` 及各 `*Core` 之第 2 參數由 `levelLimit`(舊預設 1 層)改為 `opt = {}`:`opt.levelLimit` 為有效正整數才限層,未給即窮舉全部層級;第 2 參數給了而非物件(含舊寫法之數字)拋 `invalid opt: must be an object`,第 3 個引數有給拋 `invalid arguments: must be fd and opt only`(回傳 Promise 者以 reject).歷史:1.9.63 起 `levelLimit` 給 `null` 取預設 1(Gitea 第 492 項第 2 批,W-11),1.9.63~1.9.79 窮舉須給 `4294967295`,該寫法於 1.9.80 起拋錯.
- 規則:凡遞迴列舉全部層級者(本套件為 `zipFolder`,JSDoc 規定含全部子資料夾與檔案)一律**不給 `levelLimit`**(不給第 2 參數,或給不含 `levelLimit` 之物件);須限層者給 `{ levelLimit: n }`;不得給數字(含 `4294967295`)、`null`、`Infinity`.
- 盤點指令:`git grep -nE "\b(fsTreeFolder|fsTreeFolderWithHash|fsGetFilesInFolder|fsGetFilesWithHashInFolder|fsGetFoldersInFolder)(Core)?\s*\(" -- . ':!dist' ':!docs'`(排除 `dist/`、`docs/` 之產生物;含 md).
- 站點全集(2026-11-26):

  | 站點 | 傳值 | 語意 | 判準 |
  |---|---|---|---|
  | `src/chkSrcLinks.mjs` `treeSrc` 之 `fsTreeFolder(fpSrc, opt)`(2026-12-25 起,`zipFolder` 之列舉皆經此;2026-12-30 起只由 `readSrc` 呼叫,每次壓縮一次) | `{ useLinkKind: true }` | 窮舉 | 已套 |
  | `test/tools/mZipV1047.mjs:254` 同 | 省略 | 窮舉 | 已套(凍結檔之唯一例外,見 R3) |
  | 其餘 4 個函數、`toolg/`、`g_*.mjs`、README、`.vue` | — | — | 0 站點 |

  2 站點之不給 `levelLimit` 皆為本意之窮舉(非舊式「省略取 1 層」),重盤時勿誤判為舊形.
- 對應測試:`unit-mZip.test.mjs` ZD10(5 層子資料夾逐項列出,層數語意之直接斷言)、ZD01、`unit-zipStream.test.mjs` ED02(12 層)、EQ01–EQ04(新舊產物對照)等.
- 變異(2026-11-26,wsemi 1.9.80,鏡像根注入,跑 `unit-mZip` 與 `unit-zipStream`〔不含 MEM〕,對照組 62 passing、2 pending、0 紅):`src` 改 `{ levelLimit: 1 }` → 18 案紅(含 ZD10、ED02、ED03、EQ01–04);改 `{ levelLimit: 3 }` → 7 案紅(ZD10、ED02、EQ01–04、ER07);凍結檔單獨改 `{ levelLimit: 1 }` → EQ01–03 紅;`src` 退回舊寫法(`4294967295`)→ 31 案紅(`invalid opt: must be an object`).
- 注意:`src` 與凍結檔兩側皆只列第 1 層時 EQ01 仍綠(新舊同樣漏列,逐位元組相同,為假綠;實測 17 案紅之名單不含 EQ01),只有 ZD、ED、EQ02–04 等以內容往返為斷言者會紅;兩側須同步,只改其一則 EQ01 轉紅.

## R8 讀取側盤點(2026-10-20,只列報告,本輪不改)

- `unzip`:整個壓縮檔 `fs.readFileSync` 入記憶體(>2 GiB 直接失敗),每個項目以 `Uint8ArrayWriter` 整個解出後 `writeFileSync`(單一項目須放得進記憶體).為獨立路徑,與 zip 寫出不共用(僅 `readZip` 之 `createFileReader` 共用,行為不變).
- `listEntries`/`readEntry`:給檔案路徑時為隨機讀取(只讀中央目錄與所需項目);`readEntry` 回傳值本身即項目全量(API 設計).
- `m7z`:交外部 7z 行程,node 端不載入內容.

## R11 opt 之讀取與檢測(單一擁有者 `src/readOpt.mjs`)

- 規格來源:主控派工(排程第 951 項,wr1206 盤查 Z1、Z10、Z11、Z12 與審計報告高1);跨套件規格〈輸入參數之檢測機制〉K3(決定是否加密、壓縮程度、回傳型態之 opt 鍵為 K3 例外:給了而無效即拒絕,不改用預設)、K9(訊息不回顯輸入值)、V4(opt 須為一般物件)、V16(每入口單一通道、每層一致)、V17(檢測先於任何副作用);主控裁示(2026-12-06,排程第 951 項②續,裁5 乙):參數檢測一律 reject 固定字串,與同族 w-docx2pdf、w-docx-split 之「參數檢測＝字串、檔案操作失敗＝`Error`」一致.
- 規則:`mZip.zipFile`、`zipFolder`、`unzip`、`readEntry` 與 `m7z.zipFile`、`zipFolder`、`unzip` 之 opt 一律於入口(來源檢查之後、任何建立、刪除、改名與寫出之前)經 `readOpt(tag, opt, spec)`(wsemi `getOptReader`):
  - `opt.pw`:`rd.strict` 且 `isstr`,`undefined`、`null` 取 `''`(不加密),給了而非字串(數字、布林、物件、包裝物件、BigInt、Symbol)reject `invalid opt.pw: must be a string`;`m7z` 之 `-p` 參數與 `mZip` 之 `password` 只由此值組成,不得出現 `-pnull`、`-pfalse`.交給執行檔作引數者(`m7z` 三個入口,`spec.asArg`)含 NUL 字元即 reject `invalid opt.pw: must not contain a NUL character`(IC14;變異 M200–M202):由 `execProcess` 拒絕者,訊息只有引數之序號;`mZip` 不經執行檔,照收.
  - `opt.level`(壓縮入口):`rd.strictInt('level', 預設, { min: 0, max: 9 })`,預設 mZip 9、m7z 1,數字字串視為有效整數(轉為數值使用),無效 reject `invalid opt.level: must be an integer from 0 to 9`.
  - `opt.type`(`readEntry`):`rd.strictEnum('type', 預設, ['text', 'u8'], …)`(2026-12-30 起,原為 `rd.strict` 加自寫判定,45 種輸入逐值相同),只收 `'text'`、`'u8'`,`undefined`、`null` 取 `'text'`,無效 reject `invalid opt.type: must be 'text' or 'u8'`.
  - opt 本身:`undefined`、`null` 為未給;非一般物件(陣列、字串、數字、布林、函數、類別實例)reject `invalid opt: must be a readable object`.
  - **通道(V16,2026-12-06 起)**:`readOpt` 不拋錯,回傳 `{ error, pw, level, type }`,`error` 為固定訊息字串(無誤時 `''`),由各入口 `Promise.reject(o.error)`;參數檢測類(opt、路徑、來源、`filename`)一律 reject 固定字串且不含輸入值,檔案操作失敗(讀寫、7z、zip.js)之 reject 值維持修前原狀,本輪不統一(檔案系統與 zip.js 之失敗為 `Error`,7z 之失敗為 7z 輸出文字,`m7z.unzip` 以 `err.toString()` 恆為字串,皆為既有行為;`readOpt` 之 `catch` 只接 wsemi `rd.strict`/`rd.strictInt` 之固定訊息 `invalid opt…`,其餘以 `'invalid opt'` 取代,不外洩原訊息;該分支於 wsemi 1.9.104 實際不可達:`getOptReader.mjs` 之三處拋錯皆以 `invalid opt` 起首).
  - `readEntry` 之 `filename` 為必須參數,以 `isestr` 判定(非空原始字串,包裝物件亦拒),訊息維持 `invalid filename`;找不到項目、項目為資料夾者 reject 固定字串 `entry not found`、`entry is directory`,不帶輸入值(P04a、P04b;變異 M198、M199);`listEntries`、`readEntry` 之記憶體來源以 `isu8arr` 判定(跨 realm 之 `Uint8Array` 與 `Buffer` 收,偽造 `Symbol.toStringTag` 之物件與陣列不收).
  - 來源之存在與種類以 `fsExists`(lstat)＋`fsIsFile`／`fsIsFolder` 判定(只認一般檔案與實體資料夾本身;懸空連結為「存在而非檔案／資料夾」).
- 盤點指令:`git grep -nE "readOpt|getOptReader|get\(opt|opt\.(pw|level|type)|existsSync|lstatSync|instanceof Uint8Array" -- src`(`m7z.setProg` 之相對路徑於設定當下解析,R17;重盤時 `get(opt` 與 `instanceof Uint8Array` 應為 0 處;`existsSync` 只剩 `m7z.setProg`〔Z9,併 wsemi 第 917 項,wsemi 之 `fsIsFile` 尚無 followLink〕).
- 站點全集(2026-12-06):

  | 站點 | 讀取 | 判準 |
  |---|---|---|
  | `mZip.zipFile`、`zipFolder` | `readOpt(…, { level: 9 })` | 已套 |
  | `mZip.unzip` | `readOpt(…)`(只 pw) | 已套 |
  | `mZip.readEntry` | `readOpt(…, { type: 'text' })`;`filename` 為 `isestr` | 已套 |
  | `m7z.zipFile`、`zipFolder` | `readOpt(…, { level: 1, asArg: true })` | 已套 |
  | `m7z.unzip` | `readOpt(…, { asArg: true })`(只 pw) | 已套 |
  | `mZip.listEntries` | 無 opt | 不適用 |
  | `src/checkLevel.mjs` | — | 已移除(改 `rd.strictInt`;凍結對照 `test/tools/checkLevelV1047.mjs` 保留,R3) |

- 輸入空間表(opt.pw 值類 × 入口;格內為處置與測試):

  | pw 值類 | 處置 | mZip.zipFile／zipFolder | mZip.unzip／readEntry | m7z.zipFile／zipFolder／unzip |
  |---|---|---|---|---|
  | 未給、`undefined`、`null` | 取 `''` | IC01 | IC03(null 不得當字串 `null`)、IC05 | IC02、IC03 |
  | `''` | 不加密 | IC01 | 既有 P05a | IC01 同路徑 |
  | `'abc'`、字串 `'null'` | 加密或解密 | EQ03、IC03 | IC03、IC05 | IC03、MZ13 |
  | `0`、`false`、`true`、`123`、`NaN`、`{}`、`[]`、函數、包裝物件、BigInt、Symbol | reject `invalid opt.pw: must be a string`,無副作用 | IC04、IC06(`zipFile`、`zipFolder`) | `unzip`:IC04、IC06;`readEntry`:IC05、IC06(IC05 含 `NaN`、BigInt、Symbol、函數) | IC04、IC06(m7z 各入口之拒絕先於起 7z,未安裝 7-Zip 時亦執行,來源為 placeholder) |
  | opt 為陣列、字串、數字、布林、函數 | reject `invalid opt: must be a readable object` | IC07 | IC07 | IC07 |
  | level 無效(-1、10、`'abc'`、5.5、布林、物件、NaN、Infinity、`''`、BigInt) | reject `invalid opt.level: …` | IC08 | 不適用 | IC08 |
  | level `null`、`undefined`、`'0'`、`'9'`、`'5'` | 預設或有效 | IC09 | 不適用 | IC09 |
  | type `null`、無效值 | 預設 `'text'`、reject | — | IC11、P04e | — |
  | filename 無效 | reject `invalid filename` | — | IC10、P04d | — |
  | 記憶體來源(跨 realm、Buffer、偽造標籤) | 收、收、拒 | — | IC12 | — |
  | 來源為懸空連結 | `path of source is not file／folder` | IC13 | IC13 | IC13 |

- 對應測試:`test/unit-inputCheck.test.mjs` IC01–IC13(IC04–IC08、IC11 斷言 reject 值為固定字串),`test/unit-zipRead.test.mjs` P04e、P04g;指令 `npx mocha --no-parallel test/unit-inputCheck.test.mjs --timeout 180000`.
- 變異:`node test/tools/mutateReplaceTarget.mjs M24,M25,M26,M27,M28,M29,M30,M31,M32,M33`(2026-12-06 全數轉紅:M24 pw 改寬鬆→IC04–IC07、M25 null 不轉 `''`→IC02–IC07、M26 `m7z.unzip` 不經 readOpt→IC04、IC06、IC07、M27 `mZip.zipFolder` 不讀 opt→IC03、IC04、IC06–IC08、M28 level 改寬鬆→IC08、M29 level 不限範圍→IC08、M30 type 改寬鬆→IC11、M31 filename 只判 typeof→IC10、M32 記憶體來源回到 `instanceof`→IC12、M33 存在判定回到 `existsSync`→IC13);2026-12-06(續輪)新增 M54 `readOpt` 回傳 `Error` 物件→IC04、IC05、IC07、IC08、IC11、M55 `mZip.zipFile` 以 `Error` reject→IC04、IC07、IC08、M56 `m7z.unzip` 以 `Error` reject→IC04、IC07、M57 `mZip.readEntry` 以 `Error` reject→IC05、IC07、IC11,皆轉紅.
- 已知限制:`readOpt` 對 `mZip.unzip` 等不使用 level 之入口不讀 level(`level` 給了亦忽略);`opt` 之其他鍵(未宣告者)忽略(V7);`lodash-es`(原 `get`,經 wsemi 間接帶入、未宣告於 `package.json`)之引用已於 2026-12-06 移除.

## 變更紀錄

| 日期 | 項 | 內容 | 行為改變 |
|---|---|---|---|
| 2027-01-01 | 根目錄之判定與目標末段名稱之查證(kp2068) | R10:`isRoot` 刻意不改用 wsemi `fsIsRoot` 之理由;R12 已知限制⑧:末段為不保留之名稱者於產出前拒收,補六個對外函數之案(LD13) | 無 |
| 2026-12-31 | 執行前只看寫法之檢查 | 新增 R18:`mZip.checkTarget`、`m7z.checkTarget`(`src/checkTargetForm.mjs`、`getTargetFormError`),與 `replaceTarget` 共用位置與名稱之判定 | 新增函數,既有函數不變 |
| 2026-12-31 | 工作目錄已不存在 | R18:`getCwd`;位置判定不比對取不到之工作目錄 | 有(README〈Breaking changes〉):絕對路徑原以系統原文錯誤拒絕,改為照常執行 |
| 2026-12-31 | 來源含「連結/..」(Linux、macOS) | R10:`getAbsSrc` 對含 `..` 者取實際路徑 | 有(同上):改為壓縮作業系統所指之項目 |
| 2026-12-31 | 密碼含 NUL | R11:`m7z` 三個入口於建立任何項目之前以固定訊息拒絕 | 有(README〈Breaking changes〉):只有訊息不同 |
| 2026-12-30 | 壓縮之列舉範圍 | R4b、R5、R13:使用中之暫存改由名稱、行程與變動時間辨認;來源於建立上層資料夾與暫存之前列舉一次(`readSrc`),本次建立之上層不收入,失敗時移除其中仍為空者 | 有(README〈Breaking changes〉) |
| 2026-12-30 | 還原不了之名稱 | R14:寫出前以 `src/chkNames.mjs` 檢查全部項目於讀取端之位置 | 有(同上):以 `\` 結尾等名稱 reject 固定訊息,檔案與資料夾同位置者 reject `File already exists` |
| 2026-12-30 | 落點與名稱 | R12、R10:落點於產出前決定並檢查,尾端空白與點同樣去除,結果增加 `fpTar`;認得 `\\?\UNC\伺服器\分享` 之根 | 有(同上) |
| 2026-12-30 | 原生錯誤不外拋 | R5、R15:寫出側之檔案系統錯誤改為 `failed to replace fpTar`,讀來源檔案失敗改為 `can not read the state of fpSrc`,皆帶 `code` | 有(同上) |
| 2026-12-30 | 交給 7z 之參數 | 新增 R17:`src/get7zArgs.mjs`;名稱含 `*`、`?` 者照字面處理,執行檔存絕對路徑,假值之拒絕不當成成功;R16:名稱含控制字元之項目拒收 | 有(同上) |
| 2026-12-30 | web worker | R1:不改 zip.js 之全域設定 | 有(同上) |
| 2026-12-30 | 解壓之項目名 | R16:`mZip.unzip` 於寫出前以 wsemi `isFileName` 檢查全部項目名,於執行之平台不可用者整批拒絕 | 有(README〈Breaking changes〉) |
| 2026-12-30 | 相對路徑之來源 | R10:於呼叫當下轉為絕對路徑(`src/getAbsSrc.mjs`) | 有(同上):呼叫後改變工作目錄者,處理的仍是呼叫當下所指之檔案 |
| 2026-12-30 | 訊息 | R5:寫入已開啟之檔案時之失敗(磁碟滿等)亦改為固定訊息帶 `code`;R11:`readEntry` 之兩訊息不帶輸入值;`opt.type` 改用 `rd.strictEnum` | 有(同上;`opt.type` 除外) |
| 2026-12-27 | `m7z.unzip` 之失敗 | R5:檔案操作之失敗原樣交回 `Error`,不轉為字串 | 有(README〈Breaking changes〉):原為字串,現為 `Error`(帶 `code`、`leftovers`);固定訊息與 7z 之失敗仍為字串 |
| 2026-12-26 | wsemi 1.9.128 之目標名稱 | R12 已知限制⑧:Windows 上其他程式開不了之目標名稱由 wsemi 之改名函數拒收,程式不改;新增 TK26(早於 1.9.128 者略過) | 有(README〈Breaking changes〉):原照常寫出,改為 reject `failed to replace fpTar` |
| 2026-12-26 | 同一檔之別名 | R10:位置判定另加檔案識別(`fsIsSameFile`)之比對,來源以原字串取識別;新增 PA23–PA29、M98–M105 | 有(README〈Breaking changes〉):原認不出之別名、目標為來源之硬連結者 reject `unsafe fpTar` |
| 2026-12-26 | 解壓項目同一位置 | 新增 R16;`m7z.unzip` 解壓前以 7z 列出項目 | 有(同上):不同項目落在同一位置者(含原名不同而正規化後同名者)、`mZip.unzip` 之沒有名稱之檔案項改為 reject;沒有名稱之資料夾項照舊略過 |
| 2026-12-26 | 來源內之特殊項目 | R13:FIFO、socket、裝置整批 reject | 有(同上) |
| 2026-12-26 | 還原與殘留 | R5、R15:檔案目標改以硬連結還原,失敗後之殘留附於錯誤之 `leftovers`;單段過長於入口即拒 | 有(同上):錯誤多一鍵;不支援硬連結之檔案系統上還原不成者留下備份 |
| 2026-12-26 | 他呼叫之暫存 | R4b:進行中暫存之集合移至 `replaceTarget.mjs`,六個入口共用,`m7z.zipFolder` 亦排除 | 有(同上):`m7z.zipFolder` 不再失敗或收入他呼叫未完成之內容 |
| 2026-12-25 | 換算不出之層以上讀不到者 | R10、R15:`realPathOf` 遇過 `EISDIR` 後,其上層為往上退之清單以外之錯誤碼者亦照舊往上層退(前一列之寫法為停下並回傳字面路徑,更上層為別名時看不出來源即目標);新增 PA22、M96 | 無(位置判定之結果同 1.0.121) |
| 2026-12-25 | 換算不出之層以上與列舉後之複核 | R10:`realPathOf` 遇過 `EISDIR` 後,只有往上退之清單以外之錯誤碼才視為到頂(前一列之寫法為任何錯誤皆停,連續換算不出而更上層為別名時看不出來源即目標);R13:子資料夾之複核改經 `fsGetEntryKind`,讀不到者與確定不是實體資料夾者分開 | 有(README〈Breaking changes〉同一條):複核讀不到子資料夾者之 reject 由連結之固定字串改為 `can not read the state of fpSrc` |
| 2026-12-25 | 列舉來源失敗之訊息與磁碟區之根 | R13、R15、R9:列舉來源收於 `treeSrc`,失敗者改拋 `can not read the state of fpSrc`;R10:`realPathOf` 到達磁碟區之根而其上層取不到者以字面路徑為準,`ENOENT` 之層以 `lstat` 確認;更正「磁碟根之下皆換算得出」(只限有磁碟機代號之磁碟區) | 有(README〈Breaking changes〉):列舉來源失敗之 reject 由 wsemi 之訊息改為固定訊息 |
| 2026-12-25 | 實體路徑讀不到與還原 | R15、R10:`realPathOf` 只於不存在或換算不出磁碟機形式時往上層退,其餘拋錯;R5:目標移開後讀不到狀態者以原生改名還原;R15 更正 `fsTreeFolder` 站點之記載(單次讀不到會漏收),新增 SS01、SS02 | 有(README〈Breaking changes〉同一條):實體路徑讀不到者 reject `can not read the state of fpTar`(含目標本身為互指之連結,原為 `invalid fpTar: must be a … or not exist`);就位失敗後目標仍在原位 |
| 2026-12-25 | 目標狀態讀不到 | R15:目標存在與種類之判定改經 wsemi `fsGetEntryKind`,讀不到狀態者不再當成不存在或種類不合 | 有(README〈Breaking changes〉):reject `can not read the state of fpTar`;取代當下讀不到者 `failed to replace fpTar` 且帶 `code` |
| 2026-12-19 | 第 1370 項下游 | R5:暫存與備份名之目標名前段由自寫 `headBytes` 改經 wsemi `strleft` 之 `opt.byUtf8Bytes`(1.9.118 起),刪自寫函數 | 無(呼叫端範圍內新舊逐值相同) |
