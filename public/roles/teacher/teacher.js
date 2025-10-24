// Tiny Steps — Teacher Front-End (v2, UI-wired)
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
  setDoc, serverTimestamp, addDoc, orderBy, limit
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
const $$ = (s, r=document) => Array.from(r.querySelectorAll(s));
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
const setHidden = (el, hide=true) => {
  if (!el) return;
  el.hidden = hide;
  el.classList.toggle('show', !hide);
};

// ---- UI elements
$('#signOutBtn')?.addEventListener('click', async ()=>{
  await signOut(auth);
  window.location.href = '/admin/login.html';
});

// Set today labels (subbar + card clone)
const todayStr = new Date().toLocaleDateString();
setText($('#todayLabel'), todayStr);
setText($('#todayLabelClone'), todayStr);

// ---- State
let teacherUid = null;
let classes = [];        // class IDs assigned to teacher
let activeClass = null;
let roster = [];         // students for active class
let attendanceMap = {};  // { studentUid: true/false } for today
let searchTerm = "";
let sessions = [];             // [{ id:'S1', title:'Session 1', order:10 }, ...]
let activeSession = null;      // e.g., 'S1'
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
    setText($('#welcomeName'), user.displayName || user.email || 'Teacher');

    wireTabs();
    wireToolbar();
    wireModalAndDrawer();
    wireQuickActions();
    wireSearchHotkey();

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
      updateProgressBar(0);
    }
  } catch (e) {
    console.error('loadTeacherClasses:', e);
    toast('Failed to load classes');
  }
}

function renderClassChips(ids){
  // Support previous sidebar list if present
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

  // New chip container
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
  highlightActiveClassChip(classId);

  // Load sessions for the class, then pick first/default.
  await loadSessions();
  if (!activeSession) {
    // fallback default if no sessions configured in Firestore
    sessions = sessions.length ? sessions : [{ id:'S1', title:'Session 1' }];
    activeSession = sessions[0]?.id || 'S1';
    setText($('#activeClass'), `(${classId}${activeSession ? ' • ' + activeSession : ''})`);

  }
  renderSessionChips(sessions);

  await refreshRosterAndAttendance();     // now respects activeSession
  loadOverallProgress().catch(()=>{});
  hydrateKanban().catch(()=>{});
  hydrateProgressTable().catch(()=>{});
}

async function loadSessions(){
  sessions = [];
  try{
    const qs = await getDocs(collection(db, 'classes', activeClass, 'sessions'));
    sessions = qs.docs.map(d => ({ id: d.id, ...d.data() }))
                      .sort((a,b)=> (a.order||0) - (b.order||0));
  }catch(e){
    console.warn('loadSessions:', e);
  }
}

function renderSessionChips(items){
  const host = $('#sessionChips');        // OPTIONAL: add this div in HTML if you want visible chips
  if (!host) return;                      // silently skip if not present
  host.innerHTML = '';
  items.forEach(it=>{
    const b = document.createElement('button');
    b.className = 'chip';
    b.textContent = it.title || it.id;
    b.setAttribute('role','tab');
    if (it.id === activeSession) b.classList.add('active');
    b.onclick = async ()=>{
      activeSession = it.id;
      $$('#sessionChips .chip').forEach(c=>{
        c.classList.toggle('active', c === b);
        c.setAttribute('aria-selected', c === b ? 'true' : 'false');
      });
      setText($('#activeClass'), `(${activeClass}${activeSession ? ' • ' + activeSession : ''})`);

      await refreshRosterAndAttendance();
    };
    host.appendChild(b);
  });
}


function highlightActiveClassChip(classId){
  $$('#classChips .chip').forEach(c=>{
    c.classList.toggle('active', c.textContent === classId);
    c.setAttribute('aria-selected', c.textContent === classId ? 'true' : 'false');
  });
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
  if (!activeClass || !activeSession) return;

  try {
    const col = collection(
      db, 'classes', activeClass, 'attendance',
      todayKey, 'sessions', activeSession, 'entries'
    );
    const qs = await getDocs(col);
    qs.forEach(docSnap => {
      const a = docSnap.data();
      if (a && a.studentUid) attendanceMap[a.studentUid] = !!a.present;
    });
  } catch (e) {
    console.error('loadAttendance:', e);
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

    // Row with clickable name to open drawer
    tr.innerHTML = `
      <td><button class="btn ghost" data-open-drawer="${s.uid}" aria-label="Open ${escapeHtml(s.displayName||'Student')}">${escapeHtml(s.displayName || '')}</button></td>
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

  // Attendance buttons
  tbody.querySelectorAll('button[data-act]').forEach(btn=>{
    btn.addEventListener('click', async (ev)=>{
      const b = ev.currentTarget;
      const uid = b.getAttribute('data-uid');
      const act = b.getAttribute('data-act'); // 'present' | 'absent'
      await markAttendance(uid, act === 'present');
      attendanceMap[uid] = (act === 'present');
      renderRoster();
      renderSummary();
    });
  });

  // Drawer openers
  tbody.querySelectorAll('button[data-open-drawer]').forEach(btn=>{
    btn.addEventListener('click', async (ev)=>{
      const uid = ev.currentTarget.getAttribute('data-open-drawer');
      const student = roster.find(r=>r.uid === uid);
      if (student) {
        await openStudentDrawer(student);
      }
    });
  });

  // Update summary
  renderSummary();
}

// ===============================
// Attendance actions
// ===============================
async function markAttendance(studentUid, present){
  if (!activeClass || !activeSession) return;
  try{
    const ref = doc(
      db, 'classes', activeClass, 'attendance',
      todayKey, 'sessions', activeSession, 'entries', studentUid
    );
    await setDoc(ref, {
      date: todayKey,
      sessionId: activeSession,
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
  // KPI card
  setText($('#statPresent'), p);
  setText($('#statAbsent'),  a);
  setText($('#statTotal'),   t);
  // "Today's Summary" card (secondary IDs)
  setText($('#tPresent'), p);
  setText($('#tAbsent'),  a);
  setText($('#tTotal'),   t);
}

// ===============================
// Overall Progress Bar (avg mastery%)
// Reads /students/{id}/summary (phonics/grammar/speaking mastery %) and averages.
// Non-blocking; if not found, stays at 0.
// ===============================
async function loadOverallProgress(){
  if (!activeClass) { updateProgressBar(0); return; }
  try{
    // Reuse roster (already loaded)
    if (!roster.length) { updateProgressBar(0); return; }

    // Limit reads defensively to avoid quota spikes (e.g., first 25 students)
    const sample = roster.slice(0, 25);
    let sum = 0, count = 0;

    // For each student, try /students/{uid}/summary
    await Promise.all(sample.map(async s=>{
      try{
        const snap = await getDoc(doc(db, 'students', s.uid, 'summary', 'latest'));
        if (snap.exists()){
          const d = snap.data();
          // expect e.g., { phonicsPct: n, grammarPct: n, speakingPct: n }
          const vals = ['phonicsPct','grammarPct','speakingPct']
            .map(k => Number(d?.[k] ?? 0))
            .filter(n => Number.isFinite(n));
          if (vals.length){
            const avg = vals.reduce((a,b)=>a+b,0) / vals.length;
            sum += avg; count++;
          }
        }
      }catch{}
    }));

    const pct = count ? Math.round(sum / count) : 0;
    updateProgressBar(pct);
  }catch(e){
    console.warn('loadOverallProgress:', e);
    updateProgressBar(0);
  }
}

function updateProgressBar(pct){
  const bar = $('#overallProgressBar');
  if (!bar) return;
  const clamped = Math.max(0, Math.min(100, Number(pct)||0));
  bar.style.width = clamped + '%';
  bar.setAttribute('aria-valuenow', String(clamped));
}

// ===============================
// Tabs
// ===============================
function wireTabs(){
  const tabs = $$('.tabs .tab');
  const panes = {
    'tab-attendance': $('#pane-attendance'),
    'tab-curriculum': $('#pane-curriculum'),
    'tab-progress':   $('#pane-progress'),
    'tab-quick':      $('#pane-quick'),
  };

  function activate(id){
    tabs.forEach(t=>{
      const on = (t.id === id);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    Object.entries(panes).forEach(([tid, pane])=>{
      setHidden(pane, tid !== id);
    });
  }

  tabs.forEach(t => {
    t.addEventListener('click', ()=> activate(t.id));
  });

  // default
  activate('tab-attendance');
}

// ===============================
// Toolbar, Export & Add Note (modal)
// ===============================
function wireToolbar(){
  $('#btnExport')?.addEventListener('click', ()=>{
    if (!roster.length) return toast('No data to export');
   const rows = [
  ['Session','Date','Name','Username','DOB','Parent','Attendance']
];
roster.forEach(s=>{
  rows.push([
    activeSession || '',
    todayKey,
    s.displayName || '',
    s.username || '',
    s.dob || '',
    s.parentPhone || s.parentEmail || '',
    attendanceMap[s.uid] ? 'Present' : 'Absent'
  ]);
});
    const csv = rows.map(r => r.map(escapeCSV).join(',')).join('\n');
    downloadText(csv, `class_${activeClass || 'na'}_${todayKey}.csv`, 'text/csv');
  });

  $('#btnAddNote')?.addEventListener('click', ()=>{
    openNoteModal();
  });
}

function escapeCSV(v){
  v = String(v ?? '');
  return /[",\n]/.test(v) ? `"${v.replace(/"/g,'""')}"` : v;
}
function downloadText(text, filename, mime){
  const blob = new Blob([text], { type: mime || 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ===============================
// Modal (Add Note) & Drawer (Student)
// ===============================
function wireModalAndDrawer(){
  // Modal
  $('#modalNoteClose')?.addEventListener('click', closeNoteModal);
  $('#btnCancelNote')?.addEventListener('click', closeNoteModal);
  $('#btnSaveNote')?.addEventListener('click', saveNote);

  // Drawer
  $('#drawerClose')?.addEventListener('click', ()=> setHidden($('#studentDrawer'), true));
}

function openNoteModal(){
  setHidden($('#modalNote'), false);
  $('#noteText')?.focus();
}
function closeNoteModal(){
  setHidden($('#modalNote'), true);
}

async function saveNote(){
  const el = $('#noteText');
  const text = (el?.value || '').trim();
  if (!activeClass) { toast('Select a class first'); return; }
  if (!text) { toast('Type a note'); return; }
  try{
    await addDoc(collection(db, 'classes', activeClass, 'notes'), {
      text, createdBy: teacherUid, ts: serverTimestamp(), date: todayKey
    });
    el.value = '';
    closeNoteModal();
    toast('Note added');
  }catch(e){
    console.error('saveNote:', e);
    toast('Failed to add note');
  }
}

async function openStudentDrawer(student){
  setText($('#drawerName'), student.displayName || 'Student');
  setText($('#drawerClass'), `Class ${activeClass || '-'}`);
  const av = $('#drawerAvatar');
  if (av) av.textContent = (student.displayName || 'S').slice(0,1).toUpperCase();

  // Load recent progress (optional; non-blocking)
  const tbody = $('#drawerProgress');
  if (tbody) tbody.innerHTML = '<tr><td colspan="4" class="muted">Loading…</td></tr>';
  try{
    const qref = query(
      collection(db, 'students', student.uid, 'progress'),
      orderBy('updatedAt','desc'),
      limit(5)
    );
    const qs = await getDocs(qref);
    const rows = qs.docs.map(d=>d.data());
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="4" class="muted">No entries</td></tr>';
    } else {
      tbody.innerHTML = rows.map(r=>`
        <tr>
          <td>${escapeHtml(r.area || '')}</td>
          <td>${escapeHtml(r.topic || '')}</td>
          <td>${escapeHtml(r.mastery || '')}</td>
          <td>${escapeHtml(r.updatedAt?.toDate?.().toLocaleString?.() || '')}</td>
        </tr>
      `).join('');
    }
  }catch(e){
    console.warn('drawer progress:', e);
    if (tbody) tbody.innerHTML = '<tr><td colspan="4" class="muted">No entries</td></tr>';
  }

  setHidden($('#studentDrawer'), false);
}

// ===============================
// Quick Actions (pane-quick)
// ===============================
function wireQuickActions(){
  $('#btnMarkAllPresent')?.addEventListener('click', async ()=>{
    if (!activeClass || !roster.length) return;
    try{
      await Promise.all(roster.map(s=> markAttendance(s.uid, true)));
      roster.forEach(s=> attendanceMap[s.uid] = true);
      renderRoster(); renderSummary();
      toast('All marked present');
    }catch(e){
      toast('Failed to mark all');
    }
  });

  $('#btnClearAttendance')?.addEventListener('click', async ()=>{
    if (!activeClass || !roster.length) return;
    try{
      await Promise.all(roster.map(s=> markAttendance(s.uid, false)));
      roster.forEach(s=> attendanceMap[s.uid] = false);
      renderRoster(); renderSummary();
      toast('Attendance cleared');
    }catch(e){
      toast('Failed to clear');
    }
  });

  // Half-day button exists visually; data model doesn’t store half-day yet.
  $('#btnMarkAllHalf')?.addEventListener('click', ()=>{
    toast('Half-day not configured (model supports present/absent).');
  });
}

// ===============================
// Search hotkey: `/` focuses the search box
// ===============================
function wireSearchHotkey(){
  window.addEventListener('keydown', (e)=>{
    const target = e.target;
    const typingEl = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
    if (typingEl) return;
    if (e.key === '/') {
      e.preventDefault();
      $('#searchInput')?.focus();
    }
  });
}

// ===============================
// Curriculum Kanban (placeholder hydrate)
// Loads topics from /classes/{classId}/curriculum topics (if present).
// Expects docs: { title, stage: 'not_started'|'in_progress'|'completed' }
// ===============================
async function hydrateKanban(){
  const lists = {
    not_started: $('#list-not'),
    in_progress: $('#list-prog'),
    completed:   $('#list-done'),
  };
  Object.values(lists).forEach(l=>{ if (l) l.innerHTML = '<div class="muted">Loading…</div>'; });

  if (!activeClass) return;
  try{
    const qs = await getDocs(collection(db, 'classes', activeClass, 'curriculum'));
    const items = qs.docs.map(d=>({ id:d.id, ...d.data() }));
    Object.values(lists).forEach(l=> l && (l.innerHTML = ''));
    const counts = { not_started:0, in_progress:0, completed:0 };

    items.forEach(it=>{
      const stage = (it.stage || 'not_started');
      const host = lists[stage] || lists.not_started;
      const div = document.createElement('div');
      div.className = 'k-card';
      div.innerHTML = `
        <div style="font-weight:800">${escapeHtml(it.title || 'Topic')}</div>
        <div class="k-meta">
          <span class="badge info dot">${escapeHtml(it.area || 'Phonics')}</span>
          <span class="badge">${escapeHtml(it.subskill || '')}</span>
        </div>
      `;
      host?.appendChild(div);
      counts[stage] = (counts[stage]||0) + 1;
    });

    setText($('#count-not'),  counts.not_started || 0);
    setText($('#count-prog'), counts.in_progress || 0);
    setText($('#count-done'), counts.completed   || 0);
  }catch(e){
    console.warn('hydrateKanban:', e);
    Object.values(lists).forEach(l=> l && (l.innerHTML = '<div class="muted">No data</div>'));
  }
}

// ===============================
// Progress pane table hydrate (recent progress across class)
// ===============================
async function hydrateProgressTable(){
  const body = $('#progressTbody');
  if (!body) return;
  body.innerHTML = '<tr><td colspan="5" class="muted">Loading…</td></tr>';
  if (!activeClass || !roster.length) { body.innerHTML = '<tr><td colspan="5" class="muted">No updates yet.</td></tr>'; return; }

  try{
    // Collect last entry per student (cheap version)
    const rows = [];
    const sample = roster.slice(0, 25);
    for (const s of sample){
      try{
        const qref = query(
          collection(db, 'students', s.uid, 'progress'),
          orderBy('updatedAt','desc'),
          limit(1)
        );
        const qs = await getDocs(qref);
        qs.forEach(d=>{
          const r = d.data();
          rows.push({
            student: s.displayName || 'Student',
            area: r.area || '',
            topic: r.topic || '',
            mastery: r.mastery || '',
            when: r.updatedAt?.toDate?.().toLocaleString?.() || ''
          });
        });
      }catch{}
    }

    if (!rows.length){
      body.innerHTML = '<tr><td colspan="5" class="muted">No updates yet.</td></tr>';
      return;
    }

    body.innerHTML = rows.map(r=>`
      <tr>
        <td>${escapeHtml(r.student)}</td>
        <td>${escapeHtml(r.area)}</td>
        <td>${escapeHtml(r.topic)}</td>
        <td>${escapeHtml(r.mastery)}</td>
        <td>${escapeHtml(r.when)}</td>
      </tr>
    `).join('');
  }catch(e){
    console.warn('hydrateProgressTable:', e);
    body.innerHTML = '<tr><td colspan="5" class="muted">No updates yet.</td></tr>';
  }
}
