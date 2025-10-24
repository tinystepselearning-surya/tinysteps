// Tiny Steps — Teacher Front-End (v5) for index.html (2025-10-25)
// Path: /roles/teacher/teacher.js
// Compatible with Firebase v11 CDN modules + your HTML structure.

import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-app.js";
import { getAuth, onAuthStateChanged, getIdTokenResult, signOut } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js";
import { initializeAppCheck, ReCaptchaV3Provider } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-app-check.js";
import {
  getFirestore, collection, query, where, getDocs, doc, getDoc, setDoc,
  serverTimestamp, orderBy, limit, addDoc
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-firestore.js";

/* ========= Firebase bootstrap ========= */
const firebaseConfig = {
  apiKey: "AIzaSyBxLOnu1Se8w8bDzh4LytpFN6JLUh1CCTs",
  authDomain: "tinystepselearning-surya.firebaseapp.com",
  projectId: "tinystepselearning-surya",
  storageBucket: "tinystepselearning-surya.appspot.com",
  messagingSenderId: "846077016782",
  appId: "1:846077016782:web:placeholderappid"
};
const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
try {
  initializeAppCheck(app, {
    provider: new ReCaptchaV3Provider("6LdTsPMrAAAAAP42m-LXFw80Jz4Ip8ut2Ta_TBwc"),
    isTokenAutoRefreshEnabled: true,
  });
} catch (_) {}

const auth = getAuth(app);
const db = getFirestore(app);

/* ========= Utilities ========= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const todayYMD = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
};
const humanDate = (d = new Date()) =>
  d.toLocaleString(undefined, { weekday: "long", month: "short", day: "numeric" });

function toast(msg) {
  const t = $("#toast");
  if (!t) return alert(msg);
  t.textContent = msg;
  t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), 1800);
}

function csvEscape(v) {
  if (v == null) return "";
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/* ========= State ========= */
const S = {
  user: null,
  claims: {},
  isAdmin: false,
  isTeacher: false,

  students: [],           // [{id, name, username, className, grade, parentName, parentEmail, dob, teacherId}]
  classes: [],            // unique className/grade buckets
  activeClass: null,

  sessions: ["3:00–3:35", "4:00–4:40", "5:00–5:35", "6:15–7:00", "7:00–7:35", "8:00–8:35"],
  activeSession: null,

  // Attendance cache for today: { [studentId]: "present"|"absent"|undefined }
  attendanceToday: {},

  lastSelectedStudentId: null,
};

/* ========= Wire page scaffolding ========= */
function initStaticUI() {
  $("#todayLabel").textContent = humanDate();
  $("#todayLabelClone").textContent = humanDate();

  // Tabs
  const tabs = $$(".tabs .tab");
  tabs.forEach((btn) => {
    btn.addEventListener("click", () => {
      tabs.forEach(b => b.setAttribute("aria-selected", String(b === btn)));
      const target = btn.id.replace("tab-", "pane-");
      $$(".wrap > section[role='tabpanel']").forEach(p => p.hidden = (p.id !== target));
    });
  });

  // Search ("/" focus)
  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && document.activeElement?.tagName !== "INPUT" && document.activeElement?.tagName !== "TEXTAREA") {
      e.preventDefault();
      $("#searchInput")?.focus();
    }
  });

  // Toolbar actions
  $("#btnExport")?.addEventListener("click", exportCSV);
  $("#btnAddNote")?.addEventListener("click", () => showModal("#modalNote", true));
  $("#modalNoteClose")?.addEventListener("click", () => showModal("#modalNote", false));
  $("#btnCancelNote")?.addEventListener("click", () => showModal("#modalNote", false));
  $("#btnSaveNote")?.addEventListener("click", saveTeacherNote);

  // Drawer
  $("#drawerClose")?.addEventListener("click", () => showDrawer(false));

  // Refresh summary/progress
  $("#refreshBtn")?.addEventListener("click", refreshTodaySummary);
  $("#btnRefreshProgress")?.addEventListener("click", loadRecentProgress);

  // Quick actions
  $("#btnMarkAllPresent")?.addEventListener("click", markAllPresent);
  $("#btnClearAttendance")?.addEventListener("click", clearAttendanceMarks);

  // Student View
  $("#btnSaveStuTopic")?.addEventListener("click", saveStudentViewTopic);
  $("#btnSaveStudentAll")?.addEventListener("click", saveStudentViewAll);
  $("#btnRefreshStudent")?.addEventListener("click", refreshStudentView);
  $("#datePicker")?.addEventListener("change", refreshStudentView);
  $$("#pane-student [data-delta-stu]").forEach(b => {
    b.addEventListener("click", () => {
      const step = Number(b.dataset.deltaStu || "0");
      const slider = $("#masteryDeltaStu");
      slider.value = Math.max(0, Math.min(25, Number(slider.value || 0) + step));
    });
  });

  // Sign out
  $("#signOutBtn")?.addEventListener("click", () => signOut(auth));
}

function showModal(sel, on) {
  const m = $(sel);
  if (!m) return;
  m.hidden = !on;
  if (on) $("#noteText")?.focus();
}

function showDrawer(on, student = null) {
  const d = $("#studentDrawer");
  if (!d) return;
  d.hidden = !on;
  if (on && student) {
    $("#drawerName").textContent = student.name || "Student";
    $("#drawerAvatar").textContent = (student.name || "S").slice(0, 1).toUpperCase();
    $("#drawerClass").textContent = student.className || student.grade || "Class —";
    loadStudentDrawerData(student.id);
  }
}

/* ========= Auth gate ========= */
onAuthStateChanged(auth, async (user) => {
  if (!user) {
    location.href = "/auth.html?next=/roles/teacher/index.html";
    return;
  }
  S.user = user;
  const token = await getIdTokenResult(user, true);
  S.claims = token.claims || {};
  S.isAdmin = S.claims.role === "admin";
  S.isTeacher = S.isAdmin || S.claims.role === "teacher";
  if (!S.isTeacher) {
    location.href = "/403.html";
    return;
  }

  $("#welcomeName").textContent = user.displayName || user.email || "Teacher";
  $("#welcome").textContent = `Signed in as ${user.email || "user"} • ${S.isAdmin ? "Admin" : "Teacher"}`;

  initStaticUI();
  await loadStudents();
  buildClassChips();
  buildSessionChips();

  // Default select first class + first session if available
  if (S.classes.length) selectClass(S.classes[0]);
  if (S.sessions.length) selectSession(S.sessions[0]);

  wireSearch();
  refreshTodaySummary();
  loadRecentProgress();
});

/* ========= Data: Students & Attendance ========= */
async function loadStudents() {
  // Teachers: students where teacherId == uid; Admin: recent slice
  let qRef;
  if (S.isAdmin) {
    qRef = query(collection(db, "students"), orderBy("createdAt", "desc"), limit(100));
  } else {
    qRef = query(collection(db, "students"), where("teacherId", "==", S.user.uid));
  }
  const snap = await getDocs(qRef);
  S.students = snap.docs.map(d => ({ id: d.id, ...d.data() }));

  // Preload today's attendance
  await Promise.all(S.students.map(async (st) => {
    const aRef = doc(db, "students", st.id, "attendance", todayYMD());
    const a = await getDoc(aRef);
    if (a.exists()) S.attendanceToday[st.id] = a.data().status;
  }));

  // Populate Student View dropdown
  const sel = $("#studentSelect");
  if (sel) {
    sel.innerHTML = `<option value="">Select a student…</option>` +
      S.students.map(s => `<option value="${s.id}">${csvEscape(s.name || s.username || s.id)}</option>`).join("");
    sel.addEventListener("change", () => {
      S.lastSelectedStudentId = sel.value || null;
      refreshStudentView();
    });
  }
}

function buildClassChips() {
  const set = new Set();
  S.students.forEach(s => set.add(s.className || s.grade || "Unassigned"));
  S.classes = Array.from(set);
  const parent = $("#classChips");
  parent.innerHTML = S.classes.length
    ? ""
    : `<div class="muted">No classes assigned yet.</div>`;
  S.classes.forEach(c => {
    const b = document.createElement("button");
    b.className = "chip";
    b.role = "tab";
    b.textContent = c;
    b.addEventListener("click", () => selectClass(c));
    parent.appendChild(b);
  });
}

function buildSessionChips() {
  const parent1 = $("#sessionChips");
  const parent2 = $("#sessionChipsStu");
  [parent1, parent2].forEach((parent, idx) => {
    if (!parent) return;
    parent.innerHTML = "";
    S.sessions.forEach(s => {
      const b = document.createElement("button");
      b.className = "chip";
      b.role = "tab";
      b.textContent = s;
      b.addEventListener("click", () => {
        if (idx === 0) selectSession(s);
        else selectSession(s, true);
      });
      parent.appendChild(b);
    });
  });
}

function selectClass(cls) {
  S.activeClass = cls;
  $("#activeClass").textContent = `• ${cls}`;
  // Visual select
  $$("#classChips .chip").forEach(b => b.classList.toggle("active", b.textContent === cls));
  renderRoster();
  refreshKPIs();
}

function selectSession(s, isStudentView = false) {
  S.activeSession = s;
  const parent = isStudentView ? "#sessionChipsStu" : "#sessionChips";
  $$(parent + " .chip").forEach(b => b.classList.toggle("active", b.textContent === s));
  if (!isStudentView) renderRoster();
}

/* ========= Roster table ========= */
function renderRoster() {
  const tb = $("#rosterTbody");
  if (!tb) return;

  const rows = S.students
    .filter(s => (s.className || s.grade || "Unassigned") === S.activeClass)
    .map(s => {
      const status = S.attendanceToday[s.id];
      const presentOn = status === "present" ? "active" : "";
      const absentOn = status === "absent" ? "active" : "";
      return `
        <tr data-id="${s.id}">
          <td>
            <button class="link" data-open-drawer="${s.id}">${csvEscape(s.name || "Student")}</button>
          </td>
          <td>${csvEscape(s.username || "—")}</td>
          <td>${csvEscape(s.dob || "—")}</td>
          <td>${csvEscape(s.parentName || s.parentEmail || "—")}</td>
          <td>
            <div class="btn-group">
              <button class="btn ${presentOn}" data-attend="present">Present</button>
              <button class="btn ghost ${absentOn}" data-attend="absent">Absent</button>
            </div>
          </td>
        </tr>
      `;
    });

  tb.innerHTML = rows.length ? rows.join("") : `<tr><td colspan="5" class="muted">No students in this class.</td></tr>`;

  // Wire row actions
  $$("#rosterTbody [data-attend]").forEach(btn => {
    btn.addEventListener("click", async (e) => {
      const tr = e.currentTarget.closest("tr");
      const sid = tr.dataset.id;
      await markAttendance(sid, e.currentTarget.dataset.attend);
      // Toggle UI state
      tr.querySelectorAll("[data-attend]").forEach(b => b.classList.remove("active"));
      e.currentTarget.classList.add("active");
      refreshKPIs();
      refreshTodaySummary();
    });
  });

  $$("#rosterTbody [data-open-drawer]").forEach(a => {
    a.addEventListener("click", () => {
      const sid = a.dataset.openDrawer;
      const st = S.students.find(x => x.id === sid);
      if (st) {
        S.lastSelectedStudentId = sid;
        $("#studentSelect").value = sid;
        showDrawer(true, st);
      }
    });
  });
}

async function markAttendance(studentId, status) {
  const ymd = todayYMD();
  const ref = doc(db, "students", studentId, "attendance", ymd);
  await setDoc(ref, {
    status, markedBy: S.user.uid, markedAt: serverTimestamp(),
  }, { merge: true });
  S.attendanceToday[studentId] = status;
  toast(`Marked ${status}`);
}

function markAllPresent() {
  const ids = S.students.filter(s => (s.className || s.grade || "Unassigned") === S.activeClass).map(s => s.id);
  Promise.all(ids.map(id => markAttendance(id, "present"))).then(() => {
    renderRoster();
    refreshKPIs();
    refreshTodaySummary();
  });
}

function clearAttendanceMarks() {
  const ids = S.students.filter(s => (s.className || s.grade || "Unassigned") === S.activeClass).map(s => s.id);
  ids.forEach(id => delete S.attendanceToday[id]);
  renderRoster();
  refreshKPIs();
  refreshTodaySummary();
}

/* ========= KPIs & Today summary ========= */
function refreshKPIs() {
  const ids = S.students.filter(s => (s.className || s.grade || "Unassigned") === S.activeClass).map(s => s.id);
  let present = 0, absent = 0, total = ids.length;
  ids.forEach(id => {
    if (S.attendanceToday[id] === "present") present++;
    else if (S.attendanceToday[id] === "absent") absent++;
  });
  $("#statPresent").textContent = present;
  $("#statAbsent").textContent = absent;
  $("#statTotal").textContent = total;

  const pct = total ? Math.round((present / total) * 100) : 0;
  const bar = $("#overallProgressBar");
  bar.style.width = `${pct}%`;
  bar.setAttribute("aria-valuenow", String(pct));
}

function refreshTodaySummary() {
  // For now, mirror KPIs as "today" since both are for the same class + date
  $("#tPresent").textContent = $("#statPresent").textContent;
  $("#tAbsent").textContent = $("#statAbsent").textContent;
  $("#tTotal").textContent  = $("#statTotal").textContent;
}

/* ========= Search & Filters ========= */
function wireSearch() {
  $("#searchInput")?.addEventListener("input", (e) => {
    const term = e.currentTarget.value.toLowerCase();
    const tb = $("#rosterTbody");
    if (!tb) return;
    $$("#rosterTbody tr").forEach(tr => {
      const txt = tr.innerText.toLowerCase();
      tr.style.display = txt.includes(term) ? "" : "none";
    });
  });

  // Filter chips (area tags) – optional future use
  $$("#filterChips .chip").forEach(ch => {
    ch.addEventListener("click", () => {
      $$("#filterChips .chip").forEach(c => c.classList.remove("active"));
      ch.classList.add("active");
    });
  });
}

/* ========= Export CSV ========= */
function exportCSV() {
  const rows = [
    ["Name", "Username", "DOB", "Parent", "Class", "Attendance (Today)"]
  ];
  S.students
    .filter(s => (s.className || s.grade || "Unassigned") === S.activeClass)
    .forEach(s => rows.push([
      s.name || "", s.username || "", s.dob || "",
      s.parentName || s.parentEmail || "",
      s.className || s.grade || "Unassigned",
      S.attendanceToday[s.id] || ""
    ]));

  const csv = rows.map(r => r.map(csvEscape).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `Roster_${S.activeClass || "class"}_${todayYMD()}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

/* ========= Modal: Save Note ========= */
async function saveTeacherNote() {
  const txt = $("#noteText").value.trim();
  if (!txt) { toast("Type a note first."); return; }

  // If a student was last opened, save under their notes; else save under teacher's space
  if (S.lastSelectedStudentId) {
    await addDoc(collection(db, "students", S.lastSelectedStudentId, "notes"), {
      text: txt, by: S.user.uid, createdAt: serverTimestamp()
    });
  } else {
    await addDoc(collection(db, "teachers", S.user.uid, "notes"), {
      text: txt, createdAt: serverTimestamp()
    });
  }
  $("#noteText").value = "";
  showModal("#modalNote", false);
  toast("Note saved");
  if (S.lastSelectedStudentId) loadStudentDrawerData(S.lastSelectedStudentId);
}

/* ========= Drawer data ========= */
async function loadStudentDrawerData(studentId) {
  // Progress
  const progQ = query(collection(db, "students", studentId, "progress"), orderBy("updatedAt", "desc"), limit(10));
  const pSnap = await getDocs(progQ);
  const rows = pSnap.docs.map(d => {
    const x = d.data();
    const when = x.updatedAt?.toDate?.() ? x.updatedAt.toDate().toLocaleString() : "—";
    return `<tr><td>${csvEscape(x.area || "")}</td><td>${csvEscape(x.topic || x.topicId || "")}</td><td>${csvEscape(x.mastery || "")}</td><td>${when}</td></tr>`;
  });
  $("#drawerProgress").innerHTML = rows.length ? rows.join("") : `<tr><td colspan="4" class="muted">No entries</td></tr>`;

  // Notes
  const nQ = query(collection(db, "students", studentId, "notes"), orderBy("createdAt", "desc"), limit(10));
  const nSnap = await getDocs(nQ);
  if (!nSnap.empty) {
    const list = document.createElement("div");
    list.className = "stack";
    nSnap.forEach(d => {
      const x = d.data();
      const when = x.createdAt?.toDate?.() ? x.createdAt.toDate().toLocaleString() : "";
      const div = document.createElement("div");
      div.className = "note-card";
      div.innerHTML = `<div class="muted" style="font-size:12px">${when}</div><div>${csvEscape(x.text || "")}</div>`;
      list.appendChild(div);
    });
    const wrap = $("#drawerNotes");
    wrap.className = "stack";
    wrap.innerHTML = "";
    wrap.appendChild(list);
  } else {
    const wrap = $("#drawerNotes");
    wrap.className = "empty";
    wrap.innerHTML = `<div class="title">No notes</div><div class="hint">Add a note from Quick Actions or roster row menu.</div>`;
  }
}

/* ========= Topic Progress (Recent) ========= */
async function loadRecentProgress() {
  const tbody = $("#progressTbody");
  if (!tbody) return;

  // If admin, show global; else show teacher's students only
  let progs = [];
  if (S.isAdmin) {
    // Admin view — this is heavier in real life; keep small
    const snap = await getDocs(query(collection(db, "students"), orderBy("createdAt", "desc"), limit(25)));
    const ids = snap.docs.map(d => d.id);
    for (const id of ids) {
      const qPro = query(collection(db, "students", id, "progress"), orderBy("updatedAt", "desc"), limit(2));
      const ps = await getDocs(qPro);
      ps.forEach(p => progs.push({ sid: id, ...p.data() }));
    }
  } else {
    const mine = S.students.map(s => s.id);
    for (const id of mine) {
      const qPro = query(collection(db, "students", id, "progress"), orderBy("updatedAt", "desc"), limit(2));
      const ps = await getDocs(qPro);
      ps.forEach(p => progs.push({ sid: id, ...p.data() }));
    }
  }

  if (!progs.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="muted">No updates yet.</td></tr>`;
    return;
  }

  const rows = progs.slice(0, 20).map(x => {
    const st = S.students.find(s => s.id === x.sid);
    const nm = st?.name || st?.username || x.sid;
    const when = x.updatedAt?.toDate?.() ? x.updatedAt.toDate().toLocaleString() : "—";
    return `<tr><td>${csvEscape(nm)}</td><td>${csvEscape(x.area || "")}</td><td>${csvEscape(x.topic || x.topicId || "")}</td><td>${csvEscape(x.mastery || "")}</td><td>${when}</td></tr>`;
  });
  tbody.innerHTML = rows.join("");
}

/* ========= Student View actions ========= */
async function saveStudentViewTopic() {
  const sid = S.lastSelectedStudentId;
  if (!sid) { toast("Pick a student first."); return; }

  // Attendance
  const pres = $("#btnStuPresent")?.classList.contains("active");
  const abs  = $("#btnStuAbsent")?.classList.contains("active");
  if (pres || abs) {
    await markAttendance(sid, pres ? "present" : "absent");
  }

  // Topic progress quick save
  const topic = $("#topicInputStu").value.trim();
  const delta = Number($("#masteryDeltaStu").value || 0); // 0–25
  if (topic) {
    const topicId = topic.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
    const ref = doc(db, "students", sid, "progress", topicId);
    // Read previous mastery to bump
    let prev = "emerging";
    const snap = await getDoc(ref);
    if (snap.exists()) prev = snap.data().mastery || prev;

    // Simple bump map by delta (for demo)
    const bands = ["not_started", "emerging", "developing", "proficient", "mastered"];
    let idx = Math.max(0, bands.indexOf(prev));
    if (delta >= 20) idx = Math.min(idx + 2, bands.length - 1);
    else if (delta >= 10) idx = Math.min(idx + 1, bands.length - 1);
    const mastery = bands[idx];

    await setDoc(ref, {
      topicId, topic, area: "phonics", // default; adjust as needed
      mastery, scoreBand: null, lastEvidence: "oral",
      nextAction: "practice", teacherRemark: null,
      updatedBy: S.user.uid, updatedAt: serverTimestamp()
    }, { merge: true });

    toast("Saved topic & mastery");
    loadStudentDrawerData(sid);
  }
}

async function saveStudentViewAll() {
  const sid = S.lastSelectedStudentId;
  if (!sid) { toast("Pick a student first."); return; }
  await saveStudentViewTopic();
}

function refreshStudentView() {
  const sid = S.lastSelectedStudentId;
  if (!sid) return;
  // Show simple percentages from progress docs (rough)
  (async () => {
    const pSnap = await getDocs(collection(db, "students", sid, "progress"));
    let phon = 0, gram = 0, speak = 0, totP = 0, totG = 0, totS = 0;
    pSnap.forEach(d => {
      const x = d.data();
      const sc = ({ not_started: 0, emerging: 25, developing: 50, proficient: 75, mastered: 100 })[x.mastery || "not_started"] || 0;
      if (x.area === "phonics") { phon += sc; totP++; }
      else if (x.area === "grammar") { gram += sc; totG++; }
      else if (x.area === "speaking") { speak += sc; totS++; }
    });
    const pct = (sum, cnt) => cnt ? Math.round(sum / cnt) : 0;
    $("#pPct").textContent = pct(phon, totP) + "%";
    $("#gPct").textContent = pct(gram, totG) + "%";
    $("#sPct").textContent = pct(speak, totS) + "%";

    // History table
    const rows = [];
    pSnap.forEach(d => {
      const x = d.data();
      const when = x.updatedAt?.toDate?.() ? x.updatedAt.toDate().toLocaleString() : "—";
      rows.push(`<tr><td>${csvEscape(x.area || "")}</td><td>${csvEscape(x.topic || x.topicId || "")}</td><td>${csvEscape(x.mastery || "")}</td><td>${when}</td></tr>`);
    });
    $("#studentHistory").innerHTML = rows.length ? rows.join("") : `<tr><td colspan="4" class="muted">No entries</td></tr>`;
  })();
}

/* ========= Small UI helpers for Student View attendance buttons ========= */
$("#btnStuPresent")?.addEventListener("click", (e) => {
  $("#btnStuPresent").classList.add("active");
  $("#btnStuAbsent").classList.remove("active");
});
$("#btnStuAbsent")?.addEventListener("click", (e) => {
  $("#btnStuAbsent").classList.add("active");
  $("#btnStuPresent").classList.remove("active");
});

/* ========= END ========= */
