import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { execFileSync } from 'child_process'
import { fileURLToPath } from 'url'
import replaceTarget, { getTargetError, isSameOrInside } from '../src/replaceTarget.mjs'
import wz from '../src/WZip.mjs'
import { has7z, treeOf, getRejection, zipEntries } from './tools/helpers.mjs'


describe('replaceTarget', function() {

    let cwd = process.cwd()
    let fdSrc = path.join(cwd, 'test', '_tmp', 'rt', 'src')
    let fdRt = './test/_tmp/rt'
    let isWin = process.platform === 'win32'

    after(function() {
        fs.rmSync(fdRt, { recursive: true, force: true })
        try {
            fs.rmdirSync('./test/_tmp') //僅於已無其他測試暫存時移除
        }
        catch (err) {}
    })

    //otherDrive, 將絕對路徑之磁碟代號換為另一個(僅供字串判定, 不存取該磁碟)
    let otherDrive = (p) => (path.parse(cwd).root.toUpperCase().startsWith('Z') ? 'Y' : 'Z') + p.slice(1)

    describe('isSameOrInside', function() {

        //規格: 判斷p是否為fd本身或位於fd之內
        it('RT01 本身與子孫為true, 上層、兄弟與同前綴兄弟為false', function() {
            assert.strict.equal(isSameOrInside(fdSrc, fdSrc), true)
            assert.strict.equal(isSameOrInside(path.join(fdSrc, 'a', 'b.txt'), fdSrc), true)
            assert.strict.equal(isSameOrInside(path.dirname(fdSrc), fdSrc), false)
            assert.strict.equal(isSameOrInside(path.join(path.dirname(fdSrc), 'other'), fdSrc), false)
            assert.strict.equal(isSameOrInside(fdSrc + '2', fdSrc), false)
            assert.strict.equal(isSameOrInside(path.join(fdSrc, '..foo'), fdSrc), true)
        })

        //規格: Windows路徑不分大小寫
        it('RT02 Windows下不分大小寫', function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            assert.strict.equal(isSameOrInside(fdSrc.toUpperCase(), fdSrc.toLowerCase()), true)
        })

        //規格: 以路徑分段判定, 本身與其內者為true; 上層、兄弟、他處(含他磁碟與UNC)為false; 僅名稱以'..'起首者仍在其內
        it('RT07 分段判定表: ..foo、..、../x、本身、子項、他處', function() {
            let b = fdSrc
            let s = path.sep
            let rows = [
                ['本身', b, true],
                ['本身加尾端分隔符號', b + s, true],
                ['子項', path.join(b, 'x'), true],
                ['深層子項', path.join(b, 'x', 'y', 'z.txt'), true],
                ['名稱為..foo之子項', path.join(b, '..foo'), true],
                ['..foo下之子項', path.join(b, '..foo', 'x'), true],
                ['名稱為...之子項', b + s + '...', true],
                ['名稱以..起首之深層子項', path.join(b, 'x', '..y'), true],
                ['..', b + s + '..', false],
                ['../x', b + s + '..' + s + 'x', false],
                ['子項再退回上層', b + s + 'x' + s + '..' + s + '..', false],
                ['子項再退回本身', b + s + 'x' + s + '..', true],
                ['上層', path.dirname(b), false],
                ['根目錄', path.parse(b).root, false],
                ['同前綴兄弟', b + '2', false],
                ['他處絕對路徑', path.join(path.parse(b).root, 'wzip-far', 'x'), false],
            ]
            if (isWin) {
                rows.push(['大小寫不同之本身', b.toUpperCase(), true])
                rows.push(['大小寫不同之子項', path.join(b.toUpperCase(), 'x'), true])
                rows.push(['大小寫不同之..foo子項', path.join(b.toUpperCase(), '..FOO'), true])
                rows.push(['以/分隔之子項', b.replaceAll('\\', '/') + '/x', true])
                rows.push(['他磁碟同路徑', otherDrive(b), false])
                rows.push(['他磁碟子項', otherDrive(path.join(b, 'x')), false])
                rows.push(['UNC', '\\\\srv\\share\\x', false])
            }
            for (let [label, p, exp] of rows) {
                assert.strict.equal(isSameOrInside(p, b), exp, label)
            }
        })

        //規格: 相對路徑依工作目錄解析後判定
        it('RT08 相對路徑依工作目錄解析', function() {
            assert.strict.equal(isSameOrInside('./test/_tmp/rt/src/x', './test/_tmp/rt/src'), true)
            assert.strict.equal(isSameOrInside(path.join(fdSrc, '..foo'), './test/_tmp/rt/src'), true)
            assert.strict.equal(isSameOrInside('./test/_tmp/rt', './test/_tmp/rt/src'), false)
        })

    })

    describe('getTargetError', function() {

        //規格: fpTar須為非空字串
        it('RT03 fpTar非字串或空字串為invalid fpTar', function() {
            for (let t of [undefined, null, 123, {}, '']) {
                assert.strict.equal(getTargetError(t, fdSrc), 'invalid fpTar', String(t))
            }
        })

        //規格: 取代目標會移除其原有內容, 目標不得為根目錄、目前工作目錄或其上層
        it('RT04 根目錄、目前工作目錄與其上層為unsafe fpTar', function() {
            assert.strict.equal(getTargetError(path.parse(cwd).root, fdSrc), 'unsafe fpTar')
            if (process.platform === 'win32') {
                //他磁碟之根目錄非工作目錄之上層, 須由根目錄檢查擋下(僅判斷字串, 不存取該磁碟)
                let other = path.parse(cwd).root.toUpperCase().startsWith('Z') ? 'Y:\\' : 'Z:\\'
                assert.strict.equal(getTargetError(other, fdSrc), 'unsafe fpTar')
            }
            assert.strict.equal(getTargetError('.', fdSrc), 'unsafe fpTar')
            assert.strict.equal(getTargetError(cwd, fdSrc), 'unsafe fpTar')
            assert.strict.equal(getTargetError(path.dirname(cwd), fdSrc), 'unsafe fpTar')
        })

        //規格: 目標不得為來源本身或來源之上層(否則來源會隨之被移除)
        it('RT05 來源本身與來源之上層為unsafe fpTar', function() {
            assert.strict.equal(getTargetError(fdSrc, fdSrc), 'unsafe fpTar')
            assert.strict.equal(getTargetError(path.dirname(fdSrc), fdSrc), 'unsafe fpTar')
            assert.strict.equal(getTargetError(path.join(fdSrc, 'a.zip'), path.join(fdSrc, 'a.zip')), 'unsafe fpTar')
        })

        //規格: 其餘目標(含位於來源資料夾內者)為有效
        it('RT06 來源資料夾內、兄弟與工作目錄下之一般目標有效', function() {
            assert.strict.equal(getTargetError(path.join(fdSrc, 'inner.zip'), fdSrc), '')
            assert.strict.equal(getTargetError(path.join(path.dirname(fdSrc), 'out.zip'), fdSrc), '')
            assert.strict.equal(getTargetError('./test/_tmp/rt/out', fdSrc), '')
        })

        //規格: 目標不得為目前工作目錄或其上層(分段判定); 站點為「工作目錄是否位於目標內」
        it('RT09 工作目錄位於目標內之判定表', function() {
            let fd = path.resolve(fdRt, 'site1')
            let tar = path.join(fd, 'tar')
            for (let d of [path.join(tar, 'sub'), path.join(tar, '..foo', 'x'), path.join(fd, 'other')]) {
                fs.mkdirSync(d, { recursive: true })
            }
            let src = path.join(fd, 'far', 'a.txt') //來源不在任一目標內, 使各列僅由工作目錄之判定決定
            let rows = [
                ['工作目錄即目標', tar, tar, 'unsafe fpTar'],
                ['工作目錄為目標子項', path.join(tar, 'sub'), tar, 'unsafe fpTar'],
                ['工作目錄為目標下之..foo', path.join(tar, '..foo'), tar, 'unsafe fpTar'],
                ['工作目錄為目標下之..foo深層', path.join(tar, '..foo', 'x'), tar, 'unsafe fpTar'],
                ['目標為工作目錄之子項(相對為..)', tar, path.join(tar, 'sub'), ''],
                ['目標為工作目錄之兄弟(相對為../x)', path.join(fd, 'other'), tar, ''],
                ['目標在他處絕對路徑', tar, path.join(path.parse(tar).root, 'wzip-nowhere'), ''],
            ]
            if (isWin) {
                rows.push(['目標大小寫不同', path.join(tar, 'sub'), tar.toUpperCase(), 'unsafe fpTar'])
                rows.push(['目標在他磁碟', tar, otherDrive(tar), ''])
            }
            let cwd0 = process.cwd()
            try {
                for (let [label, wd, t, exp] of rows) {
                    process.chdir(wd)
                    assert.strict.equal(getTargetError(t, src), exp, label)
                }
            }
            finally {
                process.chdir(cwd0)
            }
        })

        //規格: 目標不得為來源本身或來源之上層(分段判定); 站點為「來源是否位於目標內」
        it('RT10 來源位於目標內之判定表', function() {
            let tar = path.resolve(fdRt, 'site2', 'tar')
            let s = path.sep
            let rows = [
                ['來源即目標', tar, 'unsafe fpTar'],
                ['來源為目標子項', path.join(tar, 'a.txt'), 'unsafe fpTar'],
                ['來源為目標下之..foo', path.join(tar, '..foo'), 'unsafe fpTar'],
                ['來源為目標下之..foo深層', path.join(tar, '..foo', 'a.txt'), 'unsafe fpTar'],
                ['目標為來源之子項(相對為..)', path.dirname(tar), ''],
                ['來源為目標之兄弟(相對為../x)', tar + s + '..' + s + 'x', ''],
                ['來源為同前綴兄弟', tar + '2', ''],
                ['來源在他處絕對路徑', path.join(path.parse(tar).root, 'wzip-far', 'a.txt'), ''],
            ]
            if (isWin) {
                rows.push(['來源大小寫不同', path.join(tar.toUpperCase(), 'a.txt'), 'unsafe fpTar'])
                rows.push(['來源在他磁碟', otherDrive(path.join(tar, 'a.txt')), ''])
            }
            for (let [label, src, exp] of rows) {
                assert.strict.equal(getTargetError(tar, src), exp, label)
            }
        })

    })

    //buildSite, 建立站點測試之來源資料夾(含名稱以'..'起首之檔案與資料夾)
    let buildSite = (fd) => {
        fs.mkdirSync(path.join(fd, '..dir'), { recursive: true })
        fs.mkdirSync(path.join(fd, 'sub'), { recursive: true })
        for (let f of ['a.txt', '..a.txt', path.join('..dir', 'f.txt'), path.join('sub', 'g.txt')]) {
            fs.writeFileSync(path.join(fd, f), 'x')
        }
    }

    //siteItems, buildSite之全部項目(資料夾以'/'結尾), 根資料夾名為bn
    let siteItems = (bn) => ['', '..a.txt', '..dir/', '..dir/f.txt', 'a.txt', 'sub/', 'sub/g.txt'].map((v) => `${bn}/${v}`)

    describe('mZip.zipFolder之暫存排除', function() {

        //規格: JSDoc「目標位於來源資料夾內時不含目標本身」, 暫存資料夾(含寫出中之壓縮檔)亦不得進入壓縮檔; 站點為「列舉項目是否位於暫存資料夾內」
        let listSorted = async (fp) => (await wz.mZip.listEntries(fp)).map((v) => v.filename).sort()

        //presentOutput, 於fun執行期間使寫出串流之產物檔於建立串流前即存在(列舉來源時暫存內之寫出中壓縮檔必定已落地, 不依串流開檔之時序), 回傳建立串流次數, 結束後還原
        let presentOutput = async (fun) => {
            let create0 = fs.createWriteStream
            let n = 0
            fs.createWriteStream = (fp, ...a) => {
                n++
                fs.writeFileSync(fp, '')
                return create0.call(fs, fp, ...a)
            }
            try {
                await fun()
            }
            finally {
                fs.createWriteStream = create0
            }
            return n
        }

        it('RT11 目標在來源內且名稱以..起首: 暫存與目標不進入壓縮檔, 其餘項目(含..開頭者)全部保留', async function() {
            this.timeout(20000)
            for (let [name, tarRel] of [['同層', '..out.zip'], ['..dir內', path.join('..dir', '..out.zip')]]) {
                let fd = path.join(fdRt, 'site3', name)
                let src = path.join(fd, 'src')
                buildSite(src)
                let tar = path.join(src, tarRel)
                assert.strict.equal(await presentOutput(() => wz.mZip.zipFolder(src, tar)), 1)
                assert.strict.deepEqual(await listSorted(tar), siteItems('src').sort(), `${name} 首次`)
                assert.strict.equal(await presentOutput(() => wz.mZip.zipFolder(src, tar)), 1) //第二次時目標已存在於來源內
                assert.strict.deepEqual(await listSorted(tar), siteItems('src').sort(), `${name} 覆寫`)
            }
        })

        it('RT12 Windows下目標路徑大小寫與來源不同時仍排除暫存', async function() {
            if (!isWin) {
                this.skip()
            }
            this.timeout(20000)
            let src = path.join(fdRt, 'site3case', 'src')
            buildSite(src)
            let tar = path.join(src.toUpperCase(), '..out.zip') //既有目標不存在, 只驗暫存
            assert.strict.equal(await presentOutput(() => wz.mZip.zipFolder(src, tar)), 1)
            assert.strict.deepEqual(await listSorted(tar), siteItems('src').sort())
        })

        it('RT13 目標在來源之兄弟資料夾: 來源項目全部保留', async function() {
            this.timeout(20000)
            let fd = path.join(fdRt, 'site3out')
            let src = path.join(fd, 'src')
            buildSite(src)
            let tar = path.join(fd, '..dst', 'out.zip')
            await wz.mZip.zipFolder(src, tar)
            assert.strict.deepEqual(await listSorted(tar), siteItems('src').sort())
        })

    })

    describe('他呼叫進行中之暫存', function() {

        //規格: R4b「列舉來源時排除同行程全部進行中之暫存(六個入口共用同一集合), 不以名稱樣式排除」
        //hold, 以replaceTarget本身持有一個進行中之暫存(內含未完成之產出)直到fun結束; 六個入口之暫存皆由此建立
        let hold = async (tar, src, kind, fun) => {
            let release
            let gate = new Promise((resolve) => {
                release = resolve
            })
            let stage
            let staged = new Promise((resolve) => {
                stage = resolve
            })
            let fd = ''
            let first = replaceTarget(tar, src, async (fpOut) => {
                fd = path.dirname(fpOut)
                if (kind === 'folder') {
                    fs.mkdirSync(fpOut)
                    fs.writeFileSync(path.join(fpOut, 'partial.txt'), 'partial')
                }
                else {
                    fs.writeFileSync(fpOut, 'partial')
                }
                stage()
                await gate
            }, kind)
            try {
                await Promise.race([staged, first])
                assert.ok(fs.existsSync(fd))
                await fun()
            }
            finally {
                release()
                await first
            }
        }

        let funs = {
            'mZip.zipFolder': { is7z: false, ext: 'zip', fun: (s, t) => wz.mZip.zipFolder(s, t) },
            'm7z.zipFolder': { is7z: true, ext: 'zip', fun: (s, t) => wz.m7z.zipFolder(s, t) },
        }

        for (let [name, z] of Object.entries(funs)) {
            it(`RT26 ${name}不收他呼叫進行中之暫存(檔案與資料夾之產出, 本次目標在來源內與來源外)`, async function() {
                if (z.is7z && !has7z()) {
                    this.skip()
                }
                this.timeout(60000)
                for (let kind of ['file', 'folder']) {
                    for (let where of ['內', '外']) {
                        let fd = path.resolve(fdRt, 'active', name, `${kind}${where}`)
                        let src = path.join(fd, 'src')
                        buildSite(src)
                        fs.mkdirSync(path.join(src, 'like.wzip-tmp-1-2-abc')) //名稱相似而非進行中之暫存者照收
                        fs.writeFileSync(path.join(src, 'like.wzip-tmp-1-2-abc', 'k.txt'), 'k')
                        fs.writeFileSync(path.join(fd, 'other.txt'), 'other')
                        let tar = path.join(where === '內' ? src : fd, `mine.${z.ext}`)
                        await hold(path.join(src, 'sub', 'theirs'), path.join(fd, 'other.txt'), kind, () => z.fun(src, tar))
                        let names = (await zipEntries(tar)).map((e) => e.filename).sort()
                        assert.strict.deepEqual(names, [...siteItems('src'), 'src/like.wzip-tmp-1-2-abc/', 'src/like.wzip-tmp-1-2-abc/k.txt'].sort(), `${kind} ${where}`)
                    }
                }
            })
        }

        //規格: 同上; 他呼叫結束後其成品為來源內之一般檔案, 照收
        it('RT27 他呼叫結束後其成品照收', async function() {
            let fd = path.resolve(fdRt, 'activeDone')
            let src = path.join(fd, 'src')
            buildSite(src)
            fs.writeFileSync(path.join(fd, 'other.txt'), 'other')
            await hold(path.join(src, 'theirs'), path.join(fd, 'other.txt'), 'file', async () => {})
            await wz.mZip.zipFolder(src, path.join(fd, 'o.zip'))
            assert.ok((await zipEntries(path.join(fd, 'o.zip'))).some((e) => e.filename === 'src/theirs'))
            let { listTempFrames } = await import('../src/replaceTarget.mjs')
            assert.strict.deepEqual(listTempFrames(src), []) //結束(含失敗)後移出集合, 不隨呼叫次數累積
            await getRejection(replaceTarget(path.join(src, 'bad'), path.join(fd, 'other.txt'), () => Promise.reject('bad'), 'file'))
            assert.strict.deepEqual(listTempFrames(src), [])
        })

    })

    describe('失敗後之殘留', function() {

        //規格: R5「失敗而暫存或備份清不掉時, 拋出之Error帶leftovers(絕對路徑之陣列), 原錯誤與其code不變; 沒有殘留者不帶此鍵; 拋出值為字串者不變」
        //lockTemp, 執行fun期間使本次暫存資料夾之狀態讀不到(EPERM), 即清不掉
        let runFail = async (id, err, lock) => {
            let fd = path.resolve(fdRt, 'leftovers', id)
            fs.mkdirSync(fd, { recursive: true })
            fs.writeFileSync(path.join(fd, 'in.txt'), 'in')
            let lstat0 = fs.lstatSync
            let staging = ''
            let got
            try {
                got = await getRejection(replaceTarget(path.join(fd, 'out.zip'), path.join(fd, 'in.txt'), async (fpOut) => {
                    fs.writeFileSync(fpOut, 'partial')
                    staging = path.dirname(fpOut)
                    if (lock) {
                        fs.lstatSync = (p, ...args) => {
                            if (path.resolve(String(p)) === staging) {
                                throw Object.assign(new Error('locked'), { code: 'EPERM' })
                            }
                            return lstat0(p, ...args)
                        }
                    }
                    throw err
                }, 'file'))
            }
            finally {
                fs.lstatSync = lstat0
            }
            return { got, staging, left: fs.readdirSync(fd).filter((v) => v !== 'in.txt').map((v) => path.join(fd, v)) }
        }

        it('RT28 暫存清不掉時錯誤帶leftovers, 錯誤本身與code不變', async function() {
            let err = Object.assign(new Error('write failed'), { code: 'EIO' })
            let r = await runFail('a', err, true)
            assert.ok(r.got === err, '須為原錯誤')
            assert.strict.deepEqual([err.message, err.code], ['write failed', 'EIO'])
            assert.strict.deepEqual(r.left, [r.staging])
            assert.strict.deepEqual(err.leftovers, [r.staging])
        })

        it('RT29 沒有殘留時錯誤不帶leftovers', async function() {
            let err = new Error('write failed')
            let r = await runFail('b', err, false)
            assert.ok(r.got === err, '須為原錯誤')
            assert.strict.deepEqual(r.left, [])
            assert.strict.equal('leftovers' in err, false)
        })

        it('RT30 拋出值為字串或不可擴充之錯誤時照原值拋出', async function() {
            assert.strict.equal((await runFail('c', 'fixed message', true)).got, 'fixed message')
            let err = Object.freeze(new Error('frozen'))
            assert.ok((await runFail('d', err, true)).got === err, '須為原錯誤')
        })

    })

    describe('m7z.zipFolder之排除參數', function() {

        //規格: JSDoc「目標位於來源資料夾內時不含目標本身」; 站點為「目標是否位於來源內」, 位於內時以排除參數排除暫存資料夾與既有目標
        let listExtract = async (fp, fdOut) => {
            await wz.m7z.unzip(fp, fdOut)
            return treeOf(fdOut)
        }
        let expTree = ['src/', 'src/..a.txt', 'src/..dir/', 'src/..dir/f.txt', 'src/a.txt', 'src/sub/', 'src/sub/g.txt']

        beforeEach(function() {
            if (!has7z()) {
                this.skip()
            }
        })

        it('RT14 目標在來源內且名稱以..起首: 暫存與既有目標不進入壓縮檔', async function() {
            this.timeout(25000)
            for (let [name, tarRel] of [['同層', '..old.7z'], ['..dir內', path.join('..dir', 'old.7z')]]) {
                let fd = path.resolve(fdRt, 'site4', name)
                let src = path.join(fd, 'src')
                buildSite(src)
                let tar = path.join(src, tarRel)
                await wz.m7z.zipFolder(src, tar)
                assert.strict.deepEqual(await listExtract(tar, path.join(fd, 'out1')), expTree.slice().sort(), `${name} 首次`)
                await wz.m7z.zipFolder(src, tar) //第二次時目標已存在於來源內
                assert.strict.deepEqual(await listExtract(tar, path.join(fd, 'out2')), expTree.slice().sort(), `${name} 覆寫`)
            }
        })

        it('RT15 目標路徑大小寫與來源不同時仍排除暫存與既有目標', async function() {
            this.timeout(25000)
            let fd = path.resolve(fdRt, 'site4case')
            let src = path.join(fd, 'src')
            buildSite(src)
            await wz.m7z.zipFolder(src, path.join(src, '..old.7z'))
            await wz.m7z.zipFolder(src, path.join(src.toUpperCase(), '..OLD.7z'))
            assert.strict.deepEqual(await listExtract(path.join(src, '..old.7z'), path.join(fd, 'out')), expTree.slice().sort())
        })

        it('RT16 目標在來源之兄弟資料夾: 來源項目全部保留', async function() {
            this.timeout(25000)
            let fd = path.resolve(fdRt, 'site4out')
            let src = path.join(fd, 'src')
            buildSite(src)
            let tar = path.join(fd, '..dst', 'out.7z')
            await wz.m7z.zipFolder(src, tar)
            assert.strict.deepEqual(await listExtract(tar, path.join(fd, 'out')), expTree.slice().sort())
        })

    })

    describe('含NUL之路徑', function() {

        //規格: 公開函數於NUL路徑一律reject: 來源者為'invalid path of source file', 目標者為'invalid fpTar'(以wsemi之chkPath判定, 先於建立上層資料夾; 原為建立上層資料夾後才由Node之ERR_INVALID_ARG_VALUE拒絕)
        it('RT17 mZip與m7z之來源或目標含NUL時reject', async function() {
            this.timeout(20000)
            let fd = path.join(fdRt, 'nul.d') //不用nul: Windows保留名
            buildSite(path.join(fd, 'src'))
            let fpTxt = path.join(fd, 'src', 'a.txt')
            let fdOk = path.join(fd, 'src')
            let fpZip = path.join(fd, 'a.zip')
            await wz.mZip.zipFile(fpTxt, fpZip)
            let tarNul = path.join(fd, 'o\0.zip')
            let rows = [
                ['mZip.zipFile', () => wz.mZip.zipFile(fpTxt + '\0', fpZip), () => wz.mZip.zipFile(fpTxt, tarNul)],
                ['mZip.zipFolder', () => wz.mZip.zipFolder(fdOk + '\0', fpZip), () => wz.mZip.zipFolder(fdOk, tarNul)],
                ['mZip.unzip', () => wz.mZip.unzip(fpZip + '\0', path.join(fd, 'u')), () => wz.mZip.unzip(fpZip, tarNul)],
                ['m7z.zipFile', () => wz.m7z.zipFile(fpTxt + '\0', fpZip), () => wz.m7z.zipFile(fpTxt, tarNul)],
                ['m7z.zipFolder', () => wz.m7z.zipFolder(fdOk + '\0', fpZip), () => wz.m7z.zipFolder(fdOk, tarNul)],
                ['m7z.unzip', () => wz.m7z.unzip(fpZip + '\0', path.join(fd, 'u')), () => wz.m7z.unzip(fpZip, tarNul)],
            ]
            for (let [label, funSrc, funTar] of rows) {
                assert.strict.equal(await getRejection(funSrc()), 'invalid path of source file', `${label} 來源`)
                assert.strict.equal(await getRejection(funTar()), 'invalid fpTar', `${label} 目標`)
            }
        })

    })

    describe('接線', function() {

        //規格: 四個路徑內判定站點皆經wsemi之isPathInside(基準夾, 路徑), 替身一律回false時「位於其內」之判定隨之改變
        let r = null
        let fdW = path.join(fdRt, 'wiring')

        before(function() {
            this.timeout(30000)
            for (let d of ['tar/sub', 'far', 'src', 'src7']) {
                fs.mkdirSync(path.join(fdW, d), { recursive: true })
            }
            fs.writeFileSync(path.join(fdW, 'src', 'a.txt'), 'x')
            fs.writeFileSync(path.join(fdW, 'src7', 'a.txt'), 'x')
            let script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'tools', 'wiringIsPathInside.mjs')
            let out = execFileSync(process.execPath, [script, fdW, has7z() ? '7z' : ''], { encoding: 'utf8', timeout: 25000, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] })
            r = JSON.parse(out.trim().split('\n').pop())
        })

        //has, calls是否含引數[a, b]
        let has = (calls, a, b) => calls.some((c) => c[0] === a && c[1] === b)

        it('RT18 工作目錄位於目標內之判定經isPathInside', function() {
            assert.ok(has(r.cwdInTar.real.calls, r.fdTar, r.cwdInTar.cwd), JSON.stringify(r.cwdInTar.real.calls))
            assert.strict.equal(r.cwdInTar.real.result, 'unsafe fpTar')
            assert.strict.equal(r.cwdInTar.deny.result, '')
        })

        it('RT19 來源位於目標內之判定經isPathInside', function() {
            let fpSrcIn = path.join(r.fdTar, 'a.txt')
            assert.ok(has(r.srcInTar.real.calls, r.fdTar, fpSrcIn), JSON.stringify(r.srcInTar.real.calls))
            assert.strict.equal(r.srcInTar.real.result, 'unsafe fpTar')
            assert.strict.equal(r.srcInTar.deny.result, '')
        })

        //規格: R10「路徑是否位於基準夾內(含基準夾本身)一律經wsemi之isPathInside」(opt.includeSelf為true含同一路徑), 同一路徑亦不另以path.relative判定
        it('RT22 同一路徑之判定經isPathInside之opt.includeSelf', function() {
            assert.ok(r.srcIsTar.real.calls.some((c) => c[0] === r.fdTar && c[1] === r.fdTar && c[2] && c[2].includeSelf === true), JSON.stringify(r.srcIsTar.real.calls))
            assert.ok(r.cwdInTar.real.calls.every((c) => c[2] && c[2].includeSelf === true), JSON.stringify(r.cwdInTar.real.calls))
            assert.strict.equal(r.srcIsTar.real.result, 'unsafe fpTar')
            assert.strict.equal(r.srcIsTar.deny.result, '') //替身一律回false時, 同一路徑之判定隨之改變(證明不存在另一條判定路徑)
        })

        it('RT20 mZip.zipFolder之暫存排除經isPathInside', function() {
            let fpItem = path.resolve(fdW, 'src', 'a.txt')
            let ok = r.zipTemps.calls.some(([base, p]) => /\.wzip-tmp-[^\\/]+$/.test(base) && p === fpItem)
            assert.ok(ok, JSON.stringify(r.zipTemps.calls))
        })

        it('RT21 m7z.zipFolder之排除參數經isPathInside', function() {
            if (!has7z()) {
                this.skip()
            }
            let src7 = path.resolve(fdW, 'src7')
            assert.ok(has(r.excl7z.calls, src7, path.join(src7, 'out.7z')), JSON.stringify(r.excl7z.calls))
        })

    })

    describe('刪除接線(Z4)', function() {

        //規格: R5「取代目標時之刪除(備份與暫存)一律經wsemi之fsDeleteFileSafe(檔案)、fsDeleteFolderSafe(資料夾), 並以chkFsResult檢查結果」; 刪除失敗不使已完成之取代變為失敗
        let r = null
        let fdW = path.join(fdRt, 'wiringDel')

        before(function() {
            this.timeout(30000)
            fs.mkdirSync(path.join(fdW, 'src'), { recursive: true })
            fs.writeFileSync(path.join(fdW, 'src', 'a.txt'), 'x')
            let script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'tools', 'wiringFsSafe.mjs')
            let out = execFileSync(process.execPath, [script, fdW], { encoding: 'utf8', timeout: 25000, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] })
            r = JSON.parse(out.trim().split('\n').pop())
        })

        //has, 事件列是否含種類t且路徑符合re之項目, 且其後緊接檢查結果之事件(ok為期望值)
        let hasDel = (ev, t, re, ok) => ev.some((e, i) => e.t === t && re.test(e.p) && ev[i + 1] && ev[i + 1].t === 'chk' && ev[i + 1].ok === ok)

        //覆蓋改名成功者無備份; 目標被開啟(Windows下覆蓋改名回EPERM)者退回移開再就位, 備份以檔案刪除函數處理
        let isWin = process.platform === 'win32'

        it('RT23 壓縮取代既有檔案: 備份(退回移開再就位時)經fsDeleteFileSafe、暫存經fsDeleteFolderSafe, 皆檢查結果', function() {
            for (let c of [r.zipOk, r.zipHeld]) {
                assert.ok(c.result.startsWith('done: '))
                assert.strict.equal(c.head, 'PK')
                assert.ok(hasDel(c.ev, 'folder', /\.wzip-tmp-[^\\/]+$/, true), JSON.stringify(c.ev))
                assert.ok(!c.ev.some((e) => e.t === 'folder' && /\.wzip-old-/.test(e.p)), '檔案之備份不得以資料夾刪除函數處理')
                assert.strict.deepEqual(c.left, [])
            }
            assert.ok(!r.zipOk.ev.some((e) => e.t === 'file'), JSON.stringify(r.zipOk.ev))
            if (isWin) {
                assert.ok(hasDel(r.zipHeld.ev, 'file', /\.wzip-old-[^\\/]+$/, true), JSON.stringify(r.zipHeld.ev))
            }
        })

        it('RT24 解壓取代既有資料夾: 備份與暫存皆經fsDeleteFolderSafe, 皆檢查結果', function() {
            assert.ok(r.unzipOk.result.startsWith('done: '))
            assert.strict.deepEqual(r.unzipOk.tree, ['a.txt']) //既有資料夾整個取代, 原內容(keep.txt)不保留
            assert.ok(hasDel(r.unzipOk.ev, 'folder', /\.wzip-old-[^\\/]+$/, true), JSON.stringify(r.unzipOk.ev))
            assert.ok(hasDel(r.unzipOk.ev, 'folder', /\.wzip-tmp-[^\\/]+$/, true), JSON.stringify(r.unzipOk.ev))
            assert.ok(!r.unzipOk.ev.some((e) => e.t === 'file'), '資料夾不得以檔案刪除函數處理')
            assert.strict.deepEqual(r.unzipOk.left, [])
        })

        it('RT25 刪除失敗(回傳error)時已完成之取代不受影響, 備份與暫存殘留於目標同層', function() {
            assert.ok(r.zipFail.result.startsWith('done: '))
            assert.strict.equal(r.zipFail.head, 'PK')
            if (isWin) {
                assert.ok(hasDel(r.zipFail.ev, 'file', /\.wzip-old-/, false), JSON.stringify(r.zipFail.ev))
            }
            assert.ok(hasDel(r.zipFail.ev, 'folder', /\.wzip-tmp-/, false), JSON.stringify(r.zipFail.ev))
            assert.strict.equal(r.zipFail.leftOld, isWin ? 1 : 0)
            assert.strict.equal(r.zipFail.leftTmp, 1)
            assert.ok(r.unzipFail.result.startsWith('done: '))
            assert.ok(!r.unzipFail.tree.includes('keep.txt'))
            assert.ok(hasDel(r.unzipFail.ev, 'folder', /\.wzip-old-/, false), JSON.stringify(r.unzipFail.ev))
        })

    })

})
