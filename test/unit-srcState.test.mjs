import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import wz from '../src/WZip.mjs'
import { has7z, isWsemiBefore, errMsg, snapOf, zipEntries } from './tools/helpers.mjs'


//規格來源: 規則帳本R15「壓縮來源之子資料夾讀不到狀態或內容時, 不得回成功而漏收其內容或漏檢其內之連結: 須reject, 且既有壓縮檔不變」
//來源之列舉由wsemi之fsTreeFolder為之: 早於1.9.128者把當下讀不到狀態之子資料夾列為空資料夾(壓縮檔缺其內容而回成功), 1.9.128起改為拋錯; 本檔依已安裝之wsemi版本自動啟用, 早於1.9.128者整組略過
//注入以替身令來源資料夾及其內各路徑之讀取類方法擲出錯誤, 逐次(第n次失敗一次)與持續(自第n次起一直失敗)各跑到不再命中為止
describe('srcState(wsemi 1.9.128起啟用: 之前之版本把讀不到狀態之子資料夾列為空資料夾)', function() {

    let fdTmp = './test/_tmp/srcState'
    let links = []

    before(function() {
        if (isWsemiBefore('1.9.128')) {
            this.skip() //理由見檔首
        }
        fs.rmSync(fdTmp, { recursive: true, force: true })
        fs.mkdirSync(fdTmp, { recursive: true })
    })

    after(function() {
        for (let link of links) {
            try {
                fs.rmdirSync(link) //只拆連結, 不動所指處
            }
            catch (err) {}
        }
        fs.rmSync(fdTmp, { recursive: true, force: true })
        try {
            fs.rmdirSync('./test/_tmp') //僅於已無其他測試暫存時移除
        }
        catch (err) {}
    })

    //mkCase, 建立一案之夾具: src(a.txt、sub/b.txt、sub/deep/c.txt)與來源外之資料夾ext, 內容與大小逐檔相異
    let mkCase = (name) => {
        let fd = `${fdTmp}/${name}`
        fs.mkdirSync(`${fd}/src/sub/deep`, { recursive: true })
        fs.mkdirSync(`${fd}/ext`, { recursive: true })
        fs.writeFileSync(`${fd}/src/a.txt`, 'a')
        fs.writeFileSync(`${fd}/src/sub/b.txt`, 'bb')
        fs.writeFileSync(`${fd}/src/sub/deep/c.txt`, 'ccc')
        fs.writeFileSync(`${fd}/ext/e.txt`, 'eeee')
        return { fd, src: `${fd}/src`, ext: `${fd}/ext` }
    }
    let full = ['src/ 0', 'src/a.txt 1', 'src/sub/ 0', 'src/sub/b.txt 2', 'src/sub/deep/ 0', 'src/sub/deep/c.txt 3']

    //listOf, 壓縮檔之項目名與解壓後大小(排序)
    let listOf = async (fp) => (await zipEntries(fp)).map((v) => `${v.filename} ${v.uncompressedSize}`).sort()

    //withFail, 執行fun期間使方法k對來源(fdSrc本身與其內路徑)之第n次呼叫(persist為true時自第n次起)擲出code; 回傳{ r, hits }
    let methods = ['lstatSync', 'statSync', 'readdirSync', 'realpathSync.native']
    let withFail = async (fdSrc, k, n, persist, code, fun) => {
        let [holder, key] = k === 'realpathSync.native' ? [fs.realpathSync, 'native'] : [fs, k]
        let real = holder[key]
        let root = path.resolve(fdSrc)
        let i = 0
        let hits = 0
        holder[key] = (p, ...args) => {
            let abs = path.resolve(String(p))
            if (abs === root || abs.startsWith(root + path.sep)) {
                i++
                if (persist ? i >= n : i === n) {
                    hits++
                    throw Object.assign(new Error(`${code}: injected, ${k} '${p}'`), { code, path: String(p) })
                }
            }
            return real(p, ...args)
        }
        try {
            let r = await fun().then((v) => ({ ok: v }), (err) => ({ err }))
            return { r, hits }
        }
        finally {
            holder[key] = real
        }
    }

    //sweep, 對各方法、兩種模式與錯誤碼逐次注入, 每次先把目標tar重置為既有內容(前一次可能已取代之), 再以judge(標籤, 結果)判定, 回傳各方法之命中次數
    let sweep = async (fdSrc, tar, fun, judge) => {
        let count = {}
        for (let k of methods) {
            count[k] = 0
            for (let [persist, codes] of [[false, ['EPERM', 'EBUSY', 'EMFILE']], [true, ['EPERM']]]) {
                for (let code of codes) {
                    for (let n = 1; ; n++) {
                        assert.ok(n < 500, `${k}: 逐次注入未收斂`)
                        fs.writeFileSync(tar, 'existing')
                        let { r, hits } = await withFail(fdSrc, k, n, persist, code, fun)
                        if (hits === 0) {
                            break
                        }
                        count[k]++
                        await judge(`${k} 第${n}次${persist ? '起' : ''} ${code}`, r)
                    }
                }
            }
        }
        return count
    }

    //規格: 任一次讀不到: reject者既有壓縮檔逐位元不變且無暫存; 回成功者內容須完整(不得少收); 列舉所致者之訊息為讀不到之固定訊息並帶錯誤碼
    it('SS01 mZip.zipFolder之來源子資料夾逐次讀不到時, reject而既有壓縮檔不變, 或內容完整', async function() {
        this.timeout(120000)
        let c = mkCase('ss01')
        let tar = `${c.fd}/o.zip`
        fs.writeFileSync(tar, 'existing')
        let before = snapOf(c.fd)
        let rejected = 0
        let unread = 0
        let count = await sweep(c.src, tar, () => wz.mZip.zipFolder(c.src, tar), async (label, r) => {
            if (r.err !== undefined) {
                rejected++
                assert.deepEqual(snapOf(c.fd), before, `${label}: 既有壓縮檔須不變且無暫存`)
                assert.ok(!errMsg(r.err).startsWith('operation failed'), `${label}: 列舉之原訊息須換為固定訊息`)
                assert.ok(!errMsg(r.err).includes('must not contain a link'), `${label}: 來源不含連結, 讀不到者不得說成含連結`)
                if (errMsg(r.err) === 'can not read the state of fpSrc') {
                    unread++
                    assert.equal(r.err.code, label.split(' ').at(-1), `${label}: 錯誤碼`)
                }
                return
            }
            assert.deepEqual(await listOf(tar), full, `${label}: 回成功者內容須完整`)
        })
        assert.ok(rejected > 0 && unread > 0, `${rejected}, ${unread}`)
        for (let k of ['lstatSync', 'readdirSync', ...(process.platform === 'win32' ? ['realpathSync.native'] : [])]) {
            assert.ok(count[k] > 0, `${k}: 注入未命中`)
        }
        await wz.mZip.zipFolder(c.src, tar)
        assert.deepEqual(await listOf(tar), full, '恢復後再執行')
    })

    //規格: 來源內有目錄連結者一律reject(R13); 檢查時讀不到其所在之子資料夾者亦不得放行(mZip會漏收、m7z會收進連結所指之內容)
    for (let [name, ext, fun] of [
        ['mZip.zipFolder', 'zip', (s, t) => wz.mZip.zipFolder(s, t)],
        ['m7z.zipFolder', '7z', (s, t) => wz.m7z.zipFolder(s, t)],
    ]) {
        it(`SS02 ${name}之來源子資料夾內有目錄連結而逐次讀不到時一律reject, 既有壓縮檔不變`, async function() {
            this.timeout(120000)
            if (ext === '7z' && !has7z()) {
                this.skip()
            }
            let c = mkCase(`ss02-${ext}`)
            try {
                fs.symlinkSync(path.resolve(c.ext), path.resolve(c.src, 'sub', 'link'), 'junction')
            }
            catch (err) {
                this.skip() //本機無建立連結之權限
            }
            links.push(`${c.src}/sub/link`)
            let tar = `${c.fd}/o.${ext}`
            fs.writeFileSync(tar, 'existing')
            let before = snapOf(c.fd)
            let count = await sweep(c.src, tar, () => fun(c.src, tar), async (label, r) => {
                assert.ok(r.err !== undefined, `${label}: 應reject`)
                assert.deepEqual(snapOf(c.fd), before, `${label}: 既有壓縮檔須不變且無暫存`)
            })
            assert.ok(count.lstatSync > 0 && count.readdirSync > 0, JSON.stringify(count))
        })
    }

})
