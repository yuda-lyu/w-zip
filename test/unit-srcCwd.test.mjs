import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import assert from 'assert/strict'
import wz from '../src/WZip.mjs'
import getAbsSrc from '../src/getAbsSrc.mjs'
import { has7z, makeZip, treeOf, getRejection } from './tools/helpers.mjs'


//以相對路徑給定之來源, 於呼叫當下即決定所指之檔案(規則帳本R10)
describe('srcCwd', function() {

    let root = process.cwd()
    let fdTmp = path.resolve('./test/_tmp/srcCwd')
    let fdA = path.join(fdTmp, 'A')
    let fdB = path.join(fdTmp, 'B')

    before(async function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        for (let [fd, text] of [[fdA, 'from A'], [fdB, 'other B']]) {
            fs.mkdirSync(path.join(fd, 'sd'), { recursive: true })
            fs.writeFileSync(path.join(fd, 's.txt'), text)
            fs.writeFileSync(path.join(fd, 'sd', 'f.txt'), text)
            fs.writeFileSync(path.join(fd, 'in.zip'), await makeZip([['f.txt', text]]))
        }
        fs.cpSync(path.join(fdA, 'sd'), path.join(fdA, 'sd.v1'), { recursive: true }) //名稱含'.'者7z不補副檔名, 目標才與來源同名
    })

    after(function() {
        process.chdir(root)
        fs.rmSync(fdTmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
        try {
            fs.rmdirSync('./test/_tmp') //僅於已無其他測試暫存時移除
        }
        catch (err) {}
    })

    //busy, 占滿執行緒池: 其後之非同步開檔須排隊, 使「呼叫返回後才開檔」必然發生, 不依執行時序
    let busy = () => Promise.all(Array.from({ length: 4 }, () => new Promise((resolve, reject) => {
        crypto.pbkdf2('p', 's', 60000, 64, 'sha512', (err) => err ? reject(err) : resolve())
    })))

    //callInA, 於A呼叫後隨即把工作目錄改為fdTo, 回傳其結果; 結束時還原工作目錄
    let callInA = async (fun, fdTo = fdB) => {
        process.chdir(fdA)
        try {
            let wait = busy()
            let p = fun()
            process.chdir(fdTo)
            let r = await p
            await wait
            return r
        }
        finally {
            process.chdir(root)
        }
    }

    let read = (fp, name) => wz.mZip.readEntry(path.join(fdA, fp), name)
    let calls = {
        'mZip.zipFile': [() => wz.mZip.zipFile('s.txt', 'o1/a.zip'), () => read('o1/a.zip', 's.txt')],
        'mZip.zipFolder': [() => wz.mZip.zipFolder('sd', 'o2/a.zip'), () => read('o2/a.zip', 'sd/f.txt')],
        'mZip.unzip': [() => wz.mZip.unzip('in.zip', 'o3/out'), () => fs.readFileSync(path.join(fdA, 'o3/out/f.txt'), 'utf8')],
        'mZip.listEntries': [() => wz.mZip.listEntries('in.zip'), (r) => r[0].uncompressedSize === 'from A'.length ? 'from A' : 'other B'],
        'mZip.readEntry': [() => wz.mZip.readEntry('in.zip', 'f.txt'), (r) => r],
        'm7z.zipFile': [() => wz.m7z.zipFile('s.txt', 'o4/a.zip'), () => read('o4/a.zip', 's.txt')],
        'm7z.zipFolder': [() => wz.m7z.zipFolder('sd', 'o5/a.zip'), () => read('o5/a.zip', 'sd/f.txt')],
        'm7z.unzip': [() => wz.m7z.unzip('in.zip', 'o6/out'), () => fs.readFileSync(path.join(fdA, 'o6/out/f.txt'), 'utf8')],
    }

    for (let [name, [fun, get]] of Object.entries(calls)) {

        //規格: 任務ZNd2「以相對路徑呼叫後隨即改變工作目錄, 仍處理呼叫當下所指之檔案」; 目標亦以呼叫當下之工作目錄解析
        it(`CW01 ${name}以相對路徑呼叫後隨即改變工作目錄, 仍讀原來之來源並寫至原來之位置`, async function() {
            if (name.startsWith('m7z') && !has7z()) {
                this.skip()
            }
            this.timeout(60000)
            let r = await callInA(fun)
            assert.equal(await get(r), 'from A')
            assert.deepEqual(treeOf(fdB), ['in.zip', 's.txt', 'sd/', 'sd/f.txt'])
        })

    }

    //規格: 同上; 產出後、取代前會再檢查一次目標與來源之位置, 其時工作目錄已改變而該處沒有來源, 來源與目標同名時不得誤判為同一位置
    for (let [name, fpSrc] of [
        ['mZip.zipFile', 's.txt'],
        ['mZip.zipFolder', 'sd'],
        ['mZip.unzip', 'in.zip'],
        ['m7z.zipFile', 's.txt'],
        ['m7z.zipFolder', 'sd.v1'],
        ['m7z.unzip', 'in.zip'],
    ]) {
        it(`CW03 ${name}以相對路徑呼叫後隨即把工作目錄改為目標所在處, 來源與目標同名時照常產出`, async function() {
            if (name.startsWith('m7z') && !has7z()) {
                this.skip()
            }
            this.timeout(60000)
            let [pkg, fun] = name.split('.')
            let fdC = path.join(fdTmp, `C-${pkg}-${fun}`)
            fs.mkdirSync(fdC)
            let before = treeOf(fdA).join()
            await callInA(() => wz[pkg][fun](fpSrc, path.join(fdC, fpSrc)), fdC)
            assert.equal(fs.existsSync(path.join(fdC, fpSrc)), true)
            assert.equal(fs.readdirSync(fdC).length, 1) //沒有殘留暫存
            assert.equal(treeOf(fdA).join(), before) //來源未動
        })
    }

    //規格: 同上; Windows之fs於呼叫當下即取絕對路徑, 只看讀到之內容分不出本套件有沒有先轉, 故另看開檔所給之路徑
    it('CW04 listEntries與readEntry以絕對路徑開檔', async function() {
        let ps = []
        let open = fs.promises.open
        fs.promises.open = function(p, ...args) {
            ps.push(p)
            return open.call(this, p, ...args)
        }
        try {
            await callInA(() => wz.mZip.listEntries('in.zip'))
            await callInA(() => wz.mZip.readEntry('in.zip', 'f.txt'))
        }
        finally {
            fs.promises.open = open
        }
        assert.deepEqual(ps, [path.join(fdA, 'in.zip'), path.join(fdA, 'in.zip')])
    })

    //規格: 同上; posix之'連結/..'由作業系統解析為連結所指處之上層(R10), 不得先以字面消去而成為另一位置; Windows之'..'本即依字面消去
    it('CW02 來源轉為絕對路徑: 非Windows含..者取實際路徑, 取不到者以固定訊息拋錯, 其餘不變', function() {
        let pf = Object.getOwnPropertyDescriptor(process, 'platform')
        let native = fs.realpathSync.native
        let cwd = process.cwd()
        let r = {}
        let asked = []
        try {
            fs.realpathSync.native = (p) => {
                asked.push(p)
                if (p.endsWith('gone.txt')) {
                    throw Object.assign(new Error(`ENOENT: no such file or directory, realpath '${p}'`), { code: 'ENOENT', path: p })
                }
                return '/real/b.txt'
            }
            for (let platform of ['linux', 'win32']) {
                Object.defineProperty(process, 'platform', { ...pf, value: platform })
                r[platform] = ['a/../b.txt', `${cwd}/a/../b.txt`, 'a/b.txt', `${cwd}/a..b/..c`].map((p) => getAbsSrc(p))
            }
            Object.defineProperty(process, 'platform', { ...pf, value: 'linux' })
            assert.throws(() => getAbsSrc('a/../gone.txt'), { message: 'can not read the state of fpSrc', code: 'ENOENT' })
        }
        finally {
            Object.defineProperty(process, 'platform', pf)
            fs.realpathSync.native = native
        }
        assert.deepEqual(r.linux, ['/real/b.txt', '/real/b.txt', `${cwd}/a/b.txt`, `${cwd}/a..b/..c`])
        assert.deepEqual(r.win32, [path.join(cwd, 'b.txt'), path.join(cwd, 'b.txt'), path.join(cwd, 'a/b.txt'), path.join(cwd, 'a..b/..c')])
        assert.deepEqual(asked, [`${cwd}/a/../b.txt`, `${cwd}/a/../b.txt`, `${cwd}/a/../gone.txt`])
    })

    //規格: 同上; README〈Breaking changes〉「來源寫成連結後接..者, 壓縮作業系統所指之項目」; 以記錄引數之替身代替7z, 只在posix成立
    it('CW05 來源為[連結/..]者, 壓縮連結所指處之上層, 不是字面消去後之位置(posix)', async function() {
        if (process.platform === 'win32') {
            this.skip()
        }
        let fd = path.join(fdTmp, 'up')
        for (let [name, text] of [['work/x/f.txt', 'decoy'], ['real/x/f.txt', 'true'], ['real/in/g.txt', 'g']]) {
            fs.mkdirSync(path.dirname(path.join(fd, name)), { recursive: true })
            fs.writeFileSync(path.join(fd, name), text)
        }
        let link = path.join(fd, 'work/link')
        fs.symlinkSync(path.join(fd, 'real/in'), link)
        let out = (name) => path.join(fd, 'out', name)

        await wz.mZip.zipFolder(`${link}/../x`, out('1.zip'))
        await wz.mZip.zipFolder(`${link}/..`, out('2.zip'))
        await wz.mZip.zipFile(`${link}/../x/f.txt`, out('3.zip'))
        assert.deepEqual([
            await wz.mZip.readEntry(out('1.zip'), 'x/f.txt'),
            await wz.mZip.readEntry(out('2.zip'), 'real/x/f.txt'),
            await wz.mZip.readEntry(out('3.zip'), 'f.txt'),
        ], ['true', 'true', 'true'])

        let fpArgs = path.join(fd, 'args.txt')
        let fpExe = path.join(fd, '7z')
        fs.writeFileSync(fpExe, `#!/bin/sh\nfor a in "$@"; do echo "$a" >> '${fpArgs}'; case "$a" in *.7z) echo z > "$a";; esac; done\necho 'Everything is Ok'\n`, { mode: 0o755 })
        assert.equal(wz.m7z.setProg(fpExe).error, undefined)
        try {
            await wz.m7z.zipFolder(`${link}/../x`, out('4.7z'))
            await wz.m7z.zipFile(`${link}/../x/f.txt`, out('5.7z'))
        }
        finally {
            wz.m7z.setProg()
        }
        let args = fs.readFileSync(fpArgs, 'utf8').split('\n').filter((v) => v.startsWith(fd) && !v.endsWith('.7z'))
        assert.deepEqual(args, [path.join(fd, 'real/x'), path.join(fd, 'real/x/f.txt')])
        assert.equal(await getRejection(wz.m7z.zipFolder(`${link}/../none`, out('6.7z'))), 'invalid path of source file')
    })

})
