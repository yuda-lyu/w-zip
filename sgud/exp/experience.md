# 累積經驗

本檔為執行工作時特有之累積經驗,留給後續之嘗試、執行與判斷,由agent自行編列、擴充與維護.

## 1. zip.js 2.22.0 寫出行為(影響「產物不變」之判斷)

- `ZipWriter` 與寫出端之種類無關:`dataDescriptor` 預設即為 true、`bufferedWrite` 預設 false,壓縮資料邊壓縮邊寫入 writer.故 `Uint8ArrayWriter` 換成檔案寫入串流**不改變產物**;凍結 `Date` 後新舊實作對無密碼輸入產出之壓縮檔**逐位元組相同**(level 0/1/6/9,zipFolder 與 zipFile 皆驗過,見 `test/unit-zipStream.test.mjs` EQ01).
- 項目大小是否已知決定是否強制 zip64:`add()` 傳入**具 `size` 之 Reader**(`new Reader()` 補 `init`/`readUint8Array`,同 `createFileReader`)時,只在預估壓縮後 ≥ 4 GiB 才用 zip64;傳 `ReadableStream`(`Readable.toWeb(fs.createReadStream())`)則大小未知,**每個項目一律強制 zip64**,產物改變(變異 M6 驗證).故各檔須以具 size 之 Reader 加入,不可為了方便改用 createReadStream.
- 讀取分段由 zip.js 決定(`configure` 之 `chunkSize` 預設 **256 KiB**,`lib/core/configuration.js:42`;初稿誤記為 512 KiB,經外審實測更正),Reader 的 `readUint8Array(index, length)` 依 `length` 配置緩衝區;Reader 須依檔案大小夾限(同既有 readZip),0 位元組檔與分段邊界前後之檔皆已驗(`sizes/` 邊界檔:262143/262144/262145、524287–524289、1 MiB±1).
- zip64 之觸發不只「單項預估壓縮後 ≥ 4 GiB」:另有未壓縮大小 ≥ 0xFFFFFFFF、整包偏移/中央目錄長度 ≥ 0xFFFFFFFF、項目數 ≥ 0xFFFF(`zip-writer.js:1265`、`:2363`).已實測項目數 66067 時新舊逐位元組相同(ED07,`WZIP_TEST_BIG=1`);單項 ≥ 4 GiB 未測.
- `stat.size` 為 0 不代表無內容(Linux `/proc` 等虛擬檔案):舊版 `fs.readFileSync` 讀至檔尾,新版 `createFileReader(fp, true)` 於 size 為 0 時 `fh.readFile()` 讀至檔尾(只用於寫出側;讀取側 `readZip` 不用),ED06 守之.
- 同行程並發壓縮同一來源且目標皆在來源內時,他方進行中之暫存檔(寫出串流使其於暫存內可見)會被列舉進來:以模組內 `activeTemps` 登記進行中之暫存資料夾並於 `zipFolder` 列舉時排除(ER09).不同行程間無法排除(`replaceTarget` 既有限制,舊版亦會收進他方之空暫存資料夾).
- `Writable.toWeb(fs.createWriteStream())` 之 `close()` 在成功路徑會等 Node 串流之 `'close'`(`stream.finished` 語意),故 `writeZip` 之 `await closed` 於成功路徑冗餘(移除後 ER11 仍綠,變異 M5 只被失敗路徑測試抓到),但失敗路徑(destroy 後)需要它.行程被強制終止時,暫存位置會留下未完成之壓縮檔(舊版僅留空資料夾),已寫入 JSDoc;未實作孤兒清除(`replaceTarget` 機制不變為要求).
- 外審兩位(sol、minimax)互補:sol 以替身實測出並發暫存、stat=0、close 錯誤覆蓋、量測工具不驗產物完整四點;minimax 偏重對照表文字與測試門檻.minimax 之「`Writable.toWeb` 會建立 readable 側」為誤報.
- 密碼檢查位元組(ZipCrypto)取自 `lastModDate`(有 data descriptor 時),與寫出端無關.
- 項目時間 = `new Date()`(壓縮當下),**不取來源檔 mtime**;舊版如此,新版維持(EQ05).若要改為取 mtime 屬產物變更,須另案.

## 2. 串流寫出之接法與陷阱

- `ZipWriter` 可直接接 `Writable.toWeb(fs.createWriteStream(fpOut))`;`zipWriter.close()` 會關閉該 WritableStream,但 Node 之 fd 在其後才釋放,**須另等 stream 之 `'close'` 事件**才進行改名/刪暫存(`writeZip` 之 `closed`).
- 失敗路徑須自行 `stream.destroy()`:壓縮器內部錯誤時 zip.js 會 abort 串流,但 `fun` 拋出壓縮器以外之錯誤(如 `fsTreeFolder` 列舉失敗)時 zip.js 不知情,串流永不關閉,`await closed` 會永遠卡住(ER08 守此情形,變異 M4 驗證).
- `process.resourceUsage().maxRSS`(KiB)為作業系統回報之行程常駐記憶體峰值,Windows 亦可用;比 `process.memoryUsage()` 輪詢準確.量測一律於**獨立子行程**執行(`test/tools/zipMemoryProbe.mjs`),避免 mocha 與其他測試之記憶體混入.
- 模擬寫出中途失敗:包 `fs.createWriteStream`,覆寫實例之 `_write` 並設 `_writev = undefined`(`fs.WriteStream` 有 `_writev`,不清掉則多個緩衝片段繞過 `_write`),見 `spyWriteStream`.

## 2b. wsemi 列舉層數:null 非無窮(1.9.63 起);第 2 參數改為 opt(1.9.80 起)

- **1.9.80 起(2026-11-26 遷移)**:`fsTreeFolder(fd, opt = {})`,`opt.levelLimit` 為有效正整數才限層,**未給即窮舉**;第 2 參數給數字(含 `4294967295`)拋 `invalid opt: must be an object`.`zipFolder` 本意窮舉,故改為 `fsTreeFolder(fpSrc)`(`src` 與凍結檔同步).遷移後以 `{ levelLimit: 1 }`、`{ levelLimit: 3 }` 變異於鏡像根驗證 ZD10、ED02、EQ01–04 等會紅(見規則帳本 R9);退回舊寫法則 31 案紅,舊版呼叫點漏改時不會靜默(與 1.9.63~1.9.79 之「靜默只列第 1 層」不同).
- 重盤時「省略第 2 參數」在 1.9.80 前後意義相反:舊版為 1 層、新版為窮舉;`zipFolder` 之省略為本意窮舉.
- 以下為 1.9.63~1.9.79 之歷史行為(保留供對照).
- `fsTreeFolder(fd, levelLimit)`:wsemi 1.9.62(含)以前 `null` 為無窮遍歷;1.9.63 起 `null`、`Infinity`、0、負數、小數、超過 4294967295 皆視為未給而取預設 1(只列第 1 層),無窮遍歷須給大有限值 `4294967295`.`4294967295` 於 1.9.62 亦有效,故新寫法對新舊版皆可.
- 現形:`zipFolder` 悄悄只壓縮來源之第 1 層,不報錯;2026-11-17 於 1.9.63 實測改回 `null` 時 22 案紅(`tree differs`,子資料夾內容全缺).查此類問題先看 `assertSameTree` 之差異是否皆為「子資料夾下的項目」.
- 凍結之舊版對照檔(`test/tools/mZipV1047.mjs`)與 `src` 兩側皆為 `null` 時,EQ01(新舊逐位元組相同)仍綠(兩側同樣漏列),是**假綠**,實測 22 案紅之名單不含 EQ01;只改其一則 EQ01 轉紅.凍結檔之相依行為隨 wsemi 升版而變時,須與 `src` 同步其傳值(見規則帳本 R3、R9).

## 3. 記憶體量測之實測數據與判讀(Windows 11,Node 24.19,不可壓縮輸入,level 9)

- 修前(1.0.47)峰值 RSS 約為輸入之 2.4 倍(zipFolder)至 3.4 倍(zipFile),隨輸入線性增加;修後約 120–165 MB 平坦.詳見報告.
- 無密碼:輸入 128→768 MB,RSS 約 124→165 MB,約 192 MB 起趨於平坦(V8/arrayBuffers 回收時機造成之浮動,非累積).
- 有密碼(ZipCrypto):JS 堆積之固定開銷較大,RSS 約 170–300 MB 且**隨 GC 時機浮動**(384 MB 輸入時 170–250 MB、768 MB 時 237 MB),不隨輸入增加.測試 MEM03 因此只驗大輸入時之絕對增量(< 輸入之 75%),不驗兩點間之增量.
- 斷言門檻之設計:新實作量測值需有 ≥ 1.6 倍餘裕、舊實作需 ≥ 2 倍違反,才不致在 CI 浮動時假紅,又能在退回整包組於記憶體時轉紅.

## 4. 專案環境備忘

- `src/mZip.mjs` 於工作目錄為 CRLF(`core.autocrlf=true`,索引為 LF);Edit 工具會保留 CRLF.以腳本讀取該檔做字串比對/變異時須先 `replaceAll('\r\n', '\n')`.
- 套件 `package.json` 之 test 為 `mocha --parallel`,各測試檔於不同 worker 行程,於測試內覆寫 `fs.*` 為行程內作用,不互相干擾;但 `test/_tmp/` 為共用根,各測試檔之 `after` 只能 `rmdirSync` 空目錄.
- 單檔 > 2 GiB:舊版 `fs.readFileSync` 直接 `ERR_FS_FILE_TOO_LARGE`,新版可處理;選用測試 ED04(`WZIP_TEST_BIG=1`)暫用約 2.1 GB 磁碟.
- 變異驗證:`WZIP_MOD=<變異版路徑>` 可使 `unit-zipStream.test.mjs` 改測任一 mZip 模組(舊版 `test/tools/mZipV1047.mjs` 亦可,用以示範修前紅);變異版之產生與彙整用 `node test/tools/mutateZip.mjs`.mocha 須帶 `--exit`:變異 M4(不 destroy)會使寫入串流永不關閉,mocha 因而不結束.
- Bash 工具之工作目錄會持續:曾於一次指令中 `cd` 出去,之後所有相對路徑(`./test/_tmp`、eslint 之 babel 設定)都指錯地方.補救是腳本內 `process.chdir(import.meta.dirname/..)`、`quiet-run --cwd <repo根>`,不再 `cd` 回來.

## 5. 取代目標之種類、7z 補名落點與 opt 檢測(2026-12-06,排程第 951 項)

- **修前實測**(`replaceTarget` 不看目標種類):`mZip.zipFile(a.txt, 非空資料夾)` 回成功,資料夾與內容整個被刪、原處成為壓縮檔;`m7z.zipFolder(x/data.7z/srcdir, x/data)` 時 7z 補名為 `x/data.7z`,該資料夾整個被當既有目標備份後刪除,來源隨之消失.`m7z` 之 `pw: null/false/123` 組成 `-pnull/-pfalse/-p123`,壓縮檔被以該文字加密;`m7z.unzip(pw: null)` 可開以字串 `null` 加密之檔;`mZip` 之 `null/false/0` 靜默不加密、數字密碼由 zip.js 於寫出中途才拒(`Invalid password (password must be a string…)`).
- **目標之種類判定一律 wsemi `fsGetEntryKind`**(原為 `fsExists`＋`fsIsFile`＋`fsIsFolder`;三者對讀不到狀態者皆回 `false`,會被當成不存在或種類不合,且 `fsExists` 於 lstat 失敗時另試 stat,注入只換 lstat 者測不出):連結(含指向資料夾之 junction、懸空者、掛載點型)皆落在 `other`;`fs.existsSync` 跟隨連結,懸空連結回 false,會把「存在而非檔案」誤報為「不存在」.
- **測試用連結**:Windows 可不需系統管理員以 `fs.symlinkSync(絕對路徑, 連結, 'junction')` 建立目錄連結;**懸空連結**＝先建 junction 再刪其指向之資料夾;指向檔案之符號連結需權限,本機無,測試略過(`this.skip()`).
- **Node 24 之 `fs.rmSync(recursive)` 遇「指向磁碟區 GUID 路徑之掛載點型 junction」不穿透刪除其目標**(以 `mountvol <磁碟> /L` 取 GUID 路徑實測:`lstat` 為資料夾而非連結,遞迴刪除含該 junction 之資料夾後,指向處之檔案仍在),故 Z4(改 `fsDelete*Safe`)無法以行為紅示範,改以接線測試(`test/tools/wiringFsSafe.mjs`,以解析掛鉤換 wsemi 三個函數為記錄用替身)釘住「刪除經安全函數並檢查結果」.
- **等價變異陷阱**:共用之 `readOpt` 對 pw 一律嚴格讀取,故於 `mZip.zipFile` 另寫 `pw = opt.pw ?? ''`(欲「繞過 readOpt 讀 pw」)仍被檢測、為等價變異而存活;改為整個不讀 opt(固定預設)才是有效變異(M27).
- **修前紅取法**:鏡像根 `./tmp/<案名>/mirror/` 放修前原始碼(`./tmp/<案名>/pre/src`)與**現行測試**,以鏡像根為工作目錄跑(`quiet-run --cwd`),相依沿目錄向上解析至套件之 `node_modules`(同一套件之同版相依,非跨專案);修前碼對全部新測試之結果為紅/載入失敗/行為保持之分列依據.
- **參數檢測類一律 reject 固定字串**(2026-12-06 續輪,主控裁 V16):`rd.strict` 拋 `Error`,`readOpt` 接住後回 `{ error }`,各入口 `Promise.reject(o.error)`;`rd.strict` 對非一般物件 opt(陣列、字串、類別實例)一律拒(`invalid opt: must be a readable object`),`Object.create(null)` 與 `{}` 收.

## 6. 路徑別名、7z 補名落點(2026-12-06 續輪)

- **修前實測**:`link` 為指向 `real` 之 junction,`mZip.unzip(real/src/a.zip, link/src)` 回成功,`real/src` 被整個取代、來源被刪(wsemi `isPathInside` 明載不解析連結,字面判定被別名繞過);`m7z.zipFolder('x/src', 'x/src/out')` 連跑兩次,第二個壓縮檔含 `src/out.7z`(排除樣式以目標字串 `src/out` 組成,實際落點為 7z 補名後之 `out.7z`).
- **7z 補名規則**(7-Zip 26.01 實測,`probe` 以 `7z a <目標> <來源>` 逐名):檔名不含 `.` 補 `.7z`(`out`→`out.7z`、`noext `→`noext .7z`);`out.`、`.out`、`a.b`、`a.7z`、`a.zip`、`v1.2` 不補;`out.tar.gz` 因未知壓縮格式 `gz` 以離開碼 2 失敗(既有行為);Windows 去除檔名尾端之點(`out.`→`out`).補名後之落點由 `replaceTarget` 於產出後取實際檔名再檢,預測(`getLanding`)只用於組排除樣式.
- **取得 8.3 短名**:`cmd` 之 `for %I in ("<路徑>") do @echo %~sI`(輸出為 cp950);須磁碟區啟用短名,測試以「短名與原路徑不同且可存取」為前提,否則略過.
- **`process.chdir(<junction 路徑>)` 後 `process.cwd()` 保持連結寫法(不換算為實體路徑)**:僅 Windows 如此(POSIX 之 `cwd` 為實體路徑,別名之工作目錄案無從成立,PA06 於非 Windows 略過);別名之工作目錄案(PA06 方向 2)須以斷言驗此前提,否則「工作目錄不取實體路徑」之變異存活.
- **`fs.realpathSync.native` 之換算範圍(Windows 11,2026-12-06 實測)**:換算 junction、符號連結、8.3 短名與 `subst` 磁碟(`Y:\src\a.txt` 得底層實體路徑),**不換算** SMB 回環之本機管理共用(`\\localhost\C$\x` 之結果仍為 `\\localhost\C$\x`),故另以 `uncLocalToDrive` 把 `\\localhost`、`\\127.0.0.1`、`\\<本機名稱>` 之 `X$` 換算為 `X:\`(PA04b 端到端、PA11 單測);自訂共用名與對應至遠端之網路磁碟無從得知其本機位置,為已知限制.測試以 `fs.existsSync` 探該主機名稱之共用是否可用(依網路與共用設定而異),不可用者略過該名稱.
- **7z 排除樣式之萬用字元**:`-x!<相對路徑>` 之路徑含 `*`、`?`(POSIX 檔名可含)時未跳脫,為既有寫法,本輪未改(規則帳本 R10 已知限制).
- **只驗第 2 次產物會漏**:列舉排除之別名案(PA09)須驗**第 1 次**(落點尚不存在,暫存資料夾須已被排除,依賴 `realPathOf` 向上找既存上層)與第 2 次(落點已存在,舊壓縮檔須被排除);只驗第 2 次時「不向上找既存上層」之變異存活(M45).
- **等價變異**:`inFrame` 把目標換算為與列舉項目同一寫法後,「`p !== fpTarFrame`」與「`path.relative(fpTarFrame, p) !== ''`」於各種寫法(大小寫、`./`、`..`、連結、8.3 短名)下差異 0(288 項比對),故前者不列為變異;有效之舊式變異為「以未經換算之 `path.resolve(fpTar)` 比字串」(M16).
- **同一測試案內建立之測試路徑一律絕對路徑**:案內 `process.chdir` 時,相對之夾具路徑(`./test/_tmp/…`)會指向錯處(PA06 初版以相對 `base` 呼叫 `snapOf`,ENOENT).

## 7. 來源內連結、長名稱與占用(2026-12-18,排程第 1324 項)

- **覆蓋改名與移開再就位之差**(Windows 11 實測):目標被他行程以 `fs.openSync(fp,'r')`(libuv 帶 `FILE_SHARE_DELETE`)開著或具唯讀屬性時,`rename` 覆蓋回 `EPERM`,把目標改名移開再把產物改名就位則成功;改用 `fsRenameFileSafe(…,{ overwrite: true })` 時須保留移開再就位之退回,否則原本成功之情形變為 reject.
- **獨占持檔之替身**:`fs.openSync(fp, fs.constants.O_RDONLY | 0x10000000)`(libuv 之 `UV_FS_O_EXLOCK`,不共用刪除)使移開回 `EBUSY`、覆蓋回 `EPERM`,同一行程內即可重現(分享限制以代號計);以它造「短暫占用」時,於首次改名失敗之替身中 `closeSync` 即得決定性案.
- **受保護路徑**:wsemi 之改名、刪除函數把 `\\?\Volume{…}\…` 與 `\\.\…` 視為受保護而拒收(`\\?\C:\…` 依內層路徑判);原以這兩形式寫出回成功但暫存與備份殘留.`fs.realpathSync.native` 對該二形式之一般資料夾回傳磁碟機形式,但磁碟區 GUID 路徑之**根目錄**取不到(`EISDIR`).
- **掛載點型 junction**(指向磁碟區 GUID 路徑,免管理員即可建立):`lstat` 之 `isSymbolicLink()` 為假、`isDirectory()` 為真,`fsIsFolder` 為假;`fsTreeFolder` 列為資料夾(指向處存在)或檔案(不存在)而不走入——只判 `isSymbolicLink` 會漏.
- **posix 行為之模擬**(Windows 上):以 `registerHooks` 只替換 `src/mZip.mjs` 之 `path` 匯入(`sep='/'`、`join=posix.join`、`relative` 換分隔後把標記 `~bs~` 換為字面 `\`),檔名含 `\` 者以標記代之;解壓端以攔 `writeFileSync` 之路徑引數判別(Windows 之檔案系統看不出差別).見 `test/tools/posixProbe.mjs`.
- **zip 之項目名含 `\`**:zip.js 寫入端不收,夾具以同長度之 `@` 寫入後以 `replaceName` 換(本地標頭與中央目錄各 1 處).
- **改用會拒收某類路徑之下層函數時,要連「換算不到」那一格一起測**:只測了 `\\?\Volume{…}` 目標可換算為磁碟機形式之情形,漏了目標直接位於磁碟區根(`realpathSync.native` 拋 `EISDIR`)者,使原本寫得出之情形變為 reject 並留下含產物之暫存;以「讓該上層之 realpath 失敗」之替身可決定性重現.
- **兩個看似獨立之缺陷,修法併用時要另測交互**:寫出端保留 posix 檔名之 `\`、讀取端把 `\` 當分隔,兩者各自正確,併用時 `a\b` 與 `a/b` 解壓互蓋.

## 8. 讀不到狀態時之注入測試(2026-12-25)

- **`fs.realpathSync.native` 之錯誤碼(Windows 11 實測)**:不存在、檔名含不合法字元、單段超過 255 字元、上層為檔案、磁碟機不存在皆為 `ENOENT`;磁碟區之根(`\\.\C:\`、`\\?\Volume{…}\`、`\\?\C:\`、`\\?\GLOBALROOT\Device\HarddiskVolume1\`)為 `EISDIR`,磁碟區有磁碟機代號者其下之既存項目皆取得到,無磁碟機代號者其下之既存項目為 `ENOENT` 而 `lstat` 取得到;裝置物件寫法之根之上層 `\\?\GLOBALROOT\Device` 為 `EBADF`;路徑超過系統長度上限為 `ENAMETOOLONG`;不存在之網路分享為 `UNKNOWN`(wsemi `chkFsResult` 自 1.9.128 起才把此碼帶入 `code`);互指之連結與其下為 `ELOOP`;無權限為 `EPERM`.`path.resolve` 會去掉三種磁碟根之尾端分隔符號,錯誤碼不變.
- **wsemi 之改名函數先讀兩路徑之狀態再改名**:狀態讀不到時不會改名,故「就位失敗再以同一函數還原」在目標狀態持續讀不到時必定一併失敗.還原之後備須直接改名,並先確認目標處沒有他項.
- **只測「整個呼叫期間都讀不到」會漏**:入口即 reject,走不到其後之站點.須①逐次注入(第 n 次失敗一次)、②自第 n 次起一直失敗、③連續失敗若干次後恢復,三者之結果不同:還原條件只寫「讀不到」時,②全綠,③與「只有上層資料夾一直讀不到」才出現目標消失(改名函數內讀不到,而還原前目標處已可讀且為不存在;TK20 第二式).
- **以路徑注入時,同一路徑於位置判定與改名函數內都會讀到**;要釘住單一站點者以呼叫堆疊之函數名過濾,並斷言命中次數大於 0.
- **待相依新版才成立之案**以已安裝版本之 `package.json` 自動啟用(`test/tools/helpers.mjs` `isWsemiBefore`),略過之理由寫在 describe 名稱;另以複本把相依改成預期行為跑一次,證明啟用後會綠、不改則紅.以解析掛鉤把相依導到另一份原始碼時,`<套件>/package.json` 之解析亦須導到帶新版號之檔,否則版本判定仍為舊版而整組略過,看似通過.
- **「某類寫法之根換算不出,其下皆換算得出」只對有磁碟機代號之磁碟區成立**:只以 `C:` 之各種寫法實測即寫成通則,漏了無磁碟機代號之磁碟區(其下為 `ENOENT`,根之上層為 `EBADF`),使該來源整個不能壓縮.往上層退之迴圈須另測「到達根之後,上層回意外之錯誤碼」一格.
- **逐層往上找時,不為「可能到頂」提早停下**:為放行根之上層之 `EBADF`,先寫成「遇過 `EISDIR` 後任何錯誤皆停」,連續兩層 `EISDIR` 時停在第二層;再改為「只有往上退之清單以外之錯誤碼才停」,上層恰為真的讀不到(`EPERM`、`EBUSY` 等)時仍停.兩次都使更上層之連結、短名、裝置寫法不再換算,目標即來源看不出來而以產物蓋掉來源(已發布之 1.0.121 擋得住,屬改動造成之退步).兩種情形由錯誤碼分不出時,先找對兩者皆正確之處置,不為它們訂分界:一律往上層退,真的到頂者退至根自然得到字面路徑.
- **逐層走訪之判定以「由下而上各層各給一碼」之序列測**(PA20;清單以外之碼須含在中間層者),並以整個呼叫驗後果(PA21、PA22):每種錯誤碼只給一層之各案於上列兩種寫法皆全綠.期望值由規格之後果(目標即來源須拒收)推出,不取自現行行為:PA20 初版把「停下並回傳字面路徑」寫成期望,反而釘住了缺陷.
- **會真的寫出之保護案,先以唯讀之判定函數斷言,通過才執行整個呼叫**:判定被改壞時停在斷言,不致以變異版真的蓋掉檔案.
- **接住下層拋錯時,訊息依「為何失敗」分開**:連結檢查與列舉共用一個入口,列舉讀不到若沿用「不得含連結」之訊息,使用者會去找不存在之連結.同一檢查內回布林值之判定函數(如 `fsIsFolder`)也會把「讀不到」併入「否」,須改用三態者(`fsGetEntryKind`)才分得開;盤點時連同列舉之後之複核一起看.
- **建立指向磁碟區根之目錄連結作探測很危險**:其後之遞迴刪除若沒有先拆連結,會刪到該磁碟區之內容,且 `lstat` 看不出這種連結.查錯誤碼只需對路徑字串唯讀查詢,連結之情形以替身代之.

## 9. 檔案識別、解壓項目之落點與還原(2026-12-26)

- **同一檔之不同寫法,`dev` 與 `ino` 相同**(Windows 11 實測:磁碟機、`\\?\`、`\\.\`、磁碟區 GUID、`\\localhost\C$`、`\\127.0.0.1\C$`),故以 wsemi `fsIsSameFile` 補路徑比對認不出者,不需逐一換算各種寫法.目標尚不存在者沒有識別,路徑比對不能省.
- **識別須以實際用來開檔之字串取**:posix 之 `連結/..` 由作業系統解析,`path.resolve` 先消去後為另一位置.只在 posix 成立之情形另以換掉 `fs.statSync` 之替身使 Windows 上亦驗得到判定.
- **posix 之 `process.cwd()` 恆為實體路徑**:以別名 `chdir` 造「工作目錄為別名」之列只能在 Windows 跑;同一案於 Windows 綠、於 Linux 因注入未命中而紅,離線容器跑過才發現.
- **目標位於來源資料夾內是合法用法**:加判「目標之各層是否為來源」時,只在路徑比對認不出時才拒收(此時排除目標與暫存之樣式也組不出來);一律拒收會使既有之同夾壓縮全部失敗.
- **7z 於 Windows 解壓時會改寫名稱**(7-Zip 26.01 實測,皆離開碼 0 而無訊息):`< > : " | ? *` 與控制字元逐字換成 `_`,尾端各個 `.` 與空白換成 `_`,保留裝置名(含 `con .x`、`prn.x.y`;`com10`、`conin` 不在內)前加 `_`,空段、`.`、`..` 去除.判定「兩項是否落在同一處」須先套此改寫,只比原名稱會漏.
- **`7z l -slt` 標示資料夾之欄位依格式不同**:tar 只有 `Folder = +`,7z 格式只有 `Attributes = D…`,zip、wim 兩者皆有.只讀其一者在另一格式把資料夾當成檔案;只用 zip 作夾具測不出來.
- **大小寫與 Unicode 正規化是否同一處,交由磁碟判定**(`wx` 開檔得 `EEXIST`):NTFS 視 `É`／`é` 為同名,而組合字元與預組字元為不同檔;自寫對照表或「轉大寫再比」只可用來縮小待驗範圍,不可用來下結論.
- **排除他呼叫之暫存**:進行中之暫存登記須放在六個入口共用之處(`replaceTarget`);放在單一格式之模組內時,另一格式之呼叫看不到.
- **以硬連結還原備份**:`link` 遇目標處已有他項必失敗,不需先讀狀態;改名則會蓋掉.還原後刪備份名只是移除一個名稱.測試須另使 `linkSync` 失敗,才走得到「還原失敗而備份留下」.
- **新增一道較寬之判定後,舊變異會被它遮住**:識別比對加入後,改壞路徑比對之變異可能照樣全綠.存活者以「識別取不到(`ino` 為 0)」之替身重跑,才驗得到路徑比對本身(PA28).
- **zip.js 之項目物件不留正規化前之名稱**(給 `normalizeFilename` 時 `filename` 為其回傳值,另只有未解碼之 `rawFilename`):要以原名判定者,於傳入之 `normalizeFilename` 內依序記下;zip.js 2.27.0 對每個項目恰呼叫一次,次序同 `getEntries()` 之結果.
- **以位元組替換造壓縮檔夾具者,時間欄須固定**:名稱只有 1～2 個字元時,時間欄之位元組可能恰與它相同,替換次數不符而偶發轉紅(實測單一字元約 3%,隨執行時刻而異).`makeItemsZip` 以固定之 `lastModDate` 與 `extendedTimestamp: false` 使產物逐位元相同.
- **打包目前資料夾之工具會寫入 `./` 資料夾項**(tar、Windows 內建之 `tar.exe` 產出 zip 亦同),各項名稱皆帶 `./`:對「沒有名稱之項目」收嚴前,先分資料夾項(沒有內容可遺失)與檔案項,並以實際工具之產出驗一次.

## 10. 外審修正輪之查證(2026-12-30,zp1892)

- **由外部程式之文字輸出判定名稱者,先確認輸出是否為原名**:`7z l -slt` 把名稱內之 LF、CR 換成 `_`,逐行解析不會斷行也不會報錯,只是得到另一個名稱.判定改由 7z 之樣式篩選(`-ir!*<字元>*`)為之,無命中時沒有任何輸出.
- **7z 之樣式比對不只在 `-ir!`、`-x!`**:來源、壓縮檔路徑亦作樣式解讀,輸出路徑之 `*` 換成壓縮檔主檔名.`-spd` 只關閉前兩類(連同 `-ir!`、`-x!`;`-irw!` 仍為樣式),輸出路徑須改以工作目錄加 `-o.` 避開.
- **7z 寫出之檔名(26.01,Windows)**:`t`→`t.7z`、`t.`→`t`、`t.7z` 後接空白者保留空白、`t` 後接空白者為 `t .7z`、`NUL`→`NUL.7z`.呼叫端只知道輸入之名稱時,其後之比對、清理會對錯檔.
- **孤立代理字元之檔名**:外審推測「寫入壓縮檔時變成 U+FFFD 而互蓋」,實測不成立——Node 於列舉時即以 U+FFFD 表達,開檔得 `ENOENT`,走不到寫出.要以真檔名驗者,Windows 上須由 Node 以外之程式建立(Node 寫檔時已換掉),posix 以 `Buffer` 路徑建立.
- **以模組內變數登記共用狀態者,同行程載入兩份模組即失效**(原始碼與打包檔、不同版本).改由檔案系統上看得到之事實(名稱、行程、變動時間)辨認時,須同時寫明何時不再算使用中,否則殘留會永遠漏收.
- **zip.js 建立 web worker 失敗一次後即於該行程停用**:以必失敗之 `Worker` 替身計數時,同一行程只有第一次直接使用會計到,對照組須放在最後且只量一次.
- **修前紅之相容層**:新測試匯入新增之模組或匯出名稱時,對修前版載入即失敗,整檔皆紅而看不出是哪個行為.於修前複本補上同名匯出(行為取修前者,沒有對應者拋錯)再跑,行為案才各自以其斷言轉紅.
- **機械變異之存活項先分三類再處置**:只是沒選到涵蓋它之測試檔(以較完整之檔重跑)、真的缺一格(時間界線之恰等與差 1 毫秒、上層尚不存在、正規化後沒有名稱)、等價(哨兵或探測為證).等價者先寫一案去抓,抓不到再查底層庫:`await zipWriter.add(…)` 拿掉後沒有差別,是因 zip.js 之 `close()` 會等全部未完成之加入並拋出其失敗.
- **替身須涵蓋修前版會走到之函數**:分享根之案原只攔 `lstat`、`stat`、`realpath` 與寫入類,修前版另以 `readdirSync` 讀到該分享而真的存取網路;新增保護案時,以修前版與變異版會走到之路徑列替身.
- **Windows 之檔名含 `:` 時,寫檔成功不代表有該檔**:Node 之寫檔函數不報錯,資料夾內看不到內容;「寫出失敗即可得知」之假設對這一字元不成立,其餘不可用字元才會得 `ENOENT`.以外部值作檔名者,寫出前先以 `isFileName` 判.
- **相對路徑之延後使用不只一處**:查「呼叫後改變工作目錄」時,除了延後開檔,還有取代前之第二次位置檢查會再解析一次來源字串;後者之症狀是誤拒(來源與目標同名而工作目錄改到目標所在處),只看讀到之內容測不出來.測試以占滿執行緒池使「呼叫返回後才開檔」必然發生.
- **寫入已開啟之檔案時之系統錯誤沒有 `path`**(只有 `syscall`、`code`):以 `path` 有無辨認系統錯誤者會漏掉磁碟滿.
- **改用公用函數前之逐值比對,比到使用端之結果為止**:`isPathInside` 之 `byFile` 與自寫者於函數層及 `getTargetError` 之結果皆有不同,只看文件會以為等價.

## 11. 共用函數之查證(2026-12-31～2027-01-01,kp2068)

- **「拒收類」之判定改用共用函數前,先看其讀不到時回什麼**:wsemi `fsIsRoot` 讀不到狀態時回 `false`,裝置命名空間之寫法(`\\?\BootPartition\`、`\\.\HarddiskVolume1\` 等)亦回 `false`;用於「是根即拒」之處等於放行.60 種寫法逐值對拍得 11 種不同,故 `isRoot` 維持自寫.
- **`getAbsSrc` 與 wsemi `fsGetAbsPath` 不等價**:72 種輸入 29 種不同:已是絕對路徑者 `fsGetAbsPath` 原樣交回,而 `getAbsSrc` 另正規化(`/` 換成 `\`、消去 `..` 與尾端分隔字元);相對路徑之尾端分隔字元一留一去;空字串與空白 `fsGetAbsPath` 原樣交回.來源之寫法決定壓縮檔內最上層之名稱與位置比對,故不換用.
- **疑似缺陷先查現況**:「目標末段為不保留之名稱時,壓縮完才失敗」於 2026-12-30 起已不成立(`replaceTarget` 先以落點之名稱判定);既有之 LD03 只驗 `replaceTarget` 一層,故補由六個對外函數驗之 LD13,並斷言不啟動 7z、不建資料夾、不寫檔.
