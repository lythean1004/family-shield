// 부모님 판별 흐름의 현재 상태 (P2 → P4 → P6 → P8)
//
// 1회용 토큰(D34)은 한 번 조회하면 사라지므로, 받은 결과를 이 탭의 sessionStorage에만 둔다.
// 탭을 닫으면 사라진다. 원문은 처음부터 없다(스킬 서버가 화면용 필드만 보냄).
const KEY_RESULT = 'fs.current.result'
const KEY_REQUEST = 'fs.current.request' // 예전 탭 형식. 읽지 않고 지우기만 한다
const KEY_GONE = 'fs.current.gone'       // "이 결과는 다시 볼 수 없어요" 상태(이유만, 결과 내용 없음)
const KEY_LOGOUT = 'fs.logout'           // 다른 탭에 로그아웃을 알리는 localStorage 신호
export const RESULT_TTL_MS = 24 * 60 * 60 * 1000 // 처음 받은 때부터 24시간(보안 점검 #125)
import { api } from './api.js'
import { ANSWERS, REQUEST_TYPES, confirmStore } from './confirm.js'
import { levelKey } from './result.js'
export async function updateResultContext(result,context) {
  return (await api('/result/context',{receipt:result?.receipt,...context})).result
}

function ss() {
  return typeof sessionStorage === 'undefined' ? null : sessionStorage
}

// AI 설명은 브라우저 저장소에 쓰지 않고 이 페이지 메모리에만 둔다(보안 점검 #164).
// 새로고침하면 사라진다(설명 줄만 빠지고 판정은 그대로).
let liveExplanation = null // { receipt, lines }

function readEntry() {
  try {
    const value = JSON.parse(ss()?.getItem(KEY_RESULT) ?? 'null')
    if (value?.version === 2 && value.result?.level && Number.isFinite(value.expiresAt)) {
      if (Date.now() < value.expiresAt) return value
    }
    // 기한이 지났거나 기한을 알 수 없는 예전 형식은 지운다(보안 점검 #125)
    if (value) clearCurrentResult()
  } catch { clearCurrentResult() }
  return null
}

function writeEntry(result, request, expiresAt) {
  const { explanation_for_parent: lines, ...stored } = result
  if (lines?.length) {
    liveExplanation = { receipt: result.receipt, lines }
    stored.explanation_hidden = true
  }
  ss()?.setItem(KEY_RESULT, JSON.stringify({ version: 2, result: stored, request, expiresAt }))
  ss()?.removeItem(KEY_REQUEST)
}

export function beginCurrentResult(result) {
  liveExplanation = null
  ss()?.removeItem(KEY_GONE)
  writeEntry(result, null, Date.now() + RESULT_TTL_MS)
}

export function loadCurrentResult() {
  const result = readEntry()?.result
  if (!result) return null
  if (liveExplanation && liveExplanation.receipt === result.receipt) {
    const { explanation_hidden, ...shown } = result
    return { ...shown, explanation_for_parent: liveExplanation.lines }
  }
  return result
}

export function commitResultUpdate(previousReceipt, result) {
  const current = readEntry()
  if (!previousReceipt || current?.result.receipt !== previousReceipt || !result?.receipt) return false
  // 같은 문자의 판정 갱신: 이 화면 메모리의 설명은 이어 쓰되 저장 기한은 처음 그대로
  const carried = liveExplanation?.receipt === previousReceipt ? liveExplanation.lines : null
  writeEntry(result, current.request ?? null, current.expiresAt)
  if (carried && !result.explanation_for_parent?.length) liveExplanation = { receipt: result.receipt, lines: carried }
  return true
}

export function bindCurrentRequest(receipt, request) {
  const current = readEntry()
  if (!receipt || current?.result.receipt !== receipt || !request?.id || !request.checkId) return false
  writeEntry(current.result, { id: request.id, checkId: request.checkId }, current.expiresAt)
  return true
}

export function loadCurrentRequestId() {
  return readEntry()?.request?.id ?? null
}

// 이 탭의 결과·요청 연결·"볼 수 없음" 표시를 모두 지운다
export function clearCurrentResult() {
  liveExplanation = null
  for (const key of [KEY_RESULT, KEY_REQUEST, KEY_GONE]) ss()?.removeItem(key)
}

// 새 결과 링크(?t=)가 왔는데 받지 못하면, 이전 문자의 결과를 지우고 "볼 수 없음"만 남긴다(보안 점검 #18).
// 새로고침해도 이전 결과가 아니라 이 상태가 보인다. 새 분석을 시작하면 지워진다.
export function markResultUnavailable(reason) {
  clearCurrentResult()
  ss()?.setItem(KEY_GONE, String(reason || 'missing'))
}

export function loadUnavailableReason() {
  return ss()?.getItem(KEY_GONE) ?? null
}

// 로그아웃: 이 탭 결과를 지우고 같은 브라우저의 다른 탭에도 알린다(보안 점검 #166).
export function announceLogout(storage = globalThis.localStorage) {
  clearCurrentResult()
  try { storage?.setItem(KEY_LOGOUT, String(Date.now())); storage?.removeItem(KEY_LOGOUT) } catch { /* 이 탭만 지움 */ }
}

export function listenForLogout(onLogout, target = globalThis.window) {
  const onStorage = (event) => {
    if (event.key !== KEY_LOGOUT || !event.newValue) return
    clearCurrentResult()
    onLogout?.()
  }
  target?.addEventListener('storage', onStorage)
  return () => target?.removeEventListener('storage', onStorage)
}

export async function getCurrentRequest(expectedId, getRequest = confirmStore.get) {
  const entry = readEntry()
  const id = entry?.request?.id
  if (!id || (expectedId && expectedId !== id)) return null
  const request = await getRequest(id)
  if (request?.id !== id || !request.checkId) return null
  const active = readEntry()?.request
  return active?.id === id && active.checkId === request.checkId ? request : null
}

// 도움 화면에서 고른 일이 실제 가족 요청에 "휴대폰이 해킹됐을 수 있어요"로 갈 요청 ID.
// 예시(연습)에서 온 경우는 연습 안에서만(보안 점검 #80).
export function deviceSuspectTarget(choice, { practice = false } = {}) {
  if (!choice?.infected || practice) return null
  return loadCurrentRequestId()
}

export function canReportOriginalCall(request) {
  return request?.requestType === REQUEST_TYPES.IMPERSONATION && !request.deviceSuspect &&
    ['pending', 'expired', 'responded'].includes(request.state)
}

export async function readFamilyAnswer(expectedId, getRequest = confirmStore.get, resign = updateResultContext) {
  const request = await getCurrentRequest(expectedId, getRequest)
  const current = readEntry()
  if (!request || current?.request?.id !== request.id) return null
  const base = current.result
  if (request.state !== 'responded' || request.requestType !== REQUEST_TYPES.IMPERSONATION || request.answer !== ANSWERS.NOT_SENT) {
    return { request, result: base }
  }
  // 이미 반영한 가족 답이면 다시 서명하지 않는다
  if (base.fired_rules?.includes('R5')) return { request, result: base }

  let signed = request.confirmedResult
  if (!signed?.receipt) {
    // Older API versions support the same signed context update as the original-number call screen.
    signed = await resign(base, { familyDenied: true })
  } else {
    // Parents may have added a prior call or identified a relation since sending this request.
    const context = {}
    if (base.fired_rules?.includes('R2') && !signed.fired_rules.includes('R2')) context.calledBefore = true
    if (base.impersonated_relation && base.impersonated_relation !== signed.impersonated_relation) {
      context.relation = base.impersonated_relation
    }
    if (Object.keys(context).length) signed = await resign(signed, context)
  }
  const active = readEntry()
  if (active?.request?.id !== request.id || active.request.checkId !== request.checkId) return null
  if (active.result.receipt !== base.receipt) {
    // Another read may already have saved the signed family answer while this one was awaiting a re-sign.
    return active.result.fired_rules?.includes('R5') ? { request, result: active.result } : null
  }
  // 가족 답으로 단계가 내려가는 일은 없다. 서명이 더 낮으면 지금 판정을 그대로 둔다
  if (LEVEL_RANK[levelKey(signed?.level)] < LEVEL_RANK[levelKey(base.level)]) return { request, result: base }
  const result = { ...base, ...signed }
  commitResultUpdate(base.receipt, result)
  return { request, result }
}

const LEVEL_RANK = { check: 0, caution: 1, danger: 2 }

// 결과 화면에 다시 들어오거나 돌아왔을 때: 묶인 가족 요청의 답을 다시 확인해 더 높은 단계를 지킨다(보안 점검 #19)
export async function reconcileFamilyAnswer(getRequest = confirmStore.get, resign = updateResultContext) {
  const id = loadCurrentRequestId()
  if (!id) return null
  const view = await readFamilyAnswer(id, getRequest, resign)
  const current = loadCurrentResult()
  if (!view || !current) return current
  return LEVEL_RANK[levelKey(view.result.level)] >= LEVEL_RANK[levelKey(current.level)] ? loadCurrentResult() : current
}

/**
 * 1회용 토큰으로 결과를 받아 온다(PRD 13-4). 스킬 서버 GET /api/result?t=…
 * @returns {Promise<{ ok: true, result: object } | { ok: false, reason: 'used'|'expired'|'missing'|'network' }>}
 */
export async function fetchResultByToken(token, { fetchImpl = fetch, base = '' } = {}) {
  try {
    const res = await fetchImpl(`${base}/api/result?t=${encodeURIComponent(token)}`, {
      headers: { accept: 'application/json' },
      cache: 'no-store',
    })
    const body = await res.json().catch(() => null)
    if (res.ok && body?.ok && body.result) return { ok: true, result: body.result }
    return { ok: false, reason: body?.reason ?? 'missing' }
  } catch {
    return { ok: false, reason: 'network' }
  }
}
