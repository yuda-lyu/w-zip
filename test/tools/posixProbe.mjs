import fs from 'fs'
import path from 'path'
import { registerHooks } from 'module'
import { ZipReader, Uint8ArrayReader, configure } from '@zip.js/zip.js'


//posixProbe, 於獨立行程以解析掛鉤僅將src/mZip.mjs與src/placeEntry.mjs(寫出解壓項目)之path匯入換為「posix分隔之替身」, 模擬posix上檔名含'\'之情形:
//  sep='/', join=path.posix.join, relative=本平台之相對路徑改以'/'分隔後, 把檔名中之標記'~bs~'換為字面'\'(Windows不能建立含'\'之檔名, 故以標記代之)
//  basename亦把標記換為字面'\'(zipFile之項目名取自來源路徑之末段)
//用法: node test/tools/posixProbe.mjs <夾具根目錄>, 夾具根目錄須含src/與bs.zip(項目名含'\'); 另有single/者對其內各檔執行zipFile
//輸出JSON: { zipError: zipFolder之reject訊息(成功為空字串), zipNames: zipFolder產出之項目名, zipStreams: zipFolder開啟寫入串流之次數, writes: unzip寫出之路徑中位於解壓資料夾後之部分, singles: 各檔(以標記表示之檔名)zipFile之reject訊息(成功為空字串) }
configure({ useWebWorkers: false })

let fdRoot = path.resolve(process.argv[2])
let urls = ['mZip', 'placeEntry'].map((v) => new URL(`../../src/${v}.mjs`, import.meta.url).href)

registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier === 'path' && urls.includes(context.parentURL)) {
            return { url: 'wzip-stub:path', shortCircuit: true }
        }
        return nextResolve(specifier, context)
    },
    load(url, context, nextLoad) {
        if (url !== 'wzip-stub:path') {
            return nextLoad(url, context)
        }
        let source = `import real from 'node:path'
let bs = (s) => s.split(real.sep).join('/').split('~bs~').join('\\\\')
export default { ...real, sep: '/', join: real.posix.join, basename: (p) => bs(real.basename(p)), relative: (a, b) => bs(real.relative(a, b)) }`
        return { format: 'module', source, shortCircuit: true }
    },
})

//import, 須於掛鉤註冊後載入
let { default: wz } = await import('../../src/WZip.mjs')

//zipFolder, reject時記訊息(zipError)並不讀壓縮檔
let fpZip = path.join(fdRoot, 'posix.zip')
let zipError = ''
let zipNames = []
let zipStreams = 0
let stream0 = fs.createWriteStream
fs.createWriteStream = (...a) => {
    zipStreams++
    return stream0(...a)
}
try {
    await wz.mZip.zipFolder(path.join(fdRoot, 'src'), fpZip)
}
catch (err) {
    zipError = `${err && err.message ? err.message : err}`
}
finally {
    fs.createWriteStream = stream0
}

//zipFile
let singles = {}
if (fs.existsSync(path.join(fdRoot, 'single'))) {
    for (let v of fs.readdirSync(path.join(fdRoot, 'single'))) {
        singles[v] = await wz.mZip.zipFile(path.join(fdRoot, 'single', v), path.join(fdRoot, 'single.zip')).then(() => '', (err) => `${err && err.message ? err.message : err}`)
    }
}
if (zipError === '') {
    let zr = new ZipReader(new Uint8ArrayReader(fs.readFileSync(fpZip)), { filenameValidation: 'tolerant' })
    zipNames = (await zr.getEntries()).map((v) => v.filename).sort()
    await zr.close()
}

//unzip, 記錄寫出之路徑
let fdOut = path.join(fdRoot, 'out')
let writes = []
let write0 = fs.writeFileSync
fs.writeFileSync = (p, ...a) => {
    let s = String(p)
    let i = s.lastIndexOf(`${path.sep}out`) //暫存資料夾名亦以out起首, 取最後一段之解壓資料夾
    if (i >= 0) {
        writes.push(s.slice(i + path.sep.length + 'out'.length))
    }
    return write0(p, ...a)
}
try {
    await wz.mZip.unzip(path.join(fdRoot, 'bs.zip'), fdOut)
}
finally {
    fs.writeFileSync = write0
}

console.log(JSON.stringify({ zipError, zipNames, zipStreams, writes: writes.sort(), singles }))
