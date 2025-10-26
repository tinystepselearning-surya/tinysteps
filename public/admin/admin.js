// ===============================
// Tiny Steps — Admin Front-End
// ===============================
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-app.js";
import {
  getAuth, onAuthStateChanged, getIdTokenResult,
  signOut as fbSignOut, sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-functions.js";
import {
  initializeAppCheck,
  ReCaptchaV3Provider
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-app-check.js";

// --- Firebase config (yours) ---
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
const RECAPTCHA_SITE_KEY = "6LdTsPMrAAAAAP42m-LXFw80Jz4Ip8ut2Ta_TBwc";

try {
  initializeAppCheck(app, {
    provider: new ReCaptchaV3Provider(RECAPTCHA_SITE_KEY),
    isTokenAutoRefreshEnabled: true
  });
  console.log("App Check initialized (reCAPTCHA v3)");
} catch (e) {
  console.warn("App Check init failed:", e);
}

const auth = getAuth(app);
const functions = getFunctions(app, "asia-south1");
const listUsersFn = httpsCallable(functions, 'adminListUsers');

// ---------- DOM helpers ----------
const $  = (s, r=document) => r.querySelector(s);
const $$ = (s, r=document) => [...r.querySelectorAll(s)];
const toastEl   = $('#toast');
const roleModal = $('#roleModal');
const editModal = $('#editModal');

function setText(el, v){ if (el) el.textContent = String(v); }

function toast(msg){
  if (!toastEl) return;
  setText(toastEl, msg);
  toastEl.classList.add('show');
  clearTimeout(toastEl._t);
  toastEl._t = setTimeout(()=> toastEl.classList.remove('show'), 2400);
}

function button(label){
  const b=document.createElement('button');
  b.className='btn ghost';
  b.textContent=label;
  return b;
}
function escapeHtml(s){
  return (s || '').replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}
function errMsg(err){
  return err?.message || err?.code || err?.details || "Failed";
}

function normalizeField(value){
  return typeof value === 'string' ? value.trim() : '';
}

function fullName(user){
  if (!user) return '';
  const parts = [user.firstName, user.middleName, user.lastName]
    .map(normalizeField)
    .filter(Boolean);
  return parts.join(' ') || normalizeField(user.displayName) || '';
}

// Optional: light mode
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

// ---------- Auth guard: Admin-only ----------
onAuthStateChanged(auth, async (user) => {
  if (!user) { window.location.href = '/admin/login.html'; return; }
  try {
    // Force refresh to pull latest custom claims after role changes
    const token = await getIdTokenResult(user, /*forceRefresh=*/true);
    if (token.claims.role !== 'admin') {
      await fbSignOut(auth);
      alert('Admin access only.');
      window.location.href = '/';
      return;
    }
    await refreshUsers();
  } catch (e) {
    console.error(e);
    await fbSignOut(auth);
    window.location.href = '/admin/login.html';
  }
});

// Sign out + global fallback
async function doSignOut(){
  try { await fbSignOut(auth); } finally { window.location.href = '/admin/login.html'; }
}
$('#signOutBtn')?.addEventListener('click', doSignOut);
window.tsSignOut = doSignOut; // fallback

// ===============================
// Create User
// ===============================
$('#createUserForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.currentTarget;
  const submitBtn = f.querySelector('button[type="submit"]');

  const firstName  = normalizeField(f.firstName?.value || '');
  const middleName = normalizeField(f.middleName?.value || '');
  const lastName   = normalizeField(f.lastName?.value || '');
  const displayName = [firstName, middleName, lastName].filter(Boolean).join(' ');

  const payload = {
    displayName: displayName || null,
    firstName:   firstName  || null,
    middleName:  middleName || null,
    lastName:    lastName   || null,
    email:       (f.email?.value || '').trim(),
    password:    (f.password?.value || '').trim(),
    role:        (f.role?.value || 'parent'),
    phone:       (f.phone?.value || '').trim(),
    dob:         f.dob?.value || '',
    username:    (f.username?.value || '').trim()   // ✅ keep comma above (after dob)
  };

  setText($('#createStatus'), 'Creating…');
  if (submitBtn) submitBtn.disabled = true;

  try {
    const callable = httpsCallable(functions, 'adminCreateUser');
    const { data } = await callable(payload);
    const niceName = fullName(data);
    const summary = niceName ? `${niceName} — ${data.email}` : data.email;
    setText($('#createStatus'), `✅ Created ${summary} (${data.role})`);
    f.reset();
    await refreshUsers();
  } catch (err) {
    const msg = errMsg(err);
    setText($('#createStatus'), `❌ ${msg}`);
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
});

// ===============================
// Users table
// ===============================
const PAGE_SIZE = 50;
let currentPageToken = undefined;
let nextPageToken = undefined;
let currUsers = [];

async function fetchUsers(token){
  const payload = { pageSize: PAGE_SIZE };
  if (typeof token === 'string') {
    const trimmed = token.trim();
    if (trimmed) {
      payload.pageToken = trimmed;
    }
  }
  const { data } = await listUsersFn(payload);
  const nextToken =
    typeof data?.nextPageToken === 'string' && data.nextPageToken.trim() !== ''
      ? data.nextPageToken.trim()
      : undefined;
  nextPageToken = nextToken;
  return Array.isArray(data?.users) ? data.users : [];
}

function renderStats(list){
  setText($('#statTotal'),    list.length);
  setText($('#statTeachers'), list.filter(u => u.role === 'teacher').length);
  setText($('#statParents'),  list.filter(u => u.role === 'parent').length);
  setText($('#statRms'),       list.filter(u => u.role === 'rm').length);
}

function renderTable(list){
  const q  = ($('#searchInput')?.value || '').trim().toLowerCase();
  const rf = $('#roleFilter')?.value || '';
  const filtered = list.filter(u => {
    const emailHit = (u.email || '').toLowerCase().includes(q);
    const displayHit = (u.displayName || '').toLowerCase().includes(q);
    const usernameSource = u.username || u.usernameLower || '';
    const usernameHit = usernameSource.toLowerCase().includes(q);
    const firstHit = (u.firstName || '').toLowerCase().includes(q);
    const middleHit = (u.middleName || '').toLowerCase().includes(q);
    const lastHit = (u.lastName || '').toLowerCase().includes(q);
    const combinedHit = fullName(u).toLowerCase().includes(q);
    const hit = emailHit || displayHit || usernameHit || firstHit || middleHit || lastHit || combinedHit;

    const roleOk = !rf || u.role === rf;
    return hit && roleOk;
  });

  renderStats(list);

  const tbody = $('#usersTbody');
  if (!tbody) return;
  tbody.innerHTML = '';
  if (!filtered.length){
    tbody.innerHTML = '<tr><td colspan="8" class="muted">No users</td></tr>';
    return;
  }

  for (const u of filtered){
    const tr = document.createElement('tr');
    const nameText = fullName(u) || '—';
    const usernameValue = u.username || u.usernameLower || '';
    const usernameText = usernameValue || '—';
    tr.innerHTML = `
  <td>${escapeHtml(nameText)}</td>
  <td>${escapeHtml(u.email || '')}</td>
  <td>${escapeHtml(usernameText)}</td> <!-- NEW -->
  <td><span class="pill ${u.role ? u.role : ''}">${escapeHtml(u.role || '-')}</span></td>
  <td>${escapeHtml(u.phone || '')}</td>
  <td>${escapeHtml(u.dob || '')}</td>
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
    btnToggle.addEventListener('click', (ev)=> toggleDisable(u, ev.currentTarget));
    actions.append(btnToggle);

    const btnEdit = button('Edit');
    btnEdit.addEventListener('click', ()=> openEditModal(u));
    actions.append(btnEdit);

    tbody.appendChild(tr);
  }
}

$('#refreshBtn')?.addEventListener('click', refreshUsers);
$('#searchInput')?.addEventListener('input', ()=> renderTable(currUsers));
$('#roleFilter')?.addEventListener('change', ()=> renderTable(currUsers));

$('#prevPage')?.addEventListener('click', async ()=>{ /* optional back-paging later */ });
$('#nextPage')?.addEventListener('click', async ()=>{
  if (!nextPageToken) return;
  currentPageToken = nextPageToken;
  currUsers = await fetchUsers(currentPageToken);
  renderTable(currUsers);
  updatePager();
});

function updatePager(){
  const prev = $('#prevPage');
  const next = $('#nextPage');
  const info = $('#pageInfo');
  if (prev) prev.disabled = true; // no back yet
  if (next) next.disabled = !nextPageToken;
  if (info) setText(info, nextPageToken ? 'More available' : 'End');
}

async function refreshUsers(){
  const tbody = $('#usersTbody');
  if (tbody) tbody.innerHTML = '<tr><td colspan="8" class="muted">Loading…</td></tr>';
  try {
    currentPageToken = undefined;
    currUsers = await fetchUsers();
    renderTable(currUsers);
    updatePager();
  } catch (err) {
    const msg = errMsg(err);
    if (tbody) tbody.innerHTML = `<tr><td colspan="8" class="muted">❌ ${escapeHtml(msg)}</td></tr>`;
  }
}

// ===============================
// Actions
// ===============================
function openRoleModal(user){
  setText($('#roleUserEmail'), user.email || '');
  const sel = $('#roleSelect');
  if (sel) sel.value = user.role || 'parent';
  const firstEl = $('#roleFirstName');
  const middleEl = $('#roleMiddleName');
  const lastEl = $('#roleLastName');
  if (firstEl) firstEl.value = normalizeField(user.firstName) || '';
  if (middleEl) middleEl.value = normalizeField(user.middleName) || '';
  if (lastEl) lastEl.value = normalizeField(user.lastName) || '';
  if (roleModal) {
    roleModal._uid = user.uid; // attach target uid
    roleModal._user = user;
  }
  roleModal?.showModal();
}

$('#roleSave')?.addEventListener('click', async (e)=>{
  e.preventDefault();
  const uid  = roleModal ? roleModal._uid : null;
  const role = $('#roleSelect')?.value;
  const btn  = e.currentTarget;
  if (!uid) return;
  const firstName = normalizeField($('#roleFirstName')?.value || '');
  const middleName = normalizeField($('#roleMiddleName')?.value || '');
  const lastName = normalizeField($('#roleLastName')?.value || '');
  if (!firstName || !lastName) {
    toast('First and last name are required.');
    return;
  }
  try{
    btn && (btn.disabled = true);
    const callable = httpsCallable(functions, 'adminSetRole');
    await callable({
      uid,
      role,
      firstName,
      middleName: middleName || null,
      lastName
    });
    toast('Role updated');
    roleModal?.close();
    await refreshUsers();
  }catch(err){
    toast(errMsg(err));
  } finally {
    btn && (btn.disabled = false);
  }
});

async function resetPassword(user){
  try{
    if (!user?.email) throw new Error("No email on this account.");
    await sendPasswordResetEmail(auth, user.email);
    toast('Password reset email sent');
  }catch(err){
    toast(errMsg(err));
  }
}

async function toggleDisable(user, btnEl){
  try{
    if (btnEl) btnEl.disabled = true;
    const callable = httpsCallable(functions, 'adminDisableUser');
    await callable({ uid: user.uid, disabled: !user.disabled });
    toast(user.disabled ? 'User enabled' : 'User disabled');
    await refreshUsers();
  }catch(err){
    toast(errMsg(err));
  } finally {
    if (btnEl) btnEl.disabled = false;
  }
}

// ----- Edit profile (displayName, phone, dob) -----
function openEditModal(u){
  $('#editUserEmail') && ($('#editUserEmail').textContent = u.email || '');
  $('#editFirstName')  && ($('#editFirstName').value  = normalizeField(u.firstName) || '');
  $('#editMiddleName') && ($('#editMiddleName').value = normalizeField(u.middleName) || '');
  $('#editLastName')   && ($('#editLastName').value   = normalizeField(u.lastName) || '');
  $('#editPhone') && ($('#editPhone').value = u.phone || '');
  $('#editDob')   && ($('#editDob').value   = u.dob || '');
  if (editModal) {
    editModal._uid = u.uid;
    editModal._user = u;
  }
  editModal?.showModal();
}

$('#editSave')?.addEventListener('click', async (e)=>{
  e.preventDefault();
  const uid  = editModal ? editModal._uid : null;
  const btn  = e.currentTarget;
  if (!uid) return;
  const firstName  = normalizeField($('#editFirstName')?.value || '');
  const middleName = normalizeField($('#editMiddleName')?.value || '');
  const lastName   = normalizeField($('#editLastName')?.value || '');
  if (!firstName || !lastName) {
    toast('First and last name are required.');
    return;
  }
  const displayName = [firstName, middleName, lastName].filter(Boolean).join(' ');
  const phone       = ($('#editPhone')?.value || '').trim();
  const dob         = $('#editDob')?.value || '';
  try{
    btn && (btn.disabled = true);
    const callable = httpsCallable(functions, 'adminUpdateProfile');
    await callable({
      uid,
      displayName: displayName || null,
      firstName: firstName || null,
      middleName: middleName || null,
      lastName: lastName || null,
      phone,
      dob
    });
    toast('Profile updated');
    editModal?.close();
    await refreshUsers();
  }catch(err){
    toast(errMsg(err));
  } finally {
    btn && (btn.disabled = false);
  }
});
