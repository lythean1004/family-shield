// 2026-12-04 보안 점검 #147 #153 #141 #70: 화면 밖 규칙만 따로 검사
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ANSWERS_LINK, parentAnswerLine } from '../data/confirm.js'
import { captureSharedText, takeSharedText } from '../data/share.js'
import { logout } from '../data/logout.js'
import { isAuthError } from '../data/api.js'

test('#147 "제가 전화할게요"에만 전화가 온다는 약속을 쓴다', () => {
  const promise = /전화할 거예요|전화가 올/
  for (const a of [ANSWERS_LINK.DONT_PRESS, ANSWERS_LINK.WAIT]) {
    const line = parentAnswerLine(a, '딸')
    assert.doesNotMatch(line, promise)
    assert.match(line, /원래 번호/)
    assert.doesNotMatch(line, /안전/)
  }
  assert.notEqual(parentAnswerLine(ANSWERS_LINK.DONT_PRESS, '딸'), parentAnswerLine(ANSWERS_LINK.WAIT, '딸'))
})

test('#153 공유받은 문자는 메모리로 옮기고 주소창에서 바로 지운다', () => {
  const calls = []
  const loc = { pathname: '/share', search: '?text=%EC%97%84%EB%A7%88%20%EB%82%98%EC%95%BC&url=http%3A%2F%2Fx.kr', hash: '' }
  assert.equal(captureSharedText(loc, { replaceState: (...args) => calls.push(args) }), true)
  assert.deepEqual(calls, [[null, '', '/share']])
  assert.equal(takeSharedText(), '엄마 나야\nhttp://x.kr')
  assert.equal(takeSharedText(), '') // 한 번만 꺼낸다
  assert.equal(captureSharedText({ pathname: '/check/input', search: '?text=x', hash: '' }, { replaceState: () => assert.fail() }), false)
})

test('#141 로그아웃 때 이 기기의 알림 등록을 먼저 끊는다', async () => {
  const calls = []
  let unsubscribed = false
  const sub = { endpoint: 'https://push.example/abc', unsubscribe: async () => { unsubscribed = true } }
  const nav = { serviceWorker: { getRegistration: async () => ({ pushManager: { getSubscription: async () => sub } }) } }
  const apiImpl = async (path, body) => { calls.push([path, body]); return path === '/push/identify' ? { ok: true, id: 's1' } : { ok: true } }
  await logout({ apiImpl, nav, announce: () => calls.push(['announce']) })
  assert.deepEqual(calls, [
    ['/push/identify', { endpoint: sub.endpoint }], ['/push/revoke', { id: 's1' }], ['/auth/logout', {}], ['announce'],
  ])
  assert.equal(unsubscribed, true)
})

test('#141 알림 해제가 실패해도 로그아웃은 한다', async () => {
  const calls = []
  let unsubscribed = false
  const sub = { endpoint: 'e', unsubscribe: async () => { unsubscribed = true } }
  const nav = { serviceWorker: { getRegistration: async () => ({ pushManager: { getSubscription: async () => sub } }) } }
  const apiImpl = async (path) => { calls.push(path); if (path.startsWith('/push')) throw new Error('x'); return { ok: true } }
  await logout({ apiImpl, nav, announce: () => {} })
  assert.deepEqual(calls, ['/push/identify', '/auth/logout'])
  assert.equal(unsubscribed, true)
  await logout({ apiImpl: async p => { calls.push(p); return { ok: true } }, nav: {}, announce: () => {} })
  assert.equal(calls.at(-1), '/auth/logout')
})

test('#70 로그인이 끊긴 응답을 알아본다', () => {
  assert.equal(isAuthError({ status: 401 }), true)
  assert.equal(isAuthError({ status: 403 }), true)
  assert.equal(isAuthError({ status: 500 }), false)
  assert.equal(isAuthError(null), false)
})
