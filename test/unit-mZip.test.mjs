import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { execFileSync, spawnSync } from 'child_process'
import { fileURLToPath } from 'url'
import wz from '../src/WZip.mjs'
import { ZipWriter, Uint8ArrayWriter, TextReader } from '@zip.js/zip.js'
import { has7z, run7z, makeZip, makeItemsZip, replaceName, makeSlipZip, makeDupZip, buildSrcTree, zipEntries, findFalseAcceptPassword, getRejection, errMsg, treeOf, sha, assertSameTree } from './tools/helpers.mjs'


describe('mZip', function() {

    let fdTmp = './test/_tmp/mZip'
    let fdSrc = `${fdTmp}/srcTree`
    let fdEmpty = `${fdTmp}/emptyDir`
    let fpTxt = `${fdSrc}/a.txt`
    let fpZh = `${fdSrc}/中文目錄/檔案(中文).txt`
    let fpZero = `${fdSrc}/zero.bin`
    let pw = 'abc'

    before(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        fs.mkdirSync(fdEmpty, { recursive: true })
        buildSrcTree(fdSrc)
    })

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        try {
            fs.rmdirSync('./test/_tmp') //僅於已無其他測試暫存時移除
        }
        catch (err) {}
    })

    describe('目標處理', function() {

        //listWzip, 列出資料夾內暫存或備份(名稱含.wzip-)之項目
        let listWzip = (fd) => fs.readdirSync(fd).filter((v) => v.includes('.wzip-'))

        //規格: JSDoc「操作失敗時不變動既有目標」
        it('TG01 操作中失敗時既有目標不變', async function() {
            let fd = `${fdTmp}/tg01`
            fs.mkdirSync(fd, { recursive: true })
            for (let fun of [(t) => wz.mZip.zipFile(fpTxt, t, { pw: 123 }), (t) => wz.mZip.zipFolder(fdSrc, t, { pw: 123 })]) {
                let fp = `${fd}/exist.zip`
                fs.writeFileSync(fp, 'existing')
                assert.ok(await getRejection(fun(fp)))
                assert.strict.equal(fs.readFileSync(fp, 'utf8'), 'existing')
            }
            let fpPW = `${fd}/pw.zip`
            await wz.mZip.zipFolder(fdSrc, fpPW, { pw })
            for (let [src, opt] of [[fpTxt, {}], [fpPW, { pw: 'abd' }]]) {
                let fdOut = `${fd}/existDir`
                fs.rmSync(fdOut, { recursive: true, force: true })
                fs.mkdirSync(fdOut, { recursive: true })
                fs.writeFileSync(`${fdOut}/keep.txt`, 'keep')
                assert.ok(await getRejection(wz.mZip.unzip(src, fdOut, opt)), src)
                assert.strict.deepEqual(treeOf(fdOut), ['keep.txt'], src)
            }
        })

        //規格: 暫存與備份僅於操作期間存在
        it('TG02 成功或失敗後目標同層無暫存或備份殘留', async function() {
            let fd = `${fdTmp}/tg02`
            fs.mkdirSync(fd, { recursive: true })
            await wz.mZip.zipFile(fpTxt, `${fd}/a.zip`)
            await wz.mZip.zipFile(fpTxt, `${fd}/a.zip`)
            await wz.mZip.zipFolder(fdSrc, `${fd}/b.zip`)
            await wz.mZip.unzip(`${fd}/b.zip`, `${fd}/out`)
            await wz.mZip.unzip(`${fd}/b.zip`, `${fd}/out`)
            await getRejection(wz.mZip.unzip(fpTxt, `${fd}/out`))
            await getRejection(wz.mZip.zipFile(fpTxt, `${fd}/a.zip`, { pw: 123 }))
            assert.strict.deepEqual(listWzip(fd), [])
            assertSameTree(fdSrc, `${fd}/out/srcTree`)
        })

        //規格: fpTar須為非空字串
        it('TG03 fpTar非字串或空字串時reject', async function() {
            let fpZip = `${fdTmp}/tg03.zip`
            await wz.mZip.zipFile(fpTxt, fpZip)
            for (let t of [undefined, null, 123, '']) {
                assert.strict.equal(await getRejection(wz.mZip.zipFile(fpTxt, t)), 'invalid fpTar', String(t))
                assert.strict.equal(await getRejection(wz.mZip.zipFolder(fdSrc, t)), 'invalid fpTar', String(t))
                assert.strict.equal(await getRejection(wz.mZip.unzip(fpZip, t)), 'invalid fpTar', String(t))
            }
        })

        //規格: 以結果取代既有目標失敗時須還原既有目標
        it('TG04 以結果取代既有目標之改名失敗時還原既有目標', async function() {
            let fd = `${fdTmp}/tg04`
            fs.mkdirSync(fd, { recursive: true })
            let fp = `${fd}/a.zip`
            fs.writeFileSync(fp, 'existing')
            let rename0 = fs.renameSync
            fs.renameSync = (a, b) => {
                if (path.resolve(String(b)) === path.resolve(fp) && !String(a).includes('.wzip-old-')) {
                    throw Object.assign(new Error('mock rename failure'), { code: 'EXDEV' }) //僅擋「產物改名為目標」, 備份與還原照常
                }
                return rename0(a, b)
            }
            let err
            try {
                err = await getRejection(wz.mZip.zipFile(fpTxt, fp))
            }
            finally {
                fs.renameSync = rename0
            }
            assert.strict.equal(errMsg(err), 'failed to replace fpTar') //固定訊息不帶路徑, code保留原生錯誤碼
            assert.strict.equal(err.code, 'EXDEV')
            assert.strict.equal(fs.readFileSync(fp, 'utf8'), 'existing')
            assert.strict.deepEqual(listWzip(fd), [])
        })

        //規格: JSDoc「目標不得為根目錄、目前工作目錄或其上層、來源本身或來源之上層(否則reject)」
        it('TG07 目標為來源本身、來源之上層或工作目錄時reject且皆不變動', async function() {
            let fd = `${fdTmp}/tg07`
            let fdBox = `${fd}/box`
            fs.mkdirSync(fdBox, { recursive: true })
            let fpZip = `${fdBox}/a.zip`
            await wz.mZip.zipFile(fpTxt, fpZip)
            assert.strict.equal(await getRejection(wz.mZip.unzip(fpZip, fdBox)), 'unsafe fpTar') //解壓至壓縮檔所在資料夾
            assert.strict.equal(await getRejection(wz.mZip.zipFile(fpZip, fpZip)), 'unsafe fpTar')
            assert.strict.equal(await getRejection(wz.mZip.zipFolder(fdBox, fdBox)), 'unsafe fpTar')
            assert.strict.equal(await getRejection(wz.mZip.zipFolder(fdBox, fd)), 'unsafe fpTar')
            assert.strict.deepEqual(treeOf(fd), ['box/', 'box/a.zip'])
            //工作目錄: 於沙箱資料夾切換工作目錄後以'.'為目標, 來源位於沙箱外
            let fdSandbox = path.resolve(fd, 'sandbox')
            fs.mkdirSync(fdSandbox, { recursive: true })
            fs.writeFileSync(path.join(fdSandbox, 'keep.txt'), 'keep')
            let fpZipAbs = path.resolve(fpZip)
            let cwd0 = process.cwd()
            let errs = []
            process.chdir(fdSandbox)
            try {
                errs.push(await getRejection(wz.mZip.unzip(fpZipAbs, '.')))
                errs.push(await getRejection(wz.mZip.zipFile(fpZipAbs, '.')))
            }
            finally {
                process.chdir(cwd0)
            }
            assert.strict.deepEqual(errs, ['unsafe fpTar', 'unsafe fpTar'])
            assert.strict.deepEqual(treeOf(fdSandbox), ['keep.txt'])
        })

        //規格: JSDoc「目標位於來源資料夾內時不含目標本身」(與修改前先刪除目標再壓縮之結果相同)
        it('TG08 目標位於來源資料夾內時壓縮檔不含目標本身與暫存', async function() {
            let fdBox = `${fdTmp}/tg08/box`
            fs.mkdirSync(fdBox, { recursive: true })
            fs.writeFileSync(`${fdBox}/a.txt`, 'aaa')
            let fpInner = `${fdBox}/inner.zip`
            await wz.mZip.zipFolder(fdBox, fpInner)
            await wz.mZip.zipFolder(fdBox, fpInner) //第二次時目標已存在於來源內
            assert.strict.deepEqual((await wz.mZip.listEntries(fpInner)).map((v) => v.filename), ['box/', 'box/a.txt'])
        })

        //listSorted, 壓縮檔內項目名(排序後)
        let listSorted = async (fp) => (await wz.mZip.listEntries(fp)).map((v) => v.filename).sort()

        //規格: JSDoc「目標位於來源資料夾內時不含目標本身」; 是否為目標本身依平台判定(Windows不分大小寫, posix區分), 名稱僅以目標名稱起首之他檔不排除
        it('TG09 目標與既有目標之檔名大小寫不同時依平台判定是否為目標本身', async function() {
            let fdBox = `${fdTmp}/tg09/box`
            fs.mkdirSync(fdBox, { recursive: true })
            fs.writeFileSync(`${fdBox}/a.txt`, 'aaa')
            fs.writeFileSync(`${fdBox}/OLD.zip.txt`, 'keep')
            await wz.mZip.zipFolder(fdBox, `${fdBox}/Old.zip`)
            await wz.mZip.zipFolder(fdBox, `${fdBox}/OLD.zip`) //Windows下與Old.zip為同一檔
            let exp = process.platform === 'win32' ? ['box/', 'box/OLD.zip.txt', 'box/a.txt'] : ['box/', 'box/OLD.zip.txt', 'box/Old.zip', 'box/a.txt']
            assert.strict.deepEqual(await listSorted(`${fdBox}/OLD.zip`), exp)
        })

        it('TG10 來源路徑之大小寫與目標不同時仍不含目標本身(Windows)', async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let fd = `${fdTmp}/tg10`
            let fdBox = `${fd}/box`
            fs.mkdirSync(fdBox, { recursive: true })
            fs.writeFileSync(`${fdBox}/a.txt`, 'aaa')
            await wz.mZip.zipFolder(fdBox, `${fdBox}/old.zip`)
            for (let src of [`${fd}/BOX`, fdBox.toUpperCase()]) {
                await wz.mZip.zipFolder(src, `${fdBox}/old.zip`) //既有目標位於來源內, 壓縮檔內根目錄名沿用來源之寫法
                assert.strict.deepEqual(await listSorted(`${fdBox}/old.zip`), ['BOX/', 'BOX/a.txt'], src)
            }
        })

        //規格: 目標無法建立時reject
        it('TG05 目標無法建立(上層路徑為檔案)時reject', async function() {
            fs.writeFileSync(`${fdTmp}/tg05blocker`, 'x')
            await wz.mZip.zipFile(fpTxt, `${fdTmp}/tg05.zip`)
            assert.ok(await getRejection(wz.mZip.unzip(`${fdTmp}/tg05.zip`, `${fdTmp}/tg05blocker/out`)))
            assert.ok(await getRejection(wz.mZip.zipFolder(fdSrc, `${fdTmp}/tg05blocker/x.zip`)))
            assert.strict.equal(fs.readFileSync(`${fdTmp}/tg05blocker`, 'utf8'), 'x')
        })

    })

    describe('README範例流程', function() {

        //規格: README「Example for ZIP」(原zip.test.mjs之情境): 以repo之test/input素材(中文檔名、xlsx)壓縮單檔與資料夾(含密碼), 輸出資料夾不存在時自動建立, 解壓後內容與來源相同
        it('RD01 單檔與資料夾(含密碼)壓縮後解壓內容與來源相同', async function() {
            let fdOut = `${fdTmp}/readme/outputZip`
            let fpSrc1 = './test/input/file1(中文).txt'
            let fpSrc2 = './test/input/folder1'
            await wz.mZip.zipFile(fpSrc1, `${fdOut}/test1.zip`)
            await wz.mZip.zipFolder(fpSrc2, `${fdOut}/test2.zip`)
            await wz.mZip.zipFolder(fpSrc2, `${fdOut}/test2PW.zip`, { pw })
            await wz.mZip.unzip(`${fdOut}/test1.zip`, `${fdOut}/extract/test1`)
            await wz.mZip.unzip(`${fdOut}/test2.zip`, `${fdOut}/extract/test2`)
            await wz.mZip.unzip(`${fdOut}/test2PW.zip`, `${fdOut}/extract/test2PW`, { pw })
            assert.strict.equal(sha(`${fdOut}/extract/test1/file1(中文).txt`), sha(fpSrc1))
            assertSameTree(fpSrc2, `${fdOut}/extract/test2/folder1`)
            assertSameTree(fpSrc2, `${fdOut}/extract/test2PW/folder1`)
        })

    })

    describe('zipFile', function() {

        //規格: JSDoc「壓縮檔案」, 壓縮檔內以檔名為項目, 解壓後內容與來源相同
        it('ZF01 單檔壓縮後解壓內容一致, 項目名為檔名', async function() {
            let fp = `${fdTmp}/zf01.zip`
            await wz.mZip.zipFile(fpTxt, fp)
            assert.strict.deepEqual((await wz.mZip.listEntries(fp)).map((v) => v.filename), ['a.txt'])
            await wz.mZip.unzip(fp, `${fdTmp}/zf01Out`)
            assert.strict.equal(sha(`${fdTmp}/zf01Out/a.txt`), sha(fpTxt))
        })

        //規格: 同上, 中文檔名須保留
        it('ZF02 中文檔名保留且內容一致', async function() {
            let fp = `${fdTmp}/zf02.zip`
            await wz.mZip.zipFile(fpZh, fp)
            assert.strict.deepEqual((await wz.mZip.listEntries(fp)).map((v) => v.filename), ['檔案(中文).txt'])
            assert.strict.equal(await wz.mZip.readEntry(fp, '檔案(中文).txt'), fs.readFileSync(fpZh, 'utf8'))
        })

        //規格: 同上, 0位元組檔案亦可往返
        it('ZF03 0位元組檔案可往返', async function() {
            let fp = `${fdTmp}/zf03.zip`
            await wz.mZip.zipFile(fpZero, fp)
            await wz.mZip.unzip(fp, `${fdTmp}/zf03Out`)
            assert.strict.equal(fs.statSync(`${fdTmp}/zf03Out/zero.bin`).size, 0)
        })

        //規格: JSDoc opt.level「0為不壓縮而9為最高壓縮，預設9」
        it('ZF04 level預設為壓縮, level 0為不壓縮, 皆可還原', async function() {
            let fp9 = `${fdTmp}/zf04-9.zip`
            let fp0 = `${fdTmp}/zf04-0.zip`
            await wz.mZip.zipFile(fpTxt, fp9)
            await wz.mZip.zipFile(fpTxt, fp0, { level: 0 })
            let e9 = (await wz.mZip.listEntries(fp9))[0]
            let e0 = (await wz.mZip.listEntries(fp0))[0]
            assert.ok(e9.compressedSize < e9.uncompressedSize, `level 9 ${e9.compressedSize}/${e9.uncompressedSize}`)
            assert.strict.equal(e0.compressedSize, e0.uncompressedSize)
            for (let fp of [fp9, fp0]) {
                assert.strict.equal(await wz.mZip.readEntry(fp, 'a.txt'), fs.readFileSync(fpTxt, 'utf8'))
            }
        })

        //規格: JSDoc opt.level「範圍為0至9」, 範圍外或非整數須reject
        it('ZF05 level超出0至9或非整數時reject', async function() {
            for (let level of [-1, 10, 'abc', 5.5]) {
                assert.match(errMsg(await getRejection(wz.mZip.zipFile(fpTxt, `${fdTmp}/zf05.zip`, { level }))), /^invalid opt\.level: must be an integer from 0 to 9$/, String(level))
            }
        })

        //規格: 參數無效時須於變動目標前reject, 既有目標不得因此遺失
        it('ZF13 level無效時不刪除既有目標檔', async function() {
            for (let fun of [(t) => wz.mZip.zipFile(fpTxt, t, { level: 10 }), (t) => wz.mZip.zipFolder(fdSrc, t, { level: 10 })]) {
                let fp = `${fdTmp}/zf13.zip`
                fs.writeFileSync(fp, 'existing')
                assert.match(errMsg(await getRejection(fun(fp))), /^invalid opt\.level: must be an integer from 0 to 9$/)
                assert.strict.equal(fs.readFileSync(fp, 'utf8'), 'existing')
            }
        })

        //規格: JSDoc opt.pw; 程式註解「使用ZipCrypto…維持與舊版相同相容性」
        it('ZF06 給密碼時以ZipCrypto加密, 正確密碼可還原, 無密碼或錯誤密碼reject', async function() {
            let fp = `${fdTmp}/zf06.zip`
            await wz.mZip.zipFile(fpTxt, fp, { pw })
            let es = await zipEntries(fp)
            assert.ok(es.length === 1 && es[0].encrypted && es[0].zipCrypto, 'ZipCrypto')
            assert.strict.equal(await wz.mZip.readEntry(fp, 'a.txt', { pw }), fs.readFileSync(fpTxt, 'utf8'))
            assert.match(errMsg(await getRejection(wz.mZip.unzip(fp, `${fdTmp}/zf06Out`))), /encrypted entry/)
            assert.ok(await getRejection(wz.mZip.unzip(fp, `${fdTmp}/zf06Out`, { pw: 'abd' })))
        })

        //規格: 程式之來源檢查與其訊息
        //規格: JSDoc「壓縮檔內項目名為來源檔名」, 與來源寫法無關; 'f.txt/.'、'f.txt/x/..'僅Windows接受(posix下來源不存在)
        it('ZF14 來源以/.或/子層/..結尾仍指向該檔時項目名為檔名(Windows)', async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let fd = `${fdTmp}/zf14`
            fs.mkdirSync(fd, { recursive: true })
            fs.writeFileSync(`${fd}/f.txt`, 'f')
            for (let [i, src] of [`${fd}/f.txt/.`, `${fd}/f.txt/z/..`, `${fd}\\f.txt\\.`].entries()) {
                await wz.mZip.zipFile(src, `${fd}/o${i}.zip`)
                assert.strict.deepEqual((await zipEntries(`${fd}/o${i}.zip`, { filenameValidation: 'tolerant' })).map((v) => v.filename), ['f.txt'], src)
            }
        })

        it('ZF07 來源不存在或為資料夾時reject', async function() {
            assert.strict.equal(await getRejection(wz.mZip.zipFile(`${fdTmp}/nope.txt`, `${fdTmp}/zf07.zip`)), 'invalid path of source file')
            assert.strict.equal(await getRejection(wz.mZip.zipFile(fdSrc, `${fdTmp}/zf07.zip`)), 'path of source is not file')
        })

        //規格: JSDoc「目標上層資料夾不存在時會自動建立」(README範例先刪輸出資料夾再壓縮)
        it('ZF08 目標上層資料夾不存在時自動建立', async function() {
            let fp = `${fdTmp}/zf08/a/b/c.zip`
            await wz.mZip.zipFile(fpTxt, fp)
            assert.strict.equal(await wz.mZip.readEntry(fp, 'a.txt'), fs.readFileSync(fpTxt, 'utf8'))
        })

        //規格: JSDoc「目標檔案已存在時會先刪除後重建」(程式註解「刪除儲存對象」)
        it('ZF09 目標已存在時覆寫而非追加', async function() {
            let fp = `${fdTmp}/zf09.zip`
            await wz.mZip.zipFile(fpTxt, fp)
            await wz.mZip.zipFile(fpZero, fp)
            assert.strict.deepEqual((await wz.mZip.listEntries(fp)).map((v) => v.filename), ['zero.bin'])
        })

        //規格: 無法寫出時reject
        it('ZF10 目標無法寫出(上層路徑為檔案)時reject', async function() {
            fs.writeFileSync(`${fdTmp}/zf10blocker`, 'x')
            assert.ok(await getRejection(wz.mZip.zipFile(fpTxt, `${fdTmp}/zf10blocker/x.zip`)))
        })

        //規格: JSDoc「resolve為成功資訊」
        it('ZF11 成功時resolve為成功資訊字串', async function() {
            let r = await wz.mZip.zipFile(fpTxt, `${fdTmp}/zf11.zip`)
            assert.ok(typeof r === 'string' && r.startsWith('done: '), r)
        })

        //規格: 產出須為標準zip, 以獨立工具7-Zip驗證完整性與加密方式(ZipCrypto相容)
        it('ZF12 7-Zip獨立驗證完整性與加密方式', async function() {
            if (!has7z()) {
                this.skip()
            }
            let fp = `${fdTmp}/zf12.zip`
            let fpPW = `${fdTmp}/zf12pw.zip`
            await wz.mZip.zipFile(fpTxt, fp)
            await wz.mZip.zipFile(fpTxt, fpPW, { pw })
            assert.strict.equal(run7z(['t', fp]).code, 0)
            assert.strict.equal(run7z(['t', `-p${pw}`, fpPW]).code, 0)
            assert.match(run7z(['l', '-slt', fpPW]).out, /Method = ZipCrypto/)
        })

    })

    describe('zipFolder', function() {

        //規格: JSDoc「壓縮資料夾」, 解壓後結構與內容同來源(含中文、0位元組、空子資料夾)
        it('ZD01 解壓後樹狀結構與檔案內容皆與來源相同', async function() {
            let fp = `${fdTmp}/zd01.zip`
            await wz.mZip.zipFolder(fdSrc, fp)
            await wz.mZip.unzip(fp, `${fdTmp}/zd01Out`)
            assertSameTree(fdSrc, `${fdTmp}/zd01Out/srcTree`)
        })

        //規格: 程式註解「以來源資料夾名稱為zip內根目錄」
        it('ZD02 壓縮檔內以來源資料夾名稱為根目錄', async function() {
            let fp = `${fdTmp}/zd02.zip`
            await wz.mZip.zipFolder(fdSrc, fp)
            let names = (await wz.mZip.listEntries(fp)).map((v) => v.filename)
            assert.ok(names.length > 0 && names.every((v) => v.startsWith('srcTree/')), JSON.stringify(names))
        })

        //規格: 程式註解「保留空資料夾結構」
        it('ZD03 空子資料夾以目錄項保留', async function() {
            let fp = `${fdTmp}/zd03.zip`
            await wz.mZip.zipFolder(fdSrc, fp)
            let e = (await wz.mZip.listEntries(fp)).find((v) => v.filename === 'srcTree/emptyChild/')
            assert.ok(e && e.directory)
        })

        //規格: 同上「保留空資料夾結構」, 且與m7z一致: 來源為空資料夾時解壓後須有根資料夾
        it('ZD04 來源為空資料夾時解壓後仍有根資料夾', async function() {
            let fp = `${fdTmp}/zd04.zip`
            await wz.mZip.zipFolder(fdEmpty, fp)
            await wz.mZip.unzip(fp, `${fdTmp}/zd04Out`)
            assert.strict.deepEqual(treeOf(`${fdTmp}/zd04Out`), ['emptyDir/'])
        })

        //規格: JSDoc opt.pw; 程式註解ZipCrypto
        it('ZD05 給密碼時以ZipCrypto加密, 正確密碼可完整還原, 錯誤或無密碼reject', async function() {
            let fp = `${fdTmp}/zd05.zip`
            await wz.mZip.zipFolder(fdSrc, fp, { pw })
            let files = (await zipEntries(fp)).filter((e) => !e.directory)
            assert.ok(files.length > 0 && files.every((e) => e.encrypted && e.zipCrypto), 'ZipCrypto')
            await wz.mZip.unzip(fp, `${fdTmp}/zd05Out`, { pw })
            assertSameTree(fdSrc, `${fdTmp}/zd05Out/srcTree`)
            assert.ok(await getRejection(wz.mZip.unzip(fp, `${fdTmp}/zd05No`)))
            assert.ok(await getRejection(wz.mZip.unzip(fp, `${fdTmp}/zd05Wrong`, { pw: 'abd' })))
        })

        //規格: JSDoc opt.level
        it('ZD06 level 0為不壓縮, 預設為壓縮', async function() {
            let fp9 = `${fdTmp}/zd06-9.zip`
            let fp0 = `${fdTmp}/zd06-0.zip`
            await wz.mZip.zipFolder(fdSrc, fp9)
            await wz.mZip.zipFolder(fdSrc, fp0, { level: 0 })
            let e9 = (await wz.mZip.listEntries(fp9)).find((v) => v.filename === 'srcTree/a.txt')
            let e0 = (await wz.mZip.listEntries(fp0)).find((v) => v.filename === 'srcTree/a.txt')
            assert.ok(e9.compressedSize < e9.uncompressedSize)
            assert.strict.equal(e0.compressedSize, e0.uncompressedSize)
        })

        //規格: 程式之來源檢查與其訊息
        it('ZD07 來源不存在或為檔案時reject', async function() {
            assert.strict.equal(await getRejection(wz.mZip.zipFolder(`${fdTmp}/nope`, `${fdTmp}/zd07.zip`)), 'invalid path of source file')
            assert.strict.equal(await getRejection(wz.mZip.zipFolder(fpTxt, `${fdTmp}/zd07.zip`)), 'path of source is not folder')
        })

        //規格: JSDoc目標處理(自動建立上層、已存在時覆寫)
        it('ZD08 目標上層不存在時自動建立, 已存在時覆寫', async function() {
            let fp = `${fdTmp}/zd08/x/y.zip`
            await wz.mZip.zipFile(fpTxt, fp)
            await wz.mZip.zipFolder(fdSrc, fp)
            let names = (await wz.mZip.listEntries(fp)).map((v) => v.filename)
            assert.ok(!names.includes('a.txt') && names.includes('srcTree/a.txt'), JSON.stringify(names))
        })

        //規格: JSDoc opt.level範圍
        it('ZD09 level無效時reject', async function() {
            assert.match(errMsg(await getRejection(wz.mZip.zipFolder(fdSrc, `${fdTmp}/zd09.zip`, { level: 10 }))), /^invalid opt\.level: must be an integer from 0 to 9$/)
        })

        //規格: JSDoc「壓縮資料夾」含全部子資料夾與檔案(不論層數); 列舉來源之層數不得受限(wsemi之fsTreeFolder未給opt.levelLimit才窮舉全部層級, 給levelLimit則只列至該層)
        it('ZD10 多層子資料夾內之檔案與資料夾皆進入壓縮檔(不受列舉層數限制)', async function() {
            let fdDeep = `${fdTmp}/zd10Src`
            fs.mkdirSync(`${fdDeep}/l1/l2/l3/l4/emptyL5`, { recursive: true })
            fs.writeFileSync(`${fdDeep}/top.txt`, 'top')
            fs.writeFileSync(`${fdDeep}/l1/f1.txt`, 'f1')
            fs.writeFileSync(`${fdDeep}/l1/l2/f2.txt`, 'f2')
            fs.writeFileSync(`${fdDeep}/l1/l2/l3/f3.txt`, 'f3')
            fs.writeFileSync(`${fdDeep}/l1/l2/l3/l4/f4.txt`, 'f4')
            let fp = `${fdTmp}/zd10.zip`
            await wz.mZip.zipFolder(fdDeep, fp)
            let names = (await wz.mZip.listEntries(fp)).map((v) => v.filename).sort()
            let expected = ['zd10Src/', 'zd10Src/top.txt', 'zd10Src/l1/', 'zd10Src/l1/f1.txt', 'zd10Src/l1/l2/', 'zd10Src/l1/l2/f2.txt', 'zd10Src/l1/l2/l3/', 'zd10Src/l1/l2/l3/f3.txt', 'zd10Src/l1/l2/l3/l4/', 'zd10Src/l1/l2/l3/l4/f4.txt', 'zd10Src/l1/l2/l3/l4/emptyL5/'].sort()
            assert.strict.deepEqual(names, expected)
            await wz.mZip.unzip(fp, `${fdTmp}/zd10Out`)
            assertSameTree(fdDeep, `${fdTmp}/zd10Out/zd10Src`)
        })

        //規格: JSDoc「壓縮檔內以來源資料夾名稱為根目錄, 名稱取自解析後來源路徑之末段而與來源寫法無關」, 項目名不得含'..'分段或以'./'起首
        it('ZD11 來源以.、..、尾端分隔字元、/.、/..結尾等寫法給定時項目名以實際資料夾名起始且無../', async function() {
            let fd = path.resolve(fdTmp, 'zd11')
            let src = path.join(fd, 'p', 'src') //來源'..'之上層皆為本案夾具
            fs.mkdirSync(path.join(src, 'sub'), { recursive: true })
            fs.writeFileSync(path.join(src, 'f.txt'), 'f')
            fs.writeFileSync(path.join(src, 'sub', 'g.txt'), 'g')
            let rel = path.relative(process.cwd(), src).split(path.sep).join('/')
            let cwd0 = process.cwd()
            let fdSub = path.join(src, 'sub')
            let forms = [
                [cwd0, rel], [cwd0, `${rel}/`], [cwd0, `${rel}/.`], [cwd0, `${rel}/sub/..`], [cwd0, `${src}${path.sep}sub${path.sep}..`],
                [src, '.'], [src, './'], [src, 'sub/..'], [fdSub, '..'], [fdSub, '../'],
            ]
            if (process.platform === 'win32') {
                forms.push([cwd0, `${rel.replaceAll('/', '\\')}\\`], [src, '.\\'], [fdSub, '..\\'])
            }
            for (let [i, [wd, form]] of forms.entries()) {
                let fp = path.join(fd, `o${i}.zip`)
                process.chdir(wd)
                try {
                    await wz.mZip.zipFolder(form, fp)
                }
                finally {
                    process.chdir(cwd0)
                }
                let names = (await zipEntries(fp, { filenameValidation: 'tolerant' })).map((v) => v.filename).sort()
                assert.ok(names.every((v) => !v.split('/').includes('..') && !v.startsWith('./')), `${form}: ${JSON.stringify(names)}`)
                assert.strict.deepEqual(names, ['src/', 'src/f.txt', 'src/sub/', 'src/sub/g.txt'], form)
                await wz.mZip.unzip(fp, path.join(fd, `u${i}`))
                assertSameTree(src, path.join(fd, `u${i}`, 'src'))
            }
        })

        //規格: JSDoc「來源為磁碟或檔案系統根目錄時無根目錄項, 內容位於壓縮檔根層」; 以替身列舉清單, 不掃描整個磁碟
        it('ZD12 來源為根目錄時不產生/項目, 內容位於壓縮檔根層', async function() {
            this.timeout(30000)
            let fd = path.resolve(fdTmp, 'zd12')
            fs.mkdirSync(path.join(fd, 'd'), { recursive: true })
            fs.writeFileSync(path.join(fd, 'd', 'f.txt'), 'f')
            let script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'tools', 'rootSrcProbe.mjs')
            let out = execFileSync(process.execPath, [script, fd], { encoding: 'utf8', timeout: 25000, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] })
            let r = JSON.parse(out.trim().split('\n').pop())
            let root = path.parse(fd).root
            assert.strict.deepEqual(r.listed, [root, root]) //確以根目錄為來源列舉: 來源連結檢查(寫出前)與寫出壓縮檔各一次
            let rel = path.relative(root, path.join(fd, 'd')).split(path.sep).join('/')
            assert.strict.deepEqual(r.names, [`${rel}/`, `${rel}/f.txt`])
            await wz.mZip.listEntries(path.join(fd, 'root.zip')) //無不安全路徑項目, 本套件可讀回
        })

    })

    describe('unzip', function() {

        //規格: JSDoc「解壓縮檔案至資料夾」, 外部工具產製之zip(含根目錄項、中文檔名、空子資料夾)亦須完整還原
        it('UZ01 解壓7-Zip產製之zip結構與內容與來源相同', async function() {
            if (!has7z()) {
                this.skip()
            }
            let fp = path.resolve(fdTmp, 'uz01By7z.zip')
            assert.strict.equal(run7z(['a', '-tzip', fp, 'srcTree'], { cwd: path.resolve(fdTmp) }).code, 0)
            await wz.mZip.unzip(fp, `${fdTmp}/uz01Out`)
            assertSameTree(fdSrc, `${fdTmp}/uz01Out/srcTree`)
        })

        //規格: JSDoc opt.pw
        it('UZ02 密碼: 正確可還原, 錯誤、未給、空字串皆reject', async function() {
            let fp = `${fdTmp}/uz02.zip`
            await wz.mZip.zipFolder(fdSrc, fp, { pw })
            await wz.mZip.unzip(fp, `${fdTmp}/uz02Out`, { pw })
            assertSameTree(fdSrc, `${fdTmp}/uz02Out/srcTree`)
            for (let opt of [{ pw: 'abd' }, {}, { pw: '' }]) {
                assert.ok(await getRejection(wz.mZip.unzip(fp, `${fdTmp}/uz02Bad`, opt)), JSON.stringify(opt))
            }
        })

        //規格: JSDoc「目標資料夾已存在時會先整個刪除再解壓」(程式註解「刪除儲存對象」)
        it('UZ03 目標資料夾已存在時先整個刪除再解壓', async function() {
            let fp = `${fdTmp}/uz03.zip`
            let fdOut = `${fdTmp}/uz03Out`
            await wz.mZip.zipFile(fpTxt, fp)
            fs.mkdirSync(fdOut, { recursive: true })
            fs.writeFileSync(`${fdOut}/unrelated.txt`, 'x')
            await wz.mZip.unzip(fp, fdOut)
            assert.strict.deepEqual(treeOf(fdOut), ['a.txt'])
        })

        //規格: JSDoc目標上層自動建立
        it('UZ04 目標上層不存在時自動建立', async function() {
            let fp = `${fdTmp}/uz04.zip`
            await wz.mZip.zipFile(fpTxt, fp)
            await wz.mZip.unzip(fp, `${fdTmp}/uz04/x/y`)
            assert.strict.deepEqual(treeOf(`${fdTmp}/uz04/x/y`), ['a.txt'])
        })

        //規格: 程式之來源檢查與其訊息
        it('UZ05 來源不存在、為資料夾、非zip時reject', async function() {
            assert.strict.equal(await getRejection(wz.mZip.unzip(`${fdTmp}/nope.zip`, `${fdTmp}/uz05`)), 'invalid path of source file')
            assert.strict.equal(await getRejection(wz.mZip.unzip(fdSrc, `${fdTmp}/uz05`)), 'path of source is not file')
            assert.ok(await getRejection(wz.mZip.unzip(fpTxt, `${fdTmp}/uz05`)))
        })

        //規格: JSDoc「含不安全路徑之壓縮檔整個reject」, 且目標外不得出現檔案
        it('UZ06 含不安全路徑之壓縮檔reject且不寫出目標外', async function() {
            let fp = `${fdTmp}/uz06/slip.zip`
            fs.mkdirSync(`${fdTmp}/uz06`, { recursive: true })
            fs.writeFileSync(fp, await makeSlipZip())
            assert.match(errMsg(await getRejection(wz.mZip.unzip(fp, `${fdTmp}/uz06/out`))), /Unsafe filename/)
            assert.ok(!fs.existsSync(`${fdTmp}/uz06/evil.txt`))
        })

        //規格: JSDoc「含不安全路徑(例如'../'、絕對路徑、磁碟代號)項目之壓縮檔會整個reject」, 反斜線寫法亦同; 僅名稱以'..'起首者解壓於目標內
        it('UZ10 項目名之反斜線上層、絕對路徑與磁碟代號寫法皆reject, 名稱以..起首者寫入目標內', async function() {
            let make = async (name) => {
                let ph = 'z'.repeat(name.length)
                return replaceName(await makeZip([[ph, 'x']], { level: 0 }), ph, name)
            }
            let bad = ['..\\e.txt', 'a\\..\\..\\e.txt', 'a/..', '/e.txt', '\\e.txt', 'C:e.txt', 'C:/e.txt']
            for (let [i, name] of bad.entries()) {
                let fd = `${fdTmp}/uz10/bad${i}`
                fs.mkdirSync(fd, { recursive: true })
                fs.writeFileSync(`${fdTmp}/uz10/bad${i}.zip`, await make(name))
                assert.match(errMsg(await getRejection(wz.mZip.unzip(`${fdTmp}/uz10/bad${i}.zip`, `${fd}/box/out`))), /Unsafe filename/, name)
                assert.strict.deepEqual(treeOf(fd), ['box/'], name)
            }
            let fd = `${fdTmp}/uz10/ok`
            fs.mkdirSync(fd, { recursive: true })
            fs.writeFileSync(`${fdTmp}/uz10/ok.zip`, await make('..foo/e.txt'))
            await wz.mZip.unzip(`${fdTmp}/uz10/ok.zip`, `${fd}/box/out`)
            assert.strict.deepEqual(treeOf(fd), ['box/', 'box/out/', 'box/out/..foo/', 'box/out/..foo/e.txt'])
        })

        //規格: 同名項目依序寫出, 磁碟上為最後一筆(與readEntry取最後一筆一致)
        it('UZ07 同名項目以最後一筆寫出', async function() {
            let fp = `${fdTmp}/uz07.zip`
            fs.writeFileSync(fp, await makeDupZip())
            await wz.mZip.unzip(fp, `${fdTmp}/uz07Out`)
            assert.strict.equal(fs.readFileSync(`${fdTmp}/uz07Out/dup1.txt`, 'utf8'), 'second')
        })

        let MSG_SAME = 'invalid fpSrc: must not contain different entries for the same location'
        let MSG_NAME = 'invalid fpSrc: must not contain an entry without a name'

        //expectEntryError, 解壓須reject固定字串, 既有目標資料夾不變, 無暫存或備份
        let expectEntryError = async (id, u8, msg) => {
            let fd = `${fdTmp}/entries/${id}`
            fs.mkdirSync(`${fd}/out`, { recursive: true })
            fs.writeFileSync(`${fd}/out/old.txt`, 'original')
            fs.writeFileSync(`${fd}/in.zip`, u8)
            assert.strict.equal(await getRejection(wz.mZip.unzip(`${fd}/in.zip`, `${fd}/out`)), msg, id)
            assert.strict.deepEqual(treeOf(fd), ['in.zip', 'out/', 'out/old.txt'], id)
            assert.strict.equal(fs.readFileSync(`${fd}/out/old.txt`, 'utf8'), 'original', id)
        }

        //規格: R16「解壓縮時同一位置既有檔案項又有資料夾項(含他項之上層)者, 不論先後皆於取代目標之前reject固定字串, 既有目標不變」
        it('UZ11 同一位置既有檔案項又有資料夾項時不論先後皆reject, 既有目標不變', async function() {
            for (let [id, names] of [
                ['檔案後資料夾', ['same', 'same/']],
                ['資料夾後檔案', ['same/', 'same']],
                ['檔案後其下之項目', ['same', 'same/x.txt']],
                ['檔案後其下深層之項目', ['same', 'same/d/x.txt']],
                ['檔案後其下之資料夾', ['same', 'same/d/']],
                ['其下之項目後檔案', ['same/x.txt', 'same']],
            ]) {
                await expectEntryError(id, await makeItemsZip(names), MSG_SAME)
            }
        })

        //makeNoNameZip, 產製只含一個名稱為空之項目之壓縮檔, text為undefined者為資料夾項
        let makeNoNameZip = async (text) => {
            let zw = new ZipWriter(new Uint8ArrayWriter(), { level: 0 })
            let reader = text === undefined ? undefined : new TextReader(text)
            await zw.add('ph', reader, { directory: text === undefined, encodeText: (v) => (v.startsWith('ph') ? new Uint8Array() : undefined) })
            return zw.close()
        }

        //規格: R16「沒有名稱之檔案項(名稱為空, 或正規化後即輸出資料夾本身)於取代目標之前reject固定字串」
        it('UZ12 檔案項之名稱為空或即輸出資料夾本身時reject, 既有目標不變', async function() {
            await expectEntryError('空名稱', await makeNoNameZip('text'), MSG_NAME)
            await expectEntryError('兩個點段', await makeItemsZip(['b.txt', 'qqq'], [['qqq', './.']]), MSG_NAME)
            await expectEntryError('反斜線', await makeItemsZip(['b.txt', 'qqq'], [['qqq', '.\\.']]), MSG_NAME)
        })

        //規格: R16「資料夾項即輸出資料夾本身者略過, 其餘項目照常解出」
        it('UZ15 資料夾項之名稱為空或即輸出資料夾本身時略過, 其餘項目照常解出', async function() {
            let fd = `${fdTmp}/uz15`
            for (let [id, u8, tree] of [
                ['點加斜線', await makeItemsZip(['b.txt', 'q/', 'd/c.txt'], [['q/', './']]), ['b.txt', 'd/', 'd/c.txt']],
                ['兩個點段', await makeItemsZip(['qqq/', 'b.txt'], [['qqq/', '././']]), ['b.txt']],
                ['反斜線', await makeItemsZip(['q/', 'b.txt'], [['q/', '.\\']]), ['b.txt']],
                ['空名稱', await makeNoNameZip(), []],
                ['只有點加斜線', await makeItemsZip(['q/'], [['q/', './']]), []],
            ]) {
                fs.mkdirSync(`${fd}/${id}/out`, { recursive: true })
                fs.writeFileSync(`${fd}/${id}/out/old.txt`, 'original')
                fs.writeFileSync(`${fd}/${id}/in.zip`, u8)
                await wz.mZip.unzip(`${fd}/${id}/in.zip`, `${fd}/${id}/out`)
                assert.strict.deepEqual(treeOf(`${fd}/${id}/out`), tree, id)
            }
        })

        //規格: 同UZ15; 於資料夾內打包目前資料夾('.')之工具, 其壓縮檔以'./'項起首而各項名稱皆帶'./'
        it('UZ16 打包目前資料夾所得之壓縮檔照常解出全部項目(Windows內建之tar.exe, 及同一配置之自組壓縮檔)', async function() {
            let fd = `${fdTmp}/uz16`
            fs.mkdirSync(`${fd}/src/sub`, { recursive: true })
            fs.writeFileSync(`${fd}/src/a.txt`, 'c1')
            fs.writeFileSync(`${fd}/src/sub/b.txt`, 'c3')
            fs.writeFileSync(`${fd}/made.zip`, await makeItemsZip(['z/', 'a/a.txt', 'a/sub/', 'a/sub/b.txt'], [['z/', './'], ['a/a.txt', './a.txt'], ['a/sub/b.txt', './sub/b.txt'], ['a/sub/', './sub/']]))
            let ids = ['made']
            let exe = path.join(process.env.SystemRoot || '', 'System32/tar.exe')
            if (process.platform === 'win32' && fs.existsSync(exe)) { //無此程式之環境只驗自組者
                let r = spawnSync(exe, ['-a', '-cf', path.resolve(`${fd}/tar.zip`), '.'], { cwd: path.resolve(`${fd}/src`), windowsHide: true, encoding: 'utf8' })
                assert.strict.equal(r.status, 0, r.stderr)
                ids.push('tar')
            }
            for (let id of ids) {
                assert.strict.deepEqual((await wz.mZip.listEntries(`${fd}/${id}.zip`)).map((e) => e.filename).sort(), ['./', './a.txt', './sub/', './sub/b.txt'], id) //前提: 含'./'項
                await wz.mZip.unzip(`${fd}/${id}.zip`, `${fd}/out-${id}`)
                assertSameTree(`${fd}/src`, `${fd}/out-${id}`)
            }
        })

        //規格: R16「原名不同而正規化後同名之兩個檔案項reject固定字串」, 「原名逐字相同而重複者以最後一筆為準」; 檔案項與資料夾項以正規化後之名稱判定, 不論原名
        it('UZ17 檔案項之原名不同而正規化後同名者reject; 原名逐字相同者以最後一筆為準', async function() {
            for (let [id, names, rename] of [
                ['斜線後反斜線', ['q/x.txt', 'q/y.txt'], [['q/y.txt', 'q\\x.txt']]],
                ['反斜線後斜線', ['q/y.txt', 'q/x.txt'], [['q/y.txt', 'q\\x.txt']]],
                ['同名兩筆後反斜線', ['q/x.txt', 'q/y.txt', 'q/z.txt'], [['q/y.txt', 'q/x.txt'], ['q/z.txt', 'q\\x.txt']]],
                ['反斜線後同名兩筆', ['q/z.txt', 'q/x.txt', 'q/y.txt'], [['q/y.txt', 'q/x.txt'], ['q/z.txt', 'q\\x.txt']]],
                ['檔案後反斜線資料夾', ['a/b', 'a/c/'], [['a/c/', 'a\\b\\']]],
                ['反斜線資料夾後檔案', ['a/c/', 'a/b'], [['a/c/', 'a\\b\\']]],
                ['點段後無點段', ['b/a', 'a'], [['b/a', './a']]],
                ['無點段後點段', ['a', 'b/a'], [['b/a', './a']]],
            ]) {
                await expectEntryError(id, await makeItemsZip(names, rename), MSG_SAME)
            }
            let fd = `${fdTmp}/uz17`
            fs.mkdirSync(fd, { recursive: true })
            fs.writeFileSync(`${fd}/in.zip`, await makeItemsZip(['q/y.txt', 'k.txt', 'q/z.txt'], [['q/y.txt', 'q\\x.txt'], ['q/z.txt', 'q\\x.txt']]))
            await wz.mZip.unzip(`${fd}/in.zip`, `${fd}/out`)
            assert.strict.deepEqual(treeOf(`${fd}/out`), ['k.txt', 'q/', 'q/x.txt'])
            assert.strict.equal(fs.readFileSync(`${fd}/out/q/x.txt`, 'utf8'), 'c2')
        })

        //規格: R16「名稱第一次出現之檔案項, 其位置已有項目者於取代目標之前reject固定字串」: 只差大小寫之兩項於不分大小寫之磁碟為同一位置(後者會靜默蓋掉前者); 分大小寫之磁碟則各自寫出
        it('UZ13 名稱不同而於磁碟上為同一位置之兩個檔案項時reject; 分大小寫之磁碟則各自寫出', async function() {
            fs.mkdirSync(`${fdTmp}/entries`, { recursive: true })
            fs.writeFileSync(`${fdTmp}/entries/CaseProbe`, '')
            let noCase = fs.existsSync(`${fdTmp}/entries/caseprobe`)
            for (let [id, names] of [['檔名', ['Name.txt', 'name.txt']], ['資料夾名', ['Dir/a.txt', 'dir/a.txt']]]) {
                if (noCase) {
                    await expectEntryError(id, await makeItemsZip(names), MSG_SAME)
                    continue
                }
                fs.writeFileSync(`${fdTmp}/entries/${id}.zip`, await makeItemsZip(names))
                await wz.mZip.unzip(`${fdTmp}/entries/${id}.zip`, `${fdTmp}/entries/${id}`)
                assert.strict.deepEqual(names.map((v) => fs.readFileSync(`${fdTmp}/entries/${id}/${v}`, 'utf8')), ['c0', 'c1'], id)
            }
            await expectEntryError('點段', await makeItemsZip(['x.txt', 'a/x.txt'], [['a/x.txt', './x.txt']]), MSG_SAME) //'./x.txt'與'x.txt'
        })

        //規格: R16對照: 名稱完全相同而重複者照舊以最後一筆為準(見UZ07); 資料夾項重複, 或上層資料夾只差大小寫而其下檔案不同者照常
        it('UZ14 重複之資料夾項與上層只差大小寫之不同檔案照常解壓', async function() {
            let fd = `${fdTmp}/uz14`
            fs.mkdirSync(fd, { recursive: true })
            fs.writeFileSync(`${fd}/a.zip`, await makeItemsZip(['dd1/', 'dd2/', 'dd1/a.txt', 'DD1/b.txt'], [['dd2/', 'dd1/']]))
            await wz.mZip.unzip(`${fd}/a.zip`, `${fd}/out`)
            assert.strict.equal(fs.readFileSync(`${fd}/out/dd1/a.txt`, 'utf8'), 'c2')
            assert.strict.equal(fs.readFileSync(`${fd}/out/DD1/b.txt`, 'utf8'), 'c3')
            fs.writeFileSync(`${fd}/b.zip`, await makeItemsZip(['x1.txt', 'x2.txt', 'x3.txt'], [['x2.txt', 'x1.txt'], ['x3.txt', 'x1.txt']]))
            await wz.mZip.unzip(`${fd}/b.zip`, `${fd}/out`)
            assert.strict.equal(fs.readFileSync(`${fd}/out/x1.txt`, 'utf8'), 'c2')
        })

        //規格: JSDoc「解出內容會驗證CRC32」(與readEntry一致), 資料損毀或可通過驗證位元組之錯誤密碼須reject而非寫出錯誤內容
        it('UZ08 資料損毀或可通過驗證位元組之錯誤密碼時reject', async function() {
            let buf = Buffer.from(await makeZip([['t.txt', 'The quick brown fox']], { level: 0 }))
            let i = buf.indexOf(Buffer.from('quick'))
            buf[i] = buf[i] ^ 0x20
            fs.writeFileSync(`${fdTmp}/uz08corrupt.zip`, buf)
            assert.ok(await getRejection(wz.mZip.unzip(`${fdTmp}/uz08corrupt.zip`, `${fdTmp}/uz08Out1`)))
            let u8 = await makeZip([['s.txt', 'store content'.repeat(100)]], { level: 0, password: pw, zipCrypto: true })
            fs.writeFileSync(`${fdTmp}/uz08pw.zip`, u8)
            let pwFalse = await findFalseAcceptPassword(u8, 's.txt')
            assert.ok(await getRejection(wz.mZip.unzip(`${fdTmp}/uz08pw.zip`, `${fdTmp}/uz08Out2`, { pw: pwFalse })))
        })

        //規格: JSDoc「解壓縮檔案至資料夾」, 空壓縮檔解壓後目標資料夾仍須存在
        it('UZ09 空壓縮檔解壓後目標資料夾存在', async function() {
            fs.writeFileSync(`${fdTmp}/uz09.zip`, await makeZip([]))
            await wz.mZip.unzip(`${fdTmp}/uz09.zip`, `${fdTmp}/uz09Out`)
            assert.strict.deepEqual(treeOf(`${fdTmp}/uz09Out`), [])
        })

    })

})
