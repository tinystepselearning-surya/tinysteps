// functions/src/index.ts
import * as admin from "firebase-admin";
import { onCall, HttpsError } from "firebase-functions/v2/https";

if (!admin.apps.length) admin.initializeApp();

const REGION = "asia-south1";
const USERS_COLLECTION = "users";
const USERNAMES_COLLECTION = "usernames";

// ---------- helpers ----------
async function ensureIsAdmin(uid?: string | null) {
  if (!uid) throw new HttpsError("unauthenticated", "Sign in required.");
  const u = await admin.auth().getUser(uid);
  const role = (u.customClaims as any)?.role;
  if (role !== "admin") throw new HttpsError("permission-denied", "Admins only.");
}

function normalizeEmail(email?: string | null) {
  if (!email) return null;
  return String(email).trim().toLowerCase();
}

function validateUsername(username?: string | null) {
  if (!username) return null;
  const u = String(username).trim().toLowerCase();
  // 3–20 chars; letters, numbers, underscore, dot; first/last must be alnum; no consecutive dots
  const re = /^(?!.*\.\.)[a-z0-9](?:[a-z0-9._]{1,18})[a-z0-9]$/;
  if (!re.test(u)) {
    throw new HttpsError(
      "invalid-argument",
      "Invalid username. Use 3–20 chars: a–z, 0–9, dot, underscore. No leading/trailing dots, no double dots."
    );
  }
  const reserved = new Set(["admin", "support", "help", "teacher", "parent", "kid", "rm", "system", "api"]);
  if (reserved.has(u)) {
    throw new HttpsError("already-exists", "That username is reserved.");
  }
  return u;
}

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
    disabled: !!u.disabled,
  };
}

// ---------- A) Create user WITH optional username (atomic) ----------
export const adminCreateUser = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req.auth?.uid);

  const {
    displayName,
    email,
    password,
    role = "parent",
    phone = null,
    dob = null,
    username, // optional
  } = req.data || {};

  if (!email || !password) {
    throw new HttpsError("invalid-argument", "email and password are required.");
  }

  const normalizedUsername = validateUsername(username);
  const emailLc = normalizeEmail(email);
  const db = admin.firestore();

  // If a username is supplied, perform an atomic reservation + create flow.
  const newUser = await (async () => {
    if (!normalizedUsername) {
      // simple path: no username
      return await admin.auth().createUser({
        email,
        password,
        displayName: (displayName || "").trim() || undefined,
      });
    }

    const usernameRef = db.doc(`${USERNAMES_COLLECTION}/${normalizedUsername}`);

    // Transaction guarantees uniqueness and creates user + mapping safely
    return await db.runTransaction(async (tx) => {
      const snap = await tx.get(usernameRef);
      if (snap.exists) {
        throw new HttpsError("already-exists", "Username is taken.");
      }

      // Create user first (outside tx would be OK too; we keep logic bundled)
      const created = await admin.auth().createUser({
        email,
        password,
        displayName: (displayName || "").trim() || undefined,
      });

      // Reserve mapping
      tx.set(usernameRef, {
        uid: created.uid,
        email: emailLc,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      // Basic profile doc
      tx.set(
        db.doc(`${USERS_COLLECTION}/${created.uid}`),
        { phone, dob, role, createdAt: admin.firestore.FieldValue.serverTimestamp() },
        { merge: true }
      );

      return created;
    });
  })();

  // Set role in custom claims
  await admin.auth().setCustomUserClaims(newUser.uid, { role });
  // Force clients to refresh tokens to see the new claim immediately
  await admin.auth().revokeRefreshTokens(newUser.uid);

  // Ensure profile doc exists even when no username path
  await db
    .doc(`${USERS_COLLECTION}/${newUser.uid}`)
    .set(
      { phone, dob, role, createdAt: admin.firestore.FieldValue.serverTimestamp() },
      { merge: true }
    );

  // Return DTO
  const dto = await userToDTO(await admin.auth().getUser(newUser.uid));
  return dto;
});

// ---------- B) Resolve username → email for login ----------
export const resolveUsername = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const { identifier } = req.data || {};
  if (!identifier) throw new HttpsError("invalid-argument", "identifier required.");

  const looksLikeEmail = String(identifier).includes("@");
  if (looksLikeEmail) return { email: String(identifier).trim() };

  const username = validateUsername(identifier);
  const doc = await admin.firestore().doc(`${USERNAMES_COLLECTION}/${username}`).get();
  if (!doc.exists) throw new HttpsError("not-found", "No such username.");
  const data = doc.data() || {};
  return { email: data.email || null };
});

// ---------- C) Kids: add/update/list under a parent ----------
export const parentAddKid = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const caller = req.auth?.uid || null;
  if (!caller) throw new HttpsError("unauthenticated", "Sign in required.");

  const { parentUid, kidId, displayName, dob } = req.data || {};
  if (!parentUid || !displayName) throw new HttpsError("invalid-argument", "parentUid and displayName required.");
  if (caller !== parentUid) await ensureIsAdmin(caller); // only admin can add kids for others

  const id = kidId || admin.firestore().collection("_").doc().id;
  const kidRef = admin.firestore().doc(`families/${parentUid}/kids/${id}`);
  await kidRef.set(
    {
      displayName: String(displayName).trim(),
      dob: dob || null,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
  return { kidId: id };
});

export const parentListKids = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const caller = req.auth?.uid || null;
  if (!caller) throw new HttpsError("unauthenticated", "Sign in required.");
  const { parentUid } = req.data || {};
  if (!parentUid) throw new HttpsError("invalid-argument", "parentUid required.");
  if (caller !== parentUid) await ensureIsAdmin(caller);

  const qs = await admin
    .firestore()
    .collection(`families/${parentUid}/kids`)
    .orderBy("displayName")
    .get();
  return qs.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
});

// ---------- D) List users (paginated) ----------
export const adminListUsers = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req.auth?.uid);
  const { pageToken = undefined } = req.data || {};

  const page = await admin.auth().listUsers(1000, pageToken);
  const users = await Promise.all(page.users.map(userToDTO));

  return {
    users,
    nextPageToken: page.pageToken ?? null,
  };
});

// ---------- E) Set role ----------
export const adminSetRole = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req.auth?.uid);
  const { uid, role } = req.data || {};
  if (!uid || !role) throw new HttpsError("invalid-argument", "uid and role are required.");

  await admin.auth().setCustomUserClaims(uid, { role });
  await admin.auth().revokeRefreshTokens(uid); // force refresh
  await admin.firestore().doc(`${USERS_COLLECTION}/${uid}`).set({ role, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });

  const dto = await userToDTO(await admin.auth().getUser(uid));
  return dto;
});

// ---------- F) Disable / enable user ----------
export const adminDisableUser = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req.auth?.uid);
  const { uid, disabled } = req.data || {};
  if (!uid || typeof disabled !== "boolean") {
    throw new HttpsError("invalid-argument", "uid and disabled(boolean) are required.");
  }
  await admin.auth().updateUser(uid, { disabled });
  await admin.auth().revokeRefreshTokens(uid); // force refresh/sign-out if disabled

  const dto = await userToDTO(await admin.auth().getUser(uid));
  return dto;
});

// ---------- G) Update profile (displayName in Auth; phone/dob in Firestore) ----------
export const adminUpdateProfile = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req.auth?.uid);
  const { uid, displayName, phone, dob } = req.data || {};
  if (!uid) throw new HttpsError("invalid-argument", "uid required.");

  if (typeof displayName === "string") {
    const safeName = displayName.trim();
    await admin.auth().updateUser(uid, { displayName: safeName || undefined });
  }

  const patch: Record<string, unknown> = { updatedAt: admin.firestore.FieldValue.serverTimestamp() };
  if (typeof phone === "string") patch.phone = phone.trim() || null;
  if (typeof dob === "string" || dob === null) patch.dob = dob || null;

  await admin.firestore().doc(`${USERS_COLLECTION}/${uid}`).set(patch, { merge: true });

  const dto = await userToDTO(await admin.auth().getUser(uid));
  return dto;
});

/* ============================== OPTIONAL HELPERS ============================== */

// Check if a username is available (for UI live validation if you want it)
export const adminCheckUsername = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req.auth?.uid);
  const username = validateUsername(req.data?.username);
  if (!username) throw new HttpsError("invalid-argument", "username required.");
  const snap = await admin.firestore().doc(`${USERNAMES_COLLECTION}/${username}`).get();
  return { available: !snap.exists };
});

// Delete a user and cleanup username mapping (if any)
export const adminDeleteUser = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req.auth?.uid);
  const { uid } = req.data || {};
  if (!uid) throw new HttpsError("invalid-argument", "uid required.");

  const db = admin.firestore();
  const user = await admin.auth().getUser(uid);

  // Find username mapping (if any)
  const mapping = await db.collection(USERNAMES_COLLECTION).where("uid", "==", uid).limit(1).get();
  await db.runTransaction(async (tx) => {
    if (!mapping.empty) {
      tx.delete(mapping.docs[0].ref);
    }
    tx.delete(db.doc(`${USERS_COLLECTION}/${uid}`));
  });

  await admin.auth().deleteUser(uid);
  return { ok: true, email: user.email ?? null };
});
