import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { hashToken, fail } from './auth.js'
import { createResultToken, isTokenFormat } from '../../packages/core/src/result-token.js'
import { summarize } from '../../packages/core/src/summarizer.js'
import { isKnownRuleId } from '../../packages/core/src/rule-engine.js'
import { AI_STATES } from '../../packages/core/src/ai-state.js'
import * as signals from '../../packages/core/src/signals.js'

export const LEVEL_TO_DB = {위험:'danger',주의:'caution',확인필요:'check'}
export const LEVEL_FROM_DB = {danger:'위험',caution:'주의',check:'확인필요'}
const SIGNALS = new Set(Object.entries(signals).filter(([k])=>k.startsWith('SIG_')).map(([,v])=>v))
export function storedResult(result) {
  const validSignals=(result.signals_final||[]).filter(s=>SIGNALS.has(s))
  const relation=signals.ALLOWED_RELATIONS.has(result.impersonated_relation)?result.impersonated_relation:null
  return {
    level:LEVEL_TO_DB[result.level] ? result.level : '확인필요',
    fired_rules:(result.fired_rules||[]).filter(isKnownRuleId),
    signals_final:validSignals,
    impersonation_type:signals.IMPERSONATION_TYPES.has(result.impersonation_type)?result.impersonation_type:'unknown',
    impersonated_relation:relation,
    fallback_used:!!result.fallback_used,
    // AI 문장은 저장하지 않고, 어떤 경우였는지만(카카오·웹 일치, 운영자 A안). 이전 결과는 null
    ai_state:AI_STATES.includes(result.ai_state)?result.ai_state:null,
    explanation_for_parent:[],
    summary:summarize(validSignals,{impersonated_relation:relation}),
  }
}
export function rowResult(row) {
  return storedResult({...row,level:LEVEL_FROM_DB[row.level]})
}
const CASE_KEY=/^[A-Za-z0-9_-]{16,64}$/
export function createReceipts(key) {
  const sign = value=>createHmac('sha256',key).update(value).digest('base64url')
  /** 서명과 계정만 확인한다(만료는 보지 않음) */
  function decode(receipt,userId) {
    if(typeof receipt!=='string'||receipt.length>10000) fail(400,'result_expired')
    const parts=receipt.split('.')
    if(parts.length!==2) fail(400,'result_expired')
    const expected=Buffer.from(sign(parts[0])),actual=Buffer.from(parts[1])
    if(expected.length!==actual.length||!timingSafeEqual(expected,actual)) fail(400,'result_expired')
    let data
    try{data=JSON.parse(Buffer.from(parts[0],'base64url').toString())}catch{fail(400,'result_expired')}
    if(data.userId&&data.userId!==userId) fail(400,'result_expired')
    // 2026-12-05 보안 점검 C3·#129: 같은 결과의 사례 키. 이 키가 없던 이전 영수증은 영수증 자체로 구분한다
    data.caseKey=CASE_KEY.test(data.caseKey)?data.caseKey:hashToken(receipt)
    return data
  }
  /** read와 같지만 만료 시각과 사례 키도 함께 돌려준다. 만료+expiredAsNull이면 result만 null */
  function readMeta(receipt,userId,{expiredAsNull=false}={}) {
    const data=decode(receipt,userId)
    if(data.expiresAt<=Date.now()) {
      if(!expiredAsNull) fail(400,'result_expired')
      return {result:null,expiresAt:null,caseKey:data.caseKey}
    }
    return {result:data.result,expiresAt:data.expiresAt,caseKey:data.caseKey}
  }
  return {
    // expiresAt을 주면 그 시각을 그대로 쓴다(다시 발급해도 처음 만료를 넘지 못하게, 2026-12-04 보안 점검)
    // caseKey를 주면 같은 결과의 사례로 이어 간다(결과 갱신·가족 답 반영). 없으면 새 사례(무작위, 원문과 무관)
    issue(result,userId=null,{expiresAt,caseKey}={}) {
      const until=Number.isFinite(expiresAt)?Math.min(expiresAt,Date.now()+600000):Date.now()+600000
      const payload=Buffer.from(JSON.stringify({result:storedResult(result),userId,expiresAt:until,nonce:randomBytes(16).toString('hex'),
        caseKey:CASE_KEY.test(caseKey)?caseKey:randomBytes(16).toString('hex')})).toString('base64url')
      return `${payload}.${sign(payload)}`
    },
    readMeta,
    /** read와 같지만 만료 시각도 함께 돌려준다 */
    readWithExpiry(receipt,userId,options) {
      const {result,expiresAt}=readMeta(receipt,userId,options)
      return {result,expiresAt}
    },
    /** 만료된 영수증에서도 서명이 맞으면 사례 키를 꺼낸다(원래 통화 결과 복구용) */
    caseOf(receipt,userId) { return decode(receipt,userId).caseKey },
    read(receipt,userId,options) { return readMeta(receipt,userId,options).result },
  }
}
/** DB checks 행에 저장하는 칸(원문·AI 문장 없음). 시험에서 운영과 같은 저장 형태를 재현할 때도 쓴다 */
export function checkColumns(result) {
  const r=storedResult(result)
  return {level:LEVEL_TO_DB[r.level],signals_final:r.signals_final,fired_rules:r.fired_rules,impersonation_type:r.impersonation_type,
    impersonated_relation:r.impersonated_relation,fallback_used:r.fallback_used,ai_state:r.ai_state}
}
export async function insertCheck(tx,result,{userId=null,circleId=null,channel='web',receiptHash=null,caseKey=null}={}) {
  const c=checkColumns(result)
  const {rows:[row]}=await tx.query(`insert into public.checks(circle_id,created_by,input_channel,level,signals_final,
    fired_rules,impersonation_type,impersonated_relation,fallback_used,purge_at,receipt_hash,ai_state,case_key)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,now()+$10::interval,$11,$12,$13) returning id`,
    [circleId,userId,channel,c.level,c.signals_final,c.fired_rules,c.impersonation_type,c.impersonated_relation,c.fallback_used,
      userId?'24 hours':'10 minutes',receiptHash,c.ai_state,caseKey])
  return row.id
}
const LEVEL_RANK={check:0,caution:1,danger:2}
/**
 * 2026-12-05 보안 점검 C3: 같은 결과(같은 영수증 또는 같은 사례 키)의 검사 기록은 하나만 둔다.
 * 결과 갱신으로 단계가 올라갔으면 그 기록을 고친다. 단계를 내리지는 않는다. 호출자가 그룹 잠금을 잡고 있어야 한다.
 */
export async function saveCheck(tx,result,{userId,circleId,receiptHash,caseKey}) {
  const {rows:[existing]}=await tx.query(`select id,level from public.checks where created_by=$1
    and (receipt_hash=$2 or case_key=$3) and purge_at>now() order by created_at limit 1`,[userId,receiptHash,caseKey])
  const c=checkColumns(result)
  if(existing&&LEVEL_RANK[c.level]<LEVEL_RANK[existing.level]) return existing.id
  await tx.query('set local role service_role')
  let id=existing?.id
  if(id) await tx.query(`update public.checks set level=$2,signals_final=$3,fired_rules=$4,impersonation_type=$5,
    impersonated_relation=$6,fallback_used=$7,ai_state=$8 where id=$1`,
    [id,c.level,c.signals_final,c.fired_rules,c.impersonation_type,c.impersonated_relation,c.fallback_used,c.ai_state])
  else id=await insertCheck(tx,result,{userId,circleId,receiptHash,caseKey})
  await tx.query('set local role authenticated')
  return id
}
// Called only with server-issued results. Consent and storage share the circle lock
// with consent changes, so a concurrent withdrawal cannot race a new record.
export function createCheckRecorder(db,receipts) {
  return async (userId,receipt) => {
    const {result,caseKey}=receipts.readMeta(receipt,userId),receiptHash=hashToken(receipt)
    return db.user(userId,async tx=>{
      const {rows:[circle]}=await tx.query('select id from public.circles where protected_user_id=$1',[userId])
      if(!circle)return null
      await tx.query('select pg_advisory_xact_lock(hashtextextended($1,0))',[circle.id])
      const {rows:[consent]}=await tx.query("select granted from public.consents where circle_id=$1 and item='check_log' order by created_at desc,id desc limit 1",[circle.id])
      if(!consent?.granted)return null
      return saveCheck(tx,result,{userId,circleId:circle.id,receiptHash,caseKey})
    })
  }
}
export function createDbResultStore(db) {
  return {
    async put(result) {
      return db.service(async tx=>{
        const checkId=await insertCheck(tx,result,{channel:'kakao'})
        const token=createResultToken()
        await tx.query('insert into public.result_tokens(token_hash,check_id,expires_at) values($1,$2,$3)',[token.tokenHash,checkId,new Date(token.expiresAt)])
        return token.token
      })
    },
    async redeem(token) {
      if(!isTokenFormat(token)) return {ok:false,reason:'missing'}
      return db.service(async tx=>{
        const {rows:[r]}=await tx.query('select public.redeem_result_token($1) as id',[hashToken(token)])
        if(!r.id) return {ok:false,reason:'expired'}
        const {rows:[row]}=await tx.query('select * from public.checks where id=$1 and purge_at>now()',[r.id])
        return row?{ok:true,result:rowResult(row)}:{ok:false,reason:'expired'}
      })
    },
  }
}
