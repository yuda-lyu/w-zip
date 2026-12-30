import path from 'path'


//getAbsSrc, 以呼叫當下之工作目錄把來源路徑p轉為絕對路徑: 各入口檢查來源後、第一次等待之前呼叫, 其後只用其結果, 使呼叫端隨即改變工作目錄時處理的仍是檢查過之來源
//非Windows不以path.resolve消去'..': 開檔時'連結/..'由作業系統解析為連結所指處之上層, 先依字面消去會成為另一位置(見replaceTarget.mjs之layersOf); Windows之'..'本即依字面消去
function getAbsSrc(p) {
    if (process.platform === 'win32') {
        return path.resolve(p)
    }
    return path.isAbsolute(p) ? p : `${process.cwd()}/${p}`
}


export default getAbsSrc
