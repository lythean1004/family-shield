/**
 * ResultView — P4 판별 결과 본문. P4(/check/result)와 D1 데모가 같이 쓴다(screen-spec D1).
 * 순서: 단계 표시 → 판정 → 지금 할 일 → 이유 → 행동 → 한계 (2026-12-03 개선안: 할 일을 위로,
 *   가장 중요한 버튼과 112는 화면 아래에 붙여 스크롤 없이 누른다)
 *
 * result: core pipeline analyze() 출력 모양
 *   { level, signals_final, impersonation_type, impersonated_relation,
 *     explanation_for_parent, fallback_used }
 * familyName: 가족 사칭일 때 버튼에 쓸 이름(모르면 '가족', P3는 2차)
 * hasFamilyConsent: 동의 ②(가족 확인) 여부 — 없으면 가족 확인 버튼 대신 공식 번호(F5-9)
 * demo: 데모면 버튼이 실제 흐름으로 가지 않음
 * onAskFamily: 가족 확인 요청을 만든 뒤 P6로 가는 함수(P4가 넘김). 없으면 /check/wait로만 이동
 * showReportLink: 한계 문구 아래 "이 판정이 이상해요"(F4-13, screen-spec P4)
 */
import { useNavigate } from 'react-router-dom'
import VerdictBanner from './VerdictBanner.jsx'
import LevelMeter from './LevelMeter.jsx'
import FlowSteps from './FlowSteps.jsx'
import SignalList from './SignalList.jsx'
import Warning112 from './Warning112.jsx'
import LimitNotice, { LIMIT_NOTICE } from './LimitNotice.jsx'
import ActionButton from './ActionButton.jsx'
import CallButton from './CallButton.jsx'
import MisjudgeLink from './MisjudgeLink.jsx'
import SpeakButton from './SpeakButton.jsx'
import { levelKey, verdictDescription, AI_FALLBACK_TEXT } from '../data/result.js'
import { SHORT_URL_TEXT, OFFICIAL_LINK_TEXT, AI_EXPLANATION_NOTE, AI_EXPLANATION_ELSEWHERE_TEXT } from '../../../packages/core/src/fixed-text.js'
import { aiStateNotice } from '../../../packages/core/src/ai-state.js'
import { POLICE, sourceText } from '../data/contacts.js'

export default function ResultView({
  result, familyName, hasFamilyConsent = false, demo = false, onAskFamily, showReportLink = false,
}) {
  const navigate = useNavigate()
  const key = levelKey(result.level)
  const type = result.impersonation_type
  const who = familyName || result.impersonated_relation || '가족'
  const explanation = result.explanation_for_parent ?? []
  // AI 사용 상태(카카오 답과 같은 고정 문장, docs/plan-kakao-web-consistency.md). 저장 전 버전 결과는 옛 필드로 짐작
  const aiState = result.ai_state
    ?? (result.ai_skipped === 'health' ? 'health' : result.ai_consent === false ? 'declined' : null)
  const stateNotice = aiStateNotice(aiState)
  const aiWritten = explanation.length > 0 && !result.fallback_used
  let reasons = aiWritten ? explanation.slice(0, 3) : []
  if (key !== 'check' && !aiWritten) {
    // AI 설명은 저장하지 않는다(A안): 카카오에서 온 결과면 설명이 어디 있는지만 알린다
    reasons = aiState === 'explained' ? [AI_EXPLANATION_ELSEWHERE_TEXT] : stateNotice ? [] : [AI_FALLBACK_TEXT]
  }

  const askFamily = () => {
    if (demo) return navigate('/demo')
    if (onAskFamily) return onAskFamily()
    navigate('/check/wait')
  }
  const toContacts = () => navigate('/contacts')
  const toHelp = () => navigate('/help')

  // F4-12 음성 읽기: 판정 + 이유(최대 3문장) + 한계 문구
  const speakText = [
    verdictDescription(result.level, type),
    ...reasons,
    ...(aiWritten ? [AI_EXPLANATION_NOTE] : []),
    ...(stateNotice ? [stateNotice] : []),
    ...(result.signals_final?.includes('SIG_SHORT_URL') ? [SHORT_URL_TEXT] : []),
    ...(key === 'check' && result.signals_final?.includes('SIG_OFFICIAL_LINK') ? [OFFICIAL_LINK_TEXT] : []),
    LIMIT_NOTICE, // 화면과 같은 project.md 문장(2026-11-11 결정 B)
  ].join(' ')

  // 가족에게 물어볼 수 있는 결과에서만 3단계 진행 표시를 보여 준다
  const canAskFamily = hasFamilyConsent && (key !== 'danger' || type === 'family')
  const primary = key === 'danger'
    ? (type === 'family' && hasFamilyConsent
      ? { label: `${who}에게 진짜인지 물어보기`, onClick: askFamily }
      : { label: '공식 번호로 직접 확인', onClick: toContacts })
    : key === 'caution' && hasFamilyConsent
      ? { label: '가족에게 물어보기', onClick: askFamily }
      : { label: '공식 번호 보기', onClick: toContacts }

  return (
    <>
      {canAskFamily && <FlowSteps current={1} />}
      <LevelMeter level={key} />
      <div className="verdict-row">
        <VerdictBanner level={key} description={verdictDescription(result.level, type)} />
        <SpeakButton text={speakText} />
      </div>

      {key !== 'check' && (
        <section className="todo-card" aria-labelledby="todo-title">
          <h2 className="todo-card__title" id="todo-title">지금 할 일</h2>
          <p className="todo-card__text">
            {key === 'danger' ? '링크를 누르지 말고, 돈을 보내지 마세요.' : '링크를 누르지 마세요.'}
          </p>
        </section>
      )}
      {key === 'danger' && <Warning112 />}

      {/* D49: 확인 필요 + 링크가 모두 공식 주소면 그렇다고 알려 준다(‘안전’ 표현은 쓰지 않음) */}
      {key === 'check' && result.signals_final?.includes('SIG_OFFICIAL_LINK') && (
        <p className="screen-body">{OFFICIAL_LINK_TEXT}</p>
      )}

      {key !== 'check' && (
        <section aria-label="이유">
          <SignalList signals={result.signals_final} impersonatedRelation={result.impersonated_relation} />
          {reasons.map((s) => <p key={s} className="screen-body">{s}</p>)}
          {/* AI기본법 제31조②: AI가 만든 설명임을 표시 */}
          {aiWritten && <p className="screen-body ai-note">{AI_EXPLANATION_NOTE}</p>}
          {/* D48 ②: 단축 링크는 펼치지 않아 어디로 가는지 모른다 */}
          {result.signals_final?.includes('SIG_SHORT_URL') && (
            <p className="screen-body">{SHORT_URL_TEXT}</p>
          )}
        </section>
      )}

      {/* 동의 전·거절·건강정보: 단계와 관계없이 카카오 답과 같은 문장 */}
      {stateNotice && <p className="screen-body ai-state">{stateNotice}</p>}

      {/* 가장 중요한 버튼과 112: 화면 아래에 붙는다(스크롤해 내려가면 제자리에 놓인다) */}
      <div className="action-bar">
        <ActionButton variant="primary" onClick={primary.onClick}>{primary.label}</ActionButton>
        {key === 'danger' && (
          <a className="action-bar__call" href={`tel:${POLICE.number.replace(/[^0-9]/g, '')}`} aria-label={`${POLICE.name} ${POLICE.number} 전화`}>
            <span className="action-bar__call-number tabular">{POLICE.number}</span>
            <span className="action-bar__call-name">{POLICE.name}</span>
          </a>
        )}
      </div>

      <div className="screen-actions">
        {key === 'danger' && (
          <>
            <CallButton name={`${POLICE.name}에 전화`} number={POLICE.number} source={sourceText()} />
            <ActionButton variant="secondary" onClick={toHelp}>이미 눌렀거나 보냈어요</ActionButton>
          </>
        )}
        {key === 'caution' && (
          <>
            {hasFamilyConsent && (
              <ActionButton variant="secondary" onClick={toContacts}>공식 번호 보기</ActionButton>
            )}
            <ActionButton variant="secondary" onClick={toHelp}>이미 눌렀거나 보냈어요</ActionButton>
          </>
        )}
        {key === 'check' && hasFamilyConsent && (
          <ActionButton variant="secondary" onClick={askFamily}>가족에게 물어보기</ActionButton>
        )}
      </div>

      {/* Google Safe Browsing 이용 규칙: Google 목록으로 낸 경고에만 출처 표시와 안내 링크 */}
      {result.signals_final?.includes('SIG_SB_UNSAFE_URL') && (
        <p className="limit-notice">
          Advisory provided by Google ·{' '}
          <a href="https://developers.google.com/safe-browsing/v4/advisory" target="_blank" rel="noopener noreferrer">Google 안내</a>
        </p>
      )}
      <LimitNotice />
      {showReportLink && !demo && <MisjudgeLink result={result} />}
    </>
  )
}
