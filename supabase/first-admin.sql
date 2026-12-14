-- =====================================================================
-- 첫 원장 계정 연결 (설치 가이드 5단계)
-- 1) Authentication > Users > Add user 에서
--    이메일: t.admin@hakwon.app   비밀번호: (원하는 비밀번호)   Auto Confirm 체크
-- 2) 그다음 SQL Editor 에서 아래를 실행하세요. 이름은 바꿔도 돼요.
-- =====================================================================
insert into public.profiles (id, role, name, login_id, must_change_password)
select id, 'admin', '원장', 'admin', false
from auth.users
where email = 't.admin@hakwon.app'
on conflict (id) do update set role = 'admin';
