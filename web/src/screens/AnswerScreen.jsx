/**
 * P8. 가족 답 반영 결과 /check/answer
 *
 * | 보낸 적 없어요   | 위험(R5). "지은이가 보낸 문자가 아니에요." + 지우세요 | [확인했어요] [이미 눌렀거나 보냈어요] |
 * | 제가 보냈어요    | 판정 그대로(F5-5). 목소리 통화 전엔 돈·결제 금지      | [원래 번호로 전화] [확인했어요] |
 * | 전화할게요       | 그대로. 전화 받기 전까지 아무것도 하지 마세요          | [확인했어요] |
 *
 * "제가 보냈어요"에도 초록색·체크 표시를 쓰지 않는다(U6).
 */
import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import VerdictBanner from '../components/VerdictBanner.jsx'
import FlowSteps from '../components/FlowSteps.jsx'
import LevelMeter from '../components/LevelMeter.jsx'
import ActionButton from '../components/ActionButton.jsx'
import Warning112 from '../components/Warning112.jsx'
import LimitNotice from '../components/LimitNotice.jsx'
import NoLinkFooter from '../components/NoLinkFooter.jsx'
import { ANSWERS, ANSWERS_LINK, REQUEST_TYPES, parentAnswerLine } from '../data/confirm.js'
import { levelKey } from '../data/result.js'
import { readFamilyAnswer } from '../data/session.js'

export default function AnswerScreen() {
  const navigate = useNavigate()
  const id = useLocation().state?.requestId
  const [answer, setAnswer] = useState(undefined)
  const req = answer?.request
  const who = req?.guardianName || '가족'
  const lastCode=who.charCodeAt(who.length-1)
  const whoSubject=who+(lastCode>=0xac00&&lastCode<=0xd7a3&&(lastCode-0xac00)%28!==0?'이':'가')
  const [error,setError] = useState('')

  // 초기 로드
  useEffect(() => {
    let active = true
    setAnswer(undefined)
    setError('')
    readFamilyAnswer(id).then(view => { if (active) setAnswer(view) }).catch(e => {
      if (active) { setError(e.message); setAnswer(null) }
    })
    return () => { active = false }
  }, [id])

  if(answer===undefined) return <main id="main" className="mode-parent"><p role="status" className="screen-body">가족의 답을 확인하고 있어요.</p></main>
  if (!req || req.state !== 'responded') {
    return (
      <main id="main" className="mode-parent">
        <h1 className="screen-title">{error ? '가족의 답을 확인하기 어려워요.' : '아직 가족 답이 없어요.'}</h1>
        {error && <p role="alert" className="screen-body">{error}</p>}
        <div className="screen-actions">
          <ActionButton variant="primary" onClick={() => navigate('/check/wait', { state: { requestId: id } })}>기다리는 화면으로</ActionButton>
        </div>
        <NoLinkFooter />
      </main>
    )
  }

  const key = levelKey(answer.result.level)
  const isLinkCheck = req.requestType === REQUEST_TYPES.LINK_CHECK
  const done = () => navigate('/')

  return (
    <main id="main" className="mode-parent">
      <FlowSteps current={3} />
      <LevelMeter level={key} />
      <VerdictBanner level={key} />

      {/* F5-3: 링크·일반 문자 확인 답변 */}
      {isLinkCheck && req.answer === ANSWERS_LINK.DONT_PRESS && (
        <>
          <h1 className="screen-title">{whoSubject} <strong>누르지 말라고 했어요.</strong></h1>
          <p className="screen-body">{parentAnswerLine(req.answer, who)}</p>
          <Warning112 />
          <div className="screen-actions">
            <ActionButton variant="primary" onClick={done}>확인했어요</ActionButton>
            <ActionButton variant="secondary" onClick={() => navigate('/help')}>이미 눌렀거나 보냈어요</ActionButton>
          </div>
        </>
      )}
      {isLinkCheck && req.answer === ANSWERS_LINK.WILL_CALL && (
        <>
          <h1 className="screen-title">{whoSubject} 곧 전화할 거예요.</h1>
          <p className="screen-body">전화를 받기 전까지 아무것도 하지 마세요.</p>
          <div className="screen-actions">
            <ActionButton variant="primary" onClick={done}>확인했어요</ActionButton>
          </div>
        </>
      )}
      {isLinkCheck && req.answer === ANSWERS_LINK.WAIT && (
        <>
          <h1 className="screen-title">{whoSubject} <strong>잠깐 기다려 달라고 했어요.</strong></h1>
          <p className="screen-body">{parentAnswerLine(req.answer, who)}</p>
          <div className="screen-actions">
            <ActionButton variant="primary" onClick={done}>확인했어요</ActionButton>
          </div>
        </>
      )}

      {!isLinkCheck && req.answer === ANSWERS.NOT_SENT && (
        <>
          <h1 className="screen-title">{whoSubject} 보낸 문자가 <strong>아니에요</strong>.</h1>
          <p className="screen-body">{whoSubject} 직접 확인해 줬어요.</p>
          <p className="screen-body"><strong>문자에 답하지 말고 지우세요.</strong></p>
          <Warning112 />
          <div className="screen-actions">
            <ActionButton variant="primary" onClick={done}>확인했어요</ActionButton>
            <ActionButton variant="secondary" onClick={() => navigate('/help')}>이미 눌렀거나 보냈어요</ActionButton>
          </div>
        </>
      )}

      {!isLinkCheck && req.answer === ANSWERS.SENT && (
        <>
          <h1 className="screen-title">{whoSubject} <strong>보냈다고 답했어요.</strong></h1>
          <p className="screen-body">
            그래도 위험한 부탁이 있어요. <strong>목소리로 통화하기 전에는</strong> 돈이나 결제를 하지 마세요.
          </p>
          <div className="screen-actions">
            {req.deviceSuspect
              ? <ActionButton variant="primary" onClick={() => navigate('/help')}>다른 기기로 도움받기</ActionButton>
              : <><p className="screen-body">휴대폰 연락처에서 원래 알던 가족 번호로 전화해 주세요.</p>
                <ActionButton variant="secondary" onClick={() => navigate('/check/callresult', { state: { requestId: req.id } })}>원래 번호로 통화한 결과</ActionButton></>}
            <ActionButton variant="secondary" onClick={done}>확인했어요</ActionButton>
          </div>
        </>
      )}

      {!isLinkCheck && req.answer === ANSWERS.WILL_CALL && (
        <>
          <h1 className="screen-title">{whoSubject} 곧 전화할 거예요.</h1>
          <p className="screen-body">전화를 받기 전까지 아무것도 하지 마세요.</p>
          <div className="screen-actions">
            <ActionButton variant="primary" onClick={done}>확인했어요</ActionButton>
          </div>
        </>
      )}

      <LimitNotice />
      <NoLinkFooter />
    </main>
  )
}
