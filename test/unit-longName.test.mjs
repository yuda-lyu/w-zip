import fs from 'fs'
import path from 'path'
import assert from 'assert'
import wz from '../src/WZip.mjs'
import { has7z, getRejection, run7z, zipEntries } from './tools/helpers.mjs'


//規格來源: 主控派工zp1324缺陷Zd1(目標名稱長時暫存名超過檔案系統名稱上限而reject, 原生錯誤帶路徑): 暫存與備份名取目標名稱之前段再接後綴, 截斷後仍唯一且合於既有殘留名稱規則(.wzip-tmp-、.wzip-old-)
//名稱上限: NTFS為255個UTF-16單位, ext4為255位元組; 本案之中文與emoji名稱於NTFS為合法(單位數≤255)而位元組數遠超255
describe('longName', function() {

    let fdTmp = './test/_tmp/longName'
    let fpSrc = `${fdTmp}/a.txt`
    let fdSrc = `${fdTmp}/srcTree`

    //listWzip, 列出資料夾內暫存或備份(名稱含.wzip-)之項目
    let listWzip = (fd) => fs.readdirSync(fd).filter((v) => v.includes('.wzip-'))

    //names, 目標檔名之案例: [說明, 名稱]
    let withExt = (ch, unitPer, n, ext) => ch.repeat(Math.floor((n - ext.length) / unitPer)) + ext
    let names = {
        '200字元': withExt('a', 1, 200, '.zip'),
        '215字元': withExt('b', 1, 215, '.zip'),
        '234字元': withExt('c', 1, 234, '.zip'),
        '255字元(上限)': withExt('d', 1, 255, '.zip'),
        '中文251字元加副檔名': withExt('中', 1, 255, '.zip'),
        'emoji(代理對)': withExt('😀', 2, 254, '.zip'),
    }

    before(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        fs.mkdirSync(`${fdSrc}/sub`, { recursive: true })
        fs.writeFileSync(fpSrc, 'long-name-content')
        fs.writeFileSync(`${fdSrc}/sub/b.txt`, 'b')
    })

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        try {
            fs.rmdirSync('./test/_tmp') //僅於已無其他測試暫存時移除
        }
        catch (err) {}
    })

    //recordTemps, 執行fun期間記錄建立之暫存資料夾名稱
    let recordTemps = async (fun) => {
        let mkdir0 = fs.mkdirSync
        let temps = []
        fs.mkdirSync = (p, ...a) => {
            if (path.basename(String(p)).includes('.wzip-tmp-')) {
                temps.push(path.basename(String(p)))
            }
            return mkdir0(p, ...a)
        }
        try {
            await fun()
        }
        finally {
            fs.mkdirSync = mkdir0
        }
        return temps
    }

    //assertTempName, 暫存名稱: 目標名稱前段+後綴, UTF-8位元組數不超過255, 不含半個代理對, 保留.wzip-tmp-識別
    let assertTempName = (temp, name) => {
        assert.ok(Buffer.byteLength(temp) <= 255, `temp name ${Buffer.byteLength(temp)} bytes`)
        //截斷須用滿上限: ASCII名稱須截斷者, 暫存名恰為255位元組
        let suffixLen = Buffer.byteLength(temp) - temp.lastIndexOf('.wzip-tmp-')
        if (/^[ -~]*$/.test(name) && name.length + suffixLen > 255) {
            assert.strict.equal(Buffer.byteLength(temp), 255)
        }
        assert.ok(temp.isWellFormed(), 'temp name has a lone surrogate')
        let m = /^([^]*)\.wzip-tmp-\d+-\d+-[0-9a-z]+$/.exec(temp)
        assert.ok(m, temp)
        assert.ok(m[1].length > 0 && name.startsWith(m[1]), temp)
    }

    for (let [label, name] of Object.entries(names)) {

        describe(label, function() {

            let fd = `${fdTmp}/${label.replace(/[^0-9A-Za-z]/g, '')}-${name.length}-${name.codePointAt(0)}`

            before(function() {
                fs.mkdirSync(fd, { recursive: true })
            })

            it(`L01 mZip.zipFile成功且內容正確, 暫存名不超過255位元組`, async function() {
                let fp = `${fd}/${name}`
                let temps = await recordTemps(() => wz.mZip.zipFile(fpSrc, fp))
                assert.strict.equal(temps.length, 1)
                assertTempName(temps[0], name)
                assert.strict.deepEqual((await zipEntries(fp)).map((v) => v.filename), ['a.txt'])
                assert.strict.deepEqual(listWzip(fd), [])
                fs.rmSync(fp)
            })

            it(`L02 mZip.zipFolder成功且取代既有目標`, async function() {
                let fp = `${fd}/${name}`
                fs.writeFileSync(fp, 'existing')
                assert.ok(String(await wz.mZip.zipFolder(fdSrc, fp)).startsWith('done: '))
                assert.strict.deepEqual((await zipEntries(fp)).filter((v) => !v.directory).map((v) => v.filename), ['srcTree/sub/b.txt'])
                assert.strict.deepEqual(listWzip(fd), [])
                fs.rmSync(fp)
            })

            it(`L03 m7z.zipFile成功且7-Zip驗證通過`, async function() {
                if (!has7z()) {
                    this.skip()
                }
                let fp = `${fd}/${name.slice(0, -4)}.zip`
                await wz.m7z.zipFile(fpSrc, fp)
                assert.strict.equal(run7z(['t', path.resolve(fp)]).code, 0)
                assert.strict.deepEqual(listWzip(fd), [])
                fs.rmSync(fp)
            })

        })

    }

    it('L04 解壓至255字元之資料夾名成功(暫存與備份名皆截斷)', async function() {
        let fd = `${fdTmp}/l04`
        fs.mkdirSync(fd, { recursive: true })
        let fpZip = `${fd}/in.zip`
        await wz.mZip.zipFolder(fdSrc, fpZip)
        let fdOut = `${fd}/${'e'.repeat(255)}`
        await wz.mZip.unzip(fpZip, fdOut)
        assert.strict.equal(fs.readFileSync(`${fdOut}/srcTree/sub/b.txt`, 'utf8'), 'b')
        fs.writeFileSync(`${fdOut}/keep.txt`, 'keep')
        let renamed = []
        let rename0 = fs.renameSync
        fs.renameSync = (a, b) => {
            renamed.push(path.basename(String(b)))
            return rename0(a, b)
        }
        try {
            await wz.mZip.unzip(fpZip, fdOut)
        }
        finally {
            fs.renameSync = rename0
        }
        assert.ok(!fs.existsSync(`${fdOut}/keep.txt`)) //整個取代
        let olds = renamed.filter((v) => v.includes('.wzip-old-'))
        assert.strict.equal(olds.length, 1)
        assert.ok(Buffer.byteLength(olds[0]) <= 255, olds[0])
        assert.ok(olds[0].startsWith('eee'))
        assert.strict.deepEqual(listWzip(fd), [])
    })

    it('L05 同一長名稱目標之並行壓縮, 暫存名互不相同', async function() {
        let fd = `${fdTmp}/l05`
        fs.mkdirSync(fd, { recursive: true })
        let fp = `${fd}/${'f'.repeat(251)}.zip`
        let temps = await recordTemps(() => Promise.all([0, 1, 2, 3, 4].map(() => wz.mZip.zipFile(fpSrc, fp))))
        assert.strict.equal(temps.length, 5)
        assert.strict.equal(new Set(temps).size, 5)
        assert.strict.deepEqual(listWzip(fd), [])
    })

    //refHead, 新舊對拍之參考算法(改版前之自寫實作): 自頭依碼位累加UTF-8位元組數, 超過n即停
    let refHead = (s, n) => {
        let out = ''
        let size = 0
        for (let c of s) {
            size += Buffer.byteLength(c)
            if (size > n) {
                break
            }
            out += c
        }
        return out
    }

    it('L07 暫存名之目標名部分逐值同改版前之逐碼位算法(R5): 恰等於上限、上限±1、多位元組跨界線、組合字元、孤立代理碼元、長中文與emoji', async function() {
        let fd = `${fdTmp}/l07`
        fs.mkdirSync(fd, { recursive: true })
        //後綴位元組數為31+行程id位數(隨機碼6碼), 故目標名之上限為224-行程id位數; 各名稱之界線落在上限附近(隨機碼偶短於6碼時只使界線位移, 參考算法仍以實際後綴計)
        let n = 224 - String(process.pid).length
        let heads = [
            'a'.repeat(n - 5), //加.zip後恰n-1位元組
            'a'.repeat(n - 4), //恰n
            'a'.repeat(n - 3), //n+1
            'a'.repeat(n - 1) + '中', //3位元組跨界線
            'a'.repeat(n - 3) + '中', //3位元組恰填滿
            'a'.repeat(n - 2) + '😀', //4位元組跨界線
            'a'.repeat(n - 1) + 'é', //組合字元之基底與附加符號跨界線(以碼位為界)
            'a'.repeat(n - 2) + '\uD800', //孤立高代理以3位元組計
            'a'.repeat(n - 2) + '\uDC00', //孤立低代理以3位元組計
            '\uDC00\uD800'.repeat(37) + 'a',
            '中'.repeat(84),
            '😀'.repeat(60),
            '👨‍👩‍👧'.repeat(12),
        ]
        let nCut = 0
        let nKeep = 0
        for (let [i, head] of heads.entries()) {
            let name = `${head}.zip`
            let fp = `${fd}/${name}`
            let temps = await recordTemps(() => wz.mZip.zipFile(fpSrc, fp))
            assert.strict.equal(temps.length, 1)
            let stem = temps[0].slice(0, temps[0].lastIndexOf('.wzip-tmp-'))
            let suffix = temps[0].slice(stem.length)
            let exp = refHead(name, 255 - Buffer.byteLength(suffix))
            assert.strict.equal(stem, exp, `案${i}`)
            if (exp === name) {
                nKeep++
            }
            else {
                nCut++
            }
            fs.rmSync(fp)
        }
        assert.ok(nCut >= 8 && nKeep >= 1, `須同時有截短與不截短之案(截短${nCut}, 原樣${nKeep})`)
        assert.strict.deepEqual(listWzip(fd), [])
    })

    //既有行為之邊界案(改版前後皆通過)
    it('L06 超過名稱上限(256字元)之目標reject且無暫存殘留', async function() {
        let fd = `${fdTmp}/l06`
        fs.mkdirSync(fd, { recursive: true })
        let err = await getRejection(wz.mZip.zipFile(fpSrc, `${fd}/${'g'.repeat(252)}.zip`))
        assert.ok(err)
        assert.strict.deepEqual(fs.readdirSync(fd), [])
    })

})
