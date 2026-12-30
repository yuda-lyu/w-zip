import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { execFileSync } from 'child_process'
import { fileURLToPath } from 'url'
import { getZipArgs, getListArgs, getUnzipArgs } from '../src/get7zArgs.mjs'
import { has7z, run7z, treeOf } from './tools/helpers.mjs'


//交給7z之執行檔、參數與工作目錄(規則帳本R10、R17); 工作執行緒之設定(R1)
describe('m7zArgs', function() {

    let here = path.dirname(fileURLToPath(import.meta.url))
    let fdTmp = path.resolve('./test/_tmp/m7zArgs')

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

    //runTool, 以獨立行程執行test/tools內之探測, 回傳其JSON
    let runTool = (tool, fd) => {
        let out = execFileSync(process.execPath, [path.join(here, 'tools', tool), fd], { encoding: 'utf8', timeout: 25000, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] })
        return JSON.parse(out.trim().split('\n').pop())
    }

    describe('參數', function() {

        //規格: 任務W1「相對路徑含*或?時, 以能關閉樣式比對之寫法排除」; 一般路徑之參數不變(舊版7z不認得-spd)
        it('MA01 任一路徑含*或?時加-spd, 一般路徑不加', function() {
            let z = { level: 1, pw: '', excludes: [] }
            assert.deepEqual(getZipArgs('/s/src', '/s/o.7z', z), ['a', '/s/o.7z', '/s/src', '-mx1', '-y', '-sccUTF-8'])
            assert.deepEqual(getZipArgs('/s/src', '/s/o.7z', { level: 9, pw: 'k', excludes: ['src/o.7z', 'src/t'] }), ['a', '/s/o.7z', '/s/src', '-mx9', '-y', '-sccUTF-8', '-x!src/o.7z', '-x!src/t', '-pk'])
            assert.deepEqual(getZipArgs('\\\\?\\C:\\s\\src', '\\\\?\\C:\\s\\o.7z', z).includes('-spd'), false)
            for (let [src, out, excludes] of [['/s/s*', '/s/o.7z', []], ['/s/s?', '/s/o.7z', []], ['/s/src', '/s/o*.7z', []], ['/s/src', '/s/o.7z', ['src/o.7z', 'src/a*.7z']], ['\\\\?\\C:\\s?', '/s/o.7z', []]]) {
                assert.ok(getZipArgs(src, out, { ...z, excludes }).includes('-spd'), `${src} ${out} ${excludes}`)
            }
        })

        it('MA02 列出與解壓之參數, 壓縮檔路徑含*或?時加-spd', function() {
            assert.deepEqual(getListArgs('/s/i.zip', 'k', false), ['l', '-slt', '-ba', '/s/i.zip', '-pk', '-sccUTF-8'])
            assert.deepEqual(getListArgs('/s/i?.zip', '', false), ['l', '-slt', '-ba', '/s/i?.zip', '-p', '-sccUTF-8', '-spd'])
            let ctrl = getListArgs('/s/i.zip', 'k', true)
            assert.deepEqual(ctrl.slice(0, 6), ['l', '-slt', '-ba', '/s/i.zip', '-pk', '-sccUTF-8'])
            assert.deepEqual(ctrl.slice(6).map((v) => [v.slice(0, 5), v.charCodeAt(5), v.slice(6)]), Array.from({ length: 31 }, (v, i) => ['-ir!*', i + 1, '*']))
            let ctrlSpd = getListArgs('/s/i*.zip', 'k', true)
            assert.equal(ctrlSpd[6], '-spd')
            assert.ok(ctrlSpd.slice(7).every((v) => v.startsWith('-irw!*')) && ctrlSpd.length === 38)
            assert.deepEqual(getUnzipArgs('/s/i.zip', '/s/o', 'k'), { args: ['x', '/s/i.zip', '-o/s/o', '-y', '-pk', '-sccUTF-8'], cwd: undefined })
            assert.deepEqual(getUnzipArgs('/s/i?.zip', '/s/o', ''), { args: ['x', '/s/i?.zip', '-o/s/o', '-y', '-p', '-sccUTF-8', '-spd'], cwd: undefined })
        })

        //規格: 輸出路徑含'*'者7z換成壓縮檔之主檔名, 改以該資料夾為工作目錄
        it('MA03 輸出路徑含*時以該資料夾為工作目錄而輸出至目前資料夾', function() {
            assert.deepEqual(getUnzipArgs('/s/i.zip', '/s/o*', 'k'), { args: ['x', '/s/i.zip', '-o.', '-y', '-pk', '-sccUTF-8'], cwd: '/s/o*' })
        })

        //規格: 同MA01; 以真的7-Zip驗語意: 排除路徑含樣式字元時不得多排除他項, 壓縮檔路徑含樣式字元時不得找到他檔
        it('MA04 7-Zip對含*或?之排除與壓縮檔路徑照字面處理', function() {
            if (!has7z()) {
                this.skip()
            }
            this.timeout(60000)
            let fd = path.join(fdTmp, 'ma04')
            let src = path.join(fd, 'src')
            fs.mkdirSync(src, { recursive: true })
            for (let n of ['a1.txt', 'a2.txt', 'b.txt']) {
                fs.writeFileSync(path.join(src, n), n)
            }
            let z = { level: 1, pw: '' }
            assert.equal(run7z(getZipArgs(src, path.join(fd, 'p1.zip'), { ...z, excludes: ['src\\a*.txt', 'src\\b?txt'] })).code, 0)
            assert.equal(run7z(['x', path.join(fd, 'p1.zip'), `-o${path.join(fd, 'o1')}`, '-y']).code, 0)
            assert.deepEqual(treeOf(path.join(fd, 'o1')), ['src/', 'src/a1.txt', 'src/a2.txt', 'src/b.txt'])
            assert.equal(run7z(getZipArgs(src, path.join(fd, 'p2.zip'), { ...z, excludes: ['src\\a1.txt', 'src\\a*.txt'] })).code, 0)
            assert.equal(run7z(['x', path.join(fd, 'p2.zip'), `-o${path.join(fd, 'o2')}`, '-y']).code, 0)
            assert.deepEqual(treeOf(path.join(fd, 'o2')), ['src/', 'src/a2.txt', 'src/b.txt'])
            assert.equal(run7z(getListArgs(path.join(fd, 'p1.zip'), '', false)).code, 0)
            assert.notEqual(run7z(getListArgs(path.join(fd, 'p?.zip'), '', false)).code, 0)
            assert.notEqual(run7z(getUnzipArgs(path.join(fd, 'p?.zip'), path.join(fd, 'o3'), '').args).code, 0)
        })

    })

    describe('接線', function() {

        let r = null
        let fd = path.join(fdTmp, 'wiring')

        before(function() {
            this.timeout(30000)
            fs.mkdirSync(path.join(fd, 'src'), { recursive: true })
            fs.writeFileSync(path.join(fd, 'src', 'a.txt'), 'a')
            fs.writeFileSync(path.join(fd, 'in.zip'), 'in')
            r = runTool('wiring7z.mjs', fd)
        })

        //規格: 任務D/4「設定當下解析為絕對路徑」; 回傳之字串不變
        it('MA05 setProg給相對路徑後改變工作目錄, 仍執行設定當下之檔案', function() {
            assert.deepEqual(r.setProg, { success: 'done: ./prog.exe' })
            assert.deepEqual(r.prog, ['prog.exe'])
        })

        //規格: 任務D/1; 7z自行列舉來源, 本次建立之最上層資料夾、其內之暫存與既有目標皆以參數排除
        it('MA06 目標位於來源內而上層尚不存在時, 排除參數含本次建立之最上層資料夾', function() {
            assert.equal(r.zipNewCalls.length, 1)
            let { args } = r.zipNewCalls[0]
            let excludes = args.filter((v) => v.startsWith('-x!')).map((v) => v.slice(3).split(path.sep).join('/'))
            assert.equal(excludes.length, 3, excludes.join(','))
            assert.ok(excludes.includes('src/n1') && excludes.includes('src/n1/n2/o.7z') && excludes.some((v) => /^src\/n1\/n2\/o\.7z\.wzip-tmp-[^/]+$/.test(v)), excludes.join(','))
            assert.deepEqual(r.zipNewTree, ['o.7z'])
            assert.deepEqual(r.zipNew, { state: `finish: ${path.join(fd, 'src', 'n1', 'n2', 'o.7z')}`, msg7z: 'stub output', fpTar: path.join(fd, 'src', 'n1', 'n2', 'o.7z') })
        })

        it('MA07 解壓前先列出項目與篩選控制字元, 解壓之參數為絕對路徑', function() {
            assert.deepEqual(r.unzipCalls.map((v) => [v.args[0], v.args.some((a) => a.startsWith('-ir!'))]), [['l', false], ['l', true], ['x', false]])
            let { args, cwd } = r.unzipCalls[2]
            assert.equal(args[1], path.join(fd, 'in.zip'))
            assert.ok(args[2].startsWith(`-o${path.join(fd, 'out.wzip-tmp-')}`) && args[2].endsWith(`${path.sep}out`), args[2])
            assert.equal(cwd, undefined)
            assert.deepEqual(r.unzip, { state: 'finish: out', msg7z: 'stub output' })
        })

        //規格: 排程第1616項「拒絕值為假值時不得當成成功」
        it('MA08 執行之拒絕值不論真假皆以原值reject, 不留下產物', function() {
            assert.equal(r.rejects.length, 18)
            assert.deepEqual(r.rejects.filter((v) => v !== ''), [])
            assert.deepEqual(r.rejectLeft, [])
        })

        //規格: 任務W1之同形站點: 輸出路徑含'*'(非Windows平台可用之名稱)時, 工作目錄須交給7z
        it('MA09 解壓之輸出路徑含*時, 以該資料夾為工作目錄執行', function() {
            assert.deepEqual(r.unzipStar.args, ['-o.'])
            assert.equal(r.unzipStar.cwd, r.unzipStar.fdOut)
        })

    })

    //規格: 任務D/5「改於建立zip.js之讀寫元件時逐次給定useWebWorkers: false, 不改全域設定; 行程能正常結束」: 獨立行程逾時即失敗
    it('MA10 本套件不使用web worker, 亦不改變同行程其他zip.js使用者之設定', function() {
        this.timeout(30000)
        let fd = path.join(fdTmp, 'workers')
        fs.mkdirSync(path.join(fd, 'src'), { recursive: true })
        fs.writeFileSync(path.join(fd, 'src', 'a.txt'), 'compressible '.repeat(20000))
        let r = runTool('wiringWorkers.mjs', fd)
        assert.deepEqual([r.zipFile, r.zipFolder, r.unzip, r.listEntries, r.readEntry], [0, 0, 0, 0, 0])
        assert.ok(r.after > 0, '載入並用過本套件後, 他人之設定不變(亦為該設定確實會建立worker之對照)')
    })

})
