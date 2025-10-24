// Tiny Steps — Teacher Front-End (v4)
// Path: public/roles/teacher/teacher.js
// Firebase SDK: v11 modular (CDN)
// Features:
// - App init + App Check
// - Auth state + custom-claims role gate (teacher/admin)
// - Load students assigned to the signed-in teacher (fallback for admin)
// - Quick actions: Attendance (today), Curriculum status, Topic Progress update
// - Writes include audit fields (updatedBy, updatedAt) using serverTimestamp()
// - Defensive UI: toasts, spinners, empty states

/* =========================
   Firebase Imports (CDN)
   ========================= */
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
  getFirestore, collection, query, where, getDocs, doc, setDoc, addDoc,
  serverTimestamp, writeBatch, getDoc, orderBy, limit
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-firestore.js";

/* =========================
   Project Config
   ========================= */
const firebaseConfig = {
  apiKey: "AIzaSyBxLOnu1Se8w8bDzh4LytpFN6JLUh1CCTs",
  authDomain: "tinystepselearning-surya.firebaseapp.com",
  projectId: "tinystepselearning-surya",
  storageBucket: "tinystepselearning-surya.appspot.com",
  messagingSenderId: "846077016782",
  appId: "1:846077016782:web:placeholderappid", // not critical on web CDN
};

// App singletons
const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);

// App Check (safe: will no-op if site key missing/disabled)
try {
  initializeAppCheck(app, {
    provider: new ReCaptchaV3Provider("6LdTsPMrAAAAAP42m-LXFw80Jz4Ip8ut2Ta_TBwc"),
    isTokenAutoRefreshEnabled: true,
  });
} catch (e) {
  // App Check already initialized or key not set; continue gracefully
  console.warn("AppCheck init warning:", e?.message || e);
}

const auth = getAuth(app);
const db = getFirestore(app);

/* =========================
   DOM Helpers
   ========================= */
const el = (sel) => document.querySelector(sel);
const fmt = {
  yyyymmdd(d = new Date()) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  }
};

function toast(msg, type = "info") {
  const t = document.createElement("div");
  t.className = `toast ${type}`;
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.classList.add("show"), 10);
  setTimeout(() => {
    t.classList.remove("show");
    setTimeout(() => t.remove(), 300);
  }, 3000);
}

function setLoading(on) {
  const loader = el("#pageLoader");
  if (!loader) return;
  loader.style.display = on ? "flex" : "none";
}

/* =========================
   Auth + Role Gate
   ========================= */
const state = {
  user: null,
  claims: null,         // from getIdTokenResult
  isTeacher: false,
  isAdmin: false,
  students: [],
};

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    window.location.href = "/auth.html?next=/roles/teacher/teacher.html";
    return;
  }
  state.user = user;

  try {
    const token = await getIdTokenResult(user, true);
    state.claims = token.claims || {};
    state.isAdmin = state.claims.role === "admin";
    state.isTeacher = state.claims.role === "teacher" || state.isAdmin;

    if (!state.isTeacher) {
      // Gate: only teachers/admins allowed here
      window.location.href = "/403.html";
      return;
    }

    // UI: show email and role
    const badge = el("#userBadge");
    if (badge) {
      badge.innerHTML = `
        <strong>${user.email || "Signed in"}</strong>
        <span class="role-tag">${state.isAdmin ? "Admin" : "Teacher"}</span>
      `;
    }

    await loadStudents();
    wireUIHandlers();
  } catch (err) {
    console.error(err);
    toast("Sign-in found, but role check failed.", "error");
  }
});

/* =========================
   Load Students
   ========================= */
async function loadStudents() {
  setLoading(true);
  const list = el("#studentList");
  if (list) list.innerHTML = "";

  try {
    // Strategy:
    // - If TEACHER: fetch students where teacherId == current uid
    // - If ADMIN:   fetch a small recent slice (or provide search)
    let qRef;
    if (state.isAdmin) {
      // Admin view: fetch recent few students (you can adjust or add search)
      qRef = query(collection(db, "students"), orderBy("createdAt", "desc"), limit(50));
    } else {
      qRef = query(collection(db, "students"), where("teacherId", "==", state.user.uid));
    }

    const snap = await getDocs(qRef);
    state.students = [];
    snap.forEach((d) => {
      state.students.push({ id: d.id, ...d.data() });
    });

    if (!state.students.length) {
      if (list) {
        list.innerHTML = `<div class="empty">No students assigned yet.</div>`;
      }
      setLoading(false);
      return;
    }

    renderStudentCards(state.students);
  } catch (e) {
    console.error(e);
    toast("Failed to load students.", "error");
  } finally {
    setLoading(false);
  }
}

function renderStudentCards(students) {
  const list = el("#studentList");
  if (!list) return;

  const frag = document.createDocumentFragment();

  students.forEach((s) => {
    const card = document.createElement("article");
    card.className = "card student";

    card.innerHTML = `
      <header class="card-hd">
        <div>
          <h3>${s.name || "Unnamed Student"}</h3>
          <div class="muted">ID: ${s.id}</div>
          ${s.grade ? `<div class="muted">Grade: ${s.grade}</div>` : ""}
        </div>
        <button class="btn btn-light btn-sm" data-open="details">Open</button>
      </header>

      <section class="card-sec grid-2 gap">
        <!-- Attendance -->
        <div class="panel">
          <h4>Attendance (Today)</h4>
          <div class="row">
            <button class="btn" data-attend="present">Present</button>
            <button class="btn btn-warn" data-attend="absent">Absent</button>
          </div>
          <small class="muted">Writes: /students/${s.id}/attendance/${fmt.yyyymmdd()}</small>
        </div>

        <!-- Curriculum -->
        <div class="panel">
          <h4>Curriculum</h4>
          <div class="row">
            <select class="input" data-cur="topic">
              <option value="">Select topic…</option>
              <!-- Configure from /config/picklists (client-side static list for now) -->
              <option value="satpin">Phonics — SATPIN</option>
              <option value="ck-rule">Phonics — CK Rule</option>
              <option value="floss">Phonics — Floss Rule</option>
              <option value="magic-e">Phonics — Magic-E</option>
              <option value="nouns">Grammar — Nouns</option>
              <option value="tenses">Grammar — Tenses</option>
              <option value="intro">Speaking — Introductions</option>
              <option value="picture-talk">Speaking — Picture Talk</option>
            </select>
            <select class="input" data-cur="status">
              <option value="not_started">Not started</option>
              <option value="in_progress">In progress</option>
              <option value="completed">Completed</option>
            </select>
          </div>
          <textarea class="input" rows="2" placeholder="Teacher note (optional)" data-cur="note"></textarea>
          <div class="row end">
            <button class="btn" data-cur="save">Save</button>
          </div>
          <small class="muted">Writes: /students/${s.id}/curriculum/{topicId}</small>
        </div>

        <!-- Topic Progress -->
        <div class="panel span-2">
          <h4>Topic Progress</h4>
          <div class="row wrap">
            <select class="input" data-prog="area">
              <option value="">Area…</option>
              <option value="phonics">Phonics</option>
              <option value="grammar">Grammar</option>
              <option value="speaking">Speaking</option>
            </select>
            <input class="input" placeholder="Topic (e.g., SATPIN, Nouns…)" data-prog="topic"/>
            <input class="input" placeholder="Subskill (e.g., blending, long vowels…)" data-prog="subskill"/>
            <select class="input" data-prog="mastery">
              <option value="">Mastery…</option>
              <option value="not_started">Not started</option>
              <option value="emerging">Emerging</option>
              <option value="developing">Developing</option>
              <option value="proficient">Proficient</option>
              <option value="mastered">Mastered</option>
            </select>
            <select class="input" data-prog="scoreBand">
              <option value="">Score band…</option>
              <option value="0-20">0–20</option>
              <option value="21-40">21–40</option>
              <option value="41-60">41–60</option>
              <option value="61-80">61–80</option>
              <option value="81-100">81–100</option>
            </select>
            <select class="input" data-prog="evidence">
              <option value="">Evidence…</option>
              <option value="worksheet">Worksheet</option>
              <option value="game">Game</option>
              <option value="oral">Oral</option>
              <option value="assignment">Assignment</option>
            </select>
            <select class="input" data-prog="nextAction">
              <option value="">Next action…</option>
              <option value="practice">Practice</option>
              <option value="reteach">Reteach</option>
              <option value="advance">Advance</option>
            </select>
          </div>
          <textarea class="input" rows="2" placeholder="Teacher remark (optional)" data-prog="remark"></textarea>
          <div class="row end">
            <button class="btn" data-prog="save">Save Progress</button>
          </div>
          <small class="muted">Writes: /students/${s.id}/progress/{topicId}</small>
        </div>
      </section>
    `;

    // Wire Attendance
    card.querySelectorAll("[data-attend]").forEach((btn) => {
      btn.addEventListener("click", () => markAttendance(s.id, btn.dataset.attend));
    });

    // Wire Curriculum
    card.querySelector("[data-cur='save']").addEventListener("click", () => {
      const topic = card.querySelector("[data-cur='topic']").value.trim();
      const status = card.querySelector("[data-cur='status']").value;
      const note = card.querySelector("[data-cur='note']").value.trim();
      saveCurriculum(s.id, topic, status, note);
    });

    // Wire Progress
    card.querySelector("[data-prog='save']").addEventListener("click", () => {
      const area = card.querySelector("[data-prog='area']").value;
      const topic = card.querySelector("[data-prog='topic']").value.trim();
      const subskill = card.querySelector("[data-prog='subskill']").value.trim();
      const mastery = card.querySelector("[data-prog='mastery']").value;
      const scoreBand = card.querySelector("[data-prog='scoreBand']").value;
      const evidence = card.querySelector("[data-prog='evidence']").value;
      const nextAction = card.querySelector("[data-prog='nextAction']").value;
      const remark = card.querySelector("[data-prog='remark']").value.trim();
      saveProgress(s.id, {
        area, topic, subskill, mastery, scoreBand, evidence, nextAction, remark
      });
    });

    frag.appendChild(card);
  });

  list.appendChild(frag);
}

/* =========================
   Writes: Attendance
   ========================= */
async function markAttendance(studentId, status) {
  if (!["present", "absent"].includes(status)) return;
  const ymd = fmt.yyyymmdd();

  try {
    const ref = doc(db, "students", studentId, "attendance", ymd);
    await setDoc(ref, {
      status,                      // present | absent
      markedBy: state.user.uid,
      markedAt: serverTimestamp(),
    }, { merge: true });

    toast(`Attendance marked ${status}.`, "success");
  } catch (e) {
    console.error(e);
    toast("Failed to mark attendance.", "error");
  }
}

/* =========================
   Writes: Curriculum
   ========================= */
async function saveCurriculum(studentId, topicId, status, note) {
  if (!topicId) { toast("Pick a topic for curriculum.", "warn"); return; }
  if (!status) { toast("Pick a status for curriculum.", "warn"); return; }

  try {
    const ref = doc(db, "students", studentId, "curriculum", topicId);
    await setDoc(ref, {
      topicId,
      status,                      // not_started | in_progress | completed
      teacherNote: note || null,
      updatedBy: state.user.uid,
      updatedAt: serverTimestamp(),
    }, { merge: true });

    toast("Curriculum saved.", "success");
  } catch (e) {
    console.error(e);
    toast("Failed to save curriculum.", "error");
  }
}

/* =========================
   Writes: Topic Progress
   ========================= */
async function saveProgress(studentId, payload) {
  const {
    area, topic, subskill, mastery, scoreBand, evidence, nextAction, remark
  } = payload;

  // Minimal guards
  if (!area) { toast("Select an Area.", "warn"); return; }
  if (!topic) { toast("Enter Topic.", "warn"); return; }
  if (!mastery) { toast("Select Mastery.", "warn"); return; }

  const topicId = topic.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");

  try {
    const ref = doc(db, "students", studentId, "progress", topicId);
    await setDoc(ref, {
      topicId,
      area,                        // phonics | grammar | speaking
      topic,
      subskill: subskill || null,
      mastery,                     // not_started/emerging/developing/proficient/mastered
      scoreBand: scoreBand || null,
      lastEvidence: evidence || null,
      nextAction: nextAction || null,
      teacherRemark: remark || null,
      updatedBy: state.user.uid,
      updatedAt: serverTimestamp(),
    }, { merge: true });

    toast("Progress saved.", "success");
  } catch (e) {
    console.error(e);
    toast("Failed to save progress.", "error");
  }
}

/* =========================
   Search (client-side)
   ========================= */
function wireUIHandlers() {
  const q = el("#searchInput");
  if (q) {
    q.addEventListener("input", () => {
      const term = q.value.toLowerCase();
      const filtered = state.students.filter(s =>
        (s.name || "").toLowerCase().includes(term) ||
        (s.id || "").toLowerCase().includes(term)
      );
      const list = el("#studentList");
      if (list) list.innerHTML = "";
      renderStudentCards(filtered);
    });
  }

  const signOutBtn = el("#signOutBtn");
  if (signOutBtn) {
    signOutBtn.addEventListener("click", async () => {
      try {
        await signOut(auth);
      } catch (e) {
        console.error(e);
        toast("Sign-out failed.", "error");
      }
    });
  }
}

/* =========================
   Optional: Pull config/picklists (future)
   =========================
   // You can store picklists centrally and map them to the selects above.
   async function loadPicklists() {
     const ref = doc(db, "config", "picklists");
     const snap = await getDoc(ref);
     if (snap.exists()) {
       const data = snap.data();
       // Populate <select> options dynamically…
     }
   }
*/

/* =========================
   Minimal CSS hooks for toasts/spinner (if not in CSS)
   ========================= */
// If your CSS already covers these, you can ignore.
(function ensureHelpers() {
  if (!document.getElementById("pageLoader")) {
    const loader = document.createElement("div");
    loader.id = "pageLoader";
    loader.style.cssText = `
      display:none; position:fixed; inset:0; background:rgba(255,255,255,.7);
      align-items:center; justify-content:center; z-index:9999; font-weight:600;
    `;
    loader.innerHTML = `<div class="spinner">Loading…</div>`;
    document.body.appendChild(loader);
  }
  const style = document.createElement("style");
  style.textContent = `
    .toast{position:fixed;left:50%;transform:translateX(-50%);bottom:-40px;
      background:#111;color:#fff;padding:.6rem .9rem;border-radius:10px;
      opacity:0;transition:all .3s ease;z-index:99999;font-size:.9rem}
    .toast.show{bottom:20px;opacity:1}
    .toast.success{background:#16a34a}.toast.error{background:#dc2626}.toast.warn{background:#f59e0b}
    .muted{color:#6b7280;font-size:.85rem}
    .row{display:flex;gap:.6rem;align-items:center}
    .row.wrap{flex-wrap:wrap}
    .row.end{justify-content:flex-end}
    .panel{background:var(--panel, #fff);border:1px solid var(--border,#e5e7eb);border-radius:12px;padding:.8rem}
    .grid-2{display:grid;grid-template-columns:1fr 1fr;gap:.8rem}
    .span-2{grid-column:1 / -1}
    .btn{cursor:pointer;border:none;border-radius:12px;padding:.55rem .9rem;background:var(--pastel-blue,#A9C8FF)}
    .btn:hover{filter:brightness(.97)}
    .btn-light{background:#f3f4f6}
    .btn-sm{padding:.35rem .6rem}
    .btn-warn{background:#FFD9C7}
    .input{width:100%;padding:.55rem .7rem;border:1px solid var(--border,#e5e7eb);border-radius:12px}
    .card{background:var(--panel,#fff);border:1px solid var(--border,#e5e7eb);border-radius:14px;padding:1rem}
    .card-hd{display:flex;justify-content:space-between;align-items:center;margin-bottom:.6rem}
    .empty{padding:1rem;border:1px dashed var(--border,#e5e7eb);border-radius:12px;text-align:center}
    .role-tag{margin-left:.4rem;background:#eef2ff;padding:.15rem .45rem;border-radius:999px;font-size:.75rem}
  `;
  document.head.appendChild(style);
})();
