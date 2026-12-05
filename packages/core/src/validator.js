/**
 * AI 출력 검증기 (PRD 9-5, 9-6)
 *
 * validate(raw, allowedCardIds?) → { ok: true, data } | { ok: false, reason }
 *
 * 통과하면 정리된 data를 반환한다.
 * 실패하면 ok: false와 이유를 반환한다 → 호출자가 고정 안내로 전환한다.
 */
import { AI_ALLOWED_SIGNALS, IMPERSONATION_TYPES, ALLOWED_RELATIONS } from "./signals.js";
import { CALLBACK_NUMBER_SOURCE, normalizePhoneNumber } from "./phone-number.js";
import { findLinks } from "./links.js";

// 설명 문장 하나를 걸러내는 규칙 (PRD 9-6)
const SENTENCE_BLOCK_RE = [
  /\d{4,}/,            // 숫자 4개 이상 연속
  /https?:\/\//i,      // URL
  /www\./i,
  /안전/,
  /정상/,
  /이상(?:이|은|도)?\s*없/u,
  /SIG_/i,
  // 사기 단정·일반화(카카오 2026-11-27 “돈을 보내라는 내용은 모두 사기입니다.”). 판정은 규칙이 하고,
  // 결과는 참고용이라 단정하지 않는다. “절대 누르지 마세요” 같은 행동 안내는 막지 않는다
  /(?:모두|모든|전부|무조건|100\s*%|백\s*퍼센트|틀림없이|확실히|분명히|반드시)[^.!?]{0,15}사기/u,
  /사기(?:가|임이|인\s*게|인\s*것이)?\s*(?:확실|틀림없|분명)/u,
  // D58(2026-11-28): “직접 만나 돈을 준다면 사기입니다.” — 조건을 붙여도 ‘사기입니다·사기예요·사기다’로 끝나면 단정이다.
  // “사기일 수 있어요”·“사기가 의심돼요”처럼 여지를 남기는 말은 둔다
  /사기(?:\s*(?:문자|메시지|전화))?\s*(?:입니다|이에요|예요|이다|다)\s*[.!…]*\s*$/u,
];

// 2026-12-05 보안 점검 #6: 전화번호는 근거 카드에서 허락한 번호만. 112·118 같은 짧은 번호도 번호로 본다.
// 짧은 번호 모양이라도 바로 뒤에 금액·단위가 오면(100만 원, 120%) 번호가 아니다.
const PHONE_RE = new RegExp(CALLBACK_NUMBER_SOURCE, "gu");
const SHORT_CODE_RE = /^1\d{2,3}$/;
const AMOUNT_AFTER_RE = /^\s*(?:만|천|억|원|%|퍼센트|개|명|일|시간|시|분|초|년|월|회|건|배|살|세|달|주|평|층|kg|km|cm|mm)/u;

/** 허락한 번호는 지운 문장을, 허락하지 않은 번호가 있으면 null을 돌려준다. */
function withoutAllowedPhones(sentence, allowedPhones) {
  let rest = "", last = 0;
  for (const m of sentence.matchAll(PHONE_RE)) {
    const end = m.index + m[0].length;
    if (allowedPhones.has(normalizePhoneNumber(m[0]))) {
      rest += sentence.slice(last, m.index) + " ";
      last = end;
      continue;
    }
    if (SHORT_CODE_RE.test(m[0]) && AMOUNT_AFTER_RE.test(sentence.slice(end))) continue;
    return null;
  }
  return rest + sentence.slice(last);
}

/**
 * 화면에 낼 수 있는 완결된 문장만 남긴다. 평문 QR·ATM 같은 약어는 한국어 안내에 쓸 수 있다.
 * @param {unknown[]} sentences
 * @param {{ allowedPhones?: Iterable<string> }} [options] - 근거 카드에 있는 번호(표기 무관). 없으면 번호 문장은 모두 버린다
 */
export function filterExplanation(sentences, { allowedPhones = [] } = {}) {
  const allowed = new Set([...allowedPhones].map(normalizePhoneNumber));
  return sentences.filter(s => typeof s === "string").map(s => s.trim())
    .filter(s => {
      if (!([...s].length <= 40 && /\p{Script=Hangul}/u.test(s) &&
        !/[^\p{Script=Hangul}A-Za-z0-9 .,!?…·'"‘’“”()%-]/u.test(s))) return false;
      // #173: 스킴 없는 주소(naver.com, evil.xyz/login)도 링크 찾기와 같은 규칙으로 잡는다
      if (findLinks(s).length) return false;
      const rest = withoutAllowedPhones(s, allowed);
      return rest !== null && !SENTENCE_BLOCK_RE.some(re => re.test(rest));
    })
    .slice(0, 3);
}

/**
 * @param {unknown} raw - JSON.parse 결과
 * @param {Set<string>} [allowedCardIds] - 허용된 근거 카드 ID 집합
 * @param {{ allowedPhones?: Iterable<string> }} [options] - 근거 카드에 있는 전화번호(없으면 번호 문장은 모두 버림)
 * @returns {{ ok: true, data: object } | { ok: false, reason: string }}
 */
export function validate(raw, allowedCardIds = new Set(), { allowedPhones = [] } = {}) {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, reason: "출력이 객체가 아님" };
  }

  // ── signals ──────────────────────────────────────────────────────────────
  if (!Array.isArray(raw.signals)) {
    return { ok: false, reason: "signals가 배열이 아님" };
  }
  const signals = raw.signals.filter((s) => {
    if (typeof s !== "string") return false;
    return AI_ALLOWED_SIGNALS.has(s); // 허용 목록 밖은 조용히 버린다
  });

  // ── impersonation_type ────────────────────────────────────────────────────
  const rawType = raw.impersonation_type;
  if (typeof rawType !== "string" || !IMPERSONATION_TYPES.has(rawType)) {
    return { ok: false, reason: `impersonation_type 값 오류: ${rawType}` };
  }

  // ── impersonated_relation ────────────────────────────────────────────────
  let relation = raw.impersonated_relation ?? null;
  if (relation !== null && !ALLOWED_RELATIONS.has(relation)) {
    relation = null; // 허용 목록 밖은 null로
  }

  // family인데 관계가 없으면 unknown (PRD 9-6)
  let impersonationType = rawType;
  if (rawType === "family" && relation === null) {
    impersonationType = "unknown";
  }

  // ── evidence_card_ids ────────────────────────────────────────────────────
  const rawCards = raw.evidence_card_ids;
  if (!Array.isArray(rawCards)) {
    return { ok: false, reason: "evidence_card_ids가 배열이 아님" };
  }
  const evidenceCardIds = rawCards
    .filter((id) => typeof id === "string" && (allowedCardIds.size === 0 || allowedCardIds.has(id)))
    .slice(0, 3); // 최대 3개

  // ── explanation_for_parent ───────────────────────────────────────────────
  const rawExp = raw.explanation_for_parent;
  if (!Array.isArray(rawExp)) {
    return { ok: false, reason: "explanation_for_parent가 배열이 아님" };
  }

  const explanation = filterExplanation(rawExp, { allowedPhones });

  return {
    ok: true,
    data: { signals, impersonation_type: impersonationType, impersonated_relation: relation, evidence_card_ids: evidenceCardIds, explanation_for_parent: explanation },
  };
}
