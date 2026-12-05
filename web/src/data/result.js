import { CHECK_LEVEL_TEXT } from '../../../packages/core/src/fixed-text.js'
import { SHORT_URL_TEXT, OFFICIAL_LINK_TEXT, AI_EXPLANATION_NOTE, AI_EXPLANATION_ELSEWHERE_TEXT } from '../../../packages/core/src/fixed-text.js'
import { aiStateNotice } from '../../../packages/core/src/ai-state.js'
// 판별 결과 표시용 변환 — 입력은 core pipeline analyze() 출력 모양 그대로 받는다.
// level: '위험' | '주의' | '확인필요'  →  화면 키 danger | caution | check
export const LEVEL_KEY = { 위험: 'danger', 주의: 'caution', 확인필요: 'check' }

export function levelKey(level) {
  return LEVEL_KEY[level] ?? 'check'
}

// P4 한 줄 설명 (screen-spec 5장 P4 표)
export function verdictDescription(level, impersonationType) {
  const key = levelKey(level)
  if (key === 'danger') {
    if (impersonationType === 'family') return '가족인 척하는 사기에서 자주 보이는 말이 있어요.'
    if (impersonationType === 'agency') return '기관인 척하는 사기에서 자주 보이는 말이 있어요.'
    return '사기에서 자주 보이는 말이 있어요.'
  }
  if (key === 'caution') return '사기에서 쓰는 말이 섞여 있어요. 확인하고 움직이세요.'
  return CHECK_LEVEL_TEXT // 카카오와 같은 출처(core/fixed-text.js)
}

// AI 실패·시간 초과, 검증 또는 구조화된 기록 때문에 설명을 표시할 수 없을 때.
export const AI_FALLBACK_TEXT = '표시할 추가 설명이 없어요. 판정은 그대로예요.'
// 해외 AI 분석을 허락하지 않은 경우(동의 재설계 v3): 규칙만으로 판정
export { AI_DECLINED_TEXT } from '../../../packages/core/src/fixed-text.js' // 카카오와 같은 출처

// 개발용 가짜 결과(SC1). VM API·토큰(D34) 연결 전까지 /check/result에서 쓴다.
export const DEV_RESULT = {
  level: '위험',
  fired_rules: ['R3', 'R4', 'R7'],
  signals_final: ['SIG_FAMILY_IMPERSONATION', 'SIG_NEW_NUMBER', 'SIG_GIFTCARD', 'SIG_AVOID_VOICE'],
  impersonation_type: 'family',
  impersonated_relation: '딸',
  explanation_for_parent: ['휴대폰이 고장 났다며 새 번호로 연락하고, 통화 없이 상품권을 사 달라고 해요.'],
  fallback_used: false,
}

// 화면과 읽어주기가 같은 문장을 쓰도록 한곳에 둔다(2026-12-04 보안 점검 #113 #123).
export const LEVEL_LABEL = { danger: '위험', caution: '주의', check: '확인 필요' }
export const TODO_TEXT = { danger: '링크를 누르지 말고, 돈을 보내지 마세요.', caution: '링크를 누르지 마세요.' }
export const WARNING_112_TEXT = '전화 화면에 112라고 떠도 믿지 마세요. 끊고 직접 거세요.'
export const LIMIT_NOTICE =
  '이 결과는 참고용입니다. 정상 메시지를 위험으로 보거나 위험한 메시지를 놓칠 수 있습니다. ' +
  '확실하지 않으면 메시지 속 번호나 링크가 아닌, 직접 찾은 공식 번호로 확인하세요.'

// 화면에 보일 이유 문장. '확인 필요'는 이유 칸이 없으므로 AI 문장도 없다.
export function resultReasons(result) {
  const key = levelKey(result.level)
  const explanation = result.explanation_for_parent ?? []
  // AI 사용 상태(카카오 답과 같은 고정 문장). 저장 전 버전 결과는 옛 필드로 짐작
  const aiState = result.ai_state
    ?? (result.ai_skipped === 'health' ? 'health' : result.ai_consent === false ? 'declined' : null)
  const stateNotice = aiStateNotice(aiState)
  if (key === 'check') return { reasons: [], aiWritten: false, stateNotice }
  const aiWritten = explanation.length > 0 && !result.fallback_used
  if (aiWritten) return { reasons: explanation.slice(0, 3), aiWritten, stateNotice }
  // AI 설명은 저장하지 않는다(A안·#164): 카카오에서 온 결과면 설명이 어디 있는지만 알린다.
  // 이 탭에서 새로고침해 숨긴 설명이면 아무 줄도 넣지 않는다.
  const reasons = aiState === 'explained' ? (result.explanation_hidden ? [] : [AI_EXPLANATION_ELSEWHERE_TEXT])
    : stateNotice ? [] : [AI_FALLBACK_TEXT]
  return { reasons, aiWritten, stateNotice }
}

// F4-12 읽어주기: 화면 순서 그대로(단계 → 판정 → 지금 할 일 → 112 → 이유 → 안내 → 한계)
export function resultSpeechText(result) {
  const key = levelKey(result.level)
  const signals = result.signals_final ?? []
  const { reasons, aiWritten, stateNotice } = resultReasons(result)
  return [
    `${LEVEL_LABEL[key]}.`,
    verdictDescription(result.level, result.impersonation_type),
    ...(TODO_TEXT[key] ? [`지금 할 일. ${TODO_TEXT[key]}`] : []),
    ...(key === 'danger' ? [WARNING_112_TEXT] : []),
    ...(key === 'check' && signals.includes('SIG_OFFICIAL_LINK') ? [OFFICIAL_LINK_TEXT] : []),
    ...reasons,
    ...(aiWritten ? [AI_EXPLANATION_NOTE] : []),
    ...(key !== 'check' && signals.includes('SIG_SHORT_URL') ? [SHORT_URL_TEXT] : []),
    ...(stateNotice ? [stateNotice] : []),
    LIMIT_NOTICE, // 화면과 같은 project.md 문장(2026-11-11 결정 B)
  ].join(' ')
}
