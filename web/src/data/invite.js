// 부모님 초대 링크·QR (12/4 사용성 시험 의견: "보호자 연결을 혼자 하기 어렵다")
// 심사위원 등록 링크도 같은 방식: 운영자 참여 코드를 #join= 에 담는다.
// 코드는 주소의 # 뒤에 넣는다. # 뒤는 서버로 보내지지 않아 접속 기록에 남지 않는다.
const CODE = /^[0-9]{8}$/

function build(origin, key, code) {
  if (!CODE.test(String(code ?? ''))) throw new Error('코드는 8자리 숫자예요.')
  return `${String(origin).replace(/\/+$/, '')}/setup#${key}=${code}`
}
export const buildInviteUrl = (origin, code) => build(origin, 'invite', code) // 부모님용
export const buildJoinUrl = (origin, code) => build(origin, 'join', code)     // 보호자(심사위원)용

function take(hash, key) {
  const m = new RegExp(`(?:^#|&)${key}=([^&]*)`).exec(String(hash ?? ''))
  return m && CODE.test(m[1]) ? m[1] : null
}
export const readInviteHash = hash => take(hash, 'invite')

// 링크에 담긴 코드와 역할. invite → 부모님, join → 보호자. 없거나 형식이 틀리면 null
export function readSetupHash(hash) {
  const invite = take(hash, 'invite')
  if (invite) return { role: 'parent', code: invite }
  const join = take(hash, 'join')
  if (join) return { role: 'guardian', code: join }
  return null
}

export const INVITE_SHARE_TEXT = '가족방패 가족 연결 초대예요. 10분 안에 아래 링크를 눌러 주세요.'
