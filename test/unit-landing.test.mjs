import fs from 'fs'
import path from 'path'
import cp from 'child_process'
import assert from 'assert/strict'
import wz from '../src/WZip.mjs'
import replaceTarget, { getTargetError, isRoot } from '../src/replaceTarget.mjs'
import { has7z, run7z, makeZip, getRejection, errMsg, treeOf, spyFs } from './tools/helpers.mjs'


//目標之名稱、實際落點、根目錄之判定與失敗時之清理(規則帳本R5、R10、R12)
describe('landing', function() {

    let fdTmp = path.resolve('./test/_tmp/landing')
    let fpSrc = path.join(fdTmp, 'src', 'a.txt')
    let fdSrc = path.join(fdTmp, 'src')
    let isWin = process.platform === 'win32'
    let MSG_REPLACE = 'failed to replace fpTar'

    before(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        fs.mkdirSync(fdSrc, { recursive: true })
        fs.writeFileSync(fpSrc, 'a')
    })

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        try {
            fs.rmdirSync('./test/_tmp') //僅於已無其他測試暫存時移除
        }
        catch (err) {}
    })

    let zips = {
        'm7z.zipFile': (t) => wz.m7z.zipFile(fpSrc, t),
        'm7z.zipFolder': (t) => wz.m7z.zipFolder(fdSrc, t),
    }

    for (let [name, fun] of Object.entries(zips)) {

        //規格: 任務裁定三「成功結果增加fpTar, 值為實際產出之檔案之絕對路徑; state、msg7z不變」: 沒有副檔名、句點結尾、空白結尾、一般檔名、相對路徑、經連結
        it(`LD01 ${name}之結果含實際產出之檔案之絕對路徑`, async function() {
            if (!has7z()) {
                this.skip()
            }
            this.timeout(120000)
            let fd = path.join(fdTmp, 'ld01', name)
            fs.mkdirSync(path.join(fd, 'real'), { recursive: true })
            fs.symlinkSync(path.join(fd, 'real'), path.join(fd, 'link'), 'junction')
            let rel = path.relative(process.cwd(), fd)
            try {
                for (let [tar, exp] of [
                    [path.join(fd, 'd1', '20200104.7z'), path.join(fd, 'd1', '20200104.7z')],
                    [path.join(fd, 'd2', '20200104'), path.join(fd, 'd2', '20200104.7z')],
                    [path.join(fd, 'd3', '20200104.'), path.join(fd, 'd3', '20200104')],
                    [path.join(fd, 'd4', 'x.7z.'), path.join(fd, 'd4', 'x.7z')],
                    [path.join(fd, 'd5', '20200104.7z '), path.join(fd, 'd5', '20200104.7z')],
                    [path.join(fd, 'd6', 'x.7z . '), path.join(fd, 'd6', 'x.7z')],
                    [path.join(fd, 'd7', 'x. '), path.join(fd, 'd7', 'x')],
                    [path.join(fd, 'd8', 'x '), path.join(fd, 'd8', 'x .7z')],
                    [path.join(rel, 'd9', 'x.zip'), path.join(fd, 'd9', 'x.zip')],
                    [`./${rel}/d10/x`, path.join(fd, 'd10', 'x.7z')],
                    [path.join(fd, 'link', 'd11', 'x'), path.join(fd, 'link', 'd11', 'x.7z')],
                ]) {
                    for (let nth of [1, 2]) { //第2次為取代既有目標
                        let r = await fun(tar)
                        assert.deepEqual(Object.keys(r), ['state', 'msg7z', 'fpTar'], tar)
                        assert.deepEqual([r.state, r.fpTar], [`finish: ${tar}`, exp], `${tar} ${nth}`)
                        assert.deepEqual(fs.readdirSync(path.dirname(exp)), [path.basename(exp)], `${tar} ${nth}`)
                        assert.equal(run7z(['t', r.fpTar]).code, 0, tar)
                    }
                }
            }
            finally {
                fs.unlinkSync(path.join(fd, 'link')) //各平台皆只拆連結
            }
        })

        //規格: 7z補名前後之兩個名稱皆須通過檢查, 於產出前拒絕
        it(`LD02 ${name}之目標本身或補名後之落點不可取代時, 於產出前reject`, async function() {
            if (!has7z()) {
                this.skip()
            }
            this.timeout(60000)
            let fd = path.join(fdTmp, 'ld02', name)
            fs.mkdirSync(path.join(fd, 'x1'), { recursive: true })
            fs.mkdirSync(path.join(fd, 'x2.7z'))
            fs.mkdirSync(path.join(fd, 'x3'))
            let mkdir0 = fs.mkdirSync
            let made = []
            fs.mkdirSync = (p, ...a) => {
                made.push(p)
                return mkdir0(p, ...a)
            }
            try {
                for (let n of ['x1', 'x2', ...(isWin ? ['x3.', 'x3. '] : [])]) {
                    assert.equal(await getRejection(fun(path.join(fd, n))), 'invalid fpTar: must be a file or not exist', n)
                }
            }
            finally {
                fs.mkdirSync = mkdir0
            }
            assert.deepEqual(made, [])
            assert.deepEqual(fs.readdirSync(fd).sort(), ['x1', 'x2.7z', 'x3'])
        })

    }

    //規格: 排程第1640項「末段名稱於產出前拒收」: 不呼叫產出函數, 不建立上層資料夾與暫存
    it('LD03 目標為Windows其他程式開不了之名稱時於產出前reject固定訊息', async function() {
        if (!isWin) {
            this.skip()
        }
        this.timeout(60000)
        let fd = path.join(fdTmp, 'ld03')
        fs.mkdirSync(fd)
        for (let n of ['new/o.', 'new/o ', 'new/NUL', 'new/con', 'new./o.zip', 'new /o.zip']) {
            for (let kind of ['file', 'folder']) {
                let called = 0
                let err = await getRejection(replaceTarget(`${fd}/${n}`, fpSrc, () => {
                    called++
                }, kind))
                assert.ok(err instanceof Error, n)
                assert.deepEqual([err.message, err.code, called], [MSG_REPLACE, undefined, 0], `${n} ${kind}`)
                assert.deepEqual(fs.readdirSync(`\\\\?\\${fd}`), [], `${n} ${kind}`)
            }
        }
        for (let n of ['new/NUL.', 'new/CON. ', 'new/...', 'new./o.7z']) { //m7z之壓縮以去除尾端後之名稱判定
            let err = await getRejection(wz.m7z.zipFile(fpSrc, `${fd}/${n}`))
            assert.deepEqual([errMsg(err), fs.readdirSync(`\\\\?\\${fd}`)], [MSG_REPLACE, []], n)
        }
    })

    //規格: 同LD03, 由六個對外函數驗: 目標末段為Windows不保留之名稱(結尾為點或空白、保留裝置名)者於產出任何檔案之前拒收, 不啟動7z、不建立資料夾、不寫檔; m7z之壓縮以補名後之實際落點判定
    it('LD13 目標末段為Windows不保留之名稱時, 六個函數皆於產出任何檔案之前reject固定訊息', async function() {
        if (!isWin) {
            this.skip()
        }
        this.timeout(60000)
        let fd = path.join(fdTmp, 'ld13')
        let fpZip = path.join(fdTmp, 'ld13-in.zip')
        fs.mkdirSync(fd)
        await wz.mZip.zipFile(fpSrc, fpZip)
        let all = ['o.', 'o ', 'o.zip.', 'o.zip ', 'nul', 'CON', 'com1', 'LPT9 ', 'aux.', '...']
        let by7z = ['nul.', 'CON. ', 'com1.', '...'] //去除尾端之點與空白後仍為保留裝置名, 或無名稱可用
        let rows = [
            ['mZip.zipFile', (t) => wz.mZip.zipFile(fpSrc, t), all],
            ['mZip.zipFolder', (t) => wz.mZip.zipFolder(fdSrc, t), all],
            ['mZip.unzip', (t) => wz.mZip.unzip(fpZip, t), all],
            ['m7z.zipFile', (t) => wz.m7z.zipFile(fpSrc, t), by7z],
            ['m7z.zipFolder', (t) => wz.m7z.zipFolder(fdSrc, t), by7z],
            ['m7z.unzip', (t) => wz.m7z.unzip(fpZip, t), all],
        ]
        let hits = []
        let bak = { spawn: cp.spawn }
        let keys = ['mkdirSync', 'mkdtempSync', 'writeFileSync', 'openSync', 'createWriteStream', 'renameSync', 'copyFileSync']
        let bakFs = Object.fromEntries(keys.map((k) => [k, fs[k]]))
        let isRead = (k, a) => k === 'openSync' && (a[1] === undefined || a[1] === 'r')
        for (let k of keys) {
            fs[k] = (...a) => {
                if (!isRead(k, a)) {
                    hits.push(k)
                }
                return bakFs[k].apply(fs, a)
            }
        }
        cp.spawn = (...a) => {
            hits.push('spawn')
            return bak.spawn.apply(cp, a)
        }
        let got = []
        try {
            for (let [name, fun, ns] of rows) {
                for (let n of ns) {
                    for (let t of [`${fd}/${n}`, `${fd}/new/${n}`]) {
                        let err = await getRejection(fun(t))
                        got.push([name, t, errMsg(err), hits.splice(0)])
                    }
                }
            }

            //對照: 同一組替身下, 可用之名稱確有寫出
            await wz.mZip.zipFile(fpSrc, `${fd}/ok/o.zip`)
            assert.ok(hits.length > 0)
        }
        finally {
            Object.assign(fs, bakFs)
            cp.spawn = bak.spawn
        }
        for (let [name, t, msg, hs] of got) {
            assert.deepEqual([msg, hs], [MSG_REPLACE, []], `${name} ${t}`)
        }
        assert.equal(got.length, 96)
        assert.deepEqual(treeOf(fd), ['ok/', 'ok/o.zip'])
    })

    //規格: 帳本R15「單段過長者於入口即拒」; m7z以補名後之實際落點判定
    it('LD11 目標檔名補.7z後逾255個字元者於產出前reject, 不建立上層資料夾', async function() {
        if (!isWin) {
            this.skip()
        }
        let fd = path.join(fdTmp, 'ld11')
        fs.mkdirSync(fd)
        for (let n of [253, 255]) {
            for (let fun of Object.values(zips)) {
                let err = await getRejection(fun(path.join(fd, 'new', 'x'.repeat(n))))
                assert.deepEqual([errMsg(err), err.code, fs.readdirSync(fd)], ['can not read the state of fpTar', 'ENAMETOOLONG', []], `${n}`)
            }
        }
    })

    //規格: 任務D/1「失敗時移除本次新建而仍為空之上層資料夾」, 六個函數; 既有之上層不移除
    it('LD04 失敗時移除本次建立之上層資料夾, 保留既有之上層', async function() {
        this.timeout(60000)
        let fd = path.join(fdTmp, 'ld04')
        fs.mkdirSync(path.join(fd, 'keep'), { recursive: true })
        let fpBad = path.join(fdTmp, 'ld04-bad.zip')
        fs.writeFileSync(fpBad, 'not an archive')
        let openError = () => new Error('mock open failure')
        let funs = {
            'mZip.zipFile': async (t) => (await spyFs(() => wz.mZip.zipFile(fpSrc, t), { openError })).error,
            'mZip.zipFolder': async (t) => (await spyFs(() => wz.mZip.zipFolder(fdSrc, t), { openError })).error,
            'mZip.unzip': (t) => getRejection(wz.mZip.unzip(fpBad, t)),
            'm7z.zipFile': (t) => getRejection(wz.m7z.zipFile(fpSrc, t)),
            'm7z.zipFolder': (t) => getRejection(wz.m7z.zipFolder(fdSrc, t)),
            'm7z.unzip': (t) => getRejection(wz.m7z.unzip(fpBad, t)),
        }
        assert.ok(wz.m7z.setProg(fpBad).success) //不是執行檔, 啟動即失敗
        try {
            for (let [name, fun] of Object.entries(funs)) {
                assert.ok(await fun(path.join(fd, 'keep', 'n1', 'n2', 'o.zip')), name)
                assert.deepEqual(treeOf(fd), ['keep/'], name)
            }
        }
        finally {
            wz.m7z.setProg()
        }
    })

    //規格: 同上「仍為空」: 期間他呼叫已於其內產出者保留
    it('LD05 本次建立之上層資料夾內已有他項者, 失敗時保留', async function() {
        let fd = path.join(fdTmp, 'ld05')
        fs.mkdirSync(fd)
        let err = await getRejection(replaceTarget(path.join(fd, 'n1', 'n2', 'o.zip'), fpSrc, async (fpOut, fdNew) => {
            assert.equal(fdNew, path.join(fd, 'n1'))
            await replaceTarget(path.join(fd, 'n1', 'p.zip'), fpSrc, (fpOut2, fdNew2) => {
                assert.equal(fdNew2, '')
                fs.writeFileSync(fpOut2, 'theirs')
            }, 'file')
            return Promise.reject('mine failed')
        }, 'file'))
        assert.equal(err, 'mine failed')
        assert.deepEqual(treeOf(fd), ['n1/', 'n1/p.zip'])
    })

    //規格: 同上; 上層資料夾只建立了一部分即失敗者, 已建立者亦移除
    it('LD06 建立上層資料夾或暫存失敗時reject固定訊息並帶錯誤碼, 不含路徑, 已建立者移除', async function() {
        let fd = path.join(fdTmp, 'ld06')
        fs.mkdirSync(fd)
        let mkdir0 = fs.mkdirSync
        for (let [id, isIt] of [['上層', (p) => p.endsWith('n2')], ['暫存', (p) => p.includes('.wzip-tmp-')]]) {
            let called = 0
            let err
            fs.mkdirSync = (p, ...a) => {
                if (isIt(String(p))) {
                    mkdir0(path.join(fd, 'n1'), { recursive: true })
                    throw Object.assign(new Error(`EACCES: permission denied, mkdir '${p}'`), { code: 'EACCES', path: String(p) })
                }
                return mkdir0(p, ...a)
            }
            try {
                err = await getRejection(replaceTarget(path.join(fd, 'n1', 'n2', 'o.zip'), fpSrc, () => {
                    called++
                }, 'file'))
            }
            finally {
                fs.mkdirSync = mkdir0
            }
            assert.deepEqual([err.message, err.code, err.path, err.leftovers, called], [MSG_REPLACE, 'EACCES', undefined, undefined, 0], id)
            assert.deepEqual(fs.readdirSync(fd), [], id)
        }
    })

    //規格: 主控規則P42「檔案系統之錯誤不以含完整路徑之原訊息外拋」; JSDoc「建立資料夾、寫出等檔案操作失敗時訊息亦同(failed to replace fpTar), 錯誤碼帶於code」; 非檔案系統之錯誤與固定字串照原值
    it('LD07 產出期間之檔案系統錯誤改為固定訊息, 其餘照原值', async function() {
        let tar = path.join(fdTmp, 'ld07.zip')
        let run = (err) => getRejection(replaceTarget(tar, fpSrc, () => Promise.reject(err), 'file'))
        for (let [id, msg, info] of [
            ['帶路徑', `ENOSPC: no space left on device, open '${tar}'`, { code: 'ENOSPC', path: tar }],
            ['寫入檔案代號者不帶路徑', 'ENOSPC: no space left on device, write', { code: 'ENOSPC', syscall: 'write' }],
        ]) {
            let e1 = await run(Object.assign(new Error(msg), info))
            assert.ok(e1 instanceof Error, id)
            assert.deepEqual([e1.message, e1.code, e1.path, e1.syscall], [MSG_REPLACE, 'ENOSPC', undefined, undefined], id)
        }
        let e2 = Object.assign(new Error('Invalid CRC32'), { code: 'E_OTHER' })
        assert.ok(await run(e2) === e2)
        assert.equal(await run('text'), 'text')
        for (let v of [undefined, null, 0]) {
            assert.equal(await replaceTarget(tar, fpSrc, () => Promise.reject(v), 'file').then(() => 'resolved', (err) => err), v)
        }
    })

    //規格: 同上(任務ZNd4「寫出途中磁碟滿之訊息改為JSDoc所載之固定訊息, 錯誤碼設於code」); 以替身使寫入失敗, 三個寫出入口皆驗
    it('LD12 寫出途中磁碟滿時reject固定訊息並帶錯誤碼, 既有目標不變且無殘留', async function() {
        let fd = path.join(fdTmp, 'ld12')
        fs.mkdirSync(path.join(fd, 'out'), { recursive: true })
        fs.writeFileSync(path.join(fd, 'out', 'old.txt'), 'old')
        fs.writeFileSync(path.join(fd, 'o.zip'), 'old')
        fs.writeFileSync(path.join(fd, 'in.zip'), await makeZip([['a.txt', 'a']]))
        let full = () => Object.assign(new Error('ENOSPC: no space left on device, write'), { errno: -4055, code: 'ENOSPC', syscall: 'write' })
        let create0 = fs.createWriteStream
        let write0 = fs.writeFileSync
        let hits = 0
        let errs = []
        fs.createWriteStream = (...a) => {
            let s = create0.apply(fs, a)
            s._write = (chunk, encoding, cb) => {
                hits++
                cb(full())
            }
            s._writev = (chunks, cb) => {
                hits++
                cb(full())
            }
            return s
        }
        fs.writeFileSync = () => {
            hits++
            throw full()
        }
        try {
            errs.push(await getRejection(wz.mZip.zipFile(fpSrc, path.join(fd, 'o.zip'))))
            errs.push(await getRejection(wz.mZip.zipFolder(fdSrc, path.join(fd, 'o.zip'))))
            errs.push(await getRejection(wz.mZip.unzip(path.join(fd, 'in.zip'), path.join(fd, 'out'))))
        }
        finally {
            fs.createWriteStream = create0
            fs.writeFileSync = write0
        }
        assert.equal(hits, 3)
        assert.deepEqual(errs.map((err) => [err.message, err.code, err.leftovers]), errs.map(() => [MSG_REPLACE, 'ENOSPC', undefined]))
        assert.deepEqual(treeOf(fd), ['in.zip', 'o.zip', 'out/', 'out/old.txt'])
        assert.equal(fs.readFileSync(path.join(fd, 'o.zip'), 'utf8'), 'old')
    })

    //規格: 任務W2「磁碟根與分享根之各種寫法皆認得」; 只判定字面, 不存取檔案系統
    it('LD08 根目錄之各種寫法', function() {
        let [yes, no] = isWin
            ? [
                ['C:\\', 'c:\\', 'Q:\\', 'C:\\a\\..', 'C:\\.', '\\', '/', '\\\\?\\C:\\', '\\\\.\\C:\\', '\\\\srv\\share', '\\\\srv\\share\\', '//srv/share', '\\\\srv\\share\\a\\..', '\\\\?\\UNC\\srv\\share', '\\\\?\\UNC\\srv\\share\\', '\\\\?\\unc\\srv\\share', '\\\\.\\UNC\\srv\\share'],
                ['C:\\a', 'C:/a/', '\\\\?\\C:\\a', '\\\\srv\\share\\a', '\\\\?\\UNC\\srv\\share\\a', '\\\\.\\UNC\\srv\\share\\a', '.', 'a', 'C:\\UNC\\srv\\share', 'C:\\x\\UNC\\srv\\share'],
            ]
            : [['/', '//', '/a/..'], ['/a', '/\\', '.']]
        for (let p of yes) {
            assert.equal(isRoot(path.resolve(p)), true, p)
        }
        for (let p of no) {
            assert.equal(isRoot(path.resolve(p)), false, p)
        }
    })

    //規格: 同上; 以替身使該類路徑不真的存取網路與根目錄, 並記錄寫入類函數: 目標為分享根(直接給定, 或經連結指到)時reject而不寫入
    it('LD09 目標為分享之根, 或經連結指到分享之根時reject, 不建立、改名或刪除任何項目', async function() {
        if (!isWin) {
            this.skip()
        }
        let share = '\\\\?\\UNC\\srv\\share'
        let link = path.join(fdTmp, 'toShare')
        let isShare = (p) => String(p).toLowerCase().startsWith('\\\\')
        let real0 = fs.realpathSync.native
        let olds = {}
        let writes = []
        for (let k of ['lstatSync', 'statSync', 'readdirSync']) {
            olds[k] = fs[k]
            fs[k] = (p, ...a) => {
                if (isShare(p)) {
                    if (a[0]?.throwIfNoEntry === false) {
                        return undefined
                    }
                    throw Object.assign(new Error('stub'), { code: 'ENOENT' })
                }
                return olds[k](p, ...a)
            }
        }
        for (let k of ['mkdirSync', 'renameSync', 'rmSync', 'rmdirSync', 'unlinkSync', 'writeFileSync', 'linkSync']) {
            olds[k] = fs[k]
            fs[k] = (...a) => {
                writes.push([k, String(a[0])])
            }
        }
        fs.realpathSync.native = (p, ...a) => {
            if (path.resolve(String(p)) === link) {
                return share
            }
            return isShare(p) ? String(p) : real0(p, ...a)
        }
        let got = []
        try {
            for (let t of [share, `${share}\\`, '\\\\srv\\share', link]) {
                got.push(getTargetError(t, fpSrc))
                got.push(await replaceTarget(t, fpSrc, () => writes.push(['fun', t]), 'folder').then(() => 'resolved', (err) => err))
            }
        }
        finally {
            Object.assign(fs, olds)
            fs.realpathSync.native = real0
        }
        assert.deepEqual(got, Array(8).fill('unsafe fpTar'))
        assert.deepEqual(writes, [])
    })

    //規格: README「mZip不補副檔名」; 結果字串之形狀不變
    it('LD10 mZip壓縮之目標即為輸入之位置, 結果為字串', async function() {
        let tar = path.join(fdTmp, 'ld10', 'noext')
        assert.equal(await wz.mZip.zipFile(fpSrc, tar), `done: ${tar}`)
        assert.equal(await wz.mZip.zipFolder(fdSrc, tar), `done: ${tar}`)
        assert.deepEqual(fs.readdirSync(path.dirname(tar)), ['noext'])
    })

})
