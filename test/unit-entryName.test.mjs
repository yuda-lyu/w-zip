import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { execFileSync } from 'child_process'
import { fileURLToPath } from 'url'
import wz from '../src/WZip.mjs'
import { getEntryNameError } from '../src/chkNames.mjs'
import { has7z, makeZip, makeItemsZip, replaceName, getRejection, treeOf, assertSameTree } from './tools/helpers.mjs'


//規格來源: 主控派工zp1324缺陷Zd5(項目名含'\'時unzip與readZip、listEntries行為不一致)、Zd6(posix之檔名含'\'被拆成子資料夾)
//posix情形以test/tools/posixProbe.mjs於獨立行程模擬(僅替換src/mZip.mjs與src/placeEntry.mjs之path), Windows情形直接驗
describe('entryName', function() {

    let fdTmp = './test/_tmp/entryName'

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

    //mkBsZip, 產製項目名含'\'之壓縮檔: zip.js寫入端不收'\', 以同長度之'@'寫入後替換
    let mkBsZip = async (names) => {
        let buf = await makeZip(names.map((n) => [n.replaceAll('\\', '@'), 'x']), { level: 0 })
        for (let n of names) {
            buf = replaceName(buf, n.replaceAll('\\', '@'), n)
        }
        return buf
    }

    //probe, 以posix模擬之獨立行程執行zipFolder(fd/src)與unzip(fd/bs.zip)
    let probe = (fd) => {
        let script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'tools', 'posixProbe.mjs')
        let out = execFileSync(process.execPath, [script, fd], { encoding: 'utf8', timeout: 25000, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] })
        return JSON.parse(out.trim().split('\n').pop())
    }

    describe('posix模擬', function() {

        let r = null
        let fd = `${fdTmp}/posix`

        before(async function() {
            this.timeout(30000)
            fs.mkdirSync(`${fd}/src/d~bs~e`, { recursive: true })
            fs.writeFileSync(`${fd}/src/x~bs~y.txt`, 'literal')
            fs.writeFileSync(`${fd}/src/d~bs~e/f.txt`, 'f')
            fs.writeFileSync(`${fd}/bs.zip`, await mkBsZip(['p\\q.txt']))
            r = probe(fd)
        })

        //Zd6: '\'為posix之檔名字元, 不得拆為子資料夾
        it('E01 zipFolder之項目名保留檔名內之字面反斜線', function() {
            assert.strict.deepEqual(r.zipNames, ['src/', 'src/d\\e/', 'src/d\\e/f.txt', 'src/x\\y.txt'])
        })

        //Zd5: unzip與listEntries對'\'之處理一致(皆正規化為'/')
        it('E02 unzip寫出路徑之分隔為\'/\', 與listEntries一致', async function() {
            let listed = (await wz.mZip.listEntries(`${fd}/bs.zip`)).map((v) => v.filename)
            assert.strict.deepEqual(listed, ['p/q.txt'])
            assert.strict.deepEqual(r.writes, ['/p/q.txt'])
        })

        //unzip與listEntries把'\'正規化為'/', 來源同時含字面'a\b.txt'與巢狀'a/b.txt'者解壓時會靜默互蓋, 故壓縮時即拒(訊息同壓縮檔重名, 改版前即因重名reject)
        it('E05 來源之字面反斜線檔名與巢狀路徑正規化後重名者zipFolder reject且不產出壓縮檔', async function() {
            this.timeout(30000)
            let fdDup = `${fdTmp}/posix-dup`
            fs.mkdirSync(`${fdDup}/src/a`, { recursive: true })
            fs.writeFileSync(`${fdDup}/src/a/b.txt`, 'nested')
            fs.writeFileSync(`${fdDup}/src/a~bs~b.txt`, 'literal')
            fs.writeFileSync(`${fdDup}/bs.zip`, await mkBsZip(['p\\q.txt']))
            let d = probe(fdDup)
            assert.strict.deepEqual(d.zipError, 'File already exists')
            assert.ok(!fs.existsSync(`${fdDup}/posix.zip`))
            assert.strict.deepEqual(fs.readdirSync(fdDup).filter((v) => v.includes('.wzip-')), [])
        })

    })

    it('E03 無目錄屬性之反斜線結尾項目, unzip解為資料夾且與listEntries一致', async function() {
        let fd = `${fdTmp}/e03`
        fs.mkdirSync(fd, { recursive: true })
        fs.writeFileSync(`${fd}/bs.zip`, await mkBsZip(['dirX\\', 'ff.txt']))
        await wz.mZip.unzip(`${fd}/bs.zip`, `${fd}/out`)
        assert.ok(fs.statSync(`${fd}/out/dirX`).isDirectory())
        let listed = (await wz.mZip.listEntries(`${fd}/bs.zip`)).map((v) => [v.filename, v.directory])
        assert.strict.deepEqual(listed, [['dirX/', true], ['ff.txt', false]])
        assert.strict.deepEqual(treeOf(`${fd}/out`), ['dirX/', 'ff.txt'])
    })

    //收嚴不得放寬: 以'\'寫法之上層路徑仍整批拒絕且不寫出
    it('E04 以反斜線寫成之上層路徑項目整批reject且不寫出任何檔案', async function() {
        let fd = `${fdTmp}/e04`
        fs.mkdirSync(fd, { recursive: true })
        fs.writeFileSync(`${fd}/bs.zip`, await mkBsZip(['ok.txt', '..\\evil.txt']))
        assert.ok(await getRejection(wz.mZip.unzip(`${fd}/bs.zip`, `${fd}/out`)))
        assert.strict.deepEqual(treeOf(fd), ['bs.zip'])
    })

    let isWin = process.platform === 'win32'
    let MSG_NAME = 'invalid fpSrc: must not contain an entry whose name can not be used on this system'

    //規格: 任務ZN2「寫出任何項目之前逐段檢查全部項目名, 有一個不可用即整個壓縮檔以固定訊息拒絕, 目標不變、無殘留, 訊息不帶項目名」; Windows之冒號為替代資料流之寫法, 寫出後內容不在該檔內; 含NUL者(任務ZNd3)各平台皆拒
    it('E06 任一項目之名稱於本平台不可作檔名時整批reject固定訊息, 不寫出任何項目, 既有目標不變', async function() {
        let fd = `${fdTmp}/e06`
        fs.mkdirSync(`${fd}/out`, { recursive: true })
        fs.writeFileSync(`${fd}/out/old.txt`, 'old')
        let cases = [['ok.txt', 'q\u0000w'], ['q\u0000w'], ['d/q\u0000w'], ['q\u0000w/x.txt'], ['q\u0000w/']]
        if (isWin) {
            cases.push(['log-10:00.txt', 'log-10:30.txt'], ['ok.txt', 'log-10:00.txt'], ['log-10:00.txt', 'ok.txt'], ['qq::$DATA'], ['qq:s:$DATA'])
            cases.push(['dd:x/f.txt'], ['ok/dd:x/f.txt'], ['ok.txt', 'dd:x/'], ['ok.txt', 'ok/dd?/'])
            cases.push(...['<', '>', '"', '|', '?', '*', '\u0001', '\n', '\u001f'].map((c) => ['ok.txt', `q${c}w`]))
        }
        let write0 = fs.writeFileSync
        for (let names of cases) {
            let u8 = await makeItemsZip(names.map((v) => v.replaceAll('\u0000', '@')), names.filter((v) => v.includes('\u0000')).map((v) => [v.replaceAll('\u0000', '@'), v]))
            fs.writeFileSync(`${fd}/in.zip`, u8)
            let writes = 0
            fs.writeFileSync = (...a) => {
                writes++
                return write0(...a)
            }
            let err
            try {
                err = await getRejection(wz.mZip.unzip(`${fd}/in.zip`, `${fd}/out`))
            }
            finally {
                fs.writeFileSync = write0
            }
            assert.strict.deepEqual([err, writes], [MSG_NAME, 0], JSON.stringify(names))
            assert.strict.deepEqual(treeOf(fd), ['in.zip', 'out/', 'out/old.txt'], JSON.stringify(names))
        }
    })

    //規格: README〈Breaking changes〉與unzip之JSDoc「此類壓縮檔於Windows可改用m7z.unzip解壓, 該等字元換成'_'」
    it('E10 mZip.unzip因名稱拒收之壓縮檔, 於Windows可由m7z.unzip解出全部內容', async function() {
        if (!isWin || !has7z()) {
            this.skip()
        }
        let fd = `${fdTmp}/e10`
        fs.mkdirSync(fd, { recursive: true })
        fs.writeFileSync(`${fd}/in.zip`, await makeItemsZip(['ok.txt', 'log-10:00.txt', 'log-10:30.txt', 'dd:x/q<>"|?*w'])) //'d:x'為磁碟代號起首, 另由zip.js拒收
        assert.strict.equal(await getRejection(wz.mZip.unzip(`${fd}/in.zip`, `${fd}/out`)), MSG_NAME)
        await wz.m7z.unzip(`${fd}/in.zip`, `${fd}/out`)
        let r = treeOf(`${fd}/out`).filter((v) => !v.endsWith('/')).map((v) => [v, fs.readFileSync(`${fd}/out/${v}`, 'utf8')])
        assert.strict.deepEqual(r, [['dd_x/q______w', 'c3'], ['log-10_00.txt', 'c1'], ['log-10_30.txt', 'c2'], ['ok.txt', 'c0']])
    })

    //規格: 任務ZN2「保留裝置名、結尾為點或空白者現能正確寫出, 不得因此拒收; 空段與.段照現況略過後才檢查」
    it('E07 可正確寫出之名稱照常解壓, 含保留裝置名、結尾為點或空白、空段與.段', async function() {
        let fd = `${fdTmp}/e07`
        fs.mkdirSync(fd, { recursive: true })
        let names = ['a.txt', '..a', '...', 'nul', 'con.txt', 'com1', 'dot.', 'sp ', ' lead', 'a%b', 'a;b\'c&d', '簡体😀.txt', 'x'.repeat(200), 'dir./nul/f ', './cur.txt', 'e1//f.txt', 'e2/./f.txt']
        fs.writeFileSync(`${fd}/in.zip`, await makeItemsZip([...names, 'only.dir./', './']))
        await wz.mZip.unzip(`${fd}/in.zip`, `${fd}/out`)
        for (let [i, name] of names.entries()) {
            assert.strict.equal(fs.readFileSync(path.join(fd, 'out', name), 'utf8'), `c${i}`, name)
        }
        assert.strict.equal(treeOf(`${fd}/out`).filter((v) => !v.endsWith('/')).length, names.length)
        assert.ok(fs.statSync(path.join(fd, 'out', 'only.dir.')).isDirectory())
    })

    //規格: 任務ZN2「依執行平台判定: 冒號、?、*等於Linux為合法檔名, 照舊可解出; 只有Windows拒收」
    it('E08 項目名可否使用依執行平台判定', function() {
        let pf = Object.getOwnPropertyDescriptor(process, 'platform')
        let judge = (platform, names) => {
            Object.defineProperty(process, 'platform', { ...pf, value: platform })
            try {
                return getEntryNameError(names)
            }
            finally {
                Object.defineProperty(process, 'platform', pf)
            }
        }
        for (let platform of ['win32', 'linux', 'darwin']) {
            for (let names of [[], [''], ['./'], ['a.txt', 'd/', 'd//./b.txt'], ['nul', 'con.txt', 'dot.', 'sp ']]) {
                assert.strict.equal(judge(platform, names), '', `${platform} ${JSON.stringify(names)}`)
            }
            for (let names of [['a', 'b\u0000'], ['b\u0000/a'], ['a/..']]) {
                assert.strict.equal(judge(platform, names), MSG_NAME, `${platform} ${JSON.stringify(names)}`)
            }
            for (let c of [':', '?', '*', '<', '>', '"', '|', '\n']) {
                for (let names of [[`a${c}b`, 'ok'], ['ok', `d${c}/ok`], [`ok/d${c}/`]]) {
                    assert.strict.equal(judge(platform, names), platform === 'win32' ? MSG_NAME : '', `${platform} ${JSON.stringify(names)}`)
                }
            }
        }
    })

    //規格: 任務ZN2「本套件自己壓出含冒號項目名之檔(Linux之來源)於Linux應可由mZip解回」
    it('E09 來源含冒號等字元之檔名時壓縮後可解回(posix)', async function() {
        if (isWin) {
            this.skip() //Windows不能建立此類檔名; 判定見E08
        }
        let fd = `${fdTmp}/e09`
        fs.mkdirSync(`${fd}/src/d:x*`, { recursive: true })
        for (let name of ['log-10:00.txt', 'log-10:30.txt', 'q?<>|".txt', 'd:x*/f:1']) {
            fs.writeFileSync(`${fd}/src/${name}`, name)
        }
        await wz.mZip.zipFolder(`${fd}/src`, `${fd}/a.zip`)
        await wz.mZip.unzip(`${fd}/a.zip`, `${fd}/out`)
        assertSameTree(`${fd}/src`, `${fd}/out/src`)
        await wz.mZip.zipFile(`${fd}/src/log-10:00.txt`, `${fd}/b.zip`)
        await wz.mZip.unzip(`${fd}/b.zip`, `${fd}/one`)
        assert.strict.equal(fs.readFileSync(`${fd}/one/log-10:00.txt`, 'utf8'), 'log-10:00.txt')
    })

})
