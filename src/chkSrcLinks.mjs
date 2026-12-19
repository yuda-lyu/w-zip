import fs from 'fs'
import fsIsFolder from 'wsemi/src/fsIsFolder.mjs'
import fsTreeFolder from 'wsemi/src/fsTreeFolder.mjs'


//MSG_SRC_LINK, 來源資料夾含指向資料夾之連結或懸空連結時之固定訊息(不帶路徑)
let MSG_SRC_LINK = 'invalid fpSrc: must not contain a link to a folder or a broken link'


//isBadLink, 列舉項目(fsTreeFolder以opt.useLinkKind回傳之{ path, isFolder, linkKind })是否須拒收
//linkKind: 'folder'目錄連結(junction、目錄符號連結、掛載點型目錄連結; 列出而不走入, 內容會靜默漏掉)與'dangling'懸空連結者拒收; 'file'指向檔案之連結照跟隨並收其內容, 'none'非連結
//兩種wsemi判不出者由本函數補判而拒收:
//  'file'而連結本身取不到(lstat)、跟進後取不到狀態或非一般檔案: wsemi於目標判不出(如無權限之EPERM)時一律歸'file', 指向無權限資料夾之junction亦在其中;
//    lstat取不到而以上層列舉認出之連結亦歸'file', 連結本身無從確認
//  'none'之資料夾而實際位置判不出(如realpath失敗): wsemi不走入其內容, 其下是否含連結未經檢查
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
    return isFolder && !fsIsFolder(p) //fsIsFolder不跟進連結, 實際位置可判定之實體資料夾才為true
}


//getSrcLinkError, 來源資料夾fpSrc之任一層有上述項目者回傳固定訊息, 否則回傳空字串
function getSrcLinkError(fpSrc) {
    return fsTreeFolder(fpSrc, { useLinkKind: true }).some(isBadLink) ? MSG_SRC_LINK : ''
}


export default getSrcLinkError
