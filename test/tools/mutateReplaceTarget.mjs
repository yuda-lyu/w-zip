import fs from 'fs'
import path from 'path'
import { spawn, spawnSync } from 'child_process'


//mutateReplaceTarget, 路徑判定(路徑內判定、同一路徑判定、檔案識別判定、壓縮檔內項目名、交給7z之路徑)、讀不到狀態(目標、來源)、解壓項目之位置重複、還原與殘留之變異驗證: 於test/_tmp/mutRt/<編號>/建立src/、test/tools/與所需測試檔之複本(鏡像根), 於複本之src/植入單點變異後以該根為工作目錄執行測試, 彙整轉紅之測試編號, 每個變異版都應至少使一條測試轉紅
//用法: node test/tools/mutateReplaceTarget.mjs [變異編號, 例如M1; 可多個以逗號分隔], 結果印至標準輸出; 跑變異前先以未改之src/跑所用之各組測試, 有紅即中止(鑑別力不成立)
//給--src=<資料夾>時改以該資料夾之原始碼(不植入變異)執行全部各組測試, 用以取得修前結果, 例如: node test/tools/mutateReplaceTarget.mjs --src=./tmp/pre/src
//每個鏡像根逾時180秒或總大小逾200MB即終止其行程樹; src/之內容修改後樣式可能不再命中而丟出錯誤, 須同步更新樣式
process.chdir(path.resolve(import.meta.dirname, '../..'))

let fdMut = './test/_tmp/mutRt'
let mocha = path.resolve('node_modules/mocha/bin/mocha.js')
let timeoutMs = 180000
let maxBytes = 200 * 1024 * 1024

let core = `return isPathInside(fd, p, { includeSelf: true })`
let site1 = `        if (isSameOrInside(c, t)) {\n            return 'unsafe fpTar'\n        }\n`
let site2 = `        if (isSameOrInside(s, t)) {\n            return 'unsafe fpTar'\n        }\n`
let site3 = `!fdTempFrames.some((fdTemp) => isSameOrInside(p, fdTemp))`
let site4 = `            .filter((p) => isSameOrInside(p, fdSrc))\n`
let sameTar = `path.relative(fpTarFrame, p) !== ''`
let frames = `[[fpTarAbs, fpSrcAbs, cwd], [realPathOf(fpTarAbs), realPathOf(fpSrcAbs), realPathOf(cwd)]]`
let src7z = `path.resolve(fpSrc), //`
let bnRoot = `let bn = path.basename(path.resolve(fpSrc))`
let bnEmpty = `if (bn !== '') {`
let bnFile = `addFile(zipWriter, path.basename(path.resolve(fpSrc)), fpSrc)`
let restore = `    if (error || kind === 'none') {\n        return !renameNative(fpOld, fpFinal).error\n    }\n`
let codesUp = `let CODES_UP = ['ENOENT', 'ENOTDIR', 'EISDIR']`
let unz7z = `path.resolve(fpSrc),\n                '-o'`
let srcThrow = `return chkFsResult({ error: err }, MSG_SRC_STATE) //恆拋錯`
let srcKind = `return chkFsResult(fsGetEntryKind(p), MSG_SRC_STATE) !== 'folder'`
let noForm = `            if (err.code === 'EISDIR') {\n                hasNoForm = true\n            }\n`
let unread = `            if (!CODES_UP.includes(err.code) && !hasNoForm) {\n`
let byId = `    return layersOf(p).some((v) => fsIsSameFile(v, fd))`
let tarInSrc = `    if (isSameOrInsideById(fpTarAbs, fpSrc) && !isSameOrInside(inFrame(fpTarAbs, fpSrcAbs), fpSrcAbs)) {\n        return 'unsafe fpTar'\n    }\n`
let addLeft = `if (leftovers.length > 0 && Object.isExtensible(err)) {`
let noLink = `        return removeQuiet(fpOld, false)\n    }\n    catch (err) {\n        return false\n    }`
let other = `return linkKind === 'none' && !isFolder && chkFsResult(fsGetEntryKind(p), MSG_SRC_STATE) === 'other'`
let flag = `{ flag: raws.get(name) === raw ? 'w' : 'wx' }`
let rootEntry = `            if (isFolder) {\n                return\n            }\n            throw MSG_ENTRY_NAME\n`
let temps7z = `return [landing, ...listTempFrames(fdSrc)]`
let dup7z = `if (!group.some((v) => v.name === name && v.isFolder === isFolder)) {`

//specs, 測試組: 測試檔與mocha之--grep(空字串為整檔)
let specs = {
    rt: { files: ['unit-replaceTarget.test.mjs'], grep: '' },
    zipTar: { files: ['unit-mZip.test.mjs'], grep: 'TG0[89]|TG10' },
    src7z: { files: ['unit-m7z.test.mjs'], grep: 'TG0[89]|MZ18' },
    zipName: { files: ['unit-mZip.test.mjs'], grep: 'ZF14|ZD02|ZD1[12]' },
    unz7z: { files: ['unit-m7z.test.mjs'], grep: 'MZ11|MZ19|MZ20' },
    inCheck: { files: ['unit-inputCheck.test.mjs'], grep: '' },
    tkind: { files: ['unit-targetKind.test.mjs'], grep: '' },
    alias: { files: ['unit-pathAlias.test.mjs'], grep: '' },
    land: { files: ['unit-m7z.test.mjs'], grep: 'MZ21' },
    srcLinks: { files: ['unit-srcLinks.test.mjs'], grep: '' },
    srcList: { files: ['unit-zipStream.test.mjs'], grep: 'ER08' },
    entry: { files: ['unit-mZip.test.mjs'], grep: 'UZ' },
    entry7z: { files: ['unit-m7z.test.mjs'], grep: 'MZ2[2-5]' },
    busy: { files: ['unit-busyTarget.test.mjs'], grep: 'B08|B12' },
    long: { files: ['unit-longName.test.mjs'], grep: '' },
}

//mutants, 名稱 -> [檔名, 樣式, 取代文, 測試組(未給為rt)]
let mutants = {
    'M1-回到前綴判定': ['replaceTarget.mjs', core, `let rel = path.relative(fd, p)\n    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))`],
    'M2-拿掉同一路徑(includeSelf)': ['replaceTarget.mjs', core, `return isPathInside(fd, p)`],
    'M3-拿掉isPathInside': ['replaceTarget.mjs', core, `return path.relative(fd, p) === ''`],
    'M4-isPathInside引數對調': ['replaceTarget.mjs', core, `return isPathInside(p, fd, { includeSelf: true })`],
    'M5-恆為內': ['replaceTarget.mjs', core, `return true`],
    'M6-站點1拿掉工作目錄檢查': ['replaceTarget.mjs', site1, ''],
    'M7-站點2拿掉來源檢查': ['replaceTarget.mjs', site2, ''],
    'M8-站點1引數對調': ['replaceTarget.mjs', `isSameOrInside(c, t)`, `isSameOrInside(t, c)`],
    'M9-站點2引數對調': ['replaceTarget.mjs', `isSameOrInside(s, t)`, `isSameOrInside(t, s)`],
    'M10-站點3拿掉暫存排除': ['mZip.mjs', site3, `true`],
    'M11-站點3引數對調': ['mZip.mjs', site3, `!fdTempFrames.some((fdTemp) => isSameOrInside(fdTemp, p))`],
    'M12-站點4不加排除參數': ['m7z.mjs', site4, `            .filter(() => false)\n`],
    'M13-站點4引數對調': ['m7z.mjs', site4, `            .filter((p) => isSameOrInside(fdSrc, p))\n`],
    'M14-站點4排除條件反向': ['m7z.mjs', site4, `            .filter((p) => !isSameOrInside(p, fdSrc))\n`],
    'M15-改回自寫分段比對(行為同,僅接線可抓)': ['replaceTarget.mjs', core, `let rel = path.relative(fd, p)\n    return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel))`],
    'M23-isSameOrInside改回path.relative加isPathInside(行為同,僅接線可抓)': ['replaceTarget.mjs', core, `return path.relative(fd, p) === '' || isPathInside(fd, p)`],
    'M16-既有目標回到字串比較(以未經實體路徑換算之目標)': ['mZip.mjs', sameTar, `p !== path.resolve(fpTar)`, 'zipTar'],
    'M17-拿掉既有目標排除': ['mZip.mjs', sameTar, `true`, 'zipTar'],
    'M18-交給7z之來源拿掉path.resolve': ['m7z.mjs', src7z, `fpSrc, //`, 'src7z'],
    'M19-資料夾根目錄名回到原字串': ['mZip.mjs', bnRoot, `let bn = path.basename(fpSrc)`, 'zipName'],
    'M20-根目錄來源仍加根目錄項': ['mZip.mjs', bnEmpty, `if (true) {`, 'zipName'],
    'M21-單檔項目名回到原字串': ['mZip.mjs', bnFile, `addFile(zipWriter, path.basename(fpSrc), fpSrc)`, 'zipName'],
    'M22-交給7z之壓縮檔路徑拿掉path.resolve': ['m7z.mjs', unz7z, `fpSrc,\n                '-o'`, 'unz7z'],

    //高1(排程第951項): pw、level、type、filename、opt本身之檢測
    'M24-pw嚴格讀取改寬鬆(無效取預設)': ['readOpt.mjs', `o.pw = rd.strict('pw', '', isstr, 'a string')`, `o.pw = rd('pw', '', isstr, 'a string', "''")`, 'inCheck'],
    'M25-pw之null不轉空字串': ['readOpt.mjs', `o.pw = rd.strict('pw', '', isstr, 'a string')`, `o.pw = rd.read('pw') === undefined ? '' : rd.read('pw')`, 'inCheck'],
    'M26-m7z.unzip不經readOpt直取opt.pw': ['m7z.mjs', `let o = readOpt('w-zip m7z.unzip', opt)\n        if (o.error !== '') {\n            return Promise.reject(o.error)\n        }\n        let { pw } = o`, `let pw = (opt && opt.pw) ?? ''`, 'inCheck'],
    'M27-mZip.zipFolder不讀opt(固定預設)': ['mZip.mjs', `let o = readOpt('w-zip mZip.zipFolder', opt, { level: 9 })\n        if (o.error !== '') {\n            return Promise.reject(o.error)\n        }\n        let { level, pw } = o`, `let level = 9\n        let pw = ''`, 'inCheck'],
    'M28-level嚴格讀取改寬鬆': ['readOpt.mjs', `rd.strictInt('level', spec.level, { min: 0, max: 9 }, 'an integer from 0 to 9')`, `rd.int('level', spec.level, { min: 0, max: 9 }, 'an integer from 0 to 9')`, 'inCheck'],
    'M29-level不限0至9': ['readOpt.mjs', `{ min: 0, max: 9 }, 'an integer from 0 to 9')\n        }\n        if (spec.type`, `{}, 'an integer from 0 to 9')\n        }\n        if (spec.type`, 'inCheck'],
    'M30-type嚴格讀取改寬鬆': ['readOpt.mjs', `o.type = rd.strict('type', spec.type, (v) => v === 'text' || v === 'u8', '\\'text\\' or \\'u8\\'')`, `o.type = rd('type', spec.type, (v) => v === 'text' || v === 'u8', '\\'text\\' or \\'u8\\'', '\\'text\\'')`, 'inCheck'],
    'M31-filename改為只判typeof': ['mZip.mjs', `if (!isestr(filename)) {`, `if (typeof filename !== 'string') {`, 'inCheck'],
    'M32-checkSrc之Uint8Array回到instanceof': ['mZip.mjs', `if (isu8arr(src)) {\n            return ''\n        }`, `if (src instanceof Uint8Array) {\n            return ''\n        }`, 'inCheck'],
    'M33-checkSrc之存在判定回到existsSync': ['mZip.mjs', `if (!fsExists(src)) {`, `if (!fs.existsSync(src)) {`, 'inCheck'],

    //高2、中2(排程第951項): 目標種類與7z補名後之實際落點
    'M34-入口拿掉目標種類檢查': ['replaceTarget.mjs', `    let errKind = getKindError(fpTar, kind)\n    if (errKind !== '') {\n        return Promise.reject(errKind)\n    }\n`, `    let errKind = ''\n`, 'tkind'],
    'M35-落點拿掉種類檢查': ['replaceTarget.mjs', `        errKind = getKindError(fpFinal, kind)\n        if (errKind !== '') {\n            throw errKind\n        }\n`, ``, 'tkind'],
    'M36-落點拿掉位置檢查': ['replaceTarget.mjs', `        errTar = getTargetError(fpFinal, fpSrc)\n        if (errTar !== '') {\n            throw errTar\n        }\n`, ``, 'tkind'],
    'M37-實體資料夾不認(解壓目標資料夾亦被拒)': ['replaceTarget.mjs', `    return k === 'link' ? 'other' : k`, `    return k === 'link' || k === 'folder' ? 'other' : k`, 'tkind'],
    'M38-解壓目標為檔案時放行': ['replaceTarget.mjs', `if (k === 'none' || k === kind) {`, `if (k === 'none' || k === kind || k === 'file') {`, 'tkind'],
    'M39-連結視為不存在': ['replaceTarget.mjs', `    return k === 'link' ? 'other' : k`, `    return k === 'link' ? 'none' : k`, 'tkind'],
    'M40-目標含NUL回到typeof判定': ['replaceTarget.mjs', `if (chkPath(fpTar, 'fpTar') !== '') {`, `if (typeof fpTar !== 'string' || fpTar === '') {`, 'tkind'],
    'M41-備份刪除一律以資料夾函數': ['replaceTarget.mjs', `removeQuiet(fpOld, isFolder)`, `removeQuiet(fpOld, true)`],
    'M42-刪除不檢查結果': ['replaceTarget.mjs', `chkFsResult(isFolder ? fsDeleteFolderSafe(p) : fsDeleteFileSafe(p), 'failed to remove')`, `isFolder ? fsDeleteFolderSafe(p) : fsDeleteFileSafe(p)`],
    'M62-讀不到狀態當成不存在': ['replaceTarget.mjs', `    let k = chkFsResult(fsGetEntryKind(fp), msg)`, `    let k = fsGetEntryKind(fp).success || 'none'`, 'tkind'],
    'M63-讀不到狀態當成種類不合': ['replaceTarget.mjs', `    let k = chkFsResult(fsGetEntryKind(fp), msg)`, `    let k = fsGetEntryKind(fp).success || 'other'`, 'tkind'],
    'M64-備份判定讀不到即略過備份': ['replaceTarget.mjs', `if (getKind(fpFinal, MSG_REPLACE) !== 'none') {`, `if ((fsGetEntryKind(fpFinal).success || 'none') !== 'none') {`, 'tkind'],
    'M65-備份判定讀不到仍移開目標': ['replaceTarget.mjs', `if (getKind(fpFinal, MSG_REPLACE) !== 'none') {`, `if (fsGetEntryKind(fpFinal).success !== 'none') {`, 'tkind'],
    'M66-備份判定之訊息用狀態訊息': ['replaceTarget.mjs', `getKind(fpFinal, MSG_REPLACE)`, `getKind(fpFinal, MSG_STATE)`, 'tkind'],
    'M67-狀態訊息改字': ['replaceTarget.mjs', `let MSG_STATE = 'can not read the state of fpTar'`, `let MSG_STATE = 'can not read fpTar'`, 'tkind'],
    'M68-還原只用包裝函數(讀不到狀態即還原失敗)': ['replaceTarget.mjs', restore, ``, 'tkind'],
    'M69-還原只在目標讀不到時才以原生改名': ['replaceTarget.mjs', restore, restore.replace(`error || kind === 'none'`, `error`), 'tkind'],
    'M70-還原時不看目標處有無他項': ['replaceTarget.mjs', restore, restore.replace(`error || kind === 'none'`, `true`), 'tkind'],
    'M43-失敗時暫存不清除': ['replaceTarget.mjs', `        if (!removeQuiet(fdTemp, true)) {\n            leftovers.push(fdTemp)\n        }\n`, ``, 'tkind'],
    'M97-成功時暫存不清除': ['replaceTarget.mjs', `        removeQuiet(fdTemp, true)\n\n        return r\n`, `        return r\n`, 'tkind'],

    //別名繞過(排程第951項②續):來源與目標之位置判定以實體路徑為準
    'M44-位置判定只有字面路徑': ['replaceTarget.mjs', frames, `[[fpTarAbs, fpSrcAbs, cwd]]`, 'alias'],
    'M45-realPathOf不向上找既存上層': ['replaceTarget.mjs', `            let parent = path.dirname(cur)\n            if (parent === cur) {\n                break\n            }\n            rest.push(path.basename(cur))\n            cur = parent\n`, `            break\n`, 'alias'],
    'M46-inFrame不換算為來源之字面寫法': ['replaceTarget.mjs', `        return path.join(rootAbs, path.relative(rootReal, pReal))`, `        return pAbs`, 'alias'],
    'M47-來源不取實體路徑': ['replaceTarget.mjs', `realPathOf(fpSrcAbs)`, `fpSrcAbs`, 'alias'],
    'M48-工作目錄不取實體路徑': ['replaceTarget.mjs', `realPathOf(cwd)`, `cwd`, 'alias'],
    'M49-目標不取實體路徑': ['replaceTarget.mjs', `realPathOf(fpTarAbs)`, `fpTarAbs`, 'alias'],
    'M71-實體路徑讀不到即往上層退(退回字面路徑)': ['replaceTarget.mjs', unread, `            if (false) {\n`, 'alias'],
    'M72-換算不出磁碟機形式者視為讀不到': ['replaceTarget.mjs', codesUp, `let CODES_UP = ['ENOENT', 'ENOTDIR']`, 'alias'],
    'M73-上層為檔案者視為讀不到': ['replaceTarget.mjs', codesUp, `let CODES_UP = ['ENOENT', 'EISDIR']`, 'alias'],
    'M74-路徑過長者往上層退': ['replaceTarget.mjs', codesUp, `let CODES_UP = ['ENOENT', 'ENOTDIR', 'EISDIR', 'ENAMETOOLONG']`, 'alias'],

    'M75-已遇換算不出之層而其上層之錯誤仍視為讀不到': ['replaceTarget.mjs', unread, `            if (!CODES_UP.includes(err.code)) {\n`, 'alias'],
    'M76-任一層往上退後之錯誤皆不視為讀不到': ['replaceTarget.mjs', noForm, `            hasNoForm = true\n`, 'alias'],
    'M77-ENOENT之層不以lstat確認': ['replaceTarget.mjs', `                chkLayer(cur)\n`, ``, 'alias'],
    'M78-既存而換算不出之層視為讀不到': ['replaceTarget.mjs', `        fs.lstatSync(p)\n    }\n    catch (error) {`, `        fs.lstatSync(p)\n        throw Object.assign(new Error('exist'), { code: 'EIO' })\n    }\n    catch (error) {`, 'alias'],
    'M79-列舉來源時來源之實體路徑讀不到即用字面路徑': ['replaceTarget.mjs', `    let rootReal = realPathOf(rootAbs)\n`, `    let rootReal = rootAbs\n    try {\n        rootReal = realPathOf(rootAbs)\n    }\n    catch (err) {}\n`, 'alias'],
    'M80-目標換算為磁碟機形式時讀不到即用原寫法': ['replaceTarget.mjs', `    return path.join(realPathOf(path.dirname(p)), path.basename(p))`, `    try {\n        return path.join(realPathOf(path.dirname(p)), path.basename(p))\n    }\n    catch (err) {\n        return p\n    }`, 'alias'],

    //換算不出之層(EISDIR)以上: 不論何種錯誤碼皆照舊往上層退
    'M87-換算不出之層以上之任何錯誤皆視為到頂': ['replaceTarget.mjs', unread, `            if (hasNoForm) {\n                break\n            }\n${unread}`, 'alias'],
    'M88-只看前一層是否換算不出': ['replaceTarget.mjs', noForm, `            hasNoForm = err.code === 'EISDIR'\n`, 'alias'],
    'M89-換算不出之層以上仍以lstat確認': ['replaceTarget.mjs', `if (err.code === 'ENOENT' && !hasNoForm) {`, `if (err.code === 'ENOENT') {`, 'alias'],
    'M90-遇換算不出之層即停': ['replaceTarget.mjs', noForm, `            if (err.code === 'EISDIR') {\n                break\n            }\n`, 'alias'],
    'M96-換算不出之層以上讀不到者視為到頂': ['replaceTarget.mjs', unread, `            if (!CODES_UP.includes(err.code) && hasNoForm) {\n                break\n            }\n${unread}`, 'alias'],

    //以檔案識別(dev與ino)認出路徑比對認不出之別名
    'M98-不以檔案識別判定': ['replaceTarget.mjs', byId, `    return false`, 'alias'],
    'M99-工作目錄不以檔案識別判定': ['replaceTarget.mjs', `if ([cwd, fpSrc].some(`, `if ([fpSrc].some(`, 'alias'],
    'M100-來源不以檔案識別判定': ['replaceTarget.mjs', `if ([cwd, fpSrc].some(`, `if ([cwd].some(`, 'alias'],
    'M101-目標在來源內而排除不了者放行': ['replaceTarget.mjs', tarInSrc, ``, 'alias'],
    'M102-目標在來源內者一律拒絕': ['replaceTarget.mjs', tarInSrc, tarInSrc.replace(` && !isSameOrInside(inFrame(fpTarAbs, fpSrcAbs), fpSrcAbs)`, ``)],
    'M103-識別只比對路徑本身而不含上層': ['replaceTarget.mjs', byId, `    return fsIsSameFile(p, fd)`, 'alias'],
    'M104-識別不取原字串': ['replaceTarget.mjs', `    r.add(p)\n`, ``, 'alias'],
    'M105-識別不取實體路徑之各層': ['replaceTarget.mjs', `        ends.push(fs.realpathSync.native(p))\n`, ``, 'alias'],

    //目標任一段之長度(Windows)
    'M106-段長不檢查': ['replaceTarget.mjs', `if (process.platform === 'win32' && fp.split(`, `if (false && fp.split(`, 'tkind'],
    'M107-段長上限少1': ['replaceTarget.mjs', `v.length > 255)`, `v.length > 254)`, 'long'],
    'M108-只檢查末段': ['replaceTarget.mjs', `fp.split(/[\\\\/]/).some(`, `[path.basename(fp)].some(`, 'tkind'],

    //失敗後之殘留(leftovers)
    'M109-殘留不附於錯誤': ['replaceTarget.mjs', addLeft, `if (false) {`],
    'M110-沒有殘留亦附': ['replaceTarget.mjs', addLeft, `if (Object.isExtensible(err)) {`],
    'M111-不可擴充之錯誤照附': ['replaceTarget.mjs', addLeft, `if (leftovers.length > 0) {`],
    'M112-留下之備份不列入': ['replaceTarget.mjs', `            leftovers.push(fpOld)\n`, ``, 'tkind'],
    'M113-留下之暫存不列入': ['replaceTarget.mjs', `            leftovers.push(fdTemp)\n`, ``],

    //單檔目標以硬連結還原
    'M114-單檔目標改以改名還原': ['replaceTarget.mjs', `        fs.linkSync(fpOld, fpFinal)\n`, `        fs.renameSync(fpOld, fpFinal)\n        return true\n`, 'tkind'],
    'M115-還原後不刪備份名': ['replaceTarget.mjs', noLink, noLink.replace(`return removeQuiet(fpOld, false)`, `return true`), 'tkind'],
    'M116-建立不了硬連結即改以改名還原': ['replaceTarget.mjs', noLink, noLink.replace(`return false`, `return !renameNative(fpOld, fpFinal).error`), 'tkind'],
    'M117-裝置形式之備份名以包裝函數刪除': ['replaceTarget.mjs', `        if (isDeviceForm(fpOld)) {\n`, `        if (false) {\n`, 'busy'],

    //同行程進行中之暫存
    'M118-只登記壓縮之暫存': ['replaceTarget.mjs', `    activeTemps.add(fdTemp)\n`, `    if (kind === 'file') {\n        activeTemps.add(fdTemp)\n    }\n`],
    'M119-結束後不移出集合': ['replaceTarget.mjs', `        activeTemps.delete(fdTemp)\n`, ``],
    'M120-m7z只排除既有目標': ['m7z.mjs', temps7z, `return [landing]`],
    'M121-m7z於目標不在來源內時不排除他呼叫之暫存': ['m7z.mjs', temps7z, `if (!isSameOrInside(landing, fdSrc)) {\n            return []\n        }\n        ${temps7z}`],
    'M122-m7z以名稱樣式排除暫存': ['m7z.mjs', `            '-y', //非互動執行, 7z之詢問`, `            '-xr!*.wzip-tmp-*',\n            '-y', //非互動執行, 7z之詢問`],

    //來源含檔案、資料夾與連結以外之項目
    'M123-其他種類放行': ['chkSrcLinks.mjs', other, `return false`, 'srcLinks'],
    'M124-種類讀不到者放行': ['chkSrcLinks.mjs', other, `return linkKind === 'none' && !isFolder && fsGetEntryKind(p).success === 'other'`, 'srcLinks'],
    'M125-種類讀不到者說成其他種類': ['chkSrcLinks.mjs', other, `return linkKind === 'none' && !isFolder && ![undefined, 'none', 'file', 'folder', 'link'].includes(fsGetEntryKind(p).success || 'other')`, 'srcLinks'],

    //解壓項目之位置重複與沒有名稱者
    'M126-檔案項一律覆寫': ['placeEntry.mjs', flag, `{ flag: 'w' }`, 'entry'],
    'M127-完全同名者亦拒': ['placeEntry.mjs', flag, `{ flag: 'wx' }`, 'entry'],
    'M128-不檢查沒有名稱者': ['placeEntry.mjs', `if (path.relative(fdOut, p) === '') {`, `if (false) {`, 'entry'],
    'M148-資料夾項即輸出資料夾本身者亦拒': ['placeEntry.mjs', rootEntry, `            throw MSG_ENTRY_NAME\n`, 'entry'],
    'M149-沒有名稱之檔案項亦略過': ['placeEntry.mjs', rootEntry, `            return\n`, 'entry'],
    'M150-正規化後同名即視為重複': ['placeEntry.mjs', flag, `{ flag: raws.has(name) ? 'w' : 'wx' }`, 'entry'],
    'M151-解壓不給原名': ['mZip.mjs', `place(entry.filename, entry.directory, u8, raws[i])`, `place(entry.filename, entry.directory, u8)`, 'entry'],
    'M152-原名取自正規化後': ['mZip.mjs', `                    raws.push(raw)\n                    return normalizeFilename(raw)\n`, `                    raws.push(normalizeFilename(raw))\n                    return normalizeFilename(raw)\n`, 'entry'],
    'M129-位置已有他項之錯誤照拋': ['placeEntry.mjs', `['EEXIST', 'ENOTDIR']`, `[]`, 'entry'],
    'M130-上層為檔案之錯誤照拋': ['placeEntry.mjs', `['EEXIST', 'ENOTDIR']`, `['EEXIST']`, 'entry'],
    'M131-m7z解壓前不檢查': ['m7z.mjs', `            await chkEntries(fpSrc, pw, fdOut)\n`, ``, 'entry7z'],
    'M132-m7z完全同名者亦列為可疑': ['m7z.mjs', dup7z, `if (true) {`, 'entry7z'],
    'M133-m7z只含資料夾之組亦列為可疑': ['m7z.mjs', ` && group.some((v) => !v.isFolder))`, `)`, 'entry7z'],
    'M147-m7z不列入各項之上層': ['m7z.mjs', `                add(fd, true, fd)\n`, ``, 'entry7z'],
    'M134-m7z可疑者一律拒而不由磁碟判定': ['m7z.mjs', `if (new Set(places).size < places.length) {`, `if (true) {`, 'entry7z'],
    'M135-m7z不看改寫後相同者': ['m7z.mjs', `if (new Set(places).size < places.length) {`, `if (false) {`, 'entry7z'],
    'M136-m7z不以忽略大小寫分組': ['m7z.mjs', `.normalize('NFC').toUpperCase()`, `.normalize('NFC')`, 'entry7z'],
    'M137-m7z不讀7z格式之資料夾標示': ['m7z.mjs', `/^(?:Folder = \\+|Attributes = [^ ]*D)/`, `/^Folder = \\+/`, 'entry7z'],
    'M138-m7z只讀7z格式之資料夾標示': ['m7z.mjs', `/^(?:Folder = \\+|Attributes = [^ ]*D)/`, `/^Attributes = [^ ]*D/`, 'entry7z'],
    'M139-m7z列出時不給密碼': ['m7z.mjs', `path.resolve(fpSrc), \`-p\${pw}\`, '-sccUTF-8'])`, `path.resolve(fpSrc), '-p', '-sccUTF-8'])`, 'entry7z'],
    'M140-m7z名稱不計7z之改寫': ['m7z.mjs', `isWin ? names.map(fixName) : names`, `names`, 'entry7z'],
    'M141-m7z不計保留名之改寫': ['m7z.mjs', `.test(v) ? \`_\${v}\` : v`, `.test(v) ? v : v`, 'entry7z'],
    'M142-m7z不計控制字元之改寫': ['m7z.mjs', `c < ' ' || `, ``, 'entry7z'],
    'M143-m7z不計尾端點之改寫': ['m7z.mjs', `        v = v.replace(/[. ]+$/, (m) => '_'.repeat(m.length))\n`, ``, 'entry7z'],
    'M144-m7z不計名稱為點之檔案': ['m7z.mjs', `return isFolder ? '' : '_'`, `return ''`, 'entry7z'],
    'M145-m7z不去除點段': ['m7z.mjs', `!['', '.', '..'].includes(v)`, `!['', '..'].includes(v)`, 'entry7z'],
    'M146-m7z不去除雙點段': ['m7z.mjs', `!['', '.', '..'].includes(v)`, `!['', '.'].includes(v)`, 'entry7z'],

    //列舉來源失敗(讀不到): 固定訊息帶錯誤碼, 與含連結分開
    'M81-列舉失敗之原錯誤照拋': ['chkSrcLinks.mjs', srcThrow, `throw err`, 'srcLinks'],
    'M82-列舉失敗說成含連結': ['chkSrcLinks.mjs', srcThrow, `return chkFsResult({ error: err }, MSG_SRC_LINK)`, 'srcLinks'],
    'M83-列舉失敗不帶錯誤碼': ['chkSrcLinks.mjs', srcThrow, `throw new Error(MSG_SRC_STATE)`, 'srcLinks'],
    'M84-列舉失敗當成空資料夾': ['chkSrcLinks.mjs', srcThrow, `return []`, 'srcLinks'],
    'M85-來源檢查不經treeSrc': ['chkSrcLinks.mjs', `treeSrc(fpSrc, { useLinkKind: true })`, `fsTreeFolder(fpSrc, { useLinkKind: true })`, 'srcLinks'],
    'M86-mZip.zipFolder寫出時之列舉不經treeSrc': ['mZip.mjs', `import getSrcLinkError, { treeSrc } from './chkSrcLinks.mjs'`, `import getSrcLinkError from './chkSrcLinks.mjs'\nimport treeSrc from 'wsemi/src/fsTreeFolder.mjs'`, 'srcList'],

    //列舉後之複核: 讀不到者與確定不是實體資料夾者分開
    'M91-複核讀不到者說成含連結': ['chkSrcLinks.mjs', srcKind, `return fsGetEntryKind(p).success !== 'folder'`, 'srcLinks'],
    'M92-複核讀不到者放行': ['chkSrcLinks.mjs', srcKind, `return ![undefined, 'folder'].includes(fsGetEntryKind(p).success)`, 'srcLinks'],
    'M93-複核讀不到之訊息用錯': ['chkSrcLinks.mjs', srcKind, `return chkFsResult(fsGetEntryKind(p), MSG_SRC_LINK) !== 'folder'`, 'srcLinks'],
    'M94-列舉後不複核': ['chkSrcLinks.mjs', srcKind, `return false`, 'srcLinks'],
    'M95-確定不是實體資料夾者說成讀不到': ['chkSrcLinks.mjs', srcKind, `return chkFsResult(fsGetEntryKind(p).success === 'folder' ? { success: 'folder' } : fsGetEntryKind(p).error ? fsGetEntryKind(p) : { error: 'not a folder' }, MSG_SRC_STATE) !== 'folder'`, 'srcLinks'],

    //7z補名後之落點(排除樣式須涵蓋實際落點)
    'M50-落點不補.7z': ['m7z.mjs', `            base += '.7z'`, `            base += ''`, 'land'],
    'M51-排除樣式以目標而非落點組成(回到舊寫法)': ['m7z.mjs', `let landing = inFrame(getLanding(path.resolve(fpTar)), fdSrc)`, `let landing = inFrame(path.resolve(fpTar), fdSrc)`, 'land'],
    'M52-落點不去除Windows尾端點': ['m7z.mjs', `            base = base.replace(/[. ]+$/, '')`, `            base = base`, 'land'],
    'M53-落點一律補.7z': ['m7z.mjs', `        if (!base.includes('.')) {`, `        if (true) {`, 'land'],

    //參數檢測類一律reject固定字串(V16)
    'M54-readOpt回傳Error物件': ['readOpt.mjs', `o.error = msg.startsWith('invalid opt') ? msg : 'invalid opt'`, `o.error = new Error(msg)`, 'inCheck'],
    'M55-mZip.zipFile以Error reject': ['mZip.mjs', `let o = readOpt('w-zip mZip.zipFile', opt, { level: 9 })\n        if (o.error !== '') {\n            return Promise.reject(o.error)`, `let o = readOpt('w-zip mZip.zipFile', opt, { level: 9 })\n        if (o.error !== '') {\n            return Promise.reject(new Error(o.error))`, 'inCheck'],
    'M56-m7z.unzip以Error reject': ['m7z.mjs', `let o = readOpt('w-zip m7z.unzip', opt)\n        if (o.error !== '') {\n            return Promise.reject(o.error)`, `let o = readOpt('w-zip m7z.unzip', opt)\n        if (o.error !== '') {\n            return Promise.reject(new Error(o.error))`, 'inCheck'],
    'M58-本機管理共用不換算為磁碟機形式': ['replaceTarget.mjs', `    return uncLocalToDrive(out)`, `    return out`, 'alias'],
    'M59-管理共用不認127.0.0.1': ['replaceTarget.mjs', `host !== 'localhost' && host !== '127.0.0.1' && host`, `host !== 'localhost' && host`, 'alias'],
    'M60-管理共用不認本機名稱': ['replaceTarget.mjs', `host !== '127.0.0.1' && host !== os.hostname().toLowerCase()`, `host !== '127.0.0.1'`, 'alias'],
    'M61-管理共用不限本機(遠端主機亦換算)': ['replaceTarget.mjs', `if (host !== 'localhost' && host !== '127.0.0.1' && host !== os.hostname().toLowerCase()) {\n        return p\n    }`, ``, 'alias'],
    'M57-mZip.readEntry以Error reject': ['mZip.mjs', `let o = readOpt('w-zip mZip.readEntry', opt, { type: 'text' })\n        if (o.error !== '') {\n            return Promise.reject(o.error)`, `let o = readOpt('w-zip mZip.readEntry', opt, { type: 'text' })\n        if (o.error !== '') {\n            return Promise.reject(new Error(o.error))`, 'inCheck'],
}


//dirSize, 資料夾總大小(位元組)
function dirSize(d) {
    let n = 0
    try {
        for (let x of fs.readdirSync(d, { withFileTypes: true })) {
            let p = path.join(d, x.name)
            n += x.isDirectory() ? dirSize(p) : (x.isFile() ? fs.statSync(p).size : 0)
        }
    }
    catch (err) {}
    return n
}


//killTree, 終止行程樹
function killTree(child) {
    if (process.platform === 'win32') {
        spawnSync('taskkill', ['/F', '/T', '/PID', String(child.pid)], { windowsHide: true })
    }
    else {
        child.kill('SIGKILL')
    }
}


//runIn, 於鏡像根執行測試組spec, 回傳輸出與結束原因
function runIn(fdRoot, spec) {
    return new Promise((resolve) => {
        let text = ''
        let why = ''
        let args = [mocha, '--no-parallel', ...spec.files.map((v) => `test/${v}`), '--timeout', '25000', '--exit']
        if (spec.grep !== '') {
            args.push('--grep', spec.grep)
        }
        let child = spawn(process.execPath, args, { cwd: fdRoot, windowsHide: true })
        child.stdout.on('data', (d) => {
            text += d
        })
        child.stderr.on('data', (d) => {
            text += d
        })
        let tOut = setTimeout(() => {
            why = 'timeout'
            killTree(child)
        }, timeoutMs)
        let tSize = setInterval(() => {
            if (dirSize(fdRoot) > maxBytes) {
                why = 'size limit'
                killTree(child)
            }
        }, 500)
        child.on('close', (code) => {
            clearTimeout(tOut)
            clearInterval(tSize)
            resolve({ code, text, why })
        })
    })
}


//build, 建立鏡像根, srcFrom為原始碼來源資料夾, files為須複製之測試檔
function build(fdRoot, srcFrom, files) {
    fs.rmSync(fdRoot, { recursive: true, force: true })
    fs.mkdirSync(path.join(fdRoot, 'test', 'tools'), { recursive: true })
    fs.cpSync(srcFrom, path.join(fdRoot, 'src'), { recursive: true })
    fs.cpSync('./test/tools', path.join(fdRoot, 'test', 'tools'), { recursive: true })
    for (let f of files) {
        fs.copyFileSync(`./test/${f}`, path.join(fdRoot, 'test', f))
    }
}


//summary, 由mocha輸出彙整
function summary(r) {
    let passing = Number((r.text.match(/(\d+) passing/) || [])[1] || 0)
    let failing = Number((r.text.match(/(\d+) failing/) || [])[1] || 0)
    let pending = Number((r.text.match(/(\d+) pending/) || [])[1] || 0)
    let ids = [...new Set([...r.text.matchAll(/^\s+\d+\) ((?:RT|TG|MZ|ZF|ZD|IC|TK|PA|SS|S|ER|UZ|B|L)\d\d[a-z]?)(?!\w)/gm)].map((m) => m[1]))].sort()
    return { passing, failing, pending, ids }
}


//runOne, 以srcFrom之原始碼(可植入變異m)執行測試組, 回傳彙整、結束原因與輸出
async function runOne(id, srcFrom, specName, m) {
    let spec = specs[specName]
    let fdRoot = path.join(fdMut, id)
    build(fdRoot, srcFrom, spec.files)
    if (m !== null) {
        let [file, from, to] = m
        let fp = path.join(fdRoot, 'src', file)
        let code = fs.readFileSync(fp, 'utf8').replaceAll('\r\n', '\n')
        if (code.split(from).length !== 2) {
            throw new Error(`mutant ${id}: pattern not found exactly once: ${from.slice(0, 60)}`)
        }
        fs.writeFileSync(fp, code.replace(from, () => to))
    }
    let t0 = Date.now()
    let r = await runIn(fdRoot, spec)
    fs.rmSync(fdRoot, { recursive: true, force: true })
    let s = summary(r)
    let tail = `passing=${s.passing} failing=${s.failing} pending=${s.pending} 紅燈=[${s.ids.join(',')}]${r.why ? ` (${r.why})` : ''} ${Date.now() - t0}ms`
    return { ...r, ...s, tail }
}


//clean, 移除鏡像根
function clean() {
    fs.rmSync(fdMut, { recursive: true, force: true })
    try {
        fs.rmdirSync('./test/_tmp') //僅於已無其他測試暫存時移除
    }
    catch (err) {}
}


async function main() {
    let args = process.argv.slice(2)
    let srcArg = args.find((v) => v.startsWith('--src='))
    if (srcArg) {
        for (let specName of Object.keys(specs)) {
            let r = await runOne(`PRE-${specName}`, path.resolve(srcArg.slice('--src='.length)), specName, null)
            console.log(`PRE-${specName}: exit=${r.code} ${r.tail}`)
            console.log(r.text)
        }
        clean()
        return
    }
    let only = (args.find((v) => !v.startsWith('--')) || '').split(',').filter((v) => v !== '')
    let list = Object.entries(mutants).filter(([name]) => only.length === 0 || only.includes(name.split('-')[0]))
    if (list.length === 0) {
        throw new Error('no mutant selected')
    }

    //baseline, 未改之src於各組測試須全過
    for (let specName of new Set(list.map(([, m]) => m[3] || 'rt'))) {
        let r = await runOne(`BASE-${specName}`, './src', specName, null)
        console.log(`BASE-${specName}: ${r.tail}`)
        if (r.why !== '' || r.failing > 0 || r.passing === 0) {
            clean()
            console.log(r.text)
            process.exit(2)
        }
    }

    let survived = 0
    for (let [name, m] of list) {
        let r = await runOne(name.split('-')[0], './src', m[3] || 'rt', m)
        let judge = r.why !== '' || r.passing + r.failing === 0 ? 'INCONCLUSIVE' : (r.failing > 0 ? 'KILLED' : 'SURVIVED')
        if (judge !== 'KILLED') {
            survived++
        }
        console.log(`${name}: ${judge} ${r.tail}`)
    }
    clean()
    process.exit(survived === 0 ? 0 : 1)
}


main()
