import fs from 'fs'
import path from 'path'
import { spawn, spawnSync } from 'child_process'


//mutateReplaceTarget, 路徑判定(路徑內判定、同一路徑判定、壓縮檔內項目名、交給7z之路徑)之變異驗證: 於test/_tmp/mutRt/<編號>/建立src/、test/tools/與所需測試檔之複本(鏡像根), 於複本之src/植入單點變異後以該根為工作目錄執行測試, 彙整轉紅之測試編號, 每個變異版都應至少使一條測試轉紅
//用法: node test/tools/mutateReplaceTarget.mjs [變異編號, 例如M1; 可多個以逗號分隔], 結果印至標準輸出; 跑變異前先以未改之src/跑所用之各組測試, 有紅即中止(鑑別力不成立)
//給--src=<資料夾>時改以該資料夾之原始碼(不植入變異)執行全部各組測試, 用以取得修前結果, 例如: node test/tools/mutateReplaceTarget.mjs --src=./tmp/pre/src
//每個鏡像根逾時30秒或總大小逾200MB即終止其行程樹; src/之內容修改後樣式可能不再命中而丟出錯誤, 須同步更新樣式
process.chdir(path.resolve(import.meta.dirname, '../..'))

let fdMut = './test/_tmp/mutRt'
let mocha = path.resolve('node_modules/mocha/bin/mocha.js')
let timeoutMs = 30000
let maxBytes = 200 * 1024 * 1024

let core = `return isPathInside(fd, p, { includeSelf: true })`
let site1 = `        if (isSameOrInside(c, t)) {\n            return 'unsafe fpTar'\n        }\n`
let site2 = `        if (isSameOrInside(s, t)) {\n            return 'unsafe fpTar'\n        }\n`
let site3 = `!fdTempFrames.some((fdTemp) => isSameOrInside(p, fdTemp))`
let site4 = `if (!isSameOrInside(landing, fdSrc)) {`
let sameTar = `path.relative(fpTarFrame, p) !== ''`
let frames = `[[fpTarAbs, fpSrcAbs, cwd], [realPathOf(fpTarAbs), realPathOf(fpSrcAbs), realPathOf(cwd)]]`
let src7z = `path.resolve(fpSrc), //`
let bnRoot = `let bn = path.basename(path.resolve(fpSrc))`
let bnEmpty = `if (bn !== '') {`
let bnFile = `addFile(zipWriter, path.basename(path.resolve(fpSrc)), fpSrc)`
let unz7z = `path.resolve(fpSrc),\n                '-o'`

//specs, 測試組: 測試檔與mocha之--grep(空字串為整檔)
let specs = {
    rt: { files: ['unit-replaceTarget.test.mjs'], grep: '' },
    zipTar: { files: ['unit-mZip.test.mjs'], grep: 'TG0[89]|TG10' },
    src7z: { files: ['unit-m7z.test.mjs'], grep: 'TG0[89]|MZ18' },
    zipName: { files: ['unit-mZip.test.mjs'], grep: 'ZF14|ZD02|ZD1[12]' },
    unz7z: { files: ['unit-m7z.test.mjs'], grep: 'MZ11|MZ19|MZ20' },
    inCheck: { files: ['unit-inputCheck.test.mjs'], grep: '' },
    tkind: { files: ['unit-targetKind.test.mjs'], grep: '' },
    alias: { files: ['unit-pathAlias.test.mjs'], grep: '' },
    land: { files: ['unit-m7z.test.mjs'], grep: 'MZ21' },
}

//mutants, 名稱 -> [檔名, 樣式, 取代文, 測試組(未給為rt)]
let mutants = {
    'M1-回到前綴判定': ['replaceTarget.mjs', core, `let rel = path.relative(fd, p)\n    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))`],
    'M2-拿掉同一路徑(includeSelf)': ['replaceTarget.mjs', core, `return isPathInside(fd, p)`],
    'M3-拿掉isPathInside': ['replaceTarget.mjs', core, `return path.relative(fd, p) === ''`],
    'M4-isPathInside引數對調': ['replaceTarget.mjs', core, `return isPathInside(p, fd, { includeSelf: true })`],
    'M5-恆為內': ['replaceTarget.mjs', core, `return true`],
    'M6-站點1拿掉工作目錄檢查': ['replaceTarget.mjs', site1, ''],
    'M7-站點2拿掉來源檢查': ['replaceTarget.mjs', site2, ''],
    'M8-站點1引數對調': ['replaceTarget.mjs', `isSameOrInside(c, t)`, `isSameOrInside(t, c)`],
    'M9-站點2引數對調': ['replaceTarget.mjs', `isSameOrInside(s, t)`, `isSameOrInside(t, s)`],
    'M10-站點3拿掉暫存排除': ['mZip.mjs', site3, `true`],
    'M11-站點3引數對調': ['mZip.mjs', site3, `!fdTempFrames.some((fdTemp) => isSameOrInside(fdTemp, p))`],
    'M12-站點4不加排除參數': ['m7z.mjs', site4, `if (true) {`],
    'M13-站點4引數對調': ['m7z.mjs', site4, `if (!isSameOrInside(fdSrc, landing)) {`],
    'M14-站點4排除條件反向': ['m7z.mjs', site4, `if (isSameOrInside(landing, fdSrc)) {`],
    'M15-改回自寫分段比對(行為同,僅接線可抓)': ['replaceTarget.mjs', core, `let rel = path.relative(fd, p)\n    return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel))`],
    'M23-isSameOrInside改回path.relative加isPathInside(行為同,僅接線可抓)': ['replaceTarget.mjs', core, `return path.relative(fd, p) === '' || isPathInside(fd, p)`],
    'M16-既有目標回到字串比較(以未經實體路徑換算之目標)': ['mZip.mjs', sameTar, `p !== path.resolve(fpTar)`, 'zipTar'],
    'M17-拿掉既有目標排除': ['mZip.mjs', sameTar, `true`, 'zipTar'],
    'M18-交給7z之來源拿掉path.resolve': ['m7z.mjs', src7z, `fpSrc, //`, 'src7z'],
    'M19-資料夾根目錄名回到原字串': ['mZip.mjs', bnRoot, `let bn = path.basename(fpSrc)`, 'zipName'],
    'M20-根目錄來源仍加根目錄項': ['mZip.mjs', bnEmpty, `if (true) {`, 'zipName'],
    'M21-單檔項目名回到原字串': ['mZip.mjs', bnFile, `addFile(zipWriter, path.basename(fpSrc), fpSrc)`, 'zipName'],
    'M22-交給7z之壓縮檔路徑拿掉path.resolve': ['m7z.mjs', unz7z, `fpSrc,\n                '-o'`, 'unz7z'],

    //高1(排程第951項): pw、level、type、filename、opt本身之檢測
    'M24-pw嚴格讀取改寬鬆(無效取預設)': ['readOpt.mjs', `o.pw = rd.strict('pw', '', isstr, 'a string')`, `o.pw = rd('pw', '', isstr, 'a string', "''")`, 'inCheck'],
    'M25-pw之null不轉空字串': ['readOpt.mjs', `o.pw = rd.strict('pw', '', isstr, 'a string')`, `o.pw = rd.read('pw') === undefined ? '' : rd.read('pw')`, 'inCheck'],
    'M26-m7z.unzip不經readOpt直取opt.pw': ['m7z.mjs', `let o = readOpt('w-zip m7z.unzip', opt)\n        if (o.error !== '') {\n            return Promise.reject(o.error)\n        }\n        let { pw } = o`, `let pw = (opt && opt.pw) ?? ''`, 'inCheck'],
    'M27-mZip.zipFolder不讀opt(固定預設)': ['mZip.mjs', `let o = readOpt('w-zip mZip.zipFolder', opt, { level: 9 })\n        if (o.error !== '') {\n            return Promise.reject(o.error)\n        }\n        let { level, pw } = o`, `let level = 9\n        let pw = ''`, 'inCheck'],
    'M28-level嚴格讀取改寬鬆': ['readOpt.mjs', `rd.strictInt('level', spec.level, { min: 0, max: 9 }, 'an integer from 0 to 9')`, `rd.int('level', spec.level, { min: 0, max: 9 }, 'an integer from 0 to 9')`, 'inCheck'],
    'M29-level不限0至9': ['readOpt.mjs', `{ min: 0, max: 9 }, 'an integer from 0 to 9')\n        }\n        if (spec.type`, `{}, 'an integer from 0 to 9')\n        }\n        if (spec.type`, 'inCheck'],
    'M30-type嚴格讀取改寬鬆': ['readOpt.mjs', `o.type = rd.strict('type', spec.type, (v) => v === 'text' || v === 'u8', '\\'text\\' or \\'u8\\'')`, `o.type = rd('type', spec.type, (v) => v === 'text' || v === 'u8', '\\'text\\' or \\'u8\\'', '\\'text\\'')`, 'inCheck'],
    'M31-filename改為只判typeof': ['mZip.mjs', `if (!isestr(filename)) {`, `if (typeof filename !== 'string') {`, 'inCheck'],
    'M32-checkSrc之Uint8Array回到instanceof': ['mZip.mjs', `if (isu8arr(src)) {\n            return ''\n        }`, `if (src instanceof Uint8Array) {\n            return ''\n        }`, 'inCheck'],
    'M33-checkSrc之存在判定回到existsSync': ['mZip.mjs', `if (!fsExists(src)) {`, `if (!fs.existsSync(src)) {`, 'inCheck'],

    //高2、中2(排程第951項): 目標種類與7z補名後之實際落點
    'M34-入口拿掉目標種類檢查': ['replaceTarget.mjs', `    let errKind = getKindError(fpTar, kind)\n    if (errKind !== '') {\n        return Promise.reject(errKind)\n    }\n`, `    let errKind = ''\n`, 'tkind'],
    'M35-落點拿掉種類檢查': ['replaceTarget.mjs', `        errKind = getKindError(fpFinal, kind)\n        if (errKind !== '') {\n            throw errKind\n        }\n`, ``, 'tkind'],
    'M36-落點拿掉位置檢查': ['replaceTarget.mjs', `        errTar = getTargetError(fpFinal, fpSrc)\n        if (errTar !== '') {\n            throw errTar\n        }\n`, ``, 'tkind'],
    'M37-實體資料夾不認(解壓目標資料夾亦被拒)': ['replaceTarget.mjs', `    if (fsIsFolder(fp)) {\n        return 'folder'\n    }\n`, ``, 'tkind'],
    'M38-解壓目標為檔案時放行': ['replaceTarget.mjs', `if (k === 'none' || k === kind) {`, `if (k === 'none' || k === kind || k === 'file') {`, 'tkind'],
    'M39-連結視為不存在': ['replaceTarget.mjs', `    return 'other'\n}`, `    return 'none'\n}`, 'tkind'],
    'M40-目標含NUL回到typeof判定': ['replaceTarget.mjs', `if (chkPath(fpTar, 'fpTar') !== '') {`, `if (typeof fpTar !== 'string' || fpTar === '') {`, 'tkind'],
    'M41-備份刪除一律以資料夾函數': ['replaceTarget.mjs', `removeQuiet(fpOld, isFolder)`, `removeQuiet(fpOld, true)`],
    'M42-刪除不檢查結果': ['replaceTarget.mjs', `chkFsResult(isFolder ? fsDeleteFolderSafe(p) : fsDeleteFileSafe(p), 'failed to remove')`, `isFolder ? fsDeleteFolderSafe(p) : fsDeleteFileSafe(p)`],
    'M43-暫存不清除': ['replaceTarget.mjs', `    finally {\n        removeQuiet(fdTemp, true)\n    }`, `    finally {\n    }`, 'tkind'],

    //別名繞過(排程第951項②續):來源與目標之位置判定以實體路徑為準
    'M44-位置判定只有字面路徑': ['replaceTarget.mjs', frames, `[[fpTarAbs, fpSrcAbs, cwd]]`, 'alias'],
    'M45-realPathOf不向上找既存上層': ['replaceTarget.mjs', `        catch (err) {\n            let parent = path.dirname(cur)\n            if (parent === cur) {\n                break\n            }\n            rest.push(path.basename(cur))\n            cur = parent\n        }`, `        catch (err) {\n            break\n        }`, 'alias'],
    'M46-inFrame不換算為來源之字面寫法': ['replaceTarget.mjs', `        return path.join(rootAbs, path.relative(rootReal, pReal))`, `        return pAbs`, 'alias'],
    'M47-來源不取實體路徑': ['replaceTarget.mjs', `realPathOf(fpSrcAbs)`, `fpSrcAbs`, 'alias'],
    'M48-工作目錄不取實體路徑': ['replaceTarget.mjs', `realPathOf(cwd)`, `cwd`, 'alias'],
    'M49-目標不取實體路徑': ['replaceTarget.mjs', `realPathOf(fpTarAbs)`, `fpTarAbs`, 'alias'],

    //7z補名後之落點(排除樣式須涵蓋實際落點)
    'M50-落點不補.7z': ['m7z.mjs', `            base += '.7z'`, `            base += ''`, 'land'],
    'M51-排除樣式以目標而非落點組成(回到舊寫法)': ['m7z.mjs', `let landing = inFrame(getLanding(path.resolve(fpTar)), fdSrc)`, `let landing = inFrame(path.resolve(fpTar), fdSrc)`, 'land'],
    'M52-落點不去除Windows尾端點': ['m7z.mjs', `            base = base.replace(/[. ]+$/, '')`, `            base = base`, 'land'],
    'M53-落點一律補.7z': ['m7z.mjs', `        if (!base.includes('.')) {`, `        if (true) {`, 'land'],

    //參數檢測類一律reject固定字串(V16)
    'M54-readOpt回傳Error物件': ['readOpt.mjs', `o.error = msg.startsWith('invalid opt') ? msg : 'invalid opt'`, `o.error = new Error(msg)`, 'inCheck'],
    'M55-mZip.zipFile以Error reject': ['mZip.mjs', `let o = readOpt('w-zip mZip.zipFile', opt, { level: 9 })\n        if (o.error !== '') {\n            return Promise.reject(o.error)`, `let o = readOpt('w-zip mZip.zipFile', opt, { level: 9 })\n        if (o.error !== '') {\n            return Promise.reject(new Error(o.error))`, 'inCheck'],
    'M56-m7z.unzip以Error reject': ['m7z.mjs', `let o = readOpt('w-zip m7z.unzip', opt)\n        if (o.error !== '') {\n            return Promise.reject(o.error)`, `let o = readOpt('w-zip m7z.unzip', opt)\n        if (o.error !== '') {\n            return Promise.reject(new Error(o.error))`, 'inCheck'],
    'M58-本機管理共用不換算為磁碟機形式': ['replaceTarget.mjs', `    return uncLocalToDrive(out)`, `    return out`, 'alias'],
    'M59-管理共用不認127.0.0.1': ['replaceTarget.mjs', `host !== 'localhost' && host !== '127.0.0.1' && host`, `host !== 'localhost' && host`, 'alias'],
    'M60-管理共用不認本機名稱': ['replaceTarget.mjs', `host !== '127.0.0.1' && host !== os.hostname().toLowerCase()`, `host !== '127.0.0.1'`, 'alias'],
    'M61-管理共用不限本機(遠端主機亦換算)': ['replaceTarget.mjs', `if (host !== 'localhost' && host !== '127.0.0.1' && host !== os.hostname().toLowerCase()) {\n        return p\n    }`, ``, 'alias'],
    'M57-mZip.readEntry以Error reject': ['mZip.mjs', `let o = readOpt('w-zip mZip.readEntry', opt, { type: 'text' })\n        if (o.error !== '') {\n            return Promise.reject(o.error)`, `let o = readOpt('w-zip mZip.readEntry', opt, { type: 'text' })\n        if (o.error !== '') {\n            return Promise.reject(new Error(o.error))`, 'inCheck'],
}


//dirSize, 資料夾總大小(位元組)
function dirSize(d) {
    let n = 0
    try {
        for (let x of fs.readdirSync(d, { withFileTypes: true })) {
            let p = path.join(d, x.name)
            n += x.isDirectory() ? dirSize(p) : (x.isFile() ? fs.statSync(p).size : 0)
        }
    }
    catch (err) {}
    return n
}


//killTree, 終止行程樹
function killTree(child) {
    if (process.platform === 'win32') {
        spawnSync('taskkill', ['/F', '/T', '/PID', String(child.pid)], { windowsHide: true })
    }
    else {
        child.kill('SIGKILL')
    }
}


//runIn, 於鏡像根執行測試組spec, 回傳輸出與結束原因
function runIn(fdRoot, spec) {
    return new Promise((resolve) => {
        let text = ''
        let why = ''
        let args = [mocha, '--no-parallel', ...spec.files.map((v) => `test/${v}`), '--timeout', '25000', '--exit']
        if (spec.grep !== '') {
            args.push('--grep', spec.grep)
        }
        let child = spawn(process.execPath, args, { cwd: fdRoot, windowsHide: true })
        child.stdout.on('data', (d) => {
            text += d
        })
        child.stderr.on('data', (d) => {
            text += d
        })
        let tOut = setTimeout(() => {
            why = 'timeout'
            killTree(child)
        }, timeoutMs)
        let tSize = setInterval(() => {
            if (dirSize(fdRoot) > maxBytes) {
                why = 'size limit'
                killTree(child)
            }
        }, 500)
        child.on('close', (code) => {
            clearTimeout(tOut)
            clearInterval(tSize)
            resolve({ code, text, why })
        })
    })
}


//build, 建立鏡像根, srcFrom為原始碼來源資料夾, files為須複製之測試檔
function build(fdRoot, srcFrom, files) {
    fs.rmSync(fdRoot, { recursive: true, force: true })
    fs.mkdirSync(path.join(fdRoot, 'test', 'tools'), { recursive: true })
    fs.cpSync(srcFrom, path.join(fdRoot, 'src'), { recursive: true })
    fs.cpSync('./test/tools', path.join(fdRoot, 'test', 'tools'), { recursive: true })
    for (let f of files) {
        fs.copyFileSync(`./test/${f}`, path.join(fdRoot, 'test', f))
    }
}


//summary, 由mocha輸出彙整
function summary(r) {
    let passing = Number((r.text.match(/(\d+) passing/) || [])[1] || 0)
    let failing = Number((r.text.match(/(\d+) failing/) || [])[1] || 0)
    let pending = Number((r.text.match(/(\d+) pending/) || [])[1] || 0)
    let ids = [...new Set([...r.text.matchAll(/^\s+\d+\) ((?:RT|TG|MZ|ZF|ZD|IC|TK|PA)\d\d[a-z]?) /gm)].map((m) => m[1]))].sort()
    return { passing, failing, pending, ids }
}


//runOne, 以srcFrom之原始碼(可植入變異m)執行測試組, 回傳彙整、結束原因與輸出
async function runOne(id, srcFrom, specName, m) {
    let spec = specs[specName]
    let fdRoot = path.join(fdMut, id)
    build(fdRoot, srcFrom, spec.files)
    if (m !== null) {
        let [file, from, to] = m
        let fp = path.join(fdRoot, 'src', file)
        let code = fs.readFileSync(fp, 'utf8').replaceAll('\r\n', '\n')
        if (code.split(from).length !== 2) {
            throw new Error(`mutant ${id}: pattern not found exactly once: ${from.slice(0, 60)}`)
        }
        fs.writeFileSync(fp, code.replace(from, () => to))
    }
    let t0 = Date.now()
    let r = await runIn(fdRoot, spec)
    fs.rmSync(fdRoot, { recursive: true, force: true })
    let s = summary(r)
    let tail = `passing=${s.passing} failing=${s.failing} pending=${s.pending} 紅燈=[${s.ids.join(',')}]${r.why ? ` (${r.why})` : ''} ${Date.now() - t0}ms`
    return { ...r, ...s, tail }
}


//clean, 移除鏡像根
function clean() {
    fs.rmSync(fdMut, { recursive: true, force: true })
    try {
        fs.rmdirSync('./test/_tmp') //僅於已無其他測試暫存時移除
    }
    catch (err) {}
}


async function main() {
    let args = process.argv.slice(2)
    let srcArg = args.find((v) => v.startsWith('--src='))
    if (srcArg) {
        for (let specName of Object.keys(specs)) {
            let r = await runOne(`PRE-${specName}`, path.resolve(srcArg.slice('--src='.length)), specName, null)
            console.log(`PRE-${specName}: exit=${r.code} ${r.tail}`)
            console.log(r.text)
        }
        clean()
        return
    }
    let only = (args.find((v) => !v.startsWith('--')) || '').split(',').filter((v) => v !== '')
    let list = Object.entries(mutants).filter(([name]) => only.length === 0 || only.includes(name.split('-')[0]))
    if (list.length === 0) {
        throw new Error('no mutant selected')
    }

    //baseline, 未改之src於各組測試須全過
    for (let specName of new Set(list.map(([, m]) => m[3] || 'rt'))) {
        let r = await runOne(`BASE-${specName}`, './src', specName, null)
        console.log(`BASE-${specName}: ${r.tail}`)
        if (r.why !== '' || r.failing > 0 || r.passing === 0) {
            clean()
            console.log(r.text)
            process.exit(2)
        }
    }

    let survived = 0
    for (let [name, m] of list) {
        let r = await runOne(name.split('-')[0], './src', m[3] || 'rt', m)
        let judge = r.why !== '' || r.passing + r.failing === 0 ? 'INCONCLUSIVE' : (r.failing > 0 ? 'KILLED' : 'SURVIVED')
        if (judge !== 'KILLED') {
            survived++
        }
        console.log(`${name}: ${judge} ${r.tail}`)
    }
    clean()
    process.exit(survived === 0 ? 0 : 1)
}


main()
