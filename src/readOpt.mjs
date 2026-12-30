import getOptReader from 'wsemi/src/getOptReader.mjs'
import isstr from 'wsemi/src/isstr.mjs'


//readOpt, 讀取並檢測壓縮、解壓與讀取之opt(單一擁有者, 輸入參數之檢測機制K3、K9、V4、V16、V17): 回傳{ error, pw, level, type }, 無誤時error為空字串, 有誤時error為固定訊息字串(由呼叫端reject, 與路徑與來源類之通道一致), 不拋錯
//opt.pw(決定是否加密)、opt.level(決定壓縮程度)、opt.type(決定回傳型態)皆為K3例外之鍵: undefined與null為未給取預設, 給了而無效即回報error, 不改用預設; 訊息為固定詞彙, 不含輸入值
//opt給了而非一般物件(陣列、字串、數字、函數、類別實例等)者error為'invalid opt: must be a readable object'; 檢測之順序為level、type、pw, 須於任何副作用(建立資料夾、暫存、刪除、改名、寫出)之前呼叫
//spec.asArg為true者, pw交給執行檔作引數: 含NUL字元者無法傳遞, 亦回報error(由wsemi之execProcess拒絕時已建立目標之上層資料夾, 且訊息只有引數之序號)
//spec.level為level之預設值(未給spec.level者不讀level), spec.type為type之預設值(未給spec.type者不讀type)
function readOpt(tag, opt, spec = {}) {
    let o = { error: '', pw: '' }
    try {
        let rd = getOptReader(tag, opt)
        if (spec.level !== undefined) {
            o.level = rd.strictInt('level', spec.level, { min: 0, max: 9 }, 'an integer from 0 to 9')
        }
        if (spec.type !== undefined) {
            o.type = rd.strictEnum('type', spec.type, ['text', 'u8'], '\'text\' or \'u8\'')
        }
        o.pw = rd.strict('pw', '', isstr, 'a string')
        if (spec.asArg && o.pw.includes('\0')) {
            o.error = 'invalid opt.pw: must not contain a NUL character'
        }
    }
    catch (err) {
        //wsemi之嚴格讀取只拋固定訊息(invalid opt…); 其餘(非預期)一律改為固定字串, 不外洩原訊息
        let msg = err && typeof err.message === 'string' ? err.message : ''
        o.error = msg.startsWith('invalid opt') ? msg : 'invalid opt'
    }
    return o
}


export default readOpt
