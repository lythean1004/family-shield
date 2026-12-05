-- 2026-12-05 보안 점검 C3·#129: 같은 결과(결과 갱신으로 다시 발급한 영수증 포함)는 한 번만 기록한다.
-- case_key는 서버가 영수증에 넣는 무작위 값이다(원문·번호와 무관). 검사 기록은 24시간 뒤 지워진다.
-- 오판 신고에는 그 값을 한 번 더 해시한 값만 둔다(90일 보관하는 신고를 검사 기록과 잇지 않게).
alter table public.checks add column case_key text;
create unique index checks_case_key_uidx on public.checks(created_by, case_key) where case_key is not null;

alter table public.misjudge_reports add column case_key text;
create unique index misjudge_reports_case_key_uidx on public.misjudge_reports(circle_id, case_key) where case_key is not null;
