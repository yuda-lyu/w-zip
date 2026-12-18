import fs from 'fs'
import path from 'path'
import { registerHooks } from 'module'


//wiringFsSafe, 於獨立行程以解析掛鉤將src/載入之wsemi fsDeleteFolderSafe、fsDeleteFileSafe、chkFsResult換為記錄用替身(委派真函數; __wzipFail為true時刪除函數一律回{ error }而不刪除), 執行取代既有目標之三種情形, 以JSON回報各情形之刪除事件與結果, 供test/unit-replaceTarget.test.mjs驗接線(R5: 取代目標時之刪除一律經wsemi之安全刪除函數並檢查結果)
//用法: node test/tools/wiringFsSafe.mjs <夾具根目錄>, 夾具根目錄須含src/a.txt
let fdRoot = path.resolve(process.argv[2])

let names = ['fsDeleteFolderSafe', 'fsDeleteFileSafe', 'chkFsResult']
let urlReal = {}
let urlStub = {}
for (let n of names) {
    urlReal[`wsemi/src/${n}.mjs`] = import.meta.resolve(`wsemi/src/${n}.mjs`)
    urlStub[`wsemi/src/${n}.mjs`] = `wzip-stub:${n}`
}

registerHooks({
    resolve(specifier, context, nextResolve) {
        if (urlStub[specifier]) {
            return { url: urlStub[specifier], shortCircuit: true }
        }
        return nextResolve(specifier, context)
    },
    load(url, context, nextLoad) {
        let spec = Object.keys(urlStub).find((k) => urlStub[k] === url)
        if (spec === undefined) {
            return nextLoad(url, context)
        }
        let real = JSON.stringify(urlReal[spec])
        let source
        if (spec.endsWith('chkFsResult.mjs')) {
            source = `import real from ${real}
export default function chkFsResult(r, msg) {
    globalThis.__wzipEv.push({ t: 'chk', ok: !(r && r.error), msg })
    return real(r, msg)
}`
        }
        else {
            let t = spec.endsWith('fsDeleteFolderSafe.mjs') ? 'folder' : 'file'
            source = `import real from ${real}
export default function del(p, opt) {
    globalThis.__wzipEv.push({ t: ${JSON.stringify(t)}, p })
    if (globalThis.__wzipFail) {
        return { error: 'stub failure' }
    }
    return real(p, opt)
}`
        }
        return { format: 'module', source, shortCircuit: true }
    },
})

globalThis.__wzipEv = []
globalThis.__wzipFail = false
let take = () => globalThis.__wzipEv.splice(0)

//import, 須於掛鉤註冊後載入
let { default: wz } = await import('../../src/WZip.mjs')

let fpSrc = path.join(fdRoot, 'src', 'a.txt')
let fpBase = path.join(fdRoot, 'base.zip')
let listWzip = (fd, tag) => fs.readdirSync(fd).filter((v) => v.includes(`.wzip-${tag}-`))
let r = {}

await wz.mZip.zipFile(fpSrc, fpBase)

//zipReplace, 壓縮取代既有檔案; held為true時目標先以一般方式開啟(Windows下覆蓋改名回EPERM而退回「移開再就位」, 故有備份)
let zipReplace = async (name, held) => {
    let fp = path.join(fdRoot, name)
    fs.writeFileSync(fp, 'existing')
    let fd = held ? fs.openSync(fp, 'r') : null
    take()
    try {
        let result = await wz.mZip.zipFile(fpSrc, fp)
        let ev = take()
        return { result, ev, head: fs.readFileSync(fp).subarray(0, 2).toString('latin1'), left: fs.readdirSync(fdRoot).filter((v) => v.includes('.wzip-')) }
    }
    finally {
        if (fd !== null) {
            fs.closeSync(fd)
        }
    }
}

//case1, 壓縮取代既有檔案(正常刪除): 覆蓋改名不生備份; 目標被開啟者退回移開再就位
r.zipOk = await zipReplace('exist.zip', false)
r.zipHeld = await zipReplace('held.zip', true)

//case2, 解壓取代既有資料夾(正常刪除)
let fdOut = path.join(fdRoot, 'out')
fs.mkdirSync(fdOut, { recursive: true })
fs.writeFileSync(path.join(fdOut, 'keep.txt'), 'keep')
take()
r.unzipOk = { result: await wz.mZip.unzip(fpBase, fdOut), ev: take(), tree: fs.readdirSync(fdOut), left: fs.readdirSync(fdRoot).filter((v) => v.includes('.wzip-')) }

//case3, 刪除失敗(替身回{ error }): 已完成之取代不受影響, 備份與暫存殘留於目標同層(名稱含.wzip-)
globalThis.__wzipFail = true
let zipFail = await zipReplace('exist2.zip', true)
r.zipFail = { ...zipFail, leftOld: listWzip(fdRoot, 'old').length, leftTmp: listWzip(fdRoot, 'tmp').length }
let fdOut2 = path.join(fdRoot, 'out2')
fs.mkdirSync(fdOut2, { recursive: true })
fs.writeFileSync(path.join(fdOut2, 'keep.txt'), 'keep')
take()
r.unzipFail = { result: await wz.mZip.unzip(fpBase, fdOut2), ev: take(), tree: fs.readdirSync(fdOut2) }
globalThis.__wzipFail = false

console.log(JSON.stringify(r))
