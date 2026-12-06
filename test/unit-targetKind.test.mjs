import fs from 'fs'
import path from 'path'
import assert from 'assert'
import wz from '../src/WZip.mjs'
import { has7z, buildSrcTree, getRejection, errMsg, snapOf } from './tools/helpers.mjs'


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
