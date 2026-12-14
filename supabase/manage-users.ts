// =====================================================================
// 계정 관리 서버 함수 (Supabase Edge Function, 이름: manage-users)
// 원장만 부를 수 있어요. 선생님 · 학생 · 학부모 계정 만들기 / 지우기 / 비밀번호 초기화.
// Supabase 대시보드 > Edge Functions > Deploy a new function > Via Editor 에 통째로 붙여넣기.
// =====================================================================
import { createClient } from "npm:@supabase/supabase-js@2";

// ★ config.js 의 LOGIN_DOMAIN 과 반드시 같아야 해요
const LOGIN_DOMAIN = "hakwon.app";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const emailFor = (kind: "t" | "s" | "p", id: string) =>
  `${kind}.${id.trim().toLowerCase()}@${LOGIN_DOMAIN}`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    // 관리자 키: 예전 방식(SERVICE_ROLE) 또는 새 방식(SECRET_KEYS) 중 있는 것을 씀
    let serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!serviceKey) {
      try {
        const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
        serviceKey = keys.default ?? Object.values(keys)[0] ?? "";
      } catch (_) { /* 무시 */ }
    }
    if (!serviceKey) return json({ error: "서버 관리자 키를 찾지 못했어요" }, 500);
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      serviceKey,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );

    // 부른 사람이 원장인지 확인
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: u } = await admin.auth.getUser(token);
    if (!u?.user) return json({ error: "로그인이 필요해요" }, 401);
    const { data: me } = await admin.from("profiles").select("role").eq("id", u.user.id).single();
    if (me?.role !== "admin") return json({ error: "원장 계정만 할 수 있어요" }, 403);

    const body = await req.json();

    const makeUser = async (email: string, password: string) => {
      if (!password || password.length < 6) throw new Error("비밀번호는 6자 이상이어야 해요");
      const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (error) {
        if (/already|registered|exists/i.test(error.message)) throw new Error("이미 있는 아이디예요");
        throw error;
      }
      return data.user!.id;
    };

    switch (body.action) {
      // 선생님(또는 원장) 계정 만들기
      case "create_staff": {
        const { name, login_id, password, role } = body;
        if (!name || !login_id) return json({ error: "이름과 아이디를 입력해 주세요" }, 400);
        if (!/^[a-z0-9_-]{3,20}$/i.test(login_id)) return json({ error: "아이디는 영문·숫자 3–20자로 해 주세요" }, 400);
        const id = await makeUser(emailFor("t", login_id), password);
        const { error } = await admin.from("profiles").insert({
          id, name, login_id: login_id.toLowerCase(), role: role === "admin" ? "admin" : "teacher",
        });
        if (error) { await admin.auth.admin.deleteUser(id); throw error; }
        return json({ ok: true, id });
      }

      // 학생 여러 명 한꺼번에 등록
      case "create_students": {
        const { students, password, class_id } = body;
        const results: { student_no: string; ok: boolean; error?: string }[] = [];
        for (const s of students ?? []) {
          const no = String(s.student_no ?? "").trim();
          try {
            if (!/^[A-Za-z0-9-]{1,20}$/.test(no)) throw new Error("학생번호는 영문·숫자만 쓸 수 있어요");
            if (!s.name) throw new Error("이름이 없어요");
            const id = await makeUser(emailFor("s", no), password);
            const { error: e1 } = await admin.from("profiles").insert({ id, name: s.name, login_id: no, role: "student" });
            if (e1) { await admin.auth.admin.deleteUser(id); throw e1; }
            const { data: st, error: e2 } = await admin.from("students").insert({
              profile_id: id, student_no: no, name: s.name,
              school_level: s.school_level, grade: Number(s.grade),
            }).select("id").single();
            if (e2) { await admin.auth.admin.deleteUser(id); throw e2; }
            if (class_id) await admin.from("class_students").insert({ class_id, student_id: st.id });
            results.push({ student_no: no, ok: true });
          } catch (e) {
            results.push({ student_no: no, ok: false, error: (e as Error).message });
          }
        }
        return json({ ok: true, results });
      }

      // 학부모 계정 만들기 (같은 전화번호가 있으면 자녀만 추가 연결 → 형제 전환)
      case "create_parent": {
        const { name, phone, password, student_ids } = body;
        const p = String(phone ?? "").replace(/[^0-9]/g, "");
        if (p.length < 10) return json({ error: "전화번호를 확인해 주세요" }, 400);
        const { data: existing } = await admin.from("profiles")
          .select("id").eq("role", "parent").eq("login_id", p).maybeSingle();
        let id = existing?.id as string | undefined;
        if (!id) {
          id = await makeUser(emailFor("p", p), password);
          const { error } = await admin.from("profiles").insert({ id, name: name || "학부모", login_id: p, role: "parent" });
          if (error) { await admin.auth.admin.deleteUser(id); throw error; }
        }
        for (const sid of student_ids ?? []) {
          await admin.from("parent_children").upsert({ parent_id: id, student_id: sid });
        }
        return json({ ok: true, id, linked_existing: !!existing });
      }

      // 비밀번호 초기화 (다음 로그인 때 다시 바꾸게 함)
      case "reset_password": {
        const { user_id, password } = body;
        if (!password || password.length < 6) return json({ error: "비밀번호는 6자 이상이어야 해요" }, 400);
        const { error } = await admin.auth.admin.updateUserById(user_id, { password });
        if (error) throw error;
        await admin.from("profiles").update({ must_change_password: true }).eq("id", user_id);
        return json({ ok: true });
      }

      // 계정 지우기 (학생 학습 기록은 남아요)
      case "delete_user": {
        const { user_id } = body;
        if (user_id === u.user.id) return json({ error: "내 계정은 지울 수 없어요" }, 400);
        const { error } = await admin.auth.admin.deleteUser(user_id);
        if (error) throw error;
        return json({ ok: true });
      }

      default:
        return json({ error: "알 수 없는 요청이에요" }, 400);
    }
  } catch (e) {
    return json({ error: (e as Error).message ?? String(e) }, 500);
  }
});
