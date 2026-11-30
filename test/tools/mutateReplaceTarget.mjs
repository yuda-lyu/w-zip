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

let core = `return path.relative(fd, p) === '' || isPathInside(fd, p)`
let site1 = `    if (isSameOrInside(process.cwd(), fpTarAbs)) {\n        return 'unsafe fpTar'\n    }\n`
let site2 = `    if (isSameOrInside(path.resolve(fpSrc), fpTarAbs)) {\n        return 'unsafe fpTar'\n    }\n`
let site3 = `!Array.from(activeTemps).some((fdTemp) => isSameOrInside(p, fdTemp))`
let site4 = `if (!isSameOrInside(fpTarAbs, fdSrc)) {`
let sameTar = `path.relative(fpTarAbs, p) !== ''`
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
}

//mutants, 名稱 -> [檔名, 樣式, 取代文, 測試組(未給為rt)]
let mutants = {
    'M1-回到前綴判定': ['replaceTarget.mjs', core, `let rel = path.relative(fd, p)\n    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))`],
    'M2-拿掉同一路徑': ['replaceTarget.mjs', core, `return isPathInside(fd, p)`],
    'M3-拿掉isPathInside': ['replaceTarget.mjs', core, `return path.relative(fd, p) === ''`],
    'M4-isPathInside引數對調': ['replaceTarget.mjs', core, `return path.relative(fd, p) === '' || isPathInside(p, fd)`],
    'M5-恆為內': ['replaceTarget.mjs', core, `return true`],
    'M6-站點1拿掉工作目錄檢查': ['replaceTarget.mjs', site1, ''],
    'M7-站點2拿掉來源檢查': ['replaceTarget.mjs', site2, ''],
    'M8-站點1引數對調': ['replaceTarget.mjs', `isSameOrInside(process.cwd(), fpTarAbs)`, `isSameOrInside(fpTarAbs, process.cwd())`],
    'M9-站點2引數對調': ['replaceTarget.mjs', `isSameOrInside(path.resolve(fpSrc), fpTarAbs)`, `isSameOrInside(fpTarAbs, path.resolve(fpSrc))`],
    'M10-站點3拿掉暫存排除': ['mZip.mjs', site3, `true`],
    'M11-站點3引數對調': ['mZip.mjs', site3, `!Array.from(activeTemps).some((fdTemp) => isSameOrInside(fdTemp, p))`],
    'M12-站點4不加排除參數': ['m7z.mjs', site4, `if (true) {`],
    'M13-站點4引數對調': ['m7z.mjs', site4, `if (!isSameOrInside(fdSrc, fpTarAbs)) {`],
    'M14-站點4排除條件反向': ['m7z.mjs', site4, `if (isSameOrInside(fpTarAbs, fdSrc)) {`],
    'M15-改回自寫分段比對(行為同,僅接線可抓)': ['replaceTarget.mjs', core, `let rel = path.relative(fd, p)\n    return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel))`],
    'M16-既有目標回到字串比較': ['mZip.mjs', sameTar, `p !== fpTarAbs`, 'zipTar'],
    'M17-拿掉既有目標排除': ['mZip.mjs', sameTar, `true`, 'zipTar'],
    'M18-交給7z之來源拿掉path.resolve': ['m7z.mjs', src7z, `fpSrc, //`, 'src7z'],
    'M19-資料夾根目錄名回到原字串': ['mZip.mjs', bnRoot, `let bn = path.basename(fpSrc)`, 'zipName'],
    'M20-根目錄來源仍加根目錄項': ['mZip.mjs', bnEmpty, `if (true) {`, 'zipName'],
    'M21-單檔項目名回到原字串': ['mZip.mjs', bnFile, `addFile(zipWriter, path.basename(fpSrc), fpSrc)`, 'zipName'],
    'M22-交給7z之壓縮檔路徑拿掉path.resolve': ['m7z.mjs', unz7z, `fpSrc,\n                '-o'`, 'unz7z'],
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
    let ids = [...new Set([...r.text.matchAll(/^\s+\d+\) ((?:RT|TG|MZ|ZF|ZD)\d\d) /gm)].map((m) => m[1]))].sort()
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
