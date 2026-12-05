/**
 * 호출 한도 (PRD F4-9, 13-3)
 *
 * 사용자별 판별 호출 한도 [임시] 분당 5회, 하루 50회.
 * 로그인 사용자만 판별할 수 있고(13-3), 키는 botUserKey(카카오) 또는 IP(웹 직접 입력).
 * 키가 없으면 공통 키 "anon"으로 잡는다(운영에서는 로그인이 먼저지만, 개발 편의).
 *
 * 메모리 슬라이딩 윈도우. 프로세스 재시작마다 초기화(운영에서는 Redis로 교체, [임시]).
 */

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * @param {{ maxPerMinute?: number, maxPerDay?: number, clock?: () => number, maxKeys?: number, sweepMs?: number }} [opts]
 *   maxKeys: 기억하는 사용자 수 상한. sweepMs: 하루가 지난 사용자 기록을 지우는 주기(보안 점검 149)
 */
export function createRateLimiter({ maxPerMinute = 5, maxPerDay = 50, clock = Date.now, maxKeys = 100_000, sweepMs = MINUTE_MS } = {}) {
  // key → { m: number[], d: number[] } (시각 목록). Map 순서 = 최근에 쓴 순서
  const buckets = new Map();
  let lastSweep = clock();

  function prune(arr, windowMs, now) {
    const cutoff = now - windowMs;
    while (arr.length && arr[0] < cutoff) arr.shift();
    return arr;
  }

  // 2026-12-04 보안 점검 149: 가장 긴 기간(하루)이 지난 사용자 기록은 다시 오지 않아도 지운다
  function sweep(now) {
    lastSweep = now;
    for (const [k, b] of buckets) {
      prune(b.m, MINUTE_MS, now);
      if (prune(b.d, DAY_MS, now).length === 0) buckets.delete(k);
    }
  }

  /**
   * @param {string} key
   * @returns {{ ok: true } | { ok: false, reason: "minute"|"day", retryAfterMs: number }}
   */
  function check(key) {
    const k = key || "anon";
    const now = clock();
    if (now - lastSweep >= sweepMs) sweep(now);
    let b = buckets.get(k);
    if (b) buckets.delete(k);
    else {
      if (buckets.size >= maxKeys) sweep(now);
      // 그래도 가득 차면 가장 오래 쓰지 않은 사용자부터 잊는다
      while (buckets.size >= maxKeys) buckets.delete(buckets.keys().next().value);
      b = { m: [], d: [] };
    }
    buckets.set(k, b);
    const m = prune(b.m, MINUTE_MS, now);
    const d = prune(b.d, DAY_MS, now);
    if (d.length >= maxPerDay) {
      return { ok: false, reason: "day", retryAfterMs: DAY_MS - (now - d[0]) };
    }
    if (m.length >= maxPerMinute) {
      return { ok: false, reason: "minute", retryAfterMs: MINUTE_MS - (now - m[0]) };
    }
    m.push(now);
    d.push(now);
    return { ok: true };
  }

  return { check, get size() { return buckets.size; } };
}

/**
 * 동시성 제한 (config.maxConcurrent, PRD 13-3)
 * 초과하면 ok:false. 들어간 작업이 끝나면 release()로 자리를 놓는다.
 * @param {{ max: number }} opts
 */
export function createConcurrencyLimit({ max = 8 } = {}) {
  let running = 0;
  /** @type {Array<() => void>} */
  const queue = [];
  return {
    async acquire() {
      if (running < max) { running++; return; }
      await new Promise((res) => queue.push(res));
      running++;
    },
    release() {
      running--;
      if (queue.length) queue.shift()();
    },
    get running() { return running; },
  };
}

/** 클라이언트 식별자. 카카오 botUserKey 우선, 없으면 IP. */
export function clientKey(req, botUserKey = null) {
  if (botUserKey) return `kakao:${botUserKey}`;
  const fwd = req?.headers?.["x-forwarded-for"];
  const ip = (fwd && String(fwd).split(",")[0].trim()) || req?.socket?.remoteAddress || "local";
  return `ip:${ip}`;
}
