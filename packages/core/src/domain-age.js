/**
 * 도메인 생성일 확인 (D41, D40 ③)
 *
 * - 링크에 접속하지 않는다. 링크의 "등록 도메인 이름"만 그 도메인의 등록 기관 RDAP에 묻는다.
 * - 조회 주소는 저장소의 IANA 안내 파일(content/rdap/dns.json)만 쓴다. 실행 중에 내려받지 않는다.
 * - 문자 1건당 최대 2개. 단축 URL·공용·공공기관·근거 카드 공식·우리 도메인은 묻지 않는다.
 * - 등록일이 기준(30일) 이내면 young. 시간 초과·오류는 ok=false, 신호 없음(판정을 낮추지 않음).
 * - 결과는 서버 메모리에 24시간 캐시(만료분은 지우고 최대 5000개). 도메인 이름은 파일·DB·로그에 남기지 않는다.
 * - 2026-12-04 보안 점검: 등록 기관의 다른 주소로 보내기(redirect)는 따라가지 않고 조회 실패로 본다(67).
 *   응답은 시간 제한 안에 256KB까지만 읽는다(21·25). 국내 피싱 목록에 있는 도메인은 묻지 않는다(148,
 *   그 도메인은 목록 대조로 이미 ‘위험’이다).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { normalizeHost, isSharedHost, registrableDomain, loadPhishingListChecker } from "./phishing-list.js";
import { isShortener } from "./links.js";
import { OFFICIAL_DOMAIN_CARDS } from "./lookalike.js";
import { fetchJsonLimited, MAX_RESPONSE_BYTES } from "./bounded-fetch.js";
import { createTtlCache } from "./ttl-cache.js";

const DAY = 86400000;
export const DEFAULT_THRESHOLD_DAYS = 30;
export const DEFAULT_TIMEOUT_MS = 2500;
const CACHE_MS = DAY;
const MAX_TARGETS = 2;
const MAX_CACHE_ENTRIES = 5000;

/** 우리 서비스 도메인(2026-10-27 등록이라 30일 기준에 걸린다) */
const OWN_DOMAINS = ["familyshield.kr"];
const OFFICIAL = [...OWN_DOMAINS, ...OFFICIAL_DOMAIN_CARDS.flatMap((c) => c.official_domains)].map((d) => d.toLowerCase());
const isUnder = (h, d) => h === d || h.endsWith(`.${d}`);

const BOOTSTRAP_FILE = join(import.meta.dirname, "..", "..", "..", "content", "rdap", "dns.json");
let defaultBootstrap = null;
let defaultLocalList;
/** 평판 조회(handler)와 같은 저장소 목록 파일. 없으면 null(제외 없음) */
function loadDefaultLocalList() {
  if (defaultLocalList === undefined) {
    try { defaultLocalList = loadPhishingListChecker().check; } catch { defaultLocalList = null; }
  }
  return defaultLocalList;
}
function loadDefaultBootstrap() {
  defaultBootstrap ??= JSON.parse(readFileSync(BOOTSTRAP_FILE, "utf8"));
  return defaultBootstrap;
}

/** 끝부분 → RDAP 기본 주소 */
function baseMap(bootstrap) {
  const m = new Map();
  for (const [tlds, urls] of bootstrap.services ?? []) {
    const base = urls.find((u) => u.startsWith("https://"));
    if (!base) continue;
    for (const t of tlds) m.set(t.toLowerCase(), base.replace(/\/?$/, "/"));
  }
  return m;
}

export function rdapUrlFor(domain, bootstrap = loadDefaultBootstrap()) {
  const base = baseMap(bootstrap).get(domain.split(".").pop());
  return base ? `${base}domain/${encodeURIComponent(domain)}` : null;
}

/** 링크 도메인 → 물어볼 등록 도메인(중복 없이, 최대 2개). exclude: 묻지 않을 링크 도메인(목록에 있는 피싱 도메인) */
export function lookupTargets(domains, exclude = new Set()) {
  const out = [];
  for (const d of domains ?? []) {
    if (exclude.has(d)) continue;
    const host = normalizeHost(d);
    if (!host || isShortener(host) || isSharedHost(host)) continue;
    if (OFFICIAL.some((o) => isUnder(host, o))) continue;
    const reg = registrableDomain(host);
    if (!reg || isSharedHost(reg) || out.includes(reg)) continue;
    out.push(reg);
    if (out.length >= MAX_TARGETS) break;
  }
  return out;
}

/**
 * @param {{ bootstrap?: object, fetchImpl?: typeof fetch, timeoutMs?: number,
 *           thresholdDays?: number, clock?: () => number, includeStats?: boolean,
 *           localList?: null | ((domains: string[]) => Promise<{ malicious?: string[] }>),
 *           maxBytes?: number, maxCacheEntries?: number }} opts
 *   localList: 국내 피싱 목록 대조기(phishing-list.js). 여기서 malicious로 나온 도메인은 RDAP에 묻지 않는다.
 *     평판 조회에 쓰는 것과 같은 대조기를 넘겨야 그 도메인이 ‘위험’(R10)으로 잡힌다. 기본값은 같은 목록 파일.
 * @returns {(domains: string[]) => Promise<{ ok: boolean, young: string[], reason?: string }>}
 */
export function createDomainAgeChecker({
  bootstrap = loadDefaultBootstrap(),
  fetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  thresholdDays = DEFAULT_THRESHOLD_DAYS,
  clock = Date.now,
  includeStats = false,
  localList = loadDefaultLocalList(),
  maxBytes = MAX_RESPONSE_BYTES,
  maxCacheEntries = MAX_CACHE_ENTRIES,
} = {}) {
  const bases = baseMap(bootstrap);
  /** 등록 도메인 → registeredAt: number|null */
  const cache = createTtlCache({ maxEntries: maxCacheEntries, clock });

  async function registeredAt(reg) {
    const hit = cache.get(reg);
    if (hit !== undefined) return { ok: true, registeredAt: hit, outcome: 'cache_hit' };
    const base = bases.get(reg.split(".").pop());
    if (!base) return { ok: true, registeredAt: null, outcome: 'unsupported' }; // 안내 파일에 없는 끝부분: 알 수 없음
    try {
      const { res, json: body } = await fetchJsonLimited(fetchImpl, `${base}domain/${encodeURIComponent(reg)}`,
        // 다른 주소로 보내면 따라가지 않는다(승인된 RDAP 주소 밖으로 나가지 않음)
        { headers: { accept: "application/rdap+json" }, redirect: "manual" },
        { timeoutMs, maxBytes });
      if (res.type === "opaqueredirect" || (res.status >= 300 && res.status < 400)) {
        return { ok: false, reason: "redirect", outcome: 'network_failure' };
      }
      let value = null;
      if (res.ok) {
        const ev = (body?.events ?? []).find((e) => /registration/i.test(e?.eventAction ?? ""));
        const t = ev?.eventDate ? Date.parse(ev.eventDate) : NaN;
        value = Number.isFinite(t) ? t : null;
      } else if (res.status !== 404) {
        return { ok: false, reason: `http ${res.status}`, outcome: 'network_failure' };
      }
      cache.set(reg, value, clock() + CACHE_MS);
      return { ok: true, registeredAt: value, outcome: 'network_success' };
    } catch (e) {
      return { ok: false, reason: e?.code === "timeout" ? "timeout" : e?.code === "too_large" ? "too large" : "error", outcome: 'network_failure' };
    }
  }

  /** 국내 피싱 목록에 있는 도메인(이미 ‘위험’). 대조가 실패하면 아무것도 빼지 않는다 */
  async function listed(list) {
    if (!localList) return new Set();
    try { return new Set((await localList(list))?.malicious ?? []); } catch { return new Set(); }
  }

  return async function check(domains) {
    const list = [...new Set(domains ?? [])];
    const targets = lookupTargets(list, await listed(list));
    const stats = { network_success: 0, network_failure: 0, cache_hit: 0, unsupported: 0,
      no_targets: targets.length === 0 ? 1 : 0, date_known: 0, date_unknown: 0 };
    const withStats = value => includeStats ? { ...value, stats } : value;
    if (targets.length === 0) return withStats({ ok: true, young: [] });
    const results = await Promise.all(targets.map(async (reg) => ({ reg, ...(await registeredAt(reg)) })));
    for (const r of results) {
      stats[r.outcome]++;
      stats[r.ok && r.registeredAt != null ? 'date_known' : 'date_unknown']++;
    }
    const now = clock();
    const youngRegs = new Set(results
      .filter((r) => r.ok && r.registeredAt != null && now - r.registeredAt <= thresholdDays * DAY && now >= r.registeredAt)
      .map((r) => r.reg));
    const young = list.filter((d) => youngRegs.has(registrableDomain(normalizeHost(d))));
    const failed = results.filter((r) => !r.ok);
    return withStats(failed.length ? { ok: false, young, reason: failed.map((r) => r.reason).join(",") } : { ok: true, young });
  };
}
