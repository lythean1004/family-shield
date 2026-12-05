import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mask } from "../src/masking.js";

describe("마스킹 - 전화번호", () => {
  it("010-XXXX-XXXX 형식을 [번호]로 바꾼다", () => {
    const { masked } = mask("010-1234-5678로 연락해");
    assert.equal(masked, "[번호]로 연락해");
  });
  it("공백 구분자도 잡는다", () => {
    const { masked } = mask("010 9876 5432");
    assert.equal(masked, "[번호]");
  });
  it("HMAC 키가 있으면 phoneHmacs에 값이 쌓인다", () => {
    const { phoneHmacs } = mask("010-0000-1111", { hmacKey: "test-key" });
    assert.equal(phoneHmacs.length, 1);
    assert.match(phoneHmacs[0], /^[0-9a-f]{16}$/);
  });
  it("HMAC 키가 없으면 phoneHmacs는 빈 배열", () => {
    const { phoneHmacs } = mask("010-0000-1111");
    assert.deepEqual(phoneHmacs, []);
  });
});

describe("마스킹 - URL", () => {
  it("https URL을 [링크]로 바꾼다", () => {
    const { masked } = mask("https://example.invalid/path?q=1 클릭");
    assert.equal(masked, "[링크] 클릭");
  });
  it("http URL도 잡는다", () => {
    const { masked } = mask("http://bit.ly/abc123");
    assert.equal(masked, "[링크]");
  });
  it("www. 로 시작하는 주소도 잡는다", () => {
    const { masked } = mask("www.evil.invalid 확인");
    assert.equal(masked, "[링크] 확인");
  });
});

describe("마스킹 - 이메일, 계좌, 카드, 주민번호", () => {
  it("이메일을 [이메일]로 바꾼다", () => {
    const { masked } = mask("user@example.com 문의");
    assert.equal(masked, "[이메일] 문의");
  });
  it("계좌번호를 [계좌]로 바꾼다", () => {
    const { masked } = mask("123-456-789012로 입금");
    assert.equal(masked, "[계좌]로 입금");
  });
  it("주민번호를 [주민번호]로 바꾼다", () => {
    const { masked } = mask("900101-1234567");
    assert.equal(masked, "[주민번호]");
  });
  it("카드번호 16자리를 [카드]로 바꾼다", () => {
    const { masked } = mask("카드번호는 1234-5678-9012-3456");
    assert.equal(masked, "카드번호는 [카드]");
  });
});

describe("마스킹 - 가족 이름", () => {
  it("등록된 이름을 [가족이름]으로 바꾼다", () => {
    const { masked } = mask("지은이가 연락했어", { familyNames: ["지은"] });
    assert.equal(masked, "[가족이름]이가 연락했어");
  });
  it("빈 이름은 무시한다", () => {
    const { masked } = mask("안녕", { familyNames: [""] });
    assert.equal(masked, "안녕");
  });
});

describe("마스킹 - 복합", () => {
  it("스킴 없는 단축 주소도 [링크]로 바꾼다", () => {
    const { masked } = mask("여기 확인 bit.ly/abc12 바로");
    assert.equal(masked, "여기 확인 [링크] 바로");
  });
  it("이메일 도메인은 [링크]가 아니라 [이메일] 전체로", () => {
    const { masked } = mask("help@bank.invalid 문의");
    assert.equal(masked, "[이메일] 문의");
  });
  it("URL 안의 숫자가 전화번호로 잘못 잡히지 않는다", () => {
    const { masked } = mask("https://x.invalid/0101234567");
    assert.equal(masked, "[링크]");
  });
  it("알림 문자(번호+계좌 혼재)를 올바르게 처리한다", () => {
    const { masked } = mask("010-1111-2222 계좌 123-456-789012 입금요청");
    assert.equal(masked, "[번호] 계좌 [계좌] 입금요청");
  });
});

// 멘토링(2026-11-26) 지적: 하이픈 없는 주민번호, 외국인등록번호, 점·국가번호·대표번호 형식 전화번호가 빠졌다.
describe("마스킹 - 주민등록번호 변형", () => {
  for (const [input, expected] of [
    ["주민번호 900101-1234567", "주민번호 [주민번호]"],
    ["주민번호 9001011234567 보내", "주민번호 [주민번호] 보내"],
    ["주민번호 900101 1234567", "주민번호 [주민번호]"],
    ["외국인 900101-5234567", "외국인 [주민번호]"],
    ["외국인 0101018234567", "외국인 [주민번호]"],
  ]) {
    it(`${input} → ${expected}`, () => assert.equal(mask(input).masked, expected));
  }
  it("날짜가 아닌 13자리 숫자는 주민번호로 보지 않는다", () => {
    assert.notEqual(mask("주문번호 1234567890123").masked, "주문번호 [주민번호]");
  });
});

describe("마스킹 - 전화번호 변형", () => {
  for (const [input, expected] of [
    ["폰 010.1234.5678", "폰 [번호]"],
    ["폰 +82 10-1234-5678", "폰 [번호]"],
    ["폰 +821012345678", "폰 [번호]"],
    ["폰 82-10-1234-5678", "폰 [번호]"],
    ["대표 1588-1234 문의", "대표 [번호] 문의"],
    ["대표 16001234", "대표 [번호]"],
    ["안심 0507-1234-5678", "안심 [번호]"],
    ["사무실 (02)123-4567", "사무실 [번호]"],
    ["사무실 (031) 123-4567", "사무실 [번호]"],
    ["인터넷 070-1234-5678", "인터넷 [번호]"],
  ]) {
    it(`${input} → ${expected}`, () => assert.equal(mask(input).masked, expected));
  }
  it("국가번호를 붙여도 같은 번호면 HMAC이 같다", () => {
    const key = "test-key";
    const a = mask("010-1234-5678", { hmacKey: key }).phoneHmacs;
    const b = mask("+82 10.1234.5678", { hmacKey: key }).phoneHmacs;
    assert.equal(a.length, 1);
    assert.deepEqual(a, b);
  });
  it("계좌번호는 여전히 [계좌]", () => {
    assert.equal(mask("123-456-789012 입금").masked, "[계좌] 입금");
  });
  it("금액·날짜는 번호로 보지 않는다", () => {
    assert.equal(mask("150만원, 2026.11.26 15:30").masked, "150만원, 2026.11.26 15:30");
  });
});

// 2026-12-04 보안 점검(Codex, 중간 위험): 하이픈 없는 계좌번호가 가려지지 않고 해외 AI로 나갔다.
// 기대값은 사람이 정함: 10~14자리 계좌는 하이픈·공백·점·붙여쓰기 모두 [계좌],
// 그 밖의 10자리 이상 숫자 덩어리는 [긴번호]. 전화·카드·주민번호·금액·날짜·짧은 숫자는 그대로 분류.
describe("마스킹 - 계좌번호 다른 표기(2026-12-04 보안 점검)", () => {
  const cases = [
    ["123-456-789012 입금", "[계좌] 입금"],
    ["123 456 789012 입금", "[계좌] 입금"],
    ["123.456.789012 입금", "[계좌] 입금"],
    ["1002 345 678901", "[계좌]"],
    ["국민 123456-01-234567", "국민 [계좌]"],
    ["123456789012 입금", "[긴번호] 입금"],
    ["계좌 3333012345678로", "계좌 [긴번호]로"],
    ["1234567890", "[긴번호]"],
    ["12345678901234567890", "[긴번호]"],
  ];
  for (const [input, expected] of cases) {
    it(`"${input}" → "${expected}"`, () => assert.equal(mask(input).masked, expected));
  }
  it("결과에 원래 숫자가 하나도 남지 않는다", () => {
    const { masked } = mask("농협 302 1234 5678 11 / 하나 123.456789.01207 / 우리 1002345678901");
    assert.doesNotMatch(masked, /\d{3}/);
  });
  it("다른 규칙은 그대로: 전화·카드·주민번호", () => {
    assert.equal(mask("010 1234 5678").masked, "[번호]");
    assert.equal(mask("01012345678").masked, "[번호]");
    assert.equal(mask("1234 5678 9012 3456").masked, "[카드]");
    assert.equal(mask("900101 1234567").masked, "[주민번호]");
  });
  it("금액·날짜·시간·짧은 숫자는 가리지 않는다", () => {
    // 인증번호는 같은 날 다른 지적(79)으로 가리게 바뀌어 아래 ‘인증번호’ 묶음에서 따로 본다
    const t = "50만원, 1,000,000원, 2026.12.04 10:49, 주문 12345678";
    assert.equal(mask(t).masked, t);
  });
});

// 2026-12-04 보안 점검 나머지(22·27·30·34·51·55·61·71·73·79·85·88·92·106·114).
// 기대값은 사람이 정함. 원칙: 숫자·기호의 다른 표기(전각·다른 나라 숫자·대시 변형·보이지 않는 문자)는
// 같은 것으로 보고 가린다. 가린 결과는 정규화된 글자(ASCII 숫자·하이픈, NFC 한글)로 나와도 된다.
describe("마스킹 - 주민등록번호 표기 변형(22·30·114)", () => {
  const cases = [
    ["주민번호 900101 - 1234567", "주민번호 [주민번호]"],
    ["주민번호 900101 -1234567", "주민번호 [주민번호]"],
    ["주민번호 900101- 1234567", "주민번호 [주민번호]"],
    ["주민번호 900101–1234567", "주민번호 [주민번호]"], // 엔 대시
    ["주민번호 900101—1234567", "주민번호 [주민번호]"], // 엠 대시
    ["주민번호 900101−1234567", "주민번호 [주민번호]"], // 수학 빼기
    ["주민번호 900101‐1234567", "주민번호 [주민번호]"], // 유니코드 하이픈
    ["주민번호 900101ㅡ1234567", "주민번호 [주민번호]"], // 한글 모음 ㅡ를 대시로 쓴 경우
    ["주민번호 ９００１０１－１２３４５６７", "주민번호 [주민번호]"], // 전각
    ["주민번호 ９００１０１１２３４５６７", "주민번호 [주민번호]"],
    ["주민번호 ٩٠٠١٠١-١٢٣٤٥٦٧", "주민번호 [주민번호]"], // 아라비아-인도 숫자
    ["주민번호 900101​-​1234567", "주민번호 [주민번호]"], // 폭 없는 공백
    ["주민번호 9001​011234567", "주민번호 [주민번호]"],
    ["주민번호 900101 - 1234567", "주민번호 [주민번호]"], // 줄바꿈 없는 공백
  ];
  for (const [input, expected] of cases) {
    it(`${JSON.stringify(input)} → ${expected}`, () => assert.equal(mask(input).masked, expected));
  }
  it("전각 숫자의 카드·전화·긴 숫자도 가린다(114)", () => {
    assert.equal(mask("카드 １２３４-５６７８-９０１２-３４５６").masked, "카드 [카드]");
    assert.equal(mask("폰 ０１０-１２３４-５６７８").masked, "폰 [번호]");
    assert.equal(mask("계좌 １２３４５６７８９０１２").masked, "계좌 [긴번호]");
    assert.equal(mask("계좌 １２３-４５６-７８９０１２").masked, "계좌 [계좌]");
  });
  it("전각 숫자 전화번호도 HMAC이 ASCII 표기와 같다", () => {
    const key = "test-key";
    assert.deepEqual(mask("０１０-１２３４-５６７８", { hmacKey: key }).phoneHmacs, mask("010-1234-5678", { hmacKey: key }).phoneHmacs);
  });
  it("결과에 원래 숫자(어떤 표기든)가 남지 않는다", () => {
    const { masked } = mask("９００１０１－１２３４５６７ / ٩٠٠١٠١-١٢٣٤٥٦٧ / 900101 – 1234567");
    assert.doesNotMatch(masked, /\p{Nd}/u);
  });
  it("숫자 사이가 아닌 대시·문장은 그대로 둔다", () => {
    for (const t of ["가족방패 — 사기 예방", "10 - 5 = 5", "ㅡㅡ 왜 그래", "ㅋㅋㅋ 알겠어", "（주）가족방패"]) {
      assert.equal(mask(t).masked, t.replace("（주）", "(주)"), t);
    }
  });
  it("숫자 사이 대시 변형은 ASCII 하이픈으로 나간다(정규화된 글자를 보내는 것으로 정함)", () => {
    assert.equal(mask("10–12시 방문").masked, "10-12시 방문");
  });
  it("이모지 안의 결합 문자(ZWJ)는 지우지 않는다", () => {
    const t = "가족 👨‍👩‍👧 사진";
    assert.equal(mask(t).masked, t);
  });
});

describe("마스킹 - 해외 전화번호(27)", () => {
  const cases = [
    ["연락 +1 415-555-0123", "연락 [번호]"],
    ["연락 +1 (415) 555-0123", "연락 [번호]"],
    ["연락 +86 138 1234 5678", "연락 [번호]"],
    ["연락 +8613812345678 로", "연락 [번호] 로"],
    ["연락 +44 20 7946 0958", "연락 [번호]"],
    ["연락 +63.917.123.4567", "연락 [번호]"],
    ["연락 +855 12 345 678", "연락 [번호]"],
    ["연락 ＋１ ４１５ ５５５ ０１２３", "연락 [번호]"],
  ];
  for (const [input, expected] of cases) {
    it(`${input} → ${expected}`, () => assert.equal(mask(input).masked, expected));
  }
  it("국내 번호 처리와 HMAC은 그대로", () => {
    assert.equal(mask("폰 +82 10-1234-5678").masked, "폰 [번호]");
    const key = "test-key";
    assert.equal(mask("+1 415-555-0123", { hmacKey: key }).phoneHmacs.length, 1);
  });
  it("+ 붙은 짧은 숫자·금액·비율은 번호로 보지 않는다", () => {
    for (const t of ["할인 +5%", "+30,000원 추가", "점수 +1", "+2026년", "+12 34"]) {
      assert.equal(mask(t).masked, t, t);
    }
  });
});

describe("마스킹 - 15자리·다른 묶음 카드번호(73·85)", () => {
  const cases = [
    ["카드 3782 822463 10005", "카드 [카드]"],
    ["카드 3782-822463-10005", "카드 [카드]"],
    ["카드 378282246310005", "카드 [카드]"],
    ["카드 3056 930902 5904", "카드 [카드]"], // 다이너스 4-6-4
    ["카드 6212 3456 7890 1234 567", "카드 [카드]"], // 19자리
    ["카드 1234 5678 9012 3456", "카드 [카드]"],
  ];
  for (const [input, expected] of cases) {
    it(`${input} → ${expected}`, () => assert.equal(mask(input).masked, expected));
  }
  it("CVC·CVV 값도 가린다", () => {
    assert.equal(mask("CVC 123").masked, "CVC [인증번호]");
    assert.equal(mask("cvv: 4567").masked, "cvv: [인증번호]");
  });
  it("결과에 카드 숫자가 남지 않는다", () => {
    assert.doesNotMatch(mask("3782 822463 10005 / 3782-822463-10005").masked, /\d/);
  });
});

describe("마스킹 - 인증번호(79)", () => {
  const cases = [
    ["인증번호 123456", "인증번호 [인증번호]"],
    ["인증번호: 4821", "인증번호: [인증번호]"],
    ["인증번호는 482913입니다", "인증번호는 [인증번호]입니다"],
    ["[Web발신] 인증번호 [482913]을 입력하세요", "[Web발신] 인증번호 [인증번호]을 입력하세요"],
    ["인증번호(482913)", "인증번호([인증번호])"], // 괄호는 남기고 대괄호만 꼬리표에 합친다
    ["[인증번호] 482913", "[인증번호] [인증번호]"],
    ["OTP 123456", "OTP [인증번호]"],
    ["otp번호 12345678", "otp번호 [인증번호]"],
    ["확인코드 A7K9Q2", "확인코드 [인증번호]"],
    ["확인 코드: 5521", "확인 코드: [인증번호]"],
    ["승인번호 30012345 결제", "승인번호 [인증번호] 결제"],
    ["보안코드 778", "보안코드 [인증번호]"],
    ["비밀번호 1234 알려줘", "비밀번호 [인증번호] 알려줘"],
    ["verification code: 551234", "verification code: [인증번호]"],
  ];
  for (const [input, expected] of cases) {
    it(`${input} → ${expected}`, () => assert.equal(mask(input).masked, expected));
  }
  it("인증번호 안내 문장의 자릿수·시간·횟수는 가리지 않는다", () => {
    for (const t of ["인증번호 6자리를 입력하세요", "인증번호는 3분 안에 입력", "인증번호 5회 오류", "인증번호를 절대 알려주지 마세요",
      "OTP 2026년 갱신", "비밀번호 변경 안내"]) {
      assert.equal(mask(t).masked, t, t);
    }
  });
  it("인증번호 뒤의 전화번호·주민번호는 원래 분류로", () => {
    assert.equal(mask("인증번호: 010-1234-5678").masked, "인증번호: [번호]");
    assert.equal(mask("비밀번호 900101-1234567").masked, "비밀번호 [주민번호]");
  });
});

describe("마스킹 - 한글·유니코드 이메일(88)", () => {
  const cases = [
    ["메일 홍길동@회사.한국 으로", "메일 [이메일] 으로"],
    ["메일 kim@도메인.com 확인", "메일 [이메일] 확인"],
    ["메일 用户@例子.公司 확인", "메일 [이메일] 확인"],
    ["메일 kim@xn--3e0b707e.kr 확인", "메일 [이메일] 확인"],
    ["메일 josé.müller@exämple.de 확인", "메일 [이메일] 확인"],
    ["메일 kim＠example．com 확인", "메일 [이메일] 확인"],
    ["메일 user@example.com으로 보내", "메일 [이메일]으로 보내"],
  ];
  for (const [input, expected] of cases) {
    it(`${input} → ${expected}`, () => assert.equal(mask(input).masked, expected));
  }
  it("@만 있는 글은 이메일로 보지 않는다", () => {
    for (const t of ["엄마@집 도착", "@가족방패 채널", "3개@1000원"]) assert.equal(mask(t).masked, t, t);
  });
});

describe("마스킹 - 링크 꼬리 남김 없음(55·92·106)", () => {
  const cases = [
    ["접속 https://evil.invalid:8443/login?id=kim&token=abc123#frag 지금", "접속 [링크] 지금"],
    ["접속 https://evil.invalid/a,b?token=SECRET99 지금", "접속 [링크] 지금"],
    ["접속 https://evil.invalid/p?q='x'&t=SECRET99 지금", "접속 [링크] 지금"],
    ["접속 https://evil.invalid/a]b?t=SECRET99 지금", "접속 [링크] 지금"],
    ["접속 https://evil.invalid/a)b?t=SECRET99 지금", "접속 [링크] 지금"],
    ["접속 evil.invalid:8080/login?id=kim 지금", "접속 [링크] 지금"],
    ["접속 evil.invalid/a,b?t=SECRET99 지금", "접속 [링크] 지금"],
    ["접속 evil.invalid#token=SECRET99 지금", "접속 [링크] 지금"],
    ["접속 naver.com@evil.invalid/login?t=SECRET99 지금", "접속 [링크] 지금"],
  ];
  for (const [input, expected] of cases) {
    it(`${input} → ${expected}`, () => assert.equal(mask(input).masked, expected));
  }
  it("결과에 경로·쿼리·포트 값이 남지 않는다", () => {
    const { masked } = mask("https://evil.invalid:8443/x,SECRET99 evil.invalid:8080/SECRET98 bit.ly/abc,SECRET97");
    assert.doesNotMatch(masked, /SECRET|8443|8080/);
  });
  it("링크 뒤 문장부호와 한글 조사는 남긴다", () => {
    assert.equal(mask("(https://evil.invalid/x) 확인").masked, "([링크]) 확인");
    assert.equal(mask("https://evil.invalid/x, 확인").masked, "[링크], 확인");
    assert.equal(mask("example.com에서 확인").masked, "[링크]에서 확인");
    assert.equal(mask("evil.invalid:8080, 확인").masked, "[링크], 확인");
  });
});

describe("마스킹 - 분해된 한글(71)", () => {
  it("NFD로 분해된 문장도 NFC로 합쳐 가린다", () => {
    const nfd = "주민번호 900101-1234567 고혈압".normalize("NFD");
    assert.equal(mask(nfd).masked, "주민번호 [주민번호] 고혈압");
  });
  it("가족 이름도 분해된 표기와 맞춘다", () => {
    const { masked } = mask("지은이가 연락했어".normalize("NFD"), { familyNames: ["지은"] });
    assert.equal(masked, "[가족이름]이가 연락했어");
  });
});
