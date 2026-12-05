/**
 * F4-2. 안드로이드 공유 수신 /share
 *
 * Web Share Target API (GET). 문자 앱의 공유 버튼 → 이 앱 → 입력 화면에 내용 미리 채움.
 * 아이폰은 Web Share Target을 지원하지 않으므로 안드로이드 전용(PRD F4-2).
 * manifest.json의 share_target.action이 이 경로를 가리킨다.
 * 주소의 문자 내용은 main.jsx가 화면을 그리기 전에 메모리로 옮기고 지운다(data/share.js, 보안 점검 #153).
 */
import { useEffect } from 'react'
import { useNavigate, useOutletContext } from 'react-router-dom'
import { takeSharedText } from '../data/share.js'

export default function ShareScreen() {
  const navigate = useNavigate()
  const { setText } = useOutletContext()

  useEffect(() => {
    const text = takeSharedText() // 한 번만 꺼낸다(개발 모드의 두 번 실행에도 빈 값으로 덮지 않음)
    if (text) setText(text)
    navigate('/check/input', { replace: true })
  }, [navigate, setText])

  return null
}
