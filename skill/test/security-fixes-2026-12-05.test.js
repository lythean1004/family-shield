// 2026-12-05 보안 점검 후속(서버). 기대값은 private/security/2026-12-05-ux-review.md의 "고치면" 칸에서 정했다.
// DB 없이 도는 시험이다. 실제 PostgreSQL 시험은 confirm.test.js(FS_DB_TEST=1)에 있다.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { makeHandler, handleRequest, logPath, KAKAO_HELP_TEXT } from '../src/handler.js'
import { createAuthApi } from '../src/auth-api.js'
import { createConfirmService } from '../src/confirm.js'
import { createFamilyApi } from '../src/family-api.js'
import { createReceipts, createCheckRecorder } from '../src/results.js'
import { hashToken } from '../src/auth.js'

const origin = 'https://fixture.invalid'
const parent = 'fixture-parent', guardian = 'fixture-guardian'
const requestId = '20000000-0000-4000-8000-000000000001'
const checkId = '20000000-0000-4000-8000-000000000002'

async function listen(handler) {
  const server = createServer(handler)
  await new Promise(ok => server.listen(0, '127.0.0.1', ok))
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(ok => server.close(ok)) }
}
const kakao = (utterance, params = {}) => ({
  method: 'POST', headers: { 'content-type': 'application/json', 'x-skill-token': 'h' },
  body: JSON.stringify({ userRequest: { utterance, user: { properties: { botUserKey: 'fixture-user' } }, params } }),
})
const kakaoConfig = (extra = {}) => ({
  headerToken: 'h', webBaseUrl: null, hmacKey: null, maxPerMinute: 1, maxPerDay: 50, maxConcurrent: 8,
  phishingList: null, domainAge: null, kakaoConsentStore: null, ai: { model: '' }, ...extra,
})
const textOf = body => body.template.outputs.find(o => o.simpleText)?.simpleText.text ?? ''

describe('접속 기록·상태 확인 (#157, AI 긴급 끄기)', () => {
  it('가족 요청 ID와 동작 이름은 접속 기록에 남기지 않는다', () => {
    assert.equal(logPath(`/api/confirm/${requestId}/suspect`), '/api/confirm/:id')
    assert.equal(logPath(`/api/confirm/${requestId}/respond`), '/api/confirm/:id')
    assert.equal(logPath(`/api/confirm/${requestId}`), '/api/confirm/:id')
    assert.equal(logPath('/api/confirm'), '/api/confirm')
    assert.equal(logPath('/api/misjudge'), '/api/misjudge')
  })
  it('실제 접속 기록 줄에도 ID가 없다', async ({ mock }) => {
    const lines = []
    mock.method(console, 'log', line => lines.push(String(line)))
    const s = await listen(makeHandler(kakaoConfig()))
    try { await fetch(`${s.base}/api/confirm/${requestId}/suspect`, { method: 'POST' }) } finally { await s.close() }
    assert.ok(lines.some(l => l.includes('/api/confirm/:id')))
    assert.ok(!lines.some(l => l.includes(requestId) || l.includes('suspect')))
  })
  it('AI_ENABLED=0이면 /health는 모델 이름 대신 꺼짐을 알린다', async () => {
    const s = await listen(makeHandler(kakaoConfig({ ai: { enabled: false, model: 'secret-model-name' } })))
    try {
      const body = await (await fetch(`${s.base}/health`)).json()
      assert.equal(body.ai, 'disabled')
      assert.ok(!JSON.stringify(body).includes('secret-model-name'))
    } finally { await s.close() }
  })
})

describe('카카오 통화 중 경고·도움 버튼 (#100, #20)', () => {
  it('한도에 걸려도 통화 중이면 끊으라는 경고를 보낸다', async () => {
    const s = await listen(makeHandler(kakaoConfig()))
    try {
      await fetch(`${s.base}/api/kakao-skill`, kakao('엄마 나 폰 고장났어'))
      const limited = await fetch(`${s.base}/api/kakao-skill`, kakao('엄마 나 폰 고장났어'))
      assert.equal(limited.status, 429)
      const call = await fetch(`${s.base}/api/kakao-skill`, kakao('검찰청입니다', { call_in_progress: 'true' }))
      assert.equal(call.status, 200)
      const text = textOf(await call.json())
      assert.match(text, /^지금 바로 전화를 끊으세요/)
      assert.doesNotMatch(text, /잠시|다시 시도/)
    } finally { await s.close() }
  })
  it('‘도움이 필요해요’는 판정 대신 도움 안내를 보내고, 한도에 걸려도 나간다', async () => {
    const s = await listen(makeHandler(kakaoConfig()))
    try {
      await fetch(`${s.base}/api/kakao-skill`, kakao('엄마 나 폰 고장났어'))
      const reply = await fetch(`${s.base}/api/kakao-skill`, kakao('도움이 필요해요'))
      assert.equal(reply.status, 200)
      const text = textOf(await reply.json())
      assert.equal(text, KAKAO_HELP_TEXT)
      assert.doesNotMatch(text, /위험\]|주의\]|확인 필요\]/)
    } finally { await s.close() }
  })
  it('통화 중 답의 버튼 문장과 도움 안내가 연결된다', async () => {
    const r = await handleRequest({ utterance: '검찰청입니다', parentInputs: { call_in_progress: true } }, { ai: null })
    const button = r.body.template.quickReplies.find(q => q.label === '도움이 필요해요')
    assert.equal(button.messageText, '도움이 필요해요')
    const help = await handleRequest({ utterance: button.messageText }, { ai: null })
    assert.equal(textOf(help.body), KAKAO_HELP_TEXT)
    // 번호는 근거 카드에서 확인된 112만
    assert.deepEqual(KAKAO_HELP_TEXT.match(/\d{3,}/g), ['112'])
  })
})

function authFixture({ limited = false, session = { userId: guardian } } = {}) {
  const calls = { invite: 0, consent: 0, limits: [] }
  const auth = {
    authenticate: async () => session,
    profile: async userId => ({ userId }),
    invite: async () => { calls.invite++; return { code: '12345678', expiresAt: 1 } },
    consent: async () => { calls.consent++; return { ok: true } },
    checkLimit: async subject => { calls.limits.push(subject); if (limited) throw Object.assign(new Error('rate_limited'), { status: 429, reason: 'rate_limited' }) },
  }
  const api = createAuthApi(auth, { webBaseUrl: origin })
  async function call(method, url, body) {
    let reply
    await api({ method, url, headers: { origin, 'x-fs-request': '1', cookie: `fs_session=${'a'.repeat(43)}` } },
      (status, data, headers = {}) => { reply = { status, data, headers } }, async () => JSON.stringify(body))
    return reply
  }
  return { calls, call }
}

describe('로그인·초대·동의 (#65, #32, #130)', () => {
  it('세션 조회 응답은 로그인 쿠키를 다시 쓰지 않는다', async () => {
    const f = authFixture()
    const reply = await f.call('GET', '/api/auth/session')
    assert.equal(reply.status, 200)
    assert.equal(reply.data.session.userId, guardian)
    assert.equal(Object.keys(reply.headers).some(k => k.toLowerCase() === 'set-cookie'), false)
  })
  it('초대 코드는 화면의 보호자와 지금 로그인한 보호자가 같을 때만 만든다', async () => {
    const f = authFixture()
    for (const body of [{ relation: '딸' }, { relation: '딸', guardianId: 'other-guardian' }]) {
      const reply = await f.call('POST', '/api/circle/invite', body)
      assert.equal(reply.status, 409)
      assert.equal(reply.data.reason, 'session_changed')
    }
    assert.equal(f.calls.invite, 0)
    const ok = await f.call('POST', '/api/circle/invite', { relation: '딸', guardianId: guardian })
    assert.equal(ok.status, 200)
    assert.equal(f.calls.invite, 1)
  })
  it('동의 철회(끄기)는 저장 한도에 걸리지 않고, 허락은 한도를 지킨다', async () => {
    const f = authFixture({ limited: true, session: { userId: parent } })
    const body = { circleId: 'c', item: 'family_alert', textVersion: 'v' }
    const off = await f.call('POST', '/api/consent', { ...body, granted: false })
    assert.equal(off.status, 200)
    const on = await f.call('POST', '/api/consent', { ...body, granted: true })
    assert.equal(on.status, 429)
    assert.equal(f.calls.consent, 1)
  })
})

// 확인 요청·오판 신고·검사 기록용 가짜 DB. SQL 조각으로 응답한다.
function confirmFixture({ result, existing = null, check = null, reports = [] } = {}) {
  const receipts = createReceipts('local-security-fixture-key')
  const log = { inserts: [], checkInserts: [], checkUpdates: [], notifications: 0 }
  const row = existing && {
    id: requestId, check_id: checkId, circle_id: 'circle', created_by: parent, target_member_id: guardian,
    level: 'caution', fired_rules: ['R7'], signals_final: [], impersonation_type: 'none', impersonated_relation: null,
    receipt_hash: 'old', case_key: 'case-old-00000000001', created_at: new Date(), purge_at: new Date(Date.now() + 86400000), ...existing,
  }
  const tx = { async query(sql, params = []) {
    if (sql.includes('pg_advisory_xact_lock') || sql.includes('set local role')) return { rows: [] }
    if (sql.includes('select id from public.circles')) return { rows: [{ id: 'circle' }] }
    if (sql.includes('select distinct on(item)')) return { rows: ['family_alert', 'impersonation_check', 'check_log'].map(item => ({ item, granted: true })) }
    if (sql.includes("item='check_log'")) return { rows: [{ granted: true }] }
    if (sql.includes('m.name_for_parent') && sql.includes('cr.id=$1')) {
      const id = params[0]
      if (row && id === row.id) return { rows: [structuredClone(row)] }
      const inserted = log.inserts.find(i => i.id === id)
      return { rows: inserted ? [{ ...structuredClone(row ?? {}), ...inserted, check_id: checkId, circle_id: 'circle', created_by: parent,
        target_member_id: guardian, state: 'pending', deadline_at: new Date(Date.now() + 300000), created_at: new Date(), level: 'caution' }] : [] }
    }
    if (sql.includes('m.name_for_parent') && sql.includes('case_key')) return { rows: row && params.includes(row.case_key) ? [structuredClone(row)] : [] }
    if (sql.includes('select user_id,relation')) return { rows: [{ user_id: guardian, relation: '딸' }] }
    if (sql.includes('from public.checks') && sql.includes('case_key') && sql.startsWith('select')) {
      return { rows: check && params.includes(check.case_key) ? [check] : [] }
    }
    if (sql.includes('insert into public.checks')) { log.checkInserts.push(params); return { rows: [{ id: checkId }] } }
    if (sql.includes('update public.checks')) { log.checkUpdates.push(params); return { rows: [] } }
    if (sql.includes('insert into public.confirm_requests')) {
      const id = `20000000-0000-4000-8000-00000000010${log.inserts.length}`
      log.inserts.push({ id, kind: params[2] })
      return { rows: [{ id }] }
    }
    if (sql.includes('insert into public.misjudge_reports')) {
      const key = params[params.length - 1]
      if (reports.some(r => r.key === key)) return { rows: [] }
      reports.push({ key, id: `report-${reports.length}` })
      return { rows: [{ id: reports.at(-1).id }] }
    }
    if (sql.includes('from public.misjudge_reports')) return { rows: reports.filter(r => params.includes(r.key)).map(r => ({ id: r.id })) }
    throw new Error(`unexpected query: ${sql}`)
  } }
  const db = { user: (_u, op) => op(tx) }
  const service = createConfirmService(db, receipts)
  const recordCheck = createCheckRecorder(db, receipts)
  const api = createFamilyApi({ authenticate: () => ({ userId: parent }), checkLimit: async () => {} }, service, { webBaseUrl: origin },
    { notify: async () => { log.notifications++ }, recordCheck })
  async function post(url, body) {
    let reply
    await api({ url, method: 'POST', headers: { origin, 'x-fs-request': '1' } }, (status, data) => { reply = { status, data } }, async () => JSON.stringify(body))
    return reply
  }
  const receipt = result && receipts.issue(result, parent)
  return { receipts, log, reports, service, recordCheck, post, receipt }
}
const linkOnly = { level: '주의', fired_rules: ['R7'], signals_final: ['SIG_LINK'], impersonation_type: 'none' }
const familyResult = { level: '주의', fired_rules: ['R7'], signals_final: ['SIG_FAMILY_IMPERSONATION'], impersonation_type: 'family', impersonated_relation: '딸' }

describe('가족 확인 요청 (#54, #134)', () => {
  it('요청 종류는 서명된 결과로 서버가 정한다(링크만 있는 결과는 가족 사칭 확인이 되지 않는다)', async () => {
    const f = confirmFixture({ result: linkOnly })
    const reply = await f.post('/api/confirm', { receipt: f.receipt, requestType: 'impersonation', processingConsent: true })
    assert.equal(reply.status, 200)
    assert.equal(f.log.inserts[0].kind, 'official_check')
    assert.equal(reply.data.request.requestType, 'link_check')
    const fam = confirmFixture({ result: familyResult })
    await fam.post('/api/confirm', { receipt: fam.receipt, requestType: 'link_check' })
    assert.equal(fam.log.inserts[0].kind, 'family_check')
  })
  it('만료된 요청을 다시 물으면 새 요청을 만들고 알린다', async () => {
    const f = confirmFixture({ result: familyResult, existing: { state: 'pending', kind: 'family_check', deadline_at: new Date(Date.now() - 1000) } })
    // 같은 결과(같은 사례 키)로 다시 묻는다
    const receipt = f.receipts.issue(familyResult, parent, { caseKey: 'case-old-00000000001' })
    const reply = await f.post('/api/confirm', { receipt })
    assert.equal(reply.status, 200)
    assert.equal(f.log.inserts.length, 1)
    assert.equal(f.log.notifications, 1)
    assert.notEqual(reply.data.request.id, requestId)
    assert.equal(reply.data.request.state, 'pending')
  })
  it('아직 살아 있는 요청은 다시 물어도 같은 요청이고 알리지 않는다', async () => {
    const f = confirmFixture({ result: familyResult, existing: { state: 'pending', kind: 'family_check', deadline_at: new Date(Date.now() + 60000) } })
    const receipt = f.receipts.issue(familyResult, parent, { caseKey: 'case-old-00000000001' })
    const reply = await f.post('/api/confirm', { receipt })
    assert.equal(reply.data.request.id, requestId)
    assert.equal(f.log.inserts.length + f.log.notifications, 0)
  })
})

describe('같은 결과의 기록은 한 번만 (#129, C3, #19)', () => {
  it('결과 갱신으로 다시 발급한 영수증도 처음 사례 키를 이어받는다', async () => {
    const f = confirmFixture({ result: linkOnly })
    const first = f.receipts.readMeta(f.receipt, parent).caseKey
    const updated = await f.service.context(parent, { receipt: f.receipt, calledBefore: true })
    assert.equal(updated.result.level, '위험')
    assert.equal(f.receipts.readMeta(updated.result.receipt, parent).caseKey, first)
    assert.notEqual(hashToken(updated.result.receipt), hashToken(f.receipt))
  })
  it('같은 사례의 검사 기록은 새로 쌓지 않고, 더 높은 단계로만 고친다', async () => {
    const f = confirmFixture({ result: linkOnly, check: { id: checkId, level: 'caution', case_key: 'case-one-00000000001' } })
    const raised = f.receipts.issue({ ...linkOnly, level: '위험', fired_rules: ['R7', 'R2'] }, parent, { caseKey: 'case-one-00000000001' })
    assert.equal(await f.recordCheck(parent, raised), checkId)
    assert.equal(f.log.checkInserts.length, 0)
    assert.equal(f.log.checkUpdates.length, 1)
    assert.ok(f.log.checkUpdates[0].includes('danger'))
    // 더 낮은 결과로는 고치지 않는다
    const g = confirmFixture({ result: linkOnly, check: { id: checkId, level: 'danger', case_key: 'case-one-00000000001' } })
    assert.equal(await g.recordCheck(parent, g.receipts.issue(linkOnly, parent, { caseKey: 'case-one-00000000001' })), checkId)
    assert.equal(g.log.checkUpdates.length + g.log.checkInserts.length, 0)
  })
  it('같은 결과의 오판 신고는 한 건만 저장하고 처음 신고를 돌려준다', async () => {
    const f = confirmFixture({ result: linkOnly })
    const first = await f.post('/api/misjudge', { receipt: f.receipt, reason: 'false_alarm', shareConsent: true })
    const updated = await f.service.context(parent, { receipt: f.receipt, calledBefore: true })
    const again = await f.post('/api/misjudge', { receipt: updated.result.receipt, reason: 'other', shareConsent: true })
    assert.equal(first.status, 200)
    assert.equal(again.data.id, first.data.id)
    assert.equal(f.reports.length, 1)
    // 신고에 남는 키는 검사 기록의 사례 키와 다르다(신고를 90일 보관해도 검사 기록과 잇지 않는다)
    assert.notEqual(f.reports[0].key, f.receipts.readMeta(f.receipt, parent).caseKey)
  })
  it('발신 부인 답이 있는 요청을 다시 열면 위험 결과를 같은 사례 키로 준다', async () => {
    const f = confirmFixture({ existing: { state: 'responded', kind: 'family_check', response: { answer: 'not_sent' }, impersonation_type: 'family',
      impersonated_relation: '딸', signals_final: ['SIG_FAMILY_IMPERSONATION'], deadline_at: new Date(Date.now() - 1000) } })
    const view = await f.service.get(parent, requestId)
    assert.equal(view.summary.level, '위험')
    assert.equal(view.confirmedResult.level, '위험')
    assert.equal(f.receipts.readMeta(view.confirmedResult.receipt, parent).caseKey, 'case-old-00000000001')
  })
})
