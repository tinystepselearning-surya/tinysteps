// Tiny Steps — Teacher Front-End (v1)
// Path: public/roles/teacher/teacher.js

import {
  initializeApp, getApps
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-app.js";
import {
  getAuth, onAuthStateChanged, getIdTokenResult, signOut
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js";
import {
  initializeAppCheck, ReCaptchaV3Provider
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-app-check.js";
import {
  getFirestore, doc, getDoc, collection, getDocs, query, where,
  setDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-firestore.js";

// ---- Config (same project)
const firebaseConfig = {
  apiKey: "AIzaSyBxLOnu1Se8w8bDzh4LytpFN6JLUh1CCTs",
  authDomain: "tinystepselearning-surya.firebaseapp.com",
  projectId: "tinystepselearning-surya",
  storageBucket: "tinystepselearning-surya.appspot.com",
  messagingSenderId: "449171623883",
  appId: "1:449171623883:web:2876854df8ec3f78b3704e",
  measurementId: "G-4TPT04CQRL"
};

// ---- Initialize (safe if shared init also runs)
const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
try {
  initializeAppCheck(app, {
    provider: new ReCaptchaV3Provider("6LdTsPMrAAAAAP42m-LXFw80Jz4Ip8ut2Ta_TBwc"),
    isTokenAutoRefreshEnabled: true
  });
} catch (e) { /* ignore duplicate AppCheck init */ }

const auth = getAuth(app);
const db   = getFirestore(app);

// ---- DOM helpers
const $  = (s, r=document) => r.querySelector(s);
const setText = (el, v) => { if (el) el.textContent = String(v); };
const escapeHtml = (s) => String(s || '').replace(/[&<>"']/g, c => ({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":"&#39;"
}[c]));
const toast = (msg)=>{
  const t = $('#toast'); if (!t) return;
  setText(t, msg);
  t.classList.add('show');
  clearTimeout(t._t);
  t._t = setTimeout(()=> t.classList.remove('show'), 2200);
};

// ---- UI elements
$('#signOutBtn')?.addEventListener('click', async ()=>{
  await signOut(auth);
  window.location.href = '/admin/login.html';
});
setText($('#todayLabel'), new Date().toLocaleDateString());

// ---- State
let teacherUid = null;
let classes = [];        // class IDs assigned to teacher
let activeClass = null;
let roster = [];         // students for active class
let attendanceMap = {};  // { studentUid: true/false } for today
let searchTerm = "";

// ---- Utility: today key "YYYY-MM-DD"
const todayKey = new Date().toISOString().slice(0,10);

// ===============================
// Guard: teacher or admin
// ===============================
onAuthStateChanged(auth, async (user) => {
  if (!user) return window.location.replace('/admin/login.html');

  try {
    const token = await getIdTokenResult(user, /*force*/ true);
    const role = token.claims.role;
    if (role !== 'teacher' && role !== 'admin') {
      await signOut(auth);
      return window.location.replace('/');
    }

    teacherUid = user.uid;
    setText($('#welcome'), `Hello, ${user.email || 'Teacher'}!`);
    await loadTeacherClasses();
  } catch (e) {
    console.error('Guard failed:', e);
    await signOut(auth);
    window.location.replace('/admin/login.html');
  }
});

// ===============================
// Load classes assigned to teacher
// ===============================
async function loadTeacherClasses(){
  try {
    const snap = await getDoc(doc(db, 'users', teacherUid));
    const data = snap.exists() ? snap.data() : {};
    classes = Array.isArray(data.classes) ? data.classes : [];

    renderClassChips(classes);

    if (classes.length) {
      await selectClass(classes[0]);
    } else {
      $('#classesList') && ( $('#classesList').innerHTML = '<li class="muted">No classes assigned</li>' );
    }
  } catch (e) {
    console.error('loadTeacherClasses:', e);
    toast('Failed to load classes');
  }
}

function renderClassChips(ids){
  // Support your previous sidebar list if present
  const list = $('#classesList');
  if (list) {
    list.innerHTML = '';
    if (!ids.length) {
      list.innerHTML = '<li class="muted">No classes</li>';
    } else {
      ids.forEach(id=>{
        const li = document.createElement('li');
        const btn = document.createElement('button');
        btn.className = 'btn ghost';
        btn.textContent = id;
        btn.onclick = ()=> selectClass(id);
        li.appendChild(btn);
        list.appendChild(li);
      });
    }
  }

  // Support new chip container if present
  const chips = $('#classChips');
  if (chips) {
    chips.innerHTML = '';
    if (!ids.length) chips.innerHTML = '<div class="muted">No classes assigned yet.</div>';
    ids.forEach(id=>{
      const b = document.createElement('button');
      b.className = 'chip';
      b.textContent = id;
      b.setAttribute('role', 'tab');
      b.onclick = ()=> selectClass(id);
      chips.appendChild(b);
    });
  }
}

async function selectClass(classId){
  activeClass = classId;
  setText($('#activeClass'), `(${classId})`);
  await refreshRosterAndAttendance();
}

$('#refreshBtn')?.addEventListener('click', refreshRosterAndAttendance);

// ===============================
// Load roster + today’s attendance
// ===============================
async function refreshRosterAndAttendance(){
  await Promise.all([loadRoster(), loadAttendance()]);
  renderRoster();
  renderSummary();
}

async function loadRoster(){
  const tbody = $('#rosterTbody');
  if (tbody) tbody.innerHTML = '<tr><td colspan="5" class="muted">Loading…</td></tr>';

  if (!activeClass) return;

  try {
    const qs = await getDocs(collection(db, 'classes', activeClass, 'students'));
    roster = qs.docs.map(d => ({ uid: d.id, ...d.data() }));
  } catch (e) {
    console.error('loadRoster:', e);
    toast('Failed to load roster');
    roster = [];
  }
}

async function loadAttendance(){
  attendanceMap = {};
  if (!activeClass) return;

  try {
    const qref = query(
      collection(db, 'classes', activeClass, 'attendance'),
      where('date', '==', todayKey)
    );
    const qs = await getDocs(qref);
    qs.forEach(docSnap => {
      const a = docSnap.data();
      if (a && a.studentUid) {
        attendanceMap[a.studentUid] = !!a.present;
      }
    });
  } catch (e) {
    console.error('loadAttendance:', e);
    // keep attendanceMap empty; UI will show "Mark Present"
  }
}

// ===============================
// Render roster + actions
// ===============================
$('#searchInput')?.addEventListener('input', (e)=>{
  searchTerm = String(e.currentTarget.value || '').trim().toLowerCase();
  renderRoster();
});

function renderRoster(){
  const tbody = $('#rosterTbody'); if (!tbody) return;

  const list = roster.filter(s=>{
    if (!searchTerm) return true;
    const n = (s.displayName || '').toLowerCase();
    const u = (s.username || '').toLowerCase();
    return n.includes(searchTerm) || u.includes(searchTerm);
  });

  if (!list.length){
    tbody.innerHTML = '<tr><td colspan="5" class="muted">No students</td></tr>';
    setSummaryCounts(0, 0, 0);
    return;
  }

  tbody.innerHTML = '';
  for (const s of list){
    const present = !!attendanceMap[s.uid];
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${escapeHtml(s.displayName || '')}</td>
      <td>${escapeHtml(s.username || '')}</td>
      <td>${escapeHtml(s.dob || '')}</td>
      <td>${escapeHtml(s.parentPhone || s.parentEmail || '')}</td>
      <td class="attCell">
        <div class="btn-group">
          <button class="btn ${present ? '' : 'ghost'}" data-act="present" data-uid="${s.uid}">Present</button>
          <button class="btn ${!present ? '' : 'ghost'}" data-act="absent" data-uid="${s.uid}">Absent</button>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  }

  // Wire buttons
  tbody.querySelectorAll('button[data-act]').forEach(btn=>{
    btn.addEventListener('click', async (ev)=>{
      const b = ev.currentTarget;
      const uid = b.getAttribute('data-uid');
      const act = b.getAttribute('data-act'); // 'present' | 'absent'
      await markAttendance(uid, act === 'present');
      // update UI immediately
      attendanceMap[uid] = (act === 'present');
      renderRoster();
      renderSummary();
    });
  });

  // Update summary
  renderSummary();
}

// ===============================
// Attendance actions
// ===============================
async function markAttendance(studentUid, present){
  if (!activeClass) return;
  try{
    const id = `${todayKey}_${studentUid}`;
    await setDoc(doc(db, 'classes', activeClass, 'attendance', id), {
      date: todayKey,
      studentUid,
      classId: activeClass,
      present,
      markedBy: teacherUid,
      ts: serverTimestamp()
    }, { merge: true });
    toast(present ? 'Marked present' : 'Marked absent');
  } catch (e) {
    console.error('markAttendance:', e);
    toast('Failed to mark');
  }
}

// ===============================
// Summary
// ===============================
function renderSummary(){
  const total = roster.length;
  let present = 0;
  for (const s of roster) if (attendanceMap[s.uid]) present++;
  const absent = Math.max(0, total - present);
  setSummaryCounts(present, absent, total);
}

function setSummaryCounts(p, a, t){
  setText($('#statPresent'), p);
  setText($('#statAbsent'),  a);
  setText($('#statTotal'),   t);
}
