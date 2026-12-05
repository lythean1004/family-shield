/**
 * 스킬 서버 설정 (PRD 13-3)
 *
 * 값은 모두 환경 변수에서 온다. 운영에서는 systemd EnvironmentFile
 * (`/etc/family-shield/skill.env`, 600)이 넣어 준다. 저장소에는 값이 없다.
 *
 * 필수: SKILL_HEADER_TOKEN, AI_API_KEY(AI_ENABLED=0이면 없어도 됨)
 * 선택: AI_ENABLED, AI_BASE_URL, AI_MODEL, AI_WEB_MODEL, AI_TIMEOUT_MS, AI_WEB_TIMEOUT_MS, SKILL_PORT, SKILL_HOST,
 *       WEB_BASE_URL, PHONE_HMAC_SECRET, PROMPT_VERSION, AI_TEMPERATURE, MAX_CONCURRENT,
 *       SAFE_BROWSING_API_KEY, URL_LOOKUP_TIMEOUT_MS, DOMAIN_AGE_DAYS, DOMAIN_AGE_TIMEOUT_MS,
 *       DATABASE_HOST/PORT/NAME/USER/PASSWORD, VAPID_PUBLIC_KEY/PRIVATE_KEY/SUBJECT
 */

const DEFAULTS = {
  // 바깥 AI 전체 스위치(보안 점검 62). "0"(또는 false·off)이면 AI를 부르지 않고 규칙만으로 판정한다
  AI_ENABLED: "1",
  SKILL_PORT: "3000",
  SKILL_HOST: "127.0.0.1",
  AI_MODEL: "gemini-3.1-flash-lite",
  AI_WEB_MODEL: "claude-sonnet-5-5",
  AI_TIMEOUT_MS: "3000",
  AI_WEB_TIMEOUT_MS: "8000",
  PROMPT_VERSION: "v1",
  // 빈 값이면 temperature를 보내지 않는다(모델 기본값)
  AI_TEMPERATURE: "",
  MAX_CONCURRENT: "8",
  URL_LOOKUP_TIMEOUT_MS: "800",
  // D41 도메인 생성일: 0이면 끈다
  DOMAIN_AGE_DAYS: "30",
  DOMAIN_AGE_TIMEOUT_MS: "2500",
};

/**
 * @param {Record<string, string | undefined>} env
 * @returns {{ ok: true, config: object } | { ok: false, missing: string[] }}
 */
export function loadConfig(env = process.env) {
  const get = (k) => (env[k] ?? DEFAULTS[k] ?? "").trim();
  const aiEnabled = !["0", "false", "off"].includes(get("AI_ENABLED").toLowerCase());
  const missing = ["SKILL_HEADER_TOKEN", ...(aiEnabled ? ["AI_API_KEY"] : [])].filter((k) => !get(k));
  if (missing.length) return { ok: false, missing };
  // 2026-12-04 보안 점검: 공개 웹 주소(로컬이 아닌 곳)로 운영하면 로그인용 DB가 꼭 있어야 한다.
  const webBaseUrl = get("WEB_BASE_URL") || null;
  const localWeb = !webBaseUrl || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(webBaseUrl);
  if (!localWeb && !get("DATABASE_NAME")) return { ok: false, missing: ["DATABASE_NAME"] };

  return {
    ok: true,
    config: {
      port: Number(get("SKILL_PORT")),
      host: get("SKILL_HOST"),
      // 짧은 쪽으로 비교한다. 빈 값이면 어떤 요청도 통과하지 않는다.
      headerToken: get("SKILL_HEADER_TOKEN"),
      ai: {
        // false면 ai-client가 요청을 만들기 전에 멈추고 기존 고정 안내로 간다(카카오·웹 둘 다)
        enabled: aiEnabled,
        model: get("AI_MODEL"),
        webModel: get("AI_WEB_MODEL"),
        apiKey: aiEnabled ? get("AI_API_KEY") : "",
        baseUrl: get("AI_BASE_URL") || undefined, // 없으면 ai-client.js 기본값
        timeoutMs: Number(get("AI_TIMEOUT_MS")),
        // F4-6: 웹 /api/analyze 채널은 카카오 5초 제한이 없으므로 더 넉넉히(기본 8초).
        webTimeoutMs: Number(get("AI_WEB_TIMEOUT_MS")),
        promptVersion: get("PROMPT_VERSION"),
        temperature: get("AI_TEMPERATURE") === "" ? undefined : Number(get("AI_TEMPERATURE")),
      },
      webBaseUrl,
      // 로그인 없는 웹 분석(개발·시험 전용). 로컬 주소일 때만 켤 수 있다.
      devAnonymousAnalyze: localWeb && get("DEV_ANONYMOUS_ANALYZE") === "1",
      // URL 평판 조회(F4-11). 없으면 조회하지 않는다(링크 신호는 그대로).
      safeBrowsingKey: get("SAFE_BROWSING_API_KEY") || null,
      urlLookupTimeoutMs: Number(get("URL_LOOKUP_TIMEOUT_MS")),
      domainAgeDays: Number(get("DOMAIN_AGE_DAYS")),
      domainAgeTimeoutMs: Number(get("DOMAIN_AGE_TIMEOUT_MS")),
      // 번호 HMAC 키. 없으면 HMAC을 만들지 않는다(마스킹 자체는 동작).
      hmacKey: get("PHONE_HMAC_SECRET") || null,
      maxConcurrent: Number(get("MAX_CONCURRENT")),
      database: get('DATABASE_NAME') ? {
        host: get('DATABASE_HOST') || '127.0.0.1',
        port: Number(get('DATABASE_PORT') || 5432),
        database: get('DATABASE_NAME'),
        user: get('DATABASE_USER') || 'fs_app',
        password: get('DATABASE_PASSWORD') || undefined,
      } : null,
      push: {
        publicKey:get('VAPID_PUBLIC_KEY'),privateKey:get('VAPID_PRIVATE_KEY'),
        subject:get('VAPID_SUBJECT'),
      },
    },
  };
}

/** 토큰 비교: 길이가 달라도 같은 시간이 걸리도록 한다. */
export function tokenMatches(received, expected) {
  if (typeof received !== "string" || typeof expected !== "string") return false;
  if (!expected) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
