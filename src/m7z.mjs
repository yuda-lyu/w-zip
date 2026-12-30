import fs from 'fs'
import path from 'path'
import execProcess from 'wsemi/src/execProcess.mjs'
import fsExists from 'wsemi/src/fsExists.mjs'
import fsIsFile from 'wsemi/src/fsIsFile.mjs'
import fsIsFolder from 'wsemi/src/fsIsFolder.mjs'
import getFileName from 'wsemi/src/getFileName.mjs'
import readOpt from './readOpt.mjs'
import replaceTarget, { isSameOrInside, inFrame } from './replaceTarget.mjs'
import checkTargetForm from './checkTargetForm.mjs'
import readSrc from './chkSrcLinks.mjs'
import { getZipArgs, getListArgs, getUnzipArgs } from './get7zArgs.mjs'
import getAbsSrc from './getAbsSrc.mjs'
import createPlacer, { MSG_ENTRY_SAME } from './placeEntry.mjs'


//MSG_ENTRY_CTRL, 壓縮檔含名稱帶控制字元之項目時之固定訊息(不帶路徑)
let MSG_ENTRY_CTRL = 'invalid fpSrc: must not contain an entry whose name has a control character'


/**
 * 7z處理
 *
 * @class
 * @returns {Object} 回傳壓縮物件，可使用函數setProg、zipFile、zipFolder、unzip、checkTarget
 * @example
 * import wz from 'w-zip'
 *
 * let fpUnzip = './test/output7z'
 * let fpUnzipExtract = fpUnzip + '/extract'
 *
 * let fpSrc1 = './test/input/file1(中文).txt'
 * let fpZip1 = fpUnzip + '/test1.7z'
 *
 * let fpSrc2 = './test/input/folder1'
 * let fpZip2 = fpUnzip + '/test2.7z'
 * let fpZip2PW = fpUnzip + '/test2PW.7z'
 * let pw = 'abc'
 *
 * async function test() {
 *
 *     // //setProg
 *     // let path7zexe = 'path of 7zEXE'
 *     // wz.m7z.setProg(path7zexe)
 *
 *     //zipFile
 *     console.log('zipFile before')
 *     console.log('zipFile', await wz.m7z.zipFile(fpSrc1, fpZip1))
 *     console.log('zipFile after')
 *
 *     //zipFolder
 *     console.log('zipFolder before')
 *     console.log('zipFolder', await wz.m7z.zipFolder(fpSrc2, fpZip2))
 *     console.log('zipFolder after')
 *
 *     //zipFolder with password
 *     console.log('zipFolder with password before')
 *     console.log('zipFolder with password', await wz.m7z.zipFolder(fpSrc2, fpZip2PW, { pw }))
 *     console.log('zipFolder with password after')
 *
 *     //unzip
 *     console.log('unzip1 before')
 *     console.log('unzip1', await wz.m7z.unzip(fpZip1, fpUnzipExtract + '/test1'))
 *     console.log('unzip1 after')
 *
 *     //unzip
 *     console.log('unzip2 before')
 *     console.log('unzip2', await wz.m7z.unzip(fpZip2, fpUnzipExtract + '/test2'))
 *     console.log('unzip2 after')
 *
 *     //unzip with password
 *     console.log('unzip2 with password before')
 *     console.log('unzip2 with password', await wz.m7z.unzip(fpZip2PW, fpUnzipExtract + '/test2PW', { pw }))
 *     console.log('unzip2 with password after')
 *
 * }
 * test()
 *     .catch((err) => {
 *         console.log(err)
 *     })
 *
 * // zipFile before
 * // zipFile finish: test1.7z
 * // zipFile after
 * // zipFolder before
 * // zipFolder finish: test2.7z
 * // zipFolder after
 * // zipFolder with password before
 * // zipFolder with password finish: test2PW.7z
 * // zipFolder with password after
 * // unzip1 before
 * // unzip1 finish: test1
 * // unzip1 after
 * // unzip2 before
 * // unzip2 finish: test2
 * // unzip2 after
 * // unzip2 with password before
 * // unzip2 with password finish: test2PW
 * // unzip2 with password after
 */
function m7z() {
    let progDefault = 'C:\\Program Files\\7-Zip\\7z.exe'
    let prog = progDefault


    /**
     * 設定7z執行檔位置
     *
     * 7-Zip未安裝於預設位置(例如另裝於其他磁碟或使用可攜版7za.exe)，或非Windows系統時，須先以此指定7z執行檔。相對路徑以呼叫當下之工作目錄解析，其後改變工作目錄不影響所用之執行檔。
     *
     * @memberof m7z
     * @param {String} [path7zexe='C:\\Program Files\\7-Zip\\7z.exe'] 輸入7z執行檔位置字串，可為符號連結，不給則設回預設'C:\\Program Files\\7-Zip\\7z.exe'
     * @returns {Object} 回傳狀態物件，執行成功物件內會提供success欄位，失敗則提供error欄位且不變更既有設定
     */
    function setProg(path7zexe = progDefault) {

        //check
        if (typeof path7zexe !== 'string' || !fs.existsSync(path7zexe)) {
            return {
                error: 'invalid path of 7z'
            }
        }
        if (!fsIsFile(path7zexe, { followLink: true })) { //followLink使7z執行檔為符號連結時亦視為檔案
            return {
                error: 'path of 7z is not file'
            }
        }

        //save, 存解析後之絕對路徑: 檢查之檔案即其後執行之檔案, 不受工作目錄改變影響
        prog = path.resolve(path7zexe)

        return {
            success: 'done: ' + path7zexe,
        }
    }


    //zip, 壓縮fpSrc(檔案或資料夾)至fpTar, 供zipFile、zipFolder共用; 於目標同層暫存產出, 成功後才取代目標, 失敗時不變動既有目標
    //readTemps為選配之來源資料夾檢查函數, 回傳{ error, temps }: error為固定訊息(無誤為空字串), temps為來源內使用中之暫存資料夾
    async function zip(fpSrc, fpTar, { level, pw }, readTemps) {
        let fpSrcAbs = path.resolve(fpSrc)
        let temps = []
        let { result, fpFinal } = await replaceTarget(fpTar, fpSrc, (fpOut, fdNew) => {

            //excludes, 只有來源為資料夾者須排除
            let excludes = readTemps ? getExcludes(fpSrcAbs, [getLanding(path.resolve(fpTar)), path.dirname(fpOut), ...(fdNew === '' ? [] : [fdNew]), ...temps]) : []

            //name, 落點之名稱不含'.'者(Windows去除尾端'.'後, 如'out.'之'out')加回'.', 使7z不補'.7z'而寫出該名稱
            let name = path.basename(fpOut).includes('.') ? fpOut : `${fpOut}.`

            return execProcess(prog, getZipArgs(fpSrcAbs, name, { level, pw, excludes }))
        }, 'file', {
            getLanding,
            chkSrc: readTemps && (() => {
                let r = readTemps()
                temps = r.temps
                return r.error
            }),
        })
        return {
            state: 'finish: ' + fpTar, //7z順利結束不代表就是順利完成加解壓縮
            msg7z: result,
            fpTar: fpFinal,
        }
    }


    //getLanding, 壓縮檔實際產出之位置(即取代目標之落點): 目標檔名不含'.'時補'.7z', 同7z自身之補名(2026-12-06以7-Zip 26.01實測: out→out.7z、'noext '→'noext .7z'; out.、.out、a.b、a.7z、a.zip、v1.2皆不補)
    //其餘於Windows去除檔名尾端之'.'與空白(out.→out、'a.7z '→a.7z), 其他程式開不了該類名稱; 去除後為空者照原名(由replaceTarget拒收)
    function getLanding(fpTarAbs) {
        let base = path.basename(fpTarAbs)
        if (!base.includes('.')) {
            base += '.7z'
        }
        else if (process.platform === 'win32') {
            base = base.replace(/[. ]+$/, '') || base
        }
        return path.join(path.dirname(fpTarAbs), base)
    }


    //getExcludes, 須排除之各路徑ps中位於來源資料夾fdSrc內者於壓縮檔內之路徑: 既有目標(與先刪除目標再壓縮之結果相同; 為補名後之實際落點)、本次與他呼叫使用中之暫存資料夾、本次建立之目標上層資料夾
    //以實體路徑判定是否位於來源內(目標或來源以連結等別名寫法給定時亦同), 並以來源之字面寫法表達(inFrame)
    //7z起動後才由他呼叫建立之暫存無從排除(已知限制)
    function getExcludes(fdSrc, ps) {
        return ps
            .map((p) => inFrame(p, fdSrc))
            .filter((p) => isSameOrInside(p, fdSrc))
            .map((p) => path.relative(path.dirname(fdSrc), p))
    }


    //listNames, 以7z列出壓縮檔之項目, 依壓縮檔內順序回傳{ name, isFolder }陣列; 項目名經加密而密碼有誤者, 7z失敗而reject
    //逐行解析之前提為名稱不含控制字元: 換行由7z輸出成'_'或斷行, 解析所得即非實際名稱而無從判定其位置, 故另由7z篩選, 有此類項目者拋MSG_ENTRY_CTRL
    async function listNames(fpSrc, pw) {
        let [text, textCtrl] = await Promise.all([false, true].map((onlyCtrl) => execProcess(prog, getListArgs(path.resolve(fpSrc), pw, onlyCtrl))))
        if (textCtrl.trim() !== '') {
            throw MSG_ENTRY_CTRL
        }
        let items = []
        for (let line of text.split(/\r?\n/)) {
            if (line.startsWith('Path = ')) {
                items.push({ name: line.slice('Path = '.length), isFolder: false })
            }
            else if (items.length > 0 && /^(?:Folder = \+|Attributes = [^ ]*D)/.test(line)) { //是否為資料夾, 依格式列於Folder(zip、tar)或Attributes(7z)
                items[items.length - 1].isFolder = true
            }
        }
        return items
    }


    //fixName, 7z於Windows寫出時對路徑中一段名稱之改寫(2026-12-26以7-Zip 26.01實測): 不可用於檔名之字元、尾端之各個'.'與空白逐字換成'_', 裝置保留名前加'_'(控制字元亦換成'_', 惟含控制字元者已由listNames拒收)
    function fixName(v) {
        v = v.replace(/[<>:"|?*]/g, '_')
        v = v.replace(/[. ]+$/, (m) => '_'.repeat(m.length))
        return /^(?:con|prn|aux|nul|com\d|lpt\d) *(?:\.|$)/i.test(v) ? `_${v}` : v
    }


    //getPlace, 項目由7z解出後相對於輸出資料夾之位置(以'/'分隔): 7z去除空段、'.'與'..'(實測同上); 去除後無名稱者, 檔案寫成'_', 資料夾即輸出資料夾本身而回傳空字串
    function getPlace(name, isFolder) {
        let isWin = process.platform === 'win32'
        let names = name.split(isWin ? /[\\/]/ : '/').filter((v) => !['', '.', '..'].includes(v))
        if (names.length === 0) {
            return isFolder ? '' : '_'
        }
        return (isWin ? names.map(fixName) : names).join('/')
    }


    //chkEntries, 解壓前以項目清單判定是否含位置相同而名稱或種類不同之項目(7z以-y解壓時後者靜默取代前者), 有者拋MSG_ENTRY_SAME; 名稱與種類皆相同而重複者不在此限(以最後一筆為準)
    //只差大小寫、Unicode正規化者是否為同一位置依磁碟而異, 以與mZip.unzip相同之函數(createPlacer)於輸出資料夾fdOut試寫空檔判定; 只試寫可能相同之各組, 一般壓縮檔不試寫, 試寫後移除fdOut
    async function chkEntries(fpSrc, pw, fdOut) {

        //groups, 可能為同一位置之項目(忽略大小寫與Unicode正規化)各成一組, 項目之各層上層資料夾亦列入
        let groups = new Map()
        let add = (name, isFolder, place) => {
            let key = place.normalize('NFC').toUpperCase()
            let group = groups.get(key) || []
            if (!group.some((v) => v.name === name && v.isFolder === isFolder)) {
                group.push({ name, isFolder, place })
                groups.set(key, group)
            }
        }
        for (let { name, isFolder } of await listNames(fpSrc, pw)) {
            let place = getPlace(name, isFolder)
            add(name, isFolder, place)
            for (let fd = path.posix.dirname(place); fd !== '.'; fd = path.posix.dirname(fd)) {
                add(fd, true, fd)
            }
        }

        //suspects, 含檔案項而不只一項者
        let suspects = Array.from(groups.values()).filter((group) => group.length > 1 && group.some((v) => !v.isFolder))
        if (suspects.length === 0) {
            return
        }

        //put, 由磁碟判定
        let put = createPlacer(fdOut)
        for (let group of suspects) {
            let places = group.filter((v) => !v.isFolder).map((v) => v.place)
            if (new Set(places).size < places.length) {
                throw MSG_ENTRY_SAME
            }
            for (let { place, isFolder } of group) {
                put(place, isFolder, '')
            }
        }
        fs.rmSync(fdOut, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    }


    /**
     * 壓縮檔案
     *
     * 壓縮檔內項目名為來源檔名。壓縮格式依目標副檔名決定(例如.7z、.zip)。目標檔名不含'.'時補'.7z'；其餘於Windows去除檔名尾端之'.'與空白；實際產出之位置亦須通過目標之檢查，並於結果之fpTar給出。壓縮檔先產於目標同層之暫存位置，成功後才取代既有目標檔案(覆寫，不追加至既有壓縮檔)，操作失敗時不變動既有目標，目標不得為根目錄、目前工作目錄或其上層、來源本身或來源之上層(否則reject; 位置以實體路徑與檔案識別判定，目標或來源以連結等別名寫法給定，或兩者為同一檔案之硬連結時亦同)，目標須為檔案或不存在(目標為既有資料夾或連結[含指向資料夾者]時reject且不變動)，目標所在資料夾不存在時會自動建立，操作失敗時移除本次建立而仍為空者。目標被其他行程占用而無法取代時有限重試，仍失敗則reject訊息為'failed to replace fpTar'之Error(系統有提供錯誤碼時帶於code)；建立資料夾、寫出等檔案操作失敗時訊息亦同，不含路徑。實際產出之位置含Windows其他程式開不了之名稱(任一段尾端為'.'或空白，或為無副檔名之保留裝置名)時，於產出前以同一訊息reject。讀不到目標目前之狀態，或讀不到目標、來源或工作目錄之實體路徑(權限、占用等，非不存在)時不變動目標，reject訊息為'can not read the state of fpTar'之Error(系統有提供錯誤碼時帶於code)。目標路徑過長(含任一段逾255個字元)時亦同，code為ENAMETOOLONG。失敗而暫存或既有目標之備份清不掉時，Error帶leftovers(殘留項目之絕對路徑陣列，沒有殘留時不帶此鍵)；7z執行失敗之reject為字串，不帶此鍵。
     *
     * @memberof m7z
     * @param {String} fpSrc 輸入壓縮來源檔案位置字串
     * @param {String} fpTar 輸入壓縮目標檔案位置字串
     * @param {Object} [opt={}] 輸入設定物件，須為一般物件，給了而非一般物件(陣列、字串、數字等)時reject固定字串'invalid opt: must be a readable object'，預設{}
     * @param {Integer} [opt.level=1] 輸入壓縮程度整數(數字字串亦可)，範圍為0至9，0為不壓縮而9為最高壓縮，未給(undefined、null)取預設，範圍外或非整數時reject固定字串'invalid opt.level: must be an integer from 0 to 9'且不變動既有目標，預設1為最快速壓縮
     * @param {String} [opt.pw=''] 輸入壓縮密碼字串，須為字串，未給(undefined、null)取''(不加密)，給了而非字串(數字、布林、物件等)時reject固定字串'invalid opt.pw: must be a string'且不變動既有目標，預設''
     * @returns {Promise} 回傳Promise，resolve為物件{state,msg7z,fpTar}，state為完成資訊(其中之路徑為輸入之fpTar)，msg7z為7z之輸出訊息(其中壓縮檔路徑為產出時之暫存位置)，fpTar為實際產出之壓縮檔之絕對路徑(可能與輸入不同，見上述檔名之說明)，reject為失敗資訊
     */
    async function zipFile(fpSrc, fpTar, opt = {}) {

        //check fpSrc
        if (!fsExists(fpSrc)) {
            return Promise.reject('invalid path of source file')
        }
        if (!fsIsFile(fpSrc)) {
            return Promise.reject('path of source is not file')
        }
        fpSrc = getAbsSrc(fpSrc)

        //opt, 給了而無效即reject固定字串(先於任何副作用)
        let o = readOpt('w-zip m7z.zipFile', opt, { level: 1, asArg: true })
        if (o.error !== '') {
            return Promise.reject(o.error)
        }

        return zip(fpSrc, fpTar, o)
    }


    /**
     * 壓縮資料夾
     *
     * 壓縮檔內以來源資料夾名稱為根目錄，含全部子資料夾與檔案，空資料夾亦保留，目標位於來源資料夾內時不含目標本身與本次建立之目標上層資料夾，亦不含本套件使用中之暫存資料夾(名稱含'.wzip-tmp-'，且建立者之行程仍在執行或10分鐘內有變動；7z起動後才建立者除外)。指向檔案之連結由7z依其預設處理；任一層含指向資料夾之連結(junction、符號連結)或懸空連結時整批拒絕，reject固定字串'invalid fpSrc: must not contain a link to a folder or a broken link'且不變動既有目標；任一層含檔案、資料夾與連結以外之項目(FIFO、socket、裝置)時亦整批拒絕，reject固定字串'invalid fpSrc: must not contain an item other than files and folders'且不變動既有目標；讀不到來源資料夾或其子資料夾(權限、占用等)時不變動既有目標，reject訊息為'can not read the state of fpSrc'之Error(系統有提供錯誤碼時帶於code)(皆與mZip.zipFolder同一判定)。壓縮格式依目標副檔名決定(例如.7z、.zip)。目標檔名不含'.'時補'.7z'；其餘於Windows去除檔名尾端之'.'與空白；實際產出之位置亦須通過目標之檢查，並於結果之fpTar給出。壓縮檔先產於目標同層之暫存位置，成功後才取代既有目標檔案(覆寫，不追加至既有壓縮檔)，操作失敗時不變動既有目標，目標不得為根目錄、目前工作目錄或其上層、來源本身或來源之上層(否則reject; 位置以實體路徑與檔案識別判定，目標或來源以連結等別名寫法給定，或兩者為同一檔案之硬連結時亦同)，目標須為檔案或不存在(目標為既有資料夾或連結[含指向資料夾者]時reject且不變動)，目標所在資料夾不存在時會自動建立，操作失敗時移除本次建立而仍為空者。目標被其他行程占用而無法取代時有限重試，仍失敗則reject訊息為'failed to replace fpTar'之Error(系統有提供錯誤碼時帶於code)；建立資料夾、寫出等檔案操作失敗時訊息亦同，不含路徑。實際產出之位置含Windows其他程式開不了之名稱(任一段尾端為'.'或空白，或為無副檔名之保留裝置名)時，於產出前以同一訊息reject。讀不到目標目前之狀態，或讀不到目標、來源或工作目錄之實體路徑(權限、占用等，非不存在)時不變動目標，reject訊息為'can not read the state of fpTar'之Error(系統有提供錯誤碼時帶於code)。目標路徑過長(含任一段逾255個字元)時亦同，code為ENAMETOOLONG。失敗而暫存或既有目標之備份清不掉時，Error帶leftovers(殘留項目之絕對路徑陣列，沒有殘留時不帶此鍵)；7z執行失敗之reject為字串，不帶此鍵。
     *
     * @memberof m7z
     * @param {String} fpSrc 輸入壓縮來源資料夾位置字串
     * @param {String} fpTar 輸入壓縮目標檔案位置字串
     * @param {Object} [opt={}] 輸入設定物件，須為一般物件，給了而非一般物件(陣列、字串、數字等)時reject固定字串'invalid opt: must be a readable object'，預設{}
     * @param {Integer} [opt.level=1] 輸入壓縮程度整數(數字字串亦可)，範圍為0至9，0為不壓縮而9為最高壓縮，未給(undefined、null)取預設，範圍外或非整數時reject固定字串'invalid opt.level: must be an integer from 0 to 9'且不變動既有目標，預設1為最快速壓縮
     * @param {String} [opt.pw=''] 輸入壓縮密碼字串，須為字串，未給(undefined、null)取''(不加密)，給了而非字串(數字、布林、物件等)時reject固定字串'invalid opt.pw: must be a string'且不變動既有目標，預設''
     * @returns {Promise} 回傳Promise，resolve為物件{state,msg7z,fpTar}，state為完成資訊(其中之路徑為輸入之fpTar)，msg7z為7z之輸出訊息(其中壓縮檔路徑為產出時之暫存位置)，fpTar為實際產出之壓縮檔之絕對路徑(可能與輸入不同，見上述檔名之說明)，reject為失敗資訊
     */
    async function zipFolder(fpSrc, fpTar, opt = {}) {

        //check
        if (!fsExists(fpSrc)) {
            return Promise.reject('invalid path of source file')
        }
        if (!fsIsFolder(fpSrc)) {
            return Promise.reject('path of source is not folder')
        }
        fpSrc = getAbsSrc(fpSrc)

        //opt, 給了而無效即reject固定字串(先於任何副作用)
        let o = readOpt('w-zip m7z.zipFolder', opt, { level: 1, asArg: true })
        if (o.error !== '') {
            return Promise.reject(o.error)
        }

        return zip(fpSrc, fpTar, o, () => readSrc(fpSrc))
    }


    /**
     * 解壓縮檔案至資料夾
     *
     * 先解壓至目標同層之暫存資料夾，成功後才整個取代既有目標資料夾(資料夾內原有檔案不保留)，操作失敗時不變動既有目標，目標不得為根目錄、目前工作目錄或其上層、來源本身或來源之上層(否則reject; 位置以實體路徑與檔案識別判定，目標或來源以連結等別名寫法給定，或兩者為同一檔案之硬連結時亦同)，目標須為資料夾或不存在(目標為既有檔案或連結時reject且不變動)，目標所在資料夾不存在時會自動建立，操作失敗時移除本次建立而仍為空者，壓縮檔無任何項目時亦建立目標資料夾。目標資料夾被占用而無法取代時有限重試，仍失敗則reject(訊息為'failed to replace fpTar')；建立資料夾等檔案操作失敗時亦同，不含路徑。目標路徑含Windows其他程式開不了之名稱(任一段尾端為'.'或空白，或為無副檔名之保留裝置名)時，於產出前以同一訊息reject。讀不到目標目前之狀態，或讀不到目標、來源或工作目錄之實體路徑(權限、占用等，非不存在)時不變動目標而reject(訊息含'can not read the state of fpTar')，目標路徑過長(含任一段逾255個字元)時亦同。上述兩種訊息以Error物件給出，系統有提供錯誤碼時帶於code，暫存或備份清不掉時其絕對路徑陣列帶於leftovers；參數無效與7z本身之失敗為字串。以非互動方式執行7z：加密檔未給密碼或密碼錯誤時reject，名稱完全相同之項目以最後一筆為準；名稱不同而於磁碟上為同一位置(例如Windows下只差大小寫)之兩個檔案項目，或同一位置既有檔案項目又有資料夾項目(含他項之上層)時，reject固定字串'invalid fpSrc: must not contain different entries for the same location'且不變動既有目標(含7z改寫不可用之檔名後才相同者)，由解壓前先以7z列出項目判定；任一項目之名稱含控制字元(U+0001至U+001F)時，reject固定字串'invalid fpSrc: must not contain an entry whose name has a control character'且不變動既有目標。項目路徑含'..'者由7z去除後解壓於目標資料夾內。
     *
     * @memberof m7z
     * @param {String} fpSrc 輸入解壓縮來源檔案位置字串
     * @param {String} fpTar 輸入解壓縮目標資料夾位置字串
     * @param {Object} [opt={}] 輸入設定物件，須為一般物件，給了而非一般物件(陣列、字串、數字等)時reject固定字串'invalid opt: must be a readable object'，預設{}
     * @param {String} [opt.pw=''] 輸入解壓縮密碼字串，須為字串，未給(undefined、null)取''(未給密碼)，給了而非字串(數字、布林、物件等)時reject固定字串'invalid opt.pw: must be a string'且不變動既有目標，預設''
     * @returns {Promise} 回傳Promise，resolve為物件{state,msg7z}，state為完成資訊，msg7z為7z之輸出訊息，reject為失敗資訊
     */
    async function unzip(fpSrc, fpTar, opt = {}) {

        //check
        if (!fsExists(fpSrc)) {
            return Promise.reject('invalid path of source file')
        }
        if (!fsIsFile(fpSrc)) {
            return Promise.reject('path of source is not file')
        }
        fpSrc = getAbsSrc(fpSrc)

        //opt, 給了而無效即reject固定字串(先於任何副作用)
        let o = readOpt('w-zip m7z.unzip', opt, { asArg: true })
        if (o.error !== '') {
            return Promise.reject(o.error)
        }
        let { pw } = o

        //replaceTarget, 於目標同層暫存資料夾解壓, 成功後才取代目標, 失敗時不變動既有目標; 失敗值原樣交回: 檔案操作之失敗為Error(帶code與leftovers), 固定訊息與7z之失敗為字串
        let { result } = await replaceTarget(fpTar, fpSrc, async (fdOut) => {

            //chkEntries
            await chkEntries(fpSrc, pw, fdOut)

            //mkdir, 壓縮檔無任何項目時仍有目標資料夾
            fs.mkdirSync(fdOut, { recursive: true })

            let { args, cwd } = getUnzipArgs(path.resolve(fpSrc), fdOut, pw)
            return execProcess(prog, args, { cwd })
        }, 'folder')

        return {
            state: 'finish: ' + getFileName(fpTar), //7z順利結束不代表就是順利完成加解壓縮
            msg7z: result,
        }
    }


    /**
     * 只看寫法檢查目標，不讀寫檔案系統
     *
     * 供執行一批步驟之前先擋下必定失敗之目標。有誤時回傳之訊息與zipFile、zipFolder、unzip對同一目標reject之訊息相同(後者以Error給出者，為其message)；壓縮時以補名後之實際產出位置一併檢查。回傳空字串只代表寫法上查不出錯誤，既有項目之種類、經連結等別名才成立之位置，仍於執行時判定。
     *
     * @memberof m7z
     * @param {String} func 輸入將執行之函數名稱字串，可選'zipFile'、'zipFolder'、'unzip'
     * @param {String|null} fpSrc 輸入來源檔案或資料夾位置字串，不須已存在，給null時不檢查目標是否為來源本身或其上層
     * @param {String} fpTar 輸入目標位置字串
     * @returns {String} 回傳錯誤訊息字串，查不出錯誤時回傳空字串。func無效者為'invalid func: must be \'zipFile\', \'zipFolder\' or \'unzip\''，fpSrc無效者為'invalid fpSrc: must be a non-empty string or null'，fpTar非有效路徑字串者為'invalid fpTar'，目標為根目錄、目前工作目錄或其上層、來源本身或來源之上層者為'unsafe fpTar'，實際產出之位置含Windows其他程式開不了之名稱者為'failed to replace fpTar'
     */
    function checkTarget(func, fpSrc, fpTar) {
        return checkTargetForm(func, fpSrc, fpTar, getLanding)
    }


    return {
        setProg,
        zipFile,
        zipFolder,
        unzip,
        checkTarget,
    }
}


export default m7z()
