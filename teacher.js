// 선생님 화면: 담당 반 → 과제 / 점수 / 학생
import { sb, esc, $, $$, q, toast, guard, fmtDate, today, byName, loading, S } from './core.js';

const KINDS = ['오늘셈', '마무리셈', '월말평가'];

export async function renderTeacher(view) {
  loading(view);
  const classes = (await q(sb.from('classes').select('id,name,school_level,grade,subject').eq('active', true))).sort(byName);
  if (!classes.length) {
    view.innerHTML = `<div class="card"><p>${S.profile.role === 'admin'
      ? '아직 만든 반이 없어요. [원장 관리 › 반] 에서 반을 만들어 주세요.'
      : '담당 반이 없어요. 원장님께 반 배정을 요청해 주세요.'}</p></div>`;
    return;
  }

  // 반별 과제 현황 (최근 14일): 확인 기다리는 수, 아직 안 한 수
  const since = new Date(Date.now() - 14 * 86400000).toISOString();
  const recent = await q(sb.from('assignments')
    .select('class_id, assignment_students(done_at, confirmed_at)')
    .in('class_id', classes.map((c) => c.id)).gte('created_at', since));
  const stat = {};
  recent.forEach((a) => {
    const s = (stat[a.class_id] ||= { wait: 0, todo: 0 });
    a.assignment_students.forEach((x) => {
      if (x.done_at && !x.confirmed_at) s.wait++;
      if (!x.done_at && !x.confirmed_at) s.todo++;
    });
  });

  let cur = sessionStorage.getItem('classId');
  if (!classes.some((c) => c.id === cur)) cur = null;

  view.innerHTML = `
    <div class="searchbar">
      <label class="sr" for="tSearch">학생 이름 검색</label>
      <input id="tSearch" type="search" placeholder="학생 이름 검색">
      <div id="tSearchRes"></div>
    </div>
    <h2 class="label">${S.profile.role === 'admin' ? '전체 반' : '내 담당 반'}</h2>
    <div class="classgrid">
      ${classes.map((c) => {
        const s = stat[c.id] || { wait: 0, todo: 0 };
        return `<button class="classbtn" data-cid="${c.id}">
          <b>${esc(c.name)}</b>
          <span class="icons">
            <span class="ic ${s.wait ? 'info' : 'off'}" title="확인 기다리는 과제">${iconCheck}${s.wait}</span>
            <span class="ic ${s.todo ? 'warn' : 'off'}" title="아직 안 한 과제">${iconClock}${s.todo}</span>
          </span>
        </button>`;
      }).join('')}
    </div>
    <p class="muted small legendline">${iconCheck} 학생이 했다고 체크 → 확인 기다리는 과제 · ${iconClock} 아직 안 한 과제 (최근 2주)</p>
    <div id="classView"></div>`;

  const open = (cid, tab) => {
    cur = cid; sessionStorage.setItem('classId', cid);
    $$('.classbtn', view).forEach((b) => b.classList.toggle('on', b.dataset.cid === cid));
    renderClass($('#classView', view), classes.find((c) => c.id === cid), tab);
  };
  $$('.classbtn', view).forEach((b) => b.addEventListener('click', () => open(b.dataset.cid)));
  if (cur) open(cur);

  // 이름 검색 (내 반 학생 중에서)
  let members = null;
  $('#tSearch', view).addEventListener('input', guard(async (ev) => {
    const word = ev.target.value.trim();
    const res = $('#tSearchRes', view);
    if (!word) { res.innerHTML = ''; return; }
    members ||= await q(sb.from('class_students').select('class_id, students(id,name,student_no)')
      .is('left_at', null).in('class_id', classes.map((c) => c.id)));
    const hit = members.filter((m) => m.students?.name.includes(word)).slice(0, 20);
    res.innerHTML = hit.length ? `<ul class="results">${hit.map((m) => `
      <li><button data-go="${m.class_id}">${esc(m.students.name)} <span class="muted">${esc(classes.find((c) => c.id === m.class_id)?.name || '')}</span></button></li>`).join('')}</ul>`
      : '<p class="muted small">찾는 학생이 없어요.</p>';
    $$('[data-go]', res).forEach((b) => b.addEventListener('click', () => {
      res.innerHTML = ''; $('#tSearch', view).value = ''; open(b.dataset.go, 'students');
    }));
  }));
}

const iconCheck = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>';
const iconClock = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';

async function renderClass(el, cls, tab = sessionStorage.getItem('classTab') || 'hw') {
  loading(el);
  const roster = (await q(sb.from('class_students').select('student_id, students(id,name,student_no,grade,school_level)')
    .eq('class_id', cls.id).is('left_at', null))).map((r) => r.students).filter(Boolean).sort(byName);

  el.innerHTML = `
    <section class="card">
      <div class="sec-head"><h2>${esc(cls.name)} <span class="muted">${roster.length}명</span></h2></div>
      <nav class="tabs inner">
        <button data-tab="hw">과제</button><button data-tab="score">점수</button><button data-tab="students">학생</button>
      </nav>
      <div id="tabBox"></div>
    </section>`;
  const box = $('#tabBox', el);
  const go = (t) => {
    sessionStorage.setItem('classTab', t);
    $$('[data-tab]', el).forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
    const f = t === 'hw' ? tabHomework : t === 'score' ? tabScores : tabStudents;
    f(box, cls, roster).catch((e) => toast(e.message, 'err'));
  };
  $$('[data-tab]', el).forEach((b) => b.addEventListener('click', () => go(b.dataset.tab)));
  go(tab);
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// 과제 상태가 바뀌면 위쪽 반 버튼의 숫자도 바로 맞춰 줌 (최근 14일 기준)
function refreshClassIcons(cid, list) {
  const btn = document.querySelector(`.classbtn[data-cid="${cid}"]`);
  if (!btn) return;
  const since = Date.now() - 14 * 86400000;
  let wait = 0, todo = 0;
  list.filter((a) => new Date(a.created_at).getTime() >= since).forEach((a) => {
    a.assignment_students.forEach((x) => {
      if (x.done_at && !x.confirmed_at) wait++;
      if (!x.done_at && !x.confirmed_at) todo++;
    });
  });
  const [icW, icT] = btn.querySelectorAll('.ic');
  if (!icW || !icT) return;
  icW.className = `ic ${wait ? 'info' : 'off'}`; icW.innerHTML = `${iconCheck}${wait}`;
  icT.className = `ic ${todo ? 'warn' : 'off'}`; icT.innerHTML = `${iconClock}${todo}`;
}

// ---------- 과제 ----------
async function tabHomework(box, cls, roster) {
  loading(box);
  let list = await q(sb.from('assignments')
    .select('id,title,description,due_date,created_at, assignment_students(student_id, done_at, confirmed_at, students(name))')
    .eq('class_id', cls.id).order('created_at', { ascending: false }).limit(30));
  let openId = null, editId = null, creating = false;

  const form = (a) => `
    <form class="stack panel" id="${a ? 'editForm' : 'newForm'}">
      <label>과제 제목<input name="title" required value="${esc(a?.title)}" placeholder="예: 개념원리 84–87쪽"></label>
      <label>설명 (선택)<textarea name="description" rows="2">${esc(a?.description)}</textarea></label>
      <label>마감일<input name="due_date" type="date" value="${esc(a?.due_date || today())}"></label>
      ${a ? '' : `
      <fieldset class="pick">
        <legend>받을 학생 <button type="button" class="btn sm" id="pickAll">전체 선택/해제</button></legend>
        <div class="pickgrid">
          ${roster.map((s) => `<label class="pickitem"><input type="checkbox" name="sid" value="${s.id}" checked> ${esc(s.name)}</label>`).join('')}
        </div>
      </fieldset>`}
      <div class="row end">
        <button type="button" class="btn" data-cancel>취소</button>
        <button class="btn primary" type="submit">${a ? '수정 저장' : '과제 내기'}</button>
      </div>
    </form>`;

  const draw = () => {
    box.innerHTML = `
      ${creating ? form(null) : `<button class="btn primary" id="btnNew">+ 새 과제</button>`}
      <ul class="items">
        ${list.length ? list.map((a) => {
          const t = a.assignment_students; const n = t.length;
          const done = t.filter((x) => x.done_at || x.confirmed_at).length;
          const conf = t.filter((x) => x.confirmed_at).length;
          const isOpen = openId === a.id;
          return `
          <li class="item ${isOpen ? 'open' : ''}">
            <button class="item-head" data-open="${a.id}" aria-expanded="${isOpen}">
              <span><b>${esc(a.title)}</b><span class="muted small"> · ${a.due_date ? fmtDate(a.due_date) + ' 마감' : '마감 없음'}</span></span>
              <span class="prog"><span class="bar"><i style="width:${n ? (100 * conf) / n : 0}%"></i><i class="b2" style="width:${n ? (100 * (done - conf)) / n : 0}%"></i></span>
              <span class="small">확인 ${conf} · 체크 ${done - conf} · 안 함 ${n - done}</span></span>
            </button>
            ${isOpen ? (editId === a.id ? form(a) : `
            <div class="panel">
              ${a.description ? `<p class="desc">${esc(a.description)}</p>` : ''}
              <div class="row">
                <button class="btn sm" data-confirm-all="${a.id}">체크한 학생 모두 확인</button>
                <span class="spacer"></span>
                <button class="btn sm" data-edit="${a.id}">수정</button>
                <button class="btn sm danger" data-del="${a.id}">삭제</button>
              </div>
              <ul class="stu">
                ${t.slice().sort((x, y) => byName(x.students || {}, y.students || {})).map((x) => `
                <li>
                  <span>${esc(x.students?.name || '(이동한 학생)')}</span>
                  <span class="badge ${x.confirmed_at ? 'good' : x.done_at ? 'info' : 'warn'}">${x.confirmed_at ? '확인 완료' : x.done_at ? '했어요' : '안 함'}</span>
                  <button class="btn sm ${x.confirmed_at ? '' : 'primary'}" data-conf="${a.id}|${x.student_id}">${x.confirmed_at ? '확인 취소' : '확인 완료'}</button>
                </li>`).join('')}
              </ul>
            </div>`) : ''}
          </li>`;
        }).join('') : '<li class="muted pad">아직 낸 과제가 없어요.</li>'}
      </ul>`;
    bind();
    refreshClassIcons(cls.id, list);
  };

  const reload = async () => {
    list = await q(sb.from('assignments')
      .select('id,title,description,due_date,created_at, assignment_students(student_id, done_at, confirmed_at, students(name))')
      .eq('class_id', cls.id).order('created_at', { ascending: false }).limit(30));
    draw();
  };

  const setConfirm = async (aid, sids, on) => {
    await q(sb.from('assignment_students')
      .update({ confirmed_at: on ? new Date().toISOString() : null, confirmed_by: on ? S.profile.id : null })
      .eq('assignment_id', aid).in('student_id', sids));
    const a = list.find((x) => x.id === aid);
    a.assignment_students.forEach((x) => { if (sids.includes(x.student_id)) x.confirmed_at = on ? new Date().toISOString() : null; });
    draw();
  };

  function bind() {
    $('#btnNew', box)?.addEventListener('click', () => { creating = true; draw(); });
    $$('[data-cancel]', box).forEach((b) => b.addEventListener('click', () => { creating = false; editId = null; draw(); }));
    $('#pickAll', box)?.addEventListener('click', () => {
      const cbs = $$('input[name=sid]', box); const all = cbs.every((c) => c.checked);
      cbs.forEach((c) => (c.checked = !all));
    });
    $('#newForm', box)?.addEventListener('submit', guard(async (ev) => {
      ev.preventDefault();
      const f = new FormData(ev.target);
      const sids = f.getAll('sid');
      if (!sids.length) throw new Error('받을 학생을 한 명 이상 골라 주세요');
      const a = await q(sb.from('assignments').insert({
        class_id: cls.id, title: f.get('title').trim(), description: f.get('description').trim() || null,
        due_date: f.get('due_date') || null, created_by: S.profile.id,
      }).select('id').single());
      await q(sb.from('assignment_students').insert(sids.map((sid) => ({ assignment_id: a.id, student_id: sid }))));
      toast(`과제를 냈어요 (${sids.length}명)`);
      creating = false; openId = a.id; await reload();
    }));
    $('#editForm', box)?.addEventListener('submit', guard(async (ev) => {
      ev.preventDefault();
      const f = new FormData(ev.target);
      await q(sb.from('assignments').update({
        title: f.get('title').trim(), description: f.get('description').trim() || null, due_date: f.get('due_date') || null,
      }).eq('id', editId));
      toast('수정했어요'); editId = null; await reload();
    }));
    $$('[data-open]', box).forEach((b) => b.addEventListener('click', () => {
      openId = openId === b.dataset.open ? null : b.dataset.open; editId = null; draw();
    }));
    $$('[data-edit]', box).forEach((b) => b.addEventListener('click', () => { editId = b.dataset.edit; draw(); }));
    $$('[data-del]', box).forEach((b) => b.addEventListener('click', guard(async () => {
      if (!confirm('이 과제를 지울까요? 학생들 체크 기록도 함께 지워져요.')) return;
      await q(sb.from('assignments').delete().eq('id', b.dataset.del));
      toast('지웠어요'); openId = null; await reload();
    })));
    $$('[data-conf]', box).forEach((b) => b.addEventListener('click', guard(async () => {
      const [aid, sid] = b.dataset.conf.split('|');
      const x = list.find((a) => a.id === aid).assignment_students.find((s) => s.student_id === sid);
      await setConfirm(aid, [sid], !x.confirmed_at);
    })));
    $$('[data-confirm-all]', box).forEach((b) => b.addEventListener('click', guard(async () => {
      const a = list.find((x) => x.id === b.dataset.confirmAll);
      const sids = a.assignment_students.filter((x) => x.done_at && !x.confirmed_at).map((x) => x.student_id);
      if (!sids.length) { toast('아직 "했어요" 체크한 학생이 없어요'); return; }
      await setConfirm(a.id, sids, true);
      toast(`${sids.length}명 확인 완료`);
    })));
  }
  draw();
}

// ---------- 점수 ----------
async function tabScores(box, cls, roster) {
  loading(box);
  const fetchTests = () => q(sb.from('tests')
    .select('id,kind,title,test_date,max_score, scores(student_id,score,absent)')
    .eq('class_id', cls.id).order('test_date', { ascending: false }).limit(40));
  let tests = await fetchTests();
  let openId = null, creating = false;

  const summary = (t) => {
    const got = t.scores.filter((s) => !s.absent && s.score != null);
    const avg = got.length ? Math.round((10 * got.reduce((a, s) => a + Number(s.score), 0)) / got.length) / 10 : null;
    const absent = t.scores.filter((s) => s.absent).map((s) => roster.find((r) => r.id === s.student_id)?.name || '이동한 학생');
    const entered = new Set(t.scores.map((s) => s.student_id));
    const missing = roster.filter((r) => !entered.has(r.id)).map((r) => r.name);
    return { avg, taken: got.length, absent, missing };
  };

  const draw = () => {
    const t = tests.find((x) => x.id === openId);
    box.innerHTML = `
      ${creating ? `
      <form class="stack panel" id="newTest">
        <div class="row wrapgap">
          <label>종류<select name="kind">${KINDS.map((k) => `<option>${k}</option>`).join('')}</select></label>
          <label>날짜<input type="date" name="test_date" value="${today()}" required></label>
          <label>만점<input type="number" name="max_score" value="100" min="1" required class="w80"></label>
        </div>
        <label>테스트 이름<input name="title" required placeholder="예: 3단원 일차함수"></label>
        <div class="row end"><button type="button" class="btn" data-cancel>취소</button><button class="btn primary">만들고 점수 입력</button></div>
      </form>` : `<button class="btn primary" id="btnNewTest">+ 새 테스트</button>`}
      ${t ? entry(t) : ''}
      <ul class="items">
        ${tests.length ? tests.map((x) => {
          const s = summary(x);
          return `<li class="item ${x.id === openId ? 'open' : ''}">
            <button class="item-head" data-open="${x.id}">
              <span><span class="badge kind">${esc(x.kind)}</span> <b>${esc(x.title)}</b> <span class="muted small">${fmtDate(x.test_date)}</span></span>
              <span class="small">평균 <b>${s.avg ?? '-'}</b>/${x.max_score} · 응시 ${s.taken}명${s.absent.length ? ` · <span class="late">미응시 ${s.absent.length}</span>` : ''}${s.missing.length ? ` · 미입력 ${s.missing.length}` : ''}</span>
            </button>
          </li>`;
        }).join('') : '<li class="muted pad">아직 테스트가 없어요.</li>'}
      </ul>`;
    bind();
  };

  const entry = (t) => {
    const m = new Map(t.scores.map((s) => [s.student_id, s]));
    const s = summary(t);
    return `
    <form class="panel entry" id="scoreForm">
      <div class="sec-head"><h3><span class="badge kind">${esc(t.kind)}</span> ${esc(t.title)} <span class="muted small">${fmtDate(t.test_date)} · 만점 ${t.max_score}</span></h3>
        <button type="button" class="btn sm" data-close>닫기</button></div>
      <table class="tbl">
        <thead><tr><th scope="col">학생</th><th scope="col" class="num">점수</th><th scope="col">미응시</th></tr></thead>
        <tbody>
          ${roster.map((r) => {
            const v = m.get(r.id);
            return `<tr>
              <th scope="row">${esc(r.name)}</th>
              <td class="num"><input class="score" type="number" inputmode="decimal" min="0" max="${t.max_score}" step="any" name="s_${r.id}" value="${v && v.score != null ? v.score : ''}" aria-label="${esc(r.name)} 점수"></td>
              <td><label class="pickitem"><input type="checkbox" name="a_${r.id}" ${v?.absent ? 'checked' : ''}> 미응시</label></td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
      <p class="small">반 평균 <b>${s.avg ?? '-'}</b> · 응시 ${s.taken}명
        ${s.absent.length ? `<br><span class="late">미응시: ${esc(s.absent.join(', '))}</span>` : ''}
        ${s.missing.length ? `<br><span class="muted">아직 입력 안 함: ${esc(s.missing.join(', '))}</span>` : ''}</p>
      <div class="row end">
        <button type="button" class="btn danger" data-deltest>테스트 삭제</button>
        <span class="spacer"></span>
        <button class="btn primary">점수 저장</button>
      </div>
    </form>`;
  };

  function bind() {
    $('#btnNewTest', box)?.addEventListener('click', () => { creating = true; draw(); });
    $$('[data-cancel]', box).forEach((b) => b.addEventListener('click', () => { creating = false; draw(); }));
    $('[data-close]', box)?.addEventListener('click', () => { openId = null; draw(); });
    $('#newTest', box)?.addEventListener('submit', guard(async (ev) => {
      ev.preventDefault();
      const f = new FormData(ev.target);
      const t = await q(sb.from('tests').insert({
        class_id: cls.id, kind: f.get('kind'), title: f.get('title').trim(),
        test_date: f.get('test_date'), max_score: Number(f.get('max_score')), created_by: S.profile.id,
      }).select('id').single());
      creating = false; openId = t.id; tests = await fetchTests(); draw();
    }));
    $$('[data-open]', box).forEach((b) => b.addEventListener('click', () => {
      openId = b.dataset.open; draw(); $('#scoreForm', box)?.scrollIntoView({ behavior: 'smooth' });
    }));
    // 점수를 넣으면 미응시 체크 해제, 미응시 체크하면 점수 비움
    $$('#scoreForm input.score', box).forEach((inp) => inp.addEventListener('input', () => {
      if (inp.value !== '') $(`input[name="a_${inp.name.slice(2)}"]`, box).checked = false;
    }));
    $$('#scoreForm input[type=checkbox]', box).forEach((cb) => cb.addEventListener('change', () => {
      if (cb.checked) $(`input[name="s_${cb.name.slice(2)}"]`, box).value = '';
    }));
    $('[data-deltest]', box)?.addEventListener('click', guard(async () => {
      if (!confirm('이 테스트와 점수를 모두 지울까요?')) return;
      await q(sb.from('tests').delete().eq('id', openId));
      openId = null; tests = await fetchTests(); toast('지웠어요'); draw();
    }));
    $('#scoreForm', box)?.addEventListener('submit', guard(async (ev) => {
      ev.preventDefault();
      const t = tests.find((x) => x.id === openId);
      const f = new FormData(ev.target);
      const up = [], clear = [];
      for (const r of roster) {
        const raw = String(f.get('s_' + r.id) ?? '').trim();
        const absent = f.get('a_' + r.id) === 'on';
        if (raw === '' && !absent) { if (t.scores.some((s) => s.student_id === r.id)) clear.push(r.id); continue; }
        const score = absent ? null : Number(raw);
        if (!absent && (Number.isNaN(score) || score < 0 || score > Number(t.max_score))) {
          throw new Error(`${r.name} 점수를 확인해 주세요 (0–${t.max_score})`);
        }
        up.push({ test_id: t.id, student_id: r.id, score, absent, updated_at: new Date().toISOString() });
      }
      if (up.length) await q(sb.from('scores').upsert(up));
      if (clear.length) await q(sb.from('scores').delete().eq('test_id', t.id).in('student_id', clear));
      tests = await fetchTests(); toast('점수를 저장했어요'); draw();
    }));
  }
  draw();
}

// ---------- 학생 목록 ----------
async function tabStudents(box, cls, roster) {
  box.innerHTML = `
    <label class="sr" for="stuFind">이름 검색</label>
    <input id="stuFind" type="search" placeholder="이 반에서 이름 검색">
    <ul class="stu" id="stuList"></ul>`;
  const draw = (word = '') => {
    const list = roster.filter((s) => s.name.includes(word));
    $('#stuList', box).innerHTML = list.length ? list.map((s) => `
      <li><span><b>${esc(s.name)}</b> <span class="muted small">${esc(s.school_level)} ${s.grade}학년</span></span><span class="muted small">번호 ${esc(s.student_no)}</span></li>`).join('')
      : '<li class="muted">학생이 없어요.</li>';
  };
  $('#stuFind', box).addEventListener('input', (e) => draw(e.target.value.trim()));
  draw();
}
