import { checkBrowserRequest, fail, sessionCookie } from './auth.js'

export function createAuthApi(auth, config) {
  const secure = !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(config.webBaseUrl || '')
  return async function authApi(req, send, readBody) {
    const path = new URL(req.url, 'http://local').pathname
    if (!['/api/auth/session','/api/auth/demo','/api/auth/join','/api/auth/logout','/api/circle/invite','/api/consent'].includes(path)) return false
    try {
      if (req.method === 'GET' && path === '/api/auth/session') {
        const session = await auth.authenticate(req)
        if (!session) { send(200, { ok:true, session:null }); return true }
        // 2026-12-05 보안 점검 #65: 조회 응답은 로그인 쿠키를 다시 쓰지 않는다. 늦게 온 응답이
        // 그 사이 새로 가입한 계정의 쿠키를 이전 토큰으로 덮어 로그아웃시킬 수 있었다. 쿠키는 가입·로그인·로그아웃만 쓴다
        send(200, { ok:true, session:await auth.profile(session.userId) })
        return true
      }
      if (req.method !== 'POST') fail(405, 'method')
      checkBrowserRequest(req, config.webBaseUrl)
      const raw = await readBody(req)
      let body
      try { body = JSON.parse(raw) } catch { fail(400,'json') }
      if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400,'json')
      if (path === '/api/auth/demo' || path === '/api/auth/join') {
        if (await auth.authenticate(req)) fail(409,'already_logged_in')
        // Nginx overwrites X-Forwarded-For with the direct peer address.
        const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress
        const result = await auth.redeem(body.code,body.over14,ip,path.endsWith('/join'))
        send(200,{ok:true, session:await auth.profile(result.userId)}, {'set-cookie':sessionCookie(result.token,secure)})
        return true
      }
      const session = await auth.authenticate(req)
      if (path === '/api/auth/logout') {
        await auth.logout(session)
        send(200,{ok:true},{'set-cookie':sessionCookie(null,secure)})
        return true
      }
      if (!session) fail(401,'login_required')
      if (path === '/api/circle/invite') {
        // 2026-12-05 보안 점검 #32: 화면에 보이는 보호자(guardianId)와 지금 로그인한 보호자가 같을 때만 초대 코드를 만든다.
        // 오래 열어 둔 탭에서 다른 계정으로 바뀐 뒤 누르면 거부하고, 화면을 새로 불러오게 한다
        if (body.guardianId !== session.userId) fail(409,'session_changed')
        send(200,{ok:true,...await auth.invite(session.userId,body.relation)})
      }
      else {
        // 2026-12-04 보안 점검: 동의 저장도 횟수 제한(한 번 저장에 4항목이라 시간당 40번)
        // 2026-12-05 보안 점검 #130: 철회(끄기)는 한도에서 뺀다. 같은 철회의 반복은 auth.consent가 다시 쌓지 않는다
        if (body.granted !== false) await auth.checkLimit(`consent:${session.userId}`, 40)
        send(200,await auth.consent(session.userId,body))
      }
    } catch (error) {
      send(error.status || 503,{ok:false,reason:error.reason || 'unavailable'})
    }
    return true
  }
}
