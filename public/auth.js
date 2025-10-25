<script type="module">
// Tiny Steps — Auth logic
import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithPopup, GoogleAuthProvider,
  signInWithEmailAndPassword, getIdTokenResult
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js";

// ===== Firebase config (same project) =====
const firebaseConfig = {
  apiKey: "AIzaSyBxLOnu1Se8w8bDzh4LytpFN6JLUh1CCTs",
  authDomain: "tinystepselearning-surya.firebaseapp.com",
  projectId: "tinystepselearning-surya"
};
if (!getApps().length) initializeApp(firebaseConfig);
const auth = getAuth();

// ===== Helpers =====
const $ = (s) => document.querySelector(s);
const allowedNextPrefixes = [
  "/parents", "/roles/parent", "/roles/teacher", "/roles/rm", "/roles/kid",
  "/admin", "/login"
];

function sanitizeNext(raw) {
  const val = (raw || "").trim();
  if (!val || !val.startsWith("/") || val.startsWith("//")) return null;
  // Must start with one of the allowed prefixes
  if (!allowedNextPrefixes.some(p => val === p || val.startsWith(p + "/") || val.startsWith(p + "?"))) {
    return null;
  }
  return val;
}

function roleDefaultPath(role) {
  switch (role) {
    case "teacher": return "/roles/teacher";
    case "rm":      return "/roles/rm";
    case "parent":  return "/parents";
    case "admin":   return "/admin";
    default:        return "/parents";
  }
}

function nextTargetFor(user, claimsRole) {
  const url = new URL(window.location.href);
  const next = sanitizeNext(url.searchParams.get("next"));
  if (next) return next;
  return roleDefaultPath(claimsRole);
}

function go(to) { window.location.replace(to); }
function show(panelSel) {
  $("#panel-google").classList.add("hide");
  $("#panel-email").classList.add("hide");
  $(panelSel)?.classList.remove("hide");
}
function setNextText(txt) {
  const el = $("#nextPath");
  if (el) el.textContent = txt;
}

// ===== UI events =====
$("#btn-google")?.addEventListener("click", async () => {
  try {
    await signInWithPopup(auth, new GoogleAuthProvider());
    const { claims } = await getIdTokenResult(auth.currentUser);
    const target = nextTargetFor(auth.currentUser, claims?.role || null);
    go(target);
  } catch (e) {
    alert(e?.message || "Google sign-in failed");
  }
});

$("#emailForm")?.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const email = $("#email")?.value?.trim();
  const pass  = $("#pass")?.value;
  if (!email || !pass) return;
  try {
    await signInWithEmailAndPassword(auth, email, pass);
    const { claims } = await getIdTokenResult(auth.currentUser);
    const target = nextTargetFor(auth.currentUser, claims?.role || null);
    go(target);
  } catch (e) {
    alert(e?.message || "Email sign-in failed");
  }
});

// ===== Auth state =====
onAuthStateChanged(auth, async (user) => {
  if (user) {
    try {
      const { claims } = await getIdTokenResult(user, true);
      const target = nextTargetFor(user, claims?.role || null);
      setNextText(target);
      go(target);
    } catch {
      // If claim fetch fails, default to /parents
      go("/parents");
    }
  } else {
    // Not signed in: show UI and show computed next
    const url = new URL(window.location.href);
    const target = sanitizeNext(url.searchParams.get("next")) || "/parents";
    setNextText(target);
    show("#panel-google");
  }
});
</script>
