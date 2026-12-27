import fs from 'fs'
import os from 'os'
import path from 'path'
import isPathInside from 'wsemi/src/isPathInside.mjs'
import chkPath from 'wsemi/src/chkPath.mjs'
import chkFsResult from 'wsemi/src/chkFsResult.mjs'
import fsGetEntryKind from 'wsemi/src/fsGetEntryKind.mjs'
import fsIsSameFile from 'wsemi/src/fsIsSameFile.mjs'
import fsIsFolder from 'wsemi/src/fsIsFolder.mjs'
import fsCreateFolder from 'wsemi/src/fsCreateFolder.mjs'
import fsDeleteFileSafe from 'wsemi/src/fsDeleteFileSafe.mjs'
import fsDeleteFolderSafe from 'wsemi/src/fsDeleteFolderSafe.mjs'
import fsRenameFileSafe from 'wsemi/src/fsRenameFileSafe.mjs'
import fsRenameFolderSafe from 'wsemi/src/fsRenameFolderSafe.mjs'
import strleft from 'wsemi/src/strleft.mjs'


//MSG_REPLACE, 以產物取代目標失敗之固定訊息(不帶路徑; 系統錯誤碼可得時帶於Error之code)
let MSG_REPLACE = 'failed to replace fpTar'


//MSG_STATE, 讀不到目標狀態(含位置判定所需之實體路徑)之固定訊息(同上)
let MSG_STATE = 'can not read the state of fpTar'


//activeTemps, 同行程進行中之暫存資料夾(絕對路徑; 六個入口皆由replaceTarget建立並登記, 結束時含失敗移除), 供zipFolder列舉來源時排除(見listTempFrames)
let activeTemps = new Set()


//CODES_UP, realPathOf取不到某層之實體路徑時往上層退之錯誤碼; 其餘錯誤碼(EPERM、EBUSY、EMFILE、ELOOP、ENAMETOOLONG、UNKNOWN等)皆為讀不到
//  ENOENT、ENOTDIR: 該層不存在(磁碟機不存在者退至根仍為ENOENT); 無磁碟機代號之磁碟區, 其內之既存項目亦為ENOENT(換算不出, 見chkLayer)
//  EISDIR: 該層換算不出磁碟機形式之路徑, 再試亦同; 不限於磁碟區之根(檔案系統對其內每一層皆回此碼者為推測, 未實測), 故其上層照舊逐層往上找; Windows 11實測(2026-12-25)為'\\.\C:\'、'\\?\Volume{…}\'、'\\?\C:\'、'\\?\GLOBALROOT\Device\HarddiskVolume1\'等寫法之根, 磁碟區有磁碟機代號者其下之既存項目皆取得到
let CODES_UP = ['ENOENT', 'ENOTDIR', 'EISDIR']


//removeQuiet,刪除檔案或資料夾(wsemi之fsDeleteFileSafe、fsDeleteFolderSafe: 占用類錯誤有上限重試, 不跟進連結, 受保護路徑不刪), 以chkFsResult檢查結果; 失敗時回傳false而不拋錯(清理失敗不得使已完成之取代變為失敗, 亦不得蓋過原始錯誤)
function removeQuiet(p, isFolder) {
    try {
        chkFsResult(isFolder ? fsDeleteFolderSafe(p) : fsDeleteFileSafe(p), 'failed to remove')
        return true
    }
    catch (err) {
        return false
    }
}


//genName, 產生目標同層之暫存或備份名稱(含.wzip-以利辨識)
//目標名稱加後綴超過255個UTF-8位元組者, 目標名稱先取前段(wsemi之strleft以opt.byUtf8Bytes取UTF-8位元組數不超過上限之最長前段, 不切斷碼位; 後綴遠短於255位元組, 上限恆為正), 否則長檔名之目標無法建立暫存; NTFS之名稱上限為255個UTF-16單位、ext4為255位元組, 位元組數不小於單位數故以位元組計; 唯一性由後綴之行程pid、時間與隨機碼提供
function genName(fp, tag) {
    let suffix = `.wzip-${tag}-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    let head = strleft(path.basename(fp), 255 - Buffer.byteLength(suffix), { byUtf8Bytes: true })
    return path.join(path.dirname(fp), `${head}${suffix}`)
}


//getKind, 以wsemi之fsGetEntryKind(單次lstat, 不跟進連結)判定目標路徑之種類: 'none'(不存在)、'file'(一般檔案)、'folder'(實體資料夾)、'other'(連結[含指向資料夾或檔案者與懸空者]、特殊項目); 本檔判定目標存在與否及其種類只經本函數
//讀不到狀態(權限、占用、開檔數過多等)不等於不存在, 以msg拋Error(系統錯誤碼可得時帶於code), 不歸入任何種類; 路徑過長(ENAMETOOLONG)亦同: 目標由呼叫端給定, 拒收不影響其他項
function getKind(fp, msg) {
    let k = chkFsResult(fsGetEntryKind(fp), msg)
    return k === 'link' ? 'other' : k
}


//getKindError, 檢查目標之種類須與產物之種類相同(kind為'file'或'folder'), 或目標不存在; 有誤回傳錯誤訊息字串, 無誤回傳空字串; 讀不到目標之狀態者拋MSG_STATE之Error
//取代目標時會移除其原有內容, 故目標為不同種類之項目(壓縮目標為資料夾、解壓目標為檔案)或連結時一律拒絕, 先於任何刪除、改名與寫出
//Windows對任一段逾255個字元之路徑回ENOENT, 形同不存在而會先建立上層資料夾才失敗, 故由本函數判為路徑過長(ENAMETOOLONG, 同整個路徑過長者); 其他平台由系統回該碼
function getKindError(fp, kind) {
    if (process.platform === 'win32' && fp.split(/[\\/]/).some((v) => v.length > 255)) {
        chkFsResult({ error: { code: 'ENAMETOOLONG' } }, MSG_STATE) //恆拋錯
    }
    let k = getKind(fp, MSG_STATE)
    if (k === 'none' || k === kind) {
        return ''
    }
    return `invalid fpTar: must be a ${kind} or not exist`
}


//isDeviceForm, 路徑是否為裝置命名空間('\\.\…')或'\\?\'後非磁碟機亦非UNC(如'\\?\Volume{…}\…')之形式: wsemi之改名與刪除函數視其為受保護路徑而拒收
function isDeviceForm(p) {
    return /^\\\\(?:\.\\|\?\\(?![A-Za-z]:|UNC\\))/i.test(p)
}


//renameNative, 原生改名, 結果形狀同wsemi之改名函數, 只供isDeviceForm之目標與restoreOldFolder使用
function renameNative(from, to) {
    try {
        fs.renameSync(from, to)
        return { success: 'done' }
    }
    catch (error) {
        return { error }
    }
}


//restoreOldFile, 以硬連結把檔案備份還原為目標, 再刪去備份名; 回傳備份名是否已不存在
//建立硬連結不需先讀目標之狀態, 且目標處已有他項(移開後由他行程放入)者必失敗, 不會蓋掉他項(改名會蓋掉既有檔案, 讀不到狀態時亦看不出已有他項)
//檔案系統不支援硬連結者不改以改名還原, 備份留於目標同層
//備份名之刪除: isDeviceForm之路徑wsemi之刪除函數不收, 改以原生刪除(只移除此一名稱, 內容仍由目標持有)
function restoreOldFile(fpOld, fpFinal) {
    try {
        fs.linkSync(fpOld, fpFinal)
        if (isDeviceForm(fpOld)) {
            fs.unlinkSync(fpOld)
            return true
        }
        return removeQuiet(fpOld, false)
    }
    catch (err) {
        return false
    }
}


//restoreOldFolder, 以改名把資料夾備份還原為目標; 回傳是否已還原
//wsemi之改名函數須先讀得到兩路徑之狀態才改名, 目標移開後狀態一直讀不到者會還原失敗而使目標消失, 故改以原生改名再還原一次(目標處有檔案或非空資料夾者原生改名亦失敗); 目標處確有他項(移開後由他行程放入)者不蓋
function restoreOldFolder(rename, fpOld, fpFinal) {
    if (!rename(fpOld, fpFinal).error) {
        return true
    }
    let { error, success: kind } = fsGetEntryKind(fpFinal)
    if (error || kind === 'none') {
        return !renameNative(fpOld, fpFinal).error
    }
    return false
}


//commit, 以產物取代目標, 改名經wsemi之fsRenameFileSafe、fsRenameFolderSafe(占用類錯誤有上限重試, 不取代連結與受保護路徑), 失敗時拋固定訊息之Error
//目標仍為isDeviceForm(toDriveForm換算不到磁碟機形式, 如磁碟區GUID之根、無磁碟代號之磁碟區)者, 改以原生改名(同改版前), 暫存與備份照舊刪不掉而殘留
//leftovers為陣列, 失敗而備份仍留於目標同層(名稱含.wzip-old-)者加入其路徑, 供replaceTarget附於錯誤
//檔案: 先以覆蓋改名一次取代目標(目標不會有消失之空窗); 失敗者退回「移開再就位」——Windows下目標被他行程以一般方式開著(共用刪除)或具唯讀屬性時覆蓋改名回EPERM, 而移開再就位可成功(2026-12-18實測)
//移開再就位: 既有目標先改名備份, 產物改名為目標, 失敗則還原備份(restoreOldFile、restoreOldFolder), 還原失敗亦不蓋掉就位之原錯誤; 成功後刪除備份(依產物種類isFolder以fsDeleteFolderSafe或fsDeleteFileSafe)
//資料夾不以fsRenameFolderSafe之opt.overwrite取代: 其備份名為「目標.行程pid-時間-隨機碼.tmp」, 不合本套件之殘留名稱(.wzip-old-)
function commit(fpProduct, fpFinal, isFolder, leftovers) {

    let native = isDeviceForm(fpFinal)

    //overwrite
    if (!native && !isFolder && !fsRenameFileSafe(fpProduct, fpFinal, { overwrite: true }).error) {
        return
    }

    let rename = native ? renameNative : (isFolder ? fsRenameFolderSafe : fsRenameFileSafe)
    let move = (from, to) => chkFsResult(rename(from, to), MSG_REPLACE)

    //backup, 讀不到目標之狀態者即失敗(尚未移開或就位), 不當成不存在而略過備份
    let fpOld = null
    if (getKind(fpFinal, MSG_REPLACE) !== 'none') {
        fpOld = genName(fpFinal, 'old')
        move(fpFinal, fpOld)
    }

    //rename
    try {
        move(fpProduct, fpFinal)
    }
    catch (err) {
        if (fpOld !== null && !(isFolder ? restoreOldFolder(rename, fpOld, fpFinal) : restoreOldFile(fpOld, fpFinal))) {
            leftovers.push(fpOld)
        }
        throw err
    }

    //remove backup, 刪除失敗不影響已完成之取代(備份殘留於目標同層, 名稱含.wzip-old-)
    if (fpOld !== null) {
        removeQuiet(fpOld, isFolder)
    }

}


//isSameOrInside, 判斷p是否為fd本身或位於fd之內(Windows下不分大小寫): 皆以wsemi之isPathInside判定(opt.includeSelf為true時同一路徑亦為內)
function isSameOrInside(p, fd) {
    return isPathInside(fd, p, { includeSelf: true })
}


//uncLocalToDrive, Windows之本機管理共用(\\localhost\C$\x、\\127.0.0.1\C$\x、\\<本機名稱>\C$\x)換算為磁碟機形式(C:\x): fs.realpathSync.native不換算SMB回環之路徑(2026-12-06實測: \\localhost\C$\x之結果仍為\\localhost\C$\x), 與C:\x互為別名而位置判定無從比對; 其他共用(自訂共用名、對應至遠端之網路磁碟)無從得知其對應之本機資料夾, 不處理(已知限制)
function uncLocalToDrive(p) {
    if (process.platform !== 'win32') {
        return p
    }
    let m = /^\\\\([^\\]+)\\([A-Za-z])\$(?:\\(.*))?$/.exec(p)
    if (m === null) {
        return p
    }
    let host = m[1].toLowerCase()
    if (host !== 'localhost' && host !== '127.0.0.1' && host !== os.hostname().toLowerCase()) {
        return p
    }
    return `${m[2]}:\\${m[3] === undefined ? '' : m[3]}`
}


//chkLayer, 以lstat確認取不到實體路徑(ENOENT)之層p: 不存在, 或既存而換算不出(無磁碟機代號之磁碟區內之項目、懸空連結)者無誤, 兩者皆可往上層退; 連lstat亦讀不到者無從得知是否存在, 以MSG_STATE拋Error(系統錯誤碼可得時帶於code)
//直接用lstat而不用wsemi之fsGetEntryKind: 後者對無磁碟機代號之磁碟區內之資料夾回error(判定種類須取其實體路徑), 該磁碟區會整個不能使用
function chkLayer(p) {
    try {
        fs.lstatSync(p)
    }
    catch (error) {
        if (!CODES_UP.includes(error.code)) {
            chkFsResult({ error }, MSG_STATE) //恆拋錯
        }
    }
}


//realPathOf, 路徑之實體路徑(解析其中之符號連結、junction、8.3短名、subst磁碟與本機管理共用): 自路徑本身起向上找最近之既存者取fs.realpathSync.native, 再接回不存在之尾段; 退至根仍取不到(磁碟機不存在, 或CODES_UP所列之形式)時回傳其絕對路徑(只剩字面路徑可判)
//某層讀不到(CODES_UP以外之錯誤碼)者不往上層退, 以MSG_STATE拋Error(系統錯誤碼可得時帶於code): 退回字面路徑會看不出別名, 使來源被當成無關之目標而取代
//已遇過換算不出之層(EISDIR)者, 其上層不論何種錯誤碼皆照舊往上層退, 上層取得到者照用:
//  更上層可能為連結、8.3短名或裝置寫法, 停在中途會看不出別名
//  其上層為CODES_UP以外之錯誤碼者, 可能為裝置命名空間之根之上層(不是資料夾, 如'\\?\GLOBALROOT\Device'之EBADF)或真的讀不到, 由錯誤碼分不出; 前者退至根仍取不到而回傳絕對路徑, 後者由更上層換算, 兩者皆不需分辨
//  其上層之ENOENT不再以lstat確認: 該處已非一般資料夾, 確認失敗會被誤當成讀不到
//已知限制: 往上層退時, 既存而取不到之層以字面名稱接回: 該層本身為連結、8.3短名, 或無磁碟機代號之磁碟區以兩種寫法給定同一項目時, 看不出別名
//判定「位於其內」須以實體路徑為準: 祖先為連結時, 不同寫法之路徑指向同一實體位置, 字面判定會被別名繞過(例: link為指向real之連結, 以link/src為目標解壓real/src/a.zip, 字面上來源不在目標內而實體上在其內)
function realPathOf(p) {
    let abs = path.resolve(p)
    let rest = []
    let cur = abs
    let out = abs
    let hasNoForm = false //已遇過換算不出之層(EISDIR)
    for (;;) {
        try {
            let real = fs.realpathSync.native(cur)
            out = rest.length === 0 ? real : path.join(real, ...rest.reverse())
            break
        }
        catch (err) {
            if (!CODES_UP.includes(err.code) && !hasNoForm) {
                chkFsResult({ error: err }, MSG_STATE) //恆拋錯
            }
            if (err.code === 'EISDIR') {
                hasNoForm = true
            }
            if (err.code === 'ENOENT' && !hasNoForm) {
                chkLayer(cur)
            }
            let parent = path.dirname(cur)
            if (parent === cur) {
                break
            }
            rest.push(path.basename(cur))
            cur = parent
        }
    }
    return uncLocalToDrive(out)
}


//inFrame, 以fdRoot之字面寫法表達p: p之實體路徑為fdRoot之實體路徑或位於其內時, 回傳path.join(fdRoot之絕對路徑, 兩實體路徑之相對段); 否則回傳p之絕對路徑
//供「目標位於來源內時排除目標與暫存」之判定使用(列舉項目之路徑以來源之字面寫法為首, 目標與暫存可能以別名寫法給定)
function inFrame(p, fdRoot) {
    let pAbs = path.resolve(p)
    let rootAbs = path.resolve(fdRoot)
    let pReal = realPathOf(pAbs)
    let rootReal = realPathOf(rootAbs)
    if (isSameOrInside(pReal, rootReal)) {
        return path.join(rootAbs, path.relative(rootReal, pReal))
    }
    return pAbs
}


//listTempFrames, 同行程全部進行中之暫存資料夾(六個入口, 含本次), 以fdRoot之字面寫法表達(inFrame), 供zipFolder列舉來源時排除: 目標位於來源資料夾內者其暫存亦位於其內
//只認進行中之集合, 不以名稱樣式認定: 名稱相似者可能為使用者之資料
function listTempFrames(fdRoot) {
    return Array.from(activeTemps).map((fd) => inFrame(fd, fdRoot))
}


//layersOf, 路徑p本身與其各層上層, 供以檔案識別(dev與ino)比對; p以原字串列入: 開檔用的是原字串, posix之'連結/..'由作業系統解析, path.resolve先消去後為另一位置
//各層取自絕對路徑與p之實體路徑兩者, 實體路徑取不到者只取前者(已知限制: 此時實體路徑上高於連結所指處之各層認不出)
function layersOf(p) {
    let ends = [path.resolve(p)]
    try {
        ends.push(fs.realpathSync.native(p))
    }
    catch (err) {}
    let r = new Set()
    for (let cur of ends) {
        while (!r.has(cur)) {
            r.add(cur)
            cur = path.dirname(cur)
        }
    }
    r.add(p)
    return Array.from(r)
}


//isSameOrInsideById, 以檔案識別判斷p是否為fd本身或位於fd之內: p之任一層與fd為同一檔案或資料夾(wsemi之fsIsSameFile, 跟隨連結; 不存在、讀不到或檔案系統不提供ino者為否, 仍由路徑比對判定)
function isSameOrInsideById(p, fd) {
    return layersOf(p).some((v) => fsIsSameFile(v, fd))
}


//getTargetError, 檢查目標, 有誤回傳錯誤訊息字串, 無誤回傳空字串; 目標、來源或工作目錄之實體路徑讀不到者拋MSG_STATE之Error(見realPathOf)
//取代目標時會移除其原有內容, 故目標須為非空字串且不含NUL字元(chkPath), 不得為根目錄、目前工作目錄或其上層、來源本身或來源之上層(否則來源會隨之被移除); 位置判定於字面路徑與實體路徑(realPathOf)各做一次, 任一成立即為unsafe(別名不得繞過)
//路徑比對認不出之別名(實體路徑換算不出者, posix來源之'連結/..'等)另以檔案識別判定(isSameOrInsideById); 目標尚不存在者沒有識別, 仍靠路徑比對
//目標位於來源資料夾內為合法用法, 惟排除目標與暫存以路徑比對為之(inFrame), 識別認得出而路徑比對認不出者排除不了, 亦為unsafe
//來源與目標為同一檔之兩個硬連結者識別相同, 視為來源本身
function getTargetError(fpTar, fpSrc) {
    if (chkPath(fpTar, 'fpTar') !== '') {
        return 'invalid fpTar'
    }
    let fpTarAbs = path.resolve(fpTar)
    let fpSrcAbs = path.resolve(fpSrc)
    let cwd = process.cwd()
    let frames = [[fpTarAbs, fpSrcAbs, cwd], [realPathOf(fpTarAbs), realPathOf(fpSrcAbs), realPathOf(cwd)]]
    for (let [t, s, c] of frames) {
        if (path.parse(t).root === t) {
            return 'unsafe fpTar'
        }
        if (isSameOrInside(c, t)) {
            return 'unsafe fpTar'
        }
        if (isSameOrInside(s, t)) {
            return 'unsafe fpTar'
        }
    }
    if ([cwd, fpSrc].some((p) => isSameOrInsideById(p, fpTarAbs))) {
        return 'unsafe fpTar'
    }
    if (isSameOrInsideById(fpTarAbs, fpSrc) && !isSameOrInside(inFrame(fpTarAbs, fpSrcAbs), fpSrcAbs)) {
        return 'unsafe fpTar'
    }
    return ''
}


//toDriveForm, '\\?\Volume{…}\…'與'\\.\…'(裝置命名空間)形式之路徑換算為磁碟機形式(上層資料夾之實體路徑接檔名): wsemi之改名與刪除函數視該二形式為受保護路徑而拒收, 原以該二形式寫出亦因暫存資料夾刪不掉而殘留(2026-12-18實測); 換算不到者原樣
function toDriveForm(p) {
    if (!/^\\\\(?:\?\\Volume\{|\.\\)/i.test(p)) {
        return p
    }
    return path.join(realPathOf(path.dirname(p)), path.basename(p))
}


//addLeftovers, 失敗而有清不掉之暫存或備份時, 將其路徑陣列附於錯誤之leftovers, 回傳原錯誤; 沒有殘留者不加此鍵, 錯誤為字串或不可擴充者照原值
function addLeftovers(err, leftovers) {
    if (leftovers.length > 0 && Object.isExtensible(err)) {
        err.leftovers = leftovers
    }
    return err
}


//replaceTarget, 於目標同層之暫存資料夾產出結果, 成功後才以結果取代目標, 失敗時刪除暫存而不變動既有目標; 失敗而暫存或備份清不掉者, 錯誤帶leftovers(見addLeftovers)
//fun(fpOut)須於fpOut產出結果(壓縮檔或解壓資料夾), fpOut與目標同名(7z依副檔名決定格式)
//kind為產物之種類: 'file'(壓縮檔, 目標為既有資料夾或連結時reject)或'folder'(解壓資料夾, 目標為既有檔案或連結時reject, 為既有資料夾時整個取代)
//chkSrc為選配之來源內容檢查, 回傳非空字串即reject該字串; 於目標檢查之後、建立資料夾與寫出之前執行
async function replaceTarget(fpTar, fpSrc, fun, kind, chkSrc) {

    //check kind, 程式誤用
    if (kind !== 'file' && kind !== 'folder') {
        return Promise.reject('invalid kind')
    }

    //check, 目標之路徑、位置與種類(先於建立資料夾、刪除、改名與寫出)
    let errTar = getTargetError(fpTar, fpSrc)
    if (errTar !== '') {
        return Promise.reject(errTar)
    }
    fpTar = toDriveForm(path.resolve(fpTar))
    let errKind = getKindError(fpTar, kind)
    if (errKind !== '') {
        return Promise.reject(errKind)
    }

    //check, 來源內容
    if (chkSrc) {
        let errSrc = chkSrc()
        if (errSrc !== '') {
            return Promise.reject(errSrc)
        }
    }

    //mkdir, 目標上層資料夾不存在時建立: 經wsemi之fsCreateFolder, 其於Windows拒收其他程式開不了之名稱(尾端為點或空白、無副檔名之保留裝置名), 先於建立與產出, 不留下刪不掉之空資料夾
    //isDeviceForm之目標wsemi視為受保護路徑, 照用原生建立; 已為資料夾者(含指向資料夾之連結, fsCreateFolder不收)不需建立
    let fdUp = path.dirname(fpTar)
    if (isDeviceForm(fpTar)) {
        fs.mkdirSync(fdUp, { recursive: true })
    }
    else if (!fsIsFolder(fdUp, { followLink: true })) {
        chkFsResult(fsCreateFolder(fdUp), MSG_REPLACE)
    }

    //fdTemp
    let fdTemp = genName(fpTar, 'tmp')
    fs.mkdirSync(fdTemp)
    activeTemps.add(fdTemp)

    let leftovers = []
    try {

        //fun
        let r = await fun(path.join(fdTemp, path.basename(fpTar)))

        //product, 取暫存資料夾內唯一之產出, 7z於目標無副檔名時會自行補'.7z', 沿用其命名
        let items = fs.readdirSync(fdTemp)
        if (items.length !== 1) {
            throw new Error(`invalid output count[${items.length}]`)
        }

        //fpFinal, 實際落點(7z補名後與目標不同), 須同樣通過目標之位置與種類檢查(落點可能為來源、來源之上層或既有資料夾), 先於任何刪除與改名
        let fpFinal = path.join(path.dirname(fpTar), items[0])
        errTar = getTargetError(fpFinal, fpSrc)
        if (errTar !== '') {
            throw errTar
        }
        errKind = getKindError(fpFinal, kind)
        if (errKind !== '') {
            throw errKind
        }

        //commit
        commit(path.join(fdTemp, items[0]), fpFinal, kind === 'folder', leftovers)

        //remove temp, 刪除失敗不影響已完成之取代
        removeQuiet(fdTemp, true)

        return r
    }
    catch (err) {
        if (!removeQuiet(fdTemp, true)) {
            leftovers.push(fdTemp)
        }
        throw addLeftovers(err, leftovers)
    }
    finally {
        activeTemps.delete(fdTemp)
    }
}


export { getTargetError, isSameOrInside, inFrame, realPathOf, uncLocalToDrive, listTempFrames }
export default replaceTarget
