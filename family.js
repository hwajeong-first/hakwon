// 학생 · 학부모 화면: 과제 체크리스트 + 점수와 그래프
import { sb, esc, $, $$, q, toast, guard, fmtDate, daysFromToday, byName, loading, S } from './core.js';

const KINDS = ['오늘셈', '마무리셈', '월말평가'];

export async function renderFamily(view) {
  loading(view);
  const kids = (await q(sb.from('students').select('id,name,grade,school_level').eq('active', true))).sort(byName);
  if (!kids.length) {
    view.innerHTML = `<div class="card"><p>연결된 학생이 없어요. 원장님께 문의해 주세요.</p></div>`;
    return;
  }
  let cur = localStorage.getItem('childId');
  if (!kids.some((k) => k.id === cur)) cur = kids[0].id;

  const draw = () => {
    const kid = kids.find((k) => k.id === cur);
    view.innerHTML = `
      ${kids.length > 1 ? `
      <div class="chips" role="group" aria-label="자녀 선택">
        ${kids.map((k) => `<button class="chip ${k.id === cur ? 'on' : ''}" data-kid="${k.id}">${esc(k.name)}</button>`).join('')}
      </div>` : ''}
      <h1 class="page-title">${esc(kid.name)} <span class="muted">${esc(kid.school_level)} ${kid.grade}학년</span></h1>
      <section class="card" id="secHw"></section>
      <section class="card" id="secScore"></section>`;
    $$('[data-kid]', view).forEach((b) => b.addEventListener('click', () => {
      cur = b.dataset.kid; localStorage.setItem('childId', cur); draw();
    }));
    drawHomework($('#secHw', view), kid).catch((e) => toast(e.message, 'err'));
    drawScores($('#secScore', view), kid).catch((e) => toast(e.message, 'err'));
  };
  draw();
}

// ---------- 과제 체크리스트 ----------
async function drawHomework(el, kid) {
  loading(el);
  const rows = await q(sb.from('assignment_students')
    .select('assignment_id, done_at, confirmed_at, assignments(title, description, due_date, created_at, classes(name))')
    .eq('student_id', kid.id));
  const since = Date.now() - 45 * 86400000;
  const list = rows
    .filter((r) => r.assignments && new Date(r.assignments.created_at).getTime() > since)
    .sort((a, b) => {
      const ka = a.confirmed_at ? 2 : a.done_at ? 1 : 0;
      const kb = b.confirmed_at ? 2 : b.done_at ? 1 : 0;
      if (ka !== kb) return ka - kb;
      return String(a.assignments.due_date || '9').localeCompare(String(b.assignments.due_date || '9'));
    });
  const todo = list.filter((r) => !r.done_at).length;
  const canCheck = S.profile.role === 'student' || S.profile.role === 'parent';

  el.innerHTML = `
    <div class="sec-head"><h2>해야 할 과제</h2><span class="badge ${todo ? 'warn' : 'good'}">${todo ? `남은 과제 ${todo}개` : '모두 했어요'}</span></div>
    ${list.length ? `<ul class="checklist">${list.map((r) => {
      const a = r.assignments;
      const dd = a.due_date ? daysFromToday(a.due_date) : null;
      const due = a.due_date
        ? `<span class="${!r.done_at && dd < 0 ? 'late' : ''}">${fmtDate(a.due_date)}까지${!r.done_at && dd < 0 ? ' · 지남' : dd === 0 ? ' · 오늘' : ''}</span>` : '';
      const status = r.confirmed_at
        ? '<span class="badge good">선생님 확인 완료</span>'
        : r.done_at ? '<span class="badge info">확인 기다리는 중</span>' : '';
      return `
      <li class="${r.confirmed_at ? 'confirmed' : ''}">
        <label class="check">
          <input type="checkbox" data-aid="${r.assignment_id}" ${r.done_at ? 'checked' : ''} ${r.confirmed_at || !canCheck ? 'disabled' : ''}>
          <span class="box" aria-hidden="true"></span>
          <span class="txt">
            <b>${esc(a.title)}</b>
            ${a.description ? `<span class="desc">${esc(a.description)}</span>` : ''}
            <span class="meta">${esc(a.classes?.name || '')} ${due}</span>
          </span>
        </label>
        ${status}
      </li>`;
    }).join('')}</ul>` : '<p class="muted">아직 받은 과제가 없어요.</p>'}`;

  $$('input[data-aid]', el).forEach((cb) => cb.addEventListener('change', guard(async () => {
    const { error } = await sb.rpc('mark_assignment_done', { aid: cb.dataset.aid, sid: kid.id, done: cb.checked });
    if (error) { cb.checked = !cb.checked; throw new Error(error.message); }
    toast(cb.checked ? '했어요! 선생님이 확인하면 표시돼요' : '체크를 풀었어요');
    drawHomework(el, kid);
  })));
}

// ---------- 점수 ----------
async function drawScores(el, kid) {
  loading(el);
  const rows = await q(sb.from('scores')
    .select('score, absent, test_id, tests(kind, title, test_date, max_score, classes(name))')
    .eq('student_id', kid.id));
  const list = rows.filter((r) => r.tests).sort((a, b) => a.tests.test_date.localeCompare(b.tests.test_date));
  const ids = list.map((r) => r.test_id);
  const stats = {};
  if (ids.length) {
    const st = await q(sb.rpc('test_stats', { tids: ids }));
    st.forEach((s) => (stats[s.test_id] = s));
  }
  const avail = KINDS.filter((k) => list.some((r) => r.tests.kind === k));
  let kind = sessionStorage.getItem('scoreKind');
  if (!avail.includes(kind)) kind = avail[0];

  const draw = () => {
    const items = list.filter((r) => r.tests.kind === kind);
    el.innerHTML = `
      <div class="sec-head"><h2>테스트 점수</h2></div>
      ${avail.length ? `
      <div class="chips" role="group" aria-label="테스트 종류">
        ${KINDS.map((k) => `<button class="chip ${k === kind ? 'on' : ''}" data-kind="${k}" ${avail.includes(k) ? '' : 'disabled'}>${k}</button>`).join('')}
      </div>
      ${chart(items, stats)}
      <table class="tbl">
        <thead><tr><th scope="col">날짜</th><th scope="col">테스트</th><th scope="col" class="num">점수</th><th scope="col" class="num">반 평균</th></tr></thead>
        <tbody>${items.slice().reverse().map((r) => {
          const t = r.tests; const s = stats[r.test_id];
          return `<tr>
            <td>${fmtDate(t.test_date)}</td>
            <td>${esc(t.title)}<div class="muted small">${esc(t.classes?.name || '')}</div></td>
            <td class="num">${r.absent ? '<span class="muted">미응시</span>' : r.score == null ? '-' : `<b>${r.score}</b><span class="muted">/${t.max_score}</span>`}</td>
            <td class="num muted">${s?.avg_score ?? '-'}</td>
          </tr>`;
        }).join('')}</tbody>
      </table>` : '<p class="muted">아직 기록된 점수가 없어요.</p>'}`;
    $$('[data-kind]', el).forEach((b) => b.addEventListener('click', () => {
      kind = b.dataset.kind; sessionStorage.setItem('scoreKind', kind); draw();
    }));
  };
  draw();
}

// 점수 변화 그래프 (만점 대비 %로 맞춰 그림. 내 점수 = 브랜드색 실선, 반 평균 = 회색 점선)
function chart(items, stats) {
  const pts = items.filter((r) => !r.absent && r.score != null).map((r) => {
    const max = Number(r.tests.max_score) || 100;
    const avg = stats[r.test_id]?.avg_score;
    return {
      label: fmtDate(r.tests.test_date), title: r.tests.title,
      v: Math.round((100 * r.score) / max), raw: r.score, max,
      a: avg == null ? null : Math.round((100 * avg) / max),
    };
  }).slice(-12);
  if (pts.length < 2) return '<p class="muted small">점수가 2개 이상 쌓이면 변화 그래프가 보여요.</p>';

  const W = 360, H = 190, L = 30, R = 12, T = 18, B = 26;
  const x = (i) => L + (i * (W - L - R)) / (pts.length - 1);
  const y = (v) => T + ((100 - v) * (H - T - B)) / 100;
  const line = (key) => pts.filter((p) => p[key] != null).map((p) => `${x(pts.indexOf(p)).toFixed(1)},${y(p[key]).toFixed(1)}`).join(' ');
  const grid = [0, 50, 100].map((v) => `
    <line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="grid"/>
    <text x="${L - 8}" y="${y(v) + 4}" text-anchor="end" class="axis">${v}</text>`).join('');
  const every = Math.ceil(pts.length / 4);
  const xl = pts.map((p, i) => (i % every === 0 || i === pts.length - 1)
    ? `<text x="${x(i)}" y="${H - 8}" text-anchor="${i === 0 ? 'start' : i === pts.length - 1 ? 'end' : 'middle'}" class="axis">${p.label.replace(/\(.\)/, '')}</text>` : '').join('');
  const dots = pts.map((p, i) => `
    <g class="pt" tabindex="0">
      <title>${esc(p.label)} ${esc(p.title)}: ${p.raw}/${p.max}점${p.a != null ? ` (반 평균 ${p.a}%)` : ''}</title>
      <circle cx="${x(i)}" cy="${y(p.v)}" r="14" fill="transparent"/>
      <circle cx="${x(i)}" cy="${y(p.v)}" r="4.5" class="dot"/>
    </g>`).join('');
  const last = pts[pts.length - 1];
  return `
  <div class="chart-wrap">
    <div class="legend"><span class="lg me"></span>내 점수 <span class="lg avg"></span>반 평균 <span class="muted small">(만점 대비 %)</span></div>
    <svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="최근 점수 변화. 마지막 ${last.label} ${last.v}%">
      ${grid}${xl}
      <polyline points="${line('a')}" class="avgline"/>
      <polyline points="${line('v')}" class="meline"/>
      ${dots}
      <text x="${x(pts.length - 1)}" y="${y(last.v) - 12}" text-anchor="end" class="val">${last.raw}점</text>
    </svg>
  </div>`;
}
