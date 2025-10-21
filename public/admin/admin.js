// ===============================
// Tiny Steps — Admin Front-End
// ===============================
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  getIdTokenResult,
  signOut as fbSignOut,
  sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-functions.js";

const firebaseConfig = {
  apiKey: "AIzaSyBxLOnu1Se8w8bDzh4LytpFN6JLUh1CCTs",
  authDomain: "tinystepselearning-surya.firebaseapp.com",
  projectId: "tinystepselearning-surya",
  storageBucket: "tinystepselearning-surya.appspot.com",
  messagingSenderId: "449171623883",
  appId: "1:449171623883:web:2876854df8ec3f78b3704e",
  measurementId: "G-4TPT04CQRL"
};

const app  = initializeApp(firebaseConfig);
const auth = getAuth(app);
const functions = getFunctions(app, "asia-south1");

// ---------- DOM helpers ----------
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

// Light mode toggle
const root = document.documentElement;
const darkToggle = $('#darkToggle');
function setMode(light){ 
  root.classList.toggle('light', light); 
  if (darkToggle) darkToggle.setAttribute('aria-pressed', String(light)); 
}
setMode(localStorage.getItem('ts-mode') === 'light');
darkToggle?.addEventListener('click', ()=>{
  const next = !root.classList.contains('light');
  setMode(next);
  localStorage.setItem('ts-mode', next ? 'light' : 'dark');
});

// ---------- Auth guard ----------
onAuthStateChanged(auth, async (user) => {
  if (!user) { window.location.href = '/admin/login.html'; return; }
  try {
    const token = await getIdTokenResult(user, true);
    if (token.claims.role !== 'admin') {
      await fbSignOut(auth);
      alert('Admin access only.');
      window.location.href = '/admin/login.html';
      return;
    }
    // Only load data after we know user is admin
    await refreshUsers();
  } catch (e) {
    console.error(e);
    toast('Auth error');
  }
});

// Sign out button + global fallback
async function doSignOut(){
  try {
    await fbSignOut(auth);
  } finally {
    window.location.href = '/admin/login.html';
  }
}
$('#signOutBtn')?.addEventListener('click', doSignOut);
// Fallback if event listener didn't bind (e.g., partial load)
window.tsSignOut = doSignOut;

// ---------- Utilities ----------
function button(label){ const b=document.createElement('button'); b.className='btn ghost'; b.textContent=label; return b; }
function escapeHtml(s){ return (s||'').replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;","&gt;":"&gt;","\"":"&quot;","'":"&#39;"}[c])); }

// ===============================
// Create User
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
// Users table
// ===============================
let pageToken = null;
let nextToken = null;
let currUsers = [];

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
      <td><span class="pill ${u.role ? u.role : ''}">${escapeHtml(u.role || '-')}</span></td>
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

$('#prevPage')?.addEventListener('click', async ()=>{ /* not implemented */ });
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
  if (prev) prev.disabled = true;
  if (next) next.disabled = !nextToken;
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
// Actions: role / reset / toggle
// ===============================
function openRoleModal(user){
  $('#roleUserEmail')?.textContent = user.email || '';
  const sel = $('#roleSelect');
  if (sel) sel.value = user.role || 'parent';
  if (roleModal) roleModal._uid = user.uid;   // no optional chaining on assignment
  roleModal?.showModal();
}

$('#roleSave')?.addEventListener('click', async (e)=>{
  e.preventDefault();
  const uid  = roleModal ? roleModal._uid : null;
  const role = $('#roleSelect')?.value;
  if (!uid) return;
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
