// 2026-12-04 보안 점검 62·68·141·149·150·158: AI 운영 스위치, 호출 한도 기억 정리, 웹 푸시 구독 정리
// 바깥 서비스·DB는 부르지 않는다(가짜 fetch·가짜 DB). 실제 PostgreSQL 동시성 시험은 push.test.js(FS_DB_TEST=1).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createECDH, randomBytes } from "node:crypto";
import { loadConfig } from "../src/config.js";
import { makeHandler } from "../src/handler.js";
import { createRateLimiter } from "../src/rate-limit.js";
import { createPushService, MAX_NOTIFY_DEVICES } from "../src/push.js";
import { createMemoryKakaoConsentStore } from "../src/kakao-consent.js";

const SCAM = "엄마 나 폰 고장나서 임시폰이야 급하게 50만원만 보내줘";

describe("AI 운영 스위치 AI_ENABLED (보안 점검 62)", () => {
  it("기본은 켜짐", () => {
    const r = loadConfig({ SKILL_HEADER_TOKEN: "t", AI_API_KEY: "k" });
    assert.equal(r.config.ai.enabled, true);
    assert.equal(r.config.ai.apiKey, "k");
  });
  it("0이면 꺼지고 AI 키가 없어도 시작한다", () => {
    const r = loadConfig({ SKILL_HEADER_TOKEN: "t", AI_ENABLED: "0" });
    assert.equal(r.ok, true);
    assert.equal(r.config.ai.enabled, false);
    assert.equal(r.config.ai.apiKey, "");
    assert.equal(loadConfig({ SKILL_HEADER_TOKEN: "t", AI_API_KEY: "k", AI_ENABLED: "off" }).config.ai.enabled, false);
    assert.equal(loadConfig({ SKILL_HEADER_TOKEN: "t", AI_API_KEY: "k", AI_ENABLED: "1" }).config.ai.enabled, true);
  });
  it("꺼져 있으면 웹·카카오 모두 바깥 AI를 부르지 않고 규칙만으로 답한다", async () => {
    const calls = [];
    const { config } = loadConfig({ SKILL_HEADER_TOKEN: "h", AI_API_KEY: "k", AI_ENABLED: "0" });
    config.ai.fetchImpl = async () => { calls.push(1); throw new Error("must not call"); };
    config.devAnonymousAnalyze = true;
    config.kakaoConsentStore = createMemoryKakaoConsentStore();
    await config.kakaoConsentStore.set("consented-user", true);
    const server = createServer(makeHandler({ ...config, phishingList: null, domainAge: null }));
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const web = await fetch(`${base}/api/analyze`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: SCAM }) });
      const body = await web.json();
      assert.equal(body.ok, true);
      assert.equal(body.result.fallback_used, true);
      const kakao = await fetch(`${base}/api/kakao-skill`, { method: "POST", headers: { "content-type": "application/json", "x-skill-token": "h" },
        body: JSON.stringify({ userRequest: { utterance: SCAM, user: { properties: { botUserKey: "consented-user" } } } }) });
      assert.equal(kakao.status, 200);
      assert.equal(calls.length, 0);
    } finally { await new Promise((r) => server.close(r)); }
  });
});

describe("호출 한도 기억 정리 (보안 점검 149)", () => {
  it("하루가 지난 사용자 기록은 다시 오지 않아도 지운다", () => {
    let now = 0;
    const rl = createRateLimiter({ clock: () => now });
    for (let i = 0; i < 100; i++) rl.check(`ip:${i}`);
    assert.equal(rl.size, 100);
    now = 24 * 60 * 60 * 1000 + 1;
    rl.check("ip:new");
    assert.equal(rl.size, 1);
  });
  it("기억하는 사용자 수에 상한이 있고, 한도는 그대로 지킨다", () => {
    const rl = createRateLimiter({ maxPerMinute: 1, maxKeys: 3, clock: () => 1000 });
    for (let i = 0; i < 10; i++) rl.check(`ip:${i}`);
    assert.equal(rl.size, 3);
    assert.equal(rl.check("ip:9").ok, false);
  });
});

// ── 웹 푸시: 가짜 DB ───────────────────────────────────────────────────────
const key = createECDH("prime256v1"); key.generateKeys();
const sub = (n) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/test-${n}`,
  keys: { p256dh: key.getPublicKey().toString("base64url"), auth: randomBytes(16).toString("base64url") } });
const PUSH_CONFIG = { publicKey: "test-only", privateKey: "test-only", subject: "https://familyshield.kr" };

/** 쿼리 문장만 기록하고 정해 둔 답을 돌려주는 가짜 DB */
function fakeDb(answer = () => ({ rows: [] })) {
  const log = [];
  const tx = (role, userId) => ({ query: async (sql, params = []) => { log.push({ role, userId, sql: sql.replace(/\s+/g, " ").trim(), params }); return answer(sql, params, role); } });
  return {
    log,
    user: (id, work) => work(tx("user", id)),
    service: (work) => work(tx("service", null)),
  };
}

describe("웹 푸시 구독 (보안 점검 68·141·150·158)", () => {
  it("등록은 사람·주소 잠금 뒤에 세고 넣으며, 다른 계정의 같은 주소 구독을 지운다", async () => {
    const db = fakeDb((sql) => {
      if (/count\(\*\)/.test(sql)) return { rows: [{ n: 0 }] };
      if (/insert into public.push_subscriptions/.test(sql)) return { rows: [{ id: "s1" }] };
      return { rows: [] };
    });
    const push = createPushService(db, PUSH_CONFIG, { send: async () => ({}) });
    assert.equal(await push.subscribe("u1", sub(1)), "s1");
    const sqls = db.log.map((q) => q.sql);
    assert.ok(db.log.every((q) => q.role === "service"), "한 트랜잭션(service)");
    assert.match(sqls[0], /pg_advisory_xact_lock/);
    assert.deepEqual(db.log[0].params, ["push-user:u1"]);
    assert.match(sqls[1], /pg_advisory_xact_lock/);
    const delOthers = db.log.findIndex((q) => /delete from public.push_subscriptions where endpoint=\$1 and user_id<>\$2/.test(q.sql));
    const count = db.log.findIndex((q) => /count\(\*\)/.test(q.sql));
    const insert = db.log.findIndex((q) => /insert into/.test(q.sql));
    assert.ok(delOthers > 1 && delOthers < insert);
    assert.deepEqual(db.log[delOthers].params, [sub(1).endpoint, "u1"]);
    assert.ok(count > 1 && count < insert);
    assert.deepEqual(db.log[count].params, ["u1"]);
    // service 역할이므로 사람을 거르는 조건이 문장마다 있어야 한다
    for (const q of db.log.slice(2)) assert.ok(q.params.includes("u1"), q.sql);
  });

  it("10대가 차면 새 기기는 거절, 같은 주소 갱신은 허용", async () => {
    let known = false;
    const db = fakeDb((sql) => {
      if (/select id from public.push_subscriptions where user_id=\$1 and endpoint=\$2/.test(sql)) return { rows: known ? [{ id: "s0" }] : [] };
      if (/count\(\*\)/.test(sql)) return { rows: [{ n: 10 }] };
      if (/insert into/.test(sql)) return { rows: [{ id: "s0" }] };
      return { rows: [] };
    });
    const push = createPushService(db, PUSH_CONFIG, { send: async () => ({}) });
    await assert.rejects(push.subscribe("u1", sub(11)), { reason: "too_many_devices" });
    known = true;
    assert.equal(await push.subscribe("u1", sub(0)), "s0");
  });

  it("알림 끄기(로그아웃 포함)는 주소와 키를 바로 지운다", async () => {
    const db = fakeDb();
    const push = createPushService(db, PUSH_CONFIG, { send: async () => ({}) });
    await push.revoke("u1", "s1");
    assert.equal(db.log.length, 1);
    assert.equal(db.log[0].role, "user");
    assert.match(db.log[0].sql, /^delete from public.push_subscriptions where id=\$1$/);
  });

  it("푸시 서비스가 영구히 끊었다고 하면(410) 행을 지운다", async () => {
    const row = { id: "s1", ...sub(1) };
    const db = fakeDb((sql) => /from public.push_subscriptions where id=\$1 and revoked_at is null/.test(sql) ? { rows: [row] } : { rows: [] });
    const push = createPushService(db, PUSH_CONFIG, { send: async () => { throw { statusCode: 410 }; } });
    await assert.rejects(push.test("u1", "s1"), { reason: "push_failed" });
    assert.ok(db.log.some((q) => /^delete from public.push_subscriptions where id=\$1$/.test(q.sql)));
    assert.ok(!db.log.some((q) => /set revoked_at/.test(q.sql)));
  });

  it("알림 1건은 최대 10대, 한 번에 5대씩 보낸다", async () => {
    const rows = Array.from({ length: 30 }, (_, i) => ({ id: `s${i}`, ...sub(i) }));
    const db = fakeDb((sql, params) => {
      if (/from public.confirm_requests/.test(sql)) return { rows: [{ id: "r1" }] };
      if (/select \* from public.push_subscriptions/.test(sql)) return { rows: rows.slice(0, params[0]) };
      return { rows: [] };
    });
    let active = 0, peak = 0, sent = 0;
    const push = createPushService(db, PUSH_CONFIG, { send: async () => {
      active++; peak = Math.max(peak, active); sent++;
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return {};
    } });
    await push.notify("u1", "r1");
    assert.equal(sent, MAX_NOTIFY_DEVICES);
    assert.ok(peak <= 5, `peak ${peak}`);
    const select = db.log.find((q) => /select \* from public.push_subscriptions/.test(q.sql));
    assert.match(select.sql, /limit \$1/);
  });
});
