// 2026-12-04 보안 점검 21·25·36·62·67·132·148·149: 바깥 조회의 시간·크기 제한, 캐시 정리, 운영 스위치
// 진짜 바깥 서비스는 부르지 않는다(모두 가짜 fetch).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { fetchJsonLimited, MAX_RESPONSE_BYTES } from "../src/bounded-fetch.js";
import { createTtlCache } from "../src/ttl-cache.js";
import { extractSignals } from "../src/ai-client.js";
import { createSafeBrowsingChecker } from "../src/url-reputation.js";
import { createDomainAgeChecker, lookupTargets } from "../src/domain-age.js";
import { createPhishingListChecker, combineCheckers, hostKey } from "../src/phishing-list.js";
import { analyze } from "../src/pipeline.js";

const enc = new TextEncoder();
const sha = (s) => createHash("sha256").update(s).digest();

/** 본문을 조금 보내고 멈추는 응답(signal로 끊기면 스트림도 오류) */
function stallingResponse(signal, first = "{") {
  const body = new ReadableStream({
    start(c) {
      c.enqueue(enc.encode(first));
      signal?.addEventListener("abort", () => c.error(Object.assign(new Error("aborted"), { name: "AbortError" })));
    },
  });
  return new Response(body, { status: 200, headers: { "content-type": "application/json" } });
}

/** 끝없이 큰 본문(읽은 바이트 수를 센다) */
function endlessResponse(counter) {
  const chunk = enc.encode("x".repeat(64 * 1024));
  const body = new ReadableStream({
    pull(c) { counter.bytes += chunk.byteLength; c.enqueue(chunk); },
    cancel() { counter.cancelled = true; },
  });
  return new Response(body, { status: 200 });
}

describe("공통 제한 (bounded-fetch)", () => {
  it("본문이 멈추면 시간 제한으로 끊는다", async () => {
    let aborted = false;
    const started = Date.now();
    await assert.rejects(
      fetchJsonLimited(async (_u, init) => {
        init.signal.addEventListener("abort", () => { aborted = true; });
        return stallingResponse(init.signal);
      }, "https://x.test/", {}, { timeoutMs: 30 }),
      { code: "timeout" });
    assert.ok(Date.now() - started < 1000);
    assert.equal(aborted, true);
  });

  it("상한을 넘는 본문은 끝까지 읽지 않고 멈춘다", async () => {
    const counter = { bytes: 0 };
    await assert.rejects(fetchJsonLimited(async () => endlessResponse(counter), "https://x.test/", {}, { timeoutMs: 2000 }),
      { code: "too_large" });
    assert.ok(counter.bytes <= MAX_RESPONSE_BYTES + 3 * 64 * 1024, `read ${counter.bytes}`);
    assert.equal(counter.cancelled, true);
  });

  it("content-length가 상한보다 크면 읽지 않는다", async () => {
    const res = new Response("{}", { status: 200, headers: { "content-length": String(MAX_RESPONSE_BYTES + 1) } });
    await assert.rejects(fetchJsonLimited(async () => res, "https://x.test/", {}, { timeoutMs: 1000 }), { code: "too_large" });
  });

  it("정상 응답은 그대로 JSON으로", async () => {
    const { res, json } = await fetchJsonLimited(async () => new Response('{"a":1}', { status: 200 }), "https://x.test/", {}, { timeoutMs: 1000 });
    assert.equal(res.ok, true);
    assert.deepEqual(json, { a: 1 });
  });

  it("readBody가 false면 본문을 읽지 않는다(404 등)", async () => {
    const { res, json } = await fetchJsonLimited(async () => new Response("not json", { status: 404 }), "https://x.test/", {}, { timeoutMs: 1000 });
    assert.equal(res.status, 404);
    assert.equal(json, undefined);
  });
});

describe("AI 중계 (보안 점검 21·25·62)", () => {
  const BASE = { model: "m", apiKey: "test-key", message: "엄마 50만원 보내줘" };

  it("본문이 늦으면 시간 초과로 고정 안내", async () => {
    const r = await extractSignals({ ...BASE, timeoutMs: 30, fetchImpl: async (_u, init) => stallingResponse(init.signal) });
    assert.equal(r.ok, false);
    assert.equal(r.reason, "시간 초과");
    assert.equal(r.meta.timed_out, true);
  });

  it("너무 큰 응답은 버리고 고정 안내", async () => {
    const r = await extractSignals({ ...BASE, timeoutMs: 2000, fetchImpl: async () => endlessResponse({ bytes: 0 }) });
    assert.equal(r.ok, false);
    assert.equal(r.reason, "응답 크기 초과");
  });

  it("enabled=false면 요청을 보내지 않는다", async () => {
    let called = 0;
    const r = await extractSignals({ ...BASE, enabled: false, fetchImpl: async () => { called++; throw new Error("must not call"); } });
    assert.equal(r.ok, false);
    assert.equal(r.reason, "AI 꺼짐");
    assert.equal(called, 0);
  });

  it("AI를 끄면 판별은 규칙만으로, 판정은 AI 실패 때와 같다", async () => {
    let called = 0;
    const text = "엄마 나 폰 고장나서 임시폰이야 급하게 50만원만 보내줘";
    const off = await analyze({ text, ai: { model: "m", apiKey: "k", enabled: false, fetchImpl: async () => { called++; throw new Error("x"); } } });
    const failed = await analyze({ text, ai: { model: "m", apiKey: "k", fetchImpl: async () => { throw new Error("down"); } } });
    assert.equal(called, 0);
    assert.equal(off.fallback_used, true);
    assert.equal(off.level, failed.level);
    assert.deepEqual(off.fired_rules, failed.fired_rules);
  });
});

function sbGateway(threatExprs, log = []) {
  return async (url) => {
    log.push(url);
    return new Response(JSON.stringify({
      fullHashes: threatExprs.map((e) => ({ fullHash: sha(e).toString("base64"), fullHashDetails: [{ threatType: "SOCIAL_ENGINEERING" }] })),
      cacheDuration: "300s",
    }), { status: 200 });
  };
}

describe("Safe Browsing (보안 점검 21·25·36·132)", () => {
  it("본문이 늦거나 크면 조회 실패(판정을 낮추지 않음)", async () => {
    const slow = createSafeBrowsingChecker({ apiKey: "k", timeoutMs: 30, fetchImpl: async (_u, init) => stallingResponse(init.signal) });
    assert.deepEqual(await slow(["evil.invalid"]), { ok: false, malicious: [], reason: "timeout" });
    const big = createSafeBrowsingChecker({ apiKey: "k", timeoutMs: 2000, fetchImpl: async () => endlessResponse({ bytes: 0 }) });
    assert.deepEqual(await big(["evil.invalid"]), { ok: false, malicious: [], reason: "too large" });
  });

  it("새 조회가 실패해도 캐시로 이미 아는 위협은 남긴다(출처 표시 포함)", async () => {
    let fail = false;
    const ok = sbGateway(["evil.invalid/"]);
    const check = createSafeBrowsingChecker({ apiKey: "k", fetchImpl: async (u, i) => {
      if (fail) throw new Error("ECONNRESET");
      return ok(u, i);
    } });
    assert.deepEqual((await check(["evil.invalid"])).malicious, ["evil.invalid"]);
    fail = true;
    const r = await check(["evil.invalid", "other.invalid"]);
    assert.equal(r.ok, false);
    assert.deepEqual(r.malicious, ["evil.invalid"]);
    assert.equal(r.source, "safe_browsing");

    // 판별에서도 Google 경고(SIG_SB_UNSAFE_URL)로 ‘위험’이 유지된다
    const res = await analyze({ text: "확인 https://evil.invalid/a https://other.invalid/b", urlReputation: check });
    assert.ok(res.signals_code.includes("SIG_SB_UNSAFE_URL"));
    assert.equal(res.level, "위험");
  });

  it("만료된 캐시는 다시 묻는다", async () => {
    let now = 1_000_000;
    const log = [];
    const check = createSafeBrowsingChecker({ apiKey: "k", clock: () => now, fetchImpl: sbGateway([], log) });
    await check(["a.invalid"]);
    await check(["a.invalid"]);
    assert.equal(log.length, 1);
    now += 301_000;
    await check(["a.invalid"]);
    assert.equal(log.length, 2);
  });

  it("캐시 개수 상한을 지킨다(넘치면 오래된 것부터 다시 묻는다)", async () => {
    const log = [];
    const check = createSafeBrowsingChecker({ apiKey: "k", maxCacheEntries: 1, fetchImpl: sbGateway([], log) });
    await check(["a.invalid"]); // 접두어 1개
    await check(["b.invalid"]);
    const before = log.length;
    await check(["a.invalid"]);
    assert.equal(log.length, before + 1);
  });
});

describe("TTL 캐시 (보안 점검 132·149)", () => {
  it("다시 묻지 않는 만료 항목도 지운다", () => {
    let now = 0;
    const c = createTtlCache({ maxEntries: 100, sweepMs: 1000, clock: () => now });
    for (let i = 0; i < 50; i++) c.set(`k${i}`, i, now + 500);
    assert.equal(c.size, 50);
    now = 2000;
    c.set("fresh", 1, now + 500);
    assert.equal(c.size, 1);
  });
  it("개수 상한", () => {
    const c = createTtlCache({ maxEntries: 3, clock: () => 0 });
    for (let i = 0; i < 10; i++) c.set(`k${i}`, i, 100);
    assert.equal(c.size, 3);
    assert.equal(c.get("k9"), 9);
    assert.equal(c.get("k0"), undefined);
  });
});

const BOOT = { services: [[["shop", "top"], ["https://rdap.example-registry.test/rdap/"]]] };
const NOW = Date.parse("2026-11-11T00:00:00Z");
const DAY = 86400000;
function rdap(table, calls = [], inits = []) {
  return async (url, init) => {
    calls.push(url);
    inits.push(init);
    const d = decodeURIComponent(url.split("/domain/")[1]);
    if (table[d] === "redirect") return new Response(null, { status: 302, headers: { location: "https://elsewhere.test/" } });
    if (!(d in table)) return new Response("{}", { status: 404 });
    return new Response(JSON.stringify({ events: [{ eventAction: "registration", eventDate: table[d] }] }), { status: 200 });
  };
}

describe("도메인 생성일 (보안 점검 67·132·148)", () => {
  it("다른 주소로 보내기는 따라가지 않고 조회 실패로 본다(캐시도 안 함)", async () => {
    const calls = [], inits = [];
    const check = createDomainAgeChecker({ bootstrap: BOOT, clock: () => NOW, localList: null,
      fetchImpl: rdap({ "moved.shop": "redirect" }, calls, inits) });
    const r = await check(["moved.shop"]);
    assert.equal(r.ok, false);
    assert.equal(r.reason, "redirect");
    assert.deepEqual(r.young, []);
    assert.equal(inits[0].redirect, "manual");
    await check(["moved.shop"]);
    assert.equal(calls.length, 2);
  });

  it("본문이 늦으면 timeout", async () => {
    const check = createDomainAgeChecker({ bootstrap: BOOT, clock: () => NOW, localList: null, timeoutMs: 30,
      fetchImpl: async (_u, init) => stallingResponse(init.signal) });
    const r = await check(["slow.shop"]);
    assert.equal(r.ok, false);
    assert.equal(r.reason, "timeout");
  });

  it("캐시 만료·개수 상한", async () => {
    let now = NOW;
    const calls = [];
    const table = { "a.shop": "2020-01-01T00:00:00Z", "b.shop": "2020-01-01T00:00:00Z", "c.shop": "2020-01-01T00:00:00Z" };
    const check = createDomainAgeChecker({ bootstrap: BOOT, clock: () => now, localList: null, maxCacheEntries: 2, fetchImpl: rdap(table, calls) });
    await check(["a.shop"]); await check(["b.shop"]); await check(["c.shop"]);
    await check(["c.shop"]);
    assert.equal(calls.length, 3);
    await check(["a.shop"]); // 상한으로 밀려났다
    assert.equal(calls.length, 4);
    now += DAY + 1;
    await check(["a.shop"]);
    assert.equal(calls.length, 5);
  });

  it("국내 피싱 목록에 있는 도메인은 묻지 않고, 남은 자리로 다른 도메인을 묻는다", async () => {
    const list = createPhishingListChecker({ keys: new Set([hostKey("listed.shop")]) });
    const calls = [];
    const check = createDomainAgeChecker({ bootstrap: BOOT, clock: () => NOW, localList: list,
      fetchImpl: rdap({ "x.top": "2026-11-05T00:00:00Z", "y.top": "2020-01-01T00:00:00Z" }, calls) });
    const r = await check(["listed.shop", "x.top", "y.top"]);
    assert.ok(calls.every((u) => !u.includes("listed.shop")));
    assert.equal(calls.length, 2);
    assert.deepEqual(r.young, ["x.top"]);
    assert.deepEqual(lookupTargets(["listed.shop", "x.top"], new Set(["listed.shop"])), ["x.top"]);
  });

  it("목록 대조가 실패하면 아무것도 빼지 않는다", async () => {
    const calls = [];
    const check = createDomainAgeChecker({ bootstrap: BOOT, clock: () => NOW, localList: async () => { throw new Error("x"); },
      fetchImpl: rdap({}, calls) });
    await check(["a.shop"]);
    assert.equal(calls.length, 1);
  });

  it("목록에 있는 도메인은 생성일을 묻지 않아도 ‘위험’이다(판정이 낮아지지 않음)", async () => {
    const list = createPhishingListChecker({ keys: new Set([hostKey("listed.shop")]) });
    const calls = [];
    const domainAge = createDomainAgeChecker({ bootstrap: BOOT, clock: () => NOW, localList: list,
      fetchImpl: rdap({ "listed.shop": "2026-11-05T00:00:00Z" }, calls) });
    const r = await analyze({ text: "계좌로 50만원 입금하세요 https://listed.shop/pay", urlReputation: combineCheckers([list]), domainAge });
    assert.equal(calls.length, 0);
    assert.equal(r.level, "위험");
    assert.ok(r.fired_rules.includes("R10"));
  });
});
