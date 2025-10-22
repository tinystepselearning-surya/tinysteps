// public/admin/login.js
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-app.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  onAuthStateChanged,
  getIdTokenResult,
  sendPasswordResetEmail,
  signOut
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
const emailInput = $('#email');      // field label can still say “Email”
const pwInput = $('#password');
const resetLink = $('#pwResetLink');

function setMsg(t){ if (msgEl) msgEl.textContent = t || ""; }

// ---------- Auto-redirect if already admin ----------
onAuthStateChanged(auth, async (user) => {
  if (!user) return;
  try {
    const idt = await getIdTokenResult(user, /*forceRefresh*/ true);
    if (idt.claims.role === 'admin') {
      window.location.href = '/admin/';
    }
  } catch (e) {
    // ignore and let user log in
  }
});

// ---------- Username/email → email resolver ----------
async function resolveToEmail(identifier){
  const id = String(identifier || "").trim();
  if (!id) throw new Error("Enter email or username.");
  // quick email check
  if (id.includes("@")) return id;

  // not an email → treat as username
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

  if (!password) {
    setMsg("Enter your password.");
    return;
  }

  try {
    setMsg("Signing in…");
    const email = await resolveToEmail(rawId);
    await signInWithEmailAndPassword(auth, email, password);
    // After sign-in, admin page will verify admin claim again
    window.location.href = '/admin/';
  } catch (err) {
    setMsg(err?.message || err?.code || "Login failed");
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
