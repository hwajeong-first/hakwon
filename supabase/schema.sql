-- =====================================================================
-- 학원 학습관리 앱 · 데이터베이스 설정 (1단계: 계정 · 과제 · 점수)
-- Supabase > SQL Editor 에 이 파일 내용을 통째로 붙여넣고 [Run] 을 누르세요.
-- 처음 한 번만 실행하면 됩니다.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- 표(테이블) ----------

-- 로그인 계정 (원장 · 선생님 · 학생 · 학부모)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('admin','teacher','student','parent')),
  name text not null,
  login_id text not null,
  must_change_password boolean not null default true,
  created_at timestamptz not null default now(),
  unique (role, login_id)
);

-- 학생 (계정을 지워도 학습 기록은 남도록 계정과 분리)
create table if not exists public.students (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid unique references public.profiles(id) on delete set null,
  student_no text not null unique,
  name text not null,
  school_level text not null check (school_level in ('초등','중등')),
  grade int not null check (grade between 1 and 6),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 반
create table if not exists public.classes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  school_level text check (school_level in ('초등','중등')),
  grade int,
  subject text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 반 담당 선생님 (한 반에 여러 명 가능)
create table if not exists public.class_teachers (
  class_id uuid not null references public.classes(id) on delete cascade,
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  primary key (class_id, teacher_id)
);

-- 반 소속 학생 (반을 옮기면 left_at 에 날짜가 찍히고 기록은 그대로 남음)
create table if not exists public.class_students (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  joined_at date not null default current_date,
  left_at date
);
create unique index if not exists class_students_current
  on public.class_students(class_id, student_id) where left_at is null;

-- 학부모 ↔ 자녀 (형제 여러 명 연결 가능)
create table if not exists public.parent_children (
  parent_id uuid not null references public.profiles(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  primary key (parent_id, student_id)
);

-- 과제
create table if not exists public.assignments (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  title text not null,
  description text,
  due_date date,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- 과제를 받은 학생과 진행 상태
create table if not exists public.assignment_students (
  assignment_id uuid not null references public.assignments(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  done_at timestamptz,          -- 학생이 '했어요' 체크한 시각
  confirmed_at timestamptz,     -- 선생님이 '확인 완료' 한 시각
  confirmed_by uuid references public.profiles(id) on delete set null,
  primary key (assignment_id, student_id)
);

-- 테스트 (오늘셈 · 마무리셈 · 월말평가)
create table if not exists public.tests (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  kind text not null check (kind in ('오늘셈','마무리셈','월말평가')),
  title text not null,
  test_date date not null default current_date,
  max_score numeric not null default 100,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- 점수
create table if not exists public.scores (
  test_id uuid not null references public.tests(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  score numeric,
  absent boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (test_id, student_id)
);

create index if not exists idx_cs_student on public.class_students(student_id);
create index if not exists idx_ct_teacher on public.class_teachers(teacher_id);
create index if not exists idx_asg_class on public.assignments(class_id, created_at desc);
create index if not exists idx_as_student on public.assignment_students(student_id);
create index if not exists idx_tests_class on public.tests(class_id, test_date desc);
create index if not exists idx_scores_student on public.scores(student_id);

-- ---------- 권한 확인용 함수 ----------

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid()
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'admin' from profiles where id = auth.uid()), false)
$$;

create or replace function public.teaches_class(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from class_teachers where class_id = cid and teacher_id = auth.uid())
$$;

-- 내가 볼 수 있는 학생(학생 본인 또는 학부모의 자녀)
create or replace function public.my_student_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select id from students where profile_id = auth.uid()
  union
  select student_id from parent_children where parent_id = auth.uid()
$$;

create or replace function public.teaches_student(sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from class_students cs
    join class_teachers ct on ct.class_id = cs.class_id
    where cs.student_id = sid and ct.teacher_id = auth.uid()
  )
$$;

-- 내 자녀(또는 나)가 지금이나 예전에 속했던 반인지
create or replace function public.in_my_class(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from class_students
    where class_id = cid and student_id in (select public.my_student_ids())
  )
$$;

create or replace function public.assignment_class(aid uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select class_id from assignments where id = aid
$$;

create or replace function public.test_class(tid uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select class_id from tests where id = tid
$$;

create or replace function public.assigned_to_me(aid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from assignment_students
    where assignment_id = aid and student_id in (select public.my_student_ids())
  )
$$;

-- ---------- 행 단위 보안(RLS): 각자 볼 수 있는 것만 보이게 ----------

alter table public.profiles            enable row level security;
alter table public.students            enable row level security;
alter table public.classes             enable row level security;
alter table public.class_teachers      enable row level security;
alter table public.class_students      enable row level security;
alter table public.parent_children     enable row level security;
alter table public.assignments         enable row level security;
alter table public.assignment_students enable row level security;
alter table public.tests               enable row level security;
alter table public.scores              enable row level security;

-- profiles: 본인과 원장만. 선생님끼리는 이름만 보이도록 선생님 계정은 서로 조회 가능
drop policy if exists p_profiles_select on public.profiles;
create policy p_profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin()
         or (role in ('admin','teacher') and public.my_role() in ('admin','teacher')));

-- students
drop policy if exists p_students_select on public.students;
create policy p_students_select on public.students for select to authenticated
  using (public.is_admin() or public.teaches_student(id) or id in (select public.my_student_ids()));
drop policy if exists p_students_write on public.students;
create policy p_students_write on public.students for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- classes
drop policy if exists p_classes_select on public.classes;
create policy p_classes_select on public.classes for select to authenticated
  using (public.is_admin() or public.teaches_class(id) or public.in_my_class(id));
drop policy if exists p_classes_write on public.classes;
create policy p_classes_write on public.classes for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- class_teachers
drop policy if exists p_ct_select on public.class_teachers;
create policy p_ct_select on public.class_teachers for select to authenticated
  using (public.is_admin() or teacher_id = auth.uid() or public.teaches_class(class_id) or public.in_my_class(class_id));
drop policy if exists p_ct_write on public.class_teachers;
create policy p_ct_write on public.class_teachers for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- class_students
drop policy if exists p_cs_select on public.class_students;
create policy p_cs_select on public.class_students for select to authenticated
  using (public.is_admin() or public.teaches_class(class_id) or student_id in (select public.my_student_ids()));
drop policy if exists p_cs_write on public.class_students;
create policy p_cs_write on public.class_students for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- parent_children
drop policy if exists p_pc_select on public.parent_children;
create policy p_pc_select on public.parent_children for select to authenticated
  using (public.is_admin() or parent_id = auth.uid());
drop policy if exists p_pc_write on public.parent_children;
create policy p_pc_write on public.parent_children for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- assignments
drop policy if exists p_asg_select on public.assignments;
create policy p_asg_select on public.assignments for select to authenticated
  using (public.is_admin() or public.teaches_class(class_id) or public.assigned_to_me(id));
drop policy if exists p_asg_write on public.assignments;
create policy p_asg_write on public.assignments for all to authenticated
  using (public.is_admin() or public.teaches_class(class_id))
  with check (public.is_admin() or public.teaches_class(class_id));

-- assignment_students
drop policy if exists p_as_select on public.assignment_students;
create policy p_as_select on public.assignment_students for select to authenticated
  using (public.is_admin() or public.teaches_class(public.assignment_class(assignment_id))
         or student_id in (select public.my_student_ids()));
drop policy if exists p_as_write on public.assignment_students;
create policy p_as_write on public.assignment_students for all to authenticated
  using (public.is_admin() or public.teaches_class(public.assignment_class(assignment_id)))
  with check (public.is_admin() or public.teaches_class(public.assignment_class(assignment_id)));

-- tests
drop policy if exists p_tests_select on public.tests;
create policy p_tests_select on public.tests for select to authenticated
  using (public.is_admin() or public.teaches_class(class_id) or public.in_my_class(class_id));
drop policy if exists p_tests_write on public.tests;
create policy p_tests_write on public.tests for all to authenticated
  using (public.is_admin() or public.teaches_class(class_id))
  with check (public.is_admin() or public.teaches_class(class_id));

-- scores
drop policy if exists p_scores_select on public.scores;
create policy p_scores_select on public.scores for select to authenticated
  using (public.is_admin() or public.teaches_class(public.test_class(test_id))
         or student_id in (select public.my_student_ids()));
drop policy if exists p_scores_write on public.scores;
create policy p_scores_write on public.scores for all to authenticated
  using (public.is_admin() or public.teaches_class(public.test_class(test_id)))
  with check (public.is_admin() or public.teaches_class(public.test_class(test_id)));

-- ---------- 앱에서 부르는 기능 ----------

-- 학생/학부모가 과제 '했어요' 체크
create or replace function public.mark_assignment_done(aid uuid, sid uuid, done boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if sid not in (select public.my_student_ids()) then
    raise exception '권한이 없어요';
  end if;
  update assignment_students
     set done_at = case when done then coalesce(done_at, now()) else null end
   where assignment_id = aid and student_id = sid;
end $$;

-- 첫 로그인 후 비밀번호를 바꿨다고 표시
create or replace function public.password_changed()
returns void language sql security definer set search_path = public as $$
  update profiles set must_change_password = false where id = auth.uid()
$$;

-- 테스트별 반 평균 · 응시 인원 (학부모 화면에서 다른 학생 점수는 안 보이고 평균만 보이게)
create or replace function public.test_stats(tids uuid[])
returns table (test_id uuid, avg_score numeric, taken int, absent int)
language sql stable security definer set search_path = public as $$
  select s.test_id,
         round(avg(s.score) filter (where not s.absent and s.score is not null), 1),
         (count(*) filter (where not s.absent and s.score is not null))::int,
         (count(*) filter (where s.absent))::int
    from scores s
   where s.test_id = any(tids)
     and (public.is_admin()
          or public.teaches_class(public.test_class(s.test_id))
          or public.in_my_class(public.test_class(s.test_id)))
   group by s.test_id
$$;

-- 원장 화면: 반별 요약 (최근 30일)
create or replace function public.class_summary()
returns table (class_id uuid, students int, assign_rate numeric, avg_pct numeric)
language sql stable security definer set search_path = public as $$
  select c.id,
         (select count(*) from class_students cs where cs.class_id = c.id and cs.left_at is null)::int,
         (select round(100.0 * count(*) filter (where ast.done_at is not null) / nullif(count(*),0), 0)
            from assignment_students ast join assignments a on a.id = ast.assignment_id
           where a.class_id = c.id and a.created_at > now() - interval '30 days'),
         (select round(avg(100.0 * s.score / nullif(t.max_score,0)), 1)
            from scores s join tests t on t.id = s.test_id
           where t.class_id = c.id and not s.absent and s.score is not null
             and t.test_date > current_date - 30)
    from classes c
   where public.is_admin()
$$;

-- 반 이동: 예전 반은 날짜만 찍고 기록은 유지
create or replace function public.move_student(sid uuid, from_cid uuid, to_cid uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception '원장만 할 수 있어요'; end if;
  if from_cid is not null then
    update class_students set left_at = current_date
     where student_id = sid and class_id = from_cid and left_at is null;
  end if;
  if to_cid is not null then
    insert into class_students (class_id, student_id) values (to_cid, sid)
    on conflict do nothing;
  end if;
end $$;

-- ---------- 접근 허용 ----------
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
-- 계정 관리 서버 함수(manage-users)가 표를 읽고 쓸 수 있게
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;
