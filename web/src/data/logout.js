import { api } from './api.js'
import { announceLogout } from './session.js'

// 로그아웃(보안 점검 #141 #166): 이 기기의 알림 등록을 먼저 끊고, 다른 탭의 결과도 지운다.
// 알림 해제가 실패해도 로그아웃은 한다. 기기 쪽 구독은 어떤 경우에도 해제한다.
export async function logout({ apiImpl = api, nav = globalThis.navigator, announce = announceLogout } = {}) {
  let subscription = null
  try {
    const registration = await nav?.serviceWorker?.getRegistration?.()
    subscription = await registration?.pushManager?.getSubscription()
    if (subscription) {
      const { id } = await apiImpl('/push/identify', { endpoint: subscription.endpoint })
      if (id) await apiImpl('/push/revoke', { id })
    }
  } catch { /* 서버 해제 실패: 아래 기기 구독 해제로 알림이 더 오지 않게 한다 */ }
  try { await subscription?.unsubscribe() } catch { /* 이미 해제됨 */ }
  await apiImpl('/auth/logout', {})
  announce()
}
