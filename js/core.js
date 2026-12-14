// 공통 도구
export const CFG = window.APP_CONFIG || {};
export const configured = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY);
export const sb = configured
  ? window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY)
  : null;

// 로그인한 사람 정보
export const S = { user: null, profile: null };

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const emailFor = (kind, id) =>
  `${kind}.${String(id).trim().toLowerCase()}@${CFG.LOGIN_DOMAIN || 'hakwon.app'}`;

// Supabase 결과에서 오류를 꺼내 던짐
export async function q(promise) {
  const { data, error } = await promise;
  if (error) throw new Error(error.message);
  return data;
}

// 원장 전용 계정 관리 서버 함수 호출
export async function callAdmin(body) {
  const { data, error } = await sb.functions.invoke('manage-users', { body });
  if (error) {
    let msg = error.message;
    try { const j = await error.context.json(); if (j?.error) msg = j.error; } catch (_) { /* 무시 */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

let toastTimer;
export function toast(msg, kind = 'ok') {
  let el = $('#toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.textContent = msg;
  el.className = 'show ' + kind;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = ''), 2800);
}

// 버튼 처리 중 오류를 화면에 알려 줌
export function guard(fn) {
  return async (ev) => {
    const btn = ev?.currentTarget instanceof HTMLButtonElement ? ev.currentTarget : ev?.submitter;
    if (btn) btn.disabled = true;
    try { await fn(ev); }
    catch (e) { console.error(e); toast(e.message || '문제가 생겼어요', 'err'); }
    finally { if (btn) btn.disabled = false; }
  };
}

export const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const toDate = (d) => new Date(String(d).length === 10 ? d + 'T00:00:00' : d);
export const fmtDate = (d) => {
  if (!d) return '';
  const x = toDate(d);
  return `${x.getMonth() + 1}/${x.getDate()}(${'일월화수목금토'[x.getDay()]})`;
};
export const daysFromToday = (d) => Math.round((toDate(d) - toDate(today())) / 86400000);

export const byName = (a, b) => String(a.name).localeCompare(String(b.name), 'ko');

export function loading(el, text = '불러오는 중…') {
  el.innerHTML = `<p class="muted pad">${esc(text)}</p>`;
}
