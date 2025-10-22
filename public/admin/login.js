// public/admin/login.js
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-app.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  onAuthStateChanged,
  getIdTokenResult,
  sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-functions.js";
import { initializeAppCheck, ReCaptchaV3Provider } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-app-check.js";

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

const app = initializeApp(firebaseConfig);

// App Check (reCAPTCHA v3)
initializeAppCheck(app, {
  provider: new ReCaptchaV3Provider("6LdTsPMrAAAAAP42m-LXFw80Jz4Ip8ut2Ta_TBwc"),
  isTokenAutoRefreshEnabled: true
});

const auth = getAuth(app);
const functions = getFunctions(app, "asia-south1");

// ---------- DOM helpers ----------
const $ = (s, r=document) => r.querySelector(s);
const msgEl = $('#msg');
const formEl = $('#loginForm');
const emailInput = $('#email');      // “Email or username”
const pwInput = $('#password');
const resetLink = $('#pwResetLink');
const submitBtn = formEl?.querySelector('button[type="submit"]');

function setMsg(t){ if (msgEl) msgEl.textContent = t || ""; }
function setBusy(b){
  if (!submitBtn) return;
  submitBtn.disabled = !!b;
  submitBtn.dataset._label ??= submitBtn.textContent || "Sign in";
  submitBtn.textContent = b ? "Signing in…" : submitBtn.dataset._label;
}

// ---------- Role-aware redirect ----------
function routeByRole(role){
  if (role === 'admin') return '/admin/';
  if (role === 'rm') return '/roles/rm/';
  if (role === 'teacher') return '/roles/teacher/';
  if (role === 'parent') return '/roles/parent/';
  if (role === 'kid') return '/roles/kid/';
  return null;
}

// Auto-redirect if already signed in
onAuthStateChanged(auth, async (user) => {
  if (!user) return;
  try {
    const idt = await getIdTokenResult(user, /*forceRefresh*/ true);
    const role = idt.claims.role;
    const dest = routeByRole(role);
    if (dest) window.location.href = dest;
  } catch {
    // ignore; allow manual login
  }
});

// ---------- Username/email → email resolver ----------
async function resolveToEmail(identifier){
  const id = String(identifier || "").trim();
  if (!id) throw new Error("Enter email or username.");
  if (id.includes("@")) return id; // looks like email

  const resolve = httpsCallable(functions, "resolveUsername");
  const { data } = await resolve({ identifier: id });
  const email = data?.email;
  if (!email) throw new Error("Unknown username.");
  return String(email);
}

// ---------- Submit handler (email OR username) ----------
formEl?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const rawId = emailInput?.value || "";
  const password = pwInput?.value || "";

  if (!password) { setMsg("Enter your password."); return; }

  try {
    setBusy(true);
    setMsg("Signing in…");
    const email = await resolveToEmail(rawId);
    await signInWithEmailAndPassword(auth, email, password);

    // Decide destination by role (faster UX than waiting for admin page)
    const idt = await getIdTokenResult(auth.currentUser, true);
    const dest = routeByRole(idt.claims.role) || '/admin/';
    window.location.href = dest;

  } catch (err) {
    setMsg(err?.message || err?.code || "Login failed");
  } finally {
    setBusy(false);
  }
});

// ---------- Password reset (works with email or username) ----------
resetLink?.addEventListener('click', async (e) => {
  e.preventDefault();
  try {
    const email = await resolveToEmail(emailInput?.value || "");
    await sendPasswordResetEmail(auth, email);
    setMsg("Password reset email sent.");
  } catch (err) {
    setMsg(err?.message || err?.code || "Failed to send reset email");
  }
});
