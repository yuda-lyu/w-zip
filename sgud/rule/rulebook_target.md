# 規則帳本:取代目標

本檔為 `rulebook.md` 之分冊(2026-12-26 起,只搬移),總說明與〈分冊索引〉見該檔.內文之「本檔」「上節」「下表」等為拆分前之說法,所引之條號與節依〈分冊索引〉找到所在之檔.

## R5 replaceTarget 機制(暫存同層、成功才取代、失敗清除、備份還原);目標種類與落點之檢查見 R12

- 規則:`replaceTarget` 於目標同層暫存資料夾產出、成功後才以產物取代目標,失敗時清除暫存而不變動既有目標;`writeZip` 只在 `fun(fpOut)` 內產出單一檔案.(`isSameOrInside` 之路徑判定見 R10.)
- 規則(2026-12-18 起,改名經 wsemi;直接呼叫 `fs.renameSync` 只限 `renameNative` 一處,供下列裝置／磁碟區形式之目標與還原資料夾備份使用):
  - 檔案產物:先以 `fsRenameFileSafe(…, { overwrite: true })` 一次取代目標(目標無消失之空窗);失敗者退回「移開再就位」——Windows 下目標被他行程以一般方式開著(共用刪除)或具唯讀屬性時,覆蓋改名回 `EPERM`,移開再就位仍可成功(實測).
  - 資料夾產物與上述退回路徑:既有目標改名備份(`genName(目標, 'old')`)、產物改名就位、失敗則還原備份、成功後刪備份.
  - 還原檔案備份(`restoreOldFile`,2026-12-26 起):建立硬連結(備份名→目標)後刪去備份名,不以改名還原.建立硬連結不需先讀目標之狀態,且目標處已有他項(移開後由他行程放入)者必失敗(`EEXIST`),不會蓋掉該項;以改名還原者,他項為檔案而狀態讀不到時會被蓋掉(TK23).檔案系統不支援硬連結者不改以改名還原,備份留於目標同層並列入 `leftovers`(TK24).裝置形式(`isDeviceForm`)之備份名以原生 `fs.unlinkSync` 刪除(wsemi 之刪除函數拒收該形式;B12).
  - 還原資料夾備份(`restoreOldFolder`,2026-12-25 起;資料夾不能建立硬連結):先以就位所用之同一改名函數還原;失敗而目標處讀不到狀態或不存在者,再以原生改名還原一次.理由:wsemi 之改名函數須先讀得到兩路徑之狀態才改名,既有目標移開後狀態一直讀不到者,就位與還原會一併失敗,原位置變成沒有目標(修前實測).目標處已有他項者不蓋(原生改名於目標處有檔案或非空資料夾時亦失敗),原內容留為備份.
  - 上述「移開、換入、還原」由本套件組合 wsemi 之單步改名,不改用其整合選項 `fsRenameFileSafe(…, { overwrite, useBackupFallback, backupName })`、`fsRenameFolderSafe(…, { overwrite, backupName })`(2026-12-19 排程第 1366 項以一次性探針實測 125 情境,改用後 25 格不同;探針未入庫):①整合之檔案退路只在占用類錯誤(`EPERM`、`EBUSY`、`EACCES`)走,覆蓋改名以非占用類碼(`EXDEV`、`EIO`、`EEXIST` 等)失敗即整筆失敗,本套件照舊移開再就位(B11);②`backupName` 之回傳值須過 Windows 嚴格檔名規則,保留裝置名之目標(`con.zip`、`aux` 等)於任何寫入前整筆拒收;③清除備份須取得檔案識別(ino),取不到之檔案系統上備份殘留;④不存在之檔案目標只有一輪重試(本套件覆蓋與就位各一輪).裝置／磁碟區形式之原生改名仍須自寫,改用後是兩套流程並存;資料夾半邊只有②③之差異,改用須另寫檔名淨化且使 ino 取不到之檔案系統留下備份,同樣不改.
  - 改名失敗一律以 `chkFsResult(…, 'failed to replace fpTar')` 拋固定訊息之 `Error`(訊息不帶路徑;系統有提供錯誤碼且在 `chkFsResult` 允許集合內者帶於 `code`;`UNKNOWN` 自 wsemi 1.9.128 起才在集合內,之前不帶);**還原備份之失敗不得蓋過原錯誤**(還原不拋錯),備份留於目標同層.
  - 殘留之說明(`addLeftovers`,2026-12-26 起):失敗而暫存清不掉或備份還原不了者,拋出之錯誤附 `leftovers`(殘留項目之絕對路徑陣列;沒有殘留者不附此鍵),原錯誤物件與其訊息、`code` 不變(RT28、RT29).錯誤為字串(固定字串、7z 之失敗)或不可擴充之物件者照原值拋出,不附(RT30).六個入口皆原樣交回錯誤,不轉為字串(`m7z.unzip` 於 1.0.122 以前轉為字串而遺失 `code` 與 `leftovers`;TK14、TK16、PA12、B07).取代已完成而只剩備份或暫存刪不掉者仍為成功,不另通知.
  - 占用類錯誤(`EPERM`、`EBUSY`、`EACCES`)之重試由 wsemi 函數為之(單一擁有者,本套件不疊加重試).
  - `\\?\Volume{…}` 與 `\\.\…` 形式之目標先經 `toDriveForm` 換算為磁碟機形式:wsemi 之改名、刪除視該二形式為受保護路徑而拒收.換算不到者(如磁碟區 GUID 路徑之根目錄下,`isDeviceForm`)改以原生 `fs.renameSync`(改版前之行為:寫得出,暫存與備份刪不掉而殘留;B09).該類目標不套用名稱之限制(R12),故上層資料夾亦以原生建立,不經 `fsCreateFolder`(B09;變異 M179).
  - posix 之目標名稱以字面 `\` 結尾者,改名為 wsemi 判定之受保護路徑而 reject(README〈Breaking changes〉).
- 規則(2026-12-30 起):目標之上層資料夾不存在而由本次建立者(`listMissing` 於建立前記下):①不收入壓縮檔——來源於建立之前列舉(`readSrc`,`mZip`),7z 自行列舉者以參數排除其最上層(`fun` 之第 2 引數 `fdNew`);②任何失敗後以 `removeEmpty` 由內而外移除其中仍為空者(`rmdir`,已有他項者留下),原已存在之上層不動.測試 SV01、LD04、LD05、MA06;變異 M159–M161.
- 規則(2026-12-30 起):**檔案系統之原生錯誤不外拋**.其訊息帶完整路徑,一律改為固定訊息之 `Error` 並於 `code` 帶錯誤碼:建立上層與暫存、產出、就位之失敗於 `replaceTarget` 之 `catch` 單一處經 `hidePath`(錯誤之 `path` 或 `syscall` 為字串者)改為 `failed to replace fpTar`;讀來源者見 R15.`syscall` 亦須看:寫入已開啟之檔案時之失敗(如磁碟滿)沒有 `path`.固定字串、7z 之失敗、zip.js 之錯誤(兩鍵皆無)照原值.測試 LD06、LD07、LD12(三個寫出入口)、SV06、SV07;變異 M162、M163、M196、M197.
- 規則:暫存與備份名稱由 `genName(目標, 'tmp'|'old')` 產生(單一擁有者):`<目標名稱前段>.wzip-<tag>-<pid>-<時間>-<隨機碼>`,整個名稱之 UTF-8 位元組數不超過 255(目標名稱超長者取其前段,不切斷碼位;截短經 wsemi `strleft` 之 `opt.byUtf8Bytes`,本套件不自寫截短迴圈;上限 `255 - 後綴位元組數` 恆為正,後綴不逾 41 位元組——`strleft` 對負數之上限回整串,呼叫端不得傳入);殘留之辨識以名稱含 `.wzip-tmp-`／`.wzip-old-` 為準,唯一性由後綴提供.
- 2026-12-06 起(排程第 951 項,裁1 甲)於上列機制之前後加檢查(R12):①目標之種類須與產物相同(壓縮目標為檔案、解壓目標為資料夾),不同則 reject,先於任何建立、刪除、改名與寫出;②實際落點(7z 補 `.7z` 後之產出檔名)於產出後、改名前另跑目標之位置與種類檢查;③`getTargetError` 之目標字串以 wsemi `chkPath` 判定(含 NUL 者先於建立上層資料夾即拒);④備份與暫存之刪除經 wsemi `fsDeleteFileSafe`／`fsDeleteFolderSafe` 並以 `chkFsResult` 檢查結果,刪除失敗不使已完成之取代變為失敗(備份與暫存殘留於目標同層,名稱含 `.wzip-old-`、`.wzip-tmp-`).
- 對應測試:既有 `unit-mZip.test.mjs` TG01–TG08(TG04 改名失敗之固定訊息與 `code`)、ZF/ZD 系列;ER01/ER02/ER08 之失敗路徑;刪除接線 `unit-replaceTarget.test.mjs` RT23–RT25(`test/tools/wiringFsSafe.mjs`);占用、非占用類之覆蓋失敗、還原失敗、唯讀、裝置與 GUID 形式目標 `unit-busyTarget.test.mjs` B01–B12;目標移開後讀不到狀態或已有他項之還原 `unit-targetKind.test.mjs` TK20、TK21、TK23、TK24;失敗後之殘留 `unit-replaceTarget.test.mjs` RT28–RT30;長名稱 `unit-longName.test.mjs` L01–L07(L07 為截短結果與逐碼位參考算法逐值對拍);R12 之各測試.
- 盤點指令:`git grep -nE "byUtf8Bytes|Buffer\.byteLength\(c\)|for \(let c of" -- src`(截短只此一處經 `strleft`,不應出現自寫之逐碼位累加).

## R12 取代目標之種類與實際落點(裁1 甲;排程第 951 項高2、中2、Z2、Z3、Z4、Z7)

- 規格來源:主控裁示(任務夾 `decisions.tsv` 裁1 甲):壓縮目標定義為檔案,`zipFile`／`zipFolder`／`m7z` 之目標為既有資料夾一律 reject;`unzip` 解壓至既有資料夾之覆寫設計(MZ08)不動.原則:拒絕為收嚴,不做舊版相容.
- 規則:
  - `replaceTarget(fpTar, fpSrc, fun, kind)` 之 `kind` 為產物種類:`'file'`(壓縮檔)或 `'folder'`(解壓資料夾);目標之現況種類以 wsemi `fsGetEntryKind`(單次 lstat,不跟進連結)判為 `none`、`file`、`folder`、`other`(連結〔含指向資料夾、指向檔案、懸空者〕與特殊項目),讀不到狀態者見 R15;`none` 或與 `kind` 相同者放行,其餘 reject `invalid fpTar: must be a file or not exist`(壓縮)或 `invalid fpTar: must be a folder or not exist`(解壓),**先於建立上層資料夾、暫存資料夾、刪除、改名與寫出**,既有項目(含連結所指處)逐位元不變.
  - 落點於產出前決定(2026-12-30 起):`m7z` 之壓縮以 `getLanding` 由目標算出落點(檔名不含 `.` 者補 `.7z`;其餘於 Windows 去除尾端之點**與空白**,兩者處置一致;去除後為空者照原名而由下項拒收),經 `replaceTarget` 之 `getLanding` 選項於入口通過同一套位置與種類檢查,暫存內之產出檔亦用落點之名稱(去除尾端點後不含 `.` 者,交給 7z 之名稱加回 `.` 使其不補副檔名).落點之任一段為 Windows 其他程式開不了之名稱者,於建立任何項目之前 reject `failed to replace fpTar`(wsemi `chkPath` 之 `winName`;裝置形式之目標不套用).
  - 結果之落點(2026-12-30 起):`m7z.zipFile`、`m7z.zipFolder` 之結果增加 `fpTar`,值為 `replaceTarget` 實際就位之絕對路徑(`fpFinal`);`state` 仍為輸入之路徑,`msg7z` 不變.理由:使用端只有輸入之路徑時不知道實際檔名,其後之清理會把剛產出之檔案當成他檔.`mZip` 不改檔名,結果維持字串.測試 LD01–LD03、LD10;變異 M50、M52、M53、M156–M158.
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
- 已知限制:①清理(備份與暫存之刪除)失敗時殘留於目標同層(名稱含 `.wzip-old-`、`.wzip-tmp-`),不使呼叫失敗(JSDoc 已載行程被強制終止時同);呼叫本身失敗者另以 `leftovers` 列出(R5);②種類檢查與改名之間有極短空窗(落點於產出後另檢一次以縮小之,不排除他行程於其間放入項目,replaceTarget 既有限制:跨行程);③壓縮目標若為「指向檔案之連結」亦被拒(連結不被取代;舊版會以產出之檔案取代該連結),與其他連結同處理;④路徑別名之位置判定已於 2026-12-06(續輪)補上(R10:字面與實體路徑各判一次),原限制消除;⑤`m7z` 目標無副檔名且位於來源內時之排除樣式已改以補名後之實際落點組成(R10 `getLanding`、`inFrame`;MZ21、PA09),原限制消除;⑥`getLanding` 之補名規則(目標檔名不含 `.` 時補 `.7z`)為對 7-Zip 26.01 之實測,非 7z 之公開承諾,7z 升版若改變規則,MZ21 會轉紅(落點之位置與種類檢查不依賴此預測,以產出後之實際檔名為準,故預測失誤只影響排除樣式,不致刪除來源);⑦`realPathOf` 與改名之間有極短空窗(他行程於其間把連結指向他處),與②同屬跨行程之既有限制;⑧Windows 上實際落點之任一段名稱以點或半形空白結尾,或為無副檔名之保留裝置名(`NUL`、`CON` 等)者,reject `failed to replace fpTar`(不帶 `code`),訊息與取代失敗相同而看不出是名稱之問題;既有同名目標不變(TK26),2026-12-30 起一律於產出前拒收(LD03 驗 `replaceTarget` 一層;LD13 由 `mZip`、`m7z` 之六個壓縮與解壓函數驗:不啟動 7z、不建立任何資料夾、不寫檔).`m7z` 之壓縮以補名後之落點判定,故 `o.`、`nul` 一類於補名或去除尾端字元後可用者照常產出(`o`、`nul.7z`).

## R15 目標之狀態或實體路徑讀不到不等於不存在(單一擁有者 `src/replaceTarget.mjs` `getKind`、`realPathOf`)

- 規則:
  - 判定目標(與 7z 補名後之實際落點)存在與否及其種類,只經 `getKind(fp, 訊息)`:以 wsemi `fsGetEntryKind` 取得,`{ success }` 為既有意義(`link`、`other` 併為 `other`),`{ error }` 經 `chkFsResult` 拋固定訊息之 `Error`(不帶路徑,系統有提供錯誤碼時帶於 `err.code`),不歸入任何種類,也不重試.
  - 位置判定(`getTargetError`)與列舉排除(`inFrame`)所需之實體路徑經 `realPathOf`:只有不存在(`ENOENT`、`ENOTDIR`)與換算不出磁碟機形式(`EISDIR`,及 `ENOENT` 而 `lstat` 取得到者)往上層退,其餘錯誤碼於遇過 `EISDIR` 以前拋 `can not read the state of fpTar`,不退回字面路徑;遇過 `EISDIR` 以後一律照舊往上層退(錯誤碼與形式見 R10).
  - 路徑過長(`ENAMETOOLONG`)同樣拒收:「一個過長之項目不使整次工作中止」之例外只適用於逐項清理、掃描,本套件之目標由呼叫端給定,拒收不影響他項.此碼與 `ELOOP`(連結互指)非暫時問題,再執行亦同,README 載明.
  - 單段過長(2026-12-26 起):Windows 對任一段逾 255 個字元之路徑,取狀態得 `ENOENT`,形同不存在,會先建立上層資料夾才失敗;由 `getKindError` 逐段檢查而拋 `can not read the state of fpTar` 且 `code` 為 `ENAMETOOLONG`(TK25;恰 255 者照常,L01–L05).其他平台由系統回該碼.
  - 種類檢查(入口、落點)讀不到者拋 `can not read the state of fpTar`:入口先於建立上層資料夾與暫存,落點先於任何刪除與改名(暫存清除).
  - 取代前之備份判定(`commit`)讀不到者拋 `failed to replace fpTar`,先於移開與就位;不當成不存在而略過備份,亦不試著移開.移開之後才讀不到者,就位失敗後把既有目標還原至原位(R5 `restoreOldFile`、`restoreOldFolder`),拋就位之原錯誤.
  - 失敗之該次既有目標仍在原位且內容不變,恢復可讀後再執行即成功;連暫存或備份之狀態亦讀不到者,該項(`.wzip-tmp-`;取代已完成者另有 `.wzip-old-`)殘留於目標同層(R12 已知限制①).
  - 壓縮來源之子資料夾讀不到狀態或內容時,不得回成功而漏收其內容,亦不得漏檢其內之連結(R13):由列舉函數 wsemi `fsTreeFolder` 拋錯,本套件於 `treeSrc` 接住並改為 `can not read the state of fpSrc`(帶 `code`);列舉後之複核(`isBadLink`)讀不到者同一訊息.漏收與漏檢於 wsemi 1.9.128 起才完全排除(見已知限制③).
- 盤點指令:`git grep -nE "fsExists|fsIsFile|fsIsFolder|fsGetEntryKind|existsSync|lstatSync|[^l]statSync|realpathSync|readdirSync|fsTreeFolder|treeSrc" -- src`(`src/replaceTarget.mjs` 之 `fsExists`、`fsIsFile` 應為 0 處,`fsIsFolder` 只於建立上層資料夾處 1 處(跟隨連結,不作目標之判定),`fsGetEntryKind` 只於 `getKind` 與 `restoreOldFolder` 內呼叫,`realpathSync` 只於 `realPathOf` 與 `layersOf`,`lstatSync` 只於 `chkLayer`、`isActiveTemp`、`listMissing`;`src/chkSrcLinks.mjs` 之 `fsIsFolder` 應為 0 處).
- 站點全集:

  | 站點 | 讀不到時之結果 | 判定 |
  |---|---|---|
  | `replaceTarget.mjs` `getKindError`(入口、落點兩處呼叫) | 拋 `can not read the state of fpTar` | 已套 |
  | `replaceTarget.mjs` `commit` 之備份判定 | 拋 `failed to replace fpTar` | 已套 |
  | `replaceTarget.mjs` `restoreOldFolder` 之 `fsGetEntryKind` | 視為目標不在原位,以原生改名還原 | 已套(還原之後備,不是略過檢查;有他項者不蓋).檔案目標之還原不讀狀態(`restoreOldFile` 建立硬連結) |
  | `replaceTarget.mjs` `layersOf` 之 `realpathSync.native`、`isSameOrInsideById` 之 `fsIsSameFile` | 視為識別不同,仍由路徑比對判定 | 刻意不套(為路徑比對以外之補充;路徑比對讀不到者已先拋錯) |
  | `replaceTarget.mjs` `realPathOf` 之 `realpathSync.native`(`getTargetError` 之目標、來源、工作目錄,`inFrame`,`toDriveForm`) | 拋 `can not read the state of fpTar`;遇過換算不出之層(`EISDIR`)者照舊往上層退,退至根仍取不到者回傳字面路徑 | 已套 |
  | `replaceTarget.mjs` `chkLayer` 之 `lstatSync`(`ENOENT` 之層是否真的不存在) | 拋 `can not read the state of fpTar` | 已套(不用 `fsGetEntryKind`:對無磁碟機代號之磁碟區內之資料夾回 `error`,該磁碟區會整個不能使用) |
  | `replaceTarget.mjs` `replaceTarget` 之 `readdirSync(fdTemp)` | 直接拋出,目標未動 | 不適用(本次自建之暫存) |
  | `mZip.mjs` `zipFile`、`zipFolder`、`unzip`、記憶體或檔案來源之檢查;`m7z.mjs` `zipFile`、`zipFolder`、`unzip` 之 `fsExists`＋`fsIsFile`／`fsIsFolder` | reject 來源無效,先於任何寫出 | 刻意不套(結果只決定拒絕,目標未動) |
  | `m7z.mjs` `setProg` 之 `existsSync`、`fsIsFile` | 回傳 `{ error }` | 刻意不套(同上) |
  | `chkSrcLinks.mjs` `isBadLink` 之 `lstatSync`、`statSync`(列舉已認出為連結者之指向處) | reject 來源含不可收之連結 | 刻意不套(該項確為連結,已為拒絕,R13) |
  | `chkSrcLinks.mjs` `isOther` 之 `fsGetEntryKind`(檔案項之種類) | 拋 `can not read the state of fpSrc`(帶 `code`) | 已套 |
  | `chkSrcLinks.mjs` `isBadLink` 之 `fsGetEntryKind`(子資料夾之複核) | 拋 `can not read the state of fpSrc`(帶 `code`) | 已套 |
  | `mZip.mjs` 讀來源檔案:`createFileReader` 之開啟、取大小、讀取(寫出兩入口與 `listEntries`、`readEntry`)、`readSrcFile`(`unzip`) | 拋 `can not read the state of fpSrc`(帶 `code`;`rejectSrc`),原為帶完整路徑之原生錯誤 | 已套(2026-12-30;SV06、SV07) |
  | `replaceTarget.mjs` `isActiveTemp` 之 `readdirSync`、`lstatSync` | 視為使用中而不收入 | 刻意不套(名稱已合本套件之完整樣式;剛被其建立者移除或正在寫入者即如此) |
  | `replaceTarget.mjs` `listMissing` 之 `lstatSync` | 該層與其上皆不列為本次建立者 | 刻意不套(只影響失敗後是否移除空資料夾;其後之建立照常報錯) |
  | `chkSrcLinks.mjs` `treeSrc` 之 `fsTreeFolder`(只由 `readSrc` 呼叫) | 列舉拋錯者拋 `can not read the state of fpSrc`(帶 `code`).wsemi 早於 1.9.128 者:子資料夾列舉失敗者拋錯,但其狀態單次讀不到者列為空資料夾——`zipFolder` 回成功而壓縮檔缺其內容、舊壓縮檔被取代,連結檢查漏檢其內之連結.1.9.128 起一律拋錯,reject 且舊壓縮檔不變 | 已套;早於 1.9.128 之漏收待相依下限提高(程式已接住兩種行為) |

- 對應測試:`test/unit-targetKind.test.mjs` TK14(六個入口之入口站點 × 三種錯誤碼,含恢復後再執行)、TK15(資料夾之實體位置讀不到)、TK16(六個入口之落點站點)、TK17(7z 補名後之落點)、TK18(備份判定:資料夾目標與被持檔之檔案目標)、TK19(對照:不存在者照常產出)、TK20(目標移開後讀不到狀態:其後一直讀不到、只在改名函數內讀不到兩式,原資料夾仍在原位且無 `.wzip-old-`)、TK21(目標移開後由他行程放入他項者不蓋)、TK22(真檔案系統之過長路徑,六個入口)、TK23、TK24(還原檔案目標:目標處已有他項而讀不到狀態、不支援硬連結)、TK25(單段過長,六個入口);`test/unit-pathAlias.test.mjs` PA12–PA22(實體路徑:別名之連結側 × 六個入口 × 三種錯誤碼、工作目錄、列舉排除之目標側與來源側、逐錯誤碼、三種磁碟根、`ENOENT` 之層以 `lstat` 確認、無磁碟機代號之磁碟區以裝置命名空間之寫法、目標換算為磁碟機形式、換算不出之層以上之逐層錯誤碼、連續換算不出而更上層為別名、其上層讀不到而更上層為別名);`test/unit-srcLinks.test.mjs` S15、S17、S18 與 `test/unit-zipStream.test.mjs` ER08(列舉來源失敗之訊息與 `code`,兩站點);`test/unit-srcState.test.mjs` SS01、SS02(來源資料夾及其內各路徑之 `lstat`、`stat`、`readdir`、`realpath` 逐次與持續讀不到:reject 而舊壓縮檔不變,或內容完整;有目錄連結者一律 reject;依已安裝之 wsemi 版本自動啟用,早於 1.9.128 者略過).注入為站點專屬(以呼叫堆疊認站點)且斷言命中次數;TK16、TK17、TK19 之 m7z 列須 7-Zip.
- 變異:`node test/tools/mutateReplaceTarget.mjs M62,M63,M64,M65,M66,M67`(M62 讀不到當成不存在、M63 當成種類不合→TK14–TK18,M64 備份判定讀不到即略過備份、M65 仍移開目標、M66 訊息用錯→TK18,M67 狀態訊息改字→TK14–TK17、TK22);`M68,M69,M70`(還原只用包裝函數、只在目標讀不到時才以原生改名→TK20,不看目標處有無他項→TK21);`M71,M72,M73,M74`(實體路徑讀不到即往上層退→PA12–PA15、PA18–PA20,`EISDIR` 視為讀不到→PA15–PA18、PA20–PA22,`ENOTDIR` 視為讀不到→PA15、PA17、PA20,`ENAMETOOLONG` 往上層退→PA15);`M75,M76,M77,M78,M79,M80`(遇過換算不出之層仍拋→PA18、PA20、PA22,任一層往上退後皆不視為讀不到→PA15、PA17、PA18、PA20,不以 `lstat` 確認→PA17、PA20,既存而換算不出者視為讀不到→PA15、PA17、PA18,列舉來源時來源側讀不到即用字面路徑→PA14,目標換算時讀不到即用原寫法→PA19);`M81,M82,M83,M84,M85,M86`(列舉失敗照拋原錯誤、說成含連結、不帶錯誤碼、當成空資料夾、來源檢查不經 `treeSrc`→S17;M86 已於 2026-12-30 移除);`M87,M88,M89,M90,M96`(換算不出之層以上之任何錯誤皆視為到頂→PA20–PA22,只看前一層是否換算不出→PA18、PA20,仍以 `lstat` 確認→PA18、PA20,遇換算不出之層即停→PA15、PA20–PA22,換算不出之層以上讀不到者視為到頂→PA20、PA22);`M91,M92,M93,M94,M95`(複核讀不到者說成含連結→S15、S18,放行→S15、S18,訊息用錯→S15、S18,不複核→S15、S18,確定不是實體資料夾者說成讀不到→S18).
- 變異(續):`M106,M107,M108`(單段過長:不檢查、只檢查末段→TK25,上限少 1→L01–L05);`M112,M114,M115,M116,M117`(還原檔案目標:備份不列入、改以改名還原→TK21、TK23、TK24,還原後不刪備份名→TK20,裝置形式之備份名以包裝函數刪除→B12);`M123,M124,M125`(來源之其他種類→S20、S21).
- 已知限制:①目標移開為備份之後還原不成(檔案:檔案系統不支援硬連結,或目標處已有他項;資料夾:連原生改名亦失敗,如備份被占用)者,原內容留於目標同層(名稱含 `.wzip-old-`)並列入 `leftovers`(R5、B08、TK21、TK24);②取實體路徑時回 `EISDIR` 與不存在以外錯誤碼之檔案系統(例如未登錄於系統掛載管理之虛擬磁碟,推測,未實測),其上之目標或來源一律拒收;`EISDIR` 只依錯誤碼判而不看路徑寫法,遇過此碼後其上層讀不到者不拒收而照舊往上層退(裝置命名空間之根之上層與真的讀不到,由錯誤碼分不出),既存而取不到之層以字面名稱接回,該層本身為連結或 8.3 短名者,與無磁碟機代號之磁碟區內之項目,路徑比對看不出別名,由檔案識別補判(R10);③相依之 wsemi 早於 1.9.128 時,來源子資料夾之狀態恰有一次讀不到即可能漏收內容或漏檢連結(見站點全集),SS01、SS02 隨之略過,PA15 之期望值依已安裝之版本取用;④(2026-12-30 消除)`m7z` 之壓縮目標檔名補 `.7z` 後逾 255 個字元者:長度檢查改以落點為準,於入口即拒(LD11).

## R18 執行前只看寫法之檢查(單一擁有者 `src/replaceTarget.mjs` `getTargetFormError`、`src/checkTargetForm.mjs`)

- 規格來源:主控派工(2026-12-31):使用端於執行一批步驟之前自行判定目標是否會被拒絕,與本套件之判定逐條重複且會走樣;判定改由本套件提供,供執行前使用.
- 規則:`mZip.checkTarget(func, fpSrc, fpTar)`、`m7z.checkTarget(func, fpSrc, fpTar)` 只看寫法,不讀寫檔案系統(CT03),不拋錯,訊息不含輸入值.
  - 先查 `func`(只收 `'zipFile'`、`'zipFolder'`、`'unzip'`),再查 `fpSrc`(非空字串或 `null`),最後查 `fpTar`(CT05).前兩者有誤為呼叫端之程式錯誤,各為固定訊息,不與目標之訊息混用.
  - 目標有誤時,訊息與六個函數執行時所拒絕者相同(CT01):`invalid fpTar`(非字串、空字串、含 NUL)、`unsafe fpTar`(磁碟或分享之根、工作目錄或其上層、來源本身或其上層)、`failed to replace fpTar`(Windows 上其他程式開不了之名稱).
  - 位置與名稱之判定只有一份:`isUnsafePlace`、`isBadName` 由 `getTargetError`、`replaceTarget` 與 `getTargetFormError` 共用.執行時另以實體路徑再判一次(R10),只看寫法者不含此層.
  - `m7z` 壓縮以 `getLanding` 所得之實際產出位置一併檢查;`mZip` 與解壓不補名(CT02).
  - `fpSrc` 為 `null` 時只略去與來源之比對,其餘照查(CT04).
- 規則:工作目錄取不到者(Linux、macOS 之工作目錄可於使用中被刪除,`process.cwd()` 拋錯)視為沒有工作目錄可保護:`getCwd` 回空字串,絕對路徑照常執行,相對之目標以 `invalid fpTar` 拒絕(CT07;執行時與執行前之檢查相同).
- 回傳空字串只代表寫法上查不出錯誤:既有項目之種類(R12)、經連結才成立之位置(R10)、讀不到狀態(R15)與過長之名稱於執行時才判定(CT06).
- 盤點指令:`git grep -nE "isUnsafePlace\(|isBadName\(|getTargetFormError\(" -- src`(`isUnsafePlace` 與 `isBadName` 之定義各 1 處,呼叫只於 `replaceTarget.mjs`;`getTargetFormError` 只由 `checkTargetForm.mjs` 呼叫).
- 站點:`mZip.mjs`、`m7z.mjs` 之 `checkTarget`(後者另給 `getLanding`),已套.
- 對應測試:`test/unit-checkTarget.test.mjs` CT01–CT07;變異 `node test/tools/mutateReplaceTarget.mjs M203,M204,M205,M206`.
