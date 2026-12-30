import isestr from 'wsemi/src/isestr.mjs'
import { getTargetFormError } from './replaceTarget.mjs'


//checkTargetForm, mZip.checkTarget與m7z.checkTarget之共用實作: 檢查引數後, 以getTargetFormError只看寫法判定目標, 回傳錯誤訊息字串, 查不出錯誤時回傳空字串
//getLanding為壓縮檔實際產出位置之函數(m7z之補名), 只用於壓縮; 未給者產出位置即目標本身
function checkTargetForm(func, fpSrc, fpTar, getLanding) {
    if (!['zipFile', 'zipFolder', 'unzip'].includes(func)) {
        return 'invalid func: must be \'zipFile\', \'zipFolder\' or \'unzip\''
    }
    if (fpSrc !== null && !isestr(fpSrc)) {
        return 'invalid fpSrc: must be a non-empty string or null'
    }
    return getTargetFormError(fpTar, fpSrc, func === 'unzip' ? undefined : getLanding)
}


export default checkTargetForm
