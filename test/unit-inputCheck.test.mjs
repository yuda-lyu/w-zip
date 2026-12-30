import fs from 'fs'
import path from 'path'
import vm from 'vm'
import assert from 'assert'
import wz from '../src/WZip.mjs'
import { has7z, buildSrcTree, zipEntries, getRejection, errMsg, treeOf, assertSameTree, snapOf } from './tools/helpers.mjs'


//規格來源: 主控派工(排程第951項)高1與A類Z1、Z10、Z11、Z12; 跨套件規格〈輸入參數之檢測機制〉K3(opt給了而非預期之輸入: 影響加密與否、輸出口徑之鍵給了而無效即拒絕)、K9(訊息不回顯輸入值)、V4(opt須為一般物件)、V17(檢測先於任何副作用)
describe('inputCheck', function() {

    let fdTmp = './test/_tmp/inputCheck'
    let fdSrc = `${fdTmp}/srcTree`
    let fpTxt = `${fdSrc}/a.txt`
    let fpZip = `${fdTmp}/base.zip`
    let fp7z = `${fdTmp}/base.7z`
    let fpZipPw = `${fdTmp}/basePw.zip`
    let fpZipPwNull = `${fdTmp}/basePwNull.zip` //以字串'null'為密碼加密
    let fp7zPwNull = `${fdTmp}/basePwNull.7z` //以字串'null'為密碼加密
    let pw = 'abc'

    let MSG_PW = 'invalid opt.pw: must be a string'
    let MSG_OPT = 'invalid opt: must be a readable object'
    let MSG_LEVEL = 'invalid opt.level: must be an integer from 0 to 9'
    let MSG_TYPE = `invalid opt.type: must be 'text' or 'u8'`

    //listWzip, 列出資料夾內暫存或備份(名稱含.wzip-)之項目
    let listWzip = (fd) => fs.readdirSync(fd).filter((v) => v.includes('.wzip-'))

    before(async function() {
        this.timeout(60000)
        fs.rmSync(fdTmp, { recursive: true, force: true })
        buildSrcTree(fdSrc)
        await wz.mZip.zipFolder(fdSrc, fpZip)
        await wz.mZip.zipFolder(fdSrc, fpZipPw, { pw })
        await wz.mZip.zipFolder(fdSrc, fpZipPwNull, { pw: 'null' })
        if (has7z()) {
            await wz.m7z.zipFolder(fdSrc, fp7z)
            await wz.m7z.zipFolder(fdSrc, fp7zPwNull, { pw: 'null' })
        }
        else {
            fs.writeFileSync(fp7z, 'placeholder') //未安裝7-Zip(如非Windows)時僅供「入口拒絕於起7z之前」之案當來源檔案, 這些案不執行7z
        }
    })

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        try {
            fs.rmdirSync('./test/_tmp') //僅於已無其他測試暫存時移除
        }
        catch (err) {}
    })

    //entries, 以(目標, opt)呼叫之入口; 目標一律位於尚不存在之上層資料夾內, 以驗「檢測先於任何副作用」(V17: 不建上層資料夾、不留暫存)
    let entries = {
        'mZip.zipFile': { tar: 'out.zip', fun: (t, opt) => wz.mZip.zipFile(fpTxt, t, opt) },
        'mZip.zipFolder': { tar: 'out.zip', fun: (t, opt) => wz.mZip.zipFolder(fdSrc, t, opt) },
        'mZip.unzip': { tar: 'out', fun: (t, opt) => wz.mZip.unzip(fpZip, t, opt) },
        'm7z.zipFile': { tar: 'out.7z', is7z: true, fun: (t, opt) => wz.m7z.zipFile(fpTxt, t, opt) },
        'm7z.zipFolder': { tar: 'out.7z', is7z: true, fun: (t, opt) => wz.m7z.zipFolder(fdSrc, t, opt) },
        'm7z.unzip': { tar: 'out', is7z: true, fun: (t, opt) => wz.m7z.unzip(fp7z, t, opt) },
    }

    //runBad, 對每個入口以opt呼叫須reject為msg, 且無副作用: 上層資料夾未被建立; opt之檢測先於起7z, 故m7z各入口於未安裝7-Zip時亦執行(來源為placeholder)
    let runBad = async (id, opt, msg, label) => {
        for (let [name, e] of Object.entries(entries)) {
            let fd = `${fdTmp}/${id}/${name}`
            let t = `${fd}/newup/${e.tar}`
            let err = await getRejection(e.fun(t, opt))
            assert.strict.equal(err, msg, `${name} ${label}`) //參數檢測類一律reject為固定字串(輸入參數之檢測機制V16, 與路徑與來源類之通道一致)
            assert.strict.equal(typeof err, 'string', `${name} ${label}`)
            assert.ok(!fs.existsSync(`${fd}/newup`), `${name} ${label} 不得建立上層資料夾`)
            assert.ok(!fs.existsSync(fd) || listWzip(fd).length === 0, `${name} ${label} 不得留暫存`)
        }
    }

    describe('opt.pw', function() {

        //規格: K3 pw決定是否加密, 未給(undefined、null)取'', 即不加密
        it('IC01 pw未給、undefined、null時壓縮檔不加密(取空字串)', async function() {
            this.timeout(60000)
            let fd = `${fdTmp}/ic01`
            let rows = [['undef', undefined], ['null', null], ['empty', '']]
            for (let [k, v] of rows) {
                await wz.mZip.zipFile(fpTxt, `${fd}/f_${k}.zip`, { pw: v })
                await wz.mZip.zipFolder(fdSrc, `${fd}/d_${k}.zip`, { pw: v })
                for (let fp of [`${fd}/f_${k}.zip`, `${fd}/d_${k}.zip`]) {
                    let es = (await zipEntries(fp)).filter((e) => !e.directory)
                    assert.ok(es.length > 0 && es.every((e) => !e.encrypted), fp)
                }
            }
            await wz.mZip.zipFile(fpTxt, `${fd}/f_none.zip`)
            assert.ok((await zipEntries(`${fd}/f_none.zip`)).every((e) => !e.encrypted))
            await wz.mZip.zipFile(fpTxt, `${fd}/f_noopt.zip`, null)
            assert.ok((await zipEntries(`${fd}/f_noopt.zip`)).every((e) => !e.encrypted))
        })

        //規格: 同上, m7z之null不得被組成'-pnull'而以字串"null"加密
        it('IC02 m7z之pw為undefined、null時壓縮檔不加密(不得以字串null為密碼)', async function() {
            if (!has7z()) {
                this.skip()
            }
            this.timeout(60000)
            let fd = `${fdTmp}/ic02`
            for (let [k, v] of [['undef', undefined], ['null', null]]) {
                let fp = `${fd}/f_${k}.7z`
                await wz.m7z.zipFile(fpTxt, fp, { pw: v })
                await wz.m7z.unzip(fp, `${fd}/of_${k}`) //未給密碼即可解壓: 不加密
                assert.strict.deepEqual(treeOf(`${fd}/of_${k}`), ['a.txt'], k)
                let fp2 = `${fd}/d_${k}.zip`
                await wz.m7z.zipFolder(fdSrc, fp2, { pw: v })
                let es = (await zipEntries(fp2)).filter((e) => !e.directory)
                assert.ok(es.length > 0 && es.every((e) => !e.encrypted), k)
            }
        })

        //規格: 同上, 解壓時null與undefined為未給密碼, 不得被當成字串"null"(以字串null為密碼加密之檔, 解壓時pw為null須失敗)
        it('IC03 解壓時pw為null不得被當成字串null', async function() {
            this.timeout(60000)
            let fd = `${fdTmp}/ic03`
            assert.ok(await getRejection(wz.mZip.unzip(fpZipPwNull, `${fd}/z1`, { pw: null })))
            assert.ok(await getRejection(wz.mZip.unzip(fpZipPwNull, `${fd}/z2`)))
            assert.ok(await getRejection(wz.mZip.readEntry(fpZipPwNull, 'srcTree/a.txt', { pw: null })))
            await wz.mZip.unzip(fpZipPwNull, `${fd}/z3`, { pw: 'null' }) //字串null為正確密碼
            assertSameTree(fdSrc, `${fd}/z3/srcTree`)
            if (has7z()) {
                assert.ok(await getRejection(wz.m7z.unzip(fp7zPwNull, `${fd}/s1`, { pw: null })))
                assert.ok(await getRejection(wz.m7z.unzip(fp7zPwNull, `${fd}/s2`)))
                await wz.m7z.unzip(fp7zPwNull, `${fd}/s3`, { pw: 'null' })
                assertSameTree(fdSrc, `${fd}/s3/srcTree`)
            }
        })

        //規格: K3例外(決定是否加密)給了而非字串即拒絕, 訊息固定(K9), 先於任何副作用(V17)
        it('IC04 pw給了而非字串時各入口reject, 訊息固定且無副作用', async function() {
            this.timeout(120000)
            let bads = [['0', 0], ['false', false], ['true', true], ['123', 123], ['NaN', NaN], ['obj', {}], ['arr', []], ['fn', () => 'x'], ['wrapper', Object('abc')], ['bigint', 1n], ['symbol', Symbol('x')]]
            for (let [label, v] of bads) {
                await runBad('ic04', { pw: v }, MSG_PW, `pw=${label}`)
            }
        })

        //規格: README〈Breaking changes〉「含NUL字元之密碼, m7z於建立任何項目之前拒絕」; mZip之密碼不經執行檔, 照常使用
        it('IC14 m7z之pw含NUL字元時reject固定訊息且無副作用, mZip照常加密', async function() {
            this.timeout(60000)
            for (let v of ['\0', 'a\0b', 'abc\0']) {
                for (let [name, e] of Object.entries(entries).filter(([, e]) => e.is7z)) {
                    let fd = `${fdTmp}/ic14/${name}`
                    let err = await getRejection(e.fun(`${fd}/newup/${e.tar}`, { pw: v }))
                    assert.strict.equal(err, 'invalid opt.pw: must not contain a NUL character', name)
                    assert.ok(!fs.existsSync(fd), name)
                }
            }
            await wz.mZip.zipFile(fpTxt, `${fdTmp}/ic14/o.zip`, { pw: 'a\0b' })
            assert.ok((await wz.mZip.readEntry(`${fdTmp}/ic14/o.zip`, 'a.txt', { pw: 'a\0b' })).startsWith('w-zip'))
            assert.ok(await getRejection(wz.mZip.readEntry(`${fdTmp}/ic14/o.zip`, 'a.txt', { pw: 'a' })))
        })

        //規格: readEntry之pw亦同(非字串reject, null取預設)
        it('IC05 readEntry之pw: 非字串reject, null為未給', async function() {
            for (let v of [0, false, true, 123, Number.NaN, 1n, Symbol('x'), () => 'x', {}, [], Object('abc')]) {
                let err = await getRejection(wz.mZip.readEntry(fpZip, 'srcTree/a.txt', { pw: v }))
                assert.strict.equal(err, MSG_PW, String(typeof v)) //固定字串(V16)
            }
            assert.ok((await wz.mZip.readEntry(fpZip, 'srcTree/a.txt', { pw: null })).startsWith('w-zip'))
            assert.ok((await wz.mZip.readEntry(fpZipPw, 'srcTree/a.txt', { pw })).startsWith('w-zip'))
        })

        //規格: K9 訊息不回顯輸入值
        it('IC06 reject訊息不含輸入值', async function() {
            this.timeout(60000)
            let leak = {
                toString() {
                    return 'LEAK-SENTINEL-pw'
                },
                valueOf() {
                    return 'LEAK-SENTINEL-pw'
                },
            }
            for (let v of [leak, 987654321, Object('LEAK-SENTINEL-pw')]) {
                for (let [name, e] of Object.entries(entries)) {
                    let m = errMsg(await getRejection(e.fun(`${fdTmp}/ic06/${name}/${e.tar}`, { pw: v })))
                    assert.ok(!m.includes('LEAK-SENTINEL') && !m.includes('987654321'), `${name}: ${m}`)
                }
                let m2 = errMsg(await getRejection(wz.mZip.readEntry(fpZip, 'srcTree/a.txt', { pw: v })))
                assert.ok(!m2.includes('LEAK-SENTINEL') && !m2.includes('987654321'), m2)
            }
        })

    })

    describe('opt本身與opt.level', function() {

        //規格: V4 opt須為一般物件; undefined、null為未給; 給了而非一般物件(讀嚴格鍵之函數)即拒絕
        it('IC07 opt非一般物件時各入口reject, undefined與null為未給', async function() {
            this.timeout(120000)
            for (let [label, v] of [['arr', []], ['str', 'abc'], ['num', 5], ['true', true], ['fn', () => 1]]) {
                await runBad('ic07', v, MSG_OPT, `opt=${label}`)
                let err = await getRejection(wz.mZip.readEntry(fpZip, 'srcTree/a.txt', v))
                assert.strict.equal(err, MSG_OPT, `readEntry opt=${label}`)
            }
            for (let [label, v] of [['undef', undefined], ['null', null], ['obj', {}], ['nullProto', Object.create(null)]]) {
                await wz.mZip.zipFile(fpTxt, `${fdTmp}/ic07ok/${label}.zip`, v)
                assert.ok((await wz.mZip.readEntry(fpZip, 'srcTree/a.txt', v)).startsWith('w-zip'), label)
            }
        })

        //規格: level為0至9之整數(依輸入參數之檢測機制: 整數類之數字字串亦收, 轉為數值使用); 無效即拒絕, 訊息固定, 先於任何副作用
        it('IC08 level無效時各入口(壓縮)reject, 訊息固定且無副作用', async function() {
            this.timeout(120000)
            let bads = [['-1', -1], ['10', 10], ['abc', 'abc'], ['5.5', 5.5], ['true', true], ['obj', {}], ['NaN', NaN], ['Inf', Infinity], ['empty', ''], ['bigint', 5n]]
            for (let [label, v] of bads) {
                for (let [name, e] of Object.entries(entries)) {
                    if (name.endsWith('unzip')) {
                        continue
                    }
                    let fd = `${fdTmp}/ic08/${label}/${name}`
                    let err = await getRejection(e.fun(`${fd}/newup/${e.tar}`, { level: v }))
                    assert.strict.equal(err, MSG_LEVEL, `${name} level=${label}`)
                    assert.ok(!fs.existsSync(`${fd}/newup`), `${name} level=${label} 不得建立上層資料夾`)
                }
            }
        })

        //規格: level之null、undefined為未給取預設; 數字字串為有效整數(轉為數值); 0與9之邊界
        it('IC09 level為null、undefined取預設, 數字字串與邊界值可壓縮', async function() {
            this.timeout(120000)
            let fd = `${fdTmp}/ic09`
            let n = 0
            for (let v of [null, undefined, 0, 9, '0', '9', '5', 5]) {
                let fp = `${fd}/z${n++}.zip`
                await wz.mZip.zipFile(fpTxt, fp, { level: v })
                assert.ok((await zipEntries(fp)).length === 1, String(v))
                await wz.mZip.zipFolder(fdSrc, `${fd}/d${n}.zip`, { level: v })
                if (has7z()) {
                    await wz.m7z.zipFile(fpTxt, `${fd}/s${n}.7z`, { level: v })
                    await wz.m7z.zipFolder(fdSrc, `${fd}/t${n}.7z`, { level: v })
                }
            }
            //level '0'(字串)須與數字0同為不壓縮: 檔案大小大於level 9
            await wz.mZip.zipFile(fpTxt, `${fd}/l0.zip`, { level: '0' })
            await wz.mZip.zipFile(fpTxt, `${fd}/l9.zip`, { level: '9' })
            assert.ok(fs.statSync(`${fd}/l0.zip`).size > fs.statSync(`${fd}/l9.zip`).size)
        })

    })

    describe('readEntry之filename與opt.type', function() {

        //規格: filename為必須參數, 須為非空之原始字串(包裝物件亦拒)
        it('IC10 filename非字串、空字串或包裝物件時reject', async function() {
            for (let v of [undefined, null, '', 123, {}, [], Object('srcTree/a.txt')]) {
                let err = await getRejection(wz.mZip.readEntry(fpZip, v))
                assert.strict.equal(err, 'invalid filename', String(typeof v))
            }
        })

        //規格: JSDoc opt.type可選'text'或'u8', 預設'text'; null為未給取預設, 其他無效值reject
        it('IC11 type之null、undefined取預設text, 無效值reject', async function() {
            let nm = 'srcTree/a.txt'
            for (let v of [undefined, null, 'text']) {
                let r = await wz.mZip.readEntry(fpZip, nm, { type: v })
                assert.strict.equal(typeof r, 'string', String(v))
            }
            let u8 = await wz.mZip.readEntry(fpZip, nm, { type: 'u8' })
            assert.ok(u8 instanceof Uint8Array)
            for (let v of ['bad', 'TEXT', '', 0, false, true, 123, {}, []]) {
                let err = await getRejection(wz.mZip.readEntry(fpZip, nm, { type: v }))
                assert.strict.equal(err, MSG_TYPE, JSON.stringify(v))
            }
        })

    })

    describe('二進位來源之判定', function() {

        //規格: 來源可為Buffer、Uint8Array; 跨realm之Uint8Array(vm、iframe)亦為Uint8Array; 偽造Symbol.toStringTag之物件與陣列不是
        it('IC12 listEntries與readEntry收Buffer與跨realm之Uint8Array, 拒偽造標籤之物件', async function() {
            let buf = fs.readFileSync(fpZip)
            let u8Other = vm.runInNewContext('Uint8Array').from(buf)
            assert.ok(!(u8Other instanceof Uint8Array), '夾具: 跨realm之Uint8Array不是本realm之Uint8Array實例')
            for (let [label, src] of [['buffer', buf], ['u8', new Uint8Array(buf)], ['cross-realm', u8Other]]) {
                let es = await wz.mZip.listEntries(src)
                assert.ok(es.some((e) => e.filename === 'srcTree/a.txt'), label)
                assert.ok((await wz.mZip.readEntry(src, 'srcTree/a.txt')).startsWith('w-zip'), label)
            }
            let fake = { [Symbol.toStringTag]: 'Uint8Array', length: 4 }
            for (let src of [fake, Array.from(buf.subarray(0, 8)), 123, null, undefined, {}]) {
                assert.strict.equal(await getRejection(wz.mZip.listEntries(src)), 'invalid src', String(src))
                assert.strict.equal(await getRejection(wz.mZip.readEntry(src, 'x')), 'invalid src', String(src))
            }
        })

    })

    describe('來源為連結', function() {

        //mkDangling, 建立懸空之目錄連結(junction), 無建立權限時回傳null
        let mkDangling = (fd) => {
            let real = path.resolve(fd, 'real')
            let link = path.resolve(fd, 'dangling')
            fs.mkdirSync(real, { recursive: true })
            try {
                fs.symlinkSync(real, link, 'junction')
            }
            catch (err) {
                return null
            }
            fs.rmSync(real, { recursive: true, force: true })
            return link
        }

        //規格: 來源檢查以wsemi之fsExists(lstat)＋fsIsFile、fsIsFolder(只認一般檔案與實體資料夾本身); 懸空連結為「存在而非檔案」, 訊息為is not file／folder(原為existsSync跟隨連結而回invalid path)
        it('IC13 來源為懸空連結時回「不是檔案／資料夾」之訊息', async function() {
            let link = mkDangling(`${fdTmp}/ic13`)
            if (link === null) {
                this.skip()
            }
            assert.strict.equal(await getRejection(wz.mZip.zipFile(link, `${fdTmp}/ic13/o.zip`)), 'path of source is not file')
            assert.strict.equal(await getRejection(wz.mZip.zipFolder(link, `${fdTmp}/ic13/o.zip`)), 'path of source is not folder')
            assert.strict.equal(await getRejection(wz.mZip.unzip(link, `${fdTmp}/ic13/o`)), 'path of source is not file')
            assert.strict.equal(await getRejection(wz.mZip.listEntries(link)), 'path of source is not file')
            assert.strict.equal(await getRejection(wz.mZip.readEntry(link, 'x')), 'path of source is not file')
            if (has7z()) {
                assert.strict.equal(await getRejection(wz.m7z.zipFile(link, `${fdTmp}/ic13/o.7z`)), 'path of source is not file')
                assert.strict.equal(await getRejection(wz.m7z.zipFolder(link, `${fdTmp}/ic13/o.7z`)), 'path of source is not folder')
                assert.strict.equal(await getRejection(wz.m7z.unzip(link, `${fdTmp}/ic13/o`)), 'path of source is not file')
            }
            assert.ok(fs.lstatSync(link), '連結本身不被變動') //lstat不拋錯
            assert.ok(!fs.existsSync(`${fdTmp}/ic13/o.zip`) && !fs.existsSync(`${fdTmp}/ic13/o`), '無輸出')
            assert.strict.deepEqual(Object.keys(snapOf(`${fdTmp}/ic13`)).sort(), ['dangling'])
        })

    })

})
