import fs from 'fs'
import path from 'path'
import fsIsFolder from 'wsemi/src/fsIsFolder.mjs'
import fsTreeFolder from 'wsemi/src/fsTreeFolder.mjs'


//MSG_SRC_LINK, 來源資料夾含指向資料夾之連結或懸空連結時之固定訊息(不帶路徑)
let MSG_SRC_LINK = 'invalid fpSrc: must not contain a link to a folder or a broken link'


//isLinkEntry, lstat取不到之項目於上層資料夾之列舉是否仍在且標為連結: 指向處不存在之掛載點型目錄連結其lstat回ENOENT, 只能由列舉辨識
//列舉後已消失者(如並行壓縮之暫存)列舉內亦無, 不判為連結, 由讀取時回報
function isLinkEntry(p) {
    try {
        let name = path.basename(p)
        return fs.readdirSync(path.dirname(p), { withFileTypes: true }).some((d) => d.name === name && d.isSymbolicLink())
    }
    catch (err) {
        return false //上層資料夾亦已取不到
    }
}


//isBadLink, 列舉項目(fsTreeFolder之{ path, isFolder })是否為指向資料夾之連結(junction、目錄符號連結、掛載點型目錄連結)或懸空連結; 指向檔案之連結不屬之(照跟隨並收其內容)
//fsTreeFolder以statSync判種類且不走入目錄連結: 目錄連結列為資料夾項而其內容靜默漏掉, 懸空連結列為檔案項
function isBadLink({ path: p, isFolder }) {
    let st
    try {
        st = fs.lstatSync(p)
    }
    catch (err) {
        return isLinkEntry(p)
    }
    if (isFolder) {
        return !fsIsFolder(p) //fsIsFolder不跟進連結, 實體資料夾才為true
    }
    if (!st.isSymbolicLink()) {
        return false
    }
    try {
        return !fs.statSync(p).isFile()
    }
    catch (err) {
        return true //懸空或循環
    }
}


//getSrcLinkError, 來源資料夾fpSrc之任一層有上述連結者回傳固定訊息, 否則回傳空字串
function getSrcLinkError(fpSrc) {
    return fsTreeFolder(fpSrc).some(isBadLink) ? MSG_SRC_LINK : ''
}


export default getSrcLinkError
