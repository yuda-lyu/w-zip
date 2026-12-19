import path from 'path'
import { registerHooks } from 'module'
import { zipEntries } from './helpers.mjs'


//rootSrcProbe, 於獨立行程以解析掛鉤將src/載入之wsemi fsTreeFolder換為回傳指定清單之替身(不列舉整個磁碟), 以磁碟或檔案系統根目錄為來源執行mZip.zipFolder, 以JSON回報壓縮檔之原始項目名, 供test/unit-mZip.test.mjs驗根目錄來源之項目名
//用法: node test/tools/rootSrcProbe.mjs <夾具根目錄>, 夾具根目錄須含d/f.txt, 產物寫於夾具根目錄之root.zip
let fdRoot = path.resolve(process.argv[2])
let urlStub = 'wzip-stub:fsTreeFolder'

registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier === 'wsemi/src/fsTreeFolder.mjs') {
            return { url: urlStub, shortCircuit: true }
        }
        return nextResolve(specifier, context)
    },
    load(url, context, nextLoad) {
        if (url !== urlStub) {
            return nextLoad(url, context)
        }
        let source = `export default function fsTreeFolder(fd) {
    globalThis.__wzipListed.push(fd)
    return globalThis.__wzipTree
}`
        return { format: 'module', source, shortCircuit: true }
    },
})

globalThis.__wzipListed = []
globalThis.__wzipTree = [ //linkKind同wsemi之fsTreeFolder於opt.useLinkKind時逐項必帶(src/chkSrcLinks.mjs依此判定)
    { path: path.join(fdRoot, 'd'), isFolder: true, linkKind: 'none' },
    { path: path.join(fdRoot, 'd', 'f.txt'), isFolder: false, linkKind: 'none' },
]

//import, 須於掛鉤註冊後載入
let { default: wz } = await import('../../src/WZip.mjs')

let fdSrc = path.parse(fdRoot).root
let fpZip = path.join(fdRoot, 'root.zip')
await wz.mZip.zipFolder(fdSrc, fpZip)
let names = (await zipEntries(fpZip, { filenameValidation: 'tolerant' })).map((v) => v.filename)
console.log(JSON.stringify({ fdSrc, listed: globalThis.__wzipListed, names }))
