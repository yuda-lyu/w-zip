import fs from 'fs'
import os from 'os'
import path from 'path'
import assert from 'assert'
import { execSync } from 'child_process'
import wz from '../src/WZip.mjs'
import { inFrame, realPathOf, uncLocalToDrive } from '../src/replaceTarget.mjs'
import { has7z, buildSrcTree, zipEntries, getRejection, errMsg, snapOf, treeOf } from './tools/helpers.mjs'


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
