import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { execFileSync } from 'child_process'
import wz from '../src/WZip.mjs'
import { has7z, getRejection, zipEntries } from './tools/helpers.mjs'


//規格來源: 主控派工zp1324缺陷Zd4(目標短暫被占用時改名一次即失敗, 且還原再失敗時覆蓋原錯誤)與替換N1(改名經wsemi之fsRenameFileSafe、fsRenameFolderSafe, 占用類錯誤有上限重試, reject固定訊息'failed to replace fpTar'且code為原生錯誤碼)
//占用以真實持檔造成: 共用持檔為fs.openSync(fp, 'r')(libuv以FILE_SHARE_DELETE開啟, 覆蓋改名回EPERM而移開可成功); 獨占持檔為libuv之UV_FS_O_EXLOCK旗標(0x10000000, 不共用刪除, 移開回EBUSY、覆蓋改名回EPERM), 僅Windows有此語意
describe('busyTarget', function() {

    let fdTmp = './test/_tmp/busyTarget'
    let fpSrc = `${fdTmp}/a.txt`
    let fdSrc = `${fdTmp}/srcTree`
    let MSG = 'failed to replace fpTar'
    let UV_FS_O_EXLOCK = 0x10000000

    //listWzip, 列出資料夾內暫存或備份(名稱含.wzip-)之項目
    let listWzip = (fd) => fs.readdirSync(fd).filter((v) => v.includes('.wzip-'))

    let mkCase = (name) => {
        let fd = `${fdTmp}/${name}`
        fs.mkdirSync(fd, { recursive: true })
        let fp = `${fd}/out.zip`
        fs.writeFileSync(fp, 'existing')
        return { fd, fp }
    }

    let openExclusive = (fp) => fs.openSync(fp, fs.constants.O_RDONLY | UV_FS_O_EXLOCK)

    before(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        fs.mkdirSync(`${fdSrc}/sub`, { recursive: true })
        fs.writeFileSync(fpSrc, 'busy-target-content')
        fs.writeFileSync(`${fdSrc}/sub/b.txt`, 'b')
    })

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        try {
            fs.rmdirSync('./test/_tmp') //僅於已無其他測試暫存時移除
        }
        catch (err) {}
    })

    let zipNames = async (fp) => (await zipEntries(fp)).map((v) => v.filename)

    describe('占用(Windows)', function() {

        before(function() {
            if (process.platform !== 'win32') {
                this.skip() //占用之錯誤碼為Windows語意
            }
        })

        it('B01 目標被共用持檔(可刪除)時zipFile仍成功取代且無殘留', async function() {
            let c = mkCase('b01')
            let fd = fs.openSync(c.fp, 'r')
            try {
                assert.ok(String(await wz.mZip.zipFile(fpSrc, c.fp)).startsWith('done: '))
            }
            finally {
                fs.closeSync(fd)
            }
            assert.strict.deepEqual(await zipNames(c.fp), ['a.txt'])
            assert.strict.deepEqual(listWzip(c.fd), [])
        })

        //持檔於產物改名之首次失敗後才關閉: 以renameSync替身於第一次占用類失敗時關檔, 之後之重試應成功(舊碼改名一次即失敗而不重試)
        it('B02 短暫獨占占用: 首次改名失敗後釋放, 有上限重試後成功', async function() {
            let c = mkCase('b02')
            let fd = openExclusive(c.fp)
            let closed = false
            let codes = []
            let calls = [] //各次改名之[來源, 目的]
            let rename0 = fs.renameSync
            fs.renameSync = (a, b) => {
                calls.push([String(a), String(b)])
                try {
                    return rename0(a, b)
                }
                catch (err) {
                    codes.push(err.code)
                    if (!closed) {
                        closed = true
                        fs.closeSync(fd)
                    }
                    throw err
                }
            }
            try {
                assert.ok(String(await wz.mZip.zipFile(fpSrc, c.fp)).startsWith('done: '))
            }
            finally {
                fs.renameSync = rename0
                if (!closed) {
                    fs.closeSync(fd)
                }
            }
            assert.ok(codes.length >= 1, 'target was not busy')
            assert.ok(codes.every((v) => ['EPERM', 'EBUSY', 'EACCES'].includes(v)), codes.join())
            //首次失敗之同一步驟(同來源與目的)重試成功, 未走移開再就位之備援
            assert.strict.deepEqual(calls[1], calls[0])
            assert.strict.deepEqual(calls.length, 2)
            assert.strict.deepEqual(await zipNames(c.fp), ['a.txt'])
            assert.strict.deepEqual(listWzip(c.fd), [])
        })

        for (let [label, is7z, fun] of [
            ['mZip.zipFile', false, (t) => wz.mZip.zipFile(fpSrc, t)],
            ['mZip.zipFolder', false, (t) => wz.mZip.zipFolder(fdSrc, t)],
            ['m7z.zipFile', true, (t) => wz.m7z.zipFile(fpSrc, t)],
            ['m7z.zipFolder', true, (t) => wz.m7z.zipFolder(fdSrc, t)],
        ]) {
            it(`B03 ${label} 目標持續獨占時reject固定訊息(不帶路徑), 既有目標不變且無殘留`, async function() {
                if (is7z && !has7z()) {
                    this.skip()
                }
                let c = mkCase(`b03-${label}`)
                let fd = openExclusive(c.fp)
                let err
                try {
                    err = await getRejection(fun(c.fp))
                }
                finally {
                    fs.closeSync(fd)
                }
                assert.ok(err instanceof Error)
                assert.strict.equal(err.message, MSG)
                assert.ok(['EPERM', 'EBUSY', 'EACCES'].includes(err.code), err.code)
                assert.strict.equal(fs.readFileSync(c.fp, 'utf8'), 'existing')
                assert.strict.deepEqual(listWzip(c.fd), [])
            })
        }

        it('B04 unzip目標資料夾內有檔案被獨占時reject固定訊息, 既有資料夾不變且無殘留', async function() {
            let c = mkCase('b04')
            let fpZip = `${c.fd}/in.zip`
            await wz.mZip.zipFolder(fdSrc, fpZip)
            let fdOut = `${c.fd}/out`
            fs.mkdirSync(fdOut)
            fs.writeFileSync(`${fdOut}/keep.txt`, 'keep')
            let fd = openExclusive(`${fdOut}/keep.txt`)
            let err
            try {
                err = await getRejection(wz.mZip.unzip(fpZip, fdOut))
            }
            finally {
                fs.closeSync(fd)
            }
            assert.strict.equal(err.message, MSG)
            assert.strict.deepEqual(fs.readdirSync(fdOut), ['keep.txt'])
            assert.strict.deepEqual(listWzip(c.fd), [])
        })

        it('B05 唯讀屬性之既有目標照常取代', async function() {
            let c = mkCase('b05')
            fs.chmodSync(c.fp, 0o444)
            try {
                assert.ok(String(await wz.mZip.zipFile(fpSrc, c.fp)).startsWith('done: '))
            }
            finally {
                if (fs.existsSync(c.fp)) {
                    fs.chmodSync(c.fp, 0o666)
                }
            }
            assert.strict.deepEqual(await zipNames(c.fp), ['a.txt'])
            assert.strict.deepEqual(listWzip(c.fd), [])
        })

        //'\\?\Volume{…}'與'\\.\…'形式之目標: wsemi之改名與刪除函數視為受保護路徑, 由replaceTarget換算為磁碟機形式後處理(舊碼回成功但暫存資料夾刪不掉而殘留)
        for (let form of ['磁碟區GUID', '裝置命名空間']) {
            it(`B06 ${form}形式之目標(壓縮檔與解壓資料夾)成功且無暫存殘留`, async function() {
                let c = mkCase(`b06-${form === '磁碟區GUID' ? 'guid' : 'dev'}`)
                let abs = path.resolve(c.fd)
                let fdForm = `\\\\.\\${abs}`
                if (form === '磁碟區GUID') {
                    let drive = path.parse(abs).root
                    let guid = execFileSync('mountvol', [drive, '/L'], { encoding: 'utf8', windowsHide: true, timeout: 10000 }).trim()
                    if (!guid.startsWith('\\\\?\\Volume{')) {
                        this.skip()
                    }
                    fdForm = path.join(guid, path.relative(drive, abs))
                    assert.ok(fdForm.startsWith('\\\\?\\Volume{'))
                }
                fs.writeFileSync(`${c.fd}/g.zip`, 'existing')
                assert.ok(String(await wz.mZip.zipFile(fpSrc, `${fdForm}\\g.zip`)).startsWith('done: '))
                assert.strict.deepEqual(await zipNames(`${c.fd}/g.zip`), ['a.txt'])
                fs.mkdirSync(`${c.fd}/out`)
                fs.writeFileSync(`${c.fd}/out/keep.txt`, 'keep')
                await wz.mZip.unzip(`${c.fd}/g.zip`, `${fdForm}\\out`)
                assert.strict.deepEqual(fs.readdirSync(`${c.fd}/out`), ['a.txt'])
                assert.strict.deepEqual(listWzip(c.fd), [])
            })
        }

        //withUnconvertible, 執行fun期間使fdForm(磁碟區GUID或裝置命名空間形式)與其祖先之realpath失敗(EISDIR), 即換算不到磁碟機形式; 其他路徑照舊
        let withUnconvertible = async (fdForm, fun) => {
            let native = fs.realpathSync.native
            fs.realpathSync.native = (p, ...args) => {
                let s = String(p)
                if (s.startsWith('\\\\') && `${fdForm}\\`.toLowerCase().startsWith(s.toLowerCase())) {
                    throw Object.assign(new Error('EISDIR'), { code: 'EISDIR' })
                }
                return native(p, ...args)
            }
            try {
                return await fun()
            }
            finally {
                fs.realpathSync.native = native
            }
        }

        //換算不到磁碟機形式者(目標直接位於磁碟區GUID根或'\\.\C:\'根; fs.realpathSync.native拋EISDIR, 2026-12-18實測)以替身重現; 改版前以原生改名, 成功但暫存與備份刪不掉而殘留
        //解壓目標用不存在之資料夾: 既有資料夾直接位於該等根者, wsemi之fsGetEntryKind無從判定其種類(核對目錄連結時上層解不出)而以讀不到狀態reject, 不作為本案之目標
        for (let form of ['磁碟區GUID', '裝置命名空間']) {
            it(`B09 ${form}形式換算不到磁碟機形式之目標(壓縮檔與解壓資料夾)照改版前成功寫出`, async function() {
                let c = mkCase(`b09-${form === '磁碟區GUID' ? 'guid' : 'dev'}`)
                let abs = path.resolve(c.fd)
                let fdForm = `\\\\.\\${abs}`
                if (form === '磁碟區GUID') {
                    let drive = path.parse(abs).root
                    let guid = execFileSync('mountvol', [drive, '/L'], { encoding: 'utf8', windowsHide: true, timeout: 10000 }).trim()
                    if (!guid.startsWith('\\\\?\\Volume{')) {
                        this.skip()
                    }
                    fdForm = path.join(guid, path.relative(drive, abs))
                }
                fs.writeFileSync(`${c.fd}/g.zip`, 'existing')
                await withUnconvertible(fdForm, async () => {
                    assert.ok(String(await wz.mZip.zipFile(fpSrc, `${fdForm}\\g.zip`)).startsWith('done: '))
                    assert.strict.deepEqual(await zipNames(`${c.fd}/g.zip`), ['a.txt'])
                    await wz.mZip.unzip(`${c.fd}/g.zip`, `${fdForm}\\out`)
                    assert.strict.deepEqual(fs.readdirSync(`${c.fd}/out`), ['a.txt'])

                    //目標之上層資料夾尚不存在時建立
                    assert.ok(String(await wz.mZip.zipFile(fpSrc, `${fdForm}\\n1\\n2\\n.zip`)).startsWith('done: '))
                    assert.strict.deepEqual(await zipNames(`${c.fd}/n1/n2/n.zip`), ['a.txt'])

                    //此形式不套用名稱之限制(R12): 上層資料夾之名稱以點結尾者照建立(只於磁碟區GUID形式成立, 裝置命名空間形式由系統去除尾端之點)
                    if (form === '磁碟區GUID') {
                        try {
                            assert.ok(String(await wz.mZip.zipFile(fpSrc, `${fdForm}\\c.\\n.zip`)).startsWith('done: '))
                            assert.ok(fs.existsSync(`${fdForm}\\c.\\n.zip`))
                            assert.ok(fs.readdirSync(c.fd).includes('c.'))
                        }
                        finally {
                            fs.rmSync(`\\\\?\\${abs}\\c.`, { recursive: true, force: true }) //一般形式之路徑刪不掉尾端為點之名稱
                        }
                    }
                })
            })
        }

        it('B10 換算不到磁碟機形式之目標被獨占時reject固定訊息且帶原錯誤碼, 既有目標不變', async function() {
            let c = mkCase('b10')
            let fdForm = `\\\\.\\${path.resolve(c.fd)}`
            let fd = openExclusive(c.fp)
            let err = null
            try {
                err = await withUnconvertible(fdForm, () => getRejection(wz.mZip.zipFile(fpSrc, `${fdForm}\\out.zip`)))
            }
            finally {
                fs.closeSync(fd)
            }
            assert.strict.deepEqual(err && err.message, MSG)
            assert.ok(['EPERM', 'EBUSY', 'EACCES'].includes(err.code), String(err.code))
            assert.strict.deepEqual(fs.readFileSync(c.fp, 'utf8'), 'existing')
        })

        //規格: R15「單檔目標以硬連結還原」; 換算不到磁碟機形式者備份名亦須刪去(wsemi之刪除函數不收該形式), 還原後不留備份, 唯讀屬性不變
        it('B12 換算不到磁碟機形式之檔案目標就位失敗時還原且不留備份, 唯讀屬性不變', async function() {
            let c = mkCase('b12')
            let drive = path.parse(path.resolve(c.fd)).root
            let guid = execFileSync('mountvol', [drive, '/L'], { encoding: 'utf8', windowsHide: true, timeout: 10000 }).trim()
            if (!guid.startsWith('\\\\?\\Volume{')) {
                this.skip()
            }
            let fdForm = path.join(guid, path.relative(drive, path.resolve(c.fd)))
            fs.chmodSync(c.fp, 0o444)
            let rename0 = fs.renameSync
            fs.renameSync = (a, b) => {
                if (path.basename(String(b)) === 'out.zip' && !String(a).includes('.wzip-old-')) {
                    throw Object.assign(new Error('mock'), { code: 'EXDEV' })
                }
                return rename0(a, b)
            }
            let err
            try {
                err = await withUnconvertible(fdForm, () => getRejection(wz.mZip.zipFile(fpSrc, `${fdForm}\\out.zip`)))
            }
            finally {
                fs.renameSync = rename0
            }
            assert.strict.deepEqual([err.message, err.code], [MSG, 'EXDEV'])
            assert.strict.equal(fs.readFileSync(c.fp, 'utf8'), 'existing')
            assert.strict.equal(fs.statSync(c.fp).mode & 0o200, 0, '唯讀屬性須不變')
            fs.chmodSync(c.fp, 0o666)
            assert.strict.deepEqual(listWzip(c.fd).filter((v) => v.includes('.wzip-old-')), [])
        })

        it('B07 m7z.unzip之目標被占用時reject固定訊息之Error(不帶路徑)並帶原錯誤碼, 同其他入口', async function() {
            if (!has7z()) {
                this.skip()
            }
            let c = mkCase('b07')
            let fpZip = `${c.fd}/in.zip`
            await wz.mZip.zipFolder(fdSrc, fpZip)
            let fdOut = `${c.fd}/out`
            fs.mkdirSync(fdOut)
            fs.writeFileSync(`${fdOut}/keep.txt`, 'keep')
            let fd = openExclusive(`${fdOut}/keep.txt`)
            let err
            try {
                err = await getRejection(wz.m7z.unzip(fpZip, fdOut))
            }
            finally {
                fs.closeSync(fd)
            }
            assert.ok(err instanceof Error, String(err))
            assert.strict.equal(err.message, MSG)
            assert.ok(['EPERM', 'EBUSY', 'EACCES'].includes(err.code), String(err.code))
            assert.strict.deepEqual(listWzip(c.fd), [])
        })

    })

    //覆蓋改名以非占用類碼失敗(如不支援取代既存檔之檔案系統)時仍移開再就位: wsemi之opt.useBackupFallback只在占用類錯誤走備份退路, 故取代流程由本套件自寫(帳本R5)
    describe('覆蓋改名不可用', function() {

        it('B11 覆蓋改名持續以非占用類碼失敗時改以移開再就位取代成功且無殘留', async function() {
            let c = mkCase('b11')
            let fpTar = path.resolve(c.fp)
            let rename0 = fs.renameSync
            let hit = 0
            fs.renameSync = (a, b) => {
                if (path.resolve(String(b)) === fpTar && fs.existsSync(fpTar)) {
                    hit++
                    throw Object.assign(new Error('mock EEXIST'), { code: 'EEXIST' })
                }
                return rename0(a, b)
            }
            try {
                assert.ok(String(await wz.mZip.zipFile(fpSrc, c.fp)).startsWith('done: '))
            }
            finally {
                fs.renameSync = rename0
            }
            assert.strict.deepEqual(hit, 1)
            assert.strict.deepEqual(await zipNames(c.fp), ['a.txt'])
            assert.strict.deepEqual(listWzip(c.fd), [])
        })

    })

    //還原失敗不得蓋過原始錯誤: 以renameSync替身令「產物就位」拋EXDEV、「備份還原」拋ENOSPC(皆非占用類, 不重試), reject之code須為EXDEV; 檔案目標以硬連結還原(R15), 故linkSync同樣拋ENOSPC才造得出「還原失敗」
    //規格: R5「失敗而備份或暫存清不掉者, 錯誤帶leftovers(絕對路徑之陣列)」
    describe('還原失敗', function() {

        for (let [label, isFolder] of [['檔案目標', false], ['資料夾目標', true]]) {
            it(`B08 ${label}: 就位與還原皆失敗時保留原錯誤碼, 備份留於目標同層`, async function() {
                let c = mkCase(`b08-${isFolder ? 'd' : 'f'}`)
                let fpTar = c.fp
                let fun = () => wz.mZip.zipFile(fpSrc, fpTar)
                if (isFolder) {
                    let fpZip = `${c.fd}/in.zip`
                    await wz.mZip.zipFolder(fdSrc, fpZip)
                    fpTar = `${c.fd}/out`
                    fs.mkdirSync(fpTar)
                    fs.writeFileSync(`${fpTar}/keep.txt`, 'keep')
                    fun = () => wz.mZip.unzip(fpZip, fpTar)
                }
                let fail = (code) => Object.assign(new Error(`mock ${code} ${path.resolve(fpTar)}`), { code })
                let rename0 = fs.renameSync
                fs.renameSync = (a, b) => {
                    if (path.resolve(String(b)) === path.resolve(fpTar)) {
                        if (String(a).includes('.wzip-old-')) {
                            throw fail('ENOSPC')
                        }
                        throw fail('EXDEV')
                    }
                    return rename0(a, b)
                }
                let link0 = fs.linkSync
                fs.linkSync = (a, b) => {
                    if (path.resolve(String(b)) === path.resolve(fpTar)) {
                        throw fail('ENOSPC')
                    }
                    return link0(a, b)
                }
                let err
                try {
                    err = await getRejection(fun())
                }
                finally {
                    fs.renameSync = rename0
                    fs.linkSync = link0
                }
                assert.strict.equal(err.message, MSG)
                assert.strict.equal(err.code, 'EXDEV')
                assert.strict.deepEqual(err.leftovers, listWzip(c.fd).map((v) => path.resolve(c.fd, v)))
                assert.ok(!fs.existsSync(fpTar))
                let olds = listWzip(c.fd).filter((v) => v.includes('.wzip-old-'))
                assert.strict.equal(olds.length, 1)
                if (isFolder) {
                    assert.strict.equal(fs.readFileSync(`${c.fd}/${olds[0]}/keep.txt`, 'utf8'), 'keep')
                }
                else {
                    assert.strict.equal(fs.readFileSync(`${c.fd}/${olds[0]}`, 'utf8'), 'existing')
                }
                assert.strict.deepEqual(listWzip(c.fd).filter((v) => v.includes('.wzip-tmp-')), [])
            })
        }

    })

})
