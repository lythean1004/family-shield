import { fail, hashToken } from './auth.js'
import { saveCheck, LEVEL_FROM_DB, rowResult } from './results.js'
import { applyParentContext } from '../../packages/core/src/rule-engine.js'
import { ALLOWED_RELATIONS } from '../../packages/core/src/signals.js'

export const PROCESSING_VERSION='confirm-processing-2026-10-28-v1'
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
// 2026-12-05 보안 점검 #54: 요청 종류는 서명된 결과로 서버가 정한다(클라이언트의 requestType은 쓰지 않는다)
const kindOf=result=>result.impersonation_type==='family'?'family_check':'official_check'
const ANSWERS={family_check:['not_sent','will_call','sent'],official_check:['dont_press','will_call','wait']}
const SELECT=`select cr.*,ch.circle_id,ch.created_by,ch.receipt_hash,ch.case_key,ch.level,ch.fired_rules,ch.signals_final,
  ch.impersonation_type,ch.impersonated_relation,ch.sender_last4,ch.fallback_used,
  m.name_for_parent as guardian_name from public.confirm_requests cr
  join public.checks ch on ch.id=cr.check_id
  join public.circle_members m on m.circle_id=ch.circle_id and m.user_id=cr.target_member_id
  where ch.purge_at>now() and m.status='active'`
// 답할 시간이 지난 요청(#134: 다시 물으면 새 요청으로 만들고 알린다)
function expired(row) {
  return row.state==='expired'||(row.state==='pending'&&new Date(row.deadline_at)<=new Date())
}
function confirmedNotSent(row) {
  return row.kind==='family_check'&&row.state==='responded'&&row.response?.answer==='not_sent'
}
async function currentConsent(tx,circleId) {
  const {rows:consents}=await tx.query(`select distinct on(item) item,granted from public.consents
    where circle_id=$1 order by item,created_at desc,id desc`,[circleId])
  return item=>consents.find(consent=>consent.item===item)?.granted
}
function requestView(row,userId) {
  if(!row) return null
  return {
    id:row.id,checkId:row.check_id, state:row.state==='pending'&&new Date(row.deadline_at)<=new Date()?'expired':row.state,
    sentAt:new Date(row.created_at).getTime(),respondedAt:row.responded_at?new Date(row.responded_at).getTime():null,
    requestType:row.kind==='family_check'?'impersonation':'link_check',answer:row.response?.answer||null,
    deviceSuspect:row.device_suspect,guardianName:row.guardian_name||'가족',canRespond:row.target_member_id===userId,
    summary:{level:confirmedNotSent(row)?'위험':LEVEL_FROM_DB[row.level],signals_final:row.signals_final||[],impersonated_relation:row.impersonated_relation,sender_last4:row.sender_last4},
  }
}
export function createConfirmService(db,receipts) {
  async function recoverOriginalCall(userId,body) {
    const caseKey=receipts.caseOf(body.receipt,userId)
    let originalCase=caseKey
    const result=await db.user(userId,async tx=>{
      const {rows:[circle]}=await tx.query('select id from public.circles where protected_user_id=$1',[userId])
      if(!circle) fail(400,'result_expired')
      await tx.query('select pg_advisory_xact_lock(hashtextextended($1,0))',[circle.id])
      // Recover only from the stored check that was originally used for this request.
      // 결과 갱신으로 영수증이 바뀌었어도 같은 사례 키면 같은 검사다(C3)
      const {rows:[row]}=await tx.query(`${SELECT} and cr.id=$1 and ch.created_by=$2 and ch.circle_id=$3 and (ch.receipt_hash=$4 or ch.case_key=$5)`,
        [body.requestId,userId,circle.id,hashToken(body.receipt),caseKey])
      if(!row||row.kind!=='family_check'||row.device_suspect||!['pending','expired','responded'].includes(row.state)) {
        fail(400,'result_expired')
      }
      const granted=await currentConsent(tx,circle.id)
      if(!granted('family_alert')||!granted('impersonation_check')) fail(403,'consent_required')
      originalCase=row.case_key||caseKey
      return applyParentContext(rowResult(row),{family_denied:true})
    })
    return {ok:true,result:{...result,receipt:receipts.issue(result,userId,{caseKey:originalCase})},originalCallRecovered:true}
  }
  async function context(userId,body) {
    const recoverable=body.familyDenied===true&&typeof body.requestId==='string'&&UUID.test(body.requestId)
    const {result,expiresAt,caseKey}=receipts.readMeta(body.receipt,userId,{expiredAsNull:recoverable})
    if(!result) return recoverOriginalCall(userId,body)
    const next={...applyParentContext(result,{
      called_before:body.calledBefore===true,family_denied:body.familyDenied===true,
    })}
    if(ALLOWED_RELATIONS.has(body.relation)&&['family','unknown'].includes(result.impersonation_type)){
      next.impersonated_relation=body.relation;next.impersonation_type='family'
    }
    // 2026-12-04 보안 점검: 새 영수증은 원래 영수증의 만료 시각을 이어받는다(계속 연장 불가)
    // 2026-12-05 보안 점검 C3·#129: 같은 결과의 사례 키를 이어 간다(기록·오판 신고가 한 번만 남게)
    return {ok:true,result:{...next,receipt:receipts.issue(next,userId,{expiresAt,caseKey})}}
  }
  async function create(userId,body) {
    const {result,caseKey}=receipts.readMeta(body.receipt,userId)
    const kind=kindOf(result)
    const receiptHash=hashToken(body.receipt)
    return db.user(userId,async tx=>{
      const {rows:[circle]}=await tx.query('select id from public.circles where protected_user_id=$1',[userId])
      if(!circle) fail(403,'parent_required')
      await tx.query('select pg_advisory_xact_lock(hashtextextended($1,0))',[circle.id])
      const granted=await currentConsent(tx,circle.id)
      if(!granted('family_alert')||!granted('impersonation_check')) fail(403,'consent_required')
      if(!granted('check_log')&&!(body.processingConsent===true&&body.processingVersion===PROCESSING_VERSION)) fail(409,'processing_consent_required')
      // A retried POST returns the original request; no duplicate push or sibling request.
      // 같은 결과(갱신된 영수증 포함)의 요청이 살아 있으면 그 요청을 돌려준다. 답할 시간이 지났으면 새로 묻고 알린다(#134)
      const {rows:[existing]}=await tx.query(`${SELECT} and ch.created_by=$1 and (ch.receipt_hash=$2 or ch.case_key=$3)
        order by cr.created_at desc limit 1`,[userId,receiptHash,caseKey])
      if(existing&&!expired(existing)) return {request:requestView(existing,userId),created:false}
      const {rows:members}=await tx.query(`select user_id,relation from public.circle_members
        where circle_id=$1 and status='active' order by priority,created_at`,[circle.id])
      const target=body.targetId?members.find(m=>m.user_id===body.targetId)
        :members.find(m=>m.relation===result.impersonated_relation)||members[0]
      if(!target) fail(409,'family_missing')
      // Only a signed server result is stored. Free text and client-supplied levels are ignored.
      // RLS authorized the parent/circle/consents above. Only the server may insert a verdict.
      const checkId=existing?existing.check_id:await saveCheck(tx,result,{userId,circleId:circle.id,receiptHash,caseKey})
      const {rows:[row]}=await tx.query(`insert into public.confirm_requests(check_id,target_member_id,kind,sent_at,
        processing_consent_version,processing_consent_at) values($1,$2,$3,now(),$4,now()) returning id`,
        [checkId,target.user_id,kind,granted('check_log')?'check_log':PROCESSING_VERSION])
      const {rows:[request]}=await tx.query(`${SELECT} and cr.id=$1`,[row.id])
      return {request:requestView(request,userId),created:true,targetId:target.user_id}
    })
  }
  async function get(userId,id) {
    if(!UUID.test(id)) return null
    return db.user(userId,async tx=>{
      const {rows:[row]}=await tx.query(`${SELECT} and cr.id=$1`,[id])
      const view=requestView(row,userId)
      if(!row||row.created_by!==userId) return view
      view.sourceReceiptHash=row.receipt_hash
      if(confirmedNotSent(row)) {
        const result=applyParentContext(rowResult(row),{family_denied:true})
        // #19: 다시 열어도 가족 답(위험)을 같은 사례로 서명해 준다. 웹은 더 높은 단계를 유지한다
        view.confirmedResult={...result,receipt:receipts.issue(result,userId,{caseKey:row.case_key||undefined})}
      }
      return view
    })
  }
  async function list(userId) {
    return db.user(userId,async tx=>(await tx.query(`${SELECT} order by cr.created_at desc limit 100`)).rows.map(row=>requestView(row,userId)))
  }
  async function respond(userId,id,answer) {
    if(!UUID.test(id)) fail(404,'missing')
    return db.user(userId,async tx=>{
      let {rows:[row]}=await tx.query(`${SELECT} and cr.id=$1`,[id])
      if(!row||row.target_member_id!==userId) fail(404,'missing')
      await tx.query('select pg_advisory_xact_lock(hashtextextended($1,0))',[row.circle_id])
      if(!ANSWERS[row.kind].includes(answer)) fail(400,'answer')
      const {rows:[changed]}=await tx.query(`update public.confirm_requests set state='responded',response=jsonb_build_object('answer',$2::text),responded_at=now()
        where id=$1 and target_member_id=$3 and state='pending' and deadline_at>now() returning id`,[id,answer,userId])
      if(!changed) fail(409,'already_answered')
      const {rows:[updated]}=await tx.query(`${SELECT} and cr.id=$1`,[id])
      return requestView(updated,userId)
    })
  }
  async function suspect(userId,id) {
    if(!UUID.test(id)) fail(404,'missing')
    return db.user(userId,async tx=>{
      const {rows:[r]}=await tx.query(`update public.confirm_requests cr set device_suspect=true
        where cr.id=$1 and exists (select 1 from public.checks ch join public.circles c on c.id=ch.circle_id
        where ch.id=cr.check_id and c.protected_user_id=$2) returning id`,[id,userId])
      if(!r) fail(404,'missing')
      return {ok:true}
    })
  }
  async function report(userId,body) {
    if(!['false_alarm','missed','other'].includes(body.reason)||body.shareConsent!==true) fail(400,'report_consent')
    const {result,caseKey}=receipts.readMeta(body.receipt,userId)
    // #129: 같은 결과는 한 건만. 검사 기록의 사례 키와 다른 값으로 바꿔 둔다(90일 보관하는 신고를 검사 기록과 잇지 않게)
    const reportKey=hashToken(`misjudge:${caseKey}`)
    return db.user(userId,async tx=>{
      const {rows:[circle]}=await tx.query('select id from public.circles where protected_user_id=$1',[userId])
      if(!circle) fail(403,'parent_required')
      // Only enums from the signed result; no text input is accepted or persisted.
      const {rows:[row]}=await tx.query(`insert into public.misjudge_reports(circle_id,level,fired_rules,signals_final,reason,share_consent,case_key)
        values($1,$2,$3,$4,$5,true,$6) on conflict (circle_id,case_key) where case_key is not null do nothing returning id`,
        [circle.id,{위험:'danger',주의:'caution',확인필요:'check'}[result.level],result.fired_rules,result.signals_final,body.reason==='missed'?'missed_threat':body.reason,reportKey])
      if(row) return {ok:true,id:row.id}
      const {rows:[first]}=await tx.query('select id from public.misjudge_reports where circle_id=$1 and case_key=$2',[circle.id,reportKey])
      return {ok:true,id:first.id,duplicate:true}
    })
  }
  return {create,get,list,respond,suspect,report,context}
}
