import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { execFileSync } from 'child_process'
import wz from '../src/WZip.mjs'
import { has7z, getRejection, errMsg, snapOf, zipEntries, run7z } from './tools/helpers.mjs'


//規格來源: 主控派工zp1324缺陷Zd2(來源含資料夾連結時壓縮回成功而內容靜默漏掉)、Zd3(來源含懸空連結時整批reject原生錯誤帶路徑)與主控裁定:
//  指向資料夾之連結與懸空連結 → 整批reject固定字串(不帶路徑); 指向檔案之連結 → 照跟隨收其內容; mZip與m7z同規則(跨套件規格〈輸入參數之檢測機制〉〇之一之1預設拒絕、4各入口一致)
//所有連結皆建於本測試自建之夾具資料夾(test/_tmp/srcLinks)內; 收尾時先拆除連結再遞迴刪除夾具
describe('srcLinks', function() {

    let fdTmp = './test/_tmp/srcLinks'
    let MSG = 'invalid fpSrc: must not contain a link to a folder or a broken link'

    //listWzip, 列出資料夾內暫存或備份(名稱含.wzip-)之項目
    let listWzip = (fd) => fs.readdirSync(fd).filter((v) => v.includes('.wzip-'))

    //links, 本測試建立之目錄連結, 收尾時逐一拆除(只拆連結, 不動目標)
    let links = []

    let mkJunction = (target, link) => {
        fs.symlinkSync(target, path.resolve(link), 'junction')
        links.push(link)
        return link
    }

    //mkCase, 建立一案之夾具: src(含a.txt與子資料夾sub/b.txt)與來源外之資料夾ext(含e.txt)
    let mkCase = (name) => {
        let fd = `${fdTmp}/${name}`
        fs.mkdirSync(`${fd}/src/sub`, { recursive: true })
        fs.mkdirSync(`${fd}/ext`, { recursive: true })
        fs.writeFileSync(`${fd}/src/a.txt`, 'a-content')
        fs.writeFileSync(`${fd}/src/sub/b.txt`, 'b-content')
        fs.writeFileSync(`${fd}/ext/e.txt`, 'external-content')
        return { fd, src: `${fd}/src`, ext: `${fd}/ext` }
    }

    //zipNames, 壓縮檔之檔案項目名(排序), 7z者以7-Zip列出
    let zipNames = async (fp) => (await zipEntries(fp)).filter((v) => !v.directory).map((v) => v.filename).sort()

    //assertDone, 成功之回傳: mZip為'done: '起首字串, m7z為{ state, msg7z }物件
    let assertDone = (e, r) => {
        if (e.is7z) {
            assert.ok(r && typeof r.state === 'string', JSON.stringify(r))
        }
        else {
            assert.ok(String(r).startsWith('done: '), String(r))
        }
    }

    let entries = {
        'mZip.zipFolder': { is7z: false, ext: 'zip', fun: (s, t) => wz.mZip.zipFolder(s, t) },
        'm7z.zipFolder': { is7z: true, ext: '7z', fun: (s, t) => wz.m7z.zipFolder(s, t) },
    }

    before(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        fs.mkdirSync(fdTmp, { recursive: true })
    })

    after(function() {
        for (let link of links) {
            try {
                fs.rmdirSync(link)
            }
            catch (err) {}
        }
        fs.rmSync(fdTmp, { recursive: true, force: true })
        try {
            fs.rmdirSync('./test/_tmp') //僅於已無其他測試暫存時移除
        }
        catch (err) {}
    })

    //assertRejected, 壓縮須reject固定字串且不帶路徑, 既有目標不變, 目標上層不被建立, 無暫存殘留
    let assertRejected = async (e, c) => {
        let tag = e.is7z ? '7z' : 'zip'
        //既有目標
        let fp = `${c.fd}/out-${tag}.${e.ext}`
        fs.writeFileSync(fp, 'existing')
        let before = snapOf(c.fd)
        let err = await getRejection(e.fun(c.src, fp))
        assert.strict.equal(err, MSG)
        assert.ok(!errMsg(err).includes(path.resolve(fdTmp)))
        assert.strict.equal(fs.readFileSync(fp, 'utf8'), 'existing')
        assert.strict.deepEqual(snapOf(c.fd), before)
        assert.strict.deepEqual(listWzip(c.fd), [])
        //目標上層資料夾不存在時亦不建立(拒絕先於任何副作用)
        let fdParent = `${c.fd}/newParent-${tag}`
        assert.strict.equal(await getRejection(e.fun(c.src, `${fdParent}/x.${e.ext}`)), MSG)
        assert.ok(!fs.existsSync(fdParent))
    }

    for (let [label, e] of Object.entries(entries)) {

        describe(label, function() {

            before(function() {
                if (e.is7z && !has7z()) {
                    this.skip()
                }
            })

            let cn = (s) => `${e.is7z ? '7z' : 'zip'}-${s}`

            it('S01 來源內指向來源外資料夾之junction時reject固定字串', async function() {
                let c = mkCase(cn('s01'))
                mkJunction(path.resolve(c.ext), `${c.src}/linkdir`)
                await assertRejected(e, c)
                assert.strict.equal(fs.readFileSync(`${c.ext}/e.txt`, 'utf8'), 'external-content')
            })

            it('S02 深層子資料夾內之junction時reject固定字串', async function() {
                let c = mkCase(cn('s02'))
                fs.mkdirSync(`${c.src}/sub/deep`, { recursive: true })
                mkJunction(path.resolve(c.ext), `${c.src}/sub/deep/linkdir`)
                await assertRejected(e, c)
            })

            it('S03 指向來源內(含自身上層, 成環)之junction時reject固定字串', async function() {
                let c = mkCase(cn('s03'))
                mkJunction(path.resolve(c.src), `${c.src}/sub/loop`)
                await assertRejected(e, c)
            })

            it('S04 懸空junction(指向處已刪除)時reject固定字串', async function() {
                let c = mkCase(cn('s04'))
                let gone = `${c.fd}/gone`
                fs.mkdirSync(gone)
                mkJunction(path.resolve(gone), `${c.src}/dead`)
                fs.rmdirSync(gone)
                await assertRejected(e, c)
            })

            it('S05 掛載點型junction(指向磁碟區GUID路徑)時reject固定字串', async function() {
                if (process.platform !== 'win32') {
                    this.skip()
                }
                let c = mkCase(cn('s05'))
                let abs = path.resolve(c.ext)
                let drive = path.parse(abs).root //如'C:\'
                let guid = execFileSync('mountvol', [drive, '/L'], { encoding: 'utf8', windowsHide: true, timeout: 10000 }).trim()
                if (!guid.startsWith('\\\\?\\Volume{')) {
                    this.skip()
                }
                mkJunction(path.join(guid, path.relative(drive, abs)), `${c.src}/mp`)
                await assertRejected(e, c)
                assert.strict.equal(fs.readFileSync(`${c.ext}/e.txt`, 'utf8'), 'external-content')
            })

            //既有行為(本次不改): 來源本身須為實體資料夾, 連結者於入口reject, 不涉來源內含連結之固定訊息
            it('S06 來源本身為指向資料夾之junction時維持既有之reject訊息', async function() {
                let c = mkCase(cn('s06'))
                let link = mkJunction(path.resolve(c.src), `${c.fd}/srcAlias`)
                let fp = `${c.fd}/alias.${e.ext}`
                assert.strict.equal(await getRejection(e.fun(link, fp)), 'path of source is not folder')
                assert.ok(!fs.existsSync(fp))
            })

            //本機無建立檔案符號連結之權限(EPERM)者以替身代之, 另有S08於可建立之環境以真實連結驗
            it('S07 指向檔案之連結不拒絕, 照收其內容(以lstat替身模擬檔案連結)', async function() {
                let c = mkCase(cn('s07'))
                let fpLinked = path.resolve(c.src, 'a.txt')
                let lstat0 = fs.lstatSync
                let hit = 0
                fs.lstatSync = (p, ...a) => {
                    let st = lstat0(p, ...a)
                    if (path.resolve(String(p)) === fpLinked) {
                        hit++
                        st.isSymbolicLink = () => true
                    }
                    return st
                }
                let fp = `${c.fd}/fl.${e.ext}`
                try {
                    assertDone(e, await e.fun(c.src, fp))
                }
                finally {
                    fs.lstatSync = lstat0
                }
                assert.ok(hit > 0, 'lstat stub not reached')
                if (e.is7z) {
                    assert.ok(run7z(['l', path.resolve(fp)]).out.includes('a.txt'))
                }
                else {
                    assert.strict.deepEqual(await zipNames(fp), ['src/a.txt', 'src/sub/b.txt'])
                }
            })

            //列舉後已消失者(如同來源內並行壓縮之暫存)不得被誤判為連結: lstat替身令a.txt取不到(檔案仍在, 讀取照常)
            it('S09 列舉後已取不到之項目不判為連結', async function() {
                let c = mkCase(cn('s09'))
                let fpGone = path.resolve(c.src, 'a.txt')
                let lstat0 = fs.lstatSync
                let hit = 0
                fs.lstatSync = (p, ...a) => {
                    if (path.resolve(String(p)) === fpGone) {
                        hit++
                        throw Object.assign(new Error('mock vanished'), { code: 'ENOENT' })
                    }
                    return lstat0(p, ...a)
                }
                try {
                    assertDone(e, await e.fun(c.src, `${c.fd}/gone.${e.ext}`))
                }
                finally {
                    fs.lstatSync = lstat0
                }
                assert.ok(hit > 0, 'lstat stub not reached')
            })

            //上層資料夾於檢查時亦取不到(整夾已消失): 不判為連結. 僅替換帶withFileTypes之readdirSync, 來源列舉不受影響
            it('S11 取不到之項目其上層資料夾亦取不到時不判為連結', async function() {
                let c = mkCase(cn('s11'))
                let fpGone = path.resolve(c.src, 'a.txt')
                let dirGone = path.resolve(c.src)
                let lstat0 = fs.lstatSync
                let readdir0 = fs.readdirSync
                let hit = 0
                fs.lstatSync = (p, ...a) => {
                    if (path.resolve(String(p)) === fpGone) {
                        throw Object.assign(new Error('mock vanished'), { code: 'ENOENT' })
                    }
                    return lstat0(p, ...a)
                }
                fs.readdirSync = (p, o) => {
                    if (o && o.withFileTypes && path.resolve(String(p)) === dirGone) {
                        hit++
                        throw Object.assign(new Error('mock vanished'), { code: 'ENOENT' })
                    }
                    return readdir0(p, o)
                }
                try {
                    assertDone(e, await e.fun(c.src, `${c.fd}/gonedir.${e.ext}`))
                }
                finally {
                    fs.lstatSync = lstat0
                    fs.readdirSync = readdir0
                }
                assert.ok(hit > 0, 'readdir stub not reached')
            })

            //指向處不存在之掛載點型junction: fsTreeFolder列為檔案項, lstat回ENOENT, 僅上層資料夾之列舉仍標為連結
            it('S10 指向處不存在之掛載點型junction時reject固定字串', async function() {
                if (process.platform !== 'win32') {
                    this.skip()
                }
                let c = mkCase(cn('s10'))
                let gone = `${c.fd}/gone`
                fs.mkdirSync(gone)
                let abs = path.resolve(gone)
                let drive = path.parse(abs).root
                let guid = execFileSync('mountvol', [drive, '/L'], { encoding: 'utf8', windowsHide: true, timeout: 10000 }).trim()
                if (!guid.startsWith('\\\\?\\Volume{')) {
                    this.skip()
                }
                mkJunction(path.join(guid, path.relative(drive, abs)), `${c.src}/mpDead`)
                fs.rmdirSync(gone)
                await assertRejected(e, c)
            })

            //wsemi判不出目標者(linkKind為'file')由本套件補判: 跟進後取不到狀態或非一般檔案者拒收. 指向無權限資料夾之junction亦歸'file', 照舊拒收
            it('S12 指向處取不到狀態之junction時reject固定字串(以statSync替身模擬EPERM)', async function() {
                let c = mkCase(cn('s12'))
                mkJunction(path.resolve(c.ext), `${c.src}/linkdir`)
                let fpLink = path.resolve(c.src, 'linkdir')
                let stat0 = fs.statSync
                let hit = 0
                fs.statSync = (p, ...a) => {
                    if (path.resolve(String(p)) === fpLink) {
                        hit++
                        throw Object.assign(new Error('mock denied'), { code: 'EPERM' })
                    }
                    return stat0(p, ...a)
                }
                try {
                    await assertRejected(e, c)
                }
                finally {
                    fs.statSync = stat0
                }
                assert.ok(hit > 0, 'stat stub not reached')
            })

            //檔案連結以lstat替身模擬(同S07): 目標取不到狀態(EPERM)、或跟進後非一般檔案者
            for (let [id, desc, onStat] of [
                ['s13', '取不到狀態', () => {
                    throw Object.assign(new Error('mock denied'), { code: 'EPERM' })
                }],
                ['s14', '非一般檔案', (st) => {
                    st.isFile = () => false
                    return st
                }],
            ]) {
                it(`${id.toUpperCase()} 指向檔案之連結其指向處${desc}時reject固定字串(以lstat與statSync替身)`, async function() {
                    let c = mkCase(cn(id))
                    let fpLinked = path.resolve(c.src, 'a.txt')
                    let lstat0 = fs.lstatSync
                    let stat0 = fs.statSync
                    let hit = 0
                    fs.lstatSync = (p, ...a) => {
                        let st = lstat0(p, ...a)
                        if (path.resolve(String(p)) === fpLinked) {
                            st.isSymbolicLink = () => true
                        }
                        return st
                    }
                    fs.statSync = (p, ...a) => {
                        if (path.resolve(String(p)) === fpLinked) {
                            hit++
                            return onStat(stat0(p, ...a))
                        }
                        return stat0(p, ...a)
                    }
                    try {
                        await assertRejected(e, c)
                    }
                    finally {
                        fs.lstatSync = lstat0
                        fs.statSync = stat0
                    }
                    assert.ok(hit > 0, 'stat stub not reached')
                })
            }

            //列舉標為連結而lstat取不到者: 跟進後為一般檔案亦拒收(連結本身取不到即無從確認). 僅替換lstatSync與帶withFileTypes之readdirSync
            it('S16 列舉標為連結而lstat取不到之項目, 其指向處為一般檔案時reject固定字串', async function() {
                let c = mkCase(cn('s16'))
                let fpLinked = path.resolve(c.src, 'a.txt')
                let dirLinked = path.resolve(c.src)
                let lstat0 = fs.lstatSync
                let readdir0 = fs.readdirSync
                let hit = 0
                fs.lstatSync = (p, ...a) => {
                    if (path.resolve(String(p)) === fpLinked) {
                        hit++
                        throw Object.assign(new Error('mock denied'), { code: 'EPERM' })
                    }
                    return lstat0(p, ...a)
                }
                fs.readdirSync = (p, o) => {
                    let r = readdir0(p, o)
                    if (o && o.withFileTypes && path.resolve(String(p)) === dirLinked) {
                        for (let d of r) {
                            if (d.name === 'a.txt') {
                                d.isSymbolicLink = () => true
                            }
                        }
                    }
                    return r
                }
                try {
                    await assertRejected(e, c)
                }
                finally {
                    fs.lstatSync = lstat0
                    fs.readdirSync = readdir0
                }
                assert.ok(hit > 0, 'lstat stub not reached')
            })

            //實際位置判不出之資料夾: wsemi不走入其內容(其下是否含連結未經檢查), 照舊拒收
            it('S15子資料夾之實際位置判不出時reject固定字串(以realpathSync.native替身模擬EPERM)', async function() {
                if (process.platform !== 'win32') {
                    this.skip()
                }
                let c = mkCase(cn('s15'))
                let fpSub = path.resolve(c.src, 'sub')
                let native0 = fs.realpathSync.native
                let hit = 0
                fs.realpathSync.native = (p, ...a) => {
                    if (path.resolve(String(p)) === fpSub) {
                        hit++
                        throw Object.assign(new Error('mock denied'), { code: 'EPERM' })
                    }
                    return native0(p, ...a)
                }
                try {
                    await assertRejected(e, c)
                }
                finally {
                    fs.realpathSync.native = native0
                }
                assert.ok(hit > 0, 'realpath stub not reached')
            })

            it('S08 指向檔案之真實符號連結照跟隨收其內容', async function() {
                let c = mkCase(cn('s08'))
                try {
                    fs.symlinkSync(path.resolve(c.ext, 'e.txt'), path.resolve(c.src, 'fl.txt'), 'file')
                }
                catch (err) {
                    this.skip() //本機無建立檔案符號連結之權限(Windows需管理員或開發人員模式)
                }
                let fp = `${c.fd}/real.${e.ext}`
                assertDone(e, await e.fun(c.src, fp))
                if (e.is7z) {
                    let fdx = path.resolve(c.fd, 'x')
                    assert.strict.equal(run7z(['e', path.resolve(fp), `-o${fdx}`, 'fl.txt', '-r', '-y']).code, 0)
                    assert.strict.equal(fs.readFileSync(path.join(fdx, 'fl.txt'), 'utf8'), 'external-content')
                }
                else {
                    let ent = (await zipEntries(fp)).find((v) => v.filename === 'src/fl.txt')
                    assert.ok(ent)
                    assert.strict.equal(ent.uncompressedSize, 'external-content'.length)
                }
            })

        })

    }

})
