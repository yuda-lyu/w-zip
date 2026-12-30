import fs from 'fs'
import path from 'path'
import { registerHooks } from 'module'


//wiring7z, 於獨立行程以解析掛鉤將src/載入之wsemi execProcess換為記錄用替身(不起7z, 依指令產出檔案或資料夾), 以JSON回報m7z各函數交給7z之執行檔、參數與工作目錄, 供test/unit-m7zArgs.test.mjs驗接線
//用法: node test/tools/wiring7z.mjs <夾具根目錄>, 夾具根目錄須含src/a.txt與in.zip(內容不拘)
let fdRoot = path.resolve(process.argv[2])

//sources, 替身之原始碼: get7zArgs只包getUnzipArgs(委派真函數; __wzipStar有值時改回傳輸出路徑含'*'時之形狀, 因Windows建立不了該類資料夾)
let sources = {
    'wsemi/src/execProcess.mjs': `export default (...args) => globalThis.__wzipExec(...args)`,
    './get7zArgs.mjs': `export * from ${JSON.stringify(new URL('../../src/get7zArgs.mjs', import.meta.url).href)}
import { getUnzipArgs as real } from ${JSON.stringify(new URL('../../src/get7zArgs.mjs', import.meta.url).href)}
export let getUnzipArgs = (...args) => globalThis.__wzipStar ? globalThis.__wzipStar(...args) : real(...args)`,
}
registerHooks({
    resolve(specifier, context, nextResolve) {
        if (sources[specifier]) {
            return { url: `wzip-stub:${specifier}`, shortCircuit: true }
        }
        return nextResolve(specifier, context)
    },
    load(url, context, nextLoad) {
        let source = sources[url.replace('wzip-stub:', '')]
        if (!source) {
            return nextLoad(url, context)
        }
        return { format: 'module', source, shortCircuit: true }
    },
})

//calls, 各次執行之紀錄; reject有值時該次執行以其value為拒絕值
let calls = []
let reject = null
globalThis.__wzipExec = async (prog, args, opt = {}) => {
    calls.push({ prog, args, cwd: opt.cwd })
    if (reject !== null) {
        throw reject.value
    }
    if (args[0] === 'a') {
        fs.writeFileSync(args[1], 'zip')
    }
    return args[0] === 'l' ? '' : 'stub output'
}
let take = () => calls.splice(0)

//import, 須於掛鉤註冊後載入
let { default: wz } = await import('../../src/WZip.mjs')

let r = {}
let src = path.join(fdRoot, 'src')

//setProg, 給相對路徑後工作目錄改變, 其後執行者仍為設定當下檢查過之檔案
fs.writeFileSync(path.join(fdRoot, 'prog.exe'), 'stub')
fs.mkdirSync(path.join(fdRoot, 'other'))
process.chdir(fdRoot)
r.setProg = wz.m7z.setProg('./prog.exe')
process.chdir(path.join(fdRoot, 'other'))
await wz.m7z.zipFile(path.join(src, 'a.txt'), path.join(fdRoot, 'p.7z'))
r.prog = take().map((v) => path.relative(fdRoot, v.prog))
process.chdir(fdRoot)

//目標位於來源內而上層資料夾尚不存在
r.zipNew = await wz.m7z.zipFolder(src, path.join(src, 'n1', 'n2', 'o.7z'))
r.zipNewCalls = take()
r.zipNewTree = fs.readdirSync(path.join(src, 'n1', 'n2'))

//解壓之參數與工作目錄
r.unzip = await wz.m7z.unzip(path.join(fdRoot, 'in.zip'), path.join(fdRoot, 'out'), { pw: 'k' })
r.unzipCalls = take()

//解壓之工作目錄由getUnzipArgs給定者照用
let fdStar = ''
globalThis.__wzipStar = (fpSrc, fdOut) => {
    fdStar = fdOut
    return { args: ['-o.'], cwd: fdOut }
}
await wz.m7z.unzip(path.join(fdRoot, 'in.zip'), path.join(fdRoot, 'star'))
globalThis.__wzipStar = null
r.unzipStar = { ...take().pop(), fdOut: fdStar }

//拒絕值不論真假皆為失敗
r.rejects = []
for (let value of [undefined, null, '', 0, false, 'text']) {
    for (let [name, fun] of Object.entries({
        zipFile: () => wz.m7z.zipFile(path.join(src, 'a.txt'), path.join(fdRoot, 'r1.7z')),
        zipFolder: () => wz.m7z.zipFolder(src, path.join(fdRoot, 'r2.7z')),
        unzip: () => wz.m7z.unzip(path.join(fdRoot, 'in.zip'), path.join(fdRoot, 'r3')),
    })) {
        reject = { value }
        r.rejects.push(await fun().then(() => `${name} resolved for ${String(value)}`, (err) => Object.is(err, value) ? '' : `${name} rejected ${String(err)} for ${String(value)}`))
        reject = null
    }
}
r.rejectLeft = fs.readdirSync(fdRoot).filter((v) => /^r\d/.test(v))

console.log(JSON.stringify(r))
