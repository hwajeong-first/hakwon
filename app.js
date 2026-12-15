// 앱 시작 · 로그인 · 화면 전환
import { CFG, sb, configured, esc, $, $$, toast, emailFor, guard, S } from './core.js';
import { renderFamily } from './family.js';
import { renderTeacher } from './teacher.js';
import { renderAdmin } from './admin.js';

document.documentElement.style.setProperty('--brand', CFG.BRAND_COLOR || '#1F4E8C');
document.title = CFG.ACADEMY_NAME || '학습관리';
const app = $('#app');

const logoHtml = () =>
  CFG.LOGO ? `<img class="logo" src="${esc(CFG.LOGO)}" alt="" onerror="this.remove()">` : '';

async function boot() {
  if (!configured) return renderSetup();
  const { data } = await sb.auth.getSession();
  if (!data.session) return renderLogin();
  await loadProfile(data.session.user);
}

async function loadProfile(user) {
  const { data: p } = await sb.from('profiles').select('*').eq('id', user.id).maybeSingle();
  if (!p) {
    await sb.auth.signOut();
    return renderLogin('계정 정보가 없어요. 원장님께 문의해 주세요.');
  }
  S.user = user;
  S.profile = p;
  if (p.must_change_password) return renderChangePw(true);
  renderHome();
}

function renderSetup() {
  app.innerHTML = `
  <main class="center">
    <div class="card narrow">
      <h1>설정이 필요해요</h1>
      <p>config.js 파일에 Supabase 주소(SUPABASE_URL)와 키(SUPABASE_ANON_KEY)를 넣어 주세요.</p>
      <p class="muted">설치 가이드 4단계를 참고하세요.</p>
    </div>
  </main>`;
}

// ---------- 로그인 ----------
function renderLogin(message = '') {
  let mode = localStorage.getItem('loginMode') || 'student';
  const draw = () => {
    app.innerHTML = `
    <main class="center">
      <div class="card narrow login">
        <div class="brandline">${logoHtml()}<h1 class="brandname">${esc(CFG.ACADEMY_NAME || '학습관리')}</h1></div>
        <div class="seg" role="tablist">
          <button type="button" data-mode="student" class="${mode === 'student' ? 'on' : ''}">학생</button>
          <button type="button" data-mode="parent" class="${mode === 'parent' ? 'on' : ''}">학부모</button>
          <button type="button" data-mode="staff" class="${mode === 'staff' ? 'on' : ''}">선생님</button>
        </div>
        <form id="loginForm" class="stack">
          ${mode === 'student' ? `
            <label>이름<input name="name" required autocomplete="name"></label>
            <label>학생 번호<input name="id" required inputmode="numeric" autocomplete="username"></label>` : ''}
          ${mode === 'parent' ? `
            <label>휴대폰 번호<input name="id" required inputmode="tel" placeholder="01012345678" autocomplete="username"></label>` : ''}
          ${mode === 'staff' ? `
            <label>아이디<input name="id" required autocapitalize="off" autocomplete="username"></label>` : ''}
          <label>비밀번호<input name="pw" type="password" required autocomplete="current-password"></label>
          ${mode === 'student' ? '<p class="muted small">처음이라면 원장님께 받은 첫 비밀번호를 넣으세요.</p>' : ''}
          <p class="error" id="loginMsg">${esc(message)}</p>
          <button class="btn primary big" type="submit">로그인</button>
        </form>
      </div>
    </main>`;
    $$('.seg button').forEach((b) => b.addEventListener('click', () => {
      mode = b.dataset.mode; localStorage.setItem('loginMode', mode); message = ''; draw();
    }));
    $('#loginForm').addEventListener('submit', guard(async (ev) => {
      ev.preventDefault();
      const f = new FormData(ev.target);
      let id = String(f.get('id')).trim();
      if (mode === 'parent') id = id.replace(/[^0-9]/g, '');
      const kind = mode === 'student' ? 's' : mode === 'parent' ? 'p' : 't';
      const { data, error } = await sb.auth.signInWithPassword({ email: emailFor(kind, id), password: f.get('pw') });
      if (error) {
        $('#loginMsg').textContent = mode === 'student'
          ? '학생 번호 또는 비밀번호가 맞지 않아요.'
          : '아이디(번호) 또는 비밀번호가 맞지 않아요.';
        return;
      }
      if (mode === 'student') {
        const { data: p } = await sb.from('profiles').select('name').eq('id', data.user.id).maybeSingle();
        const norm = (s) => String(s || '').replace(/\s/g, '');
        if (!p || norm(p.name) !== norm(f.get('name'))) {
          await sb.auth.signOut();
          $('#loginMsg').textContent = '이름과 학생 번호가 맞지 않아요.';
          return;
        }
      }
      await loadProfile(data.user);
    }));
  };
  draw();
}

// ---------- 비밀번호 바꾸기 ----------
function renderChangePw(first) {
  app.innerHTML = `
  <main class="center">
    <form class="card narrow stack" id="pwForm">
      <h1>${first ? '나만의 비밀번호 만들기' : '비밀번호 바꾸기'}</h1>
      ${first ? '<p class="muted">처음 로그인했어요. 앞으로 쓸 비밀번호를 정해 주세요.</p>' : ''}
      <label>새 비밀번호 (6자 이상)<input name="a" type="password" minlength="6" required autocomplete="new-password"></label>
      <label>한 번 더<input name="b" type="password" minlength="6" required autocomplete="new-password"></label>
      <p class="error" id="pwMsg"></p>
      <button class="btn primary big" type="submit">저장</button>
      ${first ? '' : '<button class="btn" type="button" id="pwCancel">취소</button>'}
    </form>
  </main>`;
  $('#pwCancel')?.addEventListener('click', () => renderHome());
  $('#pwForm').addEventListener('submit', guard(async (ev) => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    if (f.get('a') !== f.get('b')) { $('#pwMsg').textContent = '두 비밀번호가 달라요.'; return; }
    const { error } = await sb.auth.updateUser({ password: f.get('a') });
    if (error) {
      $('#pwMsg').textContent = /different|same/i.test(error.message)
        ? '이전과 다른 비밀번호를 써 주세요.' : error.message;
      return;
    }
    await sb.rpc('password_changed');
    S.profile.must_change_password = false;
    toast('비밀번호를 바꿨어요');
    renderHome();
  }));
}

// ---------- 로그인 후 화면 ----------
const ROLE_NAME = { admin: '원장', teacher: '선생님', student: '학생', parent: '학부모' };

function renderHome() {
  const p = S.profile;
  const isAdmin = p.role === 'admin';
  let adminTab = sessionStorage.getItem('adminTab') || 'manage';
  app.innerHTML = `
  <header class="top">
    <div class="brandline">${logoHtml()}<b class="brandname">${esc(CFG.ACADEMY_NAME || '학습관리')}</b></div>
    <div class="who">
      <span>${esc(p.name)} <span class="muted">${ROLE_NAME[p.role]}</span></span>
      <button class="btn ghost sm" id="btnPw">비밀번호</button>
      <button class="btn ghost sm" id="btnOut">로그아웃</button>
    </div>
  </header>
  ${isAdmin ? `
  <nav class="tabs wrap">
    <button data-t="manage">원장 관리</button>
    <button data-t="class">수업 (과제·점수)</button>
  </nav>` : ''}
  <main id="view" class="wrap"></main>`;
  $('#btnOut').addEventListener('click', async () => { await sb.auth.signOut(); location.reload(); });
  $('#btnPw').addEventListener('click', () => renderChangePw(false));

  const view = $('#view');
  if (p.role === 'student' || p.role === 'parent') return renderFamily(view);
  if (p.role === 'teacher') return renderTeacher(view);

  const go = (t) => {
    adminTab = t; sessionStorage.setItem('adminTab', t);
    $$('nav.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
    t === 'manage' ? renderAdmin(view) : renderTeacher(view);
  };
  $$('nav.tabs button').forEach((b) => b.addEventListener('click', () => go(b.dataset.t)));
  go(adminTab);
}

// 다른 기기에서 로그아웃되면 로그인 화면으로
if (sb) sb.auth.onAuthStateChange((event) => { if (event === 'SIGNED_OUT') renderLogin(); });

boot().catch((e) => { console.error(e); toast(e.message, 'err'); renderLogin(); });

// 휴대폰 앱(PWA) 설치 지원
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
