// 2026-12-05 보안 점검 #6·#173: AI 설명에 근거 카드에 없는 전화번호나 링크 주소가 섞이면 그 문장을 버린다.
// 기대값(운영자 검토표 "고치면" 칸): 번호가 든 AI 문장은 버리고 근거 카드 번호만 남긴다. 주소가 든 문장은 버린다.
// 문장이 모두 빠지면 explanation_for_parent가 비고, 화면·카카오는 지금처럼 고정 문구로 바뀐다.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validate, filterExplanation } from "../src/validator.js";

const base = (explanation, overrides = {}) => ({
  signals: ["SIG_MONEY"], impersonation_type: "none", impersonated_relation: null,
  evidence_card_ids: [], explanation_for_parent: explanation, ...overrides,
});
const kept = (explanation, options) => validate(base(explanation), new Set(), options).data.explanation_for_parent;

describe("검증기 - 근거 카드에 없는 전화번호(#6)", () => {
  it("짧은 번호·대표번호·휴대폰 번호가 든 문장은 기본으로 버린다", () => {
    for (const s of [
      "118로 전화해 보세요.",
      "112에 바로 신고하세요.",
      "119에 알리세요.",
      "182번으로 물어보세요.",
      "1332로 문의하세요.",
      "1588-1234로 전화하세요.",
      "02-123-4567로 확인하세요.",
      "010 1234 5678로 연락하세요.",
    ]) assert.deepEqual(kept([s]), [], s);
  });

  it("근거 카드에서 허락한 번호만 남긴다(표기가 달라도 같은 번호)", () => {
    const allowedPhones = new Set(["112", "1332"]);
    assert.deepEqual(kept(["112에 바로 신고하세요."], { allowedPhones }), ["112에 바로 신고하세요."]);
    assert.deepEqual(kept(["1332로 문의하세요."], { allowedPhones }), ["1332로 문의하세요."]);
    assert.deepEqual(kept(["118로 전화해 보세요."], { allowedPhones }), []);
    // 허락한 번호와 허락하지 않은 번호가 함께 있으면 버린다
    assert.deepEqual(kept(["112나 118로 전화하세요."], { allowedPhones }), []);
  });

  it("금액·횟수 같은 숫자는 번호로 보지 않는다", () => {
    const keep = ["100만 원을 보내라고 해요.", "150만원 송금을 요구해요.", "120% 이자를 준다고 해요."];
    assert.deepEqual(kept(keep), keep);
  });

  it("filterExplanation도 같은 옵션을 받는다(웹 시험이 직접 부름)", () => {
    assert.deepEqual(filterExplanation(["112에 신고하세요."]), []);
    assert.deepEqual(filterExplanation(["112에 신고하세요."], { allowedPhones: new Set(["112"]) }), ["112에 신고하세요."]);
  });
});

describe("검증기 - 링크 주소(#173)", () => {
  it("스킴 없는 주소·도메인이 든 문장을 버린다", () => {
    for (const s of [
      "naver.com 주소를 확인하세요.",
      "kbank.co.kr로 들어가 보세요.",
      "evil.xyz/login 은 누르지 마세요.",
      "bit.ly 링크는 열지 마세요.",
      "Example.COM에서 확인하세요.",
    ]) assert.deepEqual(kept([s]), [], s);
  });

  it("주소가 아닌 약어·소수는 남는다", () => {
    const keep = ["QR 코드를 찍지 마세요.", "1.5배 이자를 준다고 해요.", "ATM으로 가라고 해요."];
    assert.deepEqual(kept(keep), keep);
  });
});
