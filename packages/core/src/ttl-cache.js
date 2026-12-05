/**
 * 만료와 개수 상한이 있는 메모리 캐시 (2026-12-04 보안 점검 132·149)
 *
 * - 만료된 항목은 다시 묻지 않아도 지운다: 넣을 때마다 sweepMs가 지났으면 전체를 훑는다.
 * - 개수가 상한에 닿으면 먼저 만료된 것을 지우고, 그래도 차 있으면 가장 오래 넣은 것부터 지운다.
 * - 캐시에서 빠져도 다시 조회할 뿐이라 판정에는 영향이 없다.
 */
export function createTtlCache({ maxEntries = 5000, sweepMs = 60_000, clock = Date.now } = {}) {
  /** key → { expiresAt, value } */
  const map = new Map();
  let lastSweep = clock();

  function sweep(now = clock()) {
    lastSweep = now;
    for (const [k, e] of map) if (!(e.expiresAt > now)) map.delete(k);
  }

  return {
    /** 살아 있는 값 또는 undefined(만료된 것은 바로 지운다) */
    get(key) {
      const e = map.get(key);
      if (!e) return undefined;
      if (e.expiresAt > clock()) return e.value;
      map.delete(key);
      return undefined;
    },
    set(key, value, expiresAt) {
      const now = clock();
      if (now - lastSweep >= sweepMs) sweep(now);
      map.delete(key);
      if (map.size >= maxEntries) sweep(now);
      while (map.size >= maxEntries) map.delete(map.keys().next().value);
      map.set(key, { expiresAt, value });
    },
    sweep,
    get size() { return map.size; },
  };
}
