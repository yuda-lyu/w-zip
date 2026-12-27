import fs from 'fs'
import path from 'path'
import assert from 'assert'
import wz from '../src/WZip.mjs'
import { has7z, isWsemiBefore, buildSrcTree, getRejection, errMsg, snapOf } from './tools/helpers.mjs'


//規格來源: 主控派工(排程第951項)高2、中2、Z2、Z3、Z4、Z7與裁1甲(壓縮目標定義為檔案: zipFile、zipFolder之目標為既有資料夾一律reject; unzip之目標定義為資料夾), 跨套件規格〈輸入參數之檢測機制〉V17(檢測先於任何副作用)與原則(拒絕為收嚴)
//所有破壞性探測皆於本測試自建之夾具資料夾(test/_tmp/targetKind)內, 不以repo既有檔案為刪除、改名、覆寫之對象
describe('targetKind', function() {

    let fdTmp = './test/_tmp/targetKind'
    let fdSrc = `${fdTmp}/srcTree`
    let fpTxt = `${fdSrc}/a.txt`
    let fpZip = `${fdTmp}/base.zip`
    let fp7z = `${fdTmp}/base.7z`

    let MSG_FILE = 'invalid fpTar: must be a file or not exist'
    let MSG_FOLDER = 'invalid fpTar: must be a folder or not exist'

    //listWzip, 列出資料夾內暫存或備份(名稱含.wzip-)之項目
    let listWzip = (fd) => fs.readdirSync(fd).filter((v) => v.includes('.wzip-'))

    before(async function() {
        this.timeout(60000)
        fs.rmSync(fdTmp, { recursive: true, force: true })
        buildSrcTree(fdSrc)
        await wz.mZip.zipFolder(fdSrc, fpZip)
        if (has7z()) {
            await wz.m7z.zipFolder(fdSrc, fp7z)
        }
        else {
            fs.writeFileSync(fp7z, 'placeholder') //未安裝7-Zip(如非Windows)時僅供「入口拒絕於起7z之前」之案當來源檔案, 這些案不執行7z
        }
    })

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        try {
            fs.rmdirSync('./test/_tmp') //僅於已無其他測試暫存時移除
        }
        catch (err) {}
    })

    //mkJunction, 建立指向實體資料夾之目錄連結(Windows為junction, 不需系統管理員), 回傳連結路徑; 無建立權限時回傳null
    let mkJunction = (fdReal, link) => {
        try {
            fs.symlinkSync(path.resolve(fdReal), path.resolve(link), 'junction')
            return link
        }
        catch (err) {
            return null
        }
    }

    //mkFolder, 建立含檔案與子資料夾之資料夾(sha不同之內容)
    let mkFolder = (fd, tag) => {
        fs.mkdirSync(`${fd}/sub`, { recursive: true })
        fs.writeFileSync(`${fd}/keep1.txt`, `keep1-${tag}`)
        fs.writeFileSync(`${fd}/sub/keep2.txt`, `keep2-${tag}`)
        return fd
    }

    //壓縮入口: 目標定義為檔案
    let zipFuns = {
        'mZip.zipFile': { is7z: false, fun: (t) => wz.mZip.zipFile(fpTxt, t) },
        'mZip.zipFolder': { is7z: false, fun: (t) => wz.mZip.zipFolder(fdSrc, t) },
        'm7z.zipFile': { is7z: true, fun: (t) => wz.m7z.zipFile(fpTxt, t) },
        'm7z.zipFolder': { is7z: true, fun: (t) => wz.m7z.zipFolder(fdSrc, t) },
    }

    //目標種類之夾具: 回傳{ tar, watch }, watch為須逐位元不變之資料夾(含連結所指之資料夾)
    let kinds = {
        '非空資料夾': (fd) => {
            let tar = mkFolder(`${fd}/reports`, 'a')
            return { tar, watch: [tar] }
        },
        '空資料夾': (fd) => {
            let tar = `${fd}/emptyTar`
            fs.mkdirSync(tar, { recursive: true })
            return { tar, watch: [tar] }
        },
        '指向非空資料夾之連結': (fd) => {
            let real = mkFolder(`${fd}/real`, 'b')
            let tar = mkJunction(real, `${fd}/linkTar`)
            return tar === null ? null : { tar, watch: [real] }
        },
        '懸空之目錄連結': (fd) => {
            let real = `${fd}/gone`
            fs.mkdirSync(real, { recursive: true })
            let tar = mkJunction(real, `${fd}/danglingTar`)
            if (tar === null) {
                return null
            }
            fs.rmSync(real, { recursive: true, force: true })
            return { tar, watch: [] }
        },
    }

    describe('壓縮目標為既有資料夾或連結(裁1甲)', function() {

        //規格: 裁1甲「壓縮目標定義為檔案; 目標為既有資料夾(含空資料夾、指向資料夾之連結)一律reject」, 且先於任何刪除、改名與寫出: 資料夾與其內容之sha256不變, 目標同層無暫存或備份
        for (let [kname, mk] of Object.entries(kinds)) {
            it(`TK01 壓縮目標為${kname}時四個入口reject且完全不變動`, async function() {
                this.timeout(120000)
                for (let [name, z] of Object.entries(zipFuns)) {
                    let fd = `${fdTmp}/tk01/${kname}/${name}` //目標種類之拒絕先於起7z, 未安裝7-Zip時亦執行
                    fs.mkdirSync(fd, { recursive: true })
                    let k = mk(fd)
                    if (k === null) {
                        this.skip() //本機無建立連結之權限
                    }
                    let before = snapOf(fd)
                    let err = await getRejection(z.fun(k.tar))
                    assert.strict.equal(errMsg(err), MSG_FILE, `${name} ${kname}`)
                    assert.strict.deepEqual(snapOf(fd), before, `${name} ${kname}: 資料夾與其內容須逐位元不變`)
                    assert.strict.deepEqual(listWzip(fd), [], `${name} ${kname}: 無暫存或備份`)
                    for (let w of k.watch) {
                        assert.ok(fs.existsSync(w), `${name} ${kname}: ${w}`)
                    }
                    assert.ok(fs.lstatSync(k.tar), `${name} ${kname}: 目標項目仍在`)
                }
            })
        }

        //規格: 同上, 取代既有「檔案」之既有行為保持(JSDoc「成功後才取代既有目標(覆寫)」)
        it('TK02 壓縮目標為既有檔案時照常取代', async function() {
            this.timeout(120000)
            for (let [name, z] of Object.entries(zipFuns)) {
                if (z.is7z && !has7z()) {
                    continue
                }
                let fd = `${fdTmp}/tk02/${name}`
                fs.mkdirSync(fd, { recursive: true })
                let tar = `${fd}/exist.${z.is7z ? '7z' : 'zip'}`
                fs.writeFileSync(tar, 'existing')
                await z.fun(tar)
                let head = fs.readFileSync(tar).subarray(0, 2).toString('latin1')
                assert.ok(head === 'PK' || head === '7z', `${name}: ${head}`)
                assert.strict.deepEqual(listWzip(fd), [], name)
            }
        })

    })

    describe('先於任何寫出', function() {

        //規格: 裁1甲「先於任何刪除、改名與寫出」: 目標種類不合時於入口即被拒, 不建立暫存資料夾(名稱含.wzip-tmp-)、不起7z; 以包覆fs.mkdirSync記錄建立之資料夾
        it('TK11 目標種類不合時不建立暫存資料夾', async function() {
            this.timeout(120000)
            let fd = `${fdTmp}/tk11`
            let fdTar = mkFolder(`${fd}/reports`, 'f')
            let fpFile = `${fd}/afile`
            fs.writeFileSync(fpFile, 'existing file')
            let calls = [
                ['mZip.zipFile', () => wz.mZip.zipFile(fpTxt, fdTar)],
                ['mZip.zipFolder', () => wz.mZip.zipFolder(fdSrc, fdTar)],
                ['mZip.unzip', () => wz.mZip.unzip(fpZip, fpFile)],
                ['m7z.zipFile', () => wz.m7z.zipFile(fpTxt, fdTar)],
                ['m7z.zipFolder', () => wz.m7z.zipFolder(fdSrc, fdTar)],
                ['m7z.unzip', () => wz.m7z.unzip(fp7z, fpFile)],
            ]
            let made = []
            let mkdir0 = fs.mkdirSync
            fs.mkdirSync = (p, o) => {
                made.push(String(p))
                return mkdir0(p, o)
            }
            try {
                for (let [name, fun] of calls) {
                    assert.ok(await getRejection(fun()), name)
                }
            }
            finally {
                fs.mkdirSync = mkdir0
            }
            assert.strict.deepEqual(made.filter((v) => v.includes('.wzip-')), [])
            assert.strict.deepEqual(listWzip(fd), [])
        })

    })

    describe('解壓目標之種類', function() {

        let unzipFuns = {
            'mZip.unzip': { is7z: false, fun: (t) => wz.mZip.unzip(fpZip, t) },
            'm7z.unzip': { is7z: true, fun: (t) => wz.m7z.unzip(fp7z, t) },
        }

        //規格: unzip之覆寫既有資料夾設計不動(MZ08: 目標資料夾已存在時整個取代, 內有他項者不保留); 目標不存在時建立
        it('TK03 解壓目標為既有資料夾時整個取代, 不存在時建立', async function() {
            this.timeout(120000)
            for (let [name, z] of Object.entries(unzipFuns)) {
                if (z.is7z && !has7z()) {
                    continue
                }
                let fd = `${fdTmp}/tk03/${name}`
                let tar = mkFolder(`${fd}/out`, 'c')
                await z.fun(tar)
                assert.ok(!fs.existsSync(`${tar}/keep1.txt`), `${name}: 原內容不保留`)
                assert.ok(fs.existsSync(`${tar}/srcTree/a.txt`), name)
                await z.fun(`${fd}/new/out2`)
                assert.ok(fs.existsSync(`${fd}/new/out2/srcTree/a.txt`), name)
                fs.mkdirSync(`${fd}/emptyOut`, { recursive: true }) //既有空資料夾亦整個取代
                await z.fun(`${fd}/emptyOut`)
                assert.ok(fs.existsSync(`${fd}/emptyOut/srcTree/a.txt`), name)
                assert.strict.deepEqual(listWzip(fd), [], name)
            }
        })

        //規格: 目標種類不合即拒(與壓縮目標對稱: unzip之目標定義為資料夾): 目標為既有檔案或連結時reject, 該檔案與連結所指之資料夾逐位元不變
        it('TK04 解壓目標為既有檔案時reject且檔案不變', async function() {
            this.timeout(120000)
            for (let [name, z] of Object.entries(unzipFuns)) {
                let fd = `${fdTmp}/tk04/${name}` //目標種類之拒絕先於起7z, 未安裝7-Zip時亦執行
                fs.mkdirSync(fd, { recursive: true })
                let tar = `${fd}/out`
                fs.writeFileSync(tar, 'existing file')
                let before = snapOf(fd)
                let err = await getRejection(z.fun(tar))
                assert.strict.equal(errMsg(err), MSG_FOLDER, name)
                assert.strict.deepEqual(snapOf(fd), before, name)
                assert.strict.equal(fs.readFileSync(tar, 'utf8'), 'existing file', name)
            }
        })

        it('TK05 解壓目標為連結時reject, 連結與其所指資料夾逐位元不變', async function() {
            this.timeout(120000)
            for (let [name, z] of Object.entries(unzipFuns)) {
                let fd = `${fdTmp}/tk05/${name}` //同上
                fs.mkdirSync(fd, { recursive: true })
                let real = mkFolder(`${fd}/real`, 'd')
                let tar = mkJunction(real, `${fd}/lnk`)
                if (tar === null) {
                    this.skip()
                }
                let before = snapOf(fd)
                let err = await getRejection(z.fun(tar))
                assert.strict.equal(errMsg(err), MSG_FOLDER, name)
                assert.strict.deepEqual(snapOf(fd), before, name)
                assert.ok(fs.lstatSync(tar).isSymbolicLink() || fs.lstatSync(tar).isDirectory(), name)
            }
        })

    })

    describe('7z自動補副檔名後之實際落點(中2)', function() {

        //規格: JSDoc「目標不得為來源本身或來源之上層(否則reject)」; 7z於目標無副檔名時自行補'.7z', 實際落點(x/data.7z)同樣不得為來源、來源之上層, 且須先於任何刪除、改名與寫出被拒
        let mkSite = (id) => {
            let x = `${fdTmp}/tk06/${id}/x`
            fs.mkdirSync(`${x}/data.7z/srcdir`, { recursive: true })
            fs.writeFileSync(`${x}/data.7z/srcdir/s.txt`, 'source-content')
            fs.writeFileSync(`${x}/data.7z/s0.txt`, 'source-file-content')
            fs.writeFileSync(`${x}/other.txt`, 'other')
            return x
        }

        it('TK06 來源在x/data.7z/內而目標為x/data時reject, 來源與同夾他檔逐位元不變', async function() {
            if (!has7z()) {
                this.skip()
            }
            this.timeout(120000)
            for (let [label, fun] of [
                ['zipFolder', (x) => wz.m7z.zipFolder(`${x}/data.7z/srcdir`, `${x}/data`)],
                ['zipFile', (x) => wz.m7z.zipFile(`${x}/data.7z/s0.txt`, `${x}/data`)],
            ]) {
                let x = mkSite(label)
                let before = snapOf(x)
                let err = await getRejection(fun(x))
                assert.strict.equal(errMsg(err), 'unsafe fpTar', label)
                assert.strict.deepEqual(snapOf(x), before, `${label}: x/data.7z/與同夾之檔須逐位元不變`)
                assert.strict.deepEqual(listWzip(x), [], label)
            }
        })

        it('TK07 來源檔案即實際落點(x/data.7z)而目標為x/data時reject, 來源不變', async function() {
            if (!has7z()) {
                this.skip()
            }
            this.timeout(120000)
            let x = `${fdTmp}/tk07/x`
            fs.mkdirSync(x, { recursive: true })
            fs.writeFileSync(`${x}/data.7z`, 'the source file itself')
            let before = snapOf(x)
            let err = await getRejection(wz.m7z.zipFile(`${x}/data.7z`, `${x}/data`))
            assert.strict.equal(errMsg(err), 'unsafe fpTar')
            assert.strict.deepEqual(snapOf(x), before)
            assert.strict.deepEqual(listWzip(x), [])
        })

        it('TK08 實際落點為既有資料夾(x/data.7z)時reject, 資料夾與其內容不變', async function() {
            if (!has7z()) {
                this.skip()
            }
            this.timeout(120000)
            for (let [label, fun] of [
                ['zipFolder', (src, x) => wz.m7z.zipFolder(src, `${x}/data`)],
                ['zipFile', (src, x) => wz.m7z.zipFile(`${src}/a.txt`, `${x}/data`)],
            ]) {
                let x = `${fdTmp}/tk08/${label}/x`
                mkFolder(`${x}/data.7z`, 'e')
                let before = snapOf(x)
                let err = await getRejection(fun(fdSrc, x))
                assert.strict.equal(errMsg(err), MSG_FILE, label)
                assert.strict.deepEqual(snapOf(x), before, label)
                assert.strict.deepEqual(listWzip(x), [], label)
            }
        })

        //規格: 對照: 目標為x/data而x/data.7z不存在時照常產出x/data.7z(7z補名之既有行為不變)
        it('TK09 對照: 實際落點安全時產出x/data.7z', async function() {
            if (!has7z()) {
                this.skip()
            }
            this.timeout(120000)
            let x = `${fdTmp}/tk09/x`
            fs.mkdirSync(x, { recursive: true })
            await wz.m7z.zipFolder(fdSrc, `${x}/data`)
            assert.ok(fs.statSync(`${x}/data.7z`).isFile())
            assert.ok(!fs.existsSync(`${x}/data`))
            await wz.m7z.unzip(`${x}/data.7z`, `${x}/out`)
            assert.ok(fs.existsSync(`${x}/out/srcTree/a.txt`))
            assert.strict.deepEqual(listWzip(x), [])
        })

        //規格: 同裁1甲, 實際落點為既有檔案時照常取代(取代既有檔案之既有行為保持)
        it('TK12 實際落點(x/data.7z)為既有檔案時取代之', async function() {
            if (!has7z()) {
                this.skip()
            }
            this.timeout(120000)
            let x = `${fdTmp}/tk12/x`
            fs.mkdirSync(x, { recursive: true })
            fs.writeFileSync(`${x}/data.7z`, 'old content')
            await wz.m7z.zipFolder(fdSrc, `${x}/data`)
            assert.strict.equal(fs.readFileSync(`${x}/data.7z`).subarray(0, 2).toString('latin1'), '7z')
            assert.ok(!fs.existsSync(`${x}/data`))
            assert.strict.deepEqual(listWzip(x), [])
        })

        //規格: 同裁1甲, 實際落點為連結(含指向資料夾者)時reject, 連結與其所指資料夾不變(落點以lstat判定, 不跟進連結)
        it('TK13 實際落點(x/data.7z)為連結時reject, 連結與其所指資料夾不變', async function() {
            if (!has7z()) {
                this.skip()
            }
            this.timeout(120000)
            let x = `${fdTmp}/tk13/x`
            let real = mkFolder(`${x}/real`, 'h')
            if (mkJunction(real, `${x}/data.7z`) === null) {
                this.skip()
            }
            let before = snapOf(x)
            let err = await getRejection(wz.m7z.zipFolder(fdSrc, `${x}/data`))
            assert.strict.equal(errMsg(err), MSG_FILE)
            assert.strict.deepEqual(snapOf(x), before)
            assert.strict.deepEqual(listWzip(x), [])
        })

    })

    describe('讀不到目標之狀態不當成不存在(R15)', function() {

        let MSG_STATE = 'can not read the state of fpTar'
        let MSG_REPLACE = 'failed to replace fpTar'

        //withStateFail, 執行fun期間使本套件於指定站點讀取fp狀態之lstatSync與statSync拋code(讀不到狀態者兩者皆失敗), 以呼叫堆疊認站點('entry'為入口之種類檢查, 'landing'為實際落點之種類檢查, 'commit'為取代前之備份判定), wsemi改名與刪除函數內部之讀取及其他路徑照舊; 回傳{ r, hits }, hits為命中次數(為0即未走到該站點, 斷言無效)
        let withStateFail = async (fp, code, site, fun) => {
            let lstat0 = fs.lstatSync
            let stat0 = fs.statSync
            let limit0 = Error.stackTraceLimit
            let hits = 0
            let made = false //已建立暫存資料夾(入口與落點為同一函數, 以此分辨)
            let mkdir0 = fs.mkdirSync
            fs.mkdirSync = (p, o) => {
                made = made || path.basename(String(p)).includes('.wzip-tmp-')
                return mkdir0(p, o)
            }
            let wrap = (real) => (p, ...args) => {
                if (path.resolve(String(p)) === path.resolve(fp)) {
                    Error.stackTraceLimit = 40
                    let stack = new Error('site').stack
                    Error.stackTraceLimit = limit0
                    let inWsemi = /fsRename|fsDelete/.test(stack)
                    let at = /at getKindError /.test(stack) ? (made ? 'landing' : 'entry') : (/at commit /.test(stack) ? 'commit' : '')
                    if (!inWsemi && at === site) {
                        hits++
                        throw Object.assign(new Error(`${code}: injected, stat '${p}'`), { code, path: String(p) })
                    }
                }
                return real(p, ...args)
            }
            fs.lstatSync = wrap(lstat0)
            fs.statSync = wrap(stat0)
            try {
                let r = await fun().then((v) => ({ ok: v }), (err) => ({ err }))
                return { r, hits, made }
            }
            finally {
                fs.lstatSync = lstat0
                fs.statSync = stat0
                fs.mkdirSync = mkdir0
                Error.stackTraceLimit = limit0
            }
        }

        //chkErr, 斷言reject為固定訊息(不帶路徑)且帶原錯誤碼; m7z.unzip之reject為字串(既有通道), 只有訊息
        let chkErr = (name, r, msg, code) => {
            assert.ok(r.err !== undefined, `${name}: 應reject`)
            if (name === 'm7z.unzip') {
                assert.strict.equal(r.err, `Error: ${msg}`, name)
                return
            }
            assert.ok(r.err instanceof Error, name)
            assert.strict.equal(r.err.message, msg, name)
            assert.strict.equal(r.err.code, code, name)
        }

        //六個入口: mk(fd)建立既有目標並回傳目標路徑, landing為實際落點(7z補名者與目標不同), ok(p)為取代成功之判定
        let isZip = (p) => ['PK', '7z'].includes(fs.readFileSync(p).subarray(0, 2).toString('latin1'))
        let isOut = (p) => fs.existsSync(`${p}/srcTree/a.txt`) && !fs.existsSync(`${p}/keep1.txt`)
        let mkFile = (name) => (fd) => {
            fs.mkdirSync(fd, { recursive: true })
            fs.writeFileSync(`${fd}/${name}`, 'existing')
            return `${fd}/${name}`
        }
        let mkOut = (fd) => mkFolder(`${fd}/out`, 'r15')
        let sites = {
            'mZip.zipFile': { is7z: false, mk: mkFile('o.zip'), fun: (t) => wz.mZip.zipFile(fpTxt, t), ok: isZip },
            'mZip.zipFolder': { is7z: false, mk: mkFile('o.zip'), fun: (t) => wz.mZip.zipFolder(fdSrc, t), ok: isZip },
            'mZip.unzip': { is7z: false, mk: mkOut, fun: (t) => wz.mZip.unzip(fpZip, t), ok: isOut },
            'm7z.zipFile': { is7z: true, mk: mkFile('o.7z'), fun: (t) => wz.m7z.zipFile(fpTxt, t), ok: isZip },
            'm7z.zipFolder': { is7z: true, mk: mkFile('o.7z'), fun: (t) => wz.m7z.zipFolder(fdSrc, t), ok: isZip },
            'm7z.unzip': { is7z: true, mk: mkOut, fun: (t) => wz.m7z.unzip(fp7z, t), ok: isOut },
        }

        //規格: R15「讀不到目標狀態(非不存在)時reject固定訊息'can not read the state of fpTar'(code為原生錯誤碼), 先於任何刪除、改名與寫出; 既有目標不變; 再執行即恢復」
        it('TK14 入口讀不到目標狀態時六個入口reject固定訊息, 既有目標不變且未開始寫出, 恢復後再執行成功', async function() {
            this.timeout(120000)
            for (let [name, z] of Object.entries(sites)) {
                for (let code of ['EPERM', 'EBUSY', 'EMFILE']) {
                    let fd = `${fdTmp}/tk14/${name}/${code}` //入口之拒絕先於起7z, 未安裝7-Zip時亦執行
                    let tar = z.mk(fd)
                    let before = snapOf(fd)
                    let { r, hits, made } = await withStateFail(tar, code, 'entry', () => z.fun(tar))
                    assert.ok(hits >= 1, `${name} ${code}: 注入未命中`)
                    chkErr(name, r, MSG_STATE, code)
                    assert.strict.equal(made, false, `${name} ${code}: 不得已建立暫存資料夾`)
                    assert.strict.deepEqual(snapOf(fd), before, `${name} ${code}: 既有目標須逐位元不變`)
                    if (code === 'EPERM' && (!z.is7z || has7z())) {
                        await z.fun(tar)
                        assert.ok(z.ok(tar), `${name}: 恢復後再執行應取代`)
                        assert.strict.deepEqual(listWzip(fd), [], name)
                    }
                }
            }
        })

        //規格: 同TK14; 資料夾之種類另以realpath核對是否為目錄連結, 該核對讀不到者同為讀不到狀態, 不當成連結或其他種類; 位置判定(realPathOf)之讀取照舊(見unit-pathAlias PA12)
        it('TK15 解壓目標資料夾之實體位置讀不到時reject固定訊息, 既有資料夾不變', async function() {
            let fd = `${fdTmp}/tk15`
            let tar = mkOut(fd)
            let before = snapOf(fd)
            let native0 = fs.realpathSync.native
            let hits = 0
            fs.realpathSync.native = (p, ...args) => {
                if (path.resolve(String(p)) === path.resolve(tar) && !/at realPathOf /.test(new Error('site').stack)) {
                    hits++
                    throw Object.assign(new Error('injected'), { code: 'EACCES' })
                }
                return native0(p, ...args)
            }
            let r
            try {
                r = await wz.mZip.unzip(fpZip, tar).then((v) => ({ ok: v }), (err) => ({ err }))
            }
            finally {
                fs.realpathSync.native = native0
            }
            assert.ok(hits >= 1, '注入未命中')
            chkErr('mZip.unzip', r, MSG_STATE, 'EACCES')
            assert.strict.deepEqual(snapOf(fd), before)
        })

        //規格: R15, 實際落點之種類檢查同入口: 已產出而於取代前讀不到落點狀態者reject固定訊息, 既有目標不變, 暫存清除
        it('TK16 取代前讀不到實際落點之狀態時reject固定訊息, 既有目標不變且無暫存殘留, 恢復後再執行成功', async function() {
            this.timeout(120000)
            for (let [name, z] of Object.entries(sites)) {
                if (z.is7z && !has7z()) {
                    continue
                }
                let fd = `${fdTmp}/tk16/${name}`
                let tar = z.mk(fd)
                let before = snapOf(fd)
                let { r, hits, made } = await withStateFail(tar, 'EBUSY', 'landing', () => z.fun(tar))
                assert.ok(hits >= 1 && made, `${name}: 注入未命中`)
                chkErr(name, r, MSG_STATE, 'EBUSY')
                assert.strict.deepEqual(snapOf(fd), before, `${name}: 既有目標須逐位元不變, 且無暫存或備份`)
                await z.fun(tar)
                assert.ok(z.ok(tar), `${name}: 恢復後再執行應取代`)
                assert.strict.deepEqual(listWzip(fd), [], name)
            }
        })

        //規格: 同TK16; 7z自行補副檔名時實際落點為x/data.7z而非目標x/data
        it('TK17 7z補名後之實際落點(x/data.7z)讀不到狀態時reject固定訊息, 該檔不變', async function() {
            if (!has7z()) {
                this.skip()
            }
            this.timeout(120000)
            let x = `${fdTmp}/tk17/x`
            mkFile('data.7z')(x)
            let before = snapOf(x)
            let { r, hits } = await withStateFail(`${x}/data.7z`, 'EPERM', 'landing', () => wz.m7z.zipFile(fpTxt, `${x}/data`))
            assert.ok(hits >= 1, '注入未命中')
            chkErr('m7z.zipFile', r, MSG_STATE, 'EPERM')
            assert.strict.deepEqual(snapOf(x), before)
        })

        //規格: R15「取代前之備份判定讀不到目標狀態者不當成不存在而略過備份, 於移開或就位之前即reject'failed to replace fpTar'(code為原生錯誤碼)」
        it('TK18 備份判定讀不到目標狀態時reject固定訊息, 未改名, 既有目標不變, 恢復後再執行成功', async function() {
            this.timeout(120000)
            for (let [name, held] of [['mZip.unzip', false], ['mZip.zipFile', true]]) {
                if (held && process.platform !== 'win32') {
                    continue //檔案目標須於覆蓋改名失敗後才走備份判定, 以持檔造成(Windows語意)
                }
                let z = sites[name]
                let fd = `${fdTmp}/tk18/${name}`
                let tar = z.mk(fd)
                let before = snapOf(fd)
                let moved = [] //成功之改名
                let rename0 = fs.renameSync
                fs.renameSync = (a, b) => {
                    let v = rename0(a, b)
                    moved.push([path.basename(String(a)), path.basename(String(b))])
                    return v
                }
                let h = held ? fs.openSync(tar, 'r') : null
                let t
                try {
                    t = await withStateFail(tar, 'EPERM', 'commit', () => z.fun(tar))
                }
                finally {
                    fs.renameSync = rename0
                    if (h !== null) {
                        fs.closeSync(h)
                    }
                }
                assert.ok(t.hits >= 1, `${name}: 注入未命中`)
                chkErr(name, t.r, MSG_REPLACE, 'EPERM')
                assert.strict.deepEqual(moved, [], `${name}: 不得已移開或就位`)
                assert.strict.deepEqual(snapOf(fd), before, `${name}: 既有目標須逐位元不變, 且無暫存或備份`)
                await z.fun(tar)
                assert.ok(z.ok(tar), `${name}: 恢復後再執行應取代`)
                assert.strict.deepEqual(listWzip(fd), [], name)
            }
        })

        //withMoved, 執行fun期間, 既有目標tar一被移開為備份(名稱含.wzip-old-)即呼叫一次onMoved, 之後readFail(呼叫堆疊)為真之tar狀態讀取(lstatSync、statSync、realpathSync.native)拋code
        //檔案目標之覆蓋改名先以非占用類碼拋錯(不重試), 使其走移開再就位(同B11); 回傳{ r, moved, hits }
        let withMoved = async (tar, code, { onMoved = () => {}, readFail = () => false }, fun) => {
            let abs = path.resolve(tar)
            let real = { lstatSync: fs.lstatSync, statSync: fs.statSync, renameSync: fs.renameSync, native: fs.realpathSync.native }
            let moved = 0
            let hits = 0
            fs.renameSync = (a, b) => {
                if (moved === 0 && path.resolve(String(b)) === abs && fs.existsSync(abs)) {
                    throw Object.assign(new Error('injected'), { code: 'EEXIST' })
                }
                let v = real.renameSync(a, b)
                if (path.resolve(String(a)) === abs && String(b).includes('.wzip-old-')) {
                    moved++
                    onMoved()
                }
                return v
            }
            let wrap = (f) => (p, ...args) => {
                if (moved > 0 && path.resolve(String(p)) === abs && readFail(new Error('site').stack)) {
                    hits++
                    throw Object.assign(new Error(`${code}: injected, stat '${p}'`), { code, path: String(p) })
                }
                return f(p, ...args)
            }
            fs.lstatSync = wrap(real.lstatSync)
            fs.statSync = wrap(real.statSync)
            fs.realpathSync.native = wrap(real.native)
            try {
                let r = await fun().then((v) => ({ ok: v }), (err) => ({ err }))
                return { r, moved, hits }
            }
            finally {
                fs.lstatSync = real.lstatSync
                fs.statSync = real.statSync
                fs.renameSync = real.renameSync
                fs.realpathSync.native = real.native
            }
        }

        //規格: R15「目標移開為備份後讀不到其狀態者, 就位失敗而把備份還原為目標」: 既有目標仍在原位且逐位元不變, 不留名稱含.wzip-old-之項目; wsemi之改名函數須讀得到狀態才改名, 故還原不得只靠它
        for (let [label, readFail] of [
            ['其後一直讀不到', () => true],
            ['只在改名函數內讀不到(還原前已可讀而為不存在)', (stack) => /fsRename/.test(stack)],
        ]) {
            it(`TK20 目標移開後讀不到其狀態(${label})時還原既有目標並reject固定訊息, 恢復後再執行成功`, async function() {
                this.timeout(120000)
                for (let [name, z] of Object.entries(sites)) {
                    if (z.is7z && !has7z()) {
                        continue
                    }
                    for (let code of name === 'mZip.unzip' ? ['EPERM', 'EBUSY', 'EMFILE'] : ['EPERM']) {
                        let fd = `${fdTmp}/tk20/${readFail('') ? 'all' : 'part'}/${name}/${code}`
                        let tar = z.mk(fd)
                        let before = snapOf(fd)
                        let { r, moved, hits } = await withMoved(tar, code, { readFail }, () => z.fun(tar))
                        assert.strict.equal(moved, 1, `${name} ${code}: 目標應已移開過一次`)
                        assert.ok(hits >= 1, `${name} ${code}: 注入未命中`)
                        chkErr(name, r, MSG_REPLACE, code)
                        assert.strict.deepEqual(snapOf(fd), before, `${name} ${code}: 既有目標須在原位且逐位元不變, 且無暫存或備份`)
                        await z.fun(tar)
                        assert.ok(z.ok(tar), `${name} ${code}: 恢復後再執行應取代`)
                        assert.strict.deepEqual(listWzip(fd), [], `${name} ${code}`)
                    }
                }
            })
        }

        //規格: R15「還原時目標處已有他項(移開後由他行程放入)者不蓋, 備份留於目標同層」
        it('TK21 目標移開後由他行程放入他項時不蓋掉他項, 原內容留為備份', async function() {
            this.timeout(120000)
            for (let name of ['mZip.zipFile', 'mZip.unzip']) {
                let z = sites[name]
                let fd = `${fdTmp}/tk21/${name}`
                let tar = z.mk(fd)
                let old = snapOf(fd)
                let { r, moved } = await withMoved(tar, 'EPERM', { onMoved: () => fs.writeFileSync(tar, 'item of another process') }, () => z.fun(tar))
                assert.strict.equal(moved, 1, name)
                assert.ok(r.err instanceof Error && r.err.message === MSG_REPLACE, `${name}: ${errMsg(r.err)}`)
                assert.strict.equal(fs.readFileSync(tar, 'utf8'), 'item of another process', name)
                let left = listWzip(fd)
                assert.strict.equal(left.length, 1, `${name}: ${left.join()}`)
                assert.ok(left[0].includes('.wzip-old-'), `${name}: ${left[0]}`)
                assert.strict.deepEqual(r.err.leftovers, [path.resolve(fd, left[0])], `${name}: 殘留之備份須列於leftovers`)
                fs.rmSync(tar)
                fs.renameSync(`${fd}/${left[0]}`, tar)
                assert.strict.deepEqual(snapOf(fd), old, `${name}: 備份須為原內容`)
            }
        })

        //規格: R15「單檔目標以建立硬連結後刪去備份名還原, 該位置已有他項者連結必失敗而不蓋掉」: 移開後由他行程放入檔案且其狀態讀不到者(看不出已有他項)亦不得蓋掉, 備份留下並列於leftovers
        it('TK23 單檔目標移開後由他行程放入檔案且讀不到其狀態時不蓋掉該檔, 備份列於leftovers', async function() {
            this.timeout(120000)
            for (let name of ['mZip.zipFile', 'mZip.zipFolder', 'm7z.zipFile', 'm7z.zipFolder']) {
                let z = sites[name]
                if (z.is7z && !has7z()) {
                    continue
                }
                let fd = `${fdTmp}/tk23/${name}`
                let tar = z.mk(fd)
                let { r, moved, hits } = await withMoved(tar, 'EPERM', { onMoved: () => fs.writeFileSync(tar, 'item of another process'), readFail: () => true }, () => z.fun(tar))
                assert.strict.equal(moved, 1, name)
                assert.ok(hits >= 1, `${name}: 注入未命中`)
                chkErr(name, r, MSG_REPLACE, 'EPERM')
                assert.strict.equal(fs.readFileSync(tar, 'utf8'), 'item of another process', name)
                let left = listWzip(fd)
                assert.strict.equal(left.length, 1, `${name}: ${left.join()}`)
                assert.strict.equal(fs.readFileSync(`${fd}/${left[0]}`, 'utf8'), 'existing', `${name}: 備份須為原內容`)
                assert.strict.deepEqual(r.err.leftovers, [path.resolve(fd, left[0])], name)
            }
        })

        //規格: R15「檔案系統不支援硬連結者, 單檔目標之備份留於目標同層並列於leftovers」: 不改以會蓋掉他項之改名還原; 原錯誤與其code不變
        it('TK24 不支援硬連結時單檔目標之備份留下並列於leftovers, 原錯誤不變', async function() {
            this.timeout(120000)
            let z = sites['mZip.zipFile']
            for (let code of ['EPERM', 'ENOTSUP']) {
                let fd = `${fdTmp}/tk24/${code}`
                let tar = z.mk(fd)
                let link0 = fs.linkSync
                let n = 0
                fs.linkSync = () => {
                    n++
                    throw Object.assign(new Error('injected'), { code })
                }
                let t
                try {
                    t = await withMoved(tar, 'EBUSY', { readFail: () => true }, () => z.fun(tar))
                }
                finally {
                    fs.linkSync = link0
                }
                assert.strict.deepEqual([t.moved, n], [1, 1], code)
                chkErr('mZip.zipFile', t.r, MSG_REPLACE, 'EBUSY')
                assert.ok(!fs.existsSync(tar), code)
                let left = listWzip(fd)
                assert.strict.equal(left.length, 1, `${code}: ${left.join()}`)
                assert.strict.equal(fs.readFileSync(`${fd}/${left[0]}`, 'utf8'), 'existing', code)
                assert.strict.deepEqual(t.r.err.leftovers, [path.resolve(fd, left[0])], code)
            }
        })

        //規格: R15「路徑過長(ENAMETOOLONG)不視為不存在, 同為讀不到」(真檔案系統): 六個入口reject固定訊息且帶該碼, 不建立任何項目; 再執行結果相同(非暫時問題, README)
        it('TK22 目標路徑超過作業系統長度上限時reject固定訊息且code為ENAMETOOLONG, 不建立任何項目', async function() {
            this.timeout(120000)
            let fd = `${fdTmp}/tk22`
            fs.mkdirSync(fd, { recursive: true })
            let tail = process.platform === 'win32' ? Array.from({ length: 200 }, () => 'n'.repeat(200)).join('/') : 'n'.repeat(300)
            let tar = `${fd}/${tail}`
            assert.throws(() => fs.lstatSync(tar), { code: 'ENAMETOOLONG' })
            for (let [name, z] of Object.entries(sites)) {
                for (let i of [1, 2]) {
                    let r = await z.fun(tar).then((v) => ({ ok: v }), (err) => ({ err }))
                    chkErr(`${name}`, r, MSG_STATE, 'ENAMETOOLONG')
                    assert.strict.deepEqual(fs.readdirSync(fd), [], `${name} 第${i}次`)
                }
            }
        })

        //規格: R15「路徑過長者同為讀不到, 於入口拒絕」; Windows對單段逾255個字元之路徑回ENOENT(形同不存在), 由本套件判定: 任一段過長皆先於建立資料夾reject, 不留下新建之上層; 恰255者不在此限(見unit-longName)
        it('TK25 目標任一段超過255個字元時於入口reject固定訊息且code為ENAMETOOLONG, 不建立任何項目', async function() {
            this.timeout(120000)
            let fd = `${fdTmp}/tk25`
            fs.mkdirSync(fd, { recursive: true })
            for (let [name, z] of Object.entries(sites)) {
                for (let [label, tail] of [['末段', `new/${'x'.repeat(252)}.zip`], ['中段', `new/${'x'.repeat(256)}/o.zip`]]) {
                    let r = await z.fun(`${fd}/${tail}`).then((v) => ({ ok: v }), (err) => ({ err }))
                    chkErr(name, r, MSG_STATE, 'ENAMETOOLONG')
                    assert.strict.deepEqual(fs.readdirSync(fd), [], `${name} ${label}`)
                }
            }
        })

        //規格: R12已知限制⑧(README〈Breaking changes〉): Windows上實際落點之任一段名稱以點或半形空白結尾, 或為無副檔名之保留裝置名者, 改名函數拒收: reject固定訊息(不帶code), 既有同名目標不變且無暫存; 含副檔名之保留名(con.zip)照常產出
        it('TK26 目標為Windows其他程式開不了之名稱時reject固定訊息, 既有同名目標不變且無暫存(wsemi 1.9.128起)', async function() {
            this.timeout(120000)
            if (process.platform !== 'win32' || isWsemiBefore('1.9.128')) {
                this.skip() //其他平台為合法名稱; 早於1.9.128者照常產出
            }
            for (let [name, z] of Object.entries(sites)) {
                if (z.is7z && !has7z()) {
                    continue
                }
                let fd = path.resolve(`${fdTmp}/tk26/${name}`)
                let isZipFun = name.includes('.zip')
                try {
                    for (let n of name.startsWith('m7z.zip') ? ['x./o.7z', 'NUL/o.7z'] : ['o.', 'o ', 'NUL', 'x./o', 'CON/o']) { //m7z之壓縮由7z改寫末段名稱(尾端點去除、無副檔名者補.7z), 只有中間段會是此類名稱
                        for (let old of [false, true]) {
                            let label = `${name} ${JSON.stringify(n)} ${old ? '既有' : '不存在'}`
                            let tar = `\\\\?\\${path.join(fd, n)}`
                            fs.mkdirSync(path.dirname(tar), { recursive: true })
                            if (old && isZipFun) {
                                fs.writeFileSync(tar, 'existing')
                            }
                            else if (old) {
                                fs.mkdirSync(tar)
                                fs.writeFileSync(`${tar}\\keep.txt`, 'existing')
                            }
                            let r = await z.fun(`${fd}/${n}`).then((v) => ({ ok: v }), (err) => ({ err }))
                            chkErr(name, r, MSG_REPLACE, undefined)
                            assert.strict.deepEqual(fs.readdirSync(path.dirname(tar)), old ? [path.basename(tar)] : [], label)
                            if (old) {
                                assert.strict.equal(fs.readFileSync(isZipFun ? tar : `${tar}\\keep.txt`, 'utf8'), 'existing', label)
                            }
                            fs.rmSync(`\\\\?\\${fd}`, { recursive: true, force: true })
                        }
                    }
                    //上層資料夾尚不存在而為此類名稱者, 先於建立即拒收, 不留下空資料夾
                    fs.mkdirSync(fd, { recursive: true })
                    for (let n of ['x./o.7z', 'x /y/o.7z', 'CON/o.7z']) {
                        chkErr(name, await z.fun(`${fd}/${n}`).then((v) => ({ ok: v }), (err) => ({ err })), MSG_REPLACE, undefined)
                        assert.strict.deepEqual(fs.readdirSync(`\\\\?\\${fd}`), [], `${name} ${n}`)
                    }

                    await z.fun(`${fd}/con.${z.is7z ? '7z' : 'zip'}`)
                    assert.ok(z.ok(`${fd}/con.${z.is7z ? '7z' : 'zip'}`), name)
                }
                finally {
                    fs.rmSync(`\\\\?\\${fd}`, { recursive: true, force: true }) //一般寫法刪不掉此類名稱
                }
            }
        })

        //規格: R15對照: 真的不存在(ENOENT; 上層資料夾亦不存在)者照常產出, 不得因區分讀不到而改為拒絕
        it('TK19 對照: 目標不存在(含上層資料夾不存在)時照常產出', async function() {
            this.timeout(120000)
            for (let [name, z] of Object.entries(sites)) {
                if (z.is7z && !has7z()) {
                    continue
                }
                let fd = `${fdTmp}/tk19/${name}`
                for (let tar of [`${fd}/new/up/o.${z.is7z ? '7z' : 'zip'}`, `${fd}/new/o2.${z.is7z ? '7z' : 'zip'}`]) {
                    assert.throws(() => fs.lstatSync(tar), { code: 'ENOENT' })
                    await z.fun(tar)
                    assert.ok(z.ok(tar), `${name}: ${tar}`)
                    assert.strict.deepEqual(listWzip(path.dirname(tar)), [], name)
                }
            }
        })

    })

    describe('含NUL之目標(Z7)', function() {

        //規格: 目標含NUL字元者一律reject為'invalid fpTar', 且先於建立上層資料夾(原為建了上層資料夾才因Node之ERR_INVALID_ARG_VALUE失敗而留下空資料夾)
        it('TK10 目標含NUL時六個入口reject為invalid fpTar且不建立任何上層資料夾', async function() {
            this.timeout(120000)
            let entries = {
                'mZip.zipFile': (t) => wz.mZip.zipFile(fpTxt, t),
                'mZip.zipFolder': (t) => wz.mZip.zipFolder(fdSrc, t),
                'mZip.unzip': (t) => wz.mZip.unzip(fpZip, t),
                'm7z.zipFile': (t) => wz.m7z.zipFile(fpTxt, t),
                'm7z.zipFolder': (t) => wz.m7z.zipFolder(fdSrc, t),
                'm7z.unzip': (t) => wz.m7z.unzip(fp7z, t),
            }
            for (let [name, fun] of Object.entries(entries)) {
                let fd = `${fdTmp}/tk10/${name}` //路徑之拒絕先於起7z, 未安裝7-Zip時亦執行
                for (let [label, t] of [['末段含NUL', `${fd}/newup/o\0.zip`], ['中段含NUL', `${fd}/new\0up/o.zip`]]) {
                    let err = await getRejection(fun(t))
                    assert.strict.equal(err, 'invalid fpTar', `${name} ${label}`)
                    assert.ok(!fs.existsSync(`${fd}/newup`), `${name} ${label}: 不得建立上層資料夾`)
                    assert.ok(!fs.existsSync(fd), `${name} ${label}: 不得建立任何資料夾`)
                }
            }
        })

    })

})
