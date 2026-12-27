import fs from 'fs'
import path from 'path'


//MSG_ENTRY_NAME, 壓縮檔含沒有名稱(為空, 或正規化後即輸出資料夾本身)之檔案項時之固定訊息(不帶路徑)
let MSG_ENTRY_NAME = 'invalid fpSrc: must not contain an entry without a name'


//MSG_ENTRY_SAME, 壓縮檔含位置相同而名稱或種類不同之項目時之固定訊息(同上)
let MSG_ENTRY_SAME = 'invalid fpSrc: must not contain different entries for the same location'


//CODES_SAME, 寫出項目時其位置(或其上層)已有他項之錯誤碼
let CODES_SAME = ['EEXIST', 'ENOTDIR']


//createPlacer, 建立於既有空資料夾fdOut依序寫出項目之函數place(name, isFolder, u8, raw), name為以'/'分隔之相對路徑, raw為項目於壓縮檔內之原名(正規化前; 未給即同name); 位置相同而原名或種類不同者拋MSG_ENTRY_SAME, 其他錯誤照拋
//檔案項以「不得已存在」之方式開檔(wx), 是否為同一位置由磁碟判定(只差大小寫、Unicode正規化之兩名稱, 依檔案系統而異), 不另探測磁碟; 只有原名與已寫出者逐字相同者覆寫(以最後一筆為準), 正規化後才同名者(例如'a/b'與'a\b')亦為不同項目
//資料夾項與上層資料夾已存在者照常(只差大小寫之資料夾合併, 其下檔案各自判定); 資料夾項即fdOut本身者(例如'./')沒有可寫出之內容, 略過
function createPlacer(fdOut) {
    let raws = new Map() //已寫出之檔案項, 名稱對應其原名
    return (name, isFolder, u8, raw = name) => {
        let p = path.join(fdOut, name)
        if (path.relative(fdOut, p) === '') {
            if (isFolder) {
                return
            }
            throw MSG_ENTRY_NAME
        }
        try {
            fs.mkdirSync(isFolder ? p : path.dirname(p), { recursive: true })
            if (!isFolder) {
                fs.writeFileSync(p, u8, { flag: raws.get(name) === raw ? 'w' : 'wx' })
                raws.set(name, raw)
            }
        }
        catch (err) {
            throw CODES_SAME.includes(err.code) ? MSG_ENTRY_SAME : err
        }
    }
}


export { MSG_ENTRY_SAME }
export default createPlacer
