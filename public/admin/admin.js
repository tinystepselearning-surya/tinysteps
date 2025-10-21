// ===============================
// Tiny Steps — Admin Front-End
// File: /public/admin/admin.js
// ===============================

// --- Firebase init (CDN, modular v11) ---
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  getIdTokenResult,
  signOut,
  sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-functions.js";

/*
 * 🔧 PASTE YOUR WEB SDK CONFIG HERE
 * Firebase Console → Project settings → General → Your apps → Web → SDK setup & config
 */
const firebaseConfig = {
  apiKey: "AIzaSyBxLOnu1Se8w8bDzh4LytpFN6JLUh1CCTs",
  authDomain: "tinystepselearning-surya.firebaseapp.com",
  projectId: "tinystepselearning-surya",
  storageBucket: "tinystepselearning-surya.firebasestorage.app",
  messagingSenderId: "449171623883",
  appId: "1:449171623883:web:2876854df8ec3f78b3704e",
  measurementId: "G-4TPT04CQRL"
};

const app  = initializeApp(firebaseConfig);
const auth = getAuth(app);

// If your Cloud Functions are in a specific region (e.g., "asia-south1"),
// set it here, otherwise omit the region argument.
const functions = getFunctions(app /*, "asia-south1" */);

// ---------- Small DOM helpers ----------
const $  = (s, r=document) => r.querySelector(s);
const $$ = (s, r=document) => [...r.querySelectorAll(s)];
const toastEl   = $('#toast');
const roleModal = $('#roleModal');

function toast(msg){
  if (!toastEl) return;
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastEl._t);
  toastEl._t = setTimeout(()=> toastEl.classList.remove('show'), 2400);
}

// Optional: dark/light toggle (only if you have #darkToggle in HTML)
const root = document.documentElement;
const darkToggle = $('#darkToggle');
function setMode(light){ root.classList.toggle('light', light); darkToggle?.setAttribute('aria-pressed', String(light)); }
setMode(localStorage.getItem('ts-mode') === 'light');
darkToggle?.addEventListener('click', ()=>{
  const next = !root.classList.contains('light');
  setMode(next);
  localStorage.setItem('ts-mode', next ? 'light' : 'dark');
});

// ---------- Auth guard: Admin-only ----------
onAuthStateChanged(auth, async (user) => {
  if (!user) { window.location.href = '/admin/login.html'; return; }
  const token = await getIdTokenResult(user, true);
  if (token.claims.role !== 'admin') {
    await signOut(auth);
    alert('Admin access only.');
    window.location.href = '/admin/login.html';
  }
});

$('#signOutBtn')?.addEventListener('click', async () => {
  await signOut(auth);
  window.location.href = '/admin/login.html';
});

// ---------- Utilities you already had ----------
function button(label){ const b=document.createElement('button'); b.className='btn ghost'; b.textContent=label; return b; }
function escapeHtml(s){ return (s||'').replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c])); }

// ===============================
// Create User
// calls: adminCreateUser({email,password,displayName,role})
// ===============================
$('#createUserForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.currentTarget;
  const payload = {
    displayName: f.displayName.value.trim(),
    email:       f.email.value.trim(),
    password:    f.password.value.trim(),
    role:        f.role.value
  };
  $('#createStatus').textContent = 'Creating…';
  try {
    const callable = httpsCallable(functions, 'adminCreateUser');
    const { data } = await callable(payload);
    $('#createStatus').textContent = `✅ Created ${data.email} (${data.role})`;
    f.reset();
    await refreshUsers();
  } catch (err) {
    $('#createStatus').textContent = `❌ ${err.message || err.code || 'Failed'}`;
  }
});

// ===============================
// Users table: list/search/filter/paging
// calls: adminListUsers({ pageToken }) -> { users:[..], nextPageToken }
// ===============================
let pageToken = null;   // current page token (start)
let nextToken = null;   // next page token from server
let currUsers = [];     // cache of current page users

async function fetchUsers(token){
  const callable = httpsCallable(functions, 'adminListUsers');
  const { data } = await callable({ pageToken: token || null });
  nextToken = data?.nextPageToken || null;
  return data?.users || [];
}

function renderStats(list){
  $('#statTotal')?.textContent    = String(list.length);
  $('#statTeachers')?.textContent = String(list.filter(u => u.role === 'teacher').length);
  $('#statParents')?.textContent  = String(list.filter(u => u.role === 'parent').length);
}

function renderTable(list){
  const q  = ($('#searchInput')?.value || '').trim().toLowerCase();
  const rf = $('#roleFilter')?.value || '';
  const filtered = list.filter(u => {
    const hit = (u.email || '').toLowerCase().includes(q) ||
                (u.displayName || '').toLowerCase().includes(q);
    const roleOk = !rf || u.role === rf;
    return hit && roleOk;
  });

  renderStats(list);

  const tbody = $('#usersTbody');
  if (!tbody) return;
  tbody.innerHTML = '';
  if (!filtered.length){
    tbody.innerHTML = '<tr><td colspan="5" class="muted">No users</td></tr>';
    return;
  }

  for (const u of filtered){
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${escapeHtml(u.displayName || '')}</td>
      <td>${escapeHtml(u.email || '')}</td>
      <td><span class="pill">${escapeHtml(u.role || '-')}</span></td>
      <td>${u.disabled ? '<span class="muted">disabled</span>' : 'active'}</td>
      <td class="actions"></td>
    `;
    const actions = $('.actions', tr);

    const btnRole  = button('Role');
    btnRole.addEventListener('click', ()=> openRoleModal(u));
    actions.append(btnRole);

    const btnReset = button('Reset PW');
    btnReset.addEventListener('click', ()=> resetPassword(u));
    actions.append(btnReset);

    const btnToggle = button(u.disabled ? 'Enable' : 'Disable');
    btnToggle.addEventListener('click', ()=> toggleDisable(u));
    actions.append(btnToggle);

    tbody.appendChild(tr);
  }
}

$('#refreshBtn')?.addEventListener('click', refreshUsers);
$('#searchInput')?.addEventListener('input', ()=> renderTable(currUsers));
$('#roleFilter')?.addEventListener('change', ()=> renderTable(currUsers));

$('#prevPage')?.addEventListener('click', async ()=>{ /* Optional: implement back-paging */ });
$('#nextPage')?.addEventListener('click', async ()=>{
  if (!nextToken) return;
  pageToken = nextToken;
  currUsers = await fetchUsers(pageToken);
  renderTable(currUsers);
  updatePager();
});

function updatePager(){
  const prev = $('#prevPage');
  const next = $('#nextPage');
  const info = $('#pageInfo');
  if (prev) prev.disabled = true;              // not implementing back nav yet
  if (next) next.disabled = !nextToken;        // enable only if we have more
  if (info) info.textContent = nextToken ? 'More available' : 'End';
}

async function refreshUsers(){
  const tbody = $('#usersTbody');
  if (tbody) tbody.innerHTML = '<tr><td colspan="5" class="muted">Loading…</td></tr>';
  pageToken = null;
  currUsers = await fetchUsers(null);
  renderTable(currUsers);
  updatePager();
}

// ===============================
// Actions: set role / reset password / disable-enable
// calls: adminSetRole({ uid, role })
//        adminDisableUser({ uid, disabled })
// ===============================
function openRoleModal(user){
  $('#roleUserEmail')?.textContent = user.email || '';
  const sel = $('#roleSelect');
  if (sel) sel.value = user.role || 'parent';
  if (roleModal) roleModal._uid = user.uid;
  roleModal?.showModal();
}

$('#roleSave')?.addEventListener('click', async (e)=>{
  e.preventDefault();
  const uid  = roleModal?._uid;
  const role = $('#roleSelect')?.value;
  try{
    const callable = httpsCallable(functions, 'adminSetRole');
    await callable({ uid, role });
    toast('Role updated');
    roleModal?.close();
    await refreshUsers();
  }catch(err){
    toast(err?.message || 'Failed to update role');
  }
});

async function resetPassword(user){
  try{
    await sendPasswordResetEmail(auth, user.email);
    toast('Password reset email sent');
  }catch(err){
    toast(err?.message || 'Failed to send reset');
  }
}

async function toggleDisable(user){
  try{
    const callable = httpsCallable(functions, 'adminDisableUser');
    await callable({ uid: user.uid, disabled: !user.disabled });
    toast(user.disabled ? 'User enabled' : 'User disabled');
    await refreshUsers();
  }catch(err){
    toast(err?.message || 'Failed to toggle');
  }
}

// Kick things off
refreshUsers().catch(e=> console.error(e));
