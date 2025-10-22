// src/service.ts
import { initializeApp } from "firebase/app";
import { getAuth, onAuthStateChanged } from "firebase/auth";
import { getFunctions, httpsCallable } from "firebase/functions";
import { initializeAppCheck, ReCaptchaV3Provider } from "firebase/app-check";

// ==== 1) Firebase config (REPLACE with your values) ====
const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "tinystepselearning-surya.firebaseapp.com",
  projectId: "tinystepselearning-surya",
  storageBucket: "tinystepselearning-surya.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID"
};

// ==== 2) App initialize ====
export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

// App Check (reCAPTCHA v3)
initializeAppCheck(app, {
  provider: new ReCaptchaV3Provider("YOUR_RECAPTCHA_V3_SITE_KEY"),
  isTokenAutoRefreshEnabled: true
});

// Functions (asia-south1)
const functions = getFunctions(app, "asia-south1");

// ==== Toggle: use Callable or HTTP ====
const USE_CALLABLE = true;

// ===== Callable implementation =====
async function listUsersCallable(): Promise<any[]> {
  const fn = httpsCallable(functions, "adminListUsers");
  const res = await fn(); // AppCheck + Auth handled
  return (res.data as any).users || [];
}

// ===== HTTP fallback (requires you to implement token checks server-side) =====
async function listUsersHttp(): Promise<any[]> {
  // Make sure you implemented verification in adminListUsersHttp before using this.
  const url = "https://asia-south1-tinystepselearning-surya.cloudfunctions.net/adminListUsersHttp";

  // Example if you decide to pass ID token:
  // const idToken = await auth.currentUser?.getIdToken();
  // const headers: Record<string, string> = { "Content-Type": "application/json" };
  // if (idToken) headers.Authorization = `Bearer ${idToken}`;
  // const appCheckToken = await (window as any).FIREBASE_APPCHECK_TOKEN; // you'd need to expose or fetch it

  const resp = await fetch(url, {
    method: "POST",
    mode: "cors",
    headers: {
      "Content-Type": "application/json"
      // "Authorization": `Bearer ${idToken}`,
      // "X-Firebase-AppCheck": appCheckToken
    },
    body: JSON.stringify({})
  });

  if (!resp.ok) {
    const t = await resp.text().catch(() => "");
    throw new Error(`HTTP ${resp.status}: ${t}`);
  }

  const json = await resp.json();
  return json.users || [];
}

// ===== Public API =====
export async function listUsers(): Promise<any[]> {
  if (USE_CALLABLE) return listUsersCallable();
  return listUsersHttp();
}

// Optional: auth state helper if you need to refresh UI on sign-in
export function listenAuthState(cb: (user: any) => void) {
  return onAuthStateChanged(auth, cb);
}
