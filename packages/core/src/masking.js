/**
 * 개인정보 마스킹 (PRD 9-2)
 *
 * mask(text, options?) → { masked: string, phoneHmacs: string[] }
 *
 * - 전화번호  → [번호]  (국내·해외(+국가번호). HMAC 값을 phoneHmacs 배열로 반환)
 * - 계좌번호  → [계좌]  (하이픈·점·공백 구분, 10~14자리)
 * - 붙여 쓴 10자리 이상 숫자 → [긴번호]
 * - 카드번호  → [카드]  (4-4-4-4·4-4-4-4-3·4-6-5·4-6-4 묶음, 붙여 쓴 16자리, 34·37로 시작하는 15자리)
 * - 주민등록번호 → [주민번호]
 * - 이름표가 붙은 인증번호·OTP·승인번호·보안코드·CVC·비밀번호 값 → [인증번호]
 * - 이메일    → [이메일]  (한글·유니코드 주소 포함)
 * - URL       → [링크]  (포트·경로·쿼리·조각까지 통째로)
 * - 등록된 가족 이름 → [가족이름]
 *
 * 정규화(2026-12-04 보안 점검 22·30·71·114): 가리기 전에 글자를 한 가지 표기로 맞추고,
 * 돌려주는 masked도 그 정규화된 글자다(원문 위치로 되돌리지 않는 가장 단순하고 안전한 방법).
 *   ① NFC(분해된 한글을 합침)  ② 보이지 않는 문자 삭제(폭 없는 공백·방향 제어 등. 이모지의 ZWJ는 남김)
 *   ③ 전각 ASCII(！~～)를 반각으로  ④ 모든 나라 숫자(\p{Nd})를 0~9로  ⑤ 특수 공백을 보통 공백으로
 *   ⑥ 숫자 사이의 대시 변형(–—−‐ㅡ 등)만 '-'로.
 * NFKC는 쓰지 않는다: 한글 호환 자모(ㅋㅋ)를 조합용 자모로 바꿔 AI가 읽는 글이 깨질 수 있다.
 * 그래서 글자가 달라지는 것은 전각 기호가 반각이 되고 숫자 사이 대시가 '-'가 되는 정도다.
 * 판정(규칙 엔진)은 원문으로 따로 하므로 이 정규화는 AI로 보내는 문장에만 영향을 준다.
 *
 * options.hmacKey   : HMAC에 쓸 키 문자열. 없으면 HMAC을 계산하지 않는다.
 * options.familyNames: 마스킹할 가족 이름 배열 (정확히 일치하는 단어 단위만)
 */
import { createHmac } from "node:crypto";
import { SCHEME_URL_RE, BARE_DOMAIN_RE } from "./links.js";
import { CANONICAL_MASK_PHONE_SOURCE, LEGACY_MASK_LOCAL_PREFIX, normalizePhoneNumber } from "./phone-number.js";

// ── 패턴 ────────────────────────────────────────────────────────────────────

// 전화번호 (구분자: 하이픈·점·공백·없음)
// - 휴대폰·지역·070: 010-XXXX-XXXX, 02-XXX-XXXX, 031-XXX-XXXX. 국가번호(+82, 82) 형식 포함
// - 안심번호 050X-XXXX-XXXX
// - 괄호 지역번호 (02)123-4567
// - 대표번호 15XX·16XX·18XX-XXXX
// 2026-11-26 멘토링: 점·국가번호·대표번호·괄호 형식이 빠져 보강
const PHONE_SEP = "[-.\\s]?";
const PHONE_HEAD = "(?:\\+?82[-.\\s]?\\(?0?\\)?|0)";
const PHONE_RE = new RegExp(
  "(?:" + CANONICAL_MASK_PHONE_SOURCE + "|(?<![\\d+])(?:" +
    `${PHONE_HEAD}50\\d${PHONE_SEP}\\d{3,4}${PHONE_SEP}\\d{4}` +
    `|${PHONE_HEAD}${LEGACY_MASK_LOCAL_PREFIX}${PHONE_SEP}\\d{3,4}${PHONE_SEP}\\d{4}` +
    `|\\(0\\d{1,2}\\)\\s?\\d{3,4}${PHONE_SEP}\\d{4}` +
    `|1[568]\\d{2}${PHONE_SEP}\\d{4}` +
  ")(?!\\d))",
  "gu",
);

// 해외 전화번호(2026-12-04 보안 점검 27): '+국가번호' 뒤 숫자 묶음, 숫자만 세어 8~15자리(E.164 최대 15).
// '+'가 있을 때만 본다(금액·점수와 구분). +82 국내 번호도 여기서 잡히며 HMAC은 같은 정규화로 계산된다.
const INTL_PHONE_RE = /(?<![\w+])\+\d{1,3}[-.\s]?(?:\(\d{1,4}\)[-.\s]?)?\d{1,14}(?:[-.\s]\d{1,10}){0,4}(?![\d%])/g;
const INTL_PHONE_DIGITS = { min: 8, max: 15 };

// 계좌번호: 숫자 덩어리 3~4개를 같은 구분자(하이픈·점·공백)로 이은 것, 숫자만 세어 10~14자리.
// 2026-12-04 보안 점검: 하이픈만 잡아서 공백·점 표기가 해외 AI로 나갔다. 구분자를 한 가지로 묶어()
// '2026.12.04 10:49' 같은 날짜·시간이 섞여 잡히지 않게 한다.
const ACCOUNT_RE = /(?<![\d.])\d{2,6}([-. ])\d{2,6}\1\d{2,6}(?:\1\d{2,6})?(?!\d)/g;
const ACCOUNT_DIGITS = { min: 10, max: 14 };

// 붙여 쓴 10자리 이상 숫자(계좌·송장·주문번호 등 구분 불가). 전화·카드·주민번호를 먼저 가린 뒤 남은 것만.
// 계좌인지 알 수 없어 [긴번호]로 가린다(AI가 송금 요구로 오해하지 않게).
const LONG_DIGITS_RE = /(?<!\d)\d{10,}(?!\d)/g;

// 카드번호: XXXX-XXXX-XXXX-XXXX(뒤에 3자리 더: 19자리), 아멕스 4-6-5·다이너스 4-6-4, 16자리 연속,
// 34·37로 시작하는 15자리 연속(아멕스). 2026-12-04 보안 점검 73·85: 15자리 카드가 [카드]로 안 가려졌다.
// 그 밖의 붙여 쓴 14~19자리는 아래 [긴번호]가 가린다.
const CARD_RE = /(?<!\d)(?:\d{4}[-\s]\d{4}[-\s]\d{4}[-\s]\d{4}(?:[-\s]\d{3})?|\d{4}[-\s]\d{6}[-\s]\d{4,5}|\d{16}|3[47]\d{13})(?!\d)/g;

// 주민등록번호·외국인등록번호(뒷자리 첫 숫자 5~8)
// - 하이픈이 있으면 날짜 검사 없이 가린다(XXXXXX-XXXXXXX).
// - 공백·붙여 쓴 13자리는 앞 6자리가 날짜(YYMMDD)일 때만 가린다(주문번호 등 오탐 방지).
const RRN_DATE = "\\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\\d|3[01])";
// 2026-12-04 보안 점검 22: '900101 - 1234567'처럼 하이픈 앞뒤 공백도 같은 하이픈 표기로 본다.
const RRN_RE = new RegExp(`(?<!\\d)(?:\\d{6}[ \\t]*-[ \\t]*[1-8]\\d{6}|${RRN_DATE}\\s?[1-8]\\d{6})(?!\\d)`, "g");

// 이름표가 붙은 인증번호·OTP 값(2026-12-04 보안 점검 79). 이름표는 남기고 값만 [인증번호]로 바꾼다.
// 값은 숫자 3~10자리 또는 숫자가 섞인 영숫자 4~10자. '6자리·3분·5회·2026년'처럼 단위가 붙으면 안내 문장이라 두지 않는다.
// 값을 감싼 대괄호([482913])는 꼬리표에 합친다('[[인증번호]]' 방지). 다른 번호 규칙보다 늦게 돌려 전화·주민번호는 원래 분류로 둔다.
const OTP_LABEL = "(?:인증\\s*(?:번호|코드)|승인\\s*번호|확인\\s*(?:번호|코드)|보안\\s*(?:번호|코드)|비밀\\s*번호|일회용\\s*(?:비밀\\s*)?번호" +
  "|(?<![A-Za-z])(?:OTP|CVC2?|CVV2?|PIN|verification\\s*code)(?![A-Za-z])(?:\\s*번호)?)";
const OTP_VALUE = "(?:\\d{3,10}|(?=[A-Za-z]*\\d)[A-Za-z0-9]{4,10})(?![\\dA-Za-z\\-])";
const OTP_UNIT = "(?!\\s*(?:자리|회|번째|분|초|시간|일|년|월|원|개|건|명|%))";
const OTP_RE = new RegExp(
  `(${OTP_LABEL}\\]?\\s*(?:[은는이가을를]\\s*)?(?:[:：=]\\s*)?\\(?)(?:\\[${OTP_VALUE}\\]|${OTP_VALUE}${OTP_UNIT})`,
  "gi",
);

// 이메일(2026-12-04 보안 점검 88: 한글·유니코드 주소). 끝부분이 영문이면 영문 글자까지만(뒤 조사 '으로'는 남김),
// xn-- 퓨니코드나 한글 등 유니코드 끝부분(.한국)은 글자가 이어지는 데까지 가린다(뒤 조사까지 가려질 수 있음: 안전 쪽).
// '공식.com@가짜.xyz/login'처럼 뒤에 경로·포트가 붙으면 주소이므로 [링크]로 통째로 가린다.
const EMAIL_LABEL = "[\\p{L}\\p{M}\\p{N}](?:[\\p{L}\\p{M}\\p{N}\\-]*[\\p{L}\\p{M}\\p{N}])?";
const EMAIL_RE = new RegExp(
  `[\\p{L}\\p{M}\\p{N}._%+\\-]+@(?:${EMAIL_LABEL}\\.)+(?:[a-zA-Z]{2,}(?![a-zA-Z])|xn--[a-zA-Z0-9\\-]+|[\\p{L}\\p{M}]{2,})` +
    "((?:[/?#]|:\\d)[^\\s가-힣ㄱ-ㅣ]*)?",
  "gu",
);

// URL: links.js의 SCHEME_URL_RE(스킴 있는 주소)와 BARE_DOMAIN_RE(bit.ly/abc 같은 주소)를 같이 쓴다.
// 2026-12-04 보안 점검 55·92·106: links.js 패턴은 쉼표·괄호·따옴표·대괄호·포트(:8080) 앞에서 멈춰
// 경로·쿼리 꼬리가 AI로 나갔다. 가릴 때만 공백·한글 전까지 이어지는 꼬리를 붙여 통째로 [링크]로 바꾼다.
// 꼬리 끝의 문장부호는 남긴다. links.js(판정용 링크 찾기)는 바꾸지 않는다.
const LINK_TAIL = "([^\\s가-힣ㄱ-ㅣ]*)";
const SCHEME_URL_MASK_RE = new RegExp(`(?:${SCHEME_URL_RE.source})${LINK_TAIL}`, "gi");
const BARE_DOMAIN_MASK_RE = new RegExp(`(?:${BARE_DOMAIN_RE.source})${LINK_TAIL}`, "gi");
const TRAILING_PUNCT_RE = /[.,!?;:)\]}'"”’」』>]+$/;
function maskLink(_m, tail) {
  return "[링크]" + (tail.match(TRAILING_PUNCT_RE)?.[0] ?? "");
}

// ── 헬퍼 ────────────────────────────────────────────────────────────────────

function hmacPhone(raw, key) {
  return createHmac("sha256", key).update(raw).digest("hex").slice(0, 16);
}

// 보이지 않는 문자: 소프트 하이픈, 몽골 모음 구분자, 폭 없는 공백·비결합자, 방향 제어(LRM·RLM·LRE~RLO·LRI~PDI),
// 단어 결합자·보이지 않는 연산자, BOM. ZWJ(‍)는 이모지 조합에 쓰여 영숫자·기호 옆일 때만 지운다.
const INVISIBLE_RE = /[­᠎​‌‎‏‪-‮⁠-⁤⁦-⁩﻿]|(?<=[\w.@:/-])‍|‍(?=[\w.@:/-])/g;
const SPECIAL_SPACE_RE = /[   -   　]/g;
const FULLWIDTH_ASCII_RE = /[！-～]/g;
const NON_ASCII_DIGIT_RE = /(?![0-9])\p{Nd}/gu;
// 하이픈·대시 변형(‐‑‒–—―−─ー ㅡ ﹘﹣)은 숫자 사이에 있을 때만 '-'로 바꾼다(문장 속 대시는 그대로).
const DIGIT_DASH_RE = /(?<=\d[ \t]*)[‐-―−─ーㅡ﹘﹣](?=[ \t]*\d)/g;

// 유니코드 숫자는 0~9가 10자 연속으로 배치된다. 연속 구간의 시작에서 몇 번째인지로 값을 구한다.
const digitZero = new Map();
function asciiDigit(ch) {
  const cp = ch.codePointAt(0);
  let zero = digitZero.get(cp);
  if (zero === undefined) {
    let start = cp;
    while (start > 0 && /\p{Nd}/u.test(String.fromCodePoint(start - 1))) start--;
    zero = cp - ((cp - start) % 10);
    digitZero.set(cp, zero);
  }
  return String(cp - zero);
}

/** 가리기 전 표기 통일(맨 위 설명 참고). mask()가 돌려주는 글자도 이 정규화된 글자다. */
export function normalizeForMasking(text) {
  return String(text ?? "")
    .normalize("NFC")
    .replace(INVISIBLE_RE, "")
    .replace(FULLWIDTH_ASCII_RE, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(NON_ASCII_DIGIT_RE, asciiDigit)
    .replace(SPECIAL_SPACE_RE, " ")
    .replace(DIGIT_DASH_RE, "-");
}

// ── 공개 API ─────────────────────────────────────────────────────────────────

/**
 * @param {string} text
 * @param {{ hmacKey?: string, familyNames?: string[] }} [options]
 * @returns {{ masked: string, phoneHmacs: string[] }}
 */
export function mask(text, options = {}) {
  const { hmacKey, familyNames = [] } = options;
  const phoneHmacs = [];

  // 순서: 정규화 → URL → 이메일 → 스킴 없는 주소 → 해외 전화 → 카드 → 주민번호 → 전화번호 → 계좌 → 긴 숫자
  //       → 인증번호 → 가족이름
  // 링크를 먼저 처리해야 번호 패턴이 링크 안에서 잘못 잡히는 것을 막는다.
  // 이메일을 스킴 없는 주소보다 먼저 처리해야 이메일 도메인이 [링크]로 바뀌지 않는다.
  // 해외 전화는 '+'로 시작해 분명하므로 카드·계좌 규칙이 일부만 가져가기 전에 먼저 가린다.
  // 인증번호는 마지막: 이름표 뒤의 전화·주민번호·카드는 원래 꼬리표로 남긴다.
  let out = normalizeForMasking(text);

  const recordPhone = (raw) => {
    if (hmacKey) phoneHmacs.push(hmacPhone(normalizePhoneNumber(raw), hmacKey));
    return "[번호]";
  };

  out = out.replace(SCHEME_URL_MASK_RE, maskLink);
  out = out.replace(EMAIL_RE, (_m, tail) => (tail ? "[링크]" : "[이메일]"));
  out = out.replace(BARE_DOMAIN_MASK_RE, maskLink);
  out = out.replace(INTL_PHONE_RE, (raw) => {
    const n = raw.replace(/\D/g, "").length;
    return n >= INTL_PHONE_DIGITS.min && n <= INTL_PHONE_DIGITS.max ? recordPhone(raw) : raw;
  });
  out = out.replace(CARD_RE, "[카드]");
  out = out.replace(RRN_RE, "[주민번호]");

  // 계좌처럼 보이는 전화번호가 [계좌]로 바뀌지 않게 전화번호를 먼저 처리하고 HMAC을 기록한다.
  out = out.replace(PHONE_RE, recordPhone);

  out = out.replace(ACCOUNT_RE, (raw) => {
    const n = raw.replace(/\D/g, "").length;
    return n >= ACCOUNT_DIGITS.min && n <= ACCOUNT_DIGITS.max ? "[계좌]" : raw;
  });
  out = out.replace(LONG_DIGITS_RE, "[긴번호]");
  out = out.replace(OTP_RE, (_m, label) => label + "[인증번호]");

  // 등록된 가족 이름: 단어 경계 기준 정확히 일치하는 경우만(이름도 같은 정규화로 맞춘다)
  for (const rawName of familyNames) {
    if (!rawName) continue;
    const name = normalizeForMasking(rawName);
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // 뒤에 한글 조사가 붙을 수 있으므로 lookahead는 영문자만 차단
    out = out.replace(new RegExp(`(?<![가-힣a-zA-Z])${escaped}(?![a-zA-Z])`, "g"), "[가족이름]");
  }

  return { masked: out, phoneHmacs };
}
