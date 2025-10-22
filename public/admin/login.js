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

const $ = (s, r=document) => r.querySelector(s);
const msg = $('#msg');

function setMsg(t){ if (msg) msg.textContent = t || ""; }

// If already signed in as admin, send to dashboard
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

$('#loginForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  setMsg("Signing in…");
  const email = e.currentTarget.email.value.trim();
  const password = e.currentTarget.password.value;
  try {
    await signInWithEmailAndPassword(auth, email, password);
    // After sign-in, admin.js will verify claims again
    window.location.href = '/admin/';
  } catch (err) {
    setMsg(err?.message || err?.code || "Login failed");
  }
});

// Optional: quick password reset
$('#pwResetLink')?.addEventListener('click', async (e) => {
  e.preventDefault();
  const email = $('#email')?.value?.trim() || '';
  if (!email) { setMsg("Enter your email first."); return; }
  try {
    await sendPasswordResetEmail(auth, email);
    setMsg("Password reset email sent.");
  } catch (err) {
    setMsg(err?.message || err?.code || "Failed to send reset email");
  }
});
