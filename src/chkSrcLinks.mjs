import fs from 'fs'
import fsGetEntryKind from 'wsemi/src/fsGetEntryKind.mjs'
import fsTreeFolder from 'wsemi/src/fsTreeFolder.mjs'
import chkFsResult from 'wsemi/src/chkFsResult.mjs'
import { isSameOrInside, isActiveTemp } from './replaceTarget.mjs'


//MSG_SRC_LINK, 來源資料夾含指向資料夾之連結或懸空連結時之固定訊息(不帶路徑)
let MSG_SRC_LINK = 'invalid fpSrc: must not contain a link to a folder or a broken link'


//MSG_SRC_OTHER, 來源資料夾含檔案、資料夾與連結以外之項目(FIFO、socket、裝置)時之固定訊息(不帶路徑)
let MSG_SRC_OTHER = 'invalid fpSrc: must not contain an item other than files and folders'


//MSG_SRC_STATE, 來源資料夾或其子資料夾讀不到(列舉失敗, 或列舉後複核讀不到)之固定訊息(不帶路徑; 系統錯誤碼可得時帶於Error之code)
let MSG_SRC_STATE = 'can not read the state of fpSrc'


//isBadLink, 列舉項目(fsTreeFolder以opt.useLinkKind回傳之{ path, isFolder, linkKind })是否須拒收
//linkKind: 'folder'目錄連結(junction、目錄符號連結、掛載點型目錄連結; 列出而不走入, 內容會靜默漏掉)與'dangling'懸空連結者拒收; 'file'指向檔案之連結照跟隨並收其內容, 'none'非連結
//兩種wsemi判不出者由本函數補判而拒收:
//  'file'而連結本身取不到(lstat)、跟進後取不到狀態或非一般檔案: wsemi於目標判不出(如無權限之EPERM)時一律歸'file', 指向無權限資料夾之junction亦在其中;
//    lstat取不到而以上層列舉認出之連結亦歸'file', 連結本身無從確認
//  'none'之資料夾而複核時已不是實體資料夾(列舉後被換成他項或已不存在)
//'none'之資料夾而複核讀不到(取狀態或實際位置失敗)者, 以MSG_SRC_STATE拋Error而不說成含連結: wsemi可能未走入其內容, 其下是否含連結未經檢查, 不得放行
function isBadLink({ path: p, isFolder, linkKind }) {
    if (linkKind === 'file') {
        try {
            fs.lstatSync(p)
            return !fs.statSync(p).isFile()
        }
        catch (err) {
            return true
        }
    }
    if (linkKind !== 'none') {
        return true //'folder'、'dangling'
    }
    if (!isFolder) {
        return false
    }
    return chkFsResult(fsGetEntryKind(p), MSG_SRC_STATE) !== 'folder' //fsGetEntryKind不跟進連結, 讀不到者回{ error }
}


//isOther, 列舉項目是否為檔案、資料夾與連結以外之項目: 列舉只分資料夾與否, 此類項目列為檔案, 開啟FIFO會永久等待寫入端; 列舉後已不存在者('none')照舊放行, 讀不到者以MSG_SRC_STATE拋Error
function isOther({ path: p, isFolder, linkKind }) {
    return linkKind === 'none' && !isFolder && chkFsResult(fsGetEntryKind(p), MSG_SRC_STATE) === 'other'
}


//treeSrc, 列舉來源資料夾fpSrc之全部層級(opt同fsTreeFolder); 本套件列舉來源只經本函數
//fsTreeFolder對連結只標示種類而不拋錯, 拋錯者為來源資料夾或其子資料夾讀不到: 以MSG_SRC_STATE拋Error, 與「含連結」分開
function treeSrc(fpSrc, opt = {}) {
    try {
        return fsTreeFolder(fpSrc, opt)
    }
    catch (err) {
        return chkFsResult({ error: err }, MSG_SRC_STATE) //恆拋錯
    }
}


//readSrc, 列舉並檢查來源資料夾fpSrc, 回傳{ error, items, temps }; 每次壓縮只列舉這一次, 於建立目標之上層資料夾與暫存之前執行, 故兩者不在其內
//temps為使用中之暫存資料夾(見isActiveTemp)之路徑, items為其餘項目(不含temps本身與其內容); 兩者之路徑皆以fpSrc之寫法為首
//error: 任一層有上述須拒收之項目者為其固定訊息(依列舉順序之第一個), 否則為空字串; 讀不到者拋MSG_SRC_STATE之Error
function readSrc(fpSrc) {
    let all = treeSrc(fpSrc, { useLinkKind: true })
    let temps = all.filter((v) => v.isFolder && v.linkKind === 'none' && isActiveTemp(v.path)).map((v) => v.path)
    let items = all.filter((v) => !temps.some((fd) => isSameOrInside(v.path, fd)))
    for (let item of items) {
        if (isBadLink(item)) {
            return { error: MSG_SRC_LINK, items, temps }
        }
        if (isOther(item)) {
            return { error: MSG_SRC_OTHER, items, temps }
        }
    }
    return { error: '', items, temps }
}


export { MSG_SRC_STATE }
export default readSrc
