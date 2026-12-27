import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { execFileSync } from 'child_process'
import { fileURLToPath } from 'url'
import wz from '../src/WZip.mjs'
import { makeZip, replaceName, getRejection, treeOf } from './tools/helpers.mjs'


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

})
