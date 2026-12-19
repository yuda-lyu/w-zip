# 規則帳本

本檔為套件設計與開發階段之規則帳本,為要求程式碼須長成什麼樣,或由規格產出之測試(項目/說明/流程)有哪些,包含軸、單一擁有者、已知限制、破壞性變更紀錄,以及對應是哪些測試檔案或指令等,由agent自行編列、擴充與維護.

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

- 對應測試:`test/unit-zipStream.test.mjs` MEM01(zipFolder 64→256 MB)、MEM02(zipFile 64→256 MB)、MEM03(zipFolder+密碼 384 MB)、ED04(選用 `WZIP_TEST_BIG=1`,單檔 2 GiB+1 位元組);指令 `npx mocha --no-parallel test/unit-zipStream.test.mjs --timeout 180000 --grep MEM`.
- 變異:`node test/tools/mutateZip.mjs [M編號]`(M1–M9,各自須使至少一條測試轉紅;2026-10-20 全數轉紅:M1 輸出整包組於記憶體→MEM01–03 等、M2 輸入整檔讀入→MEM02 等、M3 不關閉讀取代號、M4 不 destroy、M5 不等 close、M6 未知大小串流→EQ01、M7→ED06、M8→ER09、M9→ER10).`src/mZip.mjs` 改動後樣式可能不再命中而丟錯,須同步更新該工具之樣式.

## R2 項目大小須於加入前已知(產物不變:不得強制 zip64)

- 規則:加入檔案項目之 Reader 須帶 `size`(`createFileReader` 之 `init` 設定);不得以無大小之 `ReadableStream` 加入.
- 對應測試:EQ01(逐位元組相同)、EQ02/EQ03(`zip64` 欄位與舊產物相同,`summEntries`);變異 M6 須轉紅.

## R3 產物不變:以凍結之 1.0.47 為對照

- 規則:`test/tools/mZipV1047.mjs` 為 1.0.47(`967736a`)之 `src/mZip.mjs` 原樣凍結,其相依 `checkLevel.mjs`、`replaceTarget.mjs` 亦原樣凍結為同資料夾之 `checkLevelV1047.mjs`、`replaceTargetV1047.mjs`(僅 import 路徑不同),**三檔皆不得修改**(唯一例外:`mZipV1047.mjs` 之 `fsTreeFolder` 之層數參數隨 wsemi 之變更同步,2026-11-17 由 `null` 改 `4294967295`、2026-11-26 由 `4294967295` 改為省略第 2 參數,見 R9,皆僅傳值之變更,語意仍為窮舉全部層級).無密碼:凍結時間下新舊產物逐位元組相同;有密碼:結構(`summEntries`)相同、互相可解、錯誤密碼 reject、7z 可解.
- 對應測試:EQ01–EQ05.已知差異:無(項目時間取壓縮當下,與舊版相同,EQ05).
- 若 zip.js 升版使 EQ01 紅:先確認新舊於同一 zip.js 下是否仍相同(兩者同用一份 zip.js,理應相同);不同則為本套件寫出行為改變,須回查.

## R4 檔案代號與串流之關閉(成功與失敗路徑)

- 規則:`addFile` 於加入失敗時須關閉讀取代號且 reject 原始錯誤(不得被關閉錯誤取代);`createFileReader.close()` 冪等;`writeZip` 之 `catch` 必 `stream.destroy()`、`finally` 必 `await closed`(確認 `'close'` 後才返回)並自 `activeTemps` 移除暫存資料夾.
- 對應測試:ER01(寫出中途失敗)、ER02(既有目標壓縮檔位元組不變)、ER03(讀取來源中途失敗)、ER04(來源無法開啟)、ER05(成功)、ER06(前置檢查失敗不開串流)、ER07(同時多個與同一目標並發)、ED03(3000 檔);ER08(`fun` 拋出壓縮器以外之錯誤,串流仍關閉);ER10(讀取失敗又關閉失敗時為原始錯誤);ER11(關閉後才改名);ER12(結束階段失敗).變異 M3(不關閉讀取代號)、M4(不 destroy)、M5(不等 close)、M9(關閉錯誤覆蓋原始錯誤)須轉紅.

## R4b 同行程並發之暫存排除與虛擬檔案

- 規則:`zipFolder` 列舉來源時須排除所有進行中之暫存資料夾(`activeTemps`,於 `writeZip` 登記與移除),不只自己的(ER09,變異 M8).`addFile` 以 `createFileReader(fp, true)`,大小為 0 之檔案讀至檔尾(ED06,變異 M7);`readZip` 不用此選項.

## R5 replaceTarget 機制(暫存同層、成功才取代、失敗清除、備份還原);目標種類與落點之檢查見 R12

- 規則:`replaceTarget` 於目標同層暫存資料夾產出、成功後才以產物取代目標,失敗時清除暫存而不變動既有目標;`writeZip` 只在 `fun(fpOut)` 內產出單一檔案.(`isSameOrInside` 之路徑判定見 R10.)
- 規則(2026-12-18 起,改名經 wsemi;直接呼叫 `fs.renameSync` 只限下列裝置／磁碟區形式之一處):
  - 檔案產物:先以 `fsRenameFileSafe(…, { overwrite: true })` 一次取代目標(目標無消失之空窗);失敗者退回「移開再就位」——Windows 下目標被他行程以一般方式開著(共用刪除)或具唯讀屬性時,覆蓋改名回 `EPERM`,移開再就位仍可成功(實測).
  - 資料夾產物與上述退回路徑:既有目標改名備份(`genName(目標, 'old')`)、產物改名就位、失敗則還原備份、成功後刪備份.
  - 上述「移開、換入、還原」由本套件組合 wsemi 之單步改名,不改用其整合選項 `fsRenameFileSafe(…, { overwrite, useBackupFallback, backupName })`、`fsRenameFolderSafe(…, { overwrite, backupName })`(2026-12-19 排程第 1366 項以一次性探針實測 125 情境,改用後 25 格不同;探針未入庫):①整合之檔案退路只在占用類錯誤(`EPERM`、`EBUSY`、`EACCES`)走,覆蓋改名以非占用類碼(`EXDEV`、`EIO`、`EEXIST` 等)失敗即整筆失敗,本套件照舊移開再就位(B11);②`backupName` 之回傳值須過 Windows 嚴格檔名規則,保留裝置名之目標(`con.zip`、`aux` 等)於任何寫入前整筆拒收;③清除備份須取得檔案識別(ino),取不到之檔案系統上備份殘留;④不存在之檔案目標只有一輪重試(本套件覆蓋與就位各一輪).裝置／磁碟區形式之原生改名仍須自寫,改用後是兩套流程並存;資料夾半邊只有②③之差異,改用須另寫檔名淨化且使 ino 取不到之檔案系統留下備份,同樣不改.
  - 改名失敗一律以 `chkFsResult(…, 'failed to replace fpTar')` 拋固定訊息之 `Error`(`code` 保留原生錯誤碼,訊息不帶路徑);**還原備份之失敗不得蓋過原錯誤**(還原呼叫只收結果物件、不檢查),備份留於目標同層.
  - 占用類錯誤(`EPERM`、`EBUSY`、`EACCES`)之重試由 wsemi 函數為之(單一擁有者,本套件不疊加重試).
  - `\\?\Volume{…}` 與 `\\.\…` 形式之目標先經 `toDriveForm` 換算為磁碟機形式:wsemi 之改名、刪除視該二形式為受保護路徑而拒收.換算不到者(如磁碟區 GUID 路徑之根目錄下,`isDeviceForm`)改以原生 `fs.renameSync`(改版前之行為:寫得出,暫存與備份刪不掉而殘留),此為本套件唯一直接呼叫原生改名之處(B09).
  - posix 之目標名稱以字面 `\` 結尾者,改名為 wsemi 判定之受保護路徑而 reject(README〈Breaking changes〉).
- 規則:暫存與備份名稱由 `genName(目標, 'tmp'|'old')` 產生(單一擁有者):`<目標名稱前段>.wzip-<tag>-<pid>-<時間>-<隨機碼>`,整個名稱之 UTF-8 位元組數不超過 255(目標名稱超長者取其前段,不切斷碼位;截短經 wsemi `strleft` 之 `opt.byUtf8Bytes`,本套件不自寫截短迴圈;上限 `255 - 後綴位元組數` 恆為正,後綴不逾 41 位元組——`strleft` 對負數之上限回整串,呼叫端不得傳入);殘留之辨識以名稱含 `.wzip-tmp-`／`.wzip-old-` 為準,唯一性由後綴提供.
- 2026-12-06 起(排程第 951 項,裁1 甲)於上列機制之前後加檢查(R12):①目標之種類須與產物相同(壓縮目標為檔案、解壓目標為資料夾),不同則 reject,先於任何建立、刪除、改名與寫出;②實際落點(7z 補 `.7z` 後之產出檔名)於產出後、改名前另跑目標之位置與種類檢查;③`getTargetError` 之目標字串以 wsemi `chkPath` 判定(含 NUL 者先於建立上層資料夾即拒);④備份與暫存之刪除經 wsemi `fsDeleteFileSafe`／`fsDeleteFolderSafe` 並以 `chkFsResult` 檢查結果,刪除失敗不使已完成之取代變為失敗(備份與暫存殘留於目標同層,名稱含 `.wzip-old-`、`.wzip-tmp-`).
- 對應測試:既有 `unit-mZip.test.mjs` TG01–TG08(TG04 改名失敗之固定訊息與 `code`)、ZF/ZD 系列;ER01/ER02/ER08 之失敗路徑;刪除接線 `unit-replaceTarget.test.mjs` RT23–RT25(`test/tools/wiringFsSafe.mjs`);占用、非占用類之覆蓋失敗、還原失敗、唯讀、裝置與 GUID 形式目標 `unit-busyTarget.test.mjs` B01–B11;長名稱 `unit-longName.test.mjs` L01–L07(L07 為截短結果與逐碼位參考算法逐值對拍);R12 之各測試.
- 盤點指令:`git grep -nE "byUtf8Bytes|Buffer\.byteLength\(c\)|for \(let c of" -- src`(截短只此一處經 `strleft`,不應出現自寫之逐碼位累加).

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
| 失敗點 | 寫出中途、結束階段、讀取中途、開啟失敗、關閉失敗、列舉失敗、前置檢查、改名失敗 | ER01–ER12、既有 TG04 | 磁碟真滿(以 mock 寫出失敗代之)、行程被強制終止(暫存殘留,已寫入 JSDoc) |
| 並發 | 單一、多目標同時、同一目標同時、同一來源且目標在來源內 | ER07、ER09 | 跨行程(replaceTarget 既有限制) |
| 平台 | Windows 11(本機);CI 為 ubuntu(7z 相關測試於非 Windows 略過) | 全部於 Windows 跑過 | Linux/macOS 本機實跑未做 |
| 目標 | 已存在(檔案)、不存在、位於來源內;既有資料夾(空、非空)、連結(指向資料夾、懸空)、含 NUL(R12);祖先為連結或 8.3 短名之別名(R10) | ER01/ER02、既有 ZF09/ZD08/TG08;TK01–TK13(R12);PA01–PA11(R10) | 指向檔案之連結(本機無建立符號連結之權限,測試略過;與其他連結同走 `getKind` 之 `other` 分支)、特殊項目(具名管道等) |

## R13 zipFolder 之來源內連結:指向資料夾之連結與懸空連結整批 reject,指向檔案之連結照收

- 規格來源:主控裁定(2026-12-18,排程第 1324 項);跨套件規格〈輸入參數之檢測機制〉〇之一之 1(預設拒絕)、4(各入口一致);固定訊息不帶路徑(〈診斷輸出與遮罩〉).
- 規則:`mZip.zipFolder`、`m7z.zipFolder` 一律於目標檢查之後、建立任何資料夾與寫出之前,經 `src/chkSrcLinks.mjs` 之 `getSrcLinkError(fpSrc)`(單一擁有者,由 `replaceTarget` 之第 5 引數 `chkSrc` 呼叫)檢查來源之全部層級;任一層含指向資料夾之連結(junction、目錄符號連結、掛載點型目錄連結)或懸空連結者 reject `invalid fpSrc: must not contain a link to a folder or a broken link`.指向檔案之連結不拒絕.來源本身為連結者由既有之來源種類檢查 reject(`path of source is not folder`).
- 判定(2026-12-19 起,排程第 1366 項,改用 wsemi 之連結辨識):`fsTreeFolder(fpSrc, { useLinkKind: true })`(wsemi `^1.9.117`;目錄連結列出而不走入)逐項之 `linkKind`:`'folder'`、`'dangling'` 拒收;`'file'` 先 `lstatSync`(取不到即拒)再以 `statSync` 跟進,非一般檔案或拋錯者拒收;`'none'` 之資料夾項以 `fsIsFolder`(不跟進連結)複核,為假(實際位置判不出,wsemi 不走入其內容)者拒收;其他值(含缺 `linkKind`)拒收.補判不可省:wsemi 於目標判不出(`EPERM`)時歸 `'file'`,指向拒絕存取之資料夾之 junction(一般與掛載點型)皆為此值(2026-12-19 本機真實 ACL 實測);`lstat` 取不到而列舉認出之連結亦歸 `'file'`;僅判 `'folder'`、`'dangling'` 會收下(S12–S16 全紅).
- 與改用前之判定差異(皆只能以替身造成,本機真實檔案系統未能產生;改用後為拒收):①`lstat` 成功而 `stat` 取不到之掛載點型 junction(改用前收下,其後於讀取時失敗);②`lstat` 取不到而列舉未標為連結之實體資料夾項(改用前收下,其內容靜默漏掉).
- 盤點指令:`git grep -nE "getSrcLinkError|replaceTarget\(|fsTreeFolder\(" -- src`(`zipFolder` 兩入口皆須傳 `chkSrc`).
- 站點全集(2026-12-18):`mZip.mjs` `zipFolder`(已套)、`m7z.mjs` `zipFolder`(已套);`zipFile` 之來源為單一檔案(`fsIsFile` 不跟進連結,連結即 `path of source is not file`),不適用.
- 輸入空間表(來源內項目 × 入口;格內為處置與測試):

  | 項目 | mZip／m7z `zipFolder` | 測試(兩入口各跑;檔案連結與取不到狀態者以替身模擬) |
  |---|---|---|
  | 指向來源外、來源內(含成環)之 junction;深層 junction | reject,無副作用 | S01–S03 |
  | 懸空 junction | reject | S04 |
  | 掛載點型 junction(磁碟區 GUID) | reject | S05、S10(指向處已刪除) |
  | 來源本身為 junction(既有行為) | `path of source is not folder` | S06 |
  | 指向檔案之連結(lstat 替身) | 照收內容 | S07、S08(真實符號連結,本機略過) |
  | 列舉後已消失之項目(含其上層一併取不到) | 不判為連結 | S09、S11 |
  | 指向處取不到狀態之 junction、檔案連結(`EPERM`) | reject | S12、S13 |
  | 指向非一般檔案之檔案連結 | reject | S14 |
  | 列舉標為連結而 `lstat` 取不到之項目(指向處為一般檔案) | reject | S16 |
  | 實際位置判不出之子資料夾(`realpath` 失敗) | reject | S15(Windows) |
  | 列舉失敗(子資料夾讀不到) | 列舉之固定詞彙錯誤,寫出串流未開啟 | `unit-zipStream.test.mjs` ER08(寫出前) |

- 已知限制:本檢查對每個實體資料夾項核對兩次實際位置(wsemi 判 `linkKind` 一次、本函數之 `fsIsFolder` 一次;改用前只有後者),1020 資料夾＋1000 檔之夾具本檢查中位數 500 ms(改用前 383 ms;2026-12-19 本機);來源列舉於 mZip 共兩次(本檢查與寫出),耗時隨項目數增加;檢查與寫出之間來源可被他行程變動(其間新增之連結不被本次檢查涵蓋;與來源於壓縮期間變動之既有限制相同).同時含連結與讀不到之子資料夾者,回列舉之固定詞彙錯誤(兩者皆 reject).

## R14 項目名之反斜線:讀取端視為分隔,寫出端保留 posix 檔名字元

- 規格來源:主控派工缺陷 Zd5、Zd6(2026-12-18).
- 規則:`mZip.unzip`、`readZip`(`listEntries`、`readEntry`)之項目名一律經同一 `normalizeFilename`(`\` 轉 `/`,於不安全路徑檢查之前);`mZip.zipFolder` 只轉本平台之路徑分隔字元(`split(path.sep).join('/')`),posix 檔名之 `\` 保留.
- 規則:`zipFolder` 之檔案項目名經 `normalizeFilename` 後重名者 reject `File already exists`(否則解壓時靜默互蓋);壓縮檔由他工具產出而含此類重名者,依既有之「同名以最後一筆為準」.
- 對應測試:`test/unit-entryName.test.mjs` E01–E05(posix 以 `test/tools/posixProbe.mjs` 替身模擬).

## R9 遞迴列舉資料夾須窮舉者不給第 2 參數(wsemi 1.9.80 起),限層才給 `{ levelLimit: n }`,不得給數字

- 規格來源:wsemi 破壞性變更第 83 項(1.9.80):`fsTreeFolder`、`fsTreeFolderWithHash`、`fsGetFilesInFolder`、`fsGetFilesWithHashInFolder`、`fsGetFoldersInFolder` 及各 `*Core` 之第 2 參數由 `levelLimit`(舊預設 1 層)改為 `opt = {}`:`opt.levelLimit` 為有效正整數才限層,未給即窮舉全部層級;第 2 參數給了而非物件(含舊寫法之數字)拋 `invalid opt: must be an object`,第 3 個引數有給拋 `invalid arguments: must be fd and opt only`(回傳 Promise 者以 reject).歷史:1.9.63 起 `levelLimit` 給 `null` 取預設 1(Gitea 第 492 項第 2 批,W-11),1.9.63~1.9.79 窮舉須給 `4294967295`,該寫法於 1.9.80 起拋錯.
- 規則:凡遞迴列舉全部層級者(本套件為 `zipFolder`,JSDoc 規定含全部子資料夾與檔案)一律**不給第 2 參數**;須限層者給 `{ levelLimit: n }`;不得給數字(含 `4294967295`)、`null`、`Infinity`.
- 盤點指令:`git grep -nE "\b(fsTreeFolder|fsTreeFolderWithHash|fsGetFilesInFolder|fsGetFilesWithHashInFolder|fsGetFoldersInFolder)(Core)?\s*\(" -- . ':!dist' ':!docs'`(排除 `dist/`、`docs/` 之產生物;含 md).
- 站點全集(2026-11-26):

  | 站點 | 傳值 | 語意 | 判準 |
  |---|---|---|---|
  | `src/mZip.mjs:236` `zipFolder` 之 `fsTreeFolder(fpSrc)` | 省略 | 窮舉 | 已套 |
  | `test/tools/mZipV1047.mjs:254` 同 | 省略 | 窮舉 | 已套(凍結檔之唯一例外,見 R3) |
  | 其餘 4 個函數、`toolg/`、`g_*.mjs`、README、`.vue` | — | — | 0 站點 |

  2 站點之「省略」皆為本意之窮舉(非舊式「省略取 1 層」),重盤時勿誤判為舊形.
- 對應測試:`unit-mZip.test.mjs` ZD10(5 層子資料夾逐項列出,層數語意之直接斷言)、ZD01、`unit-zipStream.test.mjs` ED02(12 層)、EQ01–EQ04(新舊產物對照)等.
- 變異(2026-11-26,wsemi 1.9.80,鏡像根注入,跑 `unit-mZip` 與 `unit-zipStream`〔不含 MEM〕,對照組 62 passing、2 pending、0 紅):`src` 改 `{ levelLimit: 1 }` → 18 案紅(含 ZD10、ED02、ED03、EQ01–04);改 `{ levelLimit: 3 }` → 7 案紅(ZD10、ED02、EQ01–04、ER07);凍結檔單獨改 `{ levelLimit: 1 }` → EQ01–03 紅;`src` 退回舊寫法(`4294967295`)→ 31 案紅(`invalid opt: must be an object`).
- 注意:`src` 與凍結檔兩側皆只列第 1 層時 EQ01 仍綠(新舊同樣漏列,逐位元組相同,為假綠;實測 17 案紅之名單不含 EQ01),只有 ZD、ED、EQ02–04 等以內容往返為斷言者會紅;兩側須同步,只改其一則 EQ01 轉紅.

## R8 讀取側盤點(2026-10-20,只列報告,本輪不改)

- `unzip`:整個壓縮檔 `fs.readFileSync` 入記憶體(>2 GiB 直接失敗),每個項目以 `Uint8ArrayWriter` 整個解出後 `writeFileSync`(單一項目須放得進記憶體).為獨立路徑,與 zip 寫出不共用(僅 `readZip` 之 `createFileReader` 共用,行為不變).
- `listEntries`/`readEntry`:給檔案路徑時為隨機讀取(只讀中央目錄與所需項目);`readEntry` 回傳值本身即項目全量(API 設計).
- `m7z`:交外部 7z 行程,node 端不載入內容.

## R10 路徑判定與交給外部程式之路徑;項目名逃逸檢查不得放寬

- 規格來源:wsemi 1.9.86 之 `isPathInside`(嚴格版,基準夾本身為「外」;以分段判定,名稱以 `..` 起首者仍在其內;無效路徑〔空字串、含 NUL、非字串〕回 `false`).
- 規則:判斷路徑是否位於基準夾內一律經 `wsemi/src/isPathInside.mjs`;需「基準夾本身亦為內」者寫 `isPathInside(b, p, { includeSelf: true })`(wsemi 1.9.104 之 `opt.includeSelf`,同一路徑以 `path.relative` 為空字串判定,Windows 不分大小寫;2026-12-06 起,原為 `path.relative(b, p) === '' || isPathInside(b, p)`),收於 `src/replaceTarget.mjs` 之 `isSameOrInside(p, fd)`(單一擁有者,引數順序為路徑在前、基準夾在後).不得自寫分段比對,不得以 `startsWith('..')` 前綴判定(會把名稱以 `..` 起首之子項判為在外).
- 規則:`unzip`、`listEntries`、`readEntry` 之項目名逃逸檢查由 zip.js 讀取端(預設 `balanced`)為之:含 `..` 分段(`/` 或 `\`)、`/` 或 `\` 起首、磁碟代號起首者整個壓縮檔 reject.`ZipReader` 之選項不得傳 `filenameValidation`/`strictness` 之 `'tolerant'`,本套件亦不自寫第二套判定.`m7z.unzip` 交 7z 處理(項目路徑之 `..` 與路徑起首由 7z 去除或改寫,落點在目標內).
- 規則:壓縮檔內項目名不得由使用者給之路徑字串直接組成:`mZip` 之單檔項目名與資料夾根目錄名取 `path.basename(path.resolve(fpSrc))`(原字串之末段可能為 `.`、`..`,產出 `./`、`../` 項目);名稱為空字串(磁碟或檔案系統根目錄為來源)時不加根目錄項.
- 規則:判斷兩路徑是否為同一路徑(如排除既有目標)一律以 `path.relative(a, b) === ''`(依平台;Windows 不分大小寫),不得以字串相等比較.小寫相同而檔案系統視為不同之檔名(如 `k` 與 U+212A)一併視為同一路徑,接受.
- 規則(2026-12-06 起,排程第 951 項②續):**「目標不得為根目錄、來源本身或來源之上層、工作目錄或其上層」之位置判定,於字面路徑與實體路徑各做一次,任一成立即 `unsafe fpTar`**(目標位於來源內者不在此列:`zipFolder` 於列舉時排除目標與暫存,RT06、RT10).實體路徑 `realPathOf(p)`＝自 `p` 起向上找最近之既存者取 `fs.realpathSync.native`(解析連結〔junction、符號連結〕、8.3 短名與 subst 磁碟〔2026-12-06 實測換算為底層路徑〕)再接回不存在之尾段,並把本機管理共用(`\\localhost\C$\x`、`\\127.0.0.1\C$\x`、`\\<本機名稱>\C$\x`;`realpathSync.native` 不換算 SMB 回環,實測)換算為 `C:\x`(`uncLocalToDrive`);取不到時退回其絕對路徑.已知限制:自訂共用名與對應至遠端之網路磁碟無從得知其對應之本機資料夾,不處理(僅本機磁碟之別名可判);`m7z` 交給 7z 之 `-x!<相對路徑>` 排除樣式未跳脫萬用字元(POSIX 之檔名可含 `*`、`?`),為既有寫法,本輪未改.理由:wsemi `isPathInside` 明載不解析連結,祖先為連結時不同寫法指向同一實體位置而字面判定被繞過(`mZip.unzip(real/src/a.zip, link/src)` 取代 `real/src` 並刪除來源,修前實測).單一擁有者為 `src/replaceTarget.mjs` 之 `getTargetError`(來源、目標、工作目錄三者同時換算,不單換其一:換算不一致之兩端比較無意義).wsemi 之解析連結選項(排程第 917 項)發布後再收斂.
- 規則:列舉來源資料夾時排除「位於來源內之既有目標與暫存資料夾」(`mZip.zipFolder`、`m7z.getExcludes`)之判定,目標與暫存之路徑先以 `inFrame(p, fdSrc)` 換算為來源之字面寫法(其實體路徑位於來源之實體路徑內者,取 `fdSrc` 字面加兩實體路徑之相對段),再與列舉項目比對;`m7z` 之既有目標為 7z 補名後之實際落點 `getLanding`(目標檔名不含 `.` 時補 `.7z`,2026-12-06 以 7-Zip 26.01 實測;Windows 去除檔名尾端之點與空白),不是目標字串本身.排除既有目標之比對維持 `path.relative(目標, p) !== ''`(以 `p !== fpTarFrame` 取代為等價變異,見 R10 變異段之差異比對).
- 規則:交給 7z 之路徑一律為解析後之絕對路徑:壓縮來源(`zip()`)、解壓之壓縮檔與輸出資料夾(`unzip`).相對寫法會使 7z 於壓縮時存入整段相對路徑或只存內容(`getExcludes` 之排除樣式隨之對不上)、解壓時找不到含重複分隔符號之壓縮檔,以 `-` 起首之相對檔名被當開關、壓縮時以 `@` 起首者被當清單檔.行為改變記於 README〈Breaking changes〉.
- 盤點指令:`git grep -nE "startsWith\(|path\.relative\(|path\.resolve\(|isAbsolute|path\.sep|fpTarAbs|isPathInside|isSameOrInside|inFrame|realPathOf|getLanding|filenameValidation|strictness|execProcess" -- src`.
- 輸入空間表(別名位置 × 入口;別名＝祖先為連結〔junction〕或 8.3 短名之另一種寫法;測試於測試自建夾具內建連結,結束時先拆連結再刪):

  | 別名位置 | unzip(mZip、m7z) | zipFile、zipFolder(mZip、m7z) | 判準 |
  |---|---|---|---|
  | 目標以別名給定,實體上為來源之上層 | PA01 | PA05 | reject `unsafe fpTar`,整個夾具樹 sha256 不變 |
  | 來源以別名給定,目標以實體路徑給定 | PA02 | PA05(來源別名,目標即來源、目標為來源上層) | 同上 |
  | 兩側各以不同連結路徑給定 | PA03 | PA05(兩側別名,目標即來源) | 同上 |
  | 8.3 短名(磁碟區啟用短名時) | PA04 | PA04 | 同上 |
  | 本機管理共用(Windows:`\\localhost\C$`、`\\127.0.0.1\C$`、`\\<本機名稱>\C$`;該主機名稱於本機不可用者略過該名稱) | PA04b(目標側、來源側各一) | PA04b(目標側、來源側各一) | 同上;換算函數單測 PA11(只換算本機管理共用,其他主機與自訂共用名原樣) |
  | 工作目錄以別名給定(`chdir` 進連結)/目標以別名指向工作目錄 | PA06(兩個方向,Windows 限定) | PA06(同) | 同上 |
  | `subst` 磁碟(虛擬磁碟機) | 不建系統層虛擬磁碟機,僅探測(`fs.realpathSync.native` 換算為底層路徑,2026-12-06 實測);換算由 `fs.realpathSync.native` 完成,本套件之 `realPathOf` 與 junction 案(PA01–PA10)同一程式路徑 | 同左 | 同上 |
  | 別名與來源互不包含(對照) | PA07 | PA07 | 照常產出,落點為實體路徑所指之位置 |
  | 目標位於來源內,目標或來源以別名給定,列舉時排除既有目標與暫存 | — | PA08(mZip)、PA09(m7z,含無副檔名之落點,第 1 次與第 2 次) | 壓縮檔不含目標與 `.wzip-` |
  | 路徑中段為連結但取不到實體路徑(懸空、權限不足) | 退回字面判定(後備) | 同左 | 不致比字面判定更寬;未另測權限不足 |
- 站點全集(`src/`):

  | 站點 | 判定 | 判準 |
  |---|---|---|
  | `replaceTarget.mjs` `isSameOrInside` | 同一路徑與之內皆經 `isPathInside(fd, p, { includeSelf: true })` | 已套(2026-12-06,Z5;接線 RT22,變異 M23) |
  | `replaceTarget.mjs` `getTargetError`:工作目錄位於目標內 | `isSameOrInside(c, t)`,字面與實體(`realPathOf`)各一組 | 已套(經 `isSameOrInside`;別名 PA06) |
  | `replaceTarget.mjs` `getTargetError`:來源位於目標內 | `isSameOrInside(s, t)`,同上 | 已套(別名 PA01–PA05) |
  | `replaceTarget.mjs` `getTargetError`:目標為根目錄 | `path.parse(t).root === t`,同上 | 已套 |
  | `replaceTarget.mjs` `replaceTarget`:7z 補名後之實際落點 | 產出後對落點再跑 `getTargetError` 與種類檢查(R12) | 已套 |
  | `mZip.mjs` `zipFolder`:列舉項目位於進行中之暫存資料夾內 | `isSameOrInside(p, fdTempFrame)`,`fdTempFrame = inFrame(fdTemp, fdSrc)` | 已套(別名 PA08) |
  | `m7z.mjs` `getExcludes`:目標(落點)位於來源內 | `isSameOrInside(landing, fdSrc)`,`landing = inFrame(getLanding(fpTarAbs), fdSrc)` | 已套(別名 PA09、補名 MZ21) |
  | `mZip.mjs` `zipFolder`:排除既有目標 | `path.relative(fpTarFrame, p) !== ''`,`fpTarFrame = inFrame(fpTar, fdSrc)` | 已套(同一路徑;別名 PA08) |
  | `m7z.mjs` `zip()`:交給 7z 之壓縮來源(`zipFile`、`zipFolder`) | `path.resolve(fpSrc)` | 已套 |
  | `m7z.mjs` `unzip`:交給 7z 之壓縮檔與輸出路徑 | `path.resolve(fpSrc)`、`'-o' + path.resolve(fdOut)` | 已套(`fdOut` 由 `replaceTarget` 給出時已為絕對路徑) |
  | `mZip.mjs` `zipFolder`:根目錄名 | `path.basename(path.resolve(fpSrc))`,空字串時無根目錄項 | 已套 |
  | `mZip.mjs` `zipFile`:項目名 | `path.basename(path.resolve(fpSrc))` | 已套 |
  | `mZip.mjs` `zipFolder` 之子項名 `path.join(bn, path.relative(fpSrc, item.path))` | `path.relative` 兩端皆解析,與寫法無關 | 已套(不需另行解析) |
  | `m7z.mjs` `getExcludes` 之 `-x!` 相對路徑 | 由已解析之路徑組成 | 已套 |
  | `mZip.unzip` 之 `path.join(fdOut, entry.filename)` 落點、`m7z.unzip` | 交 zip.js／7z(見上規則) | 刻意不套 |
  | `test/tools/replaceTargetV1047.mjs`、`mZipV1047.mjs` | 凍結之 1.0.47 對照 | 刻意不套(R3) |

- 對應測試:`test/unit-replaceTarget.test.mjs` RT01、RT02、RT07、RT08(`isSameOrInside` 判定表)、RT09(工作目錄)、RT10(來源)、RT11–RT13(`zipFolder` 暫存排除;以掛鉤使暫存內之寫出中壓縮檔於列舉前已落地,不依串流開檔時序)、RT14–RT16(`m7z.zipFolder` 排除參數,需 7-Zip,來源給絕對路徑)、RT17(含 NUL 之公開函數行為)、RT18–RT21(四個站點之接線:`test/tools/wiringIsPathInside.mjs` 以解析掛鉤換替身);`test/unit-mZip.test.mjs` UZ06、UZ10(解壓項目名)、TG09、TG10(既有目標之同一路徑,含大小寫),`test/unit-m7z.test.mjs` TG09(不以 `./` 起首之相對來源且目標在來源內)、MZ18(各種相對寫法之壓縮檔內名稱)、MZ19(解壓之路徑寫法)、MZ11、MZ20(解壓之上層與絕對路徑項目名不寫出目標外),`test/unit-mZip.test.mjs` ZF14、ZD11(來源寫法不影響項目名)、ZD12(根目錄來源;`test/tools/rootSrcProbe.mjs` 以解析掛鉤換列舉替身,不掃描磁碟),`test/unit-zipRead.test.mjs` P04f(列舉與讀取);別名:`test/unit-pathAlias.test.mjs` PA01–PA11(目標側、來源側、兩側皆別名、8.3 短名、PA04b 本機管理共用、壓縮目標即來源或來源上層、工作目錄別名〔兩個方向,Windows 限定:`process.chdir` 進連結於 Windows 保留別名路徑,POSIX 則解析為實體路徑〕、互不包含之對照、列舉排除〔mZip、m7z,含無副檔名之落點,各驗第 1 次與第 2 次〕、PA10 `realPathOf`／`inFrame` 之換算〔不需 7-Zip〕、PA11 `uncLocalToDrive`),`test/unit-m7z.test.mjs` MZ21(補名後落點之排除:無副檔名、`.zip`、含點之無效副檔名、點開頭、尾端點).指令:`npx mocha --no-parallel test/unit-replaceTarget.test.mjs test/unit-pathAlias.test.mjs --timeout 180000`.
- 變異:`node test/tools/mutateReplaceTarget.mjs [M編號,...]`(M1–M61,各自須使至少一條測試轉紅;M24–M43 見 R11、R12,M44–M49 為別名〔PA01–PA10〕,M58–M61 為本機管理共用之換算〔M58→PA04b,M59–M61→PA11〕,M50–M53 為 7z 補名落點〔MZ21〕,M54–M57 見 R11;M1 為退回前綴判定,M15、M23 為改回自寫判定〔行為相同,只有 RT18–RT22 能抓〕,M16 為既有目標回到未經實體路徑換算之字串比較〔`p !== fpTarFrame` 為等價改動:`inFrame` 已把目標換算為與列舉項目同一寫法,2026-12-06 以 6 種來源寫法 × 8 種目標寫法〔大小寫、`./`、`..`、連結、8.3 短名〕對 288 個列舉項目比對,兩式差異 0 項、目標位於來源內者原式恰命中 1 項,不列入工具〕,M17 為拿掉既有目標排除,M18 為拿掉 7z 來源之 `path.resolve`,M19、M21 為項目名回到原字串,M20 為根目錄來源仍加根目錄項,M22 為拿掉解壓壓縮檔路徑之 `path.resolve`;解壓輸出路徑之 `path.resolve` 拿掉為等價改動〔傳入值已解析,`unit-m7z` 全過〕,不列入工具);跑變異前先以未改之 `src` 跑各組測試,有紅即中止;`--src=<資料夾>` 可改測指定原始碼(取修前結果).`src` 改動後樣式可能不再命中而丟錯,須同步更新該工具之樣式.

## R11 opt 之讀取與檢測(單一擁有者 `src/readOpt.mjs`)

- 規格來源:主控派工(排程第 951 項,wr1206 盤查 Z1、Z10、Z11、Z12 與審計報告高1);跨套件規格〈輸入參數之檢測機制〉K3(決定是否加密、壓縮程度、回傳型態之 opt 鍵為 K3 例外:給了而無效即拒絕,不改用預設)、K9(訊息不回顯輸入值)、V4(opt 須為一般物件)、V16(每入口單一通道、每層一致)、V17(檢測先於任何副作用);主控裁示(2026-12-06,排程第 951 項②續,裁5 乙):參數檢測一律 reject 固定字串,與同族 w-docx2pdf、w-docx-split 之「參數檢測＝字串、檔案操作失敗＝`Error`」一致.
- 規則:`mZip.zipFile`、`zipFolder`、`unzip`、`readEntry` 與 `m7z.zipFile`、`zipFolder`、`unzip` 之 opt 一律於入口(來源檢查之後、任何建立、刪除、改名與寫出之前)經 `readOpt(tag, opt, spec)`(wsemi `getOptReader`):
  - `opt.pw`:`rd.strict` 且 `isstr`,`undefined`、`null` 取 `''`(不加密),給了而非字串(數字、布林、物件、包裝物件、BigInt、Symbol)reject `invalid opt.pw: must be a string`;`m7z` 之 `-p` 參數與 `mZip` 之 `password` 只由此值組成,不得出現 `-pnull`、`-pfalse`.
  - `opt.level`(壓縮入口):`rd.strictInt('level', 預設, { min: 0, max: 9 })`,預設 mZip 9、m7z 1,數字字串視為有效整數(轉為數值使用),無效 reject `invalid opt.level: must be an integer from 0 to 9`.
  - `opt.type`(`readEntry`):`rd.strict`,只收 `'text'`、`'u8'`,`undefined`、`null` 取 `'text'`,無效 reject `invalid opt.type: must be 'text' or 'u8'`.
  - opt 本身:`undefined`、`null` 為未給;非一般物件(陣列、字串、數字、布林、函數、類別實例)reject `invalid opt: must be a readable object`.
  - **通道(V16,2026-12-06 起)**:`readOpt` 不拋錯,回傳 `{ error, pw, level, type }`,`error` 為固定訊息字串(無誤時 `''`),由各入口 `Promise.reject(o.error)`;參數檢測類(opt、路徑、來源、`filename`)一律 reject 固定字串且不含輸入值,檔案操作失敗(讀寫、7z、zip.js)之 reject 值維持修前原狀,本輪不統一(檔案系統與 zip.js 之失敗為 `Error`,7z 之失敗為 7z 輸出文字,`m7z.unzip` 以 `err.toString()` 恆為字串,皆為既有行為;`readOpt` 之 `catch` 只接 wsemi `rd.strict`/`rd.strictInt` 之固定訊息 `invalid opt…`,其餘以 `'invalid opt'` 取代,不外洩原訊息;該分支於 wsemi 1.9.104 實際不可達:`getOptReader.mjs` 之三處拋錯皆以 `invalid opt` 起首).
  - `readEntry` 之 `filename` 為必須參數,以 `isestr` 判定(非空原始字串,包裝物件亦拒),訊息維持 `invalid filename`;`listEntries`、`readEntry` 之記憶體來源以 `isu8arr` 判定(跨 realm 之 `Uint8Array` 與 `Buffer` 收,偽造 `Symbol.toStringTag` 之物件與陣列不收).
  - 來源之存在與種類以 `fsExists`(lstat)＋`fsIsFile`／`fsIsFolder` 判定(只認一般檔案與實體資料夾本身;懸空連結為「存在而非檔案／資料夾」).
- 盤點指令:`git grep -nE "readOpt|getOptReader|get\(opt|opt\.(pw|level|type)|existsSync|lstatSync|instanceof Uint8Array" -- src`(重盤時 `get(opt` 與 `instanceof Uint8Array` 應為 0 處;`existsSync` 只剩 `m7z.setProg`〔Z9,併 wsemi 第 917 項,wsemi 之 `fsIsFile` 尚無 followLink〕與 `mZip.unzip` 解出時之內部判斷).
- 站點全集(2026-12-06):

  | 站點 | 讀取 | 判準 |
  |---|---|---|
  | `mZip.zipFile`、`zipFolder` | `readOpt(…, { level: 9 })` | 已套 |
  | `mZip.unzip` | `readOpt(…)`(只 pw) | 已套 |
  | `mZip.readEntry` | `readOpt(…, { type: 'text' })`;`filename` 為 `isestr` | 已套 |
  | `m7z.zipFile`、`zipFolder` | `readOpt(…, { level: 1 })` | 已套 |
  | `m7z.unzip` | `readOpt(…)`(只 pw) | 已套 |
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

## R12 取代目標之種類與實際落點(裁1 甲;排程第 951 項高2、中2、Z2、Z3、Z4、Z7)

- 規格來源:主控裁示(任務夾 `decisions.tsv` 裁1 甲):壓縮目標定義為檔案,`zipFile`／`zipFolder`／`m7z` 之目標為既有資料夾一律 reject;`unzip` 解壓至既有資料夾之覆寫設計(MZ08)不動.原則:拒絕為收嚴,不做舊版相容.
- 規則:
  - `replaceTarget(fpTar, fpSrc, fun, kind)` 之 `kind` 為產物種類:`'file'`(壓縮檔)或 `'folder'`(解壓資料夾);目標之現況種類以 wsemi `fsExists`(lstat,不跟進連結)、`fsIsFile`、`fsIsFolder` 判為 `none`、`file`、`folder`、`other`(連結〔含指向資料夾、指向檔案、懸空者〕與特殊項目);`none` 或與 `kind` 相同者放行,其餘 reject `invalid fpTar: must be a file or not exist`(壓縮)或 `invalid fpTar: must be a folder or not exist`(解壓),**先於建立上層資料夾、暫存資料夾、刪除、改名與寫出**,既有項目(含連結所指處)逐位元不變.
  - 實際落點:`fun` 產出後取暫存資料夾內唯一產出之檔名(7z 於目標無副檔名時補 `.7z`,落點與 `fpTar` 不同),對 `path.join(path.dirname(fpTar), 產出檔名)` 再跑 `getTargetError`(來源本身、來源之上層、工作目錄、根目錄皆 `unsafe fpTar`;位置判定含實體路徑,見 R10)與種類檢查,不通過者 reject,先於任何刪除與改名(暫存清除、既有項目不變).
  - `getTargetError` 之目標字串以 wsemi `chkPath` 判定(非空字串且不含 NUL),不合者 `invalid fpTar`(固定字串,不含輸入值),先於建立上層資料夾.
  - 取代時之刪除:備份(既有目標改名後之舊項目)與暫存資料夾經 `fsDeleteFileSafe`(舊項目為檔案)、`fsDeleteFolderSafe`(舊項目為資料夾、暫存)並以 `chkFsResult` 檢查結果;失敗僅回 `false`(不拋錯,不蓋過原始錯誤,不使已完成之取代變為失敗).
- 盤點指令:`git grep -nE "rmSync|rmForce|existsSync|renameSync|fsDelete|getKind|kind" -- src/replaceTarget.mjs`(`rmSync` 應為 0 處).
- 輸入空間表(目標種類 × 入口):

  | 目標種類 | zipFile／zipFolder(mZip、m7z) | unzip(mZip、m7z) |
  |---|---|---|
  | 不存在 | 建立(上層不存在時自動建立):ZF/ZD/MZ 既有 | 建立:TK03 |
  | 既有檔案 | 取代(行為不變):TK02 | reject `must be a folder or not exist`,檔案不變:TK04、TK11 |
  | 既有空資料夾 | reject `must be a file or not exist`,不變:TK01 | 整個取代(MZ08 之設計不變):TK03 |
  | 既有非空資料夾 | reject,資料夾與內容逐位元不變:TK01、TK11 | 整個取代,原內容不保留:TK03、MZ08、TG02 |
  | 連結(指向非空資料夾) | reject,連結與所指資料夾不變:TK01 | reject,不變:TK05 |
  | 懸空連結 | reject,連結仍在:TK01 | 與連結同走 `other` 分支(未另測) |
  | 指向檔案之連結 | `other` 分支(本機無建立符號連結之權限,未測) | 同左 |
  | 含 NUL | reject `invalid fpTar`,不建立任何資料夾:TK10 | 同左:TK10 |
  | 7z 補名落點:來源在 `x/data.7z/` 內、目標 `x/data` | reject `unsafe fpTar`,來源與同夾他檔不變:TK06(zipFolder、zipFile) | 不適用 |
  | 7z 補名落點為來源檔案本身 | reject `unsafe fpTar`:TK07 | 不適用 |
  | 7z 補名落點為既有資料夾(不含來源) | reject `must be a file or not exist`:TK08 | 不適用 |
  | 7z 補名落點為連結(含指向資料夾者) | reject `must be a file or not exist`,連結與所指資料夾不變:TK13 | 不適用 |
  | 7z 補名落點為既有檔案 | 取代(行為不變):TK12 | 不適用 |
  | 7z 補名落點安全(對照) | 產出 `x/data.7z`:TK09 | 不適用 |

- 對應測試:`test/unit-targetKind.test.mjs` TK01–TK13(m7z 之目標種類與 NUL 之拒絕先於起 7z,未安裝 7-Zip 時 TK01、TK04、TK05、TK10、TK11 之 m7z 列亦執行;TK02、TK03、TK06–TK09、TK12、TK13 須 7-Zip),`test/unit-replaceTarget.test.mjs` RT17(NUL)、RT22(includeSelf 接線)、RT23–RT25(刪除接線;`test/tools/wiringFsSafe.mjs`);指令 `npx mocha --no-parallel test/unit-targetKind.test.mjs test/unit-replaceTarget.test.mjs --timeout 180000`.
- 變異:`node test/tools/mutateReplaceTarget.mjs M34,M35,M36,M37,M38,M39,M40,M41,M42,M43`(2026-12-06 全數轉紅:M34 入口拿掉種類檢查→TK01、TK11、M35 落點拿掉種類檢查→TK08、M36 落點拿掉位置檢查→TK06、TK07、M37 資料夾不認→TK03、M38 解壓目標為檔案時放行→TK04、TK11、M39 連結視為不存在→TK01、TK05、M40 NUL 回到 typeof→TK10、M41 備份刪除一律用資料夾函數→RT23–RT25、M42 刪除不檢查結果→RT23–RT25、M43 暫存不清除→TK02、TK03、TK06–TK09);續輪新增 M44–M49、M58–M61(別名,見 R10:PA01–PA11)與 M50–M53(7z 補名落點之排除,MZ21).
- 已知限制:①清理(備份與暫存之刪除)失敗時殘留於目標同層(名稱含 `.wzip-old-`、`.wzip-tmp-`),不使呼叫失敗(JSDoc 已載行程被強制終止時同);②種類檢查與改名之間有極短空窗(落點於產出後另檢一次以縮小之,不排除他行程於其間放入項目,replaceTarget 既有限制:跨行程);③壓縮目標若為「指向檔案之連結」亦被拒(連結不被取代;舊版會以產出之檔案取代該連結),與其他連結同處理;④路徑別名之位置判定已於 2026-12-06(續輪)補上(R10:字面與實體路徑各判一次),原限制消除;⑤`m7z` 目標無副檔名且位於來源內時之排除樣式已改以補名後之實際落點組成(R10 `getLanding`、`inFrame`;MZ21、PA09),原限制消除;⑥`getLanding` 之補名規則(目標檔名不含 `.` 時補 `.7z`)為對 7-Zip 26.01 之實測,非 7z 之公開承諾,7z 升版若改變規則,MZ21 會轉紅(落點之位置與種類檢查不依賴此預測,以產出後之實際檔名為準,故預測失誤只影響排除樣式,不致刪除來源);⑦`realPathOf` 與改名之間有極短空窗(他行程於其間把連結指向他處),與②同屬跨行程之既有限制.

## 變更紀錄

| 日期 | 項 | 內容 | 行為改變 |
|---|---|---|---|
| 2026-12-19 | 第 1370 項下游 | R5:暫存與備份名之目標名前段由自寫 `headBytes` 改經 wsemi `strleft` 之 `opt.byUtf8Bytes`(1.9.118 起),刪自寫函數 | 無(呼叫端範圍內新舊逐值相同) |
