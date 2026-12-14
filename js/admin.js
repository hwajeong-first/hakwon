// 원장 화면: 현황 / 반 / 학생 / 선생님
import { sb, esc, $, $$, q, toast, guard, callAdmin, byName, loading, S } from './core.js';

export function renderAdmin(view) {
  let tab = sessionStorage.getItem('adminSub') || 'overview';
  view.innerHTML = `
    <nav class="tabs inner">
      <button data-a="overview">현황</button><button data-a="classes">반</button>
      <button data-a="students">학생·학부모</button><button data-a="staff">선생님</button>
    </nav>
    <div id="adminBox"></div>`;
  const box = $('#adminBox', view);
  const go = (t) => {
    tab = t; sessionStorage.setItem('adminSub', t);
    $$('[data-a]', view).forEach((b) => b.classList.toggle('on', b.dataset.a === t));
    const f = { overview, classes: classesTab, students: studentsTab, staff: staffTab }[t];
    f(box).catch((e) => toast(e.message, 'err'));
  };
  $$('[data-a]', view).forEach((b) => b.addEventListener('click', () => go(b.dataset.a)));
  go(tab);
}

const staffList = () => q(sb.from('profiles').select('id,name,role,login_id').in('role', ['admin', 'teacher']));

// ---------- 현황 ----------
async function overview(box) {
  loading(box);
  const [stu, classes, sum, ct, staff] = await Promise.all([
    q(sb.from('students').select('id,school_level').eq('active', true)),
    q(sb.from('classes').select('id,name').eq('active', true)),
    q(sb.rpc('class_summary')),
    q(sb.from('class_teachers').select('class_id,teacher_id')),
    staffList(),
  ]);
  const sm = Object.fromEntries(sum.map((s) => [s.class_id, s]));
  const tName = (cid) => ct.filter((x) => x.class_id === cid).map((x) => staff.find((p) => p.id === x.teacher_id)?.name).filter(Boolean).join(', ');
  const count = (lv) => stu.filter((s) => s.school_level === lv).length;
  box.innerHTML = `
    <div class="tiles">
      <div class="tile"><span>전체 학생</span><b>${stu.length}명</b><small>초등 ${count('초등')} · 중등 ${count('중등')}</small></div>
      <div class="tile"><span>운영 중인 반</span><b>${classes.length}개</b></div>
      <div class="tile"><span>선생님</span><b>${staff.filter((p) => p.role === 'teacher').length}명</b></div>
    </div>
    <section class="card">
      <div class="sec-head"><h2>반별 현황</h2><span class="muted small">최근 30일</span></div>
      <div class="scroll">
      <table class="tbl">
        <thead><tr><th scope="col">반</th><th scope="col">선생님</th><th scope="col" class="num">학생</th><th scope="col" class="num">과제 완료율</th><th scope="col" class="num">평균 점수</th></tr></thead>
        <tbody>${classes.sort(byName).map((c) => {
          const s = sm[c.id] || {};
          return `<tr><th scope="row">${esc(c.name)}</th><td>${esc(tName(c.id) || '-')}</td><td class="num">${s.students ?? 0}</td>
            <td class="num">${s.assign_rate == null ? '-' : `<span class="${s.assign_rate < 70 ? 'late' : ''}">${s.assign_rate}%</span>`}</td>
            <td class="num">${s.avg_pct == null ? '-' : s.avg_pct + '점'}</td></tr>`;
        }).join('') || '<tr><td colspan="5" class="muted">반이 없어요</td></tr>'}</tbody>
      </table></div>
      <p class="muted small">평균 점수는 만점을 100점으로 맞춰 계산했어요. 출석률은 출결 기능을 추가하면 보여요.</p>
    </section>`;
}

// ---------- 반 ----------
async function classesTab(box) {
  loading(box);
  let [classes, ct, staff, members, students] = await Promise.all([
    q(sb.from('classes').select('*')),
    q(sb.from('class_teachers').select('class_id,teacher_id')),
    staffList(),
    q(sb.from('class_students').select('id,class_id,student_id').is('left_at', null)),
    q(sb.from('students').select('id,name,student_no,grade,school_level').eq('active', true)),
  ]);
  classes.sort(byName); students.sort(byName);
  let openId = sessionStorage.getItem('adminClass');
  const stuName = (id) => students.find((s) => s.id === id)?.name || '?';

  const reload = async () => {
    [classes, ct, members] = await Promise.all([
      q(sb.from('classes').select('*')), q(sb.from('class_teachers').select('class_id,teacher_id')),
      q(sb.from('class_students').select('id,class_id,student_id').is('left_at', null)),
    ]);
    classes.sort(byName); draw();
  };

  const draw = () => {
    const c = classes.find((x) => x.id === openId);
    box.innerHTML = `
    <section class="card">
      <div class="sec-head"><h2>반 만들기</h2></div>
      <form id="newClass" class="row wrapgap">
        <label>반 이름<input name="name" required placeholder="예: 중2 수학 B단계"></label>
        <label>구분<select name="school_level"><option>초등</option><option>중등</option></select></label>
        <label>학년<input name="grade" type="number" min="1" max="6" class="w80"></label>
        <label>과목<input name="subject" placeholder="수학" class="w120"></label>
        <button class="btn primary">만들기</button>
      </form>
    </section>
    <div class="classgrid">
      ${classes.map((x) => `<button class="classbtn ${x.id === openId ? 'on' : ''} ${x.active ? '' : 'dim'}" data-cid="${x.id}">
        <b>${esc(x.name)}</b><span class="small muted">${members.filter((m) => m.class_id === x.id).length}명${x.active ? '' : ' · 보관됨'}</span></button>`).join('')}
    </div>
    ${c ? `
    <section class="card">
      <div class="sec-head"><h2>${esc(c.name)}</h2><button class="btn sm" data-close>닫기</button></div>
      <form id="editClass" class="row wrapgap">
        <label>반 이름<input name="name" required value="${esc(c.name)}"></label>
        <label>구분<select name="school_level">${['초등', '중등'].map((l) => `<option ${c.school_level === l ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>학년<input name="grade" type="number" min="1" max="6" class="w80" value="${c.grade ?? ''}"></label>
        <label>과목<input name="subject" class="w120" value="${esc(c.subject)}"></label>
        <button class="btn">이름·정보 저장</button>
        <button type="button" class="btn" data-archive>${c.active ? '반 보관(숨기기)' : '다시 사용'}</button>
      </form>
      <h3>담당 선생님</h3>
      <form id="teachers" class="pickgrid">
        ${staff.sort(byName).map((p) => `<label class="pickitem"><input type="checkbox" name="t" value="${p.id}" ${ct.some((x) => x.class_id === c.id && x.teacher_id === p.id) ? 'checked' : ''}> ${esc(p.name)}</label>`).join('')}
        <button class="btn sm">선생님 저장</button>
      </form>
      <h3>학생 <span class="muted small">반을 옮겨도 예전 과제·점수 기록은 남아요</span></h3>
      <ul class="stu">
        ${members.filter((m) => m.class_id === c.id).sort((a, b) => stuName(a.student_id).localeCompare(stuName(b.student_id), 'ko')).map((m) => `
        <li><span>${esc(stuName(m.student_id))}</span>
          <span class="row">
            <select data-move="${m.student_id}" aria-label="옮길 반">
              <option value="">반 이동…</option>
              ${classes.filter((x) => x.active && x.id !== c.id).map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}
            </select>
            <button class="btn sm" data-out="${m.student_id}">빼기</button>
          </span></li>`).join('') || '<li class="muted">학생이 없어요</li>'}
      </ul>
      <label>학생 추가 (이름 검색)<input id="addFind" type="search" placeholder="이름 입력"></label>
      <ul class="results" id="addRes"></ul>
    </section>` : ''}`;
    bind(c);
  };

  function bind(c) {
    $('#newClass', box).addEventListener('submit', guard(async (ev) => {
      ev.preventDefault();
      const f = new FormData(ev.target);
      const row = await q(sb.from('classes').insert({
        name: f.get('name').trim(), school_level: f.get('school_level'),
        grade: f.get('grade') ? Number(f.get('grade')) : null, subject: f.get('subject').trim() || null,
      }).select('id').single());
      toast('반을 만들었어요'); openId = row.id; sessionStorage.setItem('adminClass', openId); await reload();
    }));
    $$('[data-cid]', box).forEach((b) => b.addEventListener('click', () => {
      openId = b.dataset.cid; sessionStorage.setItem('adminClass', openId); draw();
    }));
    if (!c) return;
    $('[data-close]', box).addEventListener('click', () => { openId = null; draw(); });
    $('#editClass', box).addEventListener('submit', guard(async (ev) => {
      ev.preventDefault();
      const f = new FormData(ev.target);
      await q(sb.from('classes').update({
        name: f.get('name').trim(), school_level: f.get('school_level'),
        grade: f.get('grade') ? Number(f.get('grade')) : null, subject: f.get('subject').trim() || null,
      }).eq('id', c.id));
      toast('저장했어요'); await reload();
    }));
    $('[data-archive]', box).addEventListener('click', guard(async () => {
      await q(sb.from('classes').update({ active: !c.active }).eq('id', c.id));
      toast(c.active ? '보관했어요 (선생님 화면에서 숨겨져요)' : '다시 사용해요'); await reload();
    }));
    $('#teachers', box).addEventListener('submit', guard(async (ev) => {
      ev.preventDefault();
      const ids = new FormData(ev.target).getAll('t');
      await q(sb.from('class_teachers').delete().eq('class_id', c.id));
      if (ids.length) await q(sb.from('class_teachers').insert(ids.map((t) => ({ class_id: c.id, teacher_id: t }))));
      toast('담당 선생님을 저장했어요'); await reload();
    }));
    $$('[data-move]', box).forEach((sel) => sel.addEventListener('change', guard(async () => {
      if (!sel.value) return;
      await q(sb.rpc('move_student', { sid: sel.dataset.move, from_cid: c.id, to_cid: sel.value }));
      toast('반을 옮겼어요'); await reload();
    })));
    $$('[data-out]', box).forEach((b) => b.addEventListener('click', guard(async () => {
      if (!confirm('이 반에서 뺄까요? 기록은 남아요.')) return;
      await q(sb.rpc('move_student', { sid: b.dataset.out, from_cid: c.id, to_cid: null }));
      await reload();
    })));
    $('#addFind', box).addEventListener('input', (ev) => {
      const w = ev.target.value.trim();
      const inClass = new Set(members.filter((m) => m.class_id === c.id).map((m) => m.student_id));
      const hits = w ? students.filter((s) => s.name.includes(w) && !inClass.has(s.id)).slice(0, 15) : [];
      $('#addRes', box).innerHTML = hits.map((s) => `<li><button data-add="${s.id}">${esc(s.name)} <span class="muted small">${esc(s.school_level)}${s.grade} · ${esc(s.student_no)}</span> + 추가</button></li>`).join('');
      $$('[data-add]', box).forEach((b) => b.addEventListener('click', guard(async () => {
        await q(sb.rpc('move_student', { sid: b.dataset.add, from_cid: null, to_cid: c.id }));
        toast('추가했어요'); await reload();
      })));
    });
  }
  draw();
}

// ---------- 학생 · 학부모 ----------
async function studentsTab(box) {
  loading(box);
  const load = () => Promise.all([
    q(sb.from('students').select('id,name,student_no,grade,school_level,active,profile_id')),
    q(sb.from('class_students').select('student_id, classes(name)').is('left_at', null)),
    q(sb.from('parent_children').select('student_id, parent_id, profiles(name, login_id)')),
    q(sb.from('classes').select('id,name').eq('active', true)),
  ]);
  let [students, cs, pc, classes] = await load();
  students.sort(byName); classes.sort(byName);
  let word = '', openId = null, showInactive = false, results = null;

  const draw = () => {
    const list = students.filter((s) => (showInactive || s.active) && (!word || s.name.includes(word) || s.student_no.includes(word)));
    box.innerHTML = `
    <section class="card">
      <div class="sec-head"><h2>학생 한꺼번에 등록</h2></div>
      <form id="bulk" class="stack">
        <label>한 줄에 한 명씩: <b>학생번호, 이름, 초등/중등, 학년</b> <span class="muted small">(엑셀에서 4칸을 복사해 붙여넣어도 돼요)</span>
          <textarea name="lines" rows="5" placeholder="24001, 김서연, 중등, 2&#10;24002, 이도윤, 중등, 2"></textarea></label>
        <div class="row wrapgap">
          <label>첫 비밀번호 (6자 이상, 모두 같게)<input name="pw" required minlength="6" value=""></label>
          <label>넣을 반 (선택)<select name="class_id"><option value="">나중에</option>${classes.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></label>
          <button class="btn primary">등록</button>
        </div>
        ${results ? `<div class="panel small">${results}</div>` : ''}
      </form>
    </section>
    <section class="card">
      <div class="sec-head"><h2>학생 목록 <span class="muted">${list.length}명</span></h2>
        <label class="pickitem small"><input type="checkbox" id="inact" ${showInactive ? 'checked' : ''}> 퇴원생도 보기</label></div>
      <label class="sr" for="sFind">이름이나 번호로 찾기</label>
      <input id="sFind" type="search" placeholder="이름이나 학생 번호로 찾기" value="${esc(word)}">
      <ul class="items">
        ${list.slice(0, 200).map((s) => {
          const cls = cs.filter((x) => x.student_id === s.id).map((x) => x.classes?.name).filter(Boolean);
          const parents = pc.filter((x) => x.student_id === s.id);
          const isOpen = openId === s.id;
          return `<li class="item ${isOpen ? 'open' : ''}">
            <button class="item-head" data-open="${s.id}">
              <span><b>${esc(s.name)}</b> <span class="muted small">${esc(s.school_level)} ${s.grade}학년 · ${esc(s.student_no)}${s.active ? '' : ' · 퇴원'}</span></span>
              <span class="small muted">${esc(cls.join(', ') || '반 없음')} · 학부모 ${parents.length}</span>
            </button>
            ${isOpen ? `
            <div class="panel stack">
              <p class="small">연결된 학부모: ${parents.map((p) => `${esc(p.profiles?.name)} (${esc(p.profiles?.login_id)})`).join(', ') || '없음'}</p>
              <form class="row wrapgap" data-parent="${s.id}">
                <label>학부모 휴대폰<input name="phone" required inputmode="tel" placeholder="01012345678"></label>
                <label>이름<input name="name" placeholder="김서연 어머님" class="w120"></label>
                <label>첫 비밀번호<input name="pw" minlength="6" placeholder="6자 이상" class="w120"></label>
                <button class="btn">학부모 연결</button>
              </form>
              <p class="muted small">이미 등록된 번호면 비밀번호 없이 자녀만 추가돼요 (형제 전환).</p>
              <div class="row wrapgap">
                <button class="btn sm" data-reset="${s.profile_id || ''}" ${s.profile_id ? '' : 'disabled'}>학생 비밀번호 초기화</button>
                <button class="btn sm" data-active="${s.id}">${s.active ? '퇴원 처리' : '재원으로 되돌리기'}</button>
              </div>
            </div>` : ''}
          </li>`;
        }).join('') || '<li class="muted pad">학생이 없어요</li>'}
      </ul>
    </section>`;
    bind();
  };

  const reload = async () => { [students, cs, pc, classes] = await load(); students.sort(byName); classes.sort(byName); draw(); };

  function bind() {
    $('#bulk', box).addEventListener('submit', guard(async (ev) => {
      ev.preventDefault();
      const f = new FormData(ev.target);
      const rows = [], bad = [];
      String(f.get('lines')).split(/\r?\n/).map((l) => l.trim()).filter(Boolean).forEach((l, i) => {
        const [no, name, lv, gr] = l.split(/[,\t]/).map((x) => x.trim());
        if (!no || !name || !['초등', '중등'].includes(lv) || !(Number(gr) >= 1 && Number(gr) <= 6)) bad.push(`${i + 1}번째 줄: ${l}`);
        else rows.push({ student_no: no, name, school_level: lv, grade: Number(gr) });
      });
      if (bad.length) throw new Error('형식을 확인해 주세요 → ' + bad[0]);
      if (!rows.length) throw new Error('등록할 학생을 입력해 주세요');
      const out = [];
      for (let i = 0; i < rows.length; i += 15) {
        toast(`등록 중… ${i}/${rows.length}`);
        const r = await callAdmin({ action: 'create_students', students: rows.slice(i, i + 15), password: f.get('pw'), class_id: f.get('class_id') || null });
        out.push(...r.results);
      }
      const ok = out.filter((r) => r.ok).length;
      const fail = out.filter((r) => !r.ok);
      results = `등록 ${ok}명 완료${fail.length ? `<br><span class="late">실패 ${fail.length}명: ${fail.map((r) => `${esc(r.student_no)}(${esc(r.error)})`).join(', ')}</span>` : ''}`;
      toast(`${ok}명 등록했어요`);
      await reload();
    }));
    $('#sFind', box).addEventListener('input', (e) => {
      word = e.target.value.trim(); const pos = e.target.selectionStart; draw();
      const inp = $('#sFind', box); inp.focus(); inp.setSelectionRange(pos, pos);
    });
    $('#inact', box).addEventListener('change', (e) => { showInactive = e.target.checked; draw(); });
    $$('[data-open]', box).forEach((b) => b.addEventListener('click', () => { openId = openId === b.dataset.open ? null : b.dataset.open; draw(); }));
    $$('[data-parent]', box).forEach((form) => form.addEventListener('submit', guard(async (ev) => {
      ev.preventDefault();
      const f = new FormData(form);
      const r = await callAdmin({ action: 'create_parent', phone: f.get('phone'), name: f.get('name').trim(), password: f.get('pw'), student_ids: [form.dataset.parent] });
      toast(r.linked_existing ? '기존 학부모 계정에 자녀를 추가했어요' : '학부모 계정을 만들었어요');
      await reload();
    })));
    $$('[data-reset]', box).forEach((b) => b.addEventListener('click', guard(async () => {
      const pw = prompt('새 첫 비밀번호 (6자 이상). 학생이 다음 로그인 때 다시 바꿔요.');
      if (!pw) return;
      await callAdmin({ action: 'reset_password', user_id: b.dataset.reset, password: pw });
      toast('비밀번호를 초기화했어요');
    })));
    $$('[data-active]', box).forEach((b) => b.addEventListener('click', guard(async () => {
      const s = students.find((x) => x.id === b.dataset.active);
      if (s.active && !confirm(`${s.name} 학생을 퇴원 처리할까요? 기록은 남아요.`)) return;
      await q(sb.from('students').update({ active: !s.active }).eq('id', s.id));
      await reload();
    })));
  }
  draw();
}

// ---------- 선생님 ----------
async function staffTab(box) {
  loading(box);
  let [staff, ct, classes] = await Promise.all([
    staffList(), q(sb.from('class_teachers').select('class_id,teacher_id')), q(sb.from('classes').select('id,name').eq('active', true)),
  ]);
  const draw = () => {
    box.innerHTML = `
    <section class="card">
      <div class="sec-head"><h2>선생님 계정 추가</h2></div>
      <form id="newStaff" class="row wrapgap">
        <label>이름<input name="name" required class="w120"></label>
        <label>아이디 (영문·숫자)<input name="login_id" required pattern="[A-Za-z0-9_-]{3,20}" autocapitalize="off" class="w120"></label>
        <label>첫 비밀번호<input name="pw" required minlength="6" class="w120"></label>
        <label>권한<select name="role"><option value="teacher">선생님</option><option value="admin">원장(전체 관리)</option></select></label>
        <button class="btn primary">추가</button>
      </form>
      <p class="muted small">반 배정은 [반] 탭에서 해요.</p>
    </section>
    <section class="card">
      <ul class="stu">
        ${staff.sort(byName).map((p) => `
        <li>
          <span><b>${esc(p.name)}</b> <span class="muted small">${p.role === 'admin' ? '원장' : '선생님'} · ${esc(p.login_id)}</span>
            <br><span class="small muted">${esc(ct.filter((x) => x.teacher_id === p.id).map((x) => classes.find((c) => c.id === x.class_id)?.name).filter(Boolean).join(', ') || '담당 반 없음')}</span></span>
          <span class="row">
            <button class="btn sm" data-reset="${p.id}">비밀번호 초기화</button>
            ${p.id === S.profile.id ? '' : `<button class="btn sm danger" data-del="${p.id}" data-name="${esc(p.name)}">삭제</button>`}
          </span>
        </li>`).join('')}
      </ul>
    </section>`;
    $('#newStaff', box).addEventListener('submit', guard(async (ev) => {
      ev.preventDefault();
      const f = new FormData(ev.target);
      await callAdmin({ action: 'create_staff', name: f.get('name').trim(), login_id: f.get('login_id').trim(), password: f.get('pw'), role: f.get('role') });
      toast('계정을 만들었어요'); staff = await staffList(); draw();
    }));
    $$('[data-reset]', box).forEach((b) => b.addEventListener('click', guard(async () => {
      const pw = prompt('새 첫 비밀번호 (6자 이상)');
      if (!pw) return;
      await callAdmin({ action: 'reset_password', user_id: b.dataset.reset, password: pw });
      toast('비밀번호를 초기화했어요');
    })));
    $$('[data-del]', box).forEach((b) => b.addEventListener('click', guard(async () => {
      if (!confirm(`${b.dataset.name} 선생님 계정을 삭제할까요? 되돌릴 수 없어요. (과제·점수 기록은 남아요)`)) return;
      await callAdmin({ action: 'delete_user', user_id: b.dataset.del });
      toast('삭제했어요'); [staff, ct] = await Promise.all([staffList(), q(sb.from('class_teachers').select('class_id,teacher_id'))]); draw();
    })));
  };
  draw();
}
