import fs from 'fs'
import path from 'path'
import execProcess from 'wsemi/src/execProcess.mjs'
import fsExists from 'wsemi/src/fsExists.mjs'
import fsIsFile from 'wsemi/src/fsIsFile.mjs'
import fsIsFolder from 'wsemi/src/fsIsFolder.mjs'
import getFileName from 'wsemi/src/getFileName.mjs'
import readOpt from './readOpt.mjs'
import replaceTarget, { isSameOrInside, inFrame } from './replaceTarget.mjs'
import getSrcLinkError from './chkSrcLinks.mjs'


/**
 * 7z處理
 *
 * @class
 * @returns {Object} 回傳壓縮物件，可使用函數setProg、zipFile、zipFolder、unzip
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
     * 7-Zip未安裝於預設位置(例如另裝於其他磁碟或使用可攜版7za.exe)，或非Windows系統時，須先以此指定7z執行檔。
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

        //save
        prog = path7zexe

        return {
            success: 'done: ' + path7zexe,
        }
    }


    async function zip(fpSrc, fpTar, level = 1, pw = '', excludes = []) { //7z的-mx1為最快速壓縮(mx0為不壓縮)
        let arg = [
            'a',
            fpTar,
            path.resolve(fpSrc), //來源給解析後之絕對路徑, 使壓縮檔內以來源名稱起始且排除樣式對得上(給相對路徑時7z依其寫法存入整段路徑或只存內容)
            `-mx${level}`,
            '-y', //非互動執行, 7z之詢問一律回答是, 避免等待輸入而永不結束
            '-sccUTF-8', //7z訊息以UTF-8輸出, 7z預設用系統字碼頁(例如CP950)致路徑亂碼, 且其無法表示之字元(简体、emoji)會被換成'_'
            ...excludes,
        ]
        if (pw !== '') {
            arg.push(`-p${pw}`)
        }
        let r = await execProcess(prog, arg)
        return r
    }


    //getLanding, 7z實際產出之壓縮檔位置(即取代目標之落點): 目標檔名不含'.'時7z自動補'.7z'(2026-12-06以7-Zip 26.01實測: out→out.7z、'noext '→'noext .7z'; out.、.out、a.b、a.7z、a.zip、v1.2皆不補), 其餘為目標本身; Windows下檔名尾端之'.'與空白由系統去除(out.→out)
    function getLanding(fpTarAbs) {
        let base = path.basename(fpTarAbs)
        if (!base.includes('.')) {
            base += '.7z'
        }
        else if (process.platform === 'win32') {
            base = base.replace(/[. ]+$/, '')
        }
        return path.join(path.dirname(fpTarAbs), base)
    }


    //getExcludes, 目標位於來源資料夾內時, 以7z之排除參數排除暫存資料夾與既有目標(與先刪除目標再壓縮之結果相同); 既有目標為補名後之實際落點(getLanding), 且以實體路徑判定其是否位於來源內(目標或來源以連結等別名寫法給定時亦同), 排除樣式以來源之字面寫法表達(inFrame)
    function getExcludes(fpSrc, fpTar, fpOut) {
        let fdSrc = path.resolve(fpSrc)
        let landing = inFrame(getLanding(path.resolve(fpTar)), fdSrc)
        if (!isSameOrInside(landing, fdSrc)) {
            return []
        }
        return [
            `-xr!${path.basename(path.dirname(fpOut))}`, //暫存資料夾名稱含亂數, 遞迴排除不會誤排他檔
            `-x!${path.relative(path.dirname(fdSrc), landing)}`, //既有目標(實際落點), 以壓縮檔內路徑排除
        ]
    }


    /**
     * 壓縮檔案
     *
     * 壓縮檔內項目名為來源檔名。壓縮格式依目標副檔名決定(例如.7z、.zip，無副檔名時7z自動補'.7z'，實際產出之檔名亦須通過目標之檢查)。壓縮檔先產於目標同層之暫存位置，成功後才取代既有目標檔案(覆寫，不追加至既有壓縮檔)，操作失敗時不變動既有目標，目標不得為根目錄、目前工作目錄或其上層、來源本身或來源之上層(否則reject; 位置以實體路徑判定，目標或來源以連結等別名寫法給定時亦同)，目標須為檔案或不存在(目標為既有資料夾或連結[含指向資料夾者]時reject且不變動)，目標所在資料夾不存在時會自動建立。目標被其他行程占用而無法取代時有限重試，仍失敗則reject訊息為'failed to replace fpTar'之Error(code為原生錯誤碼)。
     *
     * @memberof m7z
     * @param {String} fpSrc 輸入壓縮來源檔案位置字串
     * @param {String} fpTar 輸入壓縮目標檔案位置字串
     * @param {Object} [opt={}] 輸入設定物件，須為一般物件，給了而非一般物件(陣列、字串、數字等)時reject固定字串'invalid opt: must be a readable object'，預設{}
     * @param {Integer} [opt.level=1] 輸入壓縮程度整數(數字字串亦可)，範圍為0至9，0為不壓縮而9為最高壓縮，未給(undefined、null)取預設，範圍外或非整數時reject固定字串'invalid opt.level: must be an integer from 0 to 9'且不變動既有目標，預設1為最快速壓縮
     * @param {String} [opt.pw=''] 輸入壓縮密碼字串，須為字串，未給(undefined、null)取''(不加密)，給了而非字串(數字、布林、物件等)時reject固定字串'invalid opt.pw: must be a string'且不變動既有目標，預設''
     * @returns {Promise} 回傳Promise，resolve為物件{state,msg7z}，state為完成資訊，msg7z為7z之輸出訊息(其中壓縮檔路徑為產出時之暫存位置)，reject為失敗資訊
     */
    async function zipFile(fpSrc, fpTar, opt = {}) {

        //check fpSrc
        if (!fsExists(fpSrc)) {
            return Promise.reject('invalid path of source file')
        }
        if (!fsIsFile(fpSrc)) {
            return Promise.reject('path of source is not file')
        }

        //opt, 給了而無效即reject固定字串(先於任何副作用)
        let o = readOpt('w-zip m7z.zipFile', opt, { level: 1 })
        if (o.error !== '') {
            return Promise.reject(o.error)
        }
        let { level, pw } = o

        //r, 於目標同層暫存產出, 成功後才取代目標, 失敗時不變動既有目標
        let error = null
        let r = await replaceTarget(fpTar, fpSrc, (fpOut) => zip(fpSrc, fpOut, level, pw), 'file')
            .catch((err) => {
                error = err
            })

        //check
        if (error) {
            return Promise.reject(error)
        }

        return {
            state: 'finish: ' + fpTar, //7z順利結束不代表就是順利完成加解壓縮
            msg7z: r,
        }
    }


    /**
     * 壓縮資料夾
     *
     * 壓縮檔內以來源資料夾名稱為根目錄，含全部子資料夾與檔案，空資料夾亦保留，目標位於來源資料夾內時不含目標本身。指向檔案之連結由7z依其預設處理；任一層含指向資料夾之連結(junction、符號連結)或懸空連結時整批拒絕，reject固定字串'invalid fpSrc: must not contain a link to a folder or a broken link'且不變動既有目標(與mZip.zipFolder同一判定)。壓縮格式依目標副檔名決定(例如.7z、.zip，無副檔名時7z自動補'.7z'，實際產出之檔名亦須通過目標之檢查)。壓縮檔先產於目標同層之暫存位置，成功後才取代既有目標檔案(覆寫，不追加至既有壓縮檔)，操作失敗時不變動既有目標，目標不得為根目錄、目前工作目錄或其上層、來源本身或來源之上層(否則reject; 位置以實體路徑判定，目標或來源以連結等別名寫法給定時亦同)，目標須為檔案或不存在(目標為既有資料夾或連結[含指向資料夾者]時reject且不變動)，目標所在資料夾不存在時會自動建立。目標被其他行程占用而無法取代時有限重試，仍失敗則reject訊息為'failed to replace fpTar'之Error(code為原生錯誤碼)。
     *
     * @memberof m7z
     * @param {String} fpSrc 輸入壓縮來源資料夾位置字串
     * @param {String} fpTar 輸入壓縮目標檔案位置字串
     * @param {Object} [opt={}] 輸入設定物件，須為一般物件，給了而非一般物件(陣列、字串、數字等)時reject固定字串'invalid opt: must be a readable object'，預設{}
     * @param {Integer} [opt.level=1] 輸入壓縮程度整數(數字字串亦可)，範圍為0至9，0為不壓縮而9為最高壓縮，未給(undefined、null)取預設，範圍外或非整數時reject固定字串'invalid opt.level: must be an integer from 0 to 9'且不變動既有目標，預設1為最快速壓縮
     * @param {String} [opt.pw=''] 輸入壓縮密碼字串，須為字串，未給(undefined、null)取''(不加密)，給了而非字串(數字、布林、物件等)時reject固定字串'invalid opt.pw: must be a string'且不變動既有目標，預設''
     * @returns {Promise} 回傳Promise，resolve為物件{state,msg7z}，state為完成資訊，msg7z為7z之輸出訊息(其中壓縮檔路徑為產出時之暫存位置)，reject為失敗資訊
     */
    async function zipFolder(fpSrc, fpTar, opt = {}) {

        //check
        if (!fsExists(fpSrc)) {
            return Promise.reject('invalid path of source file')
        }
        if (!fsIsFolder(fpSrc)) {
            return Promise.reject('path of source is not folder')
        }

        //opt, 給了而無效即reject固定字串(先於任何副作用)
        let o = readOpt('w-zip m7z.zipFolder', opt, { level: 1 })
        if (o.error !== '') {
            return Promise.reject(o.error)
        }
        let { level, pw } = o

        //r, 於目標同層暫存產出, 成功後才取代目標, 失敗時不變動既有目標
        let error = null
        let r = await replaceTarget(fpTar, fpSrc, (fpOut) => zip(fpSrc, fpOut, level, pw, getExcludes(fpSrc, fpTar, fpOut)), 'file', () => getSrcLinkError(fpSrc))
            .catch((err) => {
                error = err
            })

        //check
        if (error) {
            return Promise.reject(error)
        }

        return {
            state: 'finish: ' + fpTar, //7z順利結束不代表就是順利完成加解壓縮
            msg7z: r,
        }
    }


    /**
     * 解壓縮檔案至資料夾
     *
     * 先解壓至目標同層之暫存資料夾，成功後才整個取代既有目標資料夾(資料夾內原有檔案不保留)，操作失敗時不變動既有目標，目標不得為根目錄、目前工作目錄或其上層、來源本身或來源之上層(否則reject; 位置以實體路徑判定，目標或來源以連結等別名寫法給定時亦同)，目標須為資料夾或不存在(目標為既有檔案或連結時reject且不變動)，目標所在資料夾不存在時會自動建立，壓縮檔無任何項目時亦建立目標資料夾。目標資料夾被占用而無法取代時有限重試，仍失敗則reject(訊息含'failed to replace fpTar')。以非互動方式執行7z：加密檔未給密碼或密碼錯誤時reject，同名項目以最後一筆為準。項目路徑含'..'者由7z去除後解壓於目標資料夾內。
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

        //opt, 給了而無效即reject固定字串(先於任何副作用)
        let o = readOpt('w-zip m7z.unzip', opt)
        if (o.error !== '') {
            return Promise.reject(o.error)
        }
        let { pw } = o

        //r, 於目標同層暫存資料夾解壓, 成功後才取代目標, 失敗時不變動既有目標
        let error = null
        let r = await replaceTarget(fpTar, fpSrc, (fdOut) => {

            //mkdir, 壓縮檔無任何項目時仍有目標資料夾
            fs.mkdirSync(fdOut, { recursive: true })

            //arg, 非互動執行: -y使同名覆寫等詢問一律回答是(同名以最後一筆為準), -p一律給予(未給密碼時為空密碼, 加密檔即失敗而不等待輸入密碼); -sccUTF-8使7z訊息以UTF-8輸出(同zip); 壓縮檔與輸出位置給解析後之絕對路徑(相對路徑含重複分隔符號時7z找不到檔案, 以'-'起首時被視為開關)
            let arg = [
                'x',
                path.resolve(fpSrc),
                '-o' + path.resolve(fdOut),
                '-y',
                `-p${pw}`,
                '-sccUTF-8',
            ]

            return execProcess(prog, arg)
        }, 'folder')
            .catch((err) => {
                error = err.toString()
            })

        //check
        if (error) {
            return Promise.reject(error)
        }

        return {
            state: 'finish: ' + getFileName(fpTar), //7z順利結束不代表就是順利完成加解壓縮
            msg7z: r,
        }
    }


    return {
        setProg,
        zipFile,
        zipFolder,
        unzip,
    }
}


export default m7z()
