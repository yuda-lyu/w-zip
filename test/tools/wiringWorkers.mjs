import path from 'path'
import { configure, ZipWriter, Uint8ArrayReader, Uint8ArrayWriter } from '@zip.js/zip.js'


//wiringWorkers, 於獨立行程驗本套件與同行程其他zip.js使用者互不影響: 以計數用替身取代全域Worker, 並以zip.js之configure開啟web worker(他人之設定), 以JSON回報各階段建立worker之次數
//用法: node test/tools/wiringWorkers.mjs <夾具根目錄>, 夾具根目錄須含src/a.txt(可壓縮之內容)
//本套件各函數先執行, 最後之after為直接使用zip.js: 大於0即他人之設定未被改掉, 亦為「該設定確實會建立worker」之對照; 只量一次, 因zip.js於建立worker失敗後即停用worker而替身必失敗
let fdRoot = path.resolve(process.argv[2])

let n = 0
globalThis.Worker = class {
    constructor() {
        n++
        throw new Error('stub worker')
    }
}
let count = async (fun) => {
    n = 0
    await fun()
    return n
}
let direct = async () => {
    let zw = new ZipWriter(new Uint8ArrayWriter())
    await zw.add('a.txt', new Uint8ArrayReader(new Uint8Array(200000).fill(65))).catch(() => {})
}

configure({ useWebWorkers: true })
let r = {}

let { default: wz } = await import('../../src/WZip.mjs')
let src = path.join(fdRoot, 'src')
let zip = path.join(fdRoot, 'o.zip')
let pw = 'k'
r.zipFile = await count(() => wz.mZip.zipFile(path.join(src, 'a.txt'), path.join(fdRoot, 'f.zip')))
r.zipFolder = await count(() => wz.mZip.zipFolder(src, zip, { pw }))
r.unzip = await count(() => wz.mZip.unzip(zip, path.join(fdRoot, 'out'), { pw }))
r.listEntries = await count(() => wz.mZip.listEntries(zip))
r.readEntry = await count(() => wz.mZip.readEntry(zip, 'src/a.txt', { pw }))
r.after = await count(direct)

console.log(JSON.stringify(r))
