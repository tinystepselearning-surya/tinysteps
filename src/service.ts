// src/service.ts
import { initializeApp } from "firebase/app";
import { getAuth, onAuthStateChanged } from "firebase/auth";
import { getFunctions, httpsCallable } from "firebase/functions";
import { initializeAppCheck, ReCaptchaV3Provider } from "firebase/app-check";

// ---- 1) Exact config from Firebase Console ----
const firebaseConfig = {
  apiKey: "AIzaSyBxLOnu1Se8w8bDzh4LytpFN6JLUh1CCTs",
  authDomain: "tinystepselearning-surya.firebaseapp.com",
  projectId: "tinystepselearning-surya",
  storageBucket: "tinystepselearning-surya.appspot.com",
  messagingSenderId: "449171623883",
  appId: "1:449171623883:web:2876854df8ec3f78b3704e",
  measurementId: "G-4TPT04CQRL"
};

// ---- 2) Init ----
export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

// App Check (reCAPTCHA v3; ensure this site key is created for tinystepslearning.com)
initializeAppCheck(app, {
  provider: new ReCaptchaV3Provider("6LdTsPMrAAAAAP42m-LXFw80Jz4Ip8ut2Ta_TBwc"),
  isTokenAutoRefreshEnabled: true
});

// Functions in the SAME region as deploy
const functions = getFunctions(app, "asia-south1");

// ---- 3) Callable usage ONLY ----
const adminListUsersCallable = httpsCallable(functions, "adminListUsers");

export async function listUsers(params?: { pageToken?: string; role?: string }) {
  const { data } = await adminListUsersCallable(params ?? {});
  // data is { users, nextPageToken }
  return data as any;
}

// Optional: auth state helper
export function listenAuthState(cb: (user: any) => void) {
  return onAuthStateChanged(auth, cb);
}
