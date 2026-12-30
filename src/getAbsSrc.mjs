import fs from 'fs'
import path from 'path'
import chkFsResult from 'wsemi/src/chkFsResult.mjs'
import { MSG_SRC_STATE } from './chkSrcLinks.mjs'


//getAbsSrc, 以呼叫當下之工作目錄把來源路徑p轉為絕對路徑: 各入口檢查來源後、第一次等待之前呼叫, 其後只用其結果, 使呼叫端隨即改變工作目錄時處理的仍是檢查過之來源
//非Windows之路徑含'..'者換成實際路徑: '連結/..'由作業系統解析為連結所指處之上層, 其後各處(列舉、組項目名、交給7z)以path函數組路徑時會先依字面消去'..', 成為另一位置而壓縮到他處; Windows之'..'本即依字面消去
//來源須已通過存在之檢查; 其後取不到實際路徑者拋MSG_SRC_STATE之Error
function getAbsSrc(p) {
    if (process.platform === 'win32') {
        return path.resolve(p)
    }
    let abs = path.isAbsolute(p) ? p : `${process.cwd()}/${p}`
    if (!abs.split('/').includes('..')) {
        return abs
    }
    try {
        return fs.realpathSync.native(abs)
    }
    catch (err) {
        return chkFsResult({ error: err }, MSG_SRC_STATE) //恆拋錯
    }
}


export default getAbsSrc
