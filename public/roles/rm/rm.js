// Tiny Steps — RM Front-End (v1, Assignments + Monitor + Students + Communication)
// Path: public/roles/rm/rm.js

// ========== Firebase (Modular v11, CDN) ==========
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
  getFirestore, doc, getDoc, setDoc, updateDoc, serverTimestamp,
  collection, collectionGroup, getDocs, addDoc, query, where, orderBy, limit
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-firestore.js";

// ---- Config (same project; minimal fields required) ----
const firebaseConfig = {
  apiKey: "AIzaSyBxLOnu1Se8w8bDzh4LytpFN6JLUh1CCTs",
  authDomain: "tinystepselearning-surya.firebaseapp.com",
  projectId: "tinystepselearning-surya",
};

// ---- Bootstrap ----
let app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// Optional App Check (only if key configured in Console)
try {
  if (typeof initializeAppCheck === "function" && !window.FIREBASE_APPCHECK_DEBUG_TOKEN) {
    initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider("RECAPTCHA_V3_SITE_KEY_HERE"),
      isTokenAutoRefreshEnabled: true
    });
  }
} catch (e) {
  console.warn("AppCheck init skipped:", e?.message || e);
}

// ========== DOM Helpers ==========
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const formatDate = (d) => new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: undefined }).format(d);
const toYyyymmdd = (date = new Date()) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}${m}${d}`;
};
const ellipsize = (str, n = 42) => (str?.length > n ? str.slice(0, n - 1) + "…" : str || "");

// ========== Auth Guard (RM only) ==========
const signOutBtn = $("#signOutBtn");
signOutBtn?.addEventListener("click", () => signOut(auth));

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    location.href = "/"; // go home (public)
    return;
  }
  try {
    const token = await getIdTokenResult(user, true);
    const role = token.claims?.role;
    if (role !== "rm" && role !== "admin") { // allow admin to view too
      alert("Access denied. This page is for Relationship Managers.");
      await signOut(auth);
      location.href = "/";
      return;
    }
    // Ready: wire UI
    initUI(user, role);
  } catch (e) {
    console.error(e);
    alert("Authentication error. Please sign in again.");
    await signOut(auth);
    location.href = "/";
  }
});

// ========== State ==========
const state = {
  user: null,
  role: "rm",
  filters: {
    teachers: new Set(),
    status: "active",
    area: "all",
    from: null,
    to: null,
    search: ""
  },
  pagination: { assignmentsPage: 1, pageSize: 20, rows: [] },
  currentTicketId: null,
  currentStudentId: null,
};

// ========== UI Init ==========
function initUI(user, role) {
  state.user = user;
  state.role = role;

  // Tabs
  setupTabs();

  // Filters
  setupFilters();

  // Assignments
  wireAssignmentsSection();

  // Monitor
  wireMonitorSection();

  // Students
  wireStudentsSection();

  // Communication (Tickets)
  wireCommSection();

  // Global search
  $("#globalSearch")?.addEventListener("input", (e) => {
    state.filters.search = e.target.value.trim().toLowerCase();
    renderAssignmentsTable(); // quick filter on client list
    renderStudentsGrid();     // quick filter
  });

  // Initial loads
  Promise.all([
    loadTeachersForFilters(),
    loadAssignments(),
    loadTodayKpis(),
    loadStudentsSummaries(),
    loadTicketsInbox()
  ]).catch(console.error);
}

// ========== Tabs ==========
function setupTabs() {
  const tabs = $$(".tab");
  tabs.forEach(btn => {
    btn.addEventListener("click", () => {
      tabs.forEach(b => {
        b.classList.toggle("active", b === btn);
        const pid = b.getAttribute("aria-controls");
        const panel = document.getElementById(pid);
        if (panel) {
          const active = b.classList.contains("active");
          panel.toggleAttribute("hidden", !active);
        }
      });
    });
  });
}

// ========== Filters ==========
function setupFilters() {
  const filterTeacher = $("#filterTeacher");
  const filterStatus = $("#filterStatus");
  const filterArea = $("#filterArea");
  const filterFrom = $("#filterFrom");
  const filterTo = $("#filterTo");
  const clearBtn = $("#clearFiltersBtn");

  filterTeacher?.addEventListener("change", () => {
    state.filters.teachers = new Set(Array.from(filterTeacher.selectedOptions).map(o => o.value));
    renderAssignmentsTable();
    renderMonitorTeachers(); // filter list
  });
  filterStatus?.addEventListener("change", () => {
    state.filters.status = filterStatus.value;
    renderAssignmentsTable();
  });
  filterArea?.addEventListener("change", () => {
    state.filters.area = filterArea.value;
    renderStudentsGrid();
  });
  filterFrom?.addEventListener("change", () => {
    state.filters.from = filterFrom.value ? new Date(filterFrom.value) : null;
    renderAssignmentsTable();
  });
  filterTo?.addEventListener("change", () => {
    state.filters.to = filterTo.value ? new Date(filterTo.value) : null;
    renderAssignmentsTable();
  });
  clearBtn?.addEventListener("click", () => {
    state.filters = { teachers: new Set(), status: "active", area: "all", from: null, to: null, search: "" };
    if (filterTeacher) Array.from(filterTeacher.options).forEach(o => o.selected = false);
    if (filterStatus) filterStatus.value = "active";
    if (filterArea) filterArea.value = "all";
    if (filterFrom) filterFrom.value = "";
    if (filterTo) filterTo.value = "";
    const globalSearch = $("#globalSearch"); if (globalSearch) globalSearch.value = "";
    renderAssignmentsTable();
    renderStudentsGrid();
    renderMonitorTeachers();
  });
}

// Preload teacher list into filter select
async function loadTeachersForFilters() {
  const sel = $("#filterTeacher");
  if (!sel) return;
  sel.innerHTML = "";
  // Expect a /users collection with role == 'teacher'
  const qTeachers = query(collection(db, "users"), where("role", "==", "teacher"), orderBy("displayName"));
  const snap = await getDocs(qTeachers);
  snap.forEach(docu => {
    const d = docu.data();
    const option = document.createElement("option");
    option.value = docu.id;
    option.textContent = d.displayName || d.email || docu.id;
    sel.appendChild(option);
  });
}

// ========== Assignments Section ==========
const assignmentsTbody = $("#assignmentsTbody");
const assignPrev = $("#assignPrev");
const assignNext = $("#assignNext");
const assignPageInfo = $("#assignPageInfo");
const btnAssign = $("#btnAssign");
const assignModal = $("#assignModal");
const assignForm = $("#assignForm");
const assignClose = $("#assignClose");
const assignCancel = $("#assignCancel");

btnAssign?.addEventListener("click", openAssignModal);
assignClose?.addEventListener("click", () => assignModal?.close());
assignCancel?.addEventListener("click", () => assignModal?.close());
assignForm?.addEventListener("submit", saveAssignment);
assignPrev?.addEventListener("click", () => paginateAssignments(-1));
assignNext?.addEventListener("click", () => paginateAssignments(1));

async function loadAssignments() {
  // We keep single source of truth under /students/{id}/links/assignment
  // Pull via collectionGroup for all students this RM owns OR admin sees all
  let assignDocs = [];
  const isAdmin = state.role === "admin";
  const baseQ = isAdmin
    ? query(collectionGroup(db, "links"), where("__name__", ">=" , "")) // dummy to allow orderBy below if added
    : query(collectionGroup(db, "links"), where("rmId", "==", state.user.uid));

  // Firestore doesn't allow where on subfield easily here; we named the subcollection "links"
  // and document is "assignment". We'll filter client-side for doc.id === "assignment".
  const snap = await getDocs(baseQ);
  for (const docu of snap.docs) {
    if (docu.id !== "assignment") continue;
    const d = docu.data();
    // docu.ref.path: students/{sid}/links/assignment
    const sid = docu.ref.path.split("/")[1];
    assignDocs.push({ sid, ...d });
  }

  // decorate with display strings for parent/teacher
  state.pagination.rows = await Promise.all(assignDocs.map(async a => {
    const parent = a.parentUid ? await getDoc(doc(db, "users", a.parentUid)) : null;
    const teacher = a.teacherId ? await getDoc(doc(db, "users", a.teacherId)) : null;
    const student = await getDoc(doc(db, "students", a.sid));
    return {
      ...a,
      studentName: student.exists() ? (student.data().name || a.sid) : a.sid,
      parentName: parent?.exists() ? (parent.data().displayName || parent.data().email || a.parentUid) : (a.parentUid || "-"),
      teacherName: teacher?.exists() ? (teacher.data().displayName || teacher.data().email || a.teacherId) : (a.teacherId || "-"),
      updatedAt: a.updatedAt?.toDate ? a.updatedAt.toDate() : null,
    };
  }));

  state.pagination.assignmentsPage = 1;
  renderAssignmentsTable();
}

function renderAssignmentsTable() {
  const { rows, assignmentsPage, pageSize } = state.pagination;
  if (!assignmentsTbody) return;

  // Apply filters
  let filtered = rows.filter(r => {
    // status
    if (state.filters.status !== "all" && r.status !== state.filters.status) return false;
    // teacher
    if (state.filters.teachers.size && !state.filters.teachers.has(r.teacherId)) return false;
    // search
    const s = state.filters.search;
    if (s) {
      const blob = `${r.studentName} ${r.parentName} ${r.teacherName}`.toLowerCase();
      if (!blob.includes(s)) return false;
    }
    // date range (updatedAt)
    if (state.filters.from && r.updatedAt && r.updatedAt < state.filters.from) return false;
    if (state.filters.to && r.updatedAt && r.updatedAt > state.filters.to) return false;
    return true;
  });

  // Paginate
  const total = filtered.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(assignmentsPage, pages);
  const start = (page - 1) * pageSize;
  const slice = filtered.slice(start, start + pageSize);

  // Render
  assignmentsTbody.innerHTML = slice.map(r => `
    <tr>
      <td>${ellipsize(r.studentName, 28)}</td>
      <td>${ellipsize(r.parentName, 28)}</td>
      <td>${ellipsize(r.teacherName, 28)}</td>
      <td><span class="status ${r.status}">${r.status}</span></td>
      <td>${r.updatedAt ? formatDate(r.updatedAt) : "-"}</td>
      <td>
        <button class="btn tiny ghost" data-action="reassign" data-sid="${r.sid}">Reassign</button>
        <button class="btn tiny ghost" data-action="pause" data-sid="${r.sid}">Pause</button>
        <button class="btn tiny ghost" data-action="end" data-sid="${r.sid}">End</button>
      </td>
    </tr>
  `).join("") || `<tr><td colspan="6">No assignments found.</td></tr>`;

  // Footer buttons
  assignPrev.disabled = page <= 1;
  assignNext.disabled = page >= pages;
  assignPageInfo.textContent = `Page ${page} of ${pages}`;

  // Row actions
  assignmentsTbody.querySelectorAll("button[data-action]").forEach(btn => {
    btn.addEventListener("click", () => handleAssignmentAction(btn.dataset.action, btn.dataset.sid));
  });
}

function paginateAssignments(delta) {
  state.pagination.assignmentsPage = Math.max(1, state.pagination.assignmentsPage + delta);
  renderAssignmentsTable();
}

async function handleAssignmentAction(action, sid) {
  const path = `students/${sid}/links/assignment`;
  const ref = doc(db, path);
  const snap = await getDoc(ref);
  if (!snap.exists()) return alert("Assignment not found");

  if (action === "pause" || action === "end") {
    const status = action === "pause" ? "paused" : "ended";
    await updateDoc(ref, { status, updatedAt: serverTimestamp(), updatedBy: state.user.uid });
    await loadAssignments();
    return;
  }
  if (action === "reassign") {
    openAssignModal(sid, snap.data());
  }
}

async function openAssignModal(sid = null, data = null) {
  // populate selects: parents, students, teachers
  const pSel = $("#assignParent");
  const sSel = $("#assignStudent");
  const tSel = $("#assignTeacher");
  const statusSel = $("#assignStatus");
  if (!pSel || !sSel || !tSel) return;

  // parents
  pSel.innerHTML = "";
  const qParents = query(collection(db, "users"), where("role", "==", "parent"));
  const psnap = await getDocs(qParents);
  psnap.forEach(u => {
    const d = u.data();
    const opt = document.createElement("option");
    opt.value = u.id;
    opt.textContent = d.displayName || d.email || u.id;
    pSel.appendChild(opt);
  });

  // students
  sSel.innerHTML = "";
  // RM typically sees their portfolio; admin sees all
  const studentsSnap = await getDocs(collection(db, "students"));
  studentsSnap.forEach(s => {
    const d = s.data();
    const opt = document.createElement("option");
    opt.value = s.id;
    opt.textContent = d.name || s.id;
    sSel.appendChild(opt);
  });

  // teachers
  tSel.innerHTML = "";
  const tsnap = await getDocs(query(collection(db, "users"), where("role", "==", "teacher")));
  tsnap.forEach(t => {
    const d = t.data();
    const opt = document.createElement("option");
    opt.value = t.id;
    opt.textContent = d.displayName || d.email || t.id;
    tSel.appendChild(opt);
  });

  // If reassign mode, preselect
  if (sid && data) {
    sSel.value = sid;
    pSel.value = data.parentUid || "";
    tSel.value = data.teacherId || "";
    statusSel.value = data.status || "active";
    $("#assignTitle").textContent = "Reassign";
  } else {
    $("#assignTitle").textContent = "New Assignment";
  }

  assignModal?.showModal();
}

async function saveAssignment(e) {
  e.preventDefault();
  const parentUid = $("#assignParent").value;
  const sid = $("#assignStudent").value;
  const teacherId = $("#assignTeacher").value;
  const status = $("#assignStatus").value || "active";
  const rmId = state.user.uid;

  if (!parentUid || !sid || !teacherId) {
    alert("Please select Parent, Student, and Teacher.");
    return;
  }

  // 1) Core assignment (student)
  const assignRef = doc(db, `students/${sid}/links/assignment`);
  await setDoc(assignRef, {
    parentUid, teacherId, rmId, status,
    assignedAt: serverTimestamp(),
    assignedBy: state.user.uid,
    updatedAt: serverTimestamp(),
    updatedBy: state.user.uid,
  }, { merge: true });

  // 2) Mirrors (teacher, parent)
  await setDoc(doc(db, `teachers/${teacherId}/students/${sid}`), {
    linked: true, rmId, parentUid, status, updatedAt: serverTimestamp()
  }, { merge: true });

  await setDoc(doc(db, `parents/${parentUid}/children/${sid}`), {
    linked: true, teacherId, rmId, status, updatedAt: serverTimestamp()
  }, { merge: true });

  assignModal?.close();
  await loadAssignments();
  alert("Assignment saved.");
}

// ========== Daily Monitor ==========
const kpiClasses = $("#kpiClasses");
const kpiMinutes = $("#kpiMinutes");
const kpiActiveTeachers = $("#kpiActiveTeachers");
const refreshMonitor = $("#refreshMonitor");
const monitorTeachersTbody = $("#monitorTeachersTbody");
const monitorAlerts = $("#monitorAlerts");

refreshMonitor?.addEventListener("click", () => {
  loadTodayKpis().catch(console.error);
});

async function loadTodayKpis() {
  const todayKey = toYyyymmdd(new Date());
  let classes = 0, minutes = 0, active = 0;
  monitorTeachersTbody.innerHTML = `<tr><td colspan="5">Loading…</td></tr>`;

  // Teachers list (same as filters)
  const tsnap = await getDocs(query(collection(db, "users"), where("role", "==", "teacher")));
  const rows = [];
  for (const tdoc of tsnap.docs) {
    const t = tdoc.data();
    // sessions doc for today
    const sess = await getDoc(doc(db, `teachers/${tdoc.id}/sessions/${todayKey}`));
    if (sess.exists()) {
      const d = sess.data();
      const count = d.classesCount || 0;
      const mins = d.minutesTaught || 0;
      const students = Array.isArray(d.students) ? d.students : [];
      if (count > 0) active += 1;
      classes += count;
      minutes += mins;

      rows.push({
        teacherId: tdoc.id,
        teacherName: t.displayName || t.email || tdoc.id,
        classes: count,
        minutes: mins,
        students
      });
    } else {
      rows.push({
        teacherId: tdoc.id,
        teacherName: t.displayName || t.email || tdoc.id,
        classes: 0, minutes: 0, students: []
      });
    }
  }

  // Save & render
  kpiClasses.textContent = String(classes);
  kpiMinutes.textContent = String(minutes);
  kpiActiveTeachers.textContent = String(active);
  renderMonitorTeachers(rows);
  await loadMonitorAlerts(rows);
}

function renderMonitorTeachers(rows = null) {
  if (!monitorTeachersTbody) return;
  let list = rows || []; // when filtering after initial render

  // Filter by teacher multi-select
  const teacherFilter = state.filters.teachers;
  if (teacherFilter.size) {
    list = list.filter(r => teacherFilter.has(r.teacherId));
  }

  monitorTeachersTbody.innerHTML = list.map(r => `
    <tr>
      <td>${ellipsize(r.teacherName, 28)}</td>
      <td>${r.classes}</td>
      <td>${r.minutes}</td>
      <td>
        <div class="chips">
          ${r.students.map(sid => `<span class="chip">${ellipsize(sid, 16)}</span>`).join("")}
        </div>
      </td>
      <td><button class="btn tiny ghost" data-open-students="${r.teacherId}">View</button></td>
    </tr>
  `).join("") || `<tr><td colspan="5">No teacher data for today.</td></tr>`;

  // Hook "View" buttons → open Students tab filtered by teacher
  monitorTeachersTbody.querySelectorAll("button[data-open-students]").forEach(btn => {
    btn.addEventListener("click", () => {
      const tid = btn.dataset.openStudents;
      // switch to Students tab
      $("#tab-students")?.click();
      // set teacher filter
      const filterTeacher = $("#filterTeacher");
      if (filterTeacher) {
        Array.from(filterTeacher.options).forEach(o => o.selected = (o.value === tid));
        state.filters.teachers = new Set([tid]);
      }
      renderStudentsGrid();
    });
  });
}

async function loadMonitorAlerts(rows) {
  // Simple alert rule examples:
  // - Teachers with 0 classes today
  // - Students with no attendance in last 3 days (basic heuristic)
  monitorAlerts.innerHTML = "";

  const zeroTeachers = rows.filter(r => r.classes === 0);
  zeroTeachers.forEach(r => {
    const li = document.createElement("li");
    li.innerHTML = `<span>${ellipsize(r.teacherName)} hasn't marked any class today.</span>`;
    monitorAlerts.appendChild(li);
  });

  // NOTE: Full "no attendance for 3 days" requires per-student scan, which is heavy on client.
  // Prefer a Cloud Function to generate an alerts collection. Here we skip to avoid quota.
}

// ========== Students Section ==========
const studentsGrid = $("#studentsGrid");
const studentSearch = $("#studentSearch");
const studentDrawer = $("#studentDrawer");
const studentDrawerMask = $("#studentDrawerMask");
const studentDrawerTitle = $("#studentDrawerTitle");
const sdTabs = {
  progress: $("#sd-tab-progress"),
  curriculum: $("#sd-tab-curriculum"),
  attendance: $("#sd-tab-attendance"),
};
const sdPanels = {
  progress: $("#sd-progress"),
  curriculum: $("#sd-curriculum"),
  attendance: $("#sd-attendance"),
};
const sdProgressList = $("#sdProgressList");
const sdCurriculumList = $("#sdCurriculumList");
const sdAttendanceTbody = $("#sdAttendanceTbody");

studentSearch?.addEventListener("input", () => renderStudentsGrid());

$("#closeStudentDrawer")?.addEventListener("click", closeStudentDrawer);
studentDrawerMask?.addEventListener("click", closeStudentDrawer);

Object.entries(sdTabs).forEach(([key, btn]) => {
  btn?.addEventListener("click", () => {
    Object.values(sdTabs).forEach(b => b.classList.toggle("active", b === btn));
    Object.entries(sdPanels).forEach(([k, p]) => p.toggleAttribute("hidden", k !== key));
  });
});

async function loadStudentsSummaries() {
  // For RM: fetch all students assigned to me
  let studentIds = new Set();

  if (state.role === "admin") {
    const all = await getDocs(collection(db, "students"));
    all.forEach(d => studentIds.add(d.id));
  } else {
    // Find via assignment subdoc
    const assignCg = await getDocs(collectionGroup(db, "links"));
    assignCg.forEach(d => {
      if (d.id === "assignment" && d.data().rmId === state.user.uid) {
        const sid = d.ref.path.split("/")[1];
        studentIds.add(sid);
      }
    });
  }

  // Build summaries { sid, name, parentName, teacherName, mastery }
  const rows = [];
  for (const sid of studentIds) {
    const sDoc = await getDoc(doc(db, "students", sid));
    const s = sDoc.data() || {};
    const assign = await getDoc(doc(db, `students/${sid}/links/assignment`));
    const a = assign.data() || {};
    const parent = a.parentUid ? await getDoc(doc(db, "users", a.parentUid)) : null;
    const teacher = a.teacherId ? await getDoc(doc(db, "users", a.teacherId)) : null;
    const summary = await getDoc(doc(db, `students/${sid}/summary`));
    const sum = summary.data() || {};
    rows.push({
      sid,
      name: s.name || sid,
      parentName: parent?.exists() ? (parent.data().displayName || parent.data().email) : "-",
      teacherName: teacher?.exists() ? (teacher.data().displayName || teacher.data().email) : "-",
      mastery: {
        phonics: sum.phonics?.masteryPct ?? 0,
        grammar: sum.grammar?.masteryPct ?? 0,
        speaking: sum.speaking?.masteryPct ?? 0,
      }
    });
  }

  state.students = rows;
  renderStudentsGrid();
}

function renderStudentsGrid() {
  if (!studentsGrid) return;
  const q = (studentSearch?.value || "").toLowerCase();
  const teacherFilter = state.filters.teachers;

  let rows = (state.students || []).filter(r => {
    if (q && !`${r.name} ${r.parentName} ${r.teacherName}`.toLowerCase().includes(q)) return false;
    if (teacherFilter?.size && !teacherFilter.has(getTeacherIdFromName(r.teacherName))) return false;
    return true;
  });

  studentsGrid.innerHTML = rows.map(r => `
    <article class="card student-card" data-student-id="${r.sid}">
      <header class="student-head">
        <div class="avatar" aria-hidden="true">👦</div>
        <div>
          <h3 class="student-name">${ellipsize(r.name, 26)}</h3>
          <div class="muted student-meta">${ellipsize(r.parentName, 32)} · ${ellipsize(r.teacherName, 32)}</div>
        </div>
        <button class="btn ghost open-details" data-sid="${r.sid}">Open</button>
      </header>
      <div class="student-metrics">
        ${metricRow("Phonics", r.mastery.phonics)}
        ${metricRow("Grammar", r.mastery.grammar)}
        ${metricRow("Speaking", r.mastery.speaking)}
      </div>
      <footer class="student-foot">
        <button class="btn tiny view-progress" data-sid="${r.sid}">View Progress</button>
        <button class="btn tiny ghost view-curriculum" data-sid="${r.sid}">View Curriculum</button>
        <button class="btn tiny ghost view-attendance" data-sid="${r.sid}">Attendance</button>
      </footer>
    </article>
  `).join("") || `<div class="muted">No students.</div>`;

  // listeners
  studentsGrid.querySelectorAll(".open-details").forEach(b => b.addEventListener("click", () => openStudentDrawer(b.dataset.sid)));
  studentsGrid.querySelectorAll(".view-progress").forEach(b => b.addEventListener("click", async () => {
    await openStudentDrawer(b.dataset.sid);
    sdTabs.progress?.click();
  }));
  studentsGrid.querySelectorAll(".view-curriculum").forEach(b => b.addEventListener("click", async () => {
    await openStudentDrawer(b.dataset.sid);
    sdTabs.curriculum?.click();
  }));
  studentsGrid.querySelectorAll(".view-attendance").forEach(b => b.addEventListener("click", async () => {
    await openStudentDrawer(b.dataset.sid);
    sdTabs.attendance?.click();
  }));
}

function metricRow(label, pct) {
  const p = Number(pct || 0);
  return `
    <div class="metric">
      <div class="metric-label">${label}</div>
      <div class="metric-bar"><span style="width:${Math.max(0, Math.min(100, p))}%"></span></div>
      <div class="metric-value">${Math.round(p)}%</div>
    </div>
  `;
}
function getTeacherIdFromName(_name) { return null; } // client-only; we skip mapping back

async function openStudentDrawer(sid) {
  state.currentStudentId = sid;
  // Title
  const sDoc = await getDoc(doc(db, "students", sid));
  const s = sDoc.data() || {};
  studentDrawerTitle.textContent = s.name || sid;

  // Summary
  const summary = await getDoc(doc(db, `students/${sid}/summary`));
  const sum = summary.data() || {};
  $("#studentDetailSummary").innerHTML = `
    <div class="grid-2">
      <div class="card">
        <div class="card-title">Mastery</div>
        <div class="student-metrics">
          ${metricRow("Phonics", sum.phonics?.masteryPct ?? 0)}
          ${metricRow("Grammar", sum.grammar?.masteryPct ?? 0)}
          ${metricRow("Speaking", sum.speaking?.masteryPct ?? 0)}
        </div>
      </div>
      <div class="card">
        <div class="card-title">Recent</div>
        <div class="muted">Updated: ${sum.lastUpdated?.toDate ? formatDate(sum.lastUpdated.toDate()) : "-"}</div>
      </div>
    </div>
  `;

  // Progress (topic list)
  sdProgressList.innerHTML = "Loading…";
  const progSnap = await getDocs(collection(db, `students/${sid}/progress`));
  const prog = progSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  sdProgressList.innerHTML = prog.map(p => `
    <div class="progress-item">
      <div>
        <div><strong>${ellipsize(p.topic || p.id, 40)}</strong></div>
        <div class="muted">${ellipsize(p.area || "-", 64)} · Mastery: ${p.mastery || "-"}</div>
        ${p.teacherRemark ? `<div>${ellipsize(p.teacherRemark, 140)}</div>` : ""}
      </div>
      <div class="muted">${p.updatedAt?.toDate ? formatDate(p.updatedAt.toDate()) : ""}</div>
    </div>
  `).join("") || `<div class="muted">No progress yet.</div>`;

  // Curriculum
  sdCurriculumList.innerHTML = "Loading…";
  const curSnap = await getDocs(collection(db, `students/${sid}/curriculum`));
  const cur = curSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  sdCurriculumList.innerHTML = cur.map(c => `
    <div class="curriculum-item">
      <div>
        <div><strong>${ellipsize(c.topic || c.id, 40)}</strong></div>
        <div class="muted">Status: ${c.status || "-"}</div>
        ${c.teacherNote ? `<div>${ellipsize(c.teacherNote, 160)}</div>` : ""}
      </div>
      <div class="muted">${c.updatedAt?.toDate ? formatDate(c.updatedAt.toDate()) : ""}</div>
    </div>
  `).join("") || `<div class="muted">No curriculum entries.</div>`;

  // Attendance
  sdAttendanceTbody.innerHTML = "";
  // For demo: load last 30 entries (client-side, if > use server function or index)
  const today = new Date();
  for (let i = 0; i < 30; i++) {
    const dt = new Date(today); dt.setDate(today.getDate() - i);
    const key = toYyyymmdd(dt);
    const row = await getDoc(doc(db, `students/${sid}/attendance/${key}`));
    if (row.exists()) {
      const d = row.data();
      const marker = d.markedBy ? await getDoc(doc(db, "users", d.markedBy)) : null;
      const name = marker?.exists() ? (marker.data().displayName || marker.data().email || d.markedBy) : d.markedBy || "-";
      sdAttendanceTbody.insertAdjacentHTML("beforeend", `
        <tr>
          <td>${formatDate(dt)}</td>
          <td>${d.type || "class"}</td>
          <td>${d.durationMin || "-"}</td>
          <td>${ellipsize(name, 28)}</td>
        </tr>
      `);
    }
  }

  studentDrawer.setAttribute("aria-hidden", "false");
}
function closeStudentDrawer() {
  state.currentStudentId = null;
  studentDrawer.setAttribute("aria-hidden", "true");
}

// ========== Communication (Tickets) ==========
const ticketsList = $("#ticketsList");
const ticketThread = $("#ticketThread");
const ticketComposer = $("#ticketComposer");
const ticketMsg = $("#ticketMsg");
const ticketStatusFilter = $("#ticketStatusFilter");
const btnNewTicket = $("#btnNewTicket");
const btnAttach = $("#btnAttach");
const ticketFile = $("#ticketFile");

ticketStatusFilter?.addEventListener("change", () => loadTicketsInbox());
btnNewTicket?.addEventListener("click", newTicketPrompt);
btnAttach?.addEventListener("click", () => ticketFile?.click());

ticketComposer?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.currentTicketId) return;
  const text = (ticketMsg.value || "").trim();
  if (!text) return;
  // Attachments upload is out-of-scope here (needs Storage); we only store placeholders.
  const msg = {
    senderRole: "rm",
    senderUid: state.user.uid,
    text,
    createdAt: serverTimestamp()
  };
  await addDoc(collection(db, `tickets/${state.currentTicketId}/messages`), msg);
  ticketMsg.value = "";
  await openTicket(state.currentTicketId); // refresh
});

async function loadTicketsInbox() {
  const filter = ticketStatusFilter?.value || "open";
  ticketsList.innerHTML = `<li>Loading…</li>`;

  let qTickets;
  if (state.role === "admin") {
    qTickets = query(collection(db, "tickets"), orderBy("updatedAt", "desc"), limit(50));
  } else {
    qTickets = query(collection(db, "tickets"), where("rmId", "==", state.user.uid), orderBy("updatedAt", "desc"), limit(50));
  }
  const snap = await getDocs(qTickets);
  const list = [];
  snap.forEach(d => {
    const t = d.data();
    if (filter !== "all" && t.status !== filter) return;
    list.push({ id: d.id, ...t });
  });

  ticketsList.innerHTML = list.map(t => `
    <li data-ticket-id="${t.id}">
      <div><strong>${ellipsize(t.subject || "(no subject)", 52)}</strong></div>
      <div class="meta">
        <span class="badge ${badgeClass(t.status)}">${t.status}</span>
        <span class="badge ${t.priority === "high" ? "high" : ""}">${t.priority || "normal"}</span>
        <span>${t.studentId || "-"}</span>
        <span>${t.updatedAt?.toDate ? formatDate(t.updatedAt.toDate()) : ""}</span>
      </div>
    </li>
  `).join("") || `<li>No tickets.</li>`;

  $$("#ticketsList li").forEach(li => {
    li.addEventListener("click", async () => {
      $$("#ticketsList li").forEach(x => x.classList.remove("active"));
      li.classList.add("active");
      await openTicket(li.dataset.ticketId);
    });
  });

  // Reset thread if none selected
  if (!state.currentTicketId && list.length) {
    const first = ticketsList.querySelector("li[data-ticket-id]");
    first?.click();
  } else if (!list.length) {
    ticketThread.innerHTML = `<div class="muted">No tickets.</div>`;
    ticketComposer.hidden = true;
  }
}

function badgeClass(status) {
  if (status === "open") return "open";
  if (status?.startsWith("pending")) return "pending";
  if (status === "resolved" || status === "closed") return "closed";
  return "";
}

async function openTicket(ticketId) {
  state.currentTicketId = ticketId;
  ticketComposer.hidden = false;
  // Load ticket header
  const tdoc = await getDoc(doc(db, "tickets", ticketId));
  const t = tdoc.data() || {};
  // Load messages
  const msnap = await getDocs(query(collection(db, `tickets/${ticketId}/messages`), orderBy("createdAt", "asc")));
  const msgs = msnap.docs.map(d => ({ id: d.id, ...d.data() }));

  ticketThread.innerHTML = `
    <div class="muted" style="margin-bottom:6px">
      Subject: <strong>${ellipsize(t.subject || "(no subject)", 80)}</strong> ·
      Student: ${t.studentId || "-"} ·
      Parent: ${t.parentUid || "-"} ·
      Teacher: ${t.teacherId || "-"}
    </div>
    ${msgs.map(m => renderMsg(m)).join("")}
  `;
  ticketThread.scrollTop = ticketThread.scrollHeight;
}

function renderMsg(m) {
  const role = m.senderRole || "rm";
  const you = m.senderUid === state.user.uid ? " you" : "";
  return `
    <div class="msg ${role}${you}">
      <div class="who">${role}${you ? " (you)" : ""}</div>
      <div>${(m.text || "").replace(/</g,"&lt;").replace(/>/g,"&gt;")}</div>
      <div class="muted" style="font-size:11px">${m.createdAt?.toDate ? formatDate(m.createdAt.toDate()) : ""}</div>
    </div>
  `;
}

async function newTicketPrompt() {
  const subject = prompt("Ticket subject?");
  if (!subject) return;
  const studentId = prompt("Student ID?");
  if (!studentId) return;

  // Fetch assignment to auto-link parent/teacher
  const assign = await getDoc(doc(db, `students/${studentId}/links/assignment`));
  const a = assign.data() || {};
  const data = {
    subject,
    studentId,
    parentUid: a.parentUid || null,
    teacherId: a.teacherId || null,
    rmId: state.user.uid,
    status: "open",
    priority: "normal",
    createdAt: serverTimestamp(),
    createdBy: state.user.uid,
    updatedAt: serverTimestamp()
  };
  const tdoc = await addDoc(collection(db, "tickets"), data);
  await loadTicketsInbox();
  await openTicket(tdoc.id);
}

// ========== Utility: Wire Assign Modal selects ==========
function wireAssignmentsSection() {
  // CSV import (optional; parses lines: parentUid,studentId,teacherId,status)
  const csvUpload = $("#csvUpload");
  csvUpload?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    let ok = 0, fail = 0;
    for (const line of lines) {
      const [parentUid, studentId, teacherId, status = "active"] = line.split(",").map(s => s.trim());
      if (!parentUid || !studentId || !teacherId) { fail++; continue; }
      try {
        await setDoc(doc(db, `students/${studentId}/links/assignment`), {
          parentUid, teacherId, rmId: state.user.uid, status,
          assignedAt: serverTimestamp(), assignedBy: state.user.uid, updatedAt: serverTimestamp(), updatedBy: state.user.uid
        }, { merge: true });
        await setDoc(doc(db, `teachers/${teacherId}/students/${studentId}`), {
          linked: true, rmId: state.user.uid, parentUid, status, updatedAt: serverTimestamp()
        }, { merge: true });
        await setDoc(doc(db, `parents/${parentUid}/children/${studentId}`), {
          linked: true, teacherId, rmId: state.user.uid, status, updatedAt: serverTimestamp()
        }, { merge: true });
        ok++;
      } catch (e) { console.error(e); fail++; }
    }
    alert(`Import done. OK: ${ok}, Failed: ${fail}`);
    await loadAssignments();
  });
}

// ========== Utility: Monitor wiring ==========
function wireMonitorSection() {
  // Nothing extra — already wired refresh button
}

// ========== Utility: Students wiring ==========
function wireStudentsSection() {
  // Nothing extra — search input & buttons are wired on render
}
