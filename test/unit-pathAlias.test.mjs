import fs from 'fs'
import os from 'os'
import path from 'path'
import assert from 'assert'
import { execSync } from 'child_process'
import wz from '../src/WZip.mjs'
import { getTargetError, inFrame, realPathOf, uncLocalToDrive } from '../src/replaceTarget.mjs'
import { has7z, isWsemiBefore, buildSrcTree, zipEntries, getRejection, errMsg, snapOf, treeOf } from './tools/helpers.mjs'


//規格來源: 主控派工(排程第951項②續,裁示1甲)與規則帳本R10「位置判定一律以實體路徑為準」: 來源與目標之祖先為連結(junction、符號連結)(及8.3短名、本機管理共用)之別名,不得使「目標不得為來源或來源之上層、工作目錄或其上層」之判定被繞過; 位置判定含目標安全檢查(getTargetError)、zipFolder之暫存與既有目標排除、m7z之排除參數
//所有破壞性探測皆於本測試自建之夾具資料夾(test/_tmp/pathAlias)內建立連結與檔案, 結束時先拆連結再刪夾具, 不以repo既有檔案為對象
describe('pathAlias', function() {

    let fdTmp = './test/_tmp/pathAlias'
    let seq = 0

    let MSG_UNSAFE = 'unsafe fpTar'

    //rmTree, 先拆除夾具內之目錄連結(只拆連結, 不動所指處)再遞迴刪除
    let rmTree = (fd) => {
        if (!fs.existsSync(fd) && !fs.existsSync(path.dirname(fd))) {
            return
        }
        let walk = (d) => {
            let es = []
            try {
                es = fs.readdirSync(d, { withFileTypes: true })
            }
            catch (err) {
                return
            }
            for (let e of es) {
                let p = path.join(d, e.name)
                if (e.isSymbolicLink()) {
                    try {
                        fs.rmdirSync(p)
                    }
                    catch (err) {
                        fs.unlinkSync(p)
                    }
                }
                else if (e.isDirectory()) {
                    walk(p)
                }
            }
        }
        walk(fd)
        fs.rmSync(fd, { recursive: true, force: true })
    }

    //mkJunction, 建立指向實體資料夾之目錄連結(Windows為junction, 不需系統管理員); 無建立權限時回傳null
    let mkJunction = (fdReal, link) => {
        try {
            fs.symlinkSync(path.resolve(fdReal), path.resolve(link), 'junction')
            return link
        }
        catch (err) {
            return null
        }
    }

    //mkCase, 建立一個案之夾具: base/real/{src/a.zip, src/keep.txt, other.zip, data/...}, base/link與base/link2皆為指向base/real之連結; 連結無法建立時回傳null
    let mkCase = async (id) => {
        let base = path.resolve(`${fdTmp}/c${seq++}_${id}`) //絕對路徑: 部分案(PA06)於案內切換工作目錄
        let real = `${base}/real`
        fs.mkdirSync(`${real}/src`, { recursive: true })
        fs.writeFileSync(`${real}/src/keep.txt`, `keep-${id}`)
        fs.writeFileSync(`${real}/seed.txt`, `seed-${id}`)
        await wz.mZip.zipFile(`${real}/seed.txt`, `${real}/src/a.zip`)
        await wz.mZip.zipFile(`${real}/seed.txt`, `${real}/other.zip`)
        buildSrcTree(`${real}/data`)
        let link = mkJunction(real, `${base}/link`)
        let link2 = mkJunction(real, `${base}/link2`)
        if (link === null || link2 === null) {
            return null
        }
        return { base, real, link, link2 }
    }

    //shortOf, 取Windows 8.3短名路徑(磁碟區未啟用短名或非Windows時回傳null)
    let shortOf = (p) => {
        if (process.platform !== 'win32') {
            return null
        }
        try {
            let out = execSync(`for %I in ("${path.resolve(p)}") do @echo %~sI`, { shell: 'cmd.exe', encoding: 'buffer', windowsHide: true })
            let s = new TextDecoder('big5').decode(out).trim()
            return fs.existsSync(s) && s.toLowerCase() !== path.resolve(p).toLowerCase() ? s : null
        }
        catch (err) {
            return null
        }
    }

    //listWzip, 列出資料夾內暫存或備份(名稱含.wzip-)之項目(遞迴, 不跟進連結)
    let listWzip = (fd) => {
        let r = []
        let walk = (d) => {
            for (let e of fs.readdirSync(d, { withFileTypes: true })) {
                if (e.name.includes('.wzip-')) {
                    r.push(path.join(d, e.name))
                }
                if (e.isDirectory() && !e.isSymbolicLink()) {
                    walk(path.join(d, e.name))
                }
            }
        }
        walk(fd)
        return r
    }

    before(function() {
        rmTree(fdTmp)
        fs.mkdirSync(fdTmp, { recursive: true })
    })

    after(function() {
        rmTree(fdTmp)
        try {
            fs.rmdirSync('./test/_tmp') //僅於已無其他測試暫存時移除
        }
        catch (err) {}
    })

    //unzip入口: 目標定義為資料夾; 來源a.zip為合法zip(m7z亦可解), 拒絕發生於起7z之前
    let unzipFuns = {
        'mZip.unzip': (s, t) => wz.mZip.unzip(s, t),
        'm7z.unzip': (s, t) => wz.m7z.unzip(s, t),
    }

    //壓縮入口
    let zipFileFuns = {
        'mZip.zipFile': (s, t) => wz.mZip.zipFile(s, t),
        'm7z.zipFile': (s, t) => wz.m7z.zipFile(s, t),
    }
    let zipFolderFuns = {
        'mZip.zipFolder': (s, t) => wz.mZip.zipFolder(s, t),
        'm7z.zipFolder': (s, t) => wz.m7z.zipFolder(s, t),
    }

    //expectUnsafe, 呼叫須reject為unsafe fpTar, 且夾具整個樹(含連結)逐位元不變
    let expectUnsafe = async (c, label, fun) => {
        let before = snapOf(c.base)
        let err = await getRejection(fun())
        assert.strict.equal(errMsg(err), MSG_UNSAFE, label)
        assert.strict.deepEqual(snapOf(c.base), before, `${label}: 夾具須逐位元不變`)
        assert.strict.deepEqual(listWzip(c.base), [], `${label}: 無暫存或備份`)
    }

    describe('位置判定(目標不得為來源或來源之上層、工作目錄或其上層)', function() {

        //規格: 目標之祖先為連結, 實體上包含來源 ⇒ reject unsafe fpTar, 來源與同夾之檔不變(實測修前: 來源被刪)
        it('PA01 目標側別名: 目標以連結路徑指向來源之上層時reject', async function() {
            let c = await mkCase('pa01')
            if (c === null) {
                this.skip()
            }
            for (let [name, fun] of Object.entries(unzipFuns)) {
                await expectUnsafe(c, name, () => fun(`${c.real}/src/a.zip`, `${c.link}/src`))
                await expectUnsafe(c, `${name} 目標即來源`, () => fun(`${c.real}/src/a.zip`, `${c.link}/src/a.zip`))
            }
        })

        //規格: 來源之祖先為連結, 目標以實體路徑給 ⇒ 同上
        it('PA02 來源側別名: 來源以連結路徑給定而目標為其實體上層時reject', async function() {
            let c = await mkCase('pa02')
            if (c === null) {
                this.skip()
            }
            for (let [name, fun] of Object.entries(unzipFuns)) {
                await expectUnsafe(c, name, () => fun(`${c.link}/src/a.zip`, `${c.real}/src`))
            }
        })

        it('PA03 兩側皆別名: 來源與目標各以不同連結路徑給定時reject', async function() {
            let c = await mkCase('pa03')
            if (c === null) {
                this.skip()
            }
            for (let [name, fun] of Object.entries(unzipFuns)) {
                await expectUnsafe(c, name, () => fun(`${c.link}/src/a.zip`, `${c.link2}/src`))
            }
        })

        //規格: 8.3短名為同一實體路徑之另一種寫法(磁碟區未啟用短名時略過)
        it('PA04 8.3短名: 目標以短名路徑給定時reject', async function() {
            let c = await mkCase('pa04')
            if (c === null) {
                this.skip()
            }
            let sr = shortOf(c.real)
            if (sr === null) {
                this.skip()
            }
            for (let [name, fun] of Object.entries(unzipFuns)) {
                await expectUnsafe(c, name, () => fun(`${c.real}/src/a.zip`, `${sr}/src`))
            }
            for (let [name, fun] of Object.entries(zipFileFuns)) {
                await expectUnsafe(c, `${name} 目標為來源上層`, () => fun(`${c.real}/src/keep.txt`, `${sr}/src`))
            }
            for (let [name, fun] of Object.entries(zipFolderFuns)) {
                await expectUnsafe(c, `${name} 目標即來源`, () => fun(`${c.real}/src`, `${sr}/src`))
            }
        })

        //規格: 本機管理共用(\\localhost\C$\…)為同一實體位置之另一種寫法(fs.realpathSync.native不換算SMB回環, 由uncLocalToDrive換算); 本機無此共用或無權存取時略過
        it('PA04b 本機管理共用: 目標或來源以\\\\localhost\\X$路徑給定時reject', async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let c = await mkCase('pa04b')
            if (c === null) {
                this.skip()
            }
            let real = path.resolve(c.real)
            let n = 0
            for (let host of ['localhost', '127.0.0.1', os.hostname()]) {
                let unc = `\\\\${host}\\${real[0]}$${real.slice(2)}`
                if (!fs.existsSync(`${unc}\\src\\a.zip`)) {
                    continue //該主機名稱之管理共用於本機不可用(依網路與共用設定而異)
                }
                n++
                for (let [name, fun] of Object.entries(unzipFuns)) {
                    await expectUnsafe(c, `${host} ${name} 目標別名`, () => fun(`${c.real}/src/a.zip`, `${unc}\\src`))
                    await expectUnsafe(c, `${host} ${name} 來源別名`, () => fun(`${unc}\\src\\a.zip`, `${c.real}/src`))
                }
                for (let [name, fun] of Object.entries(zipFileFuns)) {
                    await expectUnsafe(c, `${host} ${name} 目標為來源上層`, () => fun(`${c.real}/src/keep.txt`, `${unc}\\src`))
                    await expectUnsafe(c, `${host} ${name} 來源別名、目標即來源`, () => fun(`${unc}\\src\\keep.txt`, `${c.real}/src/keep.txt`))
                }
                for (let [name, fun] of Object.entries(zipFolderFuns)) {
                    await expectUnsafe(c, `${host} ${name} 目標即來源`, () => fun(`${c.real}/src`, `${unc}\\src`))
                    await expectUnsafe(c, `${host} ${name} 來源別名、目標即來源`, () => fun(`${unc}\\src`, `${c.real}/src`))
                }
            }
            if (n === 0) {
                this.skip()
            }
        })

        //規格: 壓縮目標實體上即來源(檔案或資料夾)、或為來源之上層 ⇒ reject unsafe fpTar(先於種類檢查)
        it('PA05 壓縮目標或來源以別名給定時, 目標即來源或來源之上層時reject', async function() {
            let c = await mkCase('pa05')
            if (c === null) {
                this.skip()
            }
            for (let [name, fun] of Object.entries(zipFileFuns)) {
                await expectUnsafe(c, `${name} 目標即來源`, () => fun(`${c.real}/src/keep.txt`, `${c.link}/src/keep.txt`))
                await expectUnsafe(c, `${name} 目標為來源上層`, () => fun(`${c.real}/src/keep.txt`, `${c.link}/src`))
                await expectUnsafe(c, `${name} 來源別名、目標即來源`, () => fun(`${c.link}/src/keep.txt`, `${c.real}/src/keep.txt`))
                await expectUnsafe(c, `${name} 來源別名、目標為來源上層`, () => fun(`${c.link}/src/keep.txt`, `${c.real}/src`))
                await expectUnsafe(c, `${name} 兩側別名、目標即來源`, () => fun(`${c.link}/src/keep.txt`, `${c.link2}/src/keep.txt`))
            }
            for (let [name, fun] of Object.entries(zipFolderFuns)) {
                await expectUnsafe(c, `${name} 目標即來源`, () => fun(`${c.real}/src`, `${c.link}/src`))
                await expectUnsafe(c, `${name} 目標為來源上層`, () => fun(`${c.real}/src`, `${c.link}`))
                await expectUnsafe(c, `${name} 來源別名、目標即來源`, () => fun(`${c.link}/src`, `${c.real}/src`))
                await expectUnsafe(c, `${name} 來源別名、目標為來源上層`, () => fun(`${c.link}/src`, `${c.real}`))
                await expectUnsafe(c, `${name} 兩側別名、目標即來源`, () => fun(`${c.link}/src`, `${c.link2}/src`))
            }
        })

        //規格: 目標實體上為工作目錄或其上層 ⇒ reject unsafe fpTar
        it('PA06 工作目錄別名: 目標以連結路徑指向目前工作目錄時reject', async function() {
            let c = await mkCase('pa06')
            if (c === null) {
                this.skip()
            }
            let cwd0 = process.cwd()
            fs.mkdirSync(`${c.real}/sub`, { recursive: true })
            fs.writeFileSync(`${c.real}/sub/inner.txt`, 'inner')
            let src = path.resolve(`${c.real}/other.zip`)
            //方向1: 工作目錄以實體路徑、目標以連結路徑; 方向2: 工作目錄以連結路徑(chdir進連結)、目標以實體路徑
            for (let [label, cwdTo, tar] of [
                ['目標別名', path.resolve(`${c.real}/sub`), path.resolve(`${c.link}/sub`)],
                ['工作目錄別名', path.resolve(`${c.link}/sub`), path.resolve(`${c.real}/sub`)],
            ]) {
                process.chdir(cwdTo)
                try {
                    if (process.platform === 'win32') { //Windows下chdir進連結後cwd保持連結寫法(此前提不成立時本案失去鑑別力); POSIX之getcwd會解析符號連結, 此方向退化為目標即工作目錄(仍須reject)
                        assert.strict.equal(process.cwd().toLowerCase(), cwdTo.toLowerCase(), `${label}: 前提(工作目錄保持為給定之寫法)`)
                    }
                    for (let [name, fun] of Object.entries(unzipFuns)) {
                        await expectUnsafe(c, `${name} ${label}`, () => fun(src, tar))
                    }
                    for (let [name, fun] of Object.entries(zipFileFuns)) {
                        await expectUnsafe(c, `${name} ${label}`, () => fun(path.resolve(`${c.real}/seed.txt`), tar))
                    }
                    for (let [name, fun] of Object.entries(zipFolderFuns)) {
                        await expectUnsafe(c, `${name} ${label}`, () => fun(path.resolve(`${c.real}/data`), tar))
                    }
                }
                finally {
                    process.chdir(cwd0)
                }
            }
        })

    })

    describe('對照: 別名與來源無包含關係時照常運作', function() {

        //規格: 有效輸入之產物與項目名不變(別名只用於判定位置, 不改變落點)
        it('PA07 目標以連結路徑給定但與來源互不包含時解壓與壓縮照常', async function() {
            let c = await mkCase('pa07')
            if (c === null) {
                this.skip()
            }
            await wz.mZip.unzip(`${c.real}/other.zip`, `${c.link}/outA`)
            assert.strict.equal(fs.readFileSync(`${c.real}/outA/seed.txt`, 'utf8'), 'seed-pa07')
            await wz.mZip.zipFile(`${c.real}/seed.txt`, `${c.link}/z1.zip`)
            await wz.mZip.zipFolder(`${c.real}/data`, `${c.link}/z2.zip`)
            assert.deepStrictEqual((await zipEntries(`${c.real}/z1.zip`)).map((e) => e.filename), ['seed.txt'])
            assert.ok((await zipEntries(`${c.real}/z2.zip`)).some((e) => e.filename === 'data/a.txt'))
            if (has7z()) {
                await wz.m7z.unzip(`${c.real}/other.zip`, `${c.link}/outB`)
                assert.strict.equal(fs.readFileSync(`${c.real}/outB/seed.txt`, 'utf8'), 'seed-pa07')
                await wz.m7z.zipFolder(`${c.real}/data`, `${c.link}/z3.7z`)
                assert.ok(fs.statSync(`${c.real}/z3.7z`).isFile())
            }
        })

    })

    describe('實體路徑讀不到時不退回字面路徑(R15)', function() {

        let MSG_STATE = 'can not read the state of fpTar'

        //withRealFail, 執行fun期間使realPathOf(位置判定)對hit(絕對路徑, 呼叫堆疊)為真者之fs.realpathSync.native拋code(可為函數, 以絕對路徑取得該層之碼), 其他呼叫照舊; 回傳{ r, hits }, hits為命中次數(為0即斷言無效)
        let withRealFail = async (hit, code, fun) => {
            let native0 = fs.realpathSync.native
            let hits = 0
            fs.realpathSync.native = (p, ...args) => {
                let stack = new Error('site').stack
                let abs = path.resolve(String(p))
                if (/at realPathOf /.test(stack) && hit(abs, stack)) {
                    hits++
                    let cd = typeof code === 'function' ? code(abs) : code
                    throw Object.assign(new Error(`${cd}: injected, realpath '${p}'`), { code: cd, path: String(p) })
                }
                return native0(p, ...args)
            }
            try {
                let r = await fun().then((v) => ({ ok: v }), (err) => ({ err }))
                return { r, hits }
            }
            finally {
                fs.realpathSync.native = native0
            }
        }

        //expectUnreadable, 呼叫須以固定訊息(不帶路徑)reject並帶原錯誤碼(m7z.unzip之reject為字串, 只有訊息), 且夾具整個樹(含連結)逐位元不變
        let expectUnreadable = async (c, label, hit, code, fun) => {
            let before = snapOf(c.base)
            let { r, hits } = await withRealFail(hit, code, fun)
            assert.ok(hits >= 1, `${label}: 注入未命中`)
            assert.ok(r.err !== undefined, `${label}: 應reject`)
            if (typeof r.err === 'string') {
                assert.strict.equal(r.err, `Error: ${MSG_STATE}`, label)
            }
            else {
                assert.ok(r.err instanceof Error, label)
                assert.strict.equal(r.err.message, MSG_STATE, label)
                assert.strict.equal(r.err.code, code, label)
            }
            assert.strict.deepEqual(snapOf(c.base), before, `${label}: 夾具(含來源)須逐位元不變`)
        }

        //規格: R15「位置判定所需之實體路徑讀不到者reject'can not read the state of fpTar', 不退回字面路徑」: 目標與來源為同一項目(或其上層)之別名時, 字面路徑看不出來, 放行即以產物蓋掉來源
        it('PA12 來源與目標為別名而連結側之實體路徑讀不到時reject固定訊息, 來源逐位元不變, 恢復後判為unsafe', async function() {
            this.timeout(120000)
            let c = await mkCase('pa12')
            if (c === null) {
                this.skip()
            }
            let calls = []
            for (let [name, fun] of Object.entries(zipFileFuns)) {
                calls.push([`${name} 目標別名、目標即來源`, () => fun(`${c.real}/src/keep.txt`, `${c.link}/src/keep.txt`)])
                calls.push([`${name} 來源別名、目標即來源`, () => fun(`${c.link}/src/keep.txt`, `${c.real}/src/keep.txt`)])
            }
            for (let [name, fun] of Object.entries(zipFolderFuns)) {
                calls.push([`${name} 目標別名、目標即來源`, () => fun(`${c.real}/src`, `${c.link}/src`)])
            }
            for (let [name, fun] of Object.entries(unzipFuns)) {
                calls.push([`${name} 目標別名、目標為來源上層`, () => fun(`${c.real}/src/a.zip`, `${c.link}/src`)])
            }
            let fdLink = path.resolve(c.link)
            for (let [label, fun] of calls) {
                for (let code of ['EPERM', 'EBUSY', 'EMFILE']) {
                    await expectUnreadable(c, `${label} ${code}`, (p) => p === fdLink || p.startsWith(fdLink + path.sep), code, fun)
                }
                await expectUnsafe(c, `${label} 恢復後`, fun)
            }
        })

        //規格: 同PA12; 工作目錄之實體路徑讀不到者, 「目標不得為工作目錄或其上層」無從判定, 同樣reject
        it('PA13 工作目錄之實體路徑讀不到時reject固定訊息且不寫出, 恢復後照常產出', async function() {
            let c = await mkCase('pa13')
            if (c === null) {
                this.skip()
            }
            let cwd = process.cwd()
            let tar = `${c.base}/new/out.zip`
            await expectUnreadable(c, 'mZip.zipFile', (p) => p === cwd, 'EPERM', () => wz.mZip.zipFile(`${c.real}/seed.txt`, tar))
            await wz.mZip.zipFile(`${c.real}/seed.txt`, tar)
            assert.deepStrictEqual((await zipEntries(tar)).map((e) => e.filename), ['seed.txt'])
        })

        //規格: 同PA12; 壓縮時排除「位於來源內之既有目標」(inFrame)所需之實體路徑讀不到者, 不得當成目標不在來源內而把舊壓縮檔收進新檔: reject, 既有目標不變, 暫存清除; 判定須目標與來源兩者之實體路徑, 各自讀不到皆同
        it('PA14 列舉來源時目標或來源之實體路徑讀不到則reject, 既有目標不變且無暫存', async function() {
            this.timeout(120000)
            let c = await mkCase('pa14')
            if (c === null) {
                this.skip()
            }
            let fdLink = path.resolve(c.link)
            let fdSrc = path.resolve(`${c.real}/data`)
            for (let [name, fun] of Object.entries(zipFolderFuns)) {
                if (name === 'm7z.zipFolder' && !has7z()) {
                    continue
                }
                fs.writeFileSync(`${c.real}/data/old.zip`, 'existing')
                for (let [side, hit] of [
                    ['目標', (p) => p.startsWith(fdLink + path.sep)],
                    ['來源', (p) => p === fdSrc], //目標以連結路徑給定, 其各層皆不等於來源之字面路徑
                ]) {
                    await expectUnreadable(c, `${name} ${side}`, (p, stack) => /at inFrame /.test(stack) && hit(p), 'EBUSY', () => fun(`${c.real}/data`, `${c.link}/data/old.zip`))
                }
                assert.strict.equal(fs.readFileSync(`${c.real}/data/old.zip`, 'utf8'), 'existing', name)
                await fun(`${c.real}/data`, `${c.link}/data/old.zip`)
                assert.strict.equal(fs.readFileSync(`${c.real}/data/old.zip`).subarray(0, 2).toString('latin1'), 'PK', name)
            }
        })

        //規格: R15「只有不存在(ENOENT、ENOTDIR)與換算不出磁碟機形式(EISDIR)才往上層退」, 其餘一律讀不到; UNKNOWN之錯誤碼自wsemi 1.9.128起才由chkFsResult帶出, 之前只有訊息
        it('PA15 realPathOf依錯誤碼決定往上層退或拋固定訊息', async function() {
            let c = await mkCase('pa15')
            if (c === null) {
                this.skip()
            }
            let tar = `${c.link}/data/x.zip` //不存在, 第一層本即ENOENT
            let abs = path.resolve(`${c.link}/data`)
            let run = (code) => withRealFail((p) => p === abs, code, async () => realPathOf(tar))
            let exp = path.join(fs.realpathSync.native(c.real), 'data', 'x.zip')
            for (let code of ['ENOENT', 'ENOTDIR', 'EISDIR']) {
                let { r, hits } = await run(code)
                assert.strict.equal(hits, 1, code)
                assert.strict.equal(r.ok, exp, code)
            }
            for (let code of ['EPERM', 'EBUSY', 'EMFILE', 'ENFILE', 'EACCES', 'ELOOP', 'ENAMETOOLONG', 'EIO', 'UNKNOWN']) {
                let { r, hits } = await run(code)
                assert.strict.equal(hits, 1, code)
                assert.strict.equal(errMsg(r.err), MSG_STATE, code)
                assert.strict.equal(r.err.code, code === 'UNKNOWN' && isWsemiBefore('1.9.128') ? undefined : code, code)
            }
        })

        //規格: 同PA15(真檔案系統): Windows之裝置命名空間、磁碟區與延伸前綴三種寫法之根換算不出(EISDIR), 回傳其絕對路徑; 其下之項目換算為磁碟機形式
        it('PA16 三種寫法之磁碟根回傳其絕對路徑, 其下之項目換算為磁碟機形式', function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let abs = path.resolve('.')
            let drive = path.parse(abs).root
            let guid = ''
            try {
                guid = execSync(`mountvol ${drive} /L`, { encoding: 'utf8', windowsHide: true, timeout: 10000 }).trim()
            }
            catch (err) {}
            let roots = [`\\\\.\\${drive}`, `\\\\?\\${drive}`]
            if (guid.startsWith('\\\\?\\Volume{')) {
                roots.push(guid)
            }
            for (let root of roots) {
                assert.throws(() => fs.realpathSync.native(root), { code: 'EISDIR' }, `前提: ${root}`)
                assert.strict.equal(realPathOf(root), path.resolve(root)) //path.resolve去掉其尾端之分隔符號
                assert.strict.equal(realPathOf(path.join(root, path.relative(drive, abs), 'none.zip')), path.join(fs.realpathSync.native(abs), 'none.zip'), root)
            }
        })

        //規格: R10「realpath回ENOENT之層以lstat確認」: 不存在與既存而換算不出(如無磁碟機代號之磁碟區內之項目)者往上層退, lstat亦讀不到者無從得知是否存在, 同讀不到
        it('PA17 實體路徑回ENOENT之層以lstat確認: 不存在或既存者往上層退, 讀不到者拋固定訊息', async function() {
            let c = await mkCase('pa17')
            if (c === null) {
                this.skip()
            }
            let tar = `${c.link}/data/x.zip`
            let abs = path.resolve(`${c.link}/data`)
            let exp = path.join(fs.realpathSync.native(c.real), 'data', 'x.zip')
            let lstat0 = fs.lstatSync
            for (let [code, isUp] of [['', true], ['ENOENT', true], ['ENOTDIR', true], ['EISDIR', true], ['EPERM', false], ['EBUSY', false], ['EMFILE', false]]) {
                let n = 0
                fs.lstatSync = (p, ...args) => {
                    if (path.resolve(String(p)) === abs && /at realPathOf /.test(new Error('site').stack)) {
                        n++
                        if (code !== '') { //空字串為真實之lstat(該層既存)
                            throw Object.assign(new Error(`${code}: injected, lstat '${p}'`), { code, path: String(p) })
                        }
                    }
                    return lstat0(p, ...args)
                }
                try {
                    let { r, hits } = await withRealFail((p) => p === abs, 'ENOENT', async () => realPathOf(tar))
                    assert.strict.deepEqual([hits, n], [1, 1], `${code}: 注入次數`)
                    if (isUp) {
                        assert.strict.equal(r.ok, exp, code)
                    }
                    else {
                        assert.strict.equal(errMsg(r.err), MSG_STATE, code)
                        assert.strict.equal(r.err.code, code)
                    }
                }
                finally {
                    fs.lstatSync = lstat0
                }
            }
        })

        //規格: R10「已遇過換算不出之層(EISDIR)者, 其上層不論何種錯誤碼皆照舊往上層退, 退至根仍取不到者回傳字面路徑」: 無磁碟機代號之磁碟區(如磁碟區陰影複製)以裝置命名空間之寫法給定時, 根之上層不是資料夾(EBADF), 不得使該來源整個不能壓縮; 根以下讀不到者仍為讀不到
        //無該種磁碟區之環境以替身為之: 以fdRoot為根之路徑對應至夾具內之c.real, 錯誤碼同Windows 11對無磁碟機代號之磁碟區實測者
        it('PA18 裝置命名空間之磁碟區根之上層讀不到時回傳字面路徑, 以該寫法之檔案為來源可壓縮; 根以下讀不到者仍拋固定訊息', async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let c = await mkCase('pa18')
            if (c === null) {
                this.skip()
            }
            let fdDev = '\\\\?\\GLOBALROOT\\Device'
            let fdRoot = `${fdDev}\\WZipNoSuchVolume`
            let real = path.resolve(c.real)
            let codeDev = 'EBADF'
            let codeLow = '' //非空字串時, 根以下之資料夾data讀不到
            let fail = (code, p) => {
                throw Object.assign(new Error(`${code}: injected '${p}'`), { code, path: String(p) })
            }
            let isDev = (p) => typeof p === 'string' && p.startsWith('\\\\?\\GLOBALROOT\\') //含fdDev之上層(不存在)
            let holders = [[fs, 'lstatSync'], [fs, 'statSync'], [fs, 'existsSync'], [fs.promises, 'open']]
            let origins = holders.map(([o, k]) => o[k])
            let native0 = fs.realpathSync.native
            holders.forEach(([o, k], i) => {
                o[k] = (p, ...args) => {
                    if (isDev(p) && p.startsWith(`${fdRoot}\\`)) {
                        return origins[i].call(o, path.join(real, p.slice(fdRoot.length)), ...args)
                    }
                    return origins[i].call(o, p, ...args)
                }
            })
            fs.realpathSync.native = (p, ...args) => {
                if (!isDev(p)) {
                    return native0(p, ...args)
                }
                if (codeLow !== '' && p === `${fdRoot}\\data`) {
                    fail(codeLow, p)
                }
                return fail(p === fdRoot ? 'EISDIR' : (p === fdDev ? codeDev : 'ENOENT'), p)
            }
            try {
                for (codeDev of ['EBADF', 'EPERM', 'EINVAL', 'ENOENT', 'UNKNOWN']) {
                    for (let p of [fdRoot, `${fdRoot}\\seed.txt`, `${fdRoot}\\data\\none.zip`]) {
                        assert.strict.equal(realPathOf(p), p, `${codeDev} ${p}`)
                    }
                }
                codeDev = 'EBADF'
                let tar = `${c.base}/new/out.zip`
                await wz.mZip.zipFile(`${fdRoot}\\seed.txt`, tar)
                assert.deepStrictEqual((await zipEntries(tar)).map((e) => [e.filename, e.uncompressedSize]), [['seed.txt', 'seed-pa18'.length]])
                codeLow = 'EPERM'
                assert.throws(() => realPathOf(`${fdRoot}\\data\\none.zip`), { message: MSG_STATE, code: 'EPERM' })
            }
            finally {
                holders.forEach(([o, k], i) => {
                    o[k] = origins[i]
                })
                fs.realpathSync.native = native0
            }
        })

        //規格: R15; 裝置命名空間寫法之目標換算為磁碟機形式(toDriveForm)時讀不到者, 不得以未換算之寫法續行(該寫法之暫存與備份刪不掉而殘留)
        it('PA19 裝置命名空間寫法之目標換算為磁碟機形式時讀不到則reject固定訊息, 既有目標不變, 恢復後照常取代', async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let c = await mkCase('pa19')
            if (c === null) {
                this.skip()
            }
            let fpOld = path.resolve(`${c.real}/old.zip`)
            fs.writeFileSync(fpOld, 'existing')
            let fun = () => wz.mZip.zipFile(`${c.real}/seed.txt`, `\\\\.\\${fpOld}`)
            await expectUnreadable(c, 'mZip.zipFile', (p, stack) => /at toDriveForm /.test(stack), 'EPERM', fun)
            await fun()
            assert.deepStrictEqual((await zipEntries(fpOld)).map((e) => e.filename), ['seed.txt'])
            assert.strict.deepEqual(listWzip(c.base), [])
        })

        //規格: R10「已遇過換算不出之層(EISDIR)者, 其上層不論何種錯誤碼(含再次EISDIR與往上退之清單以外者)皆照舊往上層退且ENOENT不再以lstat確認; 未遇過者, 清單以外之錯誤碼為讀不到」: 由下而上逐層給定錯誤碼, 其上為連結
        it('PA20 換算不出之層以上不論何種錯誤碼皆照舊往上層退至換算得出者, 未遇過換算不出之層者仍為讀不到', async function() {
            let c = await mkCase('pa20')
            if (c === null) {
                this.skip()
            }
            let tar = path.resolve(`${c.link}/p/q/r.txt`) //不存在之三層
            let layers = [tar, path.dirname(tar), path.dirname(path.dirname(tar))]
            let exp = path.join(fs.realpathSync.native(c.real), 'p', 'q', 'r.txt')
            let lstat0 = fs.lstatSync
            for (let [codes, r0, checked] of [
                [['EISDIR', 'EISDIR', 'EISDIR'], exp, []],
                [['EISDIR', 'ENOENT', 'ENOTDIR'], exp, []],
                [['ENOENT', 'EISDIR', 'ENOENT'], exp, [layers[0]]],
                [['EISDIR', 'EISDIR', 'EBADF'], exp, []],
                [['EISDIR', 'ENOENT', 'EPERM'], exp, []],
                [['ENOTDIR', 'EISDIR', 'UNKNOWN'], exp, []],
                [['EISDIR', 'EPERM', 'ENOENT'], exp, []], //清單以外者之上層仍取不到, 照舊往上
                [['EISDIR', 'EPERM', 'EBUSY'], exp, []], //連續兩層皆為清單以外者, 仍照舊往上
                [['ENOENT', 'ENOTDIR', 'EPERM'], null, [layers[0]]], //未遇過EISDIR, 仍為讀不到
            ]) {
                let label = codes.join(',')
                let lstats = []
                fs.lstatSync = (p, ...args) => {
                    if (/at realPathOf /.test(new Error('site').stack)) {
                        lstats.push(path.resolve(String(p)))
                    }
                    return lstat0(p, ...args)
                }
                try {
                    let { r, hits } = await withRealFail((p) => layers.includes(p), (p) => codes[layers.indexOf(p)], async () => realPathOf(tar))
                    assert.strict.equal(hits, 3, `${label}: 注入次數`)
                    if (r0 === null) {
                        assert.strict.deepEqual([errMsg(r.err), r.err.code], [MSG_STATE, 'EPERM'], label)
                    }
                    else {
                        assert.strict.equal(r.ok, r0, label)
                    }
                    assert.strict.deepEqual(lstats, checked, `${label}: 以lstat確認之層`)
                }
                finally {
                    fs.lstatSync = lstat0
                }
            }
        })

        //expectAliasUnsafe, c.real之各種寫法(實體、兩連結、8.3短名、裝置命名空間、磁碟區)兩兩為來源側與目標側, 使hit之各層取實體路徑時拋code; cellsOf(來源側, 目標側)所列之[入口, 來源, 目標]皆須reject為unsafe fpTar且夾具逐位元不變
        //各格先以getTargetError(唯讀判定)斷言, 通過才執行整個呼叫: 判定有誤時不致真的寫出
        let expectAliasUnsafe = async (c, hit, code, cellsOf) => {
            let forms = { real: path.resolve(c.real), link: path.resolve(c.link), link2: path.resolve(c.link2) }
            let short = shortOf(c.real)
            if (short !== null) {
                forms.short = short
            }
            if (process.platform === 'win32') {
                forms.dot = `\\\\.\\${forms.real}`
                let drive = path.parse(forms.real).root
                let guid = ''
                try {
                    guid = execSync(`mountvol ${drive} /L`, { encoding: 'utf8', windowsHide: true, timeout: 10000 }).trim()
                }
                catch (err) {}
                if (guid.startsWith('\\\\?\\Volume{')) {
                    forms.guid = path.join(guid, path.relative(drive, forms.real))
                }
            }
            let n = 0
            for (let [a, fdA] of Object.entries(forms)) {
                for (let [b, fdB] of Object.entries(forms)) {
                    if (a === b) {
                        continue
                    }
                    for (let [funs, src, tar] of cellsOf(fdA, fdB)) {
                        let { r, hits } = await withRealFail(hit, code, async () => getTargetError(tar, src))
                        assert.ok(hits >= 3, `${a}>${b}: 注入次數`)
                        assert.strict.equal(r.ok, MSG_UNSAFE, `${a}>${b} ${Object.keys(funs)[0]}: 判定`)
                        for (let [name, fun] of Object.entries(funs)) {
                            let label = `${a}>${b} ${name}`
                            let w = await withRealFail(hit, code, () => expectUnsafe(c, label, () => fun(src, tar)))
                            assert.strict.equal(w.r.err, undefined, w.r.err && w.r.err.message)
                            assert.ok(w.hits >= 3, `${label}: 注入次數`)
                            n++
                        }
                    }
                }
            }
            assert.ok(n >= 3 * 2 * 4, `${n}`)
        }

        //規格: 同PA20, 取其後果: 某資料夾及其內每一層皆換算不出而其上層有多種寫法(連結、8.3短名、裝置寫法)時, 目標即來源或來源之上層者仍須拒收, 否則以產物蓋掉來源
        it('PA21 連續兩層以上換算不出而更上層為連結、短名或裝置寫法時, 目標為來源或其上層者reject, 來源逐位元不變', async function() {
            this.timeout(120000)
            let c = await mkCase('pa21')
            if (c === null) {
                this.skip()
            }
            let hit = (p) => p.split(path.sep).includes('src') //src與其內各層(所有寫法)皆換算不出
            await expectAliasUnsafe(c, hit, 'EISDIR', (fdA, fdB) => [
                [zipFileFuns, path.join(fdA, 'src', 'keep.txt'), path.join(fdB, 'src', 'keep.txt')],
                [unzipFuns, path.join(fdA, 'src', 'a.zip'), path.join(fdB, 'src')],
            ])
            //對照: 同一注入下, 與來源無包含關係之目標照常產出
            let w = await withRealFail(hit, 'EISDIR', () => wz.mZip.zipFile(`${c.link}/src/keep.txt`, `${c.real}/out.zip`))
            assert.strict.equal(w.r.err, undefined)
            assert.deepStrictEqual((await zipEntries(`${c.real}/out.zip`)).map((e) => e.filename), ['keep.txt'])
        })

        //規格: 同PA21, 換算不出之各層之上層恰為讀不到者(往上退之清單以外之錯誤碼): 停在該層會看不出更上層之別名, 以產物蓋掉來源
        it('PA22 換算不出之層之上層讀不到而更上層為連結、短名或裝置寫法時, 目標為來源或其上層者reject, 來源逐位元不變', async function() {
            this.timeout(120000)
            let c = await mkCase('pa22')
            if (c === null) {
                this.skip()
            }
            fs.mkdirSync(`${c.real}/src/d`)
            fs.copyFileSync(`${c.real}/src/a.zip`, `${c.real}/src/d/s.zip`)
            let hit = (p) => p.split(path.sep).includes('src')
            let code = (p) => path.basename(p) === 'src' ? 'EPERM' : 'EISDIR' //src本身讀不到, 其內各層換算不出
            await expectAliasUnsafe(c, hit, code, (fdA, fdB) => [
                [zipFileFuns, path.join(fdA, 'src', 'keep.txt'), path.join(fdB, 'src', 'keep.txt')],
                [unzipFuns, path.join(fdA, 'src', 'd', 's.zip'), path.join(fdB, 'src', 'd')],
            ])
            //對照: 同一注入下, 與來源無包含關係之目標照常產出
            let w = await withRealFail(hit, code, () => wz.mZip.zipFile(`${c.link}/src/keep.txt`, `${c.real}/out.zip`))
            assert.strict.equal(w.r.err, undefined)
            assert.deepStrictEqual((await zipEntries(`${c.real}/out.zip`)).map((e) => e.filename), ['keep.txt'])
        })

    })

    describe('以檔案識別認出路徑比對認不出之別名(R10)', function() {

        //withUnresolved, 執行fun期間使連結fdLink以下各層之實體路徑換算不出(EISDIR)、連結本身讀不到(EACCES), 即路徑比對認不出連結與所指資料夾為同一處; 取狀態與讀寫照舊, wsemi內部判定種類之讀取亦照舊
        let withUnresolved = async (fdLink, fun) => {
            let abs = path.resolve(fdLink)
            let native0 = fs.realpathSync.native
            let hits = 0
            fs.realpathSync.native = (p, ...args) => {
                let s = path.resolve(String(p))
                if ((s === abs || s.startsWith(abs + path.sep)) && !/\/wsemi\/src\//.test(new Error('site').stack)) {
                    hits++
                    throw Object.assign(new Error('injected'), { code: s === abs ? 'EACCES' : 'EISDIR' })
                }
                return native0(p, ...args)
            }
            try {
                return await fun()
            }
            finally {
                fs.realpathSync.native = native0
                assert.ok(hits >= 1, '注入未命中')
            }
        }

        //規格: R10「目標不得為來源本身或來源之上層」另以檔案識別(dev與ino)判定: 來源之識別以實際用來開檔之字串取, posix之'連結/..'由作業系統解析, 不得以path.resolve消去後之另一位置判定
        it('PA23 來源以連結後接..之寫法給定而目標即該來源或其上層時reject, 來源逐位元不變(posix)', async function() {
            if (process.platform === 'win32') {
                this.skip() //Windows之'連結\\..'即連結所在資料夾, 無此別名; 判定本身見PA24
            }
            let c = await mkCase('pa23')
            fs.mkdirSync(`${c.base}/a`)
            fs.mkdirSync(`${c.real}/deep`)
            fs.symlinkSync(`${c.real}/deep`, `${c.base}/a/jump`)
            let up = `${c.base}/a/jump/..` //實際為c.real, path.resolve則得base/a
            for (let [name, fun] of Object.entries(zipFileFuns)) {
                await expectUnsafe(c, `${name} 目標即來源`, () => fun(`${up}/seed.txt`, `${c.real}/seed.txt`))
            }
            for (let [name, fun] of Object.entries(zipFolderFuns)) {
                await expectUnsafe(c, `${name} 目標為來源之上層`, () => fun(`${up}/data/bin`, `${c.real}/data`))
                await expectUnsafe(c, `${name} 目標在來源內`, () => fun(`${up}/data`, `${c.real}/data/o.zip`)) //以字面路徑排除不了目標與暫存
            }
            for (let [name, fun] of Object.entries(unzipFuns)) {
                await expectUnsafe(c, `${name} 目標為來源之上層`, () => fun(`${up}/src/a.zip`, `${c.real}/src`))
            }
            await wz.mZip.zipFile(`${up}/seed.txt`, `${c.real}/new.zip`) //對照: 目標與來源無關者照常
            assert.strict.deepEqual((await zipEntries(`${c.real}/new.zip`)).map((e) => e.filename), ['seed.txt'])
        })

        //規格: 同PA23; 以statSync替身使該寫法之字串取得另一檔之狀態, 各平台皆驗得到「以原字串取識別」
        it('PA24 來源之識別以原字串取得, 不以path.resolve後者取得(以statSync替身)', async function() {
            let c = await mkCase('pa24')
            if (c === null) {
                this.skip()
            }
            let raw = `${c.base}/a/jump/../seed.txt`
            let real = path.resolve(`${c.real}/seed.txt`)
            let hard = path.join(path.resolve(raw), 'hard.txt') //來源之硬連結, 位於來源字面路徑(消去'連結/..'後)之下
            let stat0 = fs.statSync
            let native0 = fs.realpathSync.native
            let hits = 0
            fs.statSync = (p, ...args) => {
                if (p === raw || p === hard) {
                    hits++
                    return stat0(real, ...args)
                }
                return stat0(p, ...args)
            }
            let judge = () => [real, `${c.link}/seed.txt`, `${c.real}/other.zip`].map((v) => getTargetError(v, raw))
            let r
            try {
                fs.realpathSync.native = (p, ...args) => native0(p === raw ? real : p, ...args)
                r = [...judge(), getTargetError(c.real, raw)] //末者: 目標為來源之上層
                fs.realpathSync.native = (p, ...args) => { //該字串之實體路徑讀不到時, 仍認得出目標即來源
                    if (p === raw) {
                        throw Object.assign(new Error('injected'), { code: 'EACCES' })
                    }
                    return native0(p, ...args)
                }
                r.push(...judge(), getTargetError(hard, raw)) //末者: 字面上位於來源之內而實為來源本身, 只有以原字串取識別才認得出
            }
            finally {
                fs.statSync = stat0
                fs.realpathSync.native = native0
            }
            assert.strict.deepEqual(r, [MSG_UNSAFE, MSG_UNSAFE, '', MSG_UNSAFE, MSG_UNSAFE, MSG_UNSAFE, '', MSG_UNSAFE])
            assert.ok(hits >= 1, '注入未命中')
        })

        //規格: R10; 別名之實體路徑換算不出時路徑比對看不出為同一處, 六個入口皆以檔案識別認出(目標即來源、目標為來源之上層、目標在來源內而排除不了)
        it('PA25 別名之實體路徑換算不出時六個入口仍認出同一檔或同一資料夾而reject, 來源逐位元不變', async function() {
            this.timeout(120000)
            let c = await mkCase('pa25')
            if (c === null) {
                this.skip()
            }
            let calls = []
            for (let [side, s, t] of [['來源別名', c.link, c.real], ['目標別名', c.real, c.link]]) {
                for (let [name, fun] of Object.entries(zipFileFuns)) {
                    calls.push([`${name} ${side} 目標即來源`, () => fun(`${s}/src/keep.txt`, `${t}/src/keep.txt`)])
                }
                for (let [name, fun] of Object.entries(zipFolderFuns)) {
                    calls.push([`${name} ${side} 目標即來源`, () => fun(`${s}/data`, `${t}/data`)])
                    calls.push([`${name} ${side} 目標為來源之上層`, () => fun(`${s}/data/bin`, `${t}/data`)])
                    calls.push([`${name} ${side} 目標在來源內`, () => fun(`${s}/data`, `${t}/data/o.zip`)])
                    calls.push([`${name} ${side} 目標在來源之子資料夾內`, () => fun(`${s}/data`, `${t}/data/bin/o.zip`)])
                }
                for (let [name, fun] of Object.entries(unzipFuns)) {
                    calls.push([`${name} ${side} 目標為來源之上層`, () => fun(`${s}/src/a.zip`, `${t}/src`)])
                }
            }
            for (let [label, fun] of calls) {
                await expectUnsafe(c, label, () => withUnresolved(c.link, fun))
            }
        })

        //規格: 同PA25之對照: 識別不同者照常(不因另加之判定而多拒)
        it('PA26 別名之實體路徑換算不出而目標與來源無關時照常產出', async function() {
            let c = await mkCase('pa26')
            if (c === null) {
                this.skip()
            }
            await withUnresolved(c.link, async () => {
                await wz.mZip.zipFile(`${c.link}/seed.txt`, `${c.real}/new.zip`)
                await wz.mZip.zipFolder(`${c.link}/data`, `${c.real}/other.zip`)
                await wz.mZip.unzip(`${c.link}/src/a.zip`, `${c.real}/out`)
            })
            assert.strict.deepEqual((await zipEntries(`${c.real}/new.zip`)).map((e) => e.filename), ['seed.txt'])
            assert.ok((await zipEntries(`${c.real}/other.zip`)).length > 3)
            assert.strict.deepEqual(treeOf(`${c.real}/out`), ['seed.txt'])
        })

        //規格: R10「於入口與就位之前各做一次」: 產出期間目標處才出現與來源同一檔之項目(此處為硬連結)者, 於取代之前reject, 該項目與來源不變, 暫存清除; 入口即為同一檔者同樣reject
        it('PA27 目標為來源之硬連結時reject; 產出期間才出現者於就位之前reject', async function() {
            let c = await mkCase('pa27')
            if (c === null) {
                this.skip()
            }
            let src = path.resolve(`${c.real}/seed.txt`)
            fs.linkSync(src, `${c.real}/hard.zip`)
            await expectUnsafe(c, '入口', () => wz.mZip.zipFile(src, `${c.real}/hard.zip`))
            let tar = path.resolve(`${c.real}/late.zip`)
            let create0 = fs.createWriteStream
            let n = 0
            fs.createWriteStream = (...args) => {
                n++
                fs.linkSync(src, tar)
                return create0.apply(fs, args)
            }
            let err
            try {
                err = await getRejection(wz.mZip.zipFile(src, tar))
            }
            finally {
                fs.createWriteStream = create0
            }
            assert.strict.equal(n, 1)
            assert.strict.equal(errMsg(err), MSG_UNSAFE)
            assert.strict.equal(fs.readFileSync(tar, 'utf8'), 'seed-pa27')
            assert.strict.equal(fs.readFileSync(src, 'utf8'), 'seed-pa27')
            assert.strict.deepEqual(listWzip(c.base), [])
        })

        //規格: R10「目標不得為工作目錄或其上層」同以檔案識別判定
        it('PA29 工作目錄與目標為別名而實體路徑換算不出時, 目標為工作目錄或其上層者reject', async function() {
            let c = await mkCase('pa29')
            if (c === null) {
                this.skip()
            }
            let cwd0 = process.cwd()
            for (let [label, cwd, tar] of [
                ['工作目錄別名 目標即工作目錄', `${c.link}/data`, `${c.real}/data`],
                ['工作目錄別名 目標為其上層', `${c.link}/data/bin`, `${c.real}/data`],
                ['目標別名 目標即工作目錄', `${c.real}/data`, `${c.link}/data`],
                ['目標別名 目標為其上層', `${c.real}/data/bin`, `${c.link}/data`],
            ]) {
                if (process.platform !== 'win32' && cwd.startsWith(c.link)) {
                    continue //posix之cwd恆為實體路徑, 無此別名
                }
                process.chdir(cwd)
                try {
                    await expectUnsafe(c, label, () => withUnresolved(c.link, () => wz.mZip.unzip(`${c.real}/other.zip`, tar)))
                }
                finally {
                    process.chdir(cwd0)
                }
            }
        })

        //規格: R10「取不到識別(ino為0)者不得視為同一檔, 仍以路徑比對判定」
        it('PA28 檔案系統不提供識別(ino為0)時只以路徑比對判定: 無關者照常, 同一處者仍reject', async function() {
            let c = await mkCase('pa28')
            if (c === null) {
                this.skip()
            }
            let stat0 = fs.statSync
            let hits = 0
            fs.statSync = (p, o, ...args) => {
                let s = stat0(p, o, ...args)
                if (o && o.bigint) {
                    hits++
                    s.ino = 0n
                    s.dev = 0n
                }
                return s
            }
            let r
            try {
                r = [getTargetError(`${c.real}/other.zip`, `${c.real}/seed.txt`), getTargetError(`${c.link}/seed.txt`, `${c.real}/seed.txt`)]
            }
            finally {
                fs.statSync = stat0
            }
            assert.strict.deepEqual(r, ['', MSG_UNSAFE])
            assert.ok(hits >= 1, '注入未命中')
        })

        //規格: R10; 本機管理共用由路徑換算認出, 不依賴檔案識別: 識別取不到時仍拒收同一處; 位於來源資料夾內之目標仍為合法用法, 且目標與暫存不收入產物(只以識別認出者排除不了, 會被拒收)
        it('PA30 本機管理共用之目標: 檔案系統不提供識別時同一處者仍reject; 位於來源資料夾內者照常產出且不含目標本身(限Windows)', async function() {
            let c = process.platform === 'win32' ? await mkCase('pa30') : null
            if (c === null) {
                this.skip()
            }
            let real = path.resolve(c.real)
            let unc = `\\\\localhost\\${real[0]}$${real.slice(2)}`
            if (!fs.existsSync(`${unc}\\src\\a.zip`)) {
                this.skip() //管理共用於本機不可用
            }
            let stat0 = fs.statSync
            let r
            try {
                fs.statSync = (p, o, ...args) => {
                    let v = stat0(p, o, ...args)
                    if (o && o.bigint) {
                        v.ino = 0n
                    }
                    return v
                }
                r = [getTargetError(`${unc}\\seed.txt`, `${c.real}/seed.txt`), getTargetError(`${c.real}/src`, `${unc}\\src\\a.zip`)]
            }
            finally {
                fs.statSync = stat0
            }
            assert.strict.deepEqual(r, [MSG_UNSAFE, MSG_UNSAFE])
            for (let i = 0; i < 2; i++) { //第2次時目標已存在
                await wz.mZip.zipFolder(`${c.real}/src`, `${unc}\\src\\out.zip`)
                let names = (await zipEntries(`${c.real}/src/out.zip`)).map((e) => e.filename)
                assert.ok(names.includes('src/keep.txt'), names.join())
                assert.strict.deepEqual(names.filter((v) => v.includes('out.zip')), [])
            }
        })

    })

    describe('排除(目標位於來源內時不含目標本身與暫存)', function() {

        //規格: JSDoc「目標位於來源資料夾內時不含目標本身」; 目標以別名路徑給定時亦同(位置判定以實體路徑為準): 連跑兩次, 第二個壓縮檔不含舊壓縮檔與暫存
        it('PA08 mZip.zipFolder目標以別名路徑位於來源內時, 壓縮檔不含目標本身與暫存(來源與目標兩個方向)', async function() {
            let c = await mkCase('pa08')
            if (c === null) {
                this.skip()
            }
            //方向1: 來源以實體路徑、目標以連結路徑; 方向2: 來源以連結路徑、目標以實體路徑
            for (let [label, src, tar, landing] of [
                ['目標別名', `${c.real}/data`, `${c.link}/data/out1.zip`, `${c.real}/data/out1.zip`],
                ['來源別名', `${c.link}/data`, `${c.real}/data/out2.zip`, `${c.real}/data/out2.zip`],
            ]) {
                await wz.mZip.zipFolder(src, tar)
                await wz.mZip.zipFolder(src, tar)
                let names = (await zipEntries(landing)).map((e) => e.filename)
                assert.ok(names.length > 3, `${label}: ${names.join(',')}`)
                assert.ok(names.every((v) => !v.endsWith(`/${path.basename(landing)}`) && !v.includes('.wzip-')), `${label}: ${names.join(',')}`) //不含本次之目標(前一方向之產出為來源內之一般檔案, 屬正常內容)
                assert.strict.deepEqual(listWzip(c.base), [], label)
            }
        })

        //規格: 同上; m7z另於目標無副檔名時, 實際落點為補'.7z'後之檔(排除樣式須涵蓋落點, 且以別名路徑給定時亦同)
        it('PA09 m7z.zipFolder目標以別名路徑位於來源內時, 壓縮檔不含目標本身(含無副檔名之落點)', async function() {
            if (!has7z()) {
                this.skip()
            }
            this.timeout(120000)
            let c = await mkCase('pa09')
            if (c === null) {
                this.skip()
            }
            for (let [label, src, tar, landing] of [
                ['目標別名', `${c.real}/data`, `${c.link}/data/out1.zip`, `${c.real}/data/out1.zip`],
                ['來源別名', `${c.link}/data`, `${c.real}/data/out2.zip`, `${c.real}/data/out2.zip`],
                ['目標別名且無副檔名', `${c.real}/data`, `${c.link}/data/out3`, `${c.real}/data/out3.7z`],
                ['來源別名且無副檔名', `${c.link}/data`, `${c.real}/data/out4`, `${c.real}/data/out4.7z`],
            ]) {
                for (let run of [1, 2]) { //第1次時落點尚不存在(暫存資料夾須已被排除), 第2次時落點已存在(舊壓縮檔須被排除)
                    await wz.m7z.zipFolder(src, tar)
                    let fdX = `${c.base}/x_${path.basename(landing)}_${run}` //以m7z解壓後列出項目(落點可能為.7z)
                    await wz.m7z.unzip(landing, fdX)
                    let names = treeOf(fdX)
                    assert.ok(names.length > 3, `${label} 第${run}次: ${names.join(',')}`)
                    assert.ok(names.every((v) => !v.endsWith(`/${path.basename(landing)}`) && !v.includes('.wzip-')), `${label} 第${run}次: ${names.join(',')}`) //同上
                    assert.strict.deepEqual(listWzip(c.base), [], `${label} 第${run}次`)
                }
            }
        })

    })

    describe('實體路徑之換算(不需7-Zip)', function() {

        //eq, 比較路徑(Windows不分大小寫)
        let eq = (a, b, label) => {
            let f = (v) => (process.platform === 'win32' ? v.toLowerCase() : v)
            assert.strict.equal(f(a), f(b), label)
        }

        //規格: realPathOf於路徑不存在時向上找最近之既存者再接回其餘段, 使「別名之上層為連結而本身尚不存在」之路徑仍換算為實體位置; inFrame把位於來源內(以實體路徑判定)之路徑以來源之字面寫法表達, 位於來源外者原樣回傳絕對路徑
        it('PA10 realPathOf與inFrame之換算', async function() {
            let c = await mkCase('pa10')
            if (c === null) {
                this.skip()
            }
            let real = fs.realpathSync.native(c.real)
            eq(realPathOf(`${c.link}/data`), path.join(real, 'data'), '既存之別名路徑')
            eq(realPathOf(`${c.link}/data/not/yet.zip`), path.join(real, 'data', 'not', 'yet.zip'), '不存在之尾段接回')
            eq(realPathOf(`${c.base}/nope/a/b`), path.join(fs.realpathSync.native(c.base), 'nope', 'a', 'b'), '多層不存在之尾段')
            eq(inFrame(`${c.link}/data/out.zip`, `${c.real}/data`), path.resolve(`${c.real}/data/out.zip`), '目標(不存在)以別名給定且實體上位於來源內')
            eq(inFrame(`${c.real}/data/out.zip`, `${c.link}/data`), path.resolve(`${c.link}/data/out.zip`), '來源以別名給定')
            eq(inFrame(`${c.link}/other.zip`, `${c.real}/data`), path.resolve(`${c.link}/other.zip`), '位於來源外者原樣回傳絕對路徑')
        })

        //規格: Windows下本機管理共用(\\localhost、\\127.0.0.1、\\<本機名稱>之\X$)換算為磁碟機形式; 其他主機之共用、非管理共用(自訂共用名)與非UNC路徑原樣回傳; 非Windows原樣回傳
        it('PA11 uncLocalToDrive只換算本機管理共用', function() {
            let id = ['C:\\a\\b', 'C:/a/b', '\\\\srv\\share\\a', '\\\\localhost\\share\\a', '\\\\remote-host\\C$\\a', '\\\\remote-host\\C$']
            for (let v of id) {
                assert.strict.equal(uncLocalToDrive(v), v, `原樣回傳: ${v}`)
            }
            if (process.platform !== 'win32') {
                assert.strict.equal(uncLocalToDrive('\\\\localhost\\C$\\a'), '\\\\localhost\\C$\\a', '非Windows原樣回傳')
                return
            }
            let host = os.hostname()
            assert.strict.equal(uncLocalToDrive('\\\\localhost\\C$\\a\\b'), 'C:\\a\\b', 'localhost')
            assert.strict.equal(uncLocalToDrive('\\\\LOCALHOST\\d$\\a'), 'd:\\a', '主機名稱不分大小寫')
            assert.strict.equal(uncLocalToDrive('\\\\127.0.0.1\\C$\\a'), 'C:\\a', '127.0.0.1')
            assert.strict.equal(uncLocalToDrive(`\\\\${host}\\C$\\a`), 'C:\\a', '本機名稱')
            assert.strict.equal(uncLocalToDrive(`\\\\${host.toUpperCase()}\\C$\\a`), 'C:\\a', '本機名稱(大寫)')
            assert.strict.equal(uncLocalToDrive('\\\\localhost\\C$'), 'C:\\', '共用根')
        })

    })

})
