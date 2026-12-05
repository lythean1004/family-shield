/**
 * LimitNotice — 한계 문구 (F4-8, 모든 결과 화면 하단). 문장은 읽어주기와 같은 곳(data/result.js)에 둔다.
 */
import { LIMIT_NOTICE } from '../data/result.js'
export { LIMIT_NOTICE }

export default function LimitNotice() {
  return (
    <p className="limit-notice">{LIMIT_NOTICE}</p>
  )
}
