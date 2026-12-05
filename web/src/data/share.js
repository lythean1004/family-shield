// F4-2 안드로이드 공유 수신(/share?text=…, Web Share Target GET).
// 문자 원문이 주소창·방문 기록에 남지 않도록, 화면을 그리기 전에 메모리로 옮기고 주소를 /share로 바꾼다
// (2026-12-04 보안 점검 #153). 저장소(sessionStorage 등)에는 쓰지 않는다.
let pending = null

export function captureSharedText(loc = globalThis.location, history = globalThis.history) {
  if (loc?.pathname !== '/share') return false
  const params = new URLSearchParams(loc.search)
  // 문자 앱은 보통 text만 보낸다
  pending = ['text', 'title', 'url'].map(k => params.get(k)).filter(Boolean).join('\n').trim()
  if (loc.search || loc.hash) history?.replaceState(null, '', '/share')
  return true
}

// 한 번만 꺼낸다
export function takeSharedText() {
  const text = pending ?? ''
  pending = null
  return text
}
