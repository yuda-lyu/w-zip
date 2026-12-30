import isFileName from 'wsemi/src/isFileName.mjs'


//MSG_SRC_NAME, 來源之名稱於解壓縮與讀取端還原不了時之固定訊息(不帶路徑)
let MSG_SRC_NAME = 'invalid fpSrc: must not contain a name that can not be restored'


//MSG_ENTRY_UNUSABLE, 壓縮檔含名稱於本平台不可作檔名之項目時之固定訊息(不帶項目名)
let MSG_ENTRY_UNUSABLE = 'invalid fpSrc: must not contain an entry whose name can not be used on this system'


//normalizeFilename, 讀取壓縮檔時項目名之'\'視為路徑分隔而正規化為'/'(壓縮檔規範要求以'/'分隔, 部分工具寫入'\'), 解壓與不解壓讀取共用
let normalizeFilename = (filename) => filename.replaceAll('\\', '/')


//getNameError, 寫出前檢查全部項目{ name, isFolder }(name為壓縮檔內以'/'分隔之路徑, 資料夾不帶尾端'/')於讀取端正規化後之位置, 有還原不了之名稱者回傳MSG_SRC_NAME, 無誤回傳空字串
//'\'為檔名字元之平台才會遇到(Windows之檔名不含'\'), 判準同讀取端(normalizeFilename與zip.js之不安全路徑判定):
//  名稱以'\'結尾者讀成資料夾, 檔案內容會遺失
//  正規化後含'..'段、以'/'或磁碟代號起首者, 整個壓縮檔會被視為不安全而拒收
//  正規化後只剩'.'段者(如'.\.')沒有名稱, 檔案會被拒收而資料夾會被略過
//兩項目之位置相同, 或檔案與他項之上層位置相同者, 解壓時會互蓋或失敗, 拋Error(訊息同壓縮檔重名之zip.js訊息)
function getNameError(items) {
    let places = new Set() //各項目之位置
    let files = new Set() //檔案項之位置
    let ups = new Set() //各項目之各層上層之位置
    for (let { name, isFolder } of items) {
        let segs = normalizeFilename(name).split('/')
        if (name.endsWith('\\') || segs.includes('..') || segs[0] === '' || /^[a-zA-Z]:/.test(name)) {
            return MSG_SRC_NAME
        }
        segs = segs.filter((v) => v !== '' && v !== '.')
        if (segs.length === 0) {
            return MSG_SRC_NAME
        }
        let place = segs.join('/')
        if (places.has(place)) {
            throw new Error('File already exists')
        }
        places.add(place)
        if (!isFolder) {
            files.add(place)
        }
        for (let i of segs.keys()) {
            ups.add(segs.slice(0, i).join('/')) //首個為空字串(壓縮檔根層), 不會是任一項目之位置
        }
    }
    if (Array.from(files).some((v) => ups.has(v))) {
        throw new Error('File already exists')
    }
    return ''
}


//getEntryNameError, 解壓而寫出任何項目之前檢查全部項目名names(正規化後, 以'/'分隔), 任一段於本平台不可作檔名(wsemi之isFileName, 依執行平台判定)者回傳MSG_ENTRY_UNUSABLE, 無誤回傳空字串
//Windows之冒號為NTFS替代資料流之寫法, 寫出不會失敗而內容不在該檔內, 故不能靠寫出失敗得知; 其他不可用之字元與NUL亦一併於此擋下
//不開isFileName之win32Strict: 保留裝置名、尾端為'.'或空白之名稱由Node照字面寫出, 內容正確
//空段與'.'段寫出時即略過, 不檢查
function getEntryNameError(names) {
    let ok = names.every((name) => name.split('/').every((seg) => seg === '' || seg === '.' || isFileName(seg)))
    return ok ? '' : MSG_ENTRY_UNUSABLE
}


export { normalizeFilename, getEntryNameError }
export default getNameError
