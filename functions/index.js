// Tiny Steps — Cloud Functions (Node 20, ESM)
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { onCall, HttpsError } from "firebase-functions/v2/https";

initializeApp();
const db = getFirestore();
const auth = getAuth();

const REGION = "asia-south1";
const USERS_COLLECTION = "users";
const USERNAMES_COLLECTION = "usernames";

/* ---------------- Helpers ---------------- */
function requireAuth(req) {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign-in required.");
}
async function ensureIsAdmin(req) {
  requireAuth(req);
  const uid = req.auth.uid;
  const u = await auth.getUser(uid);
  if (u.customClaims?.role !== "admin")
    throw new HttpsError("permission-denied", "Admin only.");
}
function normalizeEmail(email) {
  return (email || "").trim().toLowerCase();
}
function validateUsername(username) {
  if (!username) return null;
  const u = String(username).trim().toLowerCase();
  const re = /^(?!.*\.\.)[a-z0-9](?:[a-z0-9._]{1,18})[a-z0-9]$/;
  if (!re.test(u)) {
    throw new HttpsError("invalid-argument",
      "Invalid username. 3–20 chars: a–z, 0–9, dot, underscore; no edge dots, no double dots.");
  }
  const reserved = new Set(["admin","support","help","teacher","parent","kid","rm","system","api"]);
  if (reserved.has(u)) throw new HttpsError("already-exists", "That username is reserved.");
  return u;
}
async function userToDTO(u) {
  const snap = await db.doc(`${USERS_COLLECTION}/${u.uid}`).get();
  const data = snap.exists ? (snap.data() || {}) : {};
  return {
    uid: u.uid,
    email: u.email || null,
    displayName: u.displayName || null,
    phone: data.phone || null,
    dob: data.dob || null,
    role: u.customClaims?.role || null,
    disabled: !!u.disabled,
    username: data.username ?? null,
  };
}

/* ---------------- Admin: Create User ---------------- */
export const adminCreateUser = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req);
  const { displayName, email, password, role = "parent", phone = null, dob = null, username } = req.data || {};
  if (!email || !password) throw new HttpsError("invalid-argument", "email and password are required.");

  const uname = validateUsername(username);
  const emailLc = normalizeEmail(email);

  let record;
  if (uname) {
    // reserve username atomically
    const unameRef = db.doc(`${USERNAMES_COLLECTION}/${uname}`);
    await db.runTransaction(async (tx) => {
      const ex = await tx.get(unameRef);
      if (ex.exists) throw new HttpsError("already-exists", "Username taken.");
      record = await auth.createUser({ email: emailLc, password, displayName: displayName || undefined });
      tx.set(unameRef, { uid: record.uid, email: emailLc, createdAt: FieldValue.serverTimestamp() });
      tx.set(db.doc(`${USERS_COLLECTION}/${record.uid}`), {
        username: uname, phone, dob, role, createdAt: FieldValue.serverTimestamp()
      }, { merge: true });
    });
  } else {
    record = await auth.createUser({ email: emailLc, password, displayName: displayName || undefined });
    await db.doc(`${USERS_COLLECTION}/${record.uid}`).set({
      phone, dob, role, createdAt: FieldValue.serverTimestamp()
    }, { merge: true });
  }

  await auth.setCustomUserClaims(record.uid, { role });
  await auth.revokeRefreshTokens(record.uid);
  return await userToDTO(await auth.getUser(record.uid));
});

/* ---------------- Admin: List Users ---------------- */
export const adminListUsers = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req);
  const { pageToken = undefined } = req.data || {};
  const page = await auth.listUsers(1000, pageToken);
  const users = await Promise.all(page.users.map(userToDTO));
  return { users, nextPageToken: page.pageToken ?? null };
});

/* ---------------- Admin: Set Role ---------------- */
export const adminSetRole = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req);
  const { uid, role } = req.data || {};
  if (!uid || !role) throw new HttpsError("invalid-argument", "uid and role are required.");
  await auth.setCustomUserClaims(uid, { role });
  await auth.revokeRefreshTokens(uid);
  await db.doc(`${USERS_COLLECTION}/${uid}`).set({ role, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  return await userToDTO(await auth.getUser(uid));
});

/* ---------------- Admin: Disable/Enable ---------------- */
export const adminDisableUser = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req);
  const { uid, disabled } = req.data || {};
  if (!uid || typeof disabled !== "boolean") throw new HttpsError("invalid-argument", "uid and disabled required.");
  await auth.updateUser(uid, { disabled });
  return await userToDTO(await auth.getUser(uid));
});

/* ---------------- Admin: Update Profile ---------------- */
export const adminUpdateProfile = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req);
  const { uid, displayName = null, phone = null, dob = null } = req.data || {};
  if (!uid) throw new HttpsError("invalid-argument", "uid required.");
  if (displayName !== null) await auth.updateUser(uid, { displayName });
  const patch = { updatedAt: FieldValue.serverTimestamp() };
  if (typeof phone === "string") patch.phone = phone.trim() || null;
  if (typeof dob === "string" || dob === null) patch.dob = dob || null;
  await db.doc(`${USERS_COLLECTION}/${uid}`).set(patch, { merge: true });
  return await userToDTO(await auth.getUser(uid));
});

/* ---------------- Admin: Delete User (+username cleanup) ---------------- */
export const adminDeleteUser = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req);
  const { uid } = req.data || {};
  if (!uid) throw new HttpsError("invalid-argument", "uid required.");
  const mapping = await db.collection(USERNAMES_COLLECTION).where("uid","==",uid).limit(1).get();
  await db.runTransaction(async (tx) => {
    if (!mapping.empty) tx.delete(mapping.docs[0].ref);
    tx.delete(db.doc(`${USERS_COLLECTION}/${uid}`));
  });
  await auth.deleteUser(uid);
  return { ok: true };
});

/* ---------------- Login helper: username → email ---------------- */
export const resolveUsername = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const { identifier } = req.data || {};
  if (!identifier) throw new HttpsError("invalid-argument", "identifier required.");
  if (String(identifier).includes("@")) return { email: String(identifier).trim() };
  const uname = validateUsername(identifier);
  const doc = await db.doc(`${USERNAMES_COLLECTION}/${uname}`).get();
  if (!doc.exists) throw new HttpsError("not-found", "No such username.");
  return { email: doc.data()?.email || null };
});
