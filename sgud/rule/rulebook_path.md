# 規則帳本:項目名、路徑判定與來源連結

本檔為 `rulebook.md` 之分冊(2026-12-26 起,只搬移),總說明與〈分冊索引〉見該檔.內文之「本檔」「上節」「下表」等為拆分前之說法,所引之條號與節依〈分冊索引〉找到所在之檔.

## R16 解壓縮:不同項目落在同一位置、沒有名稱之檔案項,於取代目標之前拒絕

- 規則(2026-12-26 起):`mZip.unzip`、`m7z.unzip` 之壓縮檔含下列任一者,reject `invalid fpSrc: must not contain different entries for the same location`(固定字串),既有目標不變、不留暫存:①名稱不同而於該磁碟為同一位置之兩個檔案項;②同一位置既有檔案項又有資料夾項,或檔案項同時為他項之上層,不論先後.於壓縮檔內之原名(R14 正規化之前)逐字相同而重複者照舊以最後一筆為準;原名不同而正規化後同名之兩個檔案項(`a/b` 與 `a\b`)屬①,`mZip.unzip` 拒絕(`m7z.unzip`:7z 於 Windows 解出為兩個檔案,不遺失);資料夾項重複、只差大小寫之上層資料夾合併者照常.
- 規則:`mZip.unzip` 之**檔案項**名稱為空,或即輸出資料夾本身(`./.`)者,reject `invalid fpSrc: must not contain an entry without a name`;**資料夾項**如此者(`./`、名稱為空)沒有可寫出之內容,略過而照常解出其餘項目(以 tar 打包目前資料夾者必含 `./`,Windows 內建之 `tar.exe` 產出 zip 亦同).`m7z.unzip` 不拒檔案項:7z 將其寫成 `_`(`./.`)或壓縮檔之主檔名(名稱為空),不遺失內容(2026-12-26 以 7-Zip 26.01 實測).
- 是否為同一位置由磁碟判定,不自行探測磁碟是否分大小寫,亦不自寫大小寫對照:`src/placeEntry.mjs` 之 `createPlacer(fdOut)`(單一擁有者)以 `wx` 開檔寫出檔案項,`EEXIST`、`ENOTDIR` 即為同一位置,其餘錯誤照拋;只有原名(`place` 之第 4 引數 `raw`,未給即同名稱)與已寫出者逐字相同者才覆寫.原名於 `mZip.unzip` 由傳給 zip.js 之 `normalizeFilename` 依序記下(zip.js 之項目物件只留正規化後之名稱與未解碼之位元組).
- `m7z.unzip`:7z 以 `-y` 解壓時後者靜默取代前者(2026-12-26 以 7-Zip 26.01 實測;檔案項同時為他項之上層者由 7z 自身報錯,訊息不同),故於解壓前以 `7z l -slt` 取項目清單(`listNames`,給密碼,項目名經加密之壓縮檔亦可),依 `getPlace`(7z 去除空段、`.`、`..`,並於 Windows 改寫不可用之檔名)得各項與其各層上層之落點,忽略大小寫與 Unicode 正規化後相同而含檔案項者才列為可疑;改寫後逐字相同者即拒,其餘於空的輸出資料夾以 `createPlacer` 寫空檔由磁碟判定,判定後移除該資料夾.不含可疑者之壓縮檔不寫任何檔案,只多一次 7z 之列出.
- 規則(2026-12-30 起):`m7z.unzip` 之壓縮檔含名稱帶控制字元(U+0001 至 U+001F)之項目者,於解壓前 reject `invalid fpSrc: must not contain an entry whose name has a control character`(固定字串),既有目標不變.理由:`listNames` 逐行解析 `7z l -slt` 之輸出,而 7-Zip 26.01 於輸出把名稱內之換行(LF、CR)換成 `_`(實測),由輸出看不出 `a` 接換行接 `b` 與 `a_b` 為兩項,於 Windows 解出後恰為同一位置而後者取代前者.是否含控制字元由 7z 篩選(`-ir!*<字元>*` 逐一給 31 個字元;無命中時無輸出),不由輸出猜;與列出全部項目同時執行.非 ASCII 之分行符號(U+0085、U+2028)不受影響,照常(MZ27).測試 MZ26、MZ27、MA02、MA07;變異 M142.
- 規則(2026-12-30 起):`mZip.unzip` 於寫出任何項目之前,以 `src/chkNames.mjs` 之 `getEntryNameError(names)`(單一擁有者)逐段檢查全部項目名(正規化後;資料夾項同),任一段於執行之平台不可作檔名者整批 reject 固定字串 `invalid fpSrc: must not contain an entry whose name can not be used on this system`(不帶項目名),既有目標不變、不留暫存.判定用 wsemi `isFileName`,不自寫字元清單:預設寬嚴(不開 `win32Strict`,不給 `platform`)——保留裝置名、尾端為 `.` 或空白之名稱由 Node 照字面寫出而內容正確,照收;空段與 `.` 段寫出時即略過,不檢查;`..` 段由 zip.js 拒收.不得改以寫出失敗得知:Windows 上部分名稱寫出不會失敗,結果卻不是該名稱之檔案.`m7z.unzip` 不套用(7z 把不可用之字元換成 `_`,由上列落點判定;MZ22),README 以它為此類壓縮檔於 Windows 之解法.`listEntries`、`readEntry` 不寫出檔案,照常列出與讀取.測試 E06–E10(E09 為非 Windows 之真檔名往返,E10 為 `m7z.unzip` 解出同一壓縮檔);變異 M180–M187.
- 盤點指令:`git grep -nE "createPlacer|chkEntries|MSG_ENTRY|writeFileSync" -- src`(`writeFileSync` 只於 `placeEntry.mjs` 1 處).
- 輸入空間表(兩入口;讀出側之 `listEntries`、`readEntry` 不寫出檔案,不適用):

  | 項目 | mZip.unzip | m7z.unzip |
  |---|---|---|
  | 檔名、上層資料夾名只差大小寫之兩個檔案項 | reject;分大小寫之磁碟各自寫出:UZ13 | reject:MZ22(zip)、MZ25(7z 格式、tar) |
  | 檔案項與資料夾項(或他項之上層)同一位置,不論先後 | reject:UZ11 | reject:MZ22、MZ25(7z 格式、tar) |
  | `./x` 與 `x`,不論先後 | reject:UZ13、UZ17 | reject:MZ22 |
  | `q/x` 與 `q\x` 兩個檔案項(含其一另有逐字相同之重複),不論先後 | reject:UZ17 | 照常(7z 解出為兩個檔案):MZ23 |
  | 檔案項 `a/b` 與資料夾項 `a\b\`,不論先後 | reject:UZ17 | 照常(7z 於 Windows 把名稱內之 `\` 換成另一字元,位置不同;實測,未列為測試) |
  | 7z 改寫後才相同(不可用之字元、尾端點、保留名、控制字元、`..`、名稱為 `.` 之檔案) | 不適用(含 `..` 者由 zip.js 拒收;其餘由系統決定) | reject:MZ22 |
  | 原名逐字相同 | 最後一筆:UZ07、UZ14、UZ17 | 最後一筆:MZ23 |
  | 資料夾項重複、上層資料夾只差大小寫而其下檔案不同 | 照常:UZ14 | 照常:MZ23 |
  | 忽略大小寫或正規化後相同而磁碟上不同(如 `ß` 與 `ss`、組合與預組字元) | 照常(由磁碟判定) | 照常:MZ23 |
  | 檔案項之名稱為空、`./.` | reject:UZ12 | 照常(見上規則;實測,未列為測試) |
  | 任一段名稱於執行之平台不可作檔名(Windows 之 `<>:"\|?*` 與控制字元,各平台之 NUL),檔案項與資料夾項 | reject:E06 | 換成 `_` 後照常:E10(控制字元 reject:MZ26) |
  | 保留裝置名、尾端為 `.` 或空白、空段、`.` 段 | 照常:E07 | 7z 改寫後照常(改寫後才相同者 reject:MZ22) |
  | 資料夾項之名稱為空、`./`、`././` | 略過:UZ15;實際工具之產出:UZ16 | 照常:MZ23 |
  | 項目名經加密(7z 之 `-mhe`) | 不適用 | 照常;密碼有誤或未給者 reject 而不等待:MZ24 |

- 變異:`node test/tools/mutateReplaceTarget.mjs` M126–M152、M180–M187.
- 已知限制:`getPlace` 之改寫規則為對 7-Zip 26.01 之實測,7z 改版後若不同,只影響「改寫後才相同」之判定(MZ22 會轉紅).分大小寫之磁碟只於 Linux 跑過 `mZip.unzip`(UZ13),`m7z.unzip` 未跑;macOS 之正規化差異未實跑.

## R13 zipFolder 之來源內連結:指向資料夾之連結與懸空連結整批 reject,指向檔案之連結照收;檔案、資料夾與連結以外之項目亦整批 reject

- 規格來源:主控裁定(2026-12-18,排程第 1324 項);跨套件規格〈輸入參數之檢測機制〉〇之一之 1(預設拒絕)、4(各入口一致);固定訊息不帶路徑(〈診斷輸出與遮罩〉).
- 規則:`mZip.zipFolder`、`m7z.zipFolder` 一律於目標檢查之後、建立任何資料夾與寫出之前,經 `src/chkSrcLinks.mjs` 之 `readSrc(fpSrc)`(單一擁有者,由 `replaceTarget` 第 5 引數之 `chkSrc` 呼叫;2026-12-30 以前名為 `getSrcLinkError`,只回訊息)列舉並檢查來源之全部層級;任一層含指向資料夾之連結(junction、目錄符號連結、掛載點型目錄連結)或懸空連結者 reject `invalid fpSrc: must not contain a link to a folder or a broken link`.指向檔案之連結不拒絕.來源本身為連結者由既有之來源種類檢查 reject(`path of source is not folder`).
- 規則(2026-12-26 起):任一層含檔案、資料夾與連結以外之項目(FIFO、socket、裝置;wsemi `fsGetEntryKind` 為 `other`)者,於同一檢查中 reject `invalid fpSrc: must not contain an item other than files and folders`(固定字串),無副作用:開啟 FIFO 會永久等待寫入端.判定為 `isOther`(列舉只分資料夾與否,此類項目列為檔案,故逐一以 `fsGetEntryKind` 取種類);種類讀不到者拋 `can not read the state of fpSrc`(帶 `code`),列舉後已不存在者照舊放行(其後由讀檔失敗得知).兩類皆有者依列舉順序回第一個.
- 規則(2026-12-25 起):列舉來源只經 `src/chkSrcLinks.mjs` 之 `treeSrc(fpSrc, opt)`(單一擁有者;2026-12-30 起只由 `readSrc` 呼叫,`mZip.zipFolder` 寫出時取用同一次列舉之 `items`,不再列舉;SV10).`fsTreeFolder` 對連結只標示種類而不拋錯,其拋錯即來源資料夾或子資料夾讀不到:以 `chkFsResult` 改拋 `can not read the state of fpSrc` 之 `Error`(系統有提供錯誤碼時帶於 `code`),不得說成含連結,亦不得照拋原錯誤.列舉後之複核(`isBadLink`)讀不到子資料夾者同此訊息;確定不是實體資料夾者(列舉後被換成連結等他項,或已不存在)才回連結之固定字串.
- 判定(2026-12-19 起,排程第 1366 項,改用 wsemi 之連結辨識):`fsTreeFolder(fpSrc, { useLinkKind: true })`(wsemi `^1.9.117`;目錄連結列出而不走入)(經 `treeSrc`)逐項之 `linkKind`:`'folder'`、`'dangling'` 拒收;`'file'` 先 `lstatSync`(取不到即拒)再以 `statSync` 跟進,非一般檔案或拋錯者拒收;`'none'` 之資料夾項以 wsemi `fsGetEntryKind`(不跟進連結)複核,`folder` 才收,`{ error }`(狀態或實際位置讀不到,wsemi 可能未走入其內容)者拋 `can not read the state of fpSrc`,其餘種類拒收;其他值(含缺 `linkKind`)拒收.補判不可省:wsemi 於目標判不出(`EPERM`)時歸 `'file'`,指向拒絕存取之資料夾之 junction(一般與掛載點型)皆為此值(2026-12-19 本機真實 ACL 實測);`lstat` 取不到而列舉認出之連結亦歸 `'file'`;僅判 `'folder'`、`'dangling'` 會收下(S12–S16 全紅).
- 與改用前之判定差異(皆只能以替身造成,本機真實檔案系統未能產生;改用後為拒收):①`lstat` 成功而 `stat` 取不到之掛載點型 junction(改用前收下,其後於讀取時失敗);②`lstat` 取不到而列舉未標為連結之實體資料夾項(改用前收下,其內容靜默漏掉).
- 盤點指令:`git grep -nE "readSrc\(|replaceTarget\(|fsTreeFolder\(|treeSrc\(" -- src`(`zipFolder` 兩入口皆須傳 `chkSrc`;`fsTreeFolder(` 只於 `treeSrc` 內 1 處).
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
  | 實際位置判不出之子資料夾(`realpath` 失敗) | reject `can not read the state of fpSrc`(帶 `code`):wsemi 1.9.128 起由列舉拋錯,之前由複核判出,結果相同 | S15(Windows) |
  | 列舉後之複核讀不到子資料夾(`lstat`、其本身或上層之 `realpath` 失敗) | 同上 | S18 |
  | 列舉後子資料夾被換成連結或已不存在 | reject 連結之固定字串 | S18 |
  | 檔案、資料夾與連結以外之項目 | reject 其固定字串,不開檔、不等待 | S19(真實 FIFO,posix)、S20(`lstat` 替身,各平台) |
  | 項目之種類讀不到 | reject `can not read the state of fpSrc`(帶 `code`) | S21 |
  | 列舉失敗(來源資料夾或子資料夾讀不到) | reject `can not read the state of fpSrc`(帶 `code`),無副作用 | S17(來源本身與子資料夾、有無錯誤碼)、`unit-zipStream.test.mjs` ER08(寫出前) |
  | 檢查當下讀不到狀態之子資料夾,其內有目錄連結 | reject;須 wsemi 1.9.128 起,之前之版本把該子資料夾列為空資料夾而檢不出其內之連結(R15 已知限制③) | `unit-srcState.test.mjs` SS02 |

- 已知限制:本檢查對每個檔案項另取一次種類(2026-12-26 起),對每個實體資料夾項核對兩次實際位置(wsemi 判 `linkKind` 一次、本函數之複核一次;改用前只有後者),1020 資料夾＋1000 檔之夾具本檢查中位數 500 ms(改用前 383 ms;2026-12-19 本機);來源列舉每次壓縮一次(2026-12-30 起;`mZip` 原為兩次),耗時隨項目數增加,資料夾多者由 wsemi 列舉函數累積結果之方式主導(5000 個子資料夾、5 萬檔之列舉 3.5～4.1 秒,2026-12-30 本機);檢查與寫出之間來源可被他行程變動:其後新增者 `mZip` 不收入,`m7z` 由 7z 自行列舉而仍可能收入(其間新增之連結不被本次檢查涵蓋).同時含連結與讀不到之子資料夾者,回 `can not read the state of fpSrc`(兩者皆 reject).子資料夾於列舉後、複核前恰被他行程刪除者,回連結之固定字串(其內容是否含連結已無從得知;再執行即可).

## R14 項目名之反斜線:讀取端視為分隔,寫出端保留 posix 檔名字元;還原不了之名稱於寫出前拒絕

- 規格來源:主控派工缺陷 Zd5、Zd6(2026-12-18).
- 規則:`mZip.unzip`、`readZip`(`listEntries`、`readEntry`)之項目名一律經同一 `normalizeFilename`(`\` 轉 `/`,於不安全路徑檢查之前);`mZip.zipFolder` 只轉本平台之路徑分隔字元(`split(path.sep).join('/')`),posix 檔名之 `\` 保留.
- 規則:`zipFolder` 之檔案項目名經 `normalizeFilename` 後重名者 reject `File already exists`(否則解壓時靜默互蓋);壓縮檔由他工具產出而含此類重名之檔案項者,`mZip.unzip` 拒絕(R16);`readEntry` 不寫出檔案,照舊取最後一筆.
- 規則(2026-12-30 起):`mZip.zipFolder`、`mZip.zipFile` 於建立任何項目之前,以 `src/chkNames.mjs` 之 `getNameError(items)`(單一擁有者;與讀取端共用同一 `normalizeFilename`)檢查全部待寫出之項目:①名稱以 `\` 結尾(讀成資料夾,檔案內容遺失),或正規化後含 `..` 段、以 `/` 或磁碟代號起首(整個壓縮檔被讀取端拒收)、只剩 `.` 段(沒有名稱,檔案被讀取端拒收)者,reject 固定字串 `invalid fpSrc: must not contain a name that can not be restored`;②正規化後位置相同之兩項目(不論檔案或資料夾),或檔案與他項之上層同位置者,reject 訊息為 `File already exists` 之 `Error`(與 zip.js 對重名項目之訊息相同).Windows 之檔名不含 `\`,不受影響.
- 檔名含孤立代理字元或非 UTF-8 位元組者:Node 之列舉以 U+FFFD 表達該名稱(回傳之字串恆為合法之 Unicode,故以 `isWellFormed` 判定名稱沒有作用;2026-12-30 於 Windows 與 Linux 實測),依該字串開不了檔案,`mZip.zipFolder` 於讀檔時 reject `can not read the state of fpSrc`(`code` 為 `ENOENT`;R15);兩個以上得到同一字串者先由上列②以 `File already exists` 拒絕.皆不會改名或互蓋.`m7z.zipFolder` 由 7z 自行列舉,照常壓縮.
- 名稱含 Windows 不可用之字元(如 `:`)而來源於非 Windows 平台者照樣壓縮,於該平台可由 `mZip.unzip` 還原(E09),於 Windows 由 `mZip.unzip` 整批拒絕(R16);壓縮時不拒,JSDoc 已載.
- 盤點指令:`git grep -nE "getNameError|normalizeFilename" -- src`(寫出兩入口皆須經 `getNameError`;正規化只一份).
- 對應測試:`test/unit-entryName.test.mjs` E01–E05、`test/unit-srcScope.test.mjs` SV08(判定表)、SV09(兩入口;posix 皆以 `test/tools/posixProbe.mjs` 替身模擬,並於 2026-12-30 以離線 Linux 容器之真檔名實測新舊兩版);變異 M165–M170、M178.

## R10 路徑判定與交給外部程式之路徑;項目名逃逸檢查不得放寬

- 規格來源:wsemi 1.9.86 之 `isPathInside`(嚴格版,基準夾本身為「外」;以分段判定,名稱以 `..` 起首者仍在其內;無效路徑〔空字串、含 NUL、非字串〕回 `false`).
- 規則:判斷路徑是否位於基準夾內一律經 `wsemi/src/isPathInside.mjs`;需「基準夾本身亦為內」者寫 `isPathInside(b, p, { includeSelf: true })`(wsemi 1.9.104 之 `opt.includeSelf`,同一路徑以 `path.relative` 為空字串判定,Windows 不分大小寫;2026-12-06 起,原為 `path.relative(b, p) === '' || isPathInside(b, p)`),收於 `src/replaceTarget.mjs` 之 `isSameOrInside(p, fd)`(單一擁有者,引數順序為路徑在前、基準夾在後).不得自寫分段比對,不得以 `startsWith('..')` 前綴判定(會把名稱以 `..` 起首之子項判為在外).
- 規則:`unzip`、`listEntries`、`readEntry` 之項目名逃逸檢查由 zip.js 讀取端(預設 `balanced`)為之:含 `..` 分段(`/` 或 `\`)、`/` 或 `\` 起首、磁碟代號起首者整個壓縮檔 reject.`ZipReader` 之選項不得傳 `filenameValidation`/`strictness` 之 `'tolerant'`,本套件亦不自寫第二套判定.`m7z.unzip` 交 7z 處理(項目路徑之 `..` 與路徑起首由 7z 去除或改寫,落點在目標內).
- 規則:壓縮檔內項目名不得由使用者給之路徑字串直接組成:`mZip` 之單檔項目名與資料夾根目錄名取 `path.basename(path.resolve(fpSrc))`(原字串之末段可能為 `.`、`..`,產出 `./`、`../` 項目);名稱為空字串(磁碟或檔案系統根目錄為來源)時不加根目錄項.
- 規則:判斷兩路徑是否為同一路徑(如排除既有目標)一律以 `path.relative(a, b) === ''`(依平台;Windows 不分大小寫),不得以字串相等比較.小寫相同而檔案系統視為不同之檔名(如 `k` 與 U+212A)一併視為同一路徑,接受.
- 規則(2026-12-06 起,排程第 951 項②續):**「目標不得為根目錄、來源本身或來源之上層、工作目錄或其上層」之位置判定,於字面路徑與實體路徑各做一次,任一成立即 `unsafe fpTar`**(目標位於來源內者不在此列:`zipFolder` 於列舉時排除目標與暫存,RT06、RT10).實體路徑 `realPathOf(p)`＝自 `p` 起向上找最近之既存者取 `fs.realpathSync.native`(解析連結〔junction、符號連結〕、8.3 短名與 subst 磁碟〔2026-12-06 實測換算為底層路徑〕)再接回不存在之尾段,並把本機管理共用(`\\localhost\C$\x`、`\\127.0.0.1\C$\x`、`\\<本機名稱>\C$\x`;`realpathSync.native` 不換算 SMB 回環,實測)換算為 `C:\x`(`uncLocalToDrive`).某層取不到實體路徑時依錯誤碼處置(2026-12-25 起,`CODES_UP`):`ENOENT`、`ENOTDIR`(該層不存在)與 `EISDIR`(該層換算不出磁碟機形式)往上層退,退至根仍取不到者回傳其絕對路徑;`ENOENT` 之層另以 `lstat` 確認(`chkLayer`):不存在或既存(換算不出)者往上層退,連 `lstat` 亦讀不到者拋同一訊息;遇過 `EISDIR` 後,其上層不論何種錯誤碼(含再次 `EISDIR` 與上列三碼以外者)皆照舊往上層退(`ENOENT` 不再以 `lstat` 確認),退至根仍取不到者回傳其絕對路徑,**不得停在中途**:更上層可能為連結、8.3 短名或裝置寫法,停下即看不出別名而以產物蓋掉來源(PA21、PA22).上列三碼以外者可能為裝置命名空間之根之上層(不是資料夾,如 `\\?\GLOBALROOT\Device` 為 `EBADF`)或真的讀不到,由錯誤碼分不出;一律往上層退則兩者皆不需分辨;未遇過 `EISDIR` 而為其餘錯誤碼者一律拋 `can not read the state of fpTar`,**不得退回字面路徑**(字面看不出別名,目標即來源時會以產物蓋掉來源,修前實測).`EISDIR` 之形式(Windows 11 實測所見)皆為磁碟區之根,但不以此為前提(檔案系統對其內每一層皆回此碼者為推測,未實測):裝置命名空間 `\\.\C:\`、磁碟區 `\\?\Volume{…}\`、延伸前綴 `\\?\C:\`、裝置物件 `\\?\GLOBALROOT\Device\HarddiskVolume1\`;磁碟區有磁碟機代號者,其下之既存項目皆換算得出(PA16),無磁碟機代號者,其下之既存項目為 `ENOENT` 而以字面路徑判(PA18).已知限制(路徑比對):無磁碟機代號之磁碟區內之項目換算不出,以兩種寫法給定同一項目(如經掛接資料夾與經 `\\?\Volume{…}\`)時看不出別名;往上層退時,既存而取不到之層以字面名稱接回,該層本身為連結或 8.3 短名者亦看不出別名;自訂共用名與對應至遠端之網路磁碟無從得知其對應之本機資料夾.此三者自 2026-12-26 起由檔案識別補判(見下條),只剩檔案系統不提供識別者看不出;連結側之實體路徑取不到時,高於連結所指處之各層亦認不出(目標為該層者只由路徑比對判);`m7z` 交給 7z 之 `-x!<相對路徑>` 含 `*`、`?` 者見 R17.理由:wsemi `isPathInside` 明載不解析連結,祖先為連結時不同寫法指向同一實體位置而字面判定被繞過(`mZip.unzip(real/src/a.zip, link/src)` 取代 `real/src` 並刪除來源,修前實測).單一擁有者為 `src/replaceTarget.mjs` 之 `getTargetError`(來源、目標、工作目錄三者同時換算,不單換其一:換算不一致之兩端比較無意義).wsemi 之解析連結選項(排程第 917 項)發布後再收斂.
- 規則(2026-12-26 起):上列路徑比對之外,**另以檔案識別(`dev` 與 `ino`)比對**,認出路徑比對認不出之同一檔或同一資料夾(posix 來源寫成「連結後接 `..`」而 `path.resolve` 先消去者;別名側之實體路徑換算不出者).判定用 wsemi 公開函數 `fsIsSameFile`(以 bigint 取;不存在、讀不到或 `ino` 為 0 者為否,仍由路徑比對判定),本套件不自寫;單一擁有者為 `src/replaceTarget.mjs` 之 `isSameOrInsideById(p, fd)`(`p` 之任一層與 `fd` 為同一檔案或資料夾;各層取自絕對路徑、實體路徑與**原字串**——開檔用的是原字串,`path.resolve` 後可能是另一個檔).六個入口皆經 `getTargetError`,於入口與就位之前各一次,成立即 `unsafe fpTar`:①工作目錄、來源與其各層上層之任一與目標相同;②目標之各層上層之任一與來源資料夾相同而路徑比對認不出其在來源內者(`zipFolder` 之排除以路徑比對為之,認不出即排除不了;認得出者照舊為合法用法,RT06、RT11、PA08、PA09).來源與目標為同一檔案之兩個硬連結者亦拒(PA27).已知限制:posix 來源為「連結後接 `..`」者,只保證目標不蓋掉實際開啟之來源;`m7z` 交給 7z 之來源、`mZip` 之根資料夾名與單檔項目名仍取自 `path.resolve` 後之路徑,可能不是作業系統實際開啟之項目(讀碼所得,未實測).
- 規則:列舉來源資料夾時排除「位於來源內之既有目標與暫存資料夾」(`mZip.zipFolder`、`m7z.getExcludes`;暫存為同行程全部進行中者,R4b)之判定,目標與暫存之路徑先以 `inFrame(p, fdSrc)` 換算為來源之字面寫法(其實體路徑位於來源之實體路徑內者,取 `fdSrc` 字面加兩實體路徑之相對段),再與列舉項目比對;`m7z` 之既有目標為 7z 補名後之實際落點 `getLanding`(目標檔名不含 `.` 時補 `.7z`,2026-12-06 以 7-Zip 26.01 實測;其餘於 Windows 去除檔名尾端之點與空白),不是目標字串本身;另排除本次建立之最上層資料夾(R5).排除既有目標之比對維持 `path.relative(目標, p) !== ''`(以 `p !== fpTarFrame` 取代為等價變異,見 R10 變異段之差異比對).
- 規則:交給 7z 之路徑一律為解析後之絕對路徑:壓縮來源(`zip()`)、解壓之壓縮檔與輸出資料夾(`unzip`).相對寫法會使 7z 於壓縮時存入整段相對路徑或只存內容(`getExcludes` 之排除樣式隨之對不上)、解壓時找不到含重複分隔符號之壓縮檔,以 `-` 起首之相對檔名被當開關、壓縮時以 `@` 起首者被當清單檔.行為改變記於 README〈Breaking changes〉.
- 規則(2026-12-30 起):**以相對路徑給定之來源於呼叫當下轉為絕對路徑,其後只用其結果**.六個寫出入口於存在與種類檢查之後、第一次等待之前 `fpSrc = getAbsSrc(fpSrc)`(`src/getAbsSrc.mjs`,單一擁有者),不解壓讀取之兩入口於 `readZip` 開檔處經同一函數;目標由 `replaceTarget` 於入口同步解析.理由:呼叫返回後才開檔或再次檢查位置(產出後、取代前)者,呼叫端隨即 `process.chdir` 會使處理的不是檢查過之檔案,或把同名之目標誤判為來源本身.`getAbsSrc` 於 Windows 為 `path.resolve`;其他平台在前面接上工作目錄,**含 `..` 者換成作業系統之實際路徑,不以 `path.resolve` 消去**(「連結/..」由作業系統解析,PA23;2026-12-31 起,先前只保留原寫法,其後組項目名與交給 7z 時仍被字面消去而壓縮到他處,Linux 實測).取不到實際路徑者拋 `can not read the state of fpSrc`.測試 CW01–CW05;變異 M188–M195.
- 自寫 `layersOf`、`isSameOrInsideById` 不改用 wsemi `isPathInside(…, { includeSelf: true, byFile: true })`(2026-12-30 查證,wsemi 1.9.131):以 `getTargetError` 之結果逐值比對,Windows 6400 組中 130 組、Linux 2704 組中 91 組不同,皆為本套件判為無關而該寫法判為在內,涉及懸空連結(以其所指處換算)與「連結/../不存在之項目」;依裁定有不同即維持自寫.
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
  | 別名側之實體路徑換算不出(取狀態與讀寫照常) | PA25(替身;來源側、目標側) | PA25(同;含目標位於來源資料夾內者)、PA29(工作目錄) | reject `unsafe fpTar`(以檔案識別認出),整個夾具樹 sha256 不變;與來源無關之目標照常:PA26 |
  | 來源寫成「連結後接 `..`」(posix) | PA23 | PA23;PA24(替身,各平台) | 同上 |
  | 目標為來源之硬連結(入口即有、產出期間才出現) | — | PA27 | 同上 |
  | 檔案系統不提供識別(`ino` 為 0) | PA28(替身) | PA28(同) | 只由路徑比對判,無關者不誤拒 |
  | 路徑中段為懸空連結(該層不存在) | 往上層退 | 同左 | 不致比字面判定更寬;其後由建立資料夾或種類檢查擋下 |
  | 目標、來源、工作目錄任一之實體路徑讀不到(權限、占用、開檔數過多、連結互指、路徑過長等) | PA12 | PA12、PA13(工作目錄)、PA14(列舉來源時換算目標、來源兩側各一)、PA19(裝置命名空間寫法之目標換算為磁碟機形式) | reject `can not read the state of fpTar`,整個夾具樹 sha256 不變;恢復後再執行,別名者 `unsafe fpTar`、非別名者照常產出 |
  | 來源以裝置命名空間之寫法位於無磁碟機代號之磁碟區(根之上層取實體路徑時得 `EBADF` 等) | — | PA18(替身) | 以字面路徑判,照常產出;根以下讀不到者仍為上一列 |
  | 某資料夾及其內各層皆換算不出(連續 `EISDIR`),其上層以連結、8.3 短名、`\\.\` 或 `\\?\Volume{…}\` 寫法給定 | PA21(替身;目標為來源之上層) | PA21(替身;`zipFile`,目標即來源) | reject `unsafe fpTar`,整個夾具樹 sha256 不變;與來源無包含關係之目標照常產出 |
  | 換算不出之各層(`EISDIR`)之上層恰讀不到(權限、占用等),更上層以同上各寫法給定 | PA22(替身;目標為來源之上層) | PA22(替身;`zipFile`,目標即來源) | reject `unsafe fpTar`,整個夾具樹 sha256 不變;與來源無包含關係之目標照常產出,惟目標以 `\\.\` 或 `\\?\Volume{…}\` 寫法給定而其上層資料夾讀不到者,換算為磁碟機形式時 reject `can not read the state of fpTar`(同 PA19) |
- 站點全集(`src/`):

  | 站點 | 判定 | 判準 |
  |---|---|---|
  | `replaceTarget.mjs` `isSameOrInside` | 同一路徑與之內皆經 `isPathInside(fd, p, { includeSelf: true })` | 已套(2026-12-06,Z5;接線 RT22,變異 M23) |
  | `replaceTarget.mjs` `getTargetError`:工作目錄位於目標內 | `isSameOrInside(c, t)`,字面與實體(`realPathOf`)各一組 | 已套(經 `isSameOrInside`;別名 PA06) |
  | `replaceTarget.mjs` `getTargetError`:來源位於目標內 | `isSameOrInside(s, t)`,同上 | 已套(別名 PA01–PA05) |
  | `replaceTarget.mjs` `getTargetError`:檔案識別 | `isSameOrInsideById`(工作目錄、來源對目標;目標對來源資料夾) | 已套(PA23–PA29) |
  | `replaceTarget.mjs` `getTargetError`:目標為根目錄 | `isRoot(t)`:`path.parse(t).root === t`,或 `\\?\UNC\伺服器\分享`、`\\.\UNC\伺服器\分享`(`path.parse` 只取到 `UNC\` 而認不出),字面與實體各一組(經連結指到者由實體路徑認出).**刻意不改用 wsemi `fsIsRoot`**(2026-12-30 之候選,2027-01-01 查證 wsemi 1.9.136):①執行前檢查 `getTargetFormError` 須全程不觸及檔案系統(R18),`fsIsRoot` 對寫法不是根者會查;②`\\?\BootPartition\`、`\\.\HarddiskVolume1\`、`\\.\pipe\`、`\\.\PhysicalDrive0`、`\\.\NUL` 與讀不到之分享根於 `fsIsRoot` 為否,換用即由拒收改為放行.`fsIsRoot` 多認得之 `\\?\GLOBALROOT\…` 磁碟區根與掛載於資料夾之磁碟區,本套件未列為根(改前即如此) | 已套(LD08、LD09;變異 M164) |
  | `replaceTarget.mjs` `replaceTarget`:7z 補名後之實際落點 | 產出後對落點再跑 `getTargetError` 與種類檢查(R12) | 已套 |
  | `chkSrcLinks.mjs` `readSrc`:列舉項目位於使用中之暫存資料夾內 | `isSameOrInside(v.path, fd)`,`fd` 為同一次列舉中 `isActiveTemp` 成立者(R4b) | 已套(SV02–SV04、RT26) |
  | `m7z.mjs` `getExcludes`:目標(落點)、本次建立之上層與使用中之暫存位於來源內 | 各路徑經 `inFrame(p, fdSrc)` 後逐一 `isSameOrInside(p, fdSrc)` | 已套(別名 PA09、補名 MZ21、他呼叫 RT26、上層 MA06、SV01) |
  | `mZip.mjs` `zipFolder`:排除既有目標 | `path.relative(fpTarFrame, p) !== ''`,`fpTarFrame = inFrame(fpTar, fdSrc)` | 已套(同一路徑;別名 PA08) |
  | `m7z.mjs` `zip()`:交給 7z 之壓縮來源(`zipFile`、`zipFolder`) | `path.resolve(fpSrc)` | 已套 |
  | `mZip.mjs`、`m7z.mjs` 六個寫出入口之來源 | `fpSrc = getAbsSrc(fpSrc)`,於第一次等待之前.刻意不改用 wsemi `fsGetAbsPath`(2027-01-01,wsemi 1.9.136,72 種輸入有 29 種不同):其對已是絕對路徑者原樣交回,不統一分隔字元、不消去 `..` 與尾端之分隔字元 | 已套(CW01、CW03;變異 M188–M193) |
  | `mZip.mjs` `readZip`:`listEntries`、`readEntry` 之來源 | `createFileReader(getAbsSrc(src))`,同步執行至開檔 | 已套(CW01、CW04;變異 M194) |
  | `m7z.mjs` `setProg`:7z 執行檔 | `path.resolve(path7zexe)`,於設定當下解析 | 已套(MA05;變異 M171) |
  | `m7z.mjs` `unzip`:交給 7z 之壓縮檔與輸出路徑 | `path.resolve(fpSrc)`、`-o<fdOut>` | 已套(`fdOut` 由 `replaceTarget` 給出時已為絕對路徑) |
  | `mZip.mjs` `zipFolder`:根目錄名 | `path.basename(path.resolve(fpSrc))`,空字串時無根目錄項 | 已套 |
  | `mZip.mjs` `zipFile`:項目名 | `path.basename(path.resolve(fpSrc))` | 已套 |
  | `mZip.mjs` `zipFolder` 之子項名 `path.join(bn, path.relative(fpSrc, item.path))` | `path.relative` 兩端皆解析,與寫法無關 | 已套(不需另行解析) |
  | `m7z.mjs` `getExcludes` 之 `-x!` 相對路徑 | 由已解析之路徑組成 | 已套 |
  | `mZip.unzip` 之 `path.join(fdOut, entry.filename)` 落點、`m7z.unzip` | 交 zip.js／7z(見上規則);同一位置之項目見 R16 | 刻意不套 |
  | `test/tools/replaceTargetV1047.mjs`、`mZipV1047.mjs` | 凍結之 1.0.47 對照 | 刻意不套(R3) |

- 對應測試:`test/unit-replaceTarget.test.mjs` RT01、RT02、RT07、RT08(`isSameOrInside` 判定表)、RT09(工作目錄)、RT10(來源)、RT11–RT13(`zipFolder` 暫存排除;以掛鉤使暫存內之寫出中壓縮檔於列舉前已落地,不依串流開檔時序)、RT14–RT16(`m7z.zipFolder` 排除參數,需 7-Zip,來源給絕對路徑)、RT17(含 NUL 之公開函數行為)、RT18–RT21(四個站點之接線:`test/tools/wiringIsPathInside.mjs` 以解析掛鉤換替身);`test/unit-mZip.test.mjs` UZ06、UZ10(解壓項目名)、TG09、TG10(既有目標之同一路徑,含大小寫),`test/unit-m7z.test.mjs` TG09(不以 `./` 起首之相對來源且目標在來源內)、MZ18(各種相對寫法之壓縮檔內名稱)、MZ19(解壓之路徑寫法)、MZ11、MZ20(解壓之上層與絕對路徑項目名不寫出目標外),`test/unit-mZip.test.mjs` ZF14、ZD11(來源寫法不影響項目名)、ZD12(根目錄來源;`test/tools/rootSrcProbe.mjs` 以解析掛鉤換列舉替身,不掃描磁碟),`test/unit-zipRead.test.mjs` P04f(列舉與讀取);別名:`test/unit-pathAlias.test.mjs` PA01–PA11(目標側、來源側、兩側皆別名、8.3 短名、PA04b 本機管理共用、壓縮目標即來源或來源上層、工作目錄別名〔兩個方向,Windows 限定:`process.chdir` 進連結於 Windows 保留別名路徑,POSIX 則解析為實體路徑〕、互不包含之對照、列舉排除〔mZip、m7z,含無副檔名之落點,各驗第 1 次與第 2 次〕、PA10 `realPathOf`／`inFrame` 之換算〔不需 7-Zip〕、PA11 `uncLocalToDrive`,PA12–PA19 實體路徑讀不到之處置、磁碟區之根與 `lstat` 之確認,PA20–PA22 換算不出之層以上不論何種錯誤碼皆照舊往上層退〔逐層錯誤碼、連續換算不出而更上層為別名、其上層讀不到而更上層為別名〕,PA23–PA29 檔案識別,PA30 識別取不到時之本機管理共用與其位於來源內之排除),`test/unit-m7z.test.mjs` MZ21(補名後落點之排除:無副檔名、`.zip`、含點之無效副檔名、點開頭、尾端點).指令:`npx mocha --no-parallel test/unit-replaceTarget.test.mjs test/unit-pathAlias.test.mjs --timeout 180000`.
- 變異:`node test/tools/mutateReplaceTarget.mjs [M編號,...]`(M1–M206,各自須使至少一條測試轉紅;下列五項於 2026-12-30 移除:M86〔寫出時不再列舉〕,M18、M19、M21、M22〔拿掉 7z 之來源與壓縮檔路徑、`mZip` 項目名之 `path.resolve`;來源已於入口轉為絕對路徑,於 Windows 為等價改動,該 `path.resolve` 只對其他平台之 `..`、`.` 段與重複分隔符號有作用〕;M180–M187 見 R16,M188–M195 為來源轉絕對路徑〔CW01–CW04〕,M196、M197 見 R5,M198、M199 見 R11;M153–M155 見 R4b,M156–M158、M50–M53 見 R12〔LD01–LD03〕,M159–M163 見 R5、R15,M164 為根目錄之寫法,M165–M170、M178 見 R14,M171–M176 見 R17,M177 見 R1,M179 見 R5;`--dry` 只核對樣式;M24–M43 見 R11、R12,M62–M96 見 R15,M98–M105 為檔案識別〔PA24、PA25、PA27–PA29;M102 為合法用法被拒,RT06、RT10 等〕,M97、M109–M122 見 R5、R4b,M126–M152 見 R16,M44–M49 為別名〔PA01–PA10〕,M58–M61 為本機管理共用之換算〔M58→PA30〔PA04b 之各格另由檔案識別認出〕,M59–M61→PA11〕,M51 為 7z 補名落點之排除〔MZ21〕,M54–M57 見 R11;M1 為退回前綴判定,M15、M23 為改回自寫判定〔行為相同,只有 RT18–RT22 能抓〕,M16 為既有目標回到未經實體路徑換算之字串比較〔`p !== fpTarFrame` 為等價改動:`inFrame` 已把目標換算為與列舉項目同一寫法,2026-12-06 以 6 種來源寫法 × 8 種目標寫法〔大小寫、`./`、`..`、連結、8.3 短名〕對 288 個列舉項目比對,兩式差異 0 項、目標位於來源內者原式恰命中 1 項,不列入工具〕,M17 為拿掉既有目標排除,M20 為根目錄來源仍加根目錄項;解壓輸出路徑之 `path.resolve` 拿掉為等價改動〔傳入值已解析,`unit-m7z` 全過〕,不列入工具);跑變異前先以未改之 `src` 跑各組測試,有紅即中止;`--src=<資料夾>` 可改測指定原始碼(取修前結果).`src` 改動後樣式可能不再命中而丟錯,須同步更新該工具之樣式.

## R17 交給 7z 之參數與執行(單一擁有者 `src/get7zArgs.mjs`、`src/m7z.mjs`)

- 規格來源:主控派工(2026-12-30,外審 D/4、E/2 與使用端回饋);目標不得少檔或多檔而不報錯.
- 規則:交給 7z 之參數只由 `getZipArgs`、`getListArgs`、`getUnzipArgs` 組成,路徑皆為絕對路徑(R10).
  - 任一路徑(來源、產出、排除項、壓縮檔)含 `*` 或 `?`(非 Windows 平台可作檔名;`\\?\` 前綴之 `?` 不計)者加 `-spd`,使 7z 照字面處理;否則 `-x!src/a*.7z` 會連同其他檔案一併排除而不報錯(2026-12-30 以 Windows 之 7-Zip 26.01 實測,MA04).一般路徑不加:舊版 7z 不認得此參數.
  - `-spd` 亦關閉 `-ir!` 之樣式,此時控制字元之篩選(R16)改用不受影響之 `-irw!`.
  - 解壓之輸出路徑含 `*` 者,7z 把 `*` 換成壓縮檔之主檔名(`-spd` 亦同,實測),改以該資料夾為工作目錄並輸出至 `.`(MA03、MA09).
- 規則:執行檔存設定當下解析之絕對路徑(`setProg`):檢查之檔案即其後執行之檔案,不受 `process.chdir` 影響(MA05).只給檔名者以工作目錄判定,不存在即回 `{ error }`(現況本即不找 `PATH`).
- 規則:7z 之失敗直接由 `await` 拋出,不以錯誤值之真假判定成敗:空字串等假值之拒絕亦為失敗(MA08).
- 盤點指令:`git grep -nE "execProcess\(|'-[a-z]" -- src`(參數字面值只於 `get7zArgs.mjs`;`execProcess(` 於 `m7z.mjs` 3 處:壓縮、列出、解壓).
- 對應測試:`test/unit-m7zArgs.test.mjs` MA01–MA09(`test/tools/wiring7z.mjs` 以替身記錄執行檔、參數與工作目錄);變異 M139、M171–M176.
- 已知限制:Linux 版 7-Zip 未實測(本機無此執行檔):posix 之 `*`、`?` 檔名只於離線容器驗過所交出之參數與工作目錄,樣式之語意以 Windows 版實測;不認得 `-spd` 之舊版 7z 遇此類路徑時失敗而 reject.
