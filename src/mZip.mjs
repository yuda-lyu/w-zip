import path from 'path'
import fs from 'fs'
import { Writable } from 'stream'
import { ZipWriter, ZipReader, Reader, Uint8ArrayReader, Uint8ArrayWriter, TextWriter } from '@zip.js/zip.js'
import chkFsResult from 'wsemi/src/chkFsResult.mjs'
import fsExists from 'wsemi/src/fsExists.mjs'
import fsIsFile from 'wsemi/src/fsIsFile.mjs'
import fsIsFolder from 'wsemi/src/fsIsFolder.mjs'
import getFileName from 'wsemi/src/getFileName.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isu8arr from 'wsemi/src/isu8arr.mjs'
import readOpt from './readOpt.mjs'
import replaceTarget, { inFrame } from './replaceTarget.mjs'
import checkTargetForm from './checkTargetForm.mjs'
import readSrc, { MSG_SRC_STATE } from './chkSrcLinks.mjs'
import getNameError, { normalizeFilename, getEntryNameError } from './chkNames.mjs'
import getAbsSrc from './getAbsSrc.mjs'
import createPlacer from './placeEntry.mjs'


//useWebWorkers, 於每次建立zip.js之讀寫元件時給定: 關閉web worker改用主執行緒, 確保nodejs下無殘留worker導致process無法結束; 不以zip.js之configure設定(全域設定, 會與同行程其他使用者互相影響)
let useWebWorkers = false


//rejectSrc, 讀來源檔案失敗(含列舉後已不存在, 或檔名無法以字串表達而開不了者)時拋固定訊息之Error(系統錯誤碼可得時帶於code), 不帶路徑
let rejectSrc = (error) => chkFsResult({ error }, MSG_SRC_STATE)


//readSrcFile, 讀取來源檔案之全部內容
function readSrcFile(fp) {
    try {
        return fs.readFileSync(fp)
    }
    catch (err) {
        return rejectSrc(err) //恆拋錯
    }
}


/**
 * Zip處理
 *
 * @class
 * @returns {Object} 回傳壓縮物件，可使用函數zipFile、zipFolder、unzip、listEntries、readEntry、checkTarget
 * @example
 * import wz from 'w-zip'
 *
 * let fpUnzip = './test/outputZip'
 * let fpUnzipExtract = fpUnzip + '/extract'
 *
 * let fpSrc1 = './test/input/file1(中文).txt'
 * let fpZip1 = fpUnzip + '/test1.zip'
 *
 * let fpSrc2 = './test/input/folder1'
 * let fpZip2 = fpUnzip + '/test2.zip'
 * let fpZip2PW = fpUnzip + '/test2PW.zip'
 * let pw = 'abc'
 *
 * async function test() {
 *
 *     //zipFile
 *     console.log('zipFile before')
 *     console.log('zipFile', await wz.mZip.zipFile(fpSrc1, fpZip1))
 *     console.log('zipFile after')
 *
 *     //zipFolder
 *     console.log('zipFolder before')
 *     console.log('zipFolder', await wz.mZip.zipFolder(fpSrc2, fpZip2))
 *     console.log('zipFolder after')
 *
 *     //zipFolder with password
 *     console.log('zipFolder with password before')
 *     console.log('zipFolder with password', await wz.mZip.zipFolder(fpSrc2, fpZip2PW, { pw }))
 *     console.log('zipFolder with password after')
 *
 *     //unzip
 *     console.log('unzip1 before')
 *     console.log('unzip1', await wz.mZip.unzip(fpZip1, fpUnzipExtract + '/test1'))
 *     console.log('unzip1 after')
 *
 *     //unzip
 *     console.log('unzip2 before')
 *     console.log('unzip2', await wz.mZip.unzip(fpZip2, fpUnzipExtract + '/test2'))
 *     console.log('unzip2 after')
 *
 *     //unzip with password
 *     console.log('unzip2 with password before')
 *     console.log('unzip2 with password', await wz.mZip.unzip(fpZip2PW, fpUnzipExtract + '/test2PW', { pw }))
 *     console.log('unzip2 with password after')
 *
 *     //listEntries
 *     console.log('listEntries before')
 *     console.log('listEntries', (await wz.mZip.listEntries(fpZip2)).map((v) => v.filename))
 *     console.log('listEntries after')
 *
 *     //readEntry
 *     console.log('readEntry before')
 *     console.log('readEntry', JSON.parse(await wz.mZip.readEntry(fpZip1, 'file1(中文).txt')).name)
 *     console.log('readEntry after')
 *
 *     //readEntry with password
 *     console.log('readEntry with password before')
 *     console.log('readEntry with password', (await wz.mZip.readEntry(fpZip2PW, 'folder1/f1-1.xlsx', { type: 'u8', pw })).length)
 *     console.log('readEntry with password after')
 *
 * }
 * test()
 *     .catch((err) => {
 *         console.log(err)
 *     })
 *
 * // zipFile before
 * // zipFile done: test1.zip
 * // zipFile after
 * // zipFolder before
 * // zipFolder done: test2.zip
 * // zipFolder after
 * // zipFolder with password before
 * // zipFolder with password done: test2PW.zip
 * // zipFolder with password after
 * // unzip1 before
 * // unzip1 done: test1
 * // unzip1 after
 * // unzip2 before
 * // unzip2 done: test2
 * // unzip2 after
 * // unzip2 with password before
 * // unzip2 with password done: test2PW
 * // unzip2 with password after
 * // listEntries before
 * // listEntries [
 * //   'folder1/',
 * //   'folder1/f1-1.xlsx',
 * //   'folder1/f1-2.xlsx',
 * //   'folder1/folder2/',
 * //   'folder1/folder2/f2-1.xlsx',
 * //   'folder1/folder2/f2-2.xlsx',
 * //   'folder1/folder2/f2-3(中文).xlsx'
 * // ]
 * // listEntries after
 * // readEntry before
 * // readEntry w-backup
 * // readEntry after
 * // readEntry with password before
 * // readEntry with password 6663
 * // readEntry with password after
 */
function mZip() {


    /**
     * 壓縮檔案
     *
     * 壓縮檔內項目名為來源檔名；非Windows系統之名稱含'\'而於解壓縮時還原不了(以'\'結尾、換成'/'後含'..'段、以'/'或磁碟代號起首、或只剩'.'段)時，reject固定字串'invalid fpSrc: must not contain a name that can not be restored'，不建立任何項目。名稱含Windows檔名不可用之字元(例如':')者照樣壓縮，於非Windows系統可解壓縮還原，於Windows則unzip會整個拒絕。讀不到來源檔案(權限、占用、名稱無法以字串表達等)時reject訊息為'can not read the state of fpSrc'之Error(系統有提供錯誤碼時帶於code)。以串流邊讀邊壓縮並寫出，來源檔案分段讀入而不整檔載入記憶體，記憶體用量不隨來源檔案大小增加(來源檔案於壓縮期間被變更時，壓縮檔內容為分段讀取當下之實際內容而非一致快照；行程被強制終止時，目標同層之暫存位置與其中未完成之壓縮檔不會被清除)。壓縮檔先產於目標同層之暫存位置，成功後才取代既有目標檔案(覆寫)，操作失敗時不變動既有目標，目標不得為根目錄、目前工作目錄或其上層、來源本身或來源之上層(否則reject; 位置以實體路徑與檔案識別判定，目標或來源以連結等別名寫法給定，或兩者為同一檔案之硬連結時亦同)，目標須為檔案或不存在(目標為既有資料夾或連結[含指向資料夾者]時reject且不變動)，目標所在資料夾不存在時會自動建立，操作失敗時移除本次建立而仍為空者。目標被其他行程占用而無法取代時有限重試，仍失敗則reject訊息為'failed to replace fpTar'之Error(系統有提供錯誤碼時帶於code)；建立資料夾、寫出等檔案操作失敗時訊息亦同，不含路徑。目標路徑含Windows其他程式開不了之名稱(任一段尾端為'.'或空白，或為無副檔名之保留裝置名)時，於產出前以同一訊息reject。讀不到目標目前之狀態，或讀不到目標、來源或工作目錄之實體路徑(權限、占用等，非不存在)時不變動目標，reject訊息為'can not read the state of fpTar'之Error(系統有提供錯誤碼時帶於code)。目標路徑過長(含任一段逾255個字元)時亦同，code為ENAMETOOLONG。失敗而暫存或既有目標之備份清不掉時，Error帶leftovers(殘留項目之絕對路徑陣列，沒有殘留時不帶此鍵)。產出之檔名即輸入之目標檔名，不補副檔名。給予密碼時以ZipCrypto加密(相容Windows檔案總管)。
     *
     * @memberof mZip
     * @param {String} fpSrc 輸入壓縮來源檔案位置字串
     * @param {String} fpTar 輸入壓縮目標檔案位置字串
     * @param {Object} [opt={}] 輸入設定物件，須為一般物件，給了而非一般物件(陣列、字串、數字等)時reject固定字串'invalid opt: must be a readable object'，預設{}
     * @param {Integer} [opt.level=9] 輸入壓縮程度整數(數字字串亦可)，範圍為0至9，0為不壓縮而9為最高壓縮，未給(undefined、null)取預設，範圍外或非整數時reject固定字串'invalid opt.level: must be an integer from 0 to 9'且不變動既有目標，預設9
     * @param {String} [opt.pw=''] 輸入壓縮密碼字串，須為字串，未給(undefined、null)取''(不加密)，給了而非字串(數字、布林、物件等)時reject固定字串'invalid opt.pw: must be a string'且不變動既有目標，預設''
     * @returns {Promise} 回傳Promise，resolve為成功資訊，reject為失敗資訊
     */
    async function zipFile(fpSrc, fpTar, opt = {}) {

        //check
        if (!fsExists(fpSrc)) {
            return Promise.reject('invalid path of source file')
        }
        if (!fsIsFile(fpSrc)) {
            return Promise.reject('path of source is not file')
        }
        fpSrc = getAbsSrc(fpSrc)

        //opt, 給了而無效即reject固定字串(先於任何副作用)
        let o = readOpt('w-zip mZip.zipFile', opt, { level: 9 })
        if (o.error !== '') {
            return Promise.reject(o.error)
        }
        let { level, pw } = o

        try {

            //name, 項目名取自解析後來源路徑之末段(Windows下'f.txt/.'、'f.txt/x/..'等寫法亦指向該檔)
            let name = path.basename(path.resolve(fpSrc))

            //replaceTarget, 於目標同層暫存產出, 成功後才取代目標, 失敗時不變動既有目標
            await replaceTarget(fpTar, fpSrc, async (fpOut) => {

                //writeZip, 串流寫出至fpOut
                await writeZip(fpOut, level, pw, async (zipWriter) => {

                    //add
                    await addFile(zipWriter, name, fpSrc)

                })

            }, 'file', { chkSrc: () => getNameError([{ name, isFolder: false }]) })

            return Promise.resolve('done: ' + fpTar)
        }
        catch (err) {
            return Promise.reject(err)
        }
    }


    /**
     * 壓縮資料夾
     *
     * 壓縮檔內以來源資料夾名稱為根目錄(含根目錄項)，名稱取自解析後來源路徑之末段而與來源寫法無關(來源為磁碟或檔案系統根目錄時無根目錄項，內容位於壓縮檔根層)，含全部子資料夾與檔案，空資料夾亦保留(來源為空資料夾時解壓後仍有根資料夾)，目標位於來源資料夾內時不含目標本身與本次建立之目標上層資料夾，亦不含本套件使用中之暫存資料夾(名稱含'.wzip-tmp-'，且建立者之行程仍在執行或10分鐘內有變動)。指向檔案之連結會跟隨並收其內容；任一層含指向資料夾之連結(junction、符號連結)或懸空連結時整批拒絕，reject固定字串'invalid fpSrc: must not contain a link to a folder or a broken link'且不變動既有目標；任一層含檔案、資料夾與連結以外之項目(FIFO、socket、裝置)時亦整批拒絕，reject固定字串'invalid fpSrc: must not contain an item other than files and folders'且不變動既有目標；讀不到來源資料夾、其子資料夾或其內之檔案(權限、占用、名稱無法以字串表達等)時不變動既有目標，reject訊息為'can not read the state of fpSrc'之Error(系統有提供錯誤碼時帶於code)。非Windows系統之名稱含'\'而於解壓縮時還原不了(以'\'結尾、換成'/'後含'..'段、以'/'或磁碟代號起首、或只剩'.'段)時，reject固定字串'invalid fpSrc: must not contain a name that can not be restored'，不建立任何項目。名稱含Windows檔名不可用之字元(例如':')者照樣壓縮，於非Windows系統可解壓縮還原，於Windows則unzip會整個拒絕。兩項目之名稱換成'/'後為同一位置，或檔案與資料夾為同一位置時，reject訊息為'File already exists'之Error。各項目於寫出前列舉一次，其後才放入來源資料夾者不收入。以串流邊讀邊壓縮並寫出，各檔分段讀入而不整檔載入記憶體，記憶體用量不隨來源資料夾總容量增加(僅項目清單與項目資訊隨檔案數增加；來源檔案於壓縮期間被變更時，壓縮檔內容為分段讀取當下之實際內容而非一致快照；行程被強制終止時，目標同層之暫存位置與其中未完成之壓縮檔不會被清除)。壓縮檔先產於目標同層之暫存位置，成功後才取代既有目標檔案(覆寫)，操作失敗時不變動既有目標，目標不得為根目錄、目前工作目錄或其上層、來源本身或來源之上層(否則reject; 位置以實體路徑與檔案識別判定，目標或來源以連結等別名寫法給定，或兩者為同一檔案之硬連結時亦同)，目標須為檔案或不存在(目標為既有資料夾或連結[含指向資料夾者]時reject且不變動)，目標所在資料夾不存在時會自動建立，操作失敗時移除本次建立而仍為空者。目標被其他行程占用而無法取代時有限重試，仍失敗則reject訊息為'failed to replace fpTar'之Error(系統有提供錯誤碼時帶於code)；建立資料夾、寫出等檔案操作失敗時訊息亦同，不含路徑。目標路徑含Windows其他程式開不了之名稱(任一段尾端為'.'或空白，或為無副檔名之保留裝置名)時，於產出前以同一訊息reject。讀不到目標目前之狀態，或讀不到目標、來源或工作目錄之實體路徑(權限、占用等，非不存在)時不變動目標，reject訊息為'can not read the state of fpTar'之Error(系統有提供錯誤碼時帶於code)。目標路徑過長(含任一段逾255個字元)時亦同，code為ENAMETOOLONG。失敗而暫存或既有目標之備份清不掉時，Error帶leftovers(殘留項目之絕對路徑陣列，沒有殘留時不帶此鍵)。產出之檔名即輸入之目標檔名，不補副檔名。給予密碼時以ZipCrypto加密(相容Windows檔案總管)。
     *
     * @memberof mZip
     * @param {String} fpSrc 輸入壓縮來源資料夾位置字串
     * @param {String} fpTar 輸入壓縮目標檔案位置字串
     * @param {Object} [opt={}] 輸入設定物件，須為一般物件，給了而非一般物件(陣列、字串、數字等)時reject固定字串'invalid opt: must be a readable object'，預設{}
     * @param {Integer} [opt.level=9] 輸入壓縮程度整數(數字字串亦可)，範圍為0至9，0為不壓縮而9為最高壓縮，未給(undefined、null)取預設，範圍外或非整數時reject固定字串'invalid opt.level: must be an integer from 0 to 9'且不變動既有目標，預設9
     * @param {String} [opt.pw=''] 輸入壓縮密碼字串，須為字串，未給(undefined、null)取''(不加密)，給了而非字串(數字、布林、物件等)時reject固定字串'invalid opt.pw: must be a string'且不變動既有目標，預設''
     * @returns {Promise} 回傳Promise，resolve為成功資訊，reject為失敗資訊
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
        let o = readOpt('w-zip mZip.zipFolder', opt, { level: 9 })
        if (o.error !== '') {
            return Promise.reject(o.error)
        }
        let { level, pw } = o

        try {

            //bn, 以來源資料夾名稱為zip內根目錄(同archiver.directory(fpSrc, basename)行為), 名稱取自解析後來源路徑之末段, 使'.'、'..'、以'/.'結尾等寫法皆得實際資料夾名而不產生'./'或'../'項目名; 來源為磁碟或檔案系統根目錄時為空字串
            let bn = path.basename(path.resolve(fpSrc))

            //items, 待加入之項目{ name, isFolder, path }, 由chkSrc於寫出前給定
            let items = []

            //chkSrc, 遞迴列舉資料夾下全部檔案與子資料夾並檢查(readSrc, 已排除使用中之暫存資料夾), 目標位於來源資料夾內時排除既有目標(與先刪除目標再壓縮之結果相同), 有誤回傳固定訊息
            //既有目標以來源之字面寫法表達(inFrame)再以同一路徑判定(path.relative為空字串, Windows下不分大小寫): 其實體路徑位於來源之實體路徑內時, 即使以連結等別名寫法給定亦能與列舉項目之路徑比對
            let chkSrc = () => {
                let r = readSrc(fpSrc)
                if (r.error !== '') {
                    return r.error
                }

                //root, 根目錄亦如子資料夾以目錄項保留(同7z), 來源為空資料夾時解壓後仍有根資料夾; 根目錄來源無名稱, 不加根目錄項(空名稱之目錄項為'/', 屬不安全路徑)
                if (bn !== '') {
                    items.push({ name: bn, isFolder: true })
                }

                let fpTarFrame = inFrame(fpTar, path.resolve(fpSrc))
                for (let item of r.items) {
                    if (path.relative(fpTarFrame, path.resolve(item.path)) !== '') {

                        //name, zip內相對路徑以'/'分隔, 只換本平台之分隔字元(posix之'\'為檔名字元, 不得拆成子資料夾)
                        let name = path.join(bn, path.relative(fpSrc, item.path)).split(path.sep).join('/')

                        items.push({ name, isFolder: item.isFolder, path: item.path })
                    }
                }

                return getNameError(items)
            }

            //replaceTarget, 於目標同層暫存產出, 成功後才取代目標, 失敗時不變動既有目標
            await replaceTarget(fpTar, fpSrc, async (fpOut) => {

                //writeZip, 串流寫出至fpOut
                await writeZip(fpOut, level, pw, async (zipWriter) => {

                    //add
                    for (let item of items) {
                        if (item.isFolder) {

                            //directory, 保留空資料夾結構
                            await zipWriter.add(item.name, undefined, { directory: true })

                        }
                        else {

                            //file
                            await addFile(zipWriter, item.name, item.path)

                        }
                    }

                })

            }, 'file', { chkSrc })

            return Promise.resolve('done: ' + fpTar)
        }
        catch (err) {
            return Promise.reject(err)
        }
    }


    /**
     * 解壓縮檔案至資料夾
     *
     * 先解壓至目標同層之暫存資料夾，成功後才整個取代既有目標資料夾(資料夾內原有檔案不保留)，操作失敗時不變動既有目標，目標不得為根目錄、目前工作目錄或其上層、來源本身或來源之上層(否則reject; 位置以實體路徑與檔案識別判定，目標或來源以連結等別名寫法給定，或兩者為同一檔案之硬連結時亦同)，目標須為資料夾或不存在(目標為既有檔案或連結時reject且不變動)，目標所在資料夾不存在時會自動建立，操作失敗時移除本次建立而仍為空者，壓縮檔無任何項目時亦建立目標資料夾。目標資料夾被占用而無法取代時有限重試，仍失敗則reject訊息為'failed to replace fpTar'之Error(系統有提供錯誤碼時帶於code)；建立資料夾、寫出等檔案操作失敗時訊息亦同，不含路徑。目標路徑含Windows其他程式開不了之名稱(任一段尾端為'.'或空白，或為無副檔名之保留裝置名)時，於產出前以同一訊息reject。讀不到目標目前之狀態，或讀不到目標、來源或工作目錄之實體路徑(權限、占用等，非不存在)時不變動目標，reject訊息為'can not read the state of fpTar'之Error(系統有提供錯誤碼時帶於code)。目標路徑過長(含任一段逾255個字元)時亦同，code為ENAMETOOLONG。失敗而暫存或既有目標之備份清不掉時，Error帶leftovers(殘留項目之絕對路徑陣列，沒有殘留時不帶此鍵)。解出內容會驗證CRC32，資料損毀或密碼錯誤時reject。含不安全路徑(例如'../'、絕對路徑、磁碟代號)項目之壓縮檔會整個reject。任一項目(含資料夾)之任一段名稱於執行之系統不可作檔名(Windows為含'<'、'>'、':'、'"'、'|'、'?'、'*'或控制字元，各系統皆為含NUL字元)時，於寫出任何項目之前reject固定字串'invalid fpSrc: must not contain an entry whose name can not be used on this system'且不變動既有目標；此類壓縮檔於Windows可改用m7z.unzip解壓，該等字元由7z換成'_'(含控制字元者除外)。項目名以'\'分隔者正規化為'/'(同listEntries)。於壓縮檔內之名稱完全相同之項目以最後一筆為準；名稱不同而於磁碟上為同一位置(例如Windows下只差大小寫，或正規化後才相同之'a/b'與'a\b')之兩個檔案項目，或同一位置既有檔案項目又有資料夾項目(含他項之上層)時，reject固定字串'invalid fpSrc: must not contain different entries for the same location'且不變動既有目標；檔案項目之名稱為空，或即輸出資料夾本身時，reject固定字串'invalid fpSrc: must not contain an entry without a name'且不變動既有目標；資料夾項目即輸出資料夾本身者(例如'./')略過。
     *
     * @memberof mZip
     * @param {String} fpSrc 輸入解壓縮來源檔案位置字串
     * @param {String} fpTar 輸入解壓縮目標資料夾位置字串
     * @param {Object} [opt={}] 輸入設定物件，須為一般物件，給了而非一般物件(陣列、字串、數字等)時reject固定字串'invalid opt: must be a readable object'，預設{}
     * @param {String} [opt.pw=''] 輸入解壓縮密碼字串，須為字串，未給(undefined、null)取''(未給密碼)，給了而非字串(數字、布林、物件等)時reject固定字串'invalid opt.pw: must be a string'且不變動既有目標，預設''
     * @returns {Promise} 回傳Promise，resolve為成功資訊，reject為失敗資訊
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
        let o = readOpt('w-zip mZip.unzip', opt)
        if (o.error !== '') {
            return Promise.reject(o.error)
        }
        let { pw } = o

        try {

            //raws, 各項目於壓縮檔內之原名(正規化前), 與entries同序: zip.js列出項目時依序對每項各呼叫normalizeFilename一次, 而項目物件只留正規化後之名稱
            let raws = []

            //readerOpt, 驗證CRC32以免資料損毀或錯誤密碼(ZipCrypto僅以1位元組驗證密碼)時寫出錯誤內容
            let readerOpt = {
                useWebWorkers,
                checkCrc32: true,
                normalizeFilename: (raw) => {
                    raws.push(raw)
                    return normalizeFilename(raw)
                },
            }
            if (pw !== '') {
                readerOpt.password = pw
            }

            //replaceTarget, 於目標同層暫存資料夾解壓, 成功後才取代目標, 失敗時不變動既有目標
            await replaceTarget(fpTar, fpSrc, async (fdOut) => {

                //mkdir, 壓縮檔無任何項目時仍有目標資料夾
                fs.mkdirSync(fdOut, { recursive: true })

                //zipReader
                let b = readSrcFile(fpSrc)
                let zipReader = new ZipReader(new Uint8ArrayReader(b), readerOpt)

                //entries
                let entries = await zipReader.getEntries()

                //errName, 寫出任何項目之前檢查全部項目名
                let errName = getEntryNameError(entries.map((entry) => entry.filename))
                if (errName !== '') {
                    throw errName
                }

                //extract, 位置相同而原名或種類不同之項目、沒有名稱之檔案項由place拒絕
                let place = createPlacer(fdOut)
                for (let [i, entry] of entries.entries()) {
                    let u8 = entry.directory ? null : await entry.getData(new Uint8ArrayWriter())
                    place(entry.filename, entry.directory, u8, raws[i])
                }

                //close
                await zipReader.close()

            }, 'folder')

            return Promise.resolve('done: ' + getFileName(fpTar))
        }
        catch (err) {
            return Promise.reject(err)
        }
    }


    //checkSrc, 檢查不解壓讀取之來源, 可為檔案位置字串或Buffer、Uint8Array, 有誤回傳錯誤訊息字串, 無誤回傳空字串
    function checkSrc(src) {

        //Uint8Array, Buffer亦為Uint8Array(isu8arr以內部槽判定, 跨realm之Uint8Array亦收, 偽造Symbol.toStringTag之物件不收)
        if (isu8arr(src)) {
            return ''
        }

        //check
        if (typeof src !== 'string') {
            return 'invalid src'
        }
        if (!fsExists(src)) {
            return 'invalid path of source file'
        }
        if (!fsIsFile(src)) {
            return 'path of source is not file'
        }

        return ''
    }


    //createFileReader, 建立依位置隨機讀取檔案之zip.js Reader, 回傳{reader,close}, 用畢(含失敗)須呼叫close關閉檔案代號
    //untilEof為true時, 檔案大小為0者(如Linux之/proc下虛擬檔案, 宣告大小為0但仍有內容)讀至檔尾取得實際內容, 同舊版之fs.readFileSync(此類檔案內容皆小), 供寫出側使用
    function createFileReader(fp, untilEof = false) {

        //reader, 以zip.js之Reader為基底(沿用其createReadable)補上init與readUint8Array, 依位置隨機讀取檔案, 只讀所需部分而不載入整檔
        let fh = null
        let u8All = null
        let reader = new Reader()
        reader.init = async () => {
            try {
                fh = await fs.promises.open(fp, 'r')
                reader.size = (await fh.stat()).size
                if (untilEof && reader.size === 0) {
                    u8All = await fh.readFile()
                    reader.size = u8All.length
                }
            }
            catch (err) {
                rejectSrc(err)
            }
            reader.initialized = true
        }
        reader.readUint8Array = async (index, length) => {

            //len, 依檔案實際大小夾限, 避免依異常之宣告長度配置過大緩衝區(同Uint8ArrayReader以slice夾限)
            let len = Math.max(0, Math.min(length, reader.size - index))

            //u8All, 已讀至檔尾者直接取用
            if (u8All !== null) {
                return u8All.subarray(index, index + len)
            }

            //read, 迴圈讀滿以處理短讀, 讀到0位元組視為檔尾
            let u8 = new Uint8Array(len)
            let n = 0
            while (n < len) {
                let { bytesRead } = await fh.read(u8, n, len - n, index + n).catch(rejectSrc)
                if (bytesRead === 0) {
                    break
                }
                n += bytesRead
            }

            return n < len ? u8.subarray(0, n) : u8
        }

        //close, 重複呼叫時僅關閉一次
        let close = async () => {
            if (fh !== null) {
                let h = fh
                fh = null
                await h.close()
            }
        }

        return { reader, close }
    }


    //addFile, 將檔案fp以name為項目名加入zipWriter, 依序分段讀入而不整檔載入記憶體, 結束時(含失敗)關閉檔案代號, 加入失敗時回傳原始錯誤而不被關閉錯誤取代
    async function addFile(zipWriter, name, fp) {
        let fr = createFileReader(fp, true)
        let err = null
        try {
            await zipWriter.add(name, fr.reader)
        }
        catch (e) {
            err = e
        }
        try {
            await fr.close()
        }
        catch (e) {
            if (err === null) {
                err = e
            }
        }
        if (err !== null) {
            throw err
        }
    }


    //writeZip, 於fpOut以串流寫出壓縮檔, 由fun(zipWriter)加入項目, 壓縮後資料隨即寫入檔案而不整包組於記憶體, 結束時(含失敗)關閉檔案代號
    async function writeZip(fpOut, level, pw, fun) {

        //zipOpt
        let zipOpt = { useWebWorkers, level }
        if (pw !== '') {
            zipOpt.password = pw
            zipOpt.zipCrypto = true //使用ZipCrypto(即zip20)加密維持與舊版相同相容性, 若需更強加密可改為encryptionStrength: 3(AES-256)
        }

        //stream, closed於檔案代號關閉(含寫出失敗)後resolve
        let stream = fs.createWriteStream(fpOut)
        let closed = new Promise((resolve) => {
            stream.once('close', resolve)
        })

        try {

            //zipWriter
            let zipWriter = new ZipWriter(Writable.toWeb(stream), zipOpt)

            //add
            await fun(zipWriter)

            //close, 寫出中央目錄並結束寫入串流
            await zipWriter.close()

        }
        catch (err) {

            //destroy, 失敗時中止寫入串流以關閉檔案代號
            stream.destroy()

            throw err
        }
        finally {

            //closed, 確認寫入串流之檔案代號已關閉才返回, 使replaceTarget改名與清除暫存時不再持有該代號(Windows下Node以FILE_SHARE_DELETE開檔故未關閉亦可改名, 此處仍求順序明確且不遺留代號)
            await closed

        }

    }


    //readZip, 開啟src之ZipReader交由fun處理, 結束時(含失敗)關閉ZipReader與檔案代號
    async function readZip(src, readerOpt, fun) {

        //reader
        let fileReader = null
        let reader
        if (isu8arr(src)) {
            reader = new Uint8ArrayReader(src)
        }
        else {

            //reader, 依位置隨機讀取檔案, 只讀中央目錄與所需項目而不載入整檔
            fileReader = createFileReader(getAbsSrc(src))
            reader = fileReader.reader

        }

        //zipReader, 項目名正規化見normalizeFilename
        let zipReader = new ZipReader(reader, Object.assign({}, readerOpt, { useWebWorkers, normalizeFilename }))

        try {
            return await fun(zipReader)
        }
        finally {
            try {
                await zipReader.close()
            }
            finally {
                if (fileReader !== null) {
                    await fileReader.close()
                }
            }
        }
    }


    /**
     * 列出壓縮檔內項目，不解壓至資料夾
     *
     * 加密之壓縮檔不需密碼即可列出。含不安全路徑(例如'../'、絕對路徑、磁碟代號)項目之壓縮檔會整個reject。
     * 項目名以'\'分隔者會正規化為'/'。項目名未標示UTF-8且無Unicode路徑欄位者(例如部分工具以Big5寫入)，依zip.js預設以CP437解碼，名稱會呈現亂碼，讀取時須使用回傳之名稱。
     *
     * @memberof mZip
     * @param {String|Buffer|Uint8Array} src 輸入壓縮檔案位置字串，或壓縮檔內容之Buffer、Uint8Array，給予檔案位置時只讀取中央目錄而不載入整個檔案
     * @returns {Promise} 回傳Promise，resolve為項目陣列，依壓縮檔中央目錄順序，各項目為{filename,directory,uncompressedSize,compressedSize,encrypted,lastModDate}，filename為壓縮檔內以'/'分隔之路徑，reject為失敗資訊
     */
    async function listEntries(src) {

        //check
        let errSrc = checkSrc(src)
        if (errSrc !== '') {
            return Promise.reject(errSrc)
        }

        try {

            //entries, 轉為純物件, 不外露zip.js之entry(讀取器關閉後其getData已不可用)
            let entries = await readZip(src, {}, async (zipReader) => {
                let es = await zipReader.getEntries()
                return es.map((entry) => {
                    return {
                        filename: entry.filename,
                        directory: entry.directory,
                        uncompressedSize: entry.uncompressedSize,
                        compressedSize: entry.compressedSize,
                        encrypted: entry.encrypted,
                        lastModDate: entry.lastModDate,
                    }
                })
            })

            return entries
        }
        catch (err) {
            return Promise.reject(err)
        }
    }


    /**
     * 讀取壓縮檔內單一項目，不解壓至資料夾
     *
     * 讀出內容會驗證CRC32，資料損毀或密碼錯誤時reject。含不安全路徑(例如'../'、絕對路徑、磁碟代號)項目之壓縮檔會整個reject。
     *
     * @memberof mZip
     * @param {String|Buffer|Uint8Array} src 輸入壓縮檔案位置字串，或壓縮檔內容之Buffer、Uint8Array，給予檔案位置時只讀取中央目錄與該項目而不載入整個檔案
     * @param {String} filename 輸入項目路徑字串，須與listEntries回傳之filename完全相同(以'/'分隔且區分大小寫)，若有同名項目則取最後一筆
     * @param {Object} [opt={}] 輸入設定物件，須為一般物件，給了而非一般物件(陣列、字串、數字等)時reject固定字串'invalid opt: must be a readable object'，預設{}
     * @param {String} [opt.type='text'] 輸入回傳資料型態字串，可選'text'為UTF-8解碼之字串(去除BOM)、'u8'為Uint8Array，非UTF-8之文字內容請用'u8'自行解碼，未給(undefined、null)取預設，給了而非'text'與'u8'時reject固定字串"invalid opt.type: must be 'text' or 'u8'"，預設'text'
     * @param {String} [opt.pw=''] 輸入解壓縮密碼字串，須為字串，未給(undefined、null)取''(未給密碼)，給了而非字串(數字、布林、物件等)時reject，預設''
     * @returns {Promise} 回傳Promise，resolve為項目內容之字串或Uint8Array，reject為失敗資訊，找不到項目時reject固定字串'entry not found'，項目為資料夾時reject固定字串'entry is directory'
     */
    async function readEntry(src, filename, opt = {}) {

        //check
        let errSrc = checkSrc(src)
        if (errSrc !== '') {
            return Promise.reject(errSrc)
        }
        if (!isestr(filename)) {
            return Promise.reject('invalid filename')
        }

        //opt, 給了而無效即reject固定字串
        let o = readOpt('w-zip mZip.readEntry', opt, { type: 'text' })
        if (o.error !== '') {
            return Promise.reject(o.error)
        }
        let { type, pw } = o

        try {

            //readerOpt, 驗證CRC32以免資料損毀或錯誤密碼(ZipCrypto僅以1位元組驗證密碼)時回傳錯誤內容
            let readerOpt = { checkCrc32: true }
            if (pw !== '') {
                readerOpt.password = pw
            }

            //data
            let data = await readZip(src, readerOpt, async (zipReader) => {

                //entry, 同名取最後一筆, 同JSZip、node-stream-zip、Python zipfile之慣例
                let entry = null
                let entries = await zipReader.getEntries()
                for (let e of entries) {
                    if (e.filename === filename) {
                        entry = e
                    }
                }

                //check
                if (entry === null) {
                    return Promise.reject('entry not found')
                }
                if (entry.directory) {
                    return Promise.reject('entry is directory')
                }

                //getData, text同zip.js之TextWriter(UTF-8且去除BOM)
                if (type === 'u8') {
                    return entry.getData(new Uint8ArrayWriter())
                }
                return entry.getData(new TextWriter())
            })

            return data
        }
        catch (err) {
            return Promise.reject(err)
        }
    }


    /**
     * 只看寫法檢查目標，不讀寫檔案系統
     *
     * 供執行一批步驟之前先擋下必定失敗之目標。有誤時回傳之訊息與zipFile、zipFolder、unzip對同一目標reject之訊息相同(後者以Error給出者，為其message)。回傳空字串只代表寫法上查不出錯誤，既有項目之種類、經連結等別名才成立之位置，仍於執行時判定。
     *
     * @memberof mZip
     * @param {String} func 輸入將執行之函數名稱字串，可選'zipFile'、'zipFolder'、'unzip'
     * @param {String|null} fpSrc 輸入來源檔案或資料夾位置字串，不須已存在，給null時不檢查目標是否為來源本身或其上層
     * @param {String} fpTar 輸入目標位置字串
     * @returns {String} 回傳錯誤訊息字串，查不出錯誤時回傳空字串。func無效者為'invalid func: must be \'zipFile\', \'zipFolder\' or \'unzip\''，fpSrc無效者為'invalid fpSrc: must be a non-empty string or null'，fpTar非有效路徑字串者為'invalid fpTar'，目標為根目錄、目前工作目錄或其上層、來源本身或來源之上層者為'unsafe fpTar'，目標含Windows其他程式開不了之名稱者為'failed to replace fpTar'
     */
    function checkTarget(func, fpSrc, fpTar) {
        return checkTargetForm(func, fpSrc, fpTar)
    }


    return {
        zipFile,
        zipFolder,
        unzip,
        listEntries,
        readEntry,
        checkTarget,
    }
}


export default mZip()
