/**
 * F5-10. 보호자 대시보드 /family/dashboard
 *
 * 최근 24시간의 확인 요청·알림과 응답 상태를 보여 준다.
 * VM API에서 3초마다 조회한다. 요청 항목을 누르면 해당 C2 화면으로 이동.
 */
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import LevelMeter from '../components/LevelMeter.jsx'
import ActionButton from '../components/ActionButton.jsx'
import NoLinkFooter from '../components/NoLinkFooter.jsx'
import { confirmStore, DEV_FAMILY, formatTime, ANSWERS, ANSWERS_LINK, REQUEST_TYPES } from '../data/confirm.js'
import { levelKey } from '../data/result.js'
import { isAuthError } from '../data/api.js'

const WINDOW_MS = 24 * 60 * 60 * 1000
const ANSWER_LABEL = {
  [ANSWERS.NOT_SENT]:         '보낸 적 없음',
  [ANSWERS.WILL_CALL]:        '전화한다고 답함',
  [ANSWERS.SENT]:             '보냈다고 답함',
  [ANSWERS_LINK.DONT_PRESS]:  '누르지 마세요',
  [ANSWERS_LINK.WILL_CALL]:   '제가 전화할게요',
  [ANSWERS_LINK.WAIT]:        '잠깐 기다려 주세요',
}

export default function FamilyDashboardScreen() {
  const navigate = useNavigate()
  const { parent } = DEV_FAMILY
  const [requests, setRequests] = useState([])
  const [error,setError] = useState('')
  const [sendingId,setSendingId] = useState(null)
  const [signedOut,setSignedOut] = useState(false) // 로그인이 끊김(보안 점검 #70)

  // 2026-12-03 개선안: 요청을 열지 않고 카드에서 바로 답한다(2번 → 1번).
  // ‘제가 보냈어요’는 한 번 더 묻는 단계가 있어 원래 화면에서만 답한다.
  const answer = async (req, a) => {
    if (sendingId) return
    setSendingId(req.id); setError('')
    try { await confirmStore.respond(req.id, a); navigate(`/family/req/${req.id}/done`) }
    catch (e) {
      if (isAuthError(e)) { setRequests([]); setSignedOut(true) } else setError(e.message)
    } finally { setSendingId(null) }
  }

  useEffect(() => {
    // 가장 나중에 보낸 조회의 답만 쓴다. 로그인이 끊기면 지난 요청 카드를 숨긴다(보안 점검 #70)
    let latest = 0
    const load = async () => {
      const mine = ++latest
      try{
        const list = await confirmStore.listRecent(WINDOW_MS)
        if (mine !== latest) return
        setRequests(list);setSignedOut(false);setError('')
      }
      catch(e){
        if (mine !== latest) return
        if (isAuthError(e)) { setRequests([]); setSignedOut(true); setError('') } else setError(e.message)
      }
    }
    load()
    const timer = setInterval(load, 3000)
    window.addEventListener('storage', load)
    return () => { clearInterval(timer); window.removeEventListener('storage', load) }
  }, [])

  return (
    <main id="main" className="mode-guardian">
      <h1 className="screen-title">가족 확인 요청 내역</h1>
      <p className="screen-body">
        연결된 가족에게서 온 최근 24시간 요청이에요.
      </p>
      {error && <p role="alert" className="screen-body">{error}</p>}

      {signedOut ? (
        <section role="alert">
          <p className="screen-body">로그인이 끊겼어요. 다시 들어와야 요청을 볼 수 있어요.</p>
          <ActionButton onClick={() => navigate('/setup')}>로그인 확인</ActionButton>
        </section>
      ) : requests.length === 0 ? (
        <p className="screen-body dashboard-empty">최근 24시간 안에 온 요청이 없어요.</p>
      ) : (
        <ul className="dashboard-list">
          {requests.map((req) => (
            <li key={req.id} className="dashboard-card">
              <div className="dashboard-card__row">
                <LevelMeter level={levelKey(req.summary.level)} />
                <span className="dashboard-card__time tabular">{formatTime(req.sentAt)}</span>
              </div>
              <div className="dashboard-card__meta">
                {req.requestType === REQUEST_TYPES.LINK_CHECK ? '링크·일반 문자 확인' : '가족 사칭 확인'}
                {req.summary.impersonated_relation && ` · ${req.summary.impersonated_relation}`}
              </div>
              {req.state === 'responded' ? (
                <p className="dashboard-card__answer">
                  ✓ {ANSWER_LABEL[req.answer] ?? req.answer}
                </p>
              ) : req.state==='pending' && req.canRespond ? (
                <div className="dashboard-card__reply">
                  <p className="dashboard-card__q">
                    {req.requestType === REQUEST_TYPES.LINK_CHECK ? '어떻게 할까요?' : '이 문자를 보냈나요?'}
                  </p>
                  {req.requestType === REQUEST_TYPES.LINK_CHECK ? <>
                    <ActionButton disabled={sendingId===req.id} onClick={() => answer(req, ANSWERS_LINK.DONT_PRESS)}>누르지 마세요</ActionButton>
                    <ActionButton variant="secondary" disabled={sendingId===req.id} onClick={() => answer(req, ANSWERS_LINK.WILL_CALL)}>제가 전화할게요</ActionButton>
                  </> : <>
                    <ActionButton disabled={sendingId===req.id} onClick={() => answer(req, ANSWERS.NOT_SENT)}>보낸 적 없어요</ActionButton>
                    <ActionButton variant="secondary" disabled={sendingId===req.id} onClick={() => answer(req, ANSWERS.WILL_CALL)}>지금 {parent.title}께 전화할게요</ActionButton>
                  </>}
                  <Link to={`/family/req/${req.id}`} className="dashboard-card__pending">
                    다른 답 고르기 · 자세히 보기
                  </Link>
                  <p className="dashboard-card__note">문자 원문은 오지 않아요. 단계와 신호만 보여요.</p>
                </div>
              ) : req.state==='pending' ? (
                <Link to={`/family/req/${req.id}`} className="dashboard-card__pending">
                  미응답 — 여기를 눌러 보기
                </Link>
              ) : <p>{req.state==='cancelled'?'취소된 요청':'시간이 지난 요청'}</p>}
            </li>
          ))}
        </ul>
      )}

      <div className="screen-actions">
        <ActionButton variant="secondary" onClick={() => navigate('/settings')}>설정으로</ActionButton>
      </div>
      <NoLinkFooter />
    </main>
  )
}
