import path from 'path'
import { registerHooks } from 'module'


//wiringIsPathInside, 於獨立行程以解析掛鉤將src/載入之wsemi isPathInside換為記錄用替身(委派真函數, __wzipDeny為true時一律回false), 並將fsIsSameFile換為__wzipDeny為true時一律回false之替身(否則同一目標另由檔案識別判定認出, 看不出路徑判定之結果), 執行四個路徑內判定站點, 以JSON回報各站點之判定結果與呼叫引數, 供test/unit-replaceTarget.test.mjs驗接線
//用法: node test/tools/wiringIsPathInside.mjs <夾具根目錄> [7z], 夾具根目錄須含src/a.txt與src7/a.txt
let fdRoot = process.argv[2]
let use7z = process.argv[3] === '7z'

let urlReal = import.meta.resolve('wsemi/src/isPathInside.mjs')
let urlRealSame = import.meta.resolve('wsemi/src/fsIsSameFile.mjs')
let urlStub = 'wzip-stub:isPathInside'
let urlStubSame = 'wzip-stub:fsIsSameFile'

registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier === 'wsemi/src/isPathInside.mjs') {
            return { url: urlStub, shortCircuit: true }
        }
        if (specifier === 'wsemi/src/fsIsSameFile.mjs') {
            return { url: urlStubSame, shortCircuit: true }
        }
        return nextResolve(specifier, context)
    },
    load(url, context, nextLoad) {
        if (url === urlStubSame) {
            let source = `import real from ${JSON.stringify(urlRealSame)}
export default (...a) => globalThis.__wzipDeny ? false : real(...a)`
            return { format: 'module', source, shortCircuit: true }
        }
        if (url !== urlStub) {
            return nextLoad(url, context)
        }
        let source = `import real from ${JSON.stringify(urlReal)}
export default function isPathInside(fdBase, fp, opt) {
    globalThis.__wzipCalls.push([fdBase, fp, opt])
    return globalThis.__wzipDeny ? false : real(fdBase, fp, opt)
}`
        return { format: 'module', source, shortCircuit: true }
    },
})

globalThis.__wzipCalls = []
globalThis.__wzipDeny = false
let take = () => globalThis.__wzipCalls.splice(0)

//import, 須於掛鉤註冊後載入
let { getTargetError } = await import('../../src/replaceTarget.mjs')
let { default: wz } = await import('../../src/WZip.mjs')

//run, 以真函數與一律回false各執行一次fun
let run = (fun) => {
    globalThis.__wzipDeny = false
    take()
    let real = { result: fun(), calls: take() }
    globalThis.__wzipDeny = true
    let deny = { result: fun(), calls: take() }
    globalThis.__wzipDeny = false
    return { real, deny }
}

let fdTar = path.resolve(fdRoot, 'tar')
let fdSub = path.join(fdTar, 'sub')
let fpFar = path.resolve(fdRoot, 'far', 'a.txt')
let r = {}

//site1, 工作目錄位於目標內
let cwd0 = process.cwd()
process.chdir(fdSub)
r.cwdInTar = run(() => getTargetError(fdTar, fpFar))
r.cwdInTar.cwd = process.cwd()
process.chdir(cwd0)

//site2, 來源位於目標內
r.srcInTar = run(() => getTargetError(fdTar, path.join(fdTar, 'a.txt')))

//site2b, 來源即目標(同一路徑之判定亦經isPathInside之opt.includeSelf, 不另以path.relative判定)
r.srcIsTar = run(() => getTargetError(fdTar, fdTar))

//site3, mZip.zipFolder排除暫存資料夾
let fdSrc = path.resolve(fdRoot, 'src')
take()
await wz.mZip.zipFolder(fdSrc, path.join(fdSrc, 'out.zip'))
r.zipTemps = { calls: take() }

//site4, m7z.zipFolder之排除參數
if (use7z) {
    let fdSrc7 = path.resolve(fdRoot, 'src7')
    take()
    await wz.m7z.zipFolder(fdSrc7, path.join(fdSrc7, 'out.7z'))
    r.excl7z = { calls: take() }
}

r.fdTar = fdTar
r.fdSub = fdSub
console.log(JSON.stringify(r))
