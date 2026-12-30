import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import wz from '../src/WZip.mjs'
import { getTargetError } from '../src/replaceTarget.mjs'
import { getRejection, errMsg, has7z } from './tools/helpers.mjs'


//checkTarget: 只看寫法檢查目標(規則帳本R16)
describe('checkTarget', function() {

    let fdTmp = path.resolve('./test/_tmp/checkTarget')
    let fdSrc = path.join(fdTmp, 'src')
    let fpSrc = path.join(fdSrc, 'a.txt')
    let fpZip = path.join(fdSrc, 'a.zip')
    let fp7z = path.join(fdSrc, 'a.7z')
    let isWin = process.platform === 'win32'
    let cwd = process.cwd()
    let root = path.parse(cwd).root

    before(async function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        fs.mkdirSync(fdSrc, { recursive: true })
        fs.writeFileSync(fpSrc, 'a')
        await wz.mZip.zipFile(fpSrc, fpZip)
        fs.writeFileSync(fp7z, 'placeholder') //只供目標於起7z之前即拒絕之案當來源
    })

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        try {
            fs.rmdirSync('./test/_tmp') //僅於已無其他測試暫存時移除
        }
        catch (err) {}
    })

    //srcs, 各函數之來源
    let srcs = {
        mZip: { zipFile: fpSrc, zipFolder: fdSrc, unzip: fpZip },
        m7z: { zipFile: fpSrc, zipFolder: fdSrc, unzip: fp7z },
    }
    let list = Object.entries(srcs).flatMap(([lib, v]) => Object.entries(v).map(([func, src]) => ({ lib, func, src, isM7zZip: lib === 'm7z' && func !== 'unzip' })))

    //guard, 執行期間以只記錄之替身取代同步之寫入類函數(目標含根目錄、工作目錄與來源之上層, 不得真的寫入), 回傳被呼叫者
    let guard = async (fun) => {
        let olds = {}
        let writes = []
        for (let k of ['mkdirSync', 'renameSync', 'rmSync', 'rmdirSync', 'unlinkSync', 'writeFileSync', 'linkSync']) {
            olds[k] = fs[k]
            fs[k] = (...a) => {
                writes.push([k, String(a[0])])
            }
        }
        try {
            await fun()
        }
        finally {
            Object.assign(fs, olds)
        }
        return writes
    }

    //規格: README〈用法〉「有誤時之訊息與執行時reject之訊息相同」: 逐一以六個函數實際執行比對, 皆於寫入之前拒絕
    it('CT01 有誤之目標: 訊息與六個函數執行時所拒絕者相同, 執行時未寫入', async function() {
        this.timeout(60000)
        let num = 0
        for (let { lib, func, src, isM7zZip } of list) {
            let cases = [
                ['', 'invalid fpTar'],
                [`${fdTmp}/a\0b`, 'invalid fpTar'],
                [undefined, 'invalid fpTar'],
                [null, 'invalid fpTar'],
                [123, 'invalid fpTar'],
                [[fdTmp], 'invalid fpTar'],
                [root, 'unsafe fpTar'],
                ['.', 'unsafe fpTar'],
                [cwd, 'unsafe fpTar'],
                ['..', 'unsafe fpTar'],
                [`${fdTmp}/x/../../../..`, 'unsafe fpTar'],
                [src, 'unsafe fpTar'],
                [`${path.dirname(src)}/x/../${path.basename(src)}`, 'unsafe fpTar'],
                [path.dirname(src), 'unsafe fpTar'],
            ]
            if (isWin) {
                cases.push(
                    [cwd.toUpperCase(), 'unsafe fpTar'],
                    [cwd.replaceAll('\\', '/'), 'unsafe fpTar'],
                    ['\\\\?\\UNC\\srv\\share', 'unsafe fpTar'],
                    [`${fdTmp}/new/NUL`, isM7zZip ? '' : 'failed to replace fpTar'], //補名為NUL.7z
                    [`${fdTmp}/new/con. `, 'failed to replace fpTar'],
                    [`${fdTmp}/new./o.7z`, 'failed to replace fpTar'],
                    [`${fdTmp}/new /o.7z`, 'failed to replace fpTar'],
                    [`${fdTmp}/new/o.`, isM7zZip ? '' : 'failed to replace fpTar'], //實際產出為o
                    ['   ', isM7zZip ? '' : 'failed to replace fpTar'], //補名為空白接.7z
                )
            }
            for (let [tar, exp] of cases) {
                let label = `${lib}.${func} ${JSON.stringify(tar)}`
                assert.equal(wz[lib].checkTarget(func, src, tar), exp, label)
                if (exp === '' || String(tar).startsWith('\\\\')) { //分享根不實際存取網路, 執行時之判定見unit-landing之LD09
                    continue
                }
                let msg = ''
                let writes = await guard(async () => {
                    msg = errMsg(await getRejection(wz[lib][func](src, tar)))
                })
                assert.deepEqual([msg, writes], [exp, []], label)
                num++
            }
        }
        assert.equal(num, isWin ? 126 : 84)
    })

    //規格: README〈用法〉「m7z壓縮時以補名後之實際產出位置一併檢查」; mZip與m7z之解壓不補名
    it('CT02 m7z壓縮以實際產出之位置檢查, mZip與解壓以給定之位置檢查', function() {
        let tar = path.join(fdSrc, 'a') //補名後為a.7z
        let r = list.map(({ lib, func }) => [`${lib}.${func}`, wz[lib].checkTarget(func, fp7z, tar)])
        assert.deepEqual(r, [
            ['mZip.zipFile', ''],
            ['mZip.zipFolder', ''],
            ['mZip.unzip', ''],
            ['m7z.zipFile', 'unsafe fpTar'],
            ['m7z.zipFolder', 'unsafe fpTar'],
            ['m7z.unzip', ''],
        ])
    })

    //規格: README〈用法〉「不讀寫檔案系統」: 以替身計次; 對照為執行時所用之getTargetError
    it('CT03 不呼叫任何檔案系統函數', function() {
        let calls = []
        let names = Object.keys(fs).filter((k) => typeof fs[k] === 'function' && !/^[A-Z]|^_/.test(k))
        let olds = Object.fromEntries(names.map((k) => [k, fs[k]]))
        let native0 = fs.realpathSync.native
        let counted = (fun) => {
            calls = []
            for (let k of names) {
                fs[k] = Object.assign((...a) => {
                    calls.push(k)
                    return olds[k](...a)
                }, olds[k])
            }
            fs.realpathSync.native = (...a) => {
                calls.push('realpathSync.native')
                return native0(...a)
            }
            try {
                fun()
            }
            finally {
                Object.assign(fs, olds)
                fs.realpathSync.native = native0
            }
            return calls.length
        }
        let tars = [path.join(fdTmp, 'new', 'o.zip'), path.join(fdTmp, 'o'), fdSrc, cwd, root, '', `${fdTmp}/new/NUL`]
        assert.equal(counted(() => {
            for (let { lib, func, src } of list) {
                for (let tar of tars) {
                    wz[lib].checkTarget(func, src, tar)
                    wz[lib].checkTarget(func, null, tar)
                }
            }
        }), 0)
        assert.ok(counted(() => getTargetError(tars[0], fpSrc)) > 0)
        assert.equal(fs.realpathSync.native, native0)
    })

    //規格: README〈用法〉「來源給null時不檢查目標是否為來源本身或其上層」; 其餘照查
    it('CT04 來源為null時只略去與來源之比對', function() {
        for (let { lib, func, src } of list) {
            let get = (s, t) => wz[lib].checkTarget(func, s, t)
            assert.deepEqual([src, path.dirname(src)].map((t) => [get(src, t), get(null, t)]), [['unsafe fpTar', ''], ['unsafe fpTar', '']], `${lib}.${func}`)
            assert.deepEqual([cwd, root, ''].map((t) => get(null, t)), ['unsafe fpTar', 'unsafe fpTar', 'invalid fpTar'], `${lib}.${func}`)
        }
    })

    //規格: JSDoc「func無效者」「fpSrc無效者」之固定訊息; 先查func, 再查fpSrc, 最後才查fpTar; 不拋錯, 不含輸入值
    it('CT05 func與fpSrc無效時回傳固定訊息', function() {
        let tar = path.join(fdTmp, 'o.zip')
        for (let lib of ['mZip', 'm7z']) {
            for (let func of [undefined, null, '', 'zip', 'ZIPFILE', 'toString', 'constructor', 'listEntries', 1, ['zipFile'], Object('zipFile')]) {
                assert.equal(wz[lib].checkTarget(func, 1, ''), 'invalid func: must be \'zipFile\', \'zipFolder\' or \'unzip\'')
            }
            for (let src of [undefined, '', 0, 1, false, [], [fpSrc], {}, Object(fpSrc), Uint8Array.from([80, 75])]) {
                assert.equal(wz[lib].checkTarget('zipFile', src, ''), 'invalid fpSrc: must be a non-empty string or null')
            }
            assert.equal(wz[lib].checkTarget('zipFile', fpSrc, tar), '')
        }
    })

    //規格: README〈用法〉「回傳空字串只代表寫法上查不出錯誤」: 來源不須存在, 目標可位於來源資料夾內; 既有項目之種類不查
    it('CT06 寫法無誤者回傳空字串, 既有項目之種類於執行時才判定', async function() {
        for (let { lib, func } of list) {
            assert.equal(wz[lib].checkTarget(func, path.join(fdTmp, 'nothing', 'x'), path.join(fdTmp, 'new', 'o.zip')), '', `${lib}.${func}`)
            assert.equal(wz[lib].checkTarget(func, fdSrc, path.join(fdSrc, 'sub', 'o.zip')), '', `${lib}.${func}`)
        }
        let fd = path.join(fdTmp, 'kind')
        fs.mkdirSync(path.join(fd, 'o.zip'), { recursive: true })
        assert.equal(wz.mZip.checkTarget('zipFile', fpSrc, path.join(fd, 'o.zip')), '')
        assert.equal(errMsg(await getRejection(wz.mZip.zipFile(fpSrc, path.join(fd, 'o.zip')))), 'invalid fpTar: must be a file or not exist')
        await wz.mZip.zipFile(fpSrc, path.join(fd, 'ok.zip'))
        assert.ok(fs.statSync(path.join(fd, 'ok.zip')).size > 0)
    })

    //規格: README〈Breaking changes〉「工作目錄已不存在時(Linux、macOS), 絕對路徑照常, 相對之目標以invalid fpTar拒絕」: 以拋錯之process.cwd重現
    it('CT07 工作目錄已不存在時, 絕對路徑照常執行, 相對之目標以固定訊息拒絕', async function() {
        this.timeout(60000)
        let fd = path.join(fdTmp, 'nocwd')
        let old = process.cwd
        let libs = has7z() ? ['mZip', 'm7z'] : ['mZip']
        let outs = []
        process.cwd = () => {
            throw Object.assign(new Error('ENOENT: process.cwd failed with error no such file or directory, uv_cwd'), { code: 'ENOENT', syscall: 'uv_cwd' })
        }
        try {
            for (let lib of libs) {
                let ext = lib === 'm7z' ? '7z' : 'zip'
                let out = (name) => path.join(fd, lib, name)
                await wz[lib].zipFile(fpSrc, out(`up/a.${ext}`))
                await wz[lib].zipFolder(fdSrc, out(`b.${ext}`))
                await wz[lib].unzip(out(`up/a.${ext}`), out('c'))
                outs.push(out('c/a.txt'), out(`b.${ext}`))
                for (let func of ['zipFile', 'zipFolder', 'unzip']) {
                    let src = { zipFile: fpSrc, zipFolder: fdSrc, unzip: out(`up/a.${ext}`) }[func]
                    let tars = ['o', './o', '..', out('new/o.7z'), root, path.dirname(src)]
                    let r = tars.map((tar) => wz[lib].checkTarget(func, src, tar))
                    assert.deepEqual(r, ['invalid fpTar', 'invalid fpTar', 'invalid fpTar', '', 'unsafe fpTar', 'unsafe fpTar'], `${lib}.${func}`)
                    assert.deepEqual(['src/a.txt', null].map((s) => wz[lib].checkTarget(func, s, path.dirname(src))), ['', ''], `${lib}.${func}`)
                    assert.equal(await getRejection(wz[lib][func](src, 'o')), 'invalid fpTar', `${lib}.${func}`)
                }
            }
        }
        finally {
            process.cwd = old
        }
        assert.deepEqual(outs.map((fp) => fs.statSync(fp).size > 0), outs.map(() => true))
        assert.equal(fs.readFileSync(outs[0], 'utf8'), 'a')
        assert.deepEqual(fs.readdirSync(fd, { recursive: true }).filter((v) => v.includes('.wzip-')), [])
    })

})
