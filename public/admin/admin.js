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
const parentAddKidFn = httpsCallable(functions, 'parentAddKid');
const parentListKidsFn = httpsCallable(functions, 'parentListKids');

const COURSE_OPTIONS = [
  "Early Phonics",
  "Advanced Phonics",
  "Phonics Foundations",
  "Grammar Level 1",
  "Grammar Level 2",
  "Public Speaking Level 1",
  "Public Speaking Level 2",
];

// ---------- DOM helpers ----------
const $  = (s, r=document) => r.querySelector(s);
const $$ = (s, r=document) => [...r.querySelectorAll(s)];
const toastEl   = $('#toast');
const roleModal = $('#roleModal');
const editModal = $('#editModal');
const studentSection = $('#studentSection');
const addStudentBtn = $('#addStudentBtn');
const studentList = $('#studentList');
const studentCreateTemplate = $('#studentCreateTemplate');
const studentsModal = $('#studentsModal');
const studentsModalBody = $('#studentsModalBody');
const studentsStatusEl = $('#studentsStatus');
const studentsParentLabel = $('#studentsParentLabel');
const studentsAddBtn = $('#studentsAddBtn');
const studentModalTemplate = $('#studentModalTemplate');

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

function populateCourseGroup(container, type, selected){
  if (!container) return;
  container.innerHTML = '';
  const chosen = new Set(Array.isArray(selected) ? selected : []);
  COURSE_OPTIONS.forEach((course) => {
    const label = document.createElement('label');
    label.className = 'course-option';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = course;
    input.dataset.courseType = type;
    input.checked = chosen.has(course);
    const text = document.createElement('span');
    text.textContent = course;
    label.appendChild(input);
    label.appendChild(text);
    container.appendChild(label);
  });
}

function syncActiveCourses(wrapper){
  if (!wrapper) return;
  const enrolledInputs = wrapper.querySelectorAll('input[data-course-type="enrolled"]');
  const activeInputs = wrapper.querySelectorAll('input[data-course-type="active"]');
  const enrolledSet = new Set(
    Array.from(enrolledInputs)
      .filter((input) => input instanceof HTMLInputElement && input.checked)
      .map((input) => input.value)
  );
  Array.from(activeInputs).forEach((input) => {
    if (!(input instanceof HTMLInputElement)) return;
    const allowed = enrolledSet.has(input.value);
    if (!allowed) {
      input.checked = false;
    }
    input.disabled = !allowed;
    const label = input.closest('.course-option');
    if (label) {
      label.classList.toggle('disabled', input.disabled);
    }
  });
}

function setupCourseControls(wrapper){
  if (!wrapper) return;
  wrapper.addEventListener('change', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    if (target.dataset.courseType === 'enrolled') {
      syncActiveCourses(wrapper);
    } else if (target.dataset.courseType === 'active' && target.disabled) {
      target.checked = false;
    }
  });
  syncActiveCourses(wrapper);
}

function buildStudentEntry(template, initial){
  if (!template?.content) return null;
  const fragment = template.content.firstElementChild;
  if (!fragment) return null;
  const node = fragment.cloneNode(true);
  const nameInput = node.querySelector('[data-field="name"]');
  const dobInput = node.querySelector('[data-field="dob"]');
  const enrolledBox = node.querySelector('[data-course-list="enrolled"]');
  const activeBox = node.querySelector('[data-course-list="active"]');
  if (nameInput) {
    nameInput.value = normalizeField(initial?.displayName) || '';
  }
  if (dobInput && initial?.dob) {
    dobInput.value = initial.dob;
  }
  populateCourseGroup(enrolledBox, 'enrolled', initial?.enrolledCourses || []);
  populateCourseGroup(activeBox, 'active', initial?.activeCourses || []);
  setupCourseControls(node);
  return node;
}

function updateStudentIndices(container){
  if (!container) return;
  const entries = container.querySelectorAll('.student-entry');
  entries.forEach((entry, index) => {
    const label = entry.querySelector('.student-index');
    if (label) {
      label.textContent = `Student ${index + 1}`;
    }
  });
}

function collectStudentData(entry){
  if (!entry) throw new Error('Missing student entry.');
  const nameInput = entry.querySelector('[data-field="name"]');
  const dobInput = entry.querySelector('[data-field="dob"]');
  const name = normalizeField(nameInput?.value || '');
  if (!name) {
    nameInput?.focus();
    throw new Error('Student name is required.');
  }
  const dobRaw = dobInput?.value || '';
  const enrolled = Array.from(entry.querySelectorAll('input[data-course-type="enrolled"]:checked')).map(
    (input) => input.value
  );
  const active = Array.from(entry.querySelectorAll('input[data-course-type="active"]:checked')).map(
    (input) => input.value
  );
  return {
    displayName: name,
    dob: dobRaw || null,
    enrolledCourses: enrolled,
    activeCourses: active,
  };
}

function gatherStudentFormData(container){
  if (!container) return [];
  const entries = Array.from(container.querySelectorAll('.student-entry'));
  return entries.map((entry) => collectStudentData(entry));
}

function createStudentFormEntry(initial){
  const node = buildStudentEntry(studentCreateTemplate, initial || {});
  if (!node) return null;
  const removeBtn = node.querySelector('[data-action="remove"]');
  removeBtn?.addEventListener('click', () => {
    node.remove();
    updateStudentIndices(studentList);
  });
  return node;
}

function createModalStudentEntry(initial){
  const node = buildStudentEntry(studentModalTemplate, initial || {});
  if (!node) return null;
  if (initial?.kidId) {
    node.dataset.kidId = initial.kidId;
  } else {
    delete node.dataset.kidId;
  }
  const admissionEl = node.querySelector('[data-field="admission"]');
  if (admissionEl) {
    const admission = initial?.admissionNumber ? `Admission #${initial.admissionNumber}` : 'Admission #—';
    admissionEl.textContent = admission;
  }
  const saveBtn = node.querySelector('[data-action="save"]');
  saveBtn?.addEventListener('click', async () => {
    await saveModalStudent(node);
  });
  return node;
}

function appendModalStudent(initial){
  if (!studentsModalBody) return null;
  const entry = createModalStudentEntry(initial || {});
  if (!entry) return null;
  const emptyState = studentsModalBody.querySelector('[data-empty="true"]');
  emptyState?.remove();
  studentsModalBody.append(entry);
  updateStudentIndices(studentsModalBody);
  return entry;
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
const createUserForm = $('#createUserForm');
const createRoleField = createUserForm?.role || $('#createUserForm select[name="role"]');

function resetStudentSection(){
  if (!studentSection) return;
  const isParent = (createRoleField?.value || '').toLowerCase() === 'parent';
  studentSection.hidden = !isParent;
  if (!isParent && studentList) {
    studentList.innerHTML = '';
  }
  if (isParent && studentList && studentList.children.length === 0) {
    const entry = createStudentFormEntry();
    if (entry) {
      studentList.append(entry);
      updateStudentIndices(studentList);
    }
  } else if (isParent) {
    updateStudentIndices(studentList);
  }
}

createRoleField?.addEventListener('change', () => {
  resetStudentSection();
});

addStudentBtn?.addEventListener('click', () => {
  if (!studentList) return;
  const entry = createStudentFormEntry();
  if (entry) {
    studentList.append(entry);
    updateStudentIndices(studentList);
  }
});

resetStudentSection();

createUserForm?.addEventListener('submit', async (e) => {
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

  const isParent = (payload.role || '').toLowerCase() === 'parent';
  if (isParent && studentSection && !studentSection.hidden) {
    try {
      const students = gatherStudentFormData(studentList);
      if (students.length) {
        payload.students = students;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err || 'Invalid student data');
      setText($('#createStatus'), `❌ ${message}`);
      return;
    }
  }

  setText($('#createStatus'), 'Creating…');
  if (submitBtn) submitBtn.disabled = true;

  try {
    const callable = httpsCallable(functions, 'adminCreateUser');
    const { data } = await callable(payload);
    const niceName = fullName(data);
    const summary = niceName ? `${niceName} — ${data.email}` : data.email;
    setText($('#createStatus'), `✅ Created ${summary} (${data.role})`);
    f.reset();
    resetStudentSection();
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

    if (u.role === 'parent') {
      const btnStudents = button('Students');
      btnStudents.addEventListener('click', () => openStudentsModal(u));
      actions.append(btnStudents);
    }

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

async function loadStudentsForParent(parentUser){
  if (!parentUser?.uid) return;
  setText(studentsStatusEl, 'Loading…');
  try {
    const { data } = await parentListKidsFn({ parentUid: parentUser.uid });
    const kids = Array.isArray(data) ? data : [];
    renderStudentsModal(kids);
    if (!kids.length) {
      setText(studentsStatusEl, '');
    } else {
      setText(studentsStatusEl, '');
    }
  } catch (err) {
    const message = errMsg(err);
    setText(studentsStatusEl, `❌ ${message}`);
  }
}

function renderStudentsModal(kids){
  if (!studentsModalBody) return;
  studentsModalBody.innerHTML = '';
  if (!Array.isArray(kids) || !kids.length) {
    const empty = document.createElement('p');
    empty.className = 'muted';
    empty.dataset.empty = 'true';
    empty.textContent = 'No students yet. Use “Add student” to create one.';
    studentsModalBody.append(empty);
    return;
  }
  kids.forEach((kid) => {
    appendModalStudent({
      kidId: kid.kidId || kid.id,
      displayName: kid.displayName || '',
      dob: kid.dob || '',
      enrolledCourses: Array.isArray(kid.enrolledCourses) ? kid.enrolledCourses : [],
      activeCourses: Array.isArray(kid.activeCourses) ? kid.activeCourses : [],
      admissionNumber: kid.admissionNumber || null,
    });
  });
  updateStudentIndices(studentsModalBody);
}

async function saveModalStudent(entry){
  if (!studentsModal || !studentsModal._parent) return;
  let data;
  try {
    data = collectStudentData(entry);
  } catch (err) {
    toast(err instanceof Error ? err.message : String(err || 'Invalid student'));
    return;
  }
  const btn = entry.querySelector('[data-action="save"]');
  if (btn) btn.disabled = true;
  setText(studentsStatusEl, 'Saving…');
  try {
    const payload = {
      parentUid: studentsModal._parent.uid,
      kidId: entry.dataset.kidId || undefined,
      displayName: data.displayName,
      dob: data.dob,
      enrolledCourses: data.enrolledCourses,
      activeCourses: data.activeCourses,
    };
    await parentAddKidFn(payload);
    setText(studentsStatusEl, 'Saved');
    await loadStudentsForParent(studentsModal._parent);
    setTimeout(() => {
      if (studentsStatusEl?.textContent === 'Saved') {
        setText(studentsStatusEl, '');
      }
    }, 1500);
  } catch (err) {
    const message = errMsg(err);
    setText(studentsStatusEl, `❌ ${message}`);
    toast(message);
  } finally {
    if (btn) btn.disabled = false;
  }
}

function openStudentsModal(user){
  if (!studentsModal) return;
  studentsModal._parent = user;
  const label = fullName(user) || user.email || user.uid;
  setText(studentsParentLabel, label);
  if (studentsModalBody) {
    studentsModalBody.innerHTML = '';
  }
  setText(studentsStatusEl, '');
  studentsModal.showModal();
  void loadStudentsForParent(user);
}

studentsModal?.querySelector('[data-close-students]')?.addEventListener('click', () => {
  studentsModal.close();
});

studentsModal?.addEventListener('close', () => {
  if (studentsModalBody) {
    studentsModalBody.innerHTML = '';
  }
  setText(studentsStatusEl, '');
  if (studentsModal) {
    delete studentsModal._parent;
  }
});

studentsAddBtn?.addEventListener('click', () => {
  appendModalStudent({});
  setText(studentsStatusEl, '');
});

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
