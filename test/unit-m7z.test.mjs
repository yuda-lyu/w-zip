import fs from 'fs'
import path from 'path'
import assert from 'assert'
import wz from '../src/WZip.mjs'
import { exe7zDefault, has7z, run7z, makeZip, makeItemsZip, replaceName, makeSlipZip, makeDupZip, buildSrcTree, zipEntries, getRejection, errMsg, treeOf, sha, assertSameTree, withTimeout } from './tools/helpers.mjs'


describe('m7z', function() {

    let fdTmp = './test/_tmp/m7z'
    let fdSrc = `${fdTmp}/srcTree`
    let fdEmpty = `${fdTmp}/emptyDir`
    let fdPortable = `${fdTmp}/portable7z`
    let fpTxt = `${fdSrc}/a.txt`
    let fpZh = `${fdSrc}/中文目錄/檔案(中文).txt`
    let fpZero = `${fdSrc}/zero.bin`
    let fpFake = path.resolve(fdTmp, 'fake7z.exe')
    let pw = 'abc'

    before(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        fs.mkdirSync(fdEmpty, { recursive: true })
        buildSrcTree(fdSrc)
        fs.writeFileSync(fpFake, 'not an executable')
    })

    after(function() {
        wz.m7z.setProg() //設回預設, 避免影響同一行程之其他測試
        fs.rmSync(fdTmp, { recursive: true, force: true })
        try {
            fs.rmdirSync('./test/_tmp') //僅於已無其他測試暫存時移除
        }
        catch (err) {}
    })

    describe('setProg檢查(不需7-Zip)', function() {

        afterEach(function() {
            wz.m7z.setProg()
        })

        //規格: JSDoc「失敗則提供error欄位」; 建議w-zip修正.md重現第2行
        it('SP02 給資料夾回error', function() {
            assert.strict.deepEqual(wz.m7z.setProg(path.resolve(fdTmp)), { error: 'path of 7z is not file' })
        })

        //規格: 同上; 重現第3行
        it('SP03 給不存在路徑回error', function() {
            assert.strict.deepEqual(wz.m7z.setProg(path.resolve(fdTmp, 'nope', '7z.exe')), { error: 'invalid path of 7z' })
        })

        //規格: 同上, 非字串與空字串為無效路徑
        it('SP05 非字串或空字串回error', function() {
            for (let p of [null, 123, {}, '']) {
                assert.strict.deepEqual(wz.m7z.setProg(p), { error: 'invalid path of 7z' }, JSON.stringify(p))
            }
        })

        //規格: JSDoc「執行成功物件內會提供success欄位」; 重現第1行(給檔案須成功)
        it('SP01a 給存在之檔案回success', function() {
            assert.strict.deepEqual(wz.m7z.setProg(fpFake), { success: 'done: ' + fpFake })
        })

        //規格: JSDoc「可為符號連結」; 本機無建立符號連結之權限時以lstat替身模擬(lstat視為連結, stat仍為檔案)
        it('SP07 給指向檔案之連結回success(跟進連結判定)', function() {
            let lstat0 = fs.lstatSync
            fs.lstatSync = (p, ...a) => {
                let st = lstat0(p, ...a)
                if (path.resolve(String(p)) === fpFake) {
                    st.isFile = () => false
                    st.isSymbolicLink = () => true
                }
                return st
            }
            try {
                assert.strict.deepEqual(wz.m7z.setProg(fpFake), { success: 'done: ' + fpFake })
            }
            finally {
                fs.lstatSync = lstat0
            }
        })

    })

    describe('需7-Zip之實際執行', function() {

        before(function() {
            if (!has7z()) {
                this.skip()
            }
            fs.mkdirSync(fdPortable, { recursive: true })
            fs.copyFileSync(exe7zDefault, `${fdPortable}/7z.exe`)
            fs.copyFileSync(path.join(path.dirname(exe7zDefault), '7z.dll'), `${fdPortable}/7z.dll`)
        })

        describe('setProg', function() {

            let fpExe = path.resolve(fdPortable, '7z.exe')

            afterEach(function() {
                wz.m7z.setProg()
            })

            //規格: 建議w-zip修正.md「7-Zip不在預設位置之機器須能以setProg指定」; 設定後之操作須使用該執行檔
            it('SP01 給非預設位置之7z執行檔回success, 其後壓縮解壓即使用該執行檔', async function() {
                assert.strict.deepEqual(wz.m7z.setProg(fpFake), { success: 'done: ' + fpFake })
                assert.ok(await getRejection(wz.m7z.zipFile(fpTxt, `${fdTmp}/sp01fake.7z`)), '設為非執行檔後壓縮應失敗, 證明確實使用設定值')
                assert.strict.deepEqual(wz.m7z.setProg(fpExe), { success: 'done: ' + fpExe })
                await wz.m7z.zipFolder(fdSrc, `${fdTmp}/sp01.7z`)
                await wz.m7z.unzip(`${fdTmp}/sp01.7z`, `${fdTmp}/sp01Out`)
                assertSameTree(fdSrc, `${fdTmp}/sp01Out/srcTree`)
            })

            //規格: JSDoc「失敗…不變更既有設定」
            it('SP02b 給資料夾或不存在路徑回error後沿用原設定', async function() {
                assert.ok(wz.m7z.setProg(fpExe).success)
                assert.ok(wz.m7z.setProg(path.resolve(fdTmp)).error)
                assert.ok(wz.m7z.setProg(path.resolve(fdTmp, 'nope.exe')).error)
                let r = await wz.m7z.zipFile(fpTxt, `${fdTmp}/sp02b.7z`)
                assert.ok(r.state.startsWith('finish: '))
            })

            //規格: JSDoc「[path7zexe=預設位置]…不給則設回預設」
            it('SP04 不給參數時設回預設位置', async function() {
                assert.ok(wz.m7z.setProg(fpFake).success)
                assert.ok(await getRejection(wz.m7z.zipFile(fpTxt, `${fdTmp}/sp04fake.7z`)))
                assert.strict.deepEqual(wz.m7z.setProg(), { success: 'done: ' + exe7zDefault })
                let r = await wz.m7z.zipFile(fpTxt, `${fdTmp}/sp04.7z`)
                assert.ok(r.state.startsWith('finish: '))
            })

            //規格: JSDoc「可為符號連結」
            it('SP06 符號連結指向7z執行檔回success', function() {
                let fpLink = path.resolve(fdTmp, 'link7z.exe')
                try {
                    fs.symlinkSync(fpExe, fpLink, 'file')
                }
                catch (err) {
                    this.skip() //本機無建立符號連結之權限(Windows需管理員或開發人員模式)
                }
                assert.strict.deepEqual(wz.m7z.setProg(fpLink), { success: 'done: ' + fpLink })
            })

        })

        describe('目標處理', function() {

            //listWzip, 列出資料夾內暫存或備份(名稱含.wzip-)之項目
            let listWzip = (fd) => fs.readdirSync(fd).filter((v) => v.includes('.wzip-'))

            afterEach(function() {
                wz.m7z.setProg()
            })

            //規格: JSDoc「操作失敗時不變動既有目標」
            it('TG01 操作中失敗時既有目標不變', async function() {
                let fd = `${fdTmp}/tg01`
                fs.mkdirSync(fd, { recursive: true })
                assert.ok(wz.m7z.setProg(fpFake).success) //執行檔設為非執行檔, 使7z執行失敗
                for (let fun of [(t) => wz.m7z.zipFile(fpTxt, t), (t) => wz.m7z.zipFolder(fdSrc, t)]) {
                    let fp = `${fd}/exist.7z`
                    fs.writeFileSync(fp, 'existing')
                    assert.ok(await getRejection(fun(fp)))
                    assert.strict.equal(fs.readFileSync(fp, 'utf8'), 'existing')
                }
                wz.m7z.setProg()
                let fpPW = `${fd}/pw.7z`
                await wz.m7z.zipFolder(fdSrc, fpPW, { pw })
                for (let [src, opt] of [[fpTxt, {}], [fpPW, { pw: 'abd' }]]) {
                    let fdOut = `${fd}/existDir`
                    fs.rmSync(fdOut, { recursive: true, force: true })
                    fs.mkdirSync(fdOut, { recursive: true })
                    fs.writeFileSync(`${fdOut}/keep.txt`, 'keep')
                    assert.ok(await getRejection(wz.m7z.unzip(src, fdOut, opt)), src)
                    assert.strict.deepEqual(treeOf(fdOut), ['keep.txt'], src)
                }
            })

            //規格: 暫存與備份僅於操作期間存在
            it('TG02 成功或失敗後目標同層無暫存或備份殘留', async function() {
                let fd = `${fdTmp}/tg02`
                fs.mkdirSync(fd, { recursive: true })
                await wz.m7z.zipFile(fpTxt, `${fd}/a.7z`)
                await wz.m7z.zipFile(fpTxt, `${fd}/a.7z`)
                await wz.m7z.zipFolder(fdSrc, `${fd}/b.zip`)
                await wz.m7z.unzip(`${fd}/b.zip`, `${fd}/out`)
                await wz.m7z.unzip(`${fd}/b.zip`, `${fd}/out`)
                await getRejection(wz.m7z.unzip(fpTxt, `${fd}/out`))
                assert.strict.deepEqual(listWzip(fd), [])
                assertSameTree(fdSrc, `${fd}/out/srcTree`)
            })

            //規格: fpTar須為非空字串
            it('TG03 fpTar非字串或空字串時reject', async function() {
                let fp7z = `${fdTmp}/tg03.7z`
                await wz.m7z.zipFile(fpTxt, fp7z)
                for (let t of [undefined, null, 123, '']) {
                    assert.strict.equal(await getRejection(wz.m7z.zipFile(fpTxt, t)), 'invalid fpTar', String(t))
                    assert.strict.equal(await getRejection(wz.m7z.zipFolder(fdSrc, t)), 'invalid fpTar', String(t))
                    assert.strict.equal(await getRejection(wz.m7z.unzip(fp7z, t)), 'invalid fpTar', String(t))
                }
            })

            //規格: 以結果取代既有目標失敗時須還原既有目標
            it('TG04 以結果取代既有目標之改名失敗時還原既有目標', async function() {
                let fd = `${fdTmp}/tg04`
                fs.mkdirSync(fd, { recursive: true })
                let fp = `${fd}/a.7z`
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
                    err = await getRejection(wz.m7z.zipFile(fpTxt, fp))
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
                let fp7z = `${fdBox}/a.7z`
                await wz.m7z.zipFile(fpTxt, fp7z)
                assert.strict.equal(await getRejection(wz.m7z.unzip(fp7z, fdBox)), 'unsafe fpTar') //解壓至壓縮檔所在資料夾
                assert.strict.equal(await getRejection(wz.m7z.zipFile(fp7z, fp7z)), 'unsafe fpTar')
                assert.strict.equal(await getRejection(wz.m7z.zipFolder(fdBox, fdBox)), 'unsafe fpTar')
                assert.strict.equal(await getRejection(wz.m7z.zipFolder(fdBox, fd)), 'unsafe fpTar')
                assert.strict.deepEqual(treeOf(fd), ['box/', 'box/a.7z'])
                //工作目錄: 於沙箱資料夾切換工作目錄後以'.'為目標, 來源位於沙箱外
                let fdSandbox = path.resolve(fd, 'sandbox')
                fs.mkdirSync(fdSandbox, { recursive: true })
                fs.writeFileSync(path.join(fdSandbox, 'keep.txt'), 'keep')
                let fp7zAbs = path.resolve(fp7z)
                let cwd0 = process.cwd()
                let errs = []
                process.chdir(fdSandbox)
                try {
                    errs.push(await getRejection(wz.m7z.unzip(fp7zAbs, '.')))
                    errs.push(await getRejection(wz.m7z.zipFile(fp7zAbs, '.')))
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
                let fpInner = `${fdBox}/inner.7z`
                await wz.m7z.zipFolder(fdBox, fpInner)
                await wz.m7z.zipFolder(fdBox, fpInner) //第二次時目標已存在於來源內
                await wz.m7z.unzip(fpInner, `${fdTmp}/tg08/out`)
                assert.strict.deepEqual(treeOf(`${fdTmp}/tg08/out`), ['box/', 'box/a.txt'])
            })

            //規格: JSDoc「目標位於來源資料夾內時不含目標本身」與「壓縮檔內以來源資料夾名稱為根目錄」, 來源寫法(不以./起首之相對路徑)不影響結果
            it('TG09 來源為不以./起首之相對路徑且目標在來源內時不含目標本身與暫存', async function() {
                let forms = [['以/分隔', (v) => v], ['尾端/', (v) => `${v}/`]]
                if (process.platform === 'win32') {
                    forms.push(['以\\分隔', (v) => v.replaceAll('/', '\\')], ['大小寫不同', (v) => v.toUpperCase()])
                }
                for (let [i, [label, form]] of forms.entries()) {
                    let fdBox = `${fdTmp}/tg09/${i}/box`
                    fs.mkdirSync(fdBox, { recursive: true })
                    fs.writeFileSync(`${fdBox}/a.txt`, 'aaa')
                    let src = form(path.relative(process.cwd(), path.resolve(fdBox)).split(path.sep).join('/'))
                    let fpInner = `${src}/inner.7z`
                    await wz.m7z.zipFolder(src, fpInner)
                    await wz.m7z.zipFolder(src, fpInner) //第二次時目標已存在於來源內
                    await wz.m7z.unzip(`${fdBox}/inner.7z`, `${fdTmp}/tg09/${i}/out`)
                    assert.strict.deepEqual(treeOf(`${fdTmp}/tg09/${i}/out`), ['box/', 'box/a.txt'], label)
                }
            })

            //規格: 目標無副檔名時沿用7z之命名(自動補.7z), 與修改前相同
            it('TG06 目標無副檔名時產生目標.7z', async function() {
                let fd = `${fdTmp}/tg06`
                fs.mkdirSync(fd, { recursive: true })
                await wz.m7z.zipFile(fpTxt, `${fd}/archive`)
                assert.strict.deepEqual(fs.readdirSync(fd), ['archive.7z'])
                await wz.m7z.unzip(`${fd}/archive.7z`, `${fd}/out`)
                assert.strict.equal(sha(`${fd}/out/a.txt`), sha(fpTxt))
            })

        })

        describe('zipFile、zipFolder、unzip', function() {

            before(function() {
                wz.m7z.setProg()
            })

            //規格: README「Example for 7z」(原7z.test.mjs之情境): 以repo之test/input素材壓縮單檔與資料夾(含密碼), 輸出資料夾不存在時自動建立, 解壓後內容與來源相同
            it('RD01 README範例流程: 單檔與資料夾(含密碼)壓縮後解壓內容與來源相同', async function() {
                let fdOut = `${fdTmp}/readme/output7z`
                let fpSrc1 = './test/input/file1(中文).txt'
                let fpSrc2 = './test/input/folder1'
                await wz.m7z.zipFile(fpSrc1, `${fdOut}/test1.7z`)
                await wz.m7z.zipFolder(fpSrc2, `${fdOut}/test2.7z`)
                await wz.m7z.zipFolder(fpSrc2, `${fdOut}/test2PW.7z`, { pw })
                await wz.m7z.unzip(`${fdOut}/test1.7z`, `${fdOut}/extract/test1`)
                await wz.m7z.unzip(`${fdOut}/test2.7z`, `${fdOut}/extract/test2`)
                await wz.m7z.unzip(`${fdOut}/test2PW.7z`, `${fdOut}/extract/test2PW`, { pw })
                assert.strict.equal(sha(`${fdOut}/extract/test1/file1(中文).txt`), sha(fpSrc1))
                assertSameTree(fpSrc2, `${fdOut}/extract/test2/folder1`)
                assertSameTree(fpSrc2, `${fdOut}/extract/test2PW/folder1`)
            })

            //規格: JSDoc「壓縮檔案」「解壓縮檔案至資料夾」, 中文檔名往返
            it('MZ01 zipFile往返內容一致(中文檔名)', async function() {
                await wz.m7z.zipFile(fpZh, `${fdTmp}/mz01.7z`)
                await wz.m7z.unzip(`${fdTmp}/mz01.7z`, `${fdTmp}/mz01Out`)
                assert.strict.equal(sha(`${fdTmp}/mz01Out/檔案(中文).txt`), sha(fpZh))
            })

            //規格: JSDoc「壓縮資料夾」, 結構與內容(含空子資料夾、0位元組)
            it('MZ02 zipFolder解壓後樹狀結構與內容與來源相同', async function() {
                await wz.m7z.zipFolder(fdSrc, `${fdTmp}/mz02.7z`)
                await wz.m7z.unzip(`${fdTmp}/mz02.7z`, `${fdTmp}/mz02Out`)
                assertSameTree(fdSrc, `${fdTmp}/mz02Out/srcTree`)
            })

            //規格: JSDoc「壓縮檔內以來源資料夾名稱為根目錄」「壓縮檔內項目名為來源檔名」, 來源以任一相對寫法(含不以./起首、以.或..結尾、檔名以-或@起首)給定時皆同
            it('MZ18 來源以各種相對路徑給定時壓縮檔內以來源名稱起始', async function() {
                let fd = path.resolve(fdTmp, 'mz18')
                let fdBox = path.join(fd, 'box')
                fs.mkdirSync(path.join(fdBox, 'sub'), { recursive: true })
                for (let f of ['f.txt', '-dash.txt', '@at.txt', path.join('sub', 'g.txt')]) {
                    fs.writeFileSync(path.join(fdBox, f), f)
                }
                let rel = path.relative(process.cwd(), fdBox).split(path.sep).join('/')
                let cwd0 = process.cwd()
                let n = 0
                //zipAt, 於工作目錄wd以fun壓縮src, 回傳解壓後之樹狀結構
                let zipAt = async (wd, fun, src) => {
                    n++
                    let tar = path.join(fd, `o${n}.7z`)
                    process.chdir(wd)
                    try {
                        await fun(src, tar)
                    }
                    finally {
                        process.chdir(cwd0)
                    }
                    await wz.m7z.unzip(tar, path.join(fd, `u${n}`))
                    return treeOf(path.join(fd, `u${n}`))
                }
                let expFolder = ['box/', 'box/-dash.txt', 'box/@at.txt', 'box/f.txt', 'box/sub/', 'box/sub/g.txt']
                let folders = [
                    [cwd0, rel], [cwd0, `${rel}/`], [cwd0, `./${rel}`], [cwd0, `${rel}/.`],
                    [fdBox, '.'], [fdBox, './'], [fdBox, 'sub/..'], [path.join(fdBox, 'sub'), '..'], [fd, 'box'],
                ]
                if (process.platform === 'win32') {
                    folders.push([cwd0, rel.replaceAll('/', '\\')])
                }
                for (let [wd, src] of folders) {
                    assert.strict.deepEqual(await zipAt(wd, wz.m7z.zipFolder, src), expFolder, `zipFolder ${src}`)
                }
                let files = [
                    [cwd0, `${rel}/f.txt`, 'f.txt'], [cwd0, `./${rel}/f.txt`, 'f.txt'], [fdBox, 'f.txt', 'f.txt'], [fd, 'box/f.txt', 'f.txt'],
                    [fdBox, '-dash.txt', '-dash.txt'], [fdBox, '@at.txt', '@at.txt'],
                ]
                for (let [wd, src, name] of files) {
                    assert.strict.deepEqual(await zipAt(wd, wz.m7z.zipFile, src), [name], `zipFile ${src}`)
                }
            })

            //規格: 空資料夾結構保留
            it('MZ03 來源為空資料夾時解壓後有根資料夾', async function() {
                await wz.m7z.zipFolder(fdEmpty, `${fdTmp}/mz03.7z`)
                await wz.m7z.unzip(`${fdTmp}/mz03.7z`, `${fdTmp}/mz03Out`)
                assert.strict.deepEqual(treeOf(`${fdTmp}/mz03Out`), ['emptyDir/'])
            })

            //規格: JSDoc opt.pw
            it('MZ04 密碼: 正確可還原, 錯誤reject', async function() {
                await wz.m7z.zipFolder(fdSrc, `${fdTmp}/mz04.7z`, { pw })
                await wz.m7z.unzip(`${fdTmp}/mz04.7z`, `${fdTmp}/mz04Out`, { pw })
                assertSameTree(fdSrc, `${fdTmp}/mz04Out/srcTree`)
                assert.ok(await getRejection(wz.m7z.unzip(`${fdTmp}/mz04.7z`, `${fdTmp}/mz04Wrong`, { pw: 'abd' })))
            })

            //規格: JSDoc「以非互動方式執行7z」, 未給密碼解壓加密檔須reject, 不得永久等待
            it('MZ04b 加密檔未給密碼時reject且不卡住', async function() {
                await wz.m7z.zipFolder(fdSrc, `${fdTmp}/mz04b.7z`, { pw })
                assert.ok(await withTimeout(getRejection(wz.m7z.unzip(`${fdTmp}/mz04b.7z`, `${fdTmp}/mz04bOut`)), 20000))
            })

            //規格: JSDoc「同名項目以最後一筆為準」, 解壓含同名項目之壓縮檔須正常結束(與mZip.unzip一致)
            it('MZ14 含同名項目之壓縮檔解壓不卡住且以最後一筆為準', async function() {
                fs.writeFileSync(`${fdTmp}/mz14.zip`, await makeDupZip())
                await withTimeout(wz.m7z.unzip(`${fdTmp}/mz14.zip`, `${fdTmp}/mz14Out`), 20000)
                assert.strict.equal(fs.readFileSync(`${fdTmp}/mz14Out/dup1.txt`, 'utf8'), 'second')
            })

            //規格: R16「名稱不同而於磁碟上為同一位置之兩個檔案項, 或同一位置既有檔案項又有資料夾項者, 於解壓前以項目清單判定而reject固定字串(同mZip.unzip), 既有目標不變」(7z自身以後者靜默取代前者)
            it('MZ22 名稱不同而為同一位置之項目時reject固定字串, 既有目標不變', async function() {
                this.timeout(60000)
                for (let [id, names, rename] of [
                    ['檔名只差大小寫', ['Name.txt', 'name.txt'], []],
                    ['資料夾名只差大小寫', ['Dir/a.txt', 'dir/a.txt'], []],
                    ['非ASCII字母只差大小寫', ['\u00c9.txt', '\u00e9.txt'], []],
                    ['空資料夾後檔案', ['same/', 'same'], []],
                    ['空資料夾後檔案只差大小寫', ['same/', 'Same'], []],
                    ['檔案後其下之項目', ['same', 'same/x.txt'], []],
                    ['其下之項目後檔案', ['same/x.txt', 'same'], []],
                    ['檔案後其下深層之項目只差大小寫', ['Same', 'same/d/x.txt'], []],
                    ['點段', ['x.txt', 'a/x.txt'], [['a/x.txt', './x.txt']]],
                    ['上層段', ['x.txt', 'aa/x.txt'], [['aa/x.txt', '../x.txt']]],
                    ['7z改寫後相同之字元', ['a1b', 'a2b'], [['a1b', 'a?b'], ['a2b', 'a_b']]],
                    ['7z改寫後相同之尾端點', ['t.txt1', 't.txt2'], [['t.txt1', 't.txt.'], ['t.txt2', 't.txt_']]],
                    ['7z改寫後相同之保留名', ['aaa.txt', '_aux.txt'], [['aaa.txt', 'AUX.txt']]],
                    ['名稱為點之檔案', ['a', '_'], [['a', '.']]],
                ]) {
                    let fd = `${fdTmp}/mz22/${id}`
                    fs.mkdirSync(`${fd}/out`, { recursive: true })
                    fs.writeFileSync(`${fd}/out/old.txt`, 'original')
                    fs.writeFileSync(`${fd}/in.zip`, await makeItemsZip(names, rename))
                    assert.strict.equal(await getRejection(wz.m7z.unzip(`${fd}/in.zip`, `${fd}/out`)), 'invalid fpSrc: must not contain different entries for the same location', id)
                    assert.strict.deepEqual(treeOf(fd), ['in.zip', 'out/', 'out/old.txt'], id)
                    assert.strict.equal(fs.readFileSync(`${fd}/out/old.txt`, 'utf8'), 'original', id)
                }
            })

            //規格: R16「項目名稱含控制字元者, 7z之清單看不出實際名稱, 一律於解壓前拒收」(任務E/2), 不論有無同位置之項目、於檔名或上層資料夾名; 既有目標不變
            it('MZ26 項目名稱含控制字元之壓縮檔reject固定字串, 既有目標不變', async function() {
                this.timeout(120000)
                let bad = async (id, u8, ext = 'zip') => {
                    let fd = path.resolve(fdTmp, 'mz26', id)
                    fs.mkdirSync(`${fd}/out`, { recursive: true })
                    fs.writeFileSync(`${fd}/out/old.txt`, 'original')
                    fs.writeFileSync(`${fd}/in.${ext}`, u8)
                    assert.strict.equal(await getRejection(wz.m7z.unzip(`${fd}/in.${ext}`, `${fd}/out`)), 'invalid fpSrc: must not contain an entry whose name has a control character', id)
                    assert.strict.deepEqual(treeOf(fd), [`in.${ext}`, 'out/', 'out/old.txt'], id)
                    assert.strict.equal(fs.readFileSync(`${fd}/out/old.txt`, 'utf8'), 'original', id)
                }
                for (let [id, name] of [['lf', 'a\nb.txt'], ['cr', 'a\rb.txt'], ['tab', 'a\tb.txt'], ['u0001', 'a\u0001b.txt'], ['u001f', 'a\u001fb.txt'], ['尾端', 'a.txt\n'], ['資料夾名', 'd\nx/a.txt'], ['深層資料夾名', 'p/d\tx/q/a.txt']]) {
                    await bad(id, await makeItemsZip([name, 'ok.txt']))
                }
                await bad('換行與底線', await makeItemsZip(['a\nb.txt', 'a_b.txt']))
                await bad('資料夾項', await makeItemsZip(['ok.txt', 'd\nx/']))
                for (let ext of ['7z', 'tar']) {
                    let fd = path.resolve(fdTmp, 'mz26', `make-${ext}`)
                    fs.mkdirSync(fd, { recursive: true })
                    fs.writeFileSync(`${fd}/x.txt`, 'x')
                    assert.strict.equal(run7z(['a', `${fd}/m.${ext}`, `${fd}/x.txt`, '-y']).code, 0, ext)
                    assert.strict.equal(run7z(['rn', `${fd}/m.${ext}`, 'x.txt', 'x\ny.txt', '-y']).code, 0, ext)
                    await bad(`格式${ext}`, fs.readFileSync(`${fd}/m.${ext}`), ext)
                }
            })

            //規格: 同上之對照: U+0020以上之字元不屬控制字元, 照常解壓
            it('MZ27 項目名稱含空白、底線、非ASCII之分行符號者照常解壓', async function() {
                this.timeout(60000)
                let names = ['a b.txt', 'a_b.txt', 'a\u007fb.txt', 'a\u0085b.txt', 'a\u2028b.txt']
                fs.writeFileSync(`${fdTmp}/mz27.zip`, await makeItemsZip(names))
                await wz.m7z.unzip(`${fdTmp}/mz27.zip`, `${fdTmp}/mz27Out`)
                assert.strict.deepEqual(treeOf(`${fdTmp}/mz27Out`), [...names].sort())
            })

            //規格: 同MZ22; 7z列出時7z格式與tar各以不同欄位標示資料夾
            it('MZ25 7z格式與tar之壓縮檔含同一位置之項目時reject固定字串, 既有目標不變', async function() {
                this.timeout(60000)
                for (let ext of ['7z', 'tar']) {
                    for (let [id, from, to] of [['檔名只差大小寫', 'other.txt', 'name.txt'], ['資料夾與檔案', 'other.txt', 'same']]) {
                        let fd = path.resolve(fdTmp, 'mz25', ext, id)
                        fs.mkdirSync(`${fd}/s/same`, { recursive: true })
                        fs.mkdirSync(`${fd}/out`)
                        fs.writeFileSync(`${fd}/s/Name.txt`, 'n1')
                        fs.writeFileSync(`${fd}/s/other.txt`, 'n2')
                        fs.writeFileSync(`${fd}/out/old.txt`, 'original')
                        assert.strict.equal(run7z(['a', `${fd}/in.${ext}`, `${fd}/s/same`, `${fd}/s/Name.txt`, `${fd}/s/other.txt`, '-y']).code, 0, id)
                        assert.strict.equal(run7z(['rn', `${fd}/in.${ext}`, from, to, '-y']).code, 0, id)
                        assert.strict.equal(await getRejection(wz.m7z.unzip(`${fd}/in.${ext}`, `${fd}/out`)), 'invalid fpSrc: must not contain different entries for the same location', `${ext} ${id}`)
                        assert.strict.deepEqual(treeOf(`${fd}/out`), ['old.txt'], id)
                        assert.strict.deepEqual(fs.readdirSync(fd).sort(), [`in.${ext}`, 'out', 's'], id)
                    }
                }
            })

            //規格: 同上之對照: 不致遺失者照常解壓, 內容與7-Zip直接解壓相同(完全同名者以最後一筆為準; 只差大小寫之上層資料夾合併; './'為打包工作目錄者常見之根資料夾項)
            it('MZ23 名稱相近而不致遺失之項目照常解壓, 結果同7-Zip直接解壓', async function() {
                this.timeout(60000)
                //末欄probes: 規格R16「不含可疑者之壓縮檔不寫任何檔案」, 於輸出資料夾試寫(試寫後移除該資料夾)之次數, 只有可能相同而含檔案項者為1
                for (let [id, names, rename, probes] of [
                    ['完全同名', ['Name1.txt', 'Name2.txt'], [['Name2.txt', 'Name1.txt']], 0],
                    ['上層資料夾只差大小寫', ['Dir/a.txt', 'dir/b.txt', 'DIR/'], [], 0],
                    ['重複之資料夾項', ['dd1/', 'dd2/', 'dd1/a.txt'], [['dd2/', 'dd1/']], 0],
                    ['根資料夾項(兩種寫法)', ['q/', 'zzz/', 'a/x.txt'], [['q/', './'], ['zzz/', '././'], ['a/x.txt', './x.txt']], 0],
                    ['字母大寫後相同而磁碟上不同', ['\u00df.txt', 'ss.txt'], [], 1],
                    ['組合字元與預組字元', ['\u00e9.txt', 'e\u0301.txt'], [], 1],
                    ['斜線與反斜線', ['q/x.txt', 'q/y.txt'], [['q/y.txt', 'q\\x.txt']], 0],
                ]) {
                    let fd = path.resolve(fdTmp, 'mz23', id)
                    fs.mkdirSync(fd, { recursive: true })
                    fs.writeFileSync(`${fd}/in.zip`, await makeItemsZip(names, rename))
                    assert.strict.equal(run7z(['x', `${fd}/in.zip`, `-o${fd}/exp`, '-y']).code, 0, id)
                    let rm0 = fs.rmSync
                    let n = 0
                    fs.rmSync = (p, ...args) => {
                        n += /\.wzip-tmp-[^\\/]+[\\/]out$/.test(p) ? 1 : 0
                        return rm0(p, ...args)
                    }
                    try {
                        await wz.m7z.unzip(`${fd}/in.zip`, `${fd}/out`)
                    }
                    finally {
                        fs.rmSync = rm0
                    }
                    assertSameTree(`${fd}/exp`, `${fd}/out`)
                    assert.strict.equal(n, probes, id)
                }
            })

            //規格: 同MZ22; 項目名經加密之壓縮檔(7z格式之-mhe)以給定之密碼列出, 有誤者照常reject而不等待輸入
            it('MZ24 項目名經加密之壓縮檔以密碼解壓, 密碼錯誤或未給時reject且不卡住', async function() {
                this.timeout(60000)
                let fd = path.resolve(fdTmp, 'mz24')
                fs.mkdirSync(fd, { recursive: true })
                assert.strict.equal(run7z(['a', `${fd}/in.7z`, path.resolve(fdSrc), `-p${pw}`, '-mhe=on', '-y']).code, 0)
                await withTimeout(wz.m7z.unzip(`${fd}/in.7z`, `${fd}/out`, { pw }), 20000)
                assertSameTree(fdSrc, `${fd}/out/srcTree`)
                for (let opt of [{ pw: 'wrong' }, {}]) {
                    assert.match(errMsg(await withTimeout(getRejection(wz.m7z.unzip(`${fd}/in.7z`, `${fd}/bad`, opt)), 20000)), /password/i)
                    assert.ok(!fs.existsSync(`${fd}/bad`))
                }
            })

            //規格: JSDoc opt.level「0為不壓縮而9為最高壓縮」
            it('MZ05 level 0之壓縮檔大於level 9, level -1 reject', async function() {
                await wz.m7z.zipFile(fpTxt, `${fdTmp}/mz05-0.7z`, { level: 0 })
                await wz.m7z.zipFile(fpTxt, `${fdTmp}/mz05-9.7z`, { level: 9 })
                assert.ok(fs.statSync(`${fdTmp}/mz05-0.7z`).size > fs.statSync(`${fdTmp}/mz05-9.7z`).size)
                assert.ok(await getRejection(wz.m7z.zipFile(fpTxt, `${fdTmp}/mz05-n.7z`, { level: -1 })))
            })

            //規格: JSDoc opt.level於zipFolder亦同: 0為不壓縮(7z列出之方法為Copy)
            it('MZ05c zipFolder之level 0傳至7z為不壓縮, level 9為壓縮', async function() {
                for (let [level, stored] of [[0, true], [9, false]]) {
                    let fp = `${fdTmp}/mz05c-${level}.7z`
                    await wz.m7z.zipFolder(fdSrc, fp, { level })
                    let methods = run7z(['l', '-slt', path.resolve(fp)]).out.split(/\r?\n/).filter((v) => v.startsWith('Method = ')).map((v) => v.slice(9).trim()).filter((v) => v !== '')
                    assert.ok(methods.length > 0)
                    assert.strict.equal(methods.every((v) => v === 'Copy'), stored, `${level}: ${methods.join()}`)
                }
            })

            //規格: JSDoc opt.level「範圍為0至9」, 範圍外或非整數須reject(訊息同mZip)
            it('MZ05b level超出0至9或非整數時reject', async function() {
                for (let level of [-1, 10, 'abc', 5.5]) {
                    assert.match(errMsg(await getRejection(wz.m7z.zipFile(fpTxt, `${fdTmp}/mz05b.7z`, { level }))), /^invalid opt\.level: must be an integer from 0 to 9$/, String(level))
                }
            })

            //規格: 參數無效時須於變動目標前reject, 既有目標不得因此遺失
            it('MZ15 level無效時不刪除既有目標檔', async function() {
                for (let fun of [(t) => wz.m7z.zipFile(fpTxt, t, { level: 10 }), (t) => wz.m7z.zipFolder(fdSrc, t, { level: 10 })]) {
                    let fp = `${fdTmp}/mz15.7z`
                    fs.writeFileSync(fp, 'existing')
                    assert.match(errMsg(await getRejection(fun(fp))), /^invalid opt\.level: must be an integer from 0 to 9$/)
                    assert.strict.equal(fs.readFileSync(fp, 'utf8'), 'existing')
                }
            })

            //規格: JSDoc「解壓縮檔案至資料夾」, 空壓縮檔解壓後目標資料夾仍須存在(與mZip一致)
            it('MZ16 空壓縮檔解壓後目標資料夾存在', async function() {
                fs.writeFileSync(`${fdTmp}/mz16.zip`, await makeZip([]))
                await wz.m7z.unzip(`${fdTmp}/mz16.zip`, `${fdTmp}/mz16Out`)
                assert.strict.deepEqual(treeOf(`${fdTmp}/mz16Out`), [])
            })

            //規格: 程式之來源檢查與其訊息(與mZip相同)
            it('MZ06 來源不存在或型別不符時reject', async function() {
                assert.strict.equal(await getRejection(wz.m7z.zipFile(`${fdTmp}/nope.txt`, `${fdTmp}/mz06.7z`)), 'invalid path of source file')
                assert.strict.equal(await getRejection(wz.m7z.zipFile(fdSrc, `${fdTmp}/mz06.7z`)), 'path of source is not file')
                assert.strict.equal(await getRejection(wz.m7z.zipFolder(fpTxt, `${fdTmp}/mz06.7z`)), 'path of source is not folder')
                assert.strict.equal(await getRejection(wz.m7z.unzip(`${fdTmp}/nope.7z`, `${fdTmp}/mz06Out`)), 'invalid path of source file')
                assert.strict.equal(await getRejection(wz.m7z.unzip(fdSrc, `${fdTmp}/mz06Out`)), 'path of source is not file')
            })

            //規格: JSDoc「目標檔案已存在時會先刪除後重建」(7z本身預設會追加)
            it('MZ07 壓縮至既有壓縮檔時覆寫而非追加', async function() {
                await wz.m7z.zipFile(fpTxt, `${fdTmp}/mz07.7z`)
                await wz.m7z.zipFile(fpZero, `${fdTmp}/mz07.7z`)
                await wz.m7z.unzip(`${fdTmp}/mz07.7z`, `${fdTmp}/mz07Out`)
                assert.strict.deepEqual(treeOf(`${fdTmp}/mz07Out`), ['zero.bin'])
            })

            //規格: JSDoc「目標資料夾已存在時會先整個刪除再解壓」
            it('MZ08 解壓至既有資料夾時先整個刪除', async function() {
                await wz.m7z.zipFile(fpTxt, `${fdTmp}/mz08.7z`)
                fs.mkdirSync(`${fdTmp}/mz08Out`, { recursive: true })
                fs.writeFileSync(`${fdTmp}/mz08Out/unrelated.txt`, 'x')
                await wz.m7z.unzip(`${fdTmp}/mz08.7z`, `${fdTmp}/mz08Out`)
                assert.strict.deepEqual(treeOf(`${fdTmp}/mz08Out`), ['a.txt'])
            })

            //規格: JSDoc「目標位於來源資料夾內時不含目標本身」; 目標無副檔名時7z自動補'.7z', 排除樣式須涵蓋補名後之實際落點(修前: 第二個壓縮檔含舊壓縮檔src/out.7z)
            it('MZ21 目標無副檔名且位於來源內時連跑兩次, 第二個壓縮檔不含舊壓縮檔', async function() {
                let fd = `${fdTmp}/mz21`
                fs.mkdirSync(`${fd}/src/sub`, { recursive: true })
                fs.writeFileSync(`${fd}/src/f.txt`, 'f')
                fs.writeFileSync(`${fd}/src/sub/g.txt`, 'g')
                let exp = ['src/', 'src/f.txt', 'src/sub/', 'src/sub/g.txt']
                for (let [label, tar, landing] of [['無副檔名', `${fd}/src/out`, `${fd}/src/out.7z`], ['副檔名.zip', `${fd}/src/z.zip`, `${fd}/src/z.zip`], ['含點之無效副檔名', `${fd}/src/v1.2`, `${fd}/src/v1.2`], ['點開頭', `${fd}/src/.dot`, `${fd}/src/.dot`], ['尾端點(Windows去除)', `${fd}/src/dot.`, `${fd}/src/dot`]]) {
                    await wz.m7z.zipFolder(`${fd}/src`, tar)
                    await wz.m7z.zipFolder(`${fd}/src`, tar)
                    let out = `${fd}/out_${path.basename(landing).replace(/[^a-z0-9]/gi, '_')}`
                    await wz.m7z.unzip(landing, out)
                    assert.strict.deepEqual(treeOf(`${out}`), exp, label)
                    fs.rmSync(landing, { force: true })
                }
                assert.strict.deepEqual(fs.readdirSync(`${fd}/src`).sort(), ['f.txt', 'sub'])
            })

            //規格: 目標上層資料夾不存在時自動建立
            it('MZ09 目標上層不存在時自動建立', async function() {
                await wz.m7z.zipFile(fpTxt, `${fdTmp}/mz09/a/b.7z`)
                await wz.m7z.unzip(`${fdTmp}/mz09/a/b.7z`, `${fdTmp}/mz09/x/y`)
                assert.strict.deepEqual(treeOf(`${fdTmp}/mz09/x/y`), ['a.txt'])
            })

            //規格: 非壓縮檔無法解壓須reject
            it('MZ10 解壓非壓縮檔時reject', async function() {
                assert.ok(await getRejection(wz.m7z.unzip(fpTxt, `${fdTmp}/mz10Out`)))
            })

            //規格: 不得寫出目標資料夾外(7z會去除'..')
            it('MZ11 含不安全路徑之zip不寫出目標外', async function() {
                fs.mkdirSync(`${fdTmp}/mz11`, { recursive: true })
                fs.writeFileSync(`${fdTmp}/mz11/slip.zip`, await makeSlipZip())
                await wz.m7z.unzip(`${fdTmp}/mz11/slip.zip`, `${fdTmp}/mz11/out`)
                assert.ok(!fs.existsSync(`${fdTmp}/mz11/evil.txt`))
                assert.ok(fs.existsSync(`${fdTmp}/mz11/out/ok.txt`))
            })

            //規格: 不得寫出目標資料夾外, 含根目錄起首、磁碟代號與反斜線寫法之項目名(7z去除路徑起首與'..'); 項目名一律指向本案夾具內之outside, 任一寫出即可見
            it('MZ20 項目名為上層或絕對路徑之zip不寫出目標外', async function() {
                let fd = path.resolve(fdTmp, 'mz20')
                let fdOutside = path.join(fd, 'outside')
                fs.mkdirSync(fdOutside, { recursive: true })
                let drive = path.parse(fd).root
                let noDrive = fdOutside.slice(drive.length).split(path.sep).join('/')
                let names = ['../../outside/e1.txt', '..\\..\\outside\\e2.txt', 'a/../../../outside/e3.txt', `/${noDrive}/e4.txt`, `${fdOutside.split(path.sep).join('/')}/e5.txt`]
                if (process.platform === 'win32') {
                    names.push(`${fdOutside}\\e6.txt`)
                }
                for (let [i, name] of names.entries()) {
                    let fdCase = path.join(fd, `c${i}`, 'l1')
                    fs.mkdirSync(fdCase, { recursive: true })
                    let ph = 'z'.repeat(Buffer.byteLength(name))
                    let fp = path.join(fd, `s${i}.zip`)
                    fs.writeFileSync(fp, replaceName(await makeZip([[ph, 'x']], { level: 0 }), ph, name))
                    await wz.m7z.unzip(fp, path.join(fdCase, 'out')).catch(() => {}) //reject亦屬未寫出目標外
                    assert.strict.deepEqual(fs.readdirSync(fdOutside), [], name)
                    assert.strict.deepEqual(fs.readdirSync(fdCase).filter((v) => v !== 'out'), [], name)
                    assert.strict.deepEqual(fs.readdirSync(path.dirname(fdCase)), ['l1'], name)
                }
            })

            //規格: JSDoc「解壓縮檔案至資料夾」, 壓縮檔與目標以任一相對寫法(含重複分隔符號、以-或@起首)給定時皆可解壓
            it('MZ19 解壓之壓縮檔與目標以含重複分隔符號或-起首之相對路徑給定時皆可解壓', async function() {
                let fd = path.resolve(fdTmp, 'mz19')
                fs.mkdirSync(path.join(fd, 'a'), { recursive: true })
                await wz.m7z.zipFile(fpTxt, path.join(fd, 'a', 'b.7z'))
                for (let f of ['-c.7z', '@d.7z']) {
                    fs.copyFileSync(path.join(fd, 'a', 'b.7z'), path.join(fd, f))
                }
                let rows = [
                    ['a//b.7z', 'o1'], ['-c.7z', 'o2'], ['@d.7z', 'o3'], ['a/b.7z', '-o4'], ['a/b.7z', 'o5//x'], ['a//b.7z', '@o6'], ['./a//b.7z', 'o7'],
                ]
                let cwd0 = process.cwd()
                for (let [src, tar] of rows) {
                    process.chdir(fd)
                    try {
                        let r = await wz.m7z.unzip(src, tar)
                        assert.ok(r.state.startsWith('finish: '), r.state)
                    }
                    finally {
                        process.chdir(cwd0)
                    }
                    assert.strict.equal(sha(path.join(fd, tar, 'a.txt')), sha(fpTxt), `${src} -> ${tar}`)
                }
            })

            //規格: 程式回傳{state, msg7z}
            it('MZ12 成功時回傳state與msg7z', async function() {
                let r = await wz.m7z.zipFile(fpTxt, `${fdTmp}/mz12.7z`)
                assert.ok(r.state.startsWith('finish: '), r.state)
                assert.strict.equal(typeof r.msg7z, 'string')
            })

            //規格: JSDoc「msg7z為7z之輸出訊息」, 訊息內路徑須正確呈現(含系統字碼頁以外之字元), reject訊息亦同
            it('MZ17 msg7z與reject訊息正確呈現中文、简体與emoji路徑', async function() {
                let nm = '中文们😀' //中文為CP950可表示, 们與😀為CP950以外之字元
                let fd = `${fdTmp}/mz17/${nm}`
                let fdIn = `${fd}/src${nm}`
                let fpIn = `${fdIn}/${nm}.txt`
                fs.mkdirSync(fdIn, { recursive: true })
                fs.writeFileSync(fpIn, 'x')
                let check = (msg, label) => {
                    assert.ok(msg.includes(nm), `${label}: ${msg}`)
                    assert.ok(!msg.includes('�'), `${label}: ${msg}`) //無解碼失敗之替代字元
                }
                //resolve: 壓縮訊息含目標路徑, 解壓訊息含來源路徑
                check((await wz.m7z.zipFile(fpIn, `${fd}/f.7z`)).msg7z, 'zipFile')
                check((await wz.m7z.zipFolder(fdIn, `${fd}/d.7z`, { pw })).msg7z, 'zipFolder')
                check((await wz.m7z.unzip(`${fd}/d.7z`, `${fd}/out`, { pw })).msg7z, 'unzip')
                //reject: 錯誤密碼訊息含項目名稱, 非壓縮檔訊息含來源路徑
                check(errMsg(await getRejection(wz.m7z.unzip(`${fd}/d.7z`, `${fd}/outWrong`, { pw: 'abd' }))), 'unzip錯誤密碼')
                check(errMsg(await getRejection(wz.m7z.unzip(fpIn, `${fd}/outBad`))), 'unzip非壓縮檔')
                assert.strict.equal(fs.readFileSync(`${fd}/out/src${nm}/${nm}.txt`, 'utf8'), 'x')
            })

            //規格: 兩種引擎產出之zip須可互相讀取, 加密方式皆為ZipCrypto
            it('MZ13 與mZip互通: m7z產zip可由mZip解壓, mZip產zip可由m7z解壓', async function() {
                await wz.m7z.zipFolder(fdSrc, `${fdTmp}/mz13by7z.zip`, { pw })
                let files = (await zipEntries(`${fdTmp}/mz13by7z.zip`)).filter((e) => !e.directory)
                assert.ok(files.length > 0 && files.every((e) => e.encrypted && e.zipCrypto), 'ZipCrypto')
                await wz.mZip.unzip(`${fdTmp}/mz13by7z.zip`, `${fdTmp}/mz13Out1`, { pw })
                assertSameTree(fdSrc, `${fdTmp}/mz13Out1/srcTree`)
                await wz.mZip.zipFolder(fdSrc, `${fdTmp}/mz13byMZip.zip`, { pw })
                await wz.m7z.unzip(`${fdTmp}/mz13byMZip.zip`, `${fdTmp}/mz13Out2`, { pw })
                assertSameTree(fdSrc, `${fdTmp}/mz13Out2/srcTree`)
            })

        })

    })

})
