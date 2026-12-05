// 2026-12-04 보안 점검 #113 #123: 읽어주기는 화면에 보이는 문장만, 같은 출처에서
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resultReasons, resultSpeechText, TODO_TEXT, WARNING_112_TEXT, LIMIT_NOTICE } from '../data/result.js'
import { AI_EXPLANATION_NOTE } from '../../../packages/core/src/fixed-text.js'

const ai = ['걱정하지 않으셔도 되는 문자로 보여요.']

test('#113 위험 읽어주기에 화면의 "지금 할 일"(돈 보내지 않기)과 112 경고가 들어간다', () => {
  const text = resultSpeechText({ level: '위험', signals_final: [], explanation_for_parent: ai, ai_state: 'explained' })
  assert.ok(text.startsWith('위험.'))
  assert.ok(text.includes(TODO_TEXT.danger))
  assert.match(TODO_TEXT.danger, /돈을 보내지/)
  assert.ok(text.includes(WARNING_112_TEXT))
  assert.ok(text.endsWith(LIMIT_NOTICE))
  // 할 일은 설명보다 먼저
  assert.ok(text.indexOf(TODO_TEXT.danger) < text.indexOf(ai[0]))
})

test('#113 주의 읽어주기에도 화면의 할 일이 들어간다', () => {
  const text = resultSpeechText({ level: '주의', signals_final: [] })
  assert.ok(text.includes(TODO_TEXT.caution))
  assert.ok(!text.includes(WARNING_112_TEXT))
})

test('#123 확인 필요에는 AI 설명을 화면에도 읽어주기에도 붙이지 않는다', () => {
  const result = { level: '확인필요', signals_final: [], explanation_for_parent: ai, ai_state: 'explained' }
  assert.deepEqual(resultReasons(result).reasons, [])
  const text = resultSpeechText(result)
  assert.ok(!text.includes(ai[0]))
  assert.ok(!text.includes(AI_EXPLANATION_NOTE))
  assert.doesNotMatch(text, /안전/)
})

test('#164 새로고침으로 숨겨진 AI 설명은 "카카오톡에 있어요"라고 잘못 말하지 않는다', () => {
  const { reasons, aiWritten } = resultReasons({ level: '위험', ai_state: 'explained', explanation_hidden: true })
  assert.equal(aiWritten, false)
  assert.deepEqual(reasons, [])
})
