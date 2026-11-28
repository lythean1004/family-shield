# 가족방패 개발 준비 점검 (PRD v0.2 기준)

작성일: 2026-10-15 · 기준 문서: 「가족방패 사전조사」의 상세 PRD v0.2 · 상태: **개발 착수 전 점검만 함 (코드 없음)**

> **2026-10-23 업데이트:** 0장 6개 항목은 PRD v0.5(2026-10-21)에서 모두 반영했다. 마감은 12/11, 중간과제 11/16, 일정 8주, 모델 비교 2개. 이 문서의 3장 사전 구성 체크리스트와 4장 보안 체크리스트는 여전히 유효하다. 최신 기준은 docs/prd.md, docs/feasibility.md, docs/decisions.md를 볼 것.

> **2026-10-26 업데이트(D29):** 배포처를 Vercel에서 **배정받은 NCP VM(Rocky 8.10, 101.79.8.126)**으로 바꿨다. 3-3장은 NCP VM 체크리스트로 교체했고, 3-6장 비밀값 위치를 고쳤다. 상세 근거는 docs/ncp-kakao-skill-review.md.

현재 도구 구성(D36): Claude Code·Codex(구현) · NCP VM(PostgreSQL·인증·삭제·백업·PWA·Node API). Figma는 쓰지 않음(D31, 화면은 코드로 직접).

> **아래는 사전 준비 시점의 계획 보관본이다.** Supabase·Vercel·Send SMS Hook 구성은 현재 사용하지 않는다. 현재 상태는 `docs/handoff.md`, 서버 반영은 `docs/deployment-review-2026-10-28.md`, 운영 명령은 `docs/operations.md`가 기준이다. 휴대폰 인증·SC1 리허설은 중간과제 이후로 미뤘다.

---

## 0. 착수 전에 고쳐야 할 PRD 항목

개발을 시작하기 전에 아래 6가지를 PRD에서 먼저 정리해야 합니다. 그대로 두면 코드나 평가가 엇갈립니다.

| # | 문제 | 제안 |
|---|---|---|
| 1 | ~~모델 후보 확인~~ **완료(D30, 2026-10-26)**: 카카오 스킬은 `gemini-3.1-flash-lite`(0.9~1.7초, $0.0002/건), 웹은 `claude-sonnet-5-5`(6~10초, $0.0036/건). aitestbed.kr 중계 서버(LiteLLM). Haiku 5.5는 중계 서버에 없음 | PRD 13-2 갱신 완료 |
| 2 | 규칙표와 평가셋 정답이 어긋남. DEV-C01(요구 없는 새 번호 가족 문자)과 DEV-C02(링크 없는 택배 주소 확인)는 정답이 ‘주의’인데 R7 조건(링크·돈·개인정보·재촉·비밀)에 해당하지 않아 규칙상 ‘확인 필요’가 나옴 | R7에 “가족 사칭 + 새 번호”와 “기관 사칭 + 정보 확인 요청”을 넣을지, 정답을 ‘확인 필요’로 고칠지 결정 |
| 3 | 코드 신호 이름이 두 벌(평가셋: `LINK`, `MONEY_KW`… / PRD: `SIG_LINK`…) | 신호 ID를 한 벌로 통일하고, 코드 신호와 AI 신호를 구분하는 접두어만 둠 |
| 4 | `impersonation_type` 정의 미확정 | “문자가 스스로 밝힌 발신자 유형(진위 판단 안 함)”으로 확정하고 시스템 프롬프트도 같은 뜻으로 고침 |
| 5 | “24시간 뒤 삭제” 약속과 Supabase 백업 충돌 가능 | 요금제별 백업 보존 기간을 확인하고, 화면 문구를 “24시간 뒤 서비스에서 삭제(백업은 최대 N일)”처럼 정확히 씀 |
| 6 | 일정 가정 불일치: PRD는 12주·120시간, 수행계획서·CLAUDE.md는 주당 10시간·총 80시간. 프로젝트 마감은 2026-12-18(사용자 확인) | 10/16~12/18 약 9주 × 주 10시간 ≈ 90시간. PRD 120시간과 차이가 있으므로 주당 시간을 늘리거나 P1 일부를 뒤로 미룸 |

---

## 1. 무엇이 필요한가

### 1-1. 계정과 서비스

| 항목 | 용도 | 비고 |
|---|---|---|
| GitHub | 코드 저장소 (`lythean1004/family-shield`) | 생성 완료 |
| Supabase | 개발 중: **로컬 Supabase**(CLI + Docker). 클라우드 프로젝트는 **배포 시점(4주차 11/10경, 실제 휴대폰 테스트 시작)에 생성** | 무료 요금제는 7일 이상 사용하지 않으면 일시정지되므로 미리 만들지 않음. 생성 시 리전 서울(ap-northeast-2), 시연용 하나로 시작 |
| Vercel | PWA 정적 배포, 보안 헤더(CSP) 설정 | GitHub 연동. 프리뷰 배포는 공개 URL이 되므로 보호 설정 필요 |
| NCP VM | PWA 정적 호스팅·카카오 스킬 서버(D29). 화면은 코드로 직접 구현(D31, Figma 없음) | docs/screen-spec.md 기준. 가짜 데이터로 먼저 구현 |
| LLM 제공사 계정 3곳 | 모델 비교(7주차) | 결제 한도·사용량 알림 설정 필수 |
| 문자 발송 서비스 (예: NHN Cloud, 솔라피) | ① 휴대폰 인증 문자 ② 예비 알림 문자 | **발신번호 사전등록** 필요. 본인 번호는 본인 인증으로 등록 가능 |
| 도메인 (선택) | 서비스 주소 | Vercel 기본 주소로도 가능. 사칭 대응을 위해 고정 주소를 화면에 안내 |

### 1-2. 로컬 개발 도구

- Node.js LTS, Git
- Supabase CLI + Docker Desktop (로컬 Supabase로 스키마·RLS 테스트)
- Vercel CLI (선택)
- Claude Code + 프로젝트 `CLAUDE.md`, `docs/project.md`
- 휴대폰 2대(안드로이드 1, 아이폰 1 권장): 웹 푸시·홈 화면 추가 테스트

### 1-3. 아직 정하지 않은 것 (착수 전 결정)

| 결정 | 선택지 | 판단 기준 |
|---|---|---|
| 프론트엔드 프레임워크 | Vite + React PWA / Next.js | 정적 PWA면 Vite가 단순. 서버 렌더링이 필요 없으면 Next.js 불필요 |
| 휴대폰 인증 방식 | Supabase Phone Auth + **Send SMS Hook**으로 국내 문자 서비스 연결 | Supabase 기본 문자 제공자(Twilio 등)는 국내 발신·비용 확인 필요 |
| 모델 | 3종 비교 후 선정 | PRD 13-2 순서 |
| 저장소 공개 여부 | 공개 / 비공개 | 공개면 문서에 개인정보·비밀값이 절대 없어야 함 |

---

## 2. 무엇을 해야 하는가 (단계별)

PRD 17장 일정을 기준으로, **코드 없이 할 일 → 시안 → 구현** 순서입니다. 각 단계의 끝에 “다음 단계로 넘어가도 되는 조건”을 둡니다.

| 단계 | 할 일 | 넘어가는 조건 |
|---|---|---|
| **0. 사전 구성** | 3장의 계정·설정·비밀값 관리 준비 | 3장 체크리스트 완료 |
| **1. PRD 정리** | 0장 6개 항목 반영, PRD v0.3을 `docs/prd.md`로 저장소에 정리 | 규칙표로 개발용 20건의 `level_rule`이 모두 계산됨 |
| **2. 근거 카드 마무리** | needs_review 항목(118, 1566-1188, 지급정지 기한 등) 원문 대조, 보호나라 이용조건 확인 | 화면에 쓸 카드가 모두 active, 출처·확인일 있음 |
| **3. 화면(코드, D31)** | 화면 명세(docs/screen-spec.md) → 부모님 판별(P2~P8), 보호자 응답(C2~C3), 설정(S1~S6, 동의) 화면을 React로 직접 구현. 큰 글씨·버튼 3개 이하 | 지인 2~3명이 SC1을 도움 없이 끝냄 |
| **4. 기반 구현** | 로컬 Supabase 스키마·RLS, PWA 뼈대, 오프라인 번호 카드 | RLS 테스트 통과(역할별로 남의 데이터가 안 보임) |
| **5. 판별 파이프라인** | 코드 추출 → 마스킹 → LLM → 검증 → 합집합 → 규칙 엔진, 평가 스크립트 | 개발용 20건 자동 실행, 원문이 DB·로그 어디에도 없음 |
| **6. 모델 비교·선정** | 평가용 100건 완성, 3개 모델 측정 | 첫 측정 결과 문서화 |
| **7. 가족 확인** | **클라우드 Supabase 생성·Vercel 배포(3-2 배포 시점 설정)**, 초대 코드, 동의, 웹 푸시, 확인 요청 상태 흐름, 폴링, 인증 단계 | SC1 시연(휴대폰 2대) |
| **8. 사후 대응·예비 문자** | F6, 예비 문자(링크 없음), 시험 알림 | SC3 시연 |
| **9. 사용성 테스트** | 역할극 5~10명 | 결과 기록 |
| **10. 마무리** | 수정, 2차 측정, 결과 공개 | 최종 시연 |

테스트를 먼저 쓸 곳(CLAUDE.md 원칙): **마스킹, 출력 검증기, 규칙 엔진, RLS 정책**. 기대값은 개발용 평가셋의 `gold`를 씁니다.

---

## 3. 사전 configuration

> 체크 표시 정리(2026-11-29): `[x]` 끝남, `[-]` 하지 않기로 함(주로 D36으로 Supabase·Vercel 폐기), `[~]` 일부만/남음. 서버 항목은 2026-11-29에 서버에서 읽기만 해서 확인했다.

### 3-1. GitHub

- [x] 공개/비공개 결정. 공개라면 개인정보가 든 문서(성명·연락처가 들어간 수행계획서)는 올리지 않음 — **공개 저장소로 결정. 개인정보 문서는 `private/`(gitignore)에만 둠**
- [x] Settings → Code security: **Secret scanning + Push protection** 켜기 — **켜짐(2026-11-28 확인)**
- [x] Dependabot alerts 켜기 — **2026-11-28 켬. 점검 결과는 security-deps-2026-11-28.md**
- [-] `main` 브랜치 보호(직접 push 금지, PR로만 병합) — **하지 않기로 함(1인 개발·직접 푸시, 2026-11-28 결정)**
- [x] `.gitignore`에 `.env*`, `supabase/.temp`, `.vercel` 포함 확인 — **`.env`·`.env.*` 포함 확인. supabase·vercel은 쓰지 않음**

### 3-2. Supabase

**개발 중(1~3주차): 로컬**
- [-] Supabase CLI와 Docker Desktop 설치, `supabase init`으로 로컬 설정을 저장소에 둠(`supabase/` 폴더, 비밀값 제외) — **(D36 폐기) 로컬 시험은 PostgreSQL 16 컨테이너·서버 임시 DB로 대체**
- [x] 스키마·RLS·pg_cron 설정은 마이그레이션 파일로 관리 → 클라우드에 그대로 적용 — **`db/migrations/` 파일로 관리, `node db/migrate.mjs`로 적용(pg_cron 대신 systemd 타이머)**
- [-] 로컬 인증은 테스트용 전화번호/OTP로 진행(실제 문자 발송 없음) — **(D36 폐기) 전화번호 인증 없이 참여 코드·초대 코드 방식**
- [-] Edge Functions 비밀값은 로컬 `supabase/functions/.env`(커밋 금지) — **(D36 폐기) 비밀값은 서버 /etc/family-shield/skill.env(600)**

**배포 시점(4주차 11/10경~): 클라우드 프로젝트 생성 후 아래 설정**
- [-] 리전 서울, DB 비밀번호는 비밀번호 관리자에 보관 — **(D36 폐기)**
- [-] 로컬 마이그레이션 적용(`supabase db push`) — **(D36 폐기) 서버에서 deploy/remote/12-migrate.sh**
- [-] Auth: 이메일 가입 끄기, **휴대폰 인증만** 켜기. OTP 만료·재전송 간격·시간당 발송 한도 설정 — **(D36 폐기) 휴대폰 인증 안 씀(실명·연락처 미수집)**
- [-] Auth: CAPTCHA(hCaptcha 또는 Cloudflare Turnstile) 켜기 → 인증 문자 남용 방지 — **(D36 폐기) 참여 코드·횟수 제한으로 대체**
- [-] Auth: 세션 설정(JWT 1시간, 리프레시 토큰 재사용 감지 켬, 미사용 만료·사용자당 세션 하나는 요금제 지원 여부 확인) — **(D36 폐기) 쿠키 세션(Node API)**
- [x] Database: 모든 테이블 RLS 켬. 새 테이블은 RLS 없이는 만들지 않음 — **요청별 RLS 적용, 서버 임시 DB 통합 시험 25건 통과**
- [-] Edge Functions Secrets: `LLM_API_KEY`, `SMS_API_KEY`, `VAPID_PRIVATE_KEY`, `PHONE_HMAC_SECRET`, `URL_REPUTATION_API_KEY` (로컬 값과 다른 새 값으로 생성) — **(D36 폐기) 서버 환경 파일(600)에 보관**
- [x] pg_cron: 10분마다 `purge_at` 지난 행 삭제 — **systemd `family-shield-purge.timer`(10분마다)로 대체, 동작 확인 2026-11-29**
- [x] 백업 보존 기간 확인(0장 5번) — **같은 VM `family-shield-backup.timer`(매일 03:30), 종료 때 파기(shutdown-plan.md)**
- [-] API 설정: 쓰지 않는 스키마 노출 끄기 — **(D36 폐기)**

### 3-3. NCP VM (D29, 2026-10-26 Vercel에서 교체)

서버 기본 보안 세팅 완료(2026-10-26): 운영 사용자 `fsops`(uid=1002, wheel, 비밀번호 잠금·만료 없음, 키 로그인만), sudo는 `/etc/sudoers.d/fsops`의 NOPASSWD 명령 목록(tee·cp·install 등이 포함돼 사실상 root와 같음. 편의용이지 보안 경계가 아님), sshd(`AllowUsers fsops`, PermitRootLogin no, PasswordAuthentication no, MaxAuthTries 3, LoginGraceTime 30, ClientAliveInterval 60, X11Forwarding no, LogLevel VERBOSE, 드롭인 `/etc/ssh/sshd_config.d/00-hardening.conf` + Include 추가, 원본 백업 `sshd_config.bak.*`), root `authorized_keys` 삭제, 기존 `ops`(uid=1001) 계정은 잠금·nologin·wheel 제외, firewalld(default=drop, 22는 운영자 IP만, 80·443 전체), fail2ban(sshd jail, bantime 1h, maxretry 5), dnf-automatic(security 자동 적용), 프로젝트 디렉터리 생성. SELinux는 VM 배정 당시부터 Disabled 상태(NCP VM 기본값, 추후 필요 시 켜기). Nginx는 활성 상태.

아래는 이 프로젝트 배포용 추가 항목.

- [x] **NCP ACG**: 443·80만 전체 공개, 22는 운영자 IP만, **3000 삭제** — **앱(3000)·DB(5432)는 127.0.0.1에서만 열림 확인(2026-11-29). 외부는 80·443·22**
- [x] 도메인 확보 → A 레코드 101.79.8.126 → certbot으로 HTTPS 발급·자동 갱신 — **familyshield.kr, Let's Encrypt 자동 갱신(certbot-renew.timer)**
- [x] Nginx: `/api/kakao-skill`만 `127.0.0.1:3000`으로 프록시, 나머지는 `/srv/family-shield/web` 정적 파일 + `try_files $uri /index.html` — **`/api/` 전체를 127.0.0.1:3000으로 프록시(웹 API 포함), 나머지는 정적 파일 + SPA 폴백**
- [x] Nginx 보안 헤더: CSP, HSTS, `frame-ancestors 'none'`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, `X-Content-Type-Options: nosniff` — **CSP(frame-ancestors 'none')·HSTS·nosniff·Referrer-Policy·X-Frame-Options 적용. Permissions-Policy는 없음(12/11 이후 검토)**
- [x] Nginx: `client_max_body_size 64k`, `limit_req`, **요청 본문을 로그에 남기는 log_format 금지**, logrotate 7일 — **64k·쿼리 없는 로그 형식 적용. 횟수 제한은 Nginx limit_req 대신 앱(rate-limit.js)에서. logrotate는 기본(매일, 10개)**
- [x] systemd: 스킬 서버 전용 사용자, `EnvironmentFile=/etc/family-shield/skill.env`, `NoNewPrivileges`·`ProtectSystem=strict` 등 하드닝, 자동 재시작 — **EnvironmentFile·NoNewPrivileges·ProtectSystem=strict·자동 재시작. 실행 사용자는 전용 계정이 아닌 fsops**
- [~] 배포 전 스냅샷, 배포 후 journald·Nginx 로그에 원문이 없는지 확인 — **로그에 원문 없음은 확인. **NCP 스냅샷은 기록 없음 → 시험 전 운영자가 콘솔에서 1회 권장****
- [x] 브라우저로 나가는 값은 **Supabase URL과 anon(publishable) 키뿐** — **D36 이후 브라우저로 나가는 키 없음(같은 도메인 쿠키 세션)**
- [x] `/srv/family-shield/web`, `/srv/family-shield/skill`, `/etc/family-shield/skill.env`(root 소유 600) 생성 완료
- [-] Node 버전 상향(22 이상)은 **개발 완료 후** 진행(현재 v20.20.2, 사용자 결정 2026-10-26) — **v20.20.2 유지. 12/11 이후 검토(개발 완료 후 결정 그대로)**

### 3-4. 화면 구현 (D31)

- [x] docs/screen-spec.md 기준으로 화면 구현. 가짜 데이터로 먼저 만들고 Supabase 연결은 별도 — **완료**
- [x] CSS 변수 토큰을 먼저 정의하고 컴포넌트가 리터럴 값을 직접 쓰지 않도록 — **완료(대비 시험으로 고정)**
- [~] 글자·버튼 크기는 `[임시]` 값으로 시작, 테스트 가족 확인 뒤 수치 확정 — **부모님 본문 30px로 정함. 테스트 가족 확인은 12/1~9 사용성 시험에서**

### 3-5. Claude Code

- [x] `docs/project.md`를 PRD v0.3 기준으로 갱신 (CLAUDE.md가 이 문서를 범위 기준으로 씀) — **PRD v0.5 기준으로 갱신됨**
- [-] `.claude/settings.json`에 `.env*` 읽기 금지 권한 추가 (`Read(./.env*)` deny) — **파일 없음. 대신 CLAUDE.md 규칙(.env 읽지 않음)으로 운영**
- [-] 개발 중에는 로컬 Supabase만 쓰므로 Supabase MCP 연결이 필요 없음. 클라우드 생성 후 연결한다면 **읽기 전용**으로, service_role 키는 Claude Code에 주지 않음 — **(D36 폐기)**
- [-] Vercel MCP는 필요할 때만 연결. 배포·삭제 같은 작업은 실행 전에 확인받기 — **Vercel 쓰지 않음(D29)**

### 3-6. 키 생성과 보관

| 비밀값 | 어디에 | 브라우저 노출 |
|---|---|---|
| Supabase anon(publishable) 키 | 웹 빌드 환경변수(`VITE_*`) | 노출됨 (RLS가 지켜야 함) |
| 카카오 스킬 헤더 토큰 | NCP VM `/etc/family-shield/skill.env` (600) + 오픈빌더 스킬 헤더 | 안 됨 |
| 스킬 서버가 쓰는 LLM·HMAC·URL 평판 키 | NCP VM `/etc/family-shield/skill.env` (600). Supabase 함수가 쓰는 키는 Supabase Secrets (D29) | 안 됨 |
| Supabase service_role 키 | 사용하지 않음이 원칙. 필요 시 Edge Functions 기본 제공 값만 | **절대 안 됨** |
| LLM API 키 (Gemini·Sonnet 겸용) | NCP VM `/etc/family-shield/skill.env` (600) | 안 됨 |
| 문자 API 키 | Supabase Edge Functions Secrets | 안 됨 |
| VAPID 공개키 / 비밀키 | 공개키는 프론트, 비밀키는 Secrets | 공개키만 |
| 번호 HMAC 비밀키 | NCP VM `/etc/family-shield/skill.env` (600) | 안 됨 |
| URL 평판 조회 API 키 | NCP VM `/etc/family-shield/skill.env` (600) | 안 됨 |

---

## 4. 보안에서 고려할 부분 (매우 중요)

이 서비스는 **사기 피해 직전의 부모님**과 **가족 관계·전화번호**를 다룹니다. 공격자에게도 가치가 큰 서비스라는 전제로 설계합니다. 우선순위 순서입니다.

### 4-1. 메시지 원문과 개인정보 (최우선)

1. **원문은 메모리에서만.** 원문은 Edge Function 요청 본문으로만 받고, DB 컬럼·URL 쿼리·로그(`console.log`)·오류 리포트 어디에도 남기지 않음. 오류 처리 코드가 요청 본문을 통째로 찍지 않는지 리뷰 항목으로 둠.
2. **마스킹 테스트를 먼저.** 번호·계좌·카드·주민번호·이메일·URL·등록 가족 이름 가림을 테스트로 고정. 놓친 형식은 평가셋에 추가.
3. **AI 제공사 보관과 국외 이전.** 마스킹 후에도 이름·주소가 남을 수 있고, 제공사가 30~55일 보관할 수 있음. 해외 제공사로 보내는 것은 **개인정보 국외 이전 고지·동의** 대상일 수 있음 → 동의 화면 문구와 함께 멘토(법률)에게 확인.
4. **번호 HMAC은 가명정보.** HMAC 비밀키는 Secrets에만, 24시간 뒤 판별 건과 함께 삭제. “개인정보를 저장하지 않는다”고 쓰지 않고 “가명처리해 24시간 보관”이라고 정확히 씀.
5. **자녀 요약은 문장 틀로만.** AI가 쓴 문장은 자녀에게 보내지 않음(원문 재전송 방지). 푸시 본문에는 요청 ID와 고정 문구만.
6. **가족 암호는 어디에도 저장하지 않음.** 입력창에 “가족 암호는 여기에 쓰지 마세요” 표시.
7. **캡처 이미지는 휴대폰 밖으로 보내지 않음.** 글자 인식은 기기 안에서 하고, 인식된 글도 마스킹을 거친 뒤에만 AI로 보냄.
8. **링크 평판 조회에는 도메인만.** 경로·쿼리에 개인 토큰이 있을 수 있으므로 전체 URL을 보내지 않고, 링크에 접속하지 않음.
9. **오판 신고 사례 저장은 별도 동의 후, 마스킹된 문장만.** 사람이 비식별 여부를 검토하고, 동의를 끄면 삭제.

### 4-2. 접근 권한 (Supabase RLS)

1. 모든 테이블 RLS 켬, **기본 거부**에서 시작해 필요한 정책만 추가.
2. 역할별 RLS 테스트를 자동화: 부모님 / 보호자 A / 다른 그룹 사용자 / 비로그인 각각이 볼 수 있는 행을 검사.
3. 보호자는 자기에게 온 확인 요청만, 판별 기록 전체는 부모님만.
4. 동의가 없으면 확인 요청 생성 불가: **Edge Function과 RLS 두 곳**에서 막음(F5-9).
5. 뷰(view)를 만들면 `security_invoker` 설정 확인. 스토리지 버킷은 쓰지 않거나 비공개.
6. Realtime은 권한 캐시 문제로 쓰지 않고 폴링(PRD 12-4 결정 유지).

### 4-3. 인증과 계정 탈취

1. **악성 앱이 인증 문자를 빼갈 수 있음**: 새 기기 로그인 시 가족 알림, 사용자당 세션 하나, 위험 작업(동의 변경·보호자 추가/삭제·번호 카드 수정·번호 변경)은 재인증 + 가족 알림.
2. 보호자 추가는 **만나서 일회용 코드/QR로만**. 코드는 해시 저장, 10분 만료, 시도 횟수 제한.
3. 동의는 부모님 휴대폰에서 본인이 직접. 대리 동의 경로가 코드에 없어야 함.
4. 감염 의심(앱 설치) 시 그 기기 세션 종료 안내.

### 4-4. 비용 남용과 서비스 악용

1. **인증 문자 남용(SMS pumping)**: CAPTCHA, 번호·IP별 발송 한도, 일일 총 발송 상한, 결제 한도 알림.
2. **판별 API 남용(LLM 비용)**: 로그인 사용자만, 사용자별 분당·일일 호출 한도, 입력 길이 상한.
3. **예비 문자 남용**: 그룹별 하루 발송 상한.
4. **가족방패 사칭**: “가족방패는 링크를 보내지 않아요”를 화면에 고정 표시, 초대에 링크 사용 금지, 예비 문자에도 링크 없음.
5. LLM·문자 제공사 계정에 **월 사용 한도와 알림** 설정.

### 4-5. AI 관련

1. **프롬프트 주입**: 문자 안의 지시를 따르지 않도록 시스템 프롬프트에 명시하되, 그것에 기대지 않음. 출력은 허용 목록·스키마로만 받고, 판정은 규칙 엔진이 함. 코드 신호와 합집합이라 AI가 신호를 지워도 판정이 내려가지 않음(DEV-E01).
2. 모델에 도구·웹 접근을 주지 않음. 출력은 화면 문구로만 쓰고 HTML로 렌더링하지 않음.
3. 설명 문장 검증: “안전/정상” 표현, URL, 숫자 4개 이상 연속 문장 제거.
4. 모델 ID 고정, `model_id`·`prompt_version` 기록.

### 4-6. 웹(PWA) 보안

1. 엄격한 CSP. 외부 스크립트·광고·분석 도구 넣지 않음(토큰 탈취 방지).
2. 사용자 입력·AI 출력을 HTML로 넣지 않음(`dangerouslySetInnerHTML` 금지).
3. 서비스 워커는 정적 파일과 공식 번호 카드만 캐시. **API 응답(판별 결과·요약)은 캐시하지 않음.**
4. CORS는 서비스 도메인만 허용. Edge Function은 JWT 검증 켬.
5. 웹 푸시 구독 정보는 사용자별로 저장하고 410 응답 시 폐기.

### 4-7. 개발 도구와 배포 과정

1. 비밀값은 `.env`와 각 서비스의 Secrets에만 두고, 커밋·채팅·이슈에 붙여 넣지 않음. 노출되면 즉시 교체.
2. Claude Code에는 dev 환경만. prod 키·DB 비밀번호를 주지 않음.
3. Vercel 프리뷰에 실제 데이터 금지. Figma는 쓰지 않음(D31).
4. 평가셋은 합성 데이터만(번호 `010-0000-XXXX`, 링크 `.invalid`). 실제 피해 문자를 받게 되면 저장소에 넣지 않음.
5. 의존성은 최소로, 설치 전 패키지 이름 확인(유사 이름 패키지 주의).

### 4-8. 법·운영 (멘토링에서 확인)

- 개인정보 처리방침, 동의 항목 구분(수집·이용 / 가족에게 제공 / AI 제공사 국외 이전)
- HMAC 번호의 가명정보 여부와 보관 기간
- 공공 예방 안내를 다시 써서 쓰는 것의 이용조건
- 어르신 대상 테스트 동의 절차

> 법적 판단은 이 문서가 할 수 없습니다. 위 항목은 멘토나 전문가 확인이 필요합니다.

---

## 5. 다음 단계

1. 이 점검 결과 중 0장 6개 항목을 결정
2. 결정한 내용으로 PRD v0.3 정리 → `docs/prd.md`, `docs/project.md` 갱신
3. 3장 사전 구성 진행 (계정·키·보안 설정)
4. 그다음에 개발 착수 여부 결정
