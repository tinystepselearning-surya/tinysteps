// functions/src/index.ts
import * as admin from "firebase-admin";
import { onCall, HttpsError } from "firebase-functions/v2/https";

if (!admin.apps.length) admin.initializeApp();

const REGION = "asia-south1";
const USERS_COLLECTION = "users";

// ---------- helpers ----------
async function ensureIsAdmin(uid?: string | null) {
  if (!uid) throw new HttpsError("unauthenticated", "Sign in required.");
  const u = await admin.auth().getUser(uid);
  const role = (u.customClaims as any)?.role;
  if (role !== "admin") throw new HttpsError("permission-denied", "Admins only.");
}

function validateUsername(username?: string | null) {
  if (!username) return null;
  const u = String(username).trim().toLowerCase();
  // 3–20 chars, letters numbers underscore dot; first/last must be alnum; no consecutive dots
  const re = /^(?!.*\.\.)[a-z0-9](?:[a-z0-9._]{1,18})[a-z0-9]$/;
  if (!re.test(u)) {
    throw new HttpsError(
      "invalid-argument",
      "Invalid username. Use 3–20 chars: a–z, 0–9, dot, underscore. No leading/trailing dots, no double dots."
    );
  }
  const reserved = new Set(["admin","support","help","teacher","parent","kid","rm","system","api"]);
  if (reserved.has(u)) {
    throw new HttpsError("already-exists", "That username is reserved.");
  }
  return u;
}

// Convert an Auth user to the DTO your admin UI expects
async function userToDTO(u: admin.auth.UserRecord) {
  const doc = await admin.firestore().doc(`${USERS_COLLECTION}/${u.uid}`).get();
  const data = doc.exists ? (doc.data() || {}) : {};
  const claims = (u.customClaims as any) || {};
  return {
    uid: u.uid,
    email: u.email ?? null,
    displayName: u.displayName ?? null,
    role: claims.role ?? data.role ?? null,
    phone: data.phone ?? u.phoneNumber ?? null,
    dob: data.dob ?? null,
    disabled: !!u.disabled
  };
}

// ---------- A) Create user WITH optional username ----------
export const adminCreateUser = onCall(
  { region: REGION, enforceAppCheck: true },
  async (req) => {
    await ensureIsAdmin(req.auth?.uid);

    const {
      displayName,
      email,
      password,
      role = "parent",
      phone = null,
      dob = null,
      username // <- NEW (optional)
    } = req.data || {};

    if (!email || !password) {
      throw new HttpsError("invalid-argument", "email and password are required.");
    }

    const normalizedUsername = validateUsername(username);

    // Do everything atomically: first reserve the username doc (if present),
    // then create the Auth user, then fill the mapping with the real uid.
    const db = admin.firestore();
    const usernamesRef = normalizedUsername
      ? db.doc(`usernames/${normalizedUsername}`)
      : null;

    // Pre-check username uniqueness
    if (usernamesRef) {
      const snap = await usernamesRef.get();
      if (snap.exists) throw new HttpsError("already-exists", "Username is taken.");
    }

    // Create the user in Auth
    const newUser = await admin.auth().createUser({
      email,
      password,
      displayName: displayName || undefined
    });

    // Set role in custom claims
    await admin.auth().setCustomUserClaims(newUser.uid, { role });

    // Write user profile and username mapping
    const batch = db.batch();
    batch.set(db.doc(`${USERS_COLLECTION}/${newUser.uid}`), { phone, dob, role }, { merge: true });
    if (usernamesRef) {
      batch.set(usernamesRef, {
        uid: newUser.uid,
        email,
        createdAt: admin.firestore.FieldValue.serverTimestamp()
      }, { merge: false });
    }
    await batch.commit();

    // Return DTO
    const dto = await userToDTO(await admin.auth().getUser(newUser.uid));
    return dto;
  }
);

// ---------- B) Resolve username → email for login ----------
export const resolveUsername = onCall(
  { region: REGION, enforceAppCheck: true },
  async (req) => {
    const { identifier } = req.data || {};
    if (!identifier) throw new HttpsError("invalid-argument", "identifier required.");
    const looksLikeEmail = String(identifier).includes("@");
    if (looksLikeEmail) return { email: String(identifier).trim() };

    const username = validateUsername(identifier);
    const doc = await admin.firestore().doc(`usernames/${username}`).get();
    if (!doc.exists) throw new HttpsError("not-found", "No such username.");
    const data = doc.data() || {};
    return { email: data.email || null };
  }
);

// ---------- C) Kids: add/update/list under a parent ----------
export const parentAddKid = onCall(
  { region: REGION, enforceAppCheck: true },
  async (req) => {
    const caller = req.auth?.uid || null;
    if (!caller) throw new HttpsError("unauthenticated", "Sign in required.");

    const { parentUid, kidId, displayName, dob } = req.data || {};
    if (!parentUid || !displayName) throw new HttpsError("invalid-argument", "parentUid and displayName required.");
    if (caller !== parentUid) await ensureIsAdmin(caller); // only admin can add kids for others

    const kidRef = admin.firestore().doc(`families/${parentUid}/kids/${kidId || admin.firestore().collection("_").doc().id}`);
    await kidRef.set(
      { displayName: String(displayName).trim(), dob: dob || null, updatedAt: admin.firestore.FieldValue.serverTimestamp() },
      { merge: true }
    );
    return { kidId: kidRef.id };
  }
);

export const parentListKids = onCall(
  { region: REGION, enforceAppCheck: true },
  async (req) => {
    const caller = req.auth?.uid || null;
    if (!caller) throw new HttpsError("unauthenticated", "Sign in required.");
    const { parentUid } = req.data || {};
    if (!parentUid) throw new HttpsError("invalid-argument", "parentUid required.");
    if (caller !== parentUid) await ensureIsAdmin(caller);

    const qs = await admin.firestore().collection(`families/${parentUid}/kids`).orderBy("displayName").get();
    return qs.docs.map(d => ({ id: d.id, ...(d.data() as any) }));
  }
);
