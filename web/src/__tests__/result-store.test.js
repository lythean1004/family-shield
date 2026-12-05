// 2026-12-04 보안 점검 #18 #19 #125 #164 #166 #80: 이 탭의 결과 보관 규칙
import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  beginCurrentResult, bindCurrentRequest, commitResultUpdate, loadCurrentResult, loadCurrentRequestId,
  markResultUnavailable, loadUnavailableReason, clearCurrentResult, announceLogout, listenForLogout,
  reconcileFamilyAnswer, deviceSuspectTarget, RESULT_TTL_MS,
} from '../data/session.js'

function memory() {
  const items = new Map()
  return {
    items,
    getItem: key => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, String(value)),
    removeItem: key => items.delete(key),
  }
}
let store
beforeEach(() => {
  store = memory()
  globalThis.sessionStorage = store
  globalThis.localStorage = memory()
})

const a = { level: '주의', fired_rules: ['R7'], receipt: 'r-a' }
const pending = { id: 'req-a', checkId: 'check-a', requestType: 'impersonation', state: 'pending' }

test('#18 새 결과 링크가 오면 이전 결과·요청을 지우고 "볼 수 없음" 상태가 새로고침 뒤에도 남는다', () => {
  beginCurrentResult(a)
  bindCurrentRequest(a.receipt, pending)
  markResultUnavailable('expired')
  assert.equal(loadCurrentResult(), null)
  assert.equal(loadCurrentRequestId(), null)
  assert.equal(loadUnavailableReason(), 'expired')
  beginCurrentResult(a) // 새 분석이 시작되면 표시를 지운다
  assert.equal(loadUnavailableReason(), null)
})

test('#125 24시간이 지난 결과는 읽을 때 지우고, 갱신해도 처음 기한을 유지한다', () => {
  const realNow = Date.now
  try {
    let now = 1_000_000
    Date.now = () => now
    beginCurrentResult(a)
    now += RESULT_TTL_MS - 1000
    assert.equal(commitResultUpdate(a.receipt, { ...a, level: '위험', receipt: 'r-a2' }), true)
    assert.equal(loadCurrentResult().receipt, 'r-a2')
    now += 2000
    assert.equal(loadCurrentResult(), null)
    assert.equal(store.items.size, 0)
  } finally { Date.now = realNow }
})

test('#125 보관 기한을 알 수 없는 예전 형식은 버린다', () => {
  store.setItem('fs.current.result', JSON.stringify(a))
  assert.equal(loadCurrentResult(), null)
  store.setItem('fs.current.result', JSON.stringify({ version: 2, result: a, request: null }))
  assert.equal(loadCurrentResult(), null)
})

test('#164 AI 설명은 브라우저 저장소에 쓰지 않고 이 화면 메모리에서만 보여 준다', () => {
  const withAi = { ...a, explanation_for_parent: ['AI가 쓴 문장'], ai_state: 'explained' }
  beginCurrentResult(withAi)
  assert.doesNotMatch(store.getItem('fs.current.result'), /AI가 쓴 문장/)
  assert.deepEqual(loadCurrentResult().explanation_for_parent, ['AI가 쓴 문장'])
  // 새로고침(모듈 메모리 없음)을 흉내 내면 설명 없이, 숨겼다는 표시만 남는다
  const stored = JSON.parse(store.getItem('fs.current.result')).result
  assert.equal(stored.explanation_for_parent, undefined)
  assert.equal(stored.explanation_hidden, true)
  // 판정이 갱신돼도 저장소에는 설명이 들어가지 않는다
  commitResultUpdate(a.receipt, { ...withAi, receipt: 'r-a3' })
  assert.doesNotMatch(store.getItem('fs.current.result'), /AI가 쓴 문장/)
})

test('#166 로그아웃은 이 탭 결과를 지우고 다른 탭에 알린다', () => {
  beginCurrentResult(a)
  markResultUnavailable('used')
  beginCurrentResult(a)
  const events = []
  globalThis.localStorage.setItem = (key, value) => events.push([key, value])
  announceLogout()
  assert.equal(loadCurrentResult(), null)
  assert.ok(events.some(([key]) => key === 'fs.logout'))
})

test('#166 다른 탭의 로그아웃 알림을 받으면 결과를 지우고 알려 준다', () => {
  const listeners = {}
  const target = { addEventListener: (type, fn) => { listeners[type] = fn }, removeEventListener: type => { delete listeners[type] } }
  let called = 0
  const stop = listenForLogout(() => called++, target)
  beginCurrentResult(a)
  listeners.storage({ key: 'other', newValue: '1' })
  assert.notEqual(loadCurrentResult(), null)
  listeners.storage({ key: 'fs.logout', newValue: '123' })
  assert.equal(loadCurrentResult(), null)
  assert.equal(called, 1)
  stop()
  assert.equal(listeners.storage, undefined)
})

test('#19 결과를 다시 열면 가족의 "안 보냈어요"로 올라간 위험을 반영하고, 낮은 단계로 내리지 않는다', async () => {
  const signed = { level: '위험', fired_rules: ['R7', 'R5'], receipt: 'r-a-confirmed' }
  const denied = { ...pending, state: 'responded', answer: 'not_sent', confirmedResult: signed }
  beginCurrentResult(a)
  bindCurrentRequest(a.receipt, pending)
  assert.equal((await reconcileFamilyAnswer(async () => denied)).level, '위험')
  assert.equal(loadCurrentResult().level, '위험')
  // 이미 반영한 뒤에는 다시 서명하지 않는다
  assert.equal((await reconcileFamilyAnswer(async () => ({ ...denied, confirmedResult: undefined }), () => assert.fail())).level, '위험')

  const danger = { level: '위험', fired_rules: ['R3'], receipt: 'r-d' }
  beginCurrentResult(danger)
  bindCurrentRequest(danger.receipt, pending)
  const lower = { ...denied, confirmedResult: { level: '주의', fired_rules: ['R5'], receipt: 'r-low' } }
  assert.equal((await reconcileFamilyAnswer(async () => lower)).level, '위험')
  assert.equal(loadCurrentResult().receipt, 'r-d')
})

test('#19 묶인 요청이 없으면 서버에 묻지 않는다', async () => {
  beginCurrentResult(a)
  assert.equal(await reconcileFamilyAnswer(() => assert.fail()), null)
  clearCurrentResult()
  assert.equal(await reconcileFamilyAnswer(() => assert.fail()), null)
})

test('#80 예시(연습)에서 고른 피싱 도움은 실제 가족 요청에 표시하지 않는다', () => {
  beginCurrentResult(a)
  bindCurrentRequest(a.receipt, pending)
  assert.equal(deviceSuspectTarget({ infected: true }, { practice: true }), null)
  assert.equal(deviceSuspectTarget({ infected: false }, {}), null)
  assert.equal(deviceSuspectTarget({ infected: true }, {}), pending.id)
})
