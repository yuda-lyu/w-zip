import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { execFileSync, spawnSync } from 'child_process'
import { fileURLToPath, pathToFileURL } from 'url'
import wz from '../src/WZip.mjs'
import { isActiveTemp } from '../src/replaceTarget.mjs'
import getNameError from '../src/chkNames.mjs'
import { has7z, makeZip, replaceName, zipEntries, getRejection, errMsg, treeOf, spyFs } from './tools/helpers.mjs'


//壓縮資料夾時收入之範圍(規則帳本R4b、R13、R14、R15): 本次建立之項目、使用中之暫存、讀不到之項目、還原不了之名稱
describe('srcScope', function() {

    let here = path.dirname(fileURLToPath(import.meta.url))
    let fdTmp = path.resolve('./test/_tmp/srcScope')
    let MSG_SRC_STATE = 'can not read the state of fpSrc'
    let MSG_SRC_NAME = 'invalid fpSrc: must not contain a name that can not be restored'

    before(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        fs.mkdirSync(fdTmp, { recursive: true })
    })

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        try {
            fs.rmdirSync('./test/_tmp') //僅於已無其他測試暫存時移除
        }
        catch (err) {}
    })

    //mkSrc, 建立來源資料夾: a.txt與sub/b.txt
    let mkSrc = (fd) => {
        fs.mkdirSync(path.join(fd, 'sub'), { recursive: true })
        fs.writeFileSync(path.join(fd, 'a.txt'), 'a')
        fs.writeFileSync(path.join(fd, 'sub', 'b.txt'), 'b')
        return fd
    }
    let base = ['src/', 'src/a.txt', 'src/sub/', 'src/sub/b.txt']

    //namesOf, 壓縮檔之項目名(獨立於本套件之讀取函數)
    let namesOf = async (fp) => (await zipEntries(fp)).map((v) => v.filename).sort()

    let zips = {
        'mZip.zipFolder': { is7z: false, fun: (s, t) => wz.mZip.zipFolder(s, t) },
        'm7z.zipFolder': { is7z: true, fun: (s, t) => wz.m7z.zipFolder(s, t) },
    }

    for (let [name, z] of Object.entries(zips)) {

        describe(name, function() {

            before(function() {
                if (z.is7z && !has7z()) {
                    this.skip()
                }
            })

            //規格: 任務D/1「目標在來源內而上層資料夾尚不存在時, 本次新建者不收入」; 既有之上層照收
            it('SV01 目標位於來源內而上層尚不存在時, 本次建立之上層不收入壓縮檔', async function() {
                this.timeout(60000)
                let fd = path.join(fdTmp, name, 'sv01')
                let src = mkSrc(path.join(fd, 'src'))
                let tar = path.join(src, 'out', 'nested', 'o.zip')
                await z.fun(src, tar)
                assert.deepEqual(await namesOf(tar), base)

                //既有之上層(含空者)為來源之內容而照收, 其下本次建立者不收
                fs.rmSync(path.join(src, 'out'), { recursive: true })
                fs.mkdirSync(path.join(src, 'out'))
                await z.fun(src, tar)
                assert.deepEqual(await namesOf(tar), [...base, 'src/out/'].sort())
                assert.deepEqual(treeOf(src), ['a.txt', 'out/', 'out/nested/', 'out/nested/o.zip', 'sub/', 'sub/b.txt'])
            })

            //規格: 任務D/2「以暫存資料夾之名稱樣式辨認, 同一行程內兩份套件亦適用」: 另一份為src/之複本, 模組層變數不共用
            it('SV02 不收入同行程另一份套件進行中之暫存', async function() {
                this.timeout(60000)
                let fdCopy = path.join(fdTmp, name, 'copy')
                fs.cpSync(path.join(here, '../src'), fdCopy, { recursive: true })
                let { default: replaceTarget } = await import(pathToFileURL(path.join(fdCopy, 'replaceTarget.mjs')).href)
                let fd = path.join(fdTmp, name, 'sv02')
                let src = mkSrc(path.join(fd, 'src'))
                fs.writeFileSync(path.join(fd, 'other.txt'), 'other')
                let release
                let gate = new Promise((resolve) => {
                    release = resolve
                })
                let fdHeld = ''
                let first = replaceTarget(path.join(src, 'sub', 'theirs'), path.join(fd, 'other.txt'), async (fpOut) => {
                    fdHeld = path.dirname(fpOut)
                    fs.writeFileSync(fpOut, 'partial')
                    await gate
                }, 'file')
                try {
                    assert.ok(fs.existsSync(fdHeld), '前提: 另一份之暫存存在')
                    await z.fun(src, path.join(fd, 'o.zip'))
                    assert.ok(fs.existsSync(fdHeld), '前提: 壓縮期間另一份之暫存仍存在')
                }
                finally {
                    release()
                    await first
                }
                assert.deepEqual(await namesOf(path.join(fd, 'o.zip')), base)
            })

            //規格: README「使用中之暫存不收入; 建立者已結束且久未變動之殘留, 與名稱相似之使用者資料, 照一般內容收入」
            it('SV03 久未變動之殘留暫存與名稱相似者照收, 使用中者不收', async function() {
                this.timeout(60000)
                let fd = path.join(fdTmp, name, 'sv03')
                let src = mkSrc(path.join(fd, 'src'))
                let old = new Date(Date.now() - 3600 * 1000)
                let mk = (n) => {
                    let p = path.join(src, n)
                    fs.mkdirSync(p)
                    fs.writeFileSync(path.join(p, 'k.txt'), 'k')
                    fs.utimesSync(path.join(p, 'k.txt'), old, old)
                    fs.utimesSync(p, old, old)
                }
                let dead = spawnSync(process.execPath, ['--version'], { windowsHide: true }).pid
                mk(`left.wzip-tmp-${dead}-1700000000000-abc123`)
                mk(`mine.wzip-tmp-${process.pid}-1700000000000-abc123`)
                mk(`like.wzip-tmp-${process.pid}-1700000000000-abc123.d`)
                await z.fun(src, path.join(fd, 'o.zip'))
                assert.deepEqual(await namesOf(path.join(fd, 'o.zip')), [
                    ...base,
                    ...[`left.wzip-tmp-${dead}-1700000000000-abc123`, `like.wzip-tmp-${process.pid}-1700000000000-abc123.d`].flatMap((v) => [`src/${v}/`, `src/${v}/k.txt`]),
                ].sort())
            })

            //規格: 使用中之暫存不屬來源之內容, 其內之項目不影響來源之檢查; 名稱同樣式之連結不是暫存, 照連結之規則拒收
            it('SV04 使用中之暫存內含連結時照常壓縮, 名稱同樣式之連結仍拒收', async function() {
                this.timeout(60000)
                let fd = path.join(fdTmp, name, 'sv04')
                let src = mkSrc(path.join(fd, 'src'))
                let temp = `x.wzip-tmp-${process.pid}-1700000000000-abc123`
                fs.mkdirSync(path.join(fd, 'real'))
                fs.mkdirSync(path.join(src, temp))
                fs.symlinkSync(path.join(fd, 'real'), path.join(src, temp, 'link'), 'junction')
                try {
                    await z.fun(src, path.join(fd, 'o.zip'))
                    assert.deepEqual(await namesOf(path.join(fd, 'o.zip')), base)
                    fs.unlinkSync(path.join(src, temp, 'link')) //各平台皆只拆連結(rmdirSync於posix對連結得ENOTDIR)
                    fs.rmdirSync(path.join(src, temp))
                    fs.symlinkSync(path.join(fd, 'real'), path.join(src, temp), 'junction')
                    assert.equal(await getRejection(z.fun(src, path.join(fd, 'p.zip'))), 'invalid fpSrc: must not contain a link to a folder or a broken link')
                }
                finally {
                    for (let p of [path.join(src, temp, 'link'), path.join(src, temp)]) {
                        if (fs.lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink()) {
                            fs.unlinkSync(p)
                        }
                    }
                }
            })

        })

    }

    //規格: 帳本R4b之判準: 名稱合樣式, 且建立者之行程仍在, 或其本身或第一層內容於10分鐘內有變動, 或讀不到
    it('SV05 使用中之暫存之判定', function() {
        let fd = path.join(fdTmp, 'sv05')
        fs.mkdirSync(fd)
        let dead = spawnSync(process.execPath, ['--version'], { windowsHide: true }).pid
        let min = (n) => new Date(Date.now() - n * 60 * 1000)
        //mk, 建立名稱為n之資料夾(內含一檔), 資料夾與檔案之變動時間為幾分鐘前
        let mk = (n, minFd, minFp) => {
            let p = path.join(fd, n)
            fs.mkdirSync(p)
            fs.writeFileSync(path.join(p, 'k.txt'), 'k')
            fs.utimesSync(path.join(p, 'k.txt'), min(minFp), min(minFp))
            fs.utimesSync(p, min(minFd), min(minFd))
            return p
        }
        assert.equal(isActiveTemp(mk(`a.wzip-tmp-${process.pid}-1700000000000-abc123`, 60, 60)), true, '行程仍在')
        assert.equal(isActiveTemp(mk(`a.wzip-tmp-${dead}-1700000000000-abc123`, 60, 60)), false, '行程已結束且久未變動')
        assert.equal(isActiveTemp(mk(`b.wzip-tmp-${dead}-1700000000000-abc123`, 9, 60)), true, '資料夾近期有變動')
        assert.equal(isActiveTemp(mk(`c.wzip-tmp-${dead}-1700000000000-abc123`, 60, 9)), true, '內容近期有變動')
        assert.equal(isActiveTemp(mk(`d.wzip-tmp-${dead}-1700000000000-abc123`, 11, 11)), false, '逾10分鐘')
        assert.equal(isActiveTemp(mk(`e.wzip-tmp-${dead}-1700000000000-`, 1, 1)), true, '隨機碼為空')
        assert.equal(isActiveTemp(path.join(fd, `gone.wzip-tmp-${dead}-1700000000000-abc123`)), true, '取不到')

        //恰10分鐘者不算近期, 差1毫秒者算: 固定現在時刻為整秒, 使寫入與讀回之變動時間無換算誤差
        let now0 = Date.now
        let t = Math.floor(now0() / 1000) * 1000
        for (let [name, gap, exp] of [['h', 10 * 60 * 1000, false], ['i', 10 * 60 * 1000 - 1, true]]) {
            let p = mk(`${name}.wzip-tmp-${dead}-1700000000000-abc123`, 60, 60)
            fs.utimesSync(p, new Date(t - gap), new Date(t - gap))
            Date.now = () => t
            try {
                assert.equal(isActiveTemp(p), exp, `${gap}毫秒前有變動`)
            }
            finally {
                Date.now = now0
            }
        }

        for (let n of [`f.wzip-tmp-${process.pid}-170000000000-abc123`, `f.wzip-tmp-${process.pid}-1700000000000-abc1234`, `f.wzip-tmp-${process.pid}-1700000000000-ABC123`, `f.wzip-tmp-${process.pid}-1700000000000-abc123.txt`, `f.wzip-old-${process.pid}-1700000000000-abc123`, `f-wzip-tmp-${process.pid}-1700000000000-abc123`]) {
            assert.equal(isActiveTemp(mk(n, 0, 0)), false, n)
        }
    })

    //規格: 任務E/3「列舉後讀不到之項目以既有之固定訊息回報, 不拋內部錯誤」; 既有目標不變且無暫存
    it('SV06 列舉後開不了或讀不到之來源檔案, reject固定訊息並帶錯誤碼, 不含路徑', async function() {
        let fd = path.join(fdTmp, 'sv06')
        let src = mkSrc(path.join(fd, 'src'))
        let tar = path.join(fd, 'o.zip')
        fs.writeFileSync(tar, 'existing')
        let fp = path.join(src, 'sub', 'b.txt')
        let isIt = (p) => path.resolve(p) === fp
        for (let [id, opt, code] of [
            ['已不存在', { openError: (p) => isIt(p) ? Object.assign(new Error(`ENOENT: no such file or directory, open '${fp}'`), { code: 'ENOENT', path: fp }) : null }, 'ENOENT'],
            ['讀取失敗', { readError: (p) => isIt(p) ? Object.assign(new Error('EIO: i/o error, read'), { code: 'EIO' }) : null }, 'EIO'],
        ]) {
            for (let [name, fun] of Object.entries({ zipFolder: () => wz.mZip.zipFolder(src, tar), zipFile: () => wz.mZip.zipFile(fp, tar) })) {
                let st = await spyFs(fun, opt)
                assert.ok(st.error instanceof Error, `${id} ${name}`)
                assert.deepEqual([st.error.message, st.error.code, st.error.path], [MSG_SRC_STATE, code, undefined], `${id} ${name}`)
                assert.equal(st.closed, st.opened, `${id} ${name}: 檔案代號皆關閉`)
                assert.equal(fs.readFileSync(tar, 'utf8'), 'existing', `${id} ${name}`)
                assert.deepEqual(fs.readdirSync(fd).sort(), ['o.zip', 'src'], `${id} ${name}`)
            }
        }
    })

    //規格: 同上之同形站點: 解壓與讀取端讀不到壓縮檔者, 錯誤不帶完整路徑
    it('SV07 解壓與讀取端讀不到壓縮檔時reject固定訊息並帶錯誤碼, 不含路徑', async function() {
        let fd = path.join(fdTmp, 'sv07')
        fs.mkdirSync(fd)
        let fp = path.join(fd, 'in.zip')
        fs.writeFileSync(fp, await makeZip([['a.txt', 'a']]))
        let mkErr = () => Object.assign(new Error(`EBUSY: resource busy or locked, open '${fp}'`), { code: 'EBUSY', path: fp })
        let read0 = fs.readFileSync
        let err
        fs.readFileSync = (p, ...a) => {
            if (path.resolve(String(p)) === fp) {
                throw mkErr()
            }
            return read0(p, ...a)
        }
        try {
            err = await getRejection(wz.mZip.unzip(fp, path.join(fd, 'out')))
        }
        finally {
            fs.readFileSync = read0
        }
        assert.deepEqual([errMsg(err), err.code], [MSG_SRC_STATE, 'EBUSY'])
        for (let fun of [() => wz.mZip.listEntries(fp), () => wz.mZip.readEntry(fp, 'a.txt')]) {
            let st = await spyFs(fun, { openError: mkErr })
            assert.deepEqual([errMsg(st.error), st.error.code], [MSG_SRC_STATE, 'EBUSY'])
        }
        assert.deepEqual(fs.readdirSync(fd), ['in.zip'])
    })

    //規格: 任務D/6、E/1「壓縮時檢查正規化後之名稱: 與其他項目(含資料夾)落在同一位置者、結尾為反斜線者, 皆以固定訊息拒絕」; 讀取端會整檔拒收之名稱亦同
    it('SV08 還原不了之名稱與位置相同之項目之判定', function() {
        //以'/'結尾者為資料夾
        let run = (names) => {
            try {
                return getNameError(names.map((v) => ({ name: v.replace(/\/$/, ''), isFolder: v.endsWith('/') })))
            }
            catch (err) {
                assert.ok(err instanceof Error)
                return err.message
            }
        }
        for (let names of [
            [],
            ['s/', 's/a.txt', 's/d/', 's/d/a.txt'],
            ['s/', 's/a\\b', 's/a/'],
            ['s/', 's/d\\e/', 's/d\\e/f.txt'],
            ['s/', 's/A', 's/a'],
            ['s/', 's/a..b', 's/..a', 's/c:x'],
            ['s/', 's/\\a'],
            ['a.txt'],
        ]) {
            assert.equal(run(names), '', JSON.stringify(names))
        }
        for (let names of [
            ['s/', 's/foo\\'],
            ['s/', 's/foo\\/', 's/foo\\/a.txt'],
            ['s\\/'],
            ['foo\\'],
            ['\\'],
            ['\\foo'],
            ['s/', 's/a\\..\\b'],
            ['..\\b'],
            ['s/', 's/a\\..'],
            ['c:x'],
            ['Z:\\x'],
            ['.\\.'],
            ['.\\./', '.\\./a.txt'],
        ]) {
            assert.equal(run(names), MSG_SRC_NAME, JSON.stringify(names))
        }
        for (let names of [
            ['s/', 's/a/', 's/a/b', 's/a\\b'],
            ['s/', 's/a\\b/', 's/a/', 's/a/b'],
            ['s/', 's/a\\b/', 's/a/', 's/a/b/'],
            ['s/', 's/a', 's/a\\b'],
            ['s/', 's/a\\b', 's/a'],
            ['s/', 's/a\\b\\c', 's/a\\b'],
            ['s/', 's/\\a', 's/a'],
            ['s/', 's/.\\a', 's/a'],
            ['s/', 's/.\\.'],
            ['a', 'a\\b'],
            ['a\\b', 'a'],
        ]) {
            assert.equal(run(names), 'File already exists', JSON.stringify(names))
        }
    })

    //規格: 同上, 於寫出前拒絕; 以posixProbe模擬'\'為檔名字元之平台('~bs~'代表'\')
    it('SV09 zipFolder與zipFile於寫出前拒絕還原不了之名稱', async function() {
        this.timeout(60000)
        let bs = replaceName(await makeZip([['p@q.txt', 'x']], { level: 0 }), 'p@q.txt', 'p\\q.txt')
        let probe = (id, names, singles = []) => {
            let fd = path.join(fdTmp, 'sv09', id)
            fs.mkdirSync(path.join(fd, 'src'), { recursive: true })
            for (let n of names) {
                fs.mkdirSync(path.join(fd, 'src', path.dirname(n)), { recursive: true })
                fs.writeFileSync(path.join(fd, 'src', n), n)
            }
            for (let n of singles) {
                fs.mkdirSync(path.join(fd, 'single'), { recursive: true })
                fs.writeFileSync(path.join(fd, 'single', n), n)
            }
            fs.writeFileSync(path.join(fd, 'bs.zip'), bs)
            let out = execFileSync(process.execPath, [path.join(here, 'tools', 'posixProbe.mjs'), fd], { encoding: 'utf8', timeout: 25000, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] })
            let r = JSON.parse(out.trim().split('\n').pop())
            return { ...r, left: fs.readdirSync(fd).filter((v) => v.includes('.wzip-') || v === 'posix.zip') }
        }
        let ok = probe('ok', ['a~bs~b.txt', 'a/c.txt'], ['a~bs~b.txt'])
        assert.deepEqual([ok.zipError, ok.zipStreams, ok.zipNames, ok.singles], ['', 1, ['src/', 'src/a/', 'src/a/c.txt', 'src/a\\b.txt'], { 'a~bs~b.txt': '' }])
        let tail = probe('tail', ['a.txt', 'foo~bs~'], ['foo~bs~', '~bs~foo'])
        assert.deepEqual([tail.zipError, tail.zipStreams, tail.left, tail.singles], [MSG_SRC_NAME, 0, [], { 'foo~bs~': MSG_SRC_NAME, '~bs~foo': MSG_SRC_NAME }])
        let same = probe('same', ['a~bs~b', 'a/b/c.txt'])
        assert.deepEqual([same.zipError, same.zipStreams, same.left], ['File already exists', 0, []])
    })

    //規格: 任務D/1「先列舉來源再建立上層」: 來源只於寫出前列舉一次, 寫入串流開啟後不再列舉
    it('SV10 mZip.zipFolder之來源於寫出前列舉, 寫出中不再列舉', async function() {
        let fd = path.join(fdTmp, 'sv10')
        let src = mkSrc(path.join(fd, 'src'))
        let readdir0 = fs.readdirSync
        let write0 = fs.createWriteStream
        let evs = []
        fs.readdirSync = (p, ...a) => {
            if (path.resolve(String(p)) === src) {
                evs.push('list')
            }
            return readdir0(p, ...a)
        }
        fs.createWriteStream = (...a) => {
            evs.push('write')
            return write0(...a)
        }
        try {
            await wz.mZip.zipFolder(src, path.join(fd, 'o.zip'))
        }
        finally {
            fs.readdirSync = readdir0
            fs.createWriteStream = write0
        }
        assert.deepEqual(evs, ['list', 'write'])
    })

})
