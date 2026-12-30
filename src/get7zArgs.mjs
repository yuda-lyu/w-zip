//本檔組成交給7z之參數; 傳入之路徑皆須為絕對路徑(相對路徑含重複分隔符號時7z找不到檔案, 以'-'起首時被視為開關)


//ctrls, 控制字元U+0001至U+001F
let ctrls = Array.from({ length: 31 }, (v, i) => String.fromCharCode(i + 1))


//hasPattern, 路徑是否含7z視為樣式之字元('*'、'?', 於非Windows平台可作檔名); '\\?\'前綴之'?'不計
function hasPattern(p) {
    return /[*?]/.test(p.replace(/^\\\\\?\\/, ''))
}


//getLiteral, 任一路徑含樣式字元者加'-spd'使7z照字面處理名稱, 否則會多壓入、多排除或找到他項; 不含者不加(舊版7z不認得此參數)
function getLiteral(ps) {
    return ps.some(hasPattern) ? ['-spd'] : []
}


//getPw, 解壓與列出時一律給予密碼(未給密碼時為空密碼), 加密檔即失敗而不等待輸入
function getPw(pw) {
    return `-p${pw}`
}


//getZipArgs, 壓縮: 來源給絕對路徑使壓縮檔內以來源名稱起始且排除對得上(給相對路徑時7z依其寫法存入整段路徑或只存內容); excludes為須排除項目於壓縮檔內之路徑
function getZipArgs(fpSrc, fpOut, { level, pw, excludes }) {
    return [
        'a',
        fpOut,
        fpSrc,
        `-mx${level}`, //-mx1為最快速壓縮(mx0為不壓縮)
        '-y', //非互動執行, 7z之詢問一律回答是, 避免等待輸入而永不結束
        '-sccUTF-8', //7z訊息以UTF-8輸出, 7z預設用系統字碼頁(例如CP950)致路徑亂碼, 且其無法表示之字元(简体、emoji)會被換成'_'
        ...getLiteral([fpSrc, fpOut, ...excludes]),
        ...excludes.map((p) => `-x!${p}`),
        ...(pw === '' ? [] : [getPw(pw)]),
    ]
}


//getListArgs, 列出項目; onlyCtrl為true時只列出名稱含控制字元者
//7z之輸出把名稱內之換行換成'_', 由輸出看不出該名稱與'_'者不同, 須由7z以樣式篩選; '-irw!'為不受'-spd'影響之樣式寫法, 只在有'-spd'時使用(同為舊版7z不認得)
function getListArgs(fpSrc, pw, onlyCtrl) {
    let literal = getLiteral([fpSrc])
    let include = literal.length > 0 ? '-irw!' : '-ir!'
    return [
        'l',
        '-slt',
        '-ba',
        fpSrc,
        getPw(pw),
        '-sccUTF-8',
        ...literal,
        ...(onlyCtrl ? ctrls.map((c) => `${include}*${c}*`) : []),
    ]
}


//getUnzipArgs, 解壓至既有資料夾fdOut, 回傳{ args, cwd }: '-y'使同名覆寫等詢問一律回答是(同名以最後一筆為準)
//輸出路徑含'*'者7z會把'*'換成壓縮檔之主檔名('-spd'亦同), 改以該資料夾為工作目錄而輸出至'.'
function getUnzipArgs(fpSrc, fdOut, pw) {
    let useCwd = fdOut.includes('*')
    return {
        args: ['x', fpSrc, `-o${useCwd ? '.' : fdOut}`, '-y', getPw(pw), '-sccUTF-8', ...getLiteral([fpSrc])],
        cwd: useCwd ? fdOut : undefined,
    }
}


export { getZipArgs, getListArgs, getUnzipArgs }
