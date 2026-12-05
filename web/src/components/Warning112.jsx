/**
 * Warning112 — 112 안내 (U5, 모든 위험 화면). 문장은 읽어주기와 같은 곳(data/result.js)에 둔다.
 */
import { WARNING_112_TEXT } from '../data/result.js'

export default function Warning112() {
  return (
    <p className="warning-112" role="alert">
      {WARNING_112_TEXT}
    </p>
  )
}
