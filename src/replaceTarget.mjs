import fs from 'fs'
import os from 'os'
import path from 'path'
import isPathInside from 'wsemi/src/isPathInside.mjs'
import chkPath from 'wsemi/src/chkPath.mjs'
import chkFsResult from 'wsemi/src/chkFsResult.mjs'
import fsExists from 'wsemi/src/fsExists.mjs'
import fsIsFile from 'wsemi/src/fsIsFile.mjs'
import fsIsFolder from 'wsemi/src/fsIsFolder.mjs'
import fsDeleteFileSafe from 'wsemi/src/fsDeleteFileSafe.mjs'
import fsDeleteFolderSafe from 'wsemi/src/fsDeleteFolderSafe.mjs'


//removeQuiet, 刪除檔案或資料夾(wsemi之fsDeleteFileSafe、fsDeleteFolderSafe: 占用類錯誤有上限重試, 不跟進連結, 受保護路徑不刪), 以chkFsResult檢查結果; 失敗時回傳false而不拋錯(清理失敗不得使已完成之取代變為失敗, 亦不得蓋過原始錯誤)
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
function genName(fp, tag) {
    let rand = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    return path.join(path.dirname(fp), `${path.basename(fp)}.wzip-${tag}-${rand}`)
}


//getKind, 以wsemi之fsExists(lstat, 不跟進連結)、fsIsFile、fsIsFolder判定路徑之種類: 'none'(不存在)、'file'(一般檔案)、'folder'(實體資料夾)、'other'(連結[含指向資料夾或檔案者與懸空者]、特殊項目)
function getKind(fp) {
    if (!fsExists(fp)) {
        return 'none'
    }
    if (fsIsFile(fp)) {
        return 'file'
    }
    if (fsIsFolder(fp)) {
        return 'folder'
    }
    return 'other'
}


//getKindError, 檢查目標之種類須與產物之種類相同(kind為'file'或'folder'), 或目標不存在; 有誤回傳錯誤訊息字串, 無誤回傳空字串
//取代目標時會移除其原有內容, 故目標為不同種類之項目(壓縮目標為資料夾、解壓目標為檔案)或連結時一律拒絕, 先於任何刪除、改名與寫出
function getKindError(fp, kind) {
    let k = getKind(fp)
    if (k === 'none' || k === kind) {
        return ''
    }
    return `invalid fpTar: must be a ${kind} or not exist`
}


//commit, 以產物取代目標: 既有目標先改名備份, 產物改名為目標, 改名失敗則還原備份; 成功後刪除備份(依產物種類isFolder以fsDeleteFolderSafe或fsDeleteFileSafe)
function commit(fpProduct, fpFinal, isFolder) {

    //backup
    let fpOld = null
    if (fsExists(fpFinal)) {
        fpOld = genName(fpFinal, 'old')
        fs.renameSync(fpFinal, fpOld)
    }

    //rename
    try {
        fs.renameSync(fpProduct, fpFinal)
    }
    catch (err) {
        if (fpOld !== null) {
            fs.renameSync(fpOld, fpFinal)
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


//realPathOf, 路徑之實體路徑(解析其中之符號連結、junction、8.3短名、subst磁碟與本機管理共用): 自路徑本身起向上找最近之既存者取fs.realpathSync.native, 再接回不存在之尾段; 取不到(含磁碟根亦不可讀)時回傳其絕對路徑(後備, 判定退回字面路徑)
//判定「位於其內」須以實體路徑為準: 祖先為連結時, 不同寫法之路徑指向同一實體位置, 字面判定會被別名繞過(例: link為指向real之連結, 以link/src為目標解壓real/src/a.zip, 字面上來源不在目標內而實體上在其內)
function realPathOf(p) {
    let abs = path.resolve(p)
    let rest = []
    let cur = abs
    let out = abs
    for (;;) {
        try {
            let real = fs.realpathSync.native(cur)
            out = rest.length === 0 ? real : path.join(real, ...rest.reverse())
            break
        }
        catch (err) {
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


//getTargetError, 檢查目標, 有誤回傳錯誤訊息字串, 無誤回傳空字串
//取代目標時會移除其原有內容, 故目標須為非空字串且不含NUL字元(chkPath), 不得為根目錄、目前工作目錄或其上層、來源本身或來源之上層(否則來源會隨之被移除); 位置判定於字面路徑與實體路徑(realPathOf)各做一次, 任一成立即為unsafe(別名不得繞過)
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
    return ''
}


//replaceTarget, 於目標同層之暫存資料夾產出結果, 成功後才以結果取代目標, 失敗時刪除暫存而不變動既有目標
//fun(fpOut)須於fpOut產出結果(壓縮檔或解壓資料夾), fpOut與目標同名(7z依副檔名決定格式)
//kind為產物之種類: 'file'(壓縮檔, 目標為既有資料夾或連結時reject)或'folder'(解壓資料夾, 目標為既有檔案或連結時reject, 為既有資料夾時整個取代)
async function replaceTarget(fpTar, fpSrc, fun, kind) {

    //check kind, 程式誤用
    if (kind !== 'file' && kind !== 'folder') {
        return Promise.reject('invalid kind')
    }

    //check, 目標之路徑、位置與種類(先於建立資料夾、刪除、改名與寫出)
    let errTar = getTargetError(fpTar, fpSrc)
    if (errTar !== '') {
        return Promise.reject(errTar)
    }
    fpTar = path.resolve(fpTar)
    let errKind = getKindError(fpTar, kind)
    if (errKind !== '') {
        return Promise.reject(errKind)
    }

    //mkdir, 目標上層資料夾不存在時建立
    fs.mkdirSync(path.dirname(fpTar), { recursive: true })

    //fdTemp
    let fdTemp = genName(fpTar, 'tmp')
    fs.mkdirSync(fdTemp)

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
        commit(path.join(fdTemp, items[0]), fpFinal, kind === 'folder')

        return r
    }
    finally {
        removeQuiet(fdTemp, true)
    }
}


export { getTargetError, isSameOrInside, inFrame, realPathOf, uncLocalToDrive }
export default replaceTarget
