// functions/src/index.ts
import * as admin from "firebase-admin";
import { onCall, HttpsError } from "firebase-functions/v2/https";

if (!admin.apps.length) admin.initializeApp();

const REGION = "asia-south1";
const USERS_COLLECTION = "users";
const USERNAMES_COLLECTION = "usernames";
const db = admin.firestore();

/* ============================== Helpers ============================== */

async function ensureIsAdmin(uid?: string | null) {
  if (!uid) throw new HttpsError("unauthenticated", "Sign in required.");
  const u = await admin.auth().getUser(uid);
  const role = (u.customClaims as any)?.role;
  if (role !== "admin") throw new HttpsError("permission-denied", "Admins only.");
}

const ALLOWED_ROLES = new Set(["admin", "parent", "teacher", "rm"]);
function ensureRole(role: unknown) {
  if (typeof role !== "string" || !ALLOWED_ROLES.has(role)) {
    throw new HttpsError("invalid-argument", "Invalid role.");
  }
  return role as "admin" | "parent" | "teacher" | "rm";
}

function normalizeEmail(email?: string | null) {
  if (!email) return null;
  return String(email).trim().toLowerCase();
}

function validateUsername(username?: string | null) {
  if (!username) return null;
  const u = String(username).trim().toLowerCase();
  // 3–20 chars; letters, numbers, underscore, dot; first/last alnum; no consecutive dots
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
  const snap = await db.doc(`${USERS_COLLECTION}/${u.uid}`).get();
  const data = snap.exists ? (snap.data() || {}) : {};
  const claims = (u.customClaims as any) || {};
  return {
    uid: u.uid,
    email: u.email ?? null,
    displayName: u.displayName ?? null,
    role: claims.role ?? data.role ?? null,
    phone: data.phone ?? u.phoneNumber ?? null,
    dob: data.dob ?? null,
    disabled: !!u.disabled,
    username: data.username ?? null,
  };
}

/* ============================== Admin: Create User (optional username) ============================== */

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

  if (!email || !password) throw new HttpsError("invalid-argument", "email and password are required.");

  const safeRole = ensureRole(role);
  const normalizedUsername = validateUsername(username);
  const emailLc = normalizeEmail(email);
  const safeName = (displayName ?? "").trim() || undefined;

  // If username provided, do atomic reservation + create in a transaction.
  const newUser = await (async () => {
    if (!normalizedUsername) {
      try {
        return await admin.auth().createUser({ email, password, displayName: safeName });
      } catch (e: any) {
        if (e?.code === "auth/email-already-exists") {
          throw new HttpsError("already-exists", "Email already in use.");
        }
        throw new HttpsError("internal", e?.message || "Failed to create user.");
      }
    }

    const usernameRef = db.doc(`${USERNAMES_COLLECTION}/${normalizedUsername}`);

    return await db.runTransaction(async (tx) => {
      const taken = await tx.get(usernameRef);
      if (taken.exists) throw new HttpsError("already-exists", "Username is taken.");

      let created: admin.auth.UserRecord;
      try {
        created = await admin.auth().createUser({ email, password, displayName: safeName });
      } catch (e: any) {
        if (e?.code === "auth/email-already-exists") {
          throw new HttpsError("already-exists", "Email already in use.");
        }
        throw new HttpsError("internal", e?.message || "Failed to create user.");
      }

      // Reserve mapping
      tx.set(usernameRef, {
        uid: created.uid,
        email: emailLc,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      // Create profile with username mirrored
      tx.set(
        db.doc(`${USERS_COLLECTION}/${created.uid}`),
        {
          phone,
          dob,
          role: safeRole,
          username: normalizedUsername,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      return created;
    });
  })();

  // Set role and force token refresh so clients see claims immediately
  await admin.auth().setCustomUserClaims(newUser.uid, { role: safeRole });
  await admin.auth().revokeRefreshTokens(newUser.uid);

  // Mirror profile if username was NOT handled in the txn branch
  if (!normalizedUsername) {
    await db.doc(`${USERS_COLLECTION}/${newUser.uid}`).set(
      {
        phone,
        dob,
        role: safeRole,
        username: null,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }

  return await userToDTO(await admin.auth().getUser(newUser.uid));
});

/* ============================== Login helper: username → email ============================== */

export const resolveUsername = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const { identifier } = req.data || {};
  if (!identifier) throw new HttpsError("invalid-argument", "identifier required.");

  const looksLikeEmail = String(identifier).includes("@");
  if (looksLikeEmail) return { email: String(identifier).trim() };

  const uname = validateUsername(identifier);
  const doc = await db.doc(`${USERNAMES_COLLECTION}/${uname}`).get();
  if (!doc.exists) throw new HttpsError("not-found", "No such username.");
  const data = doc.data() || {};
  return { email: data.email || null };
});

/* ============================== Parent ↔ Kids ============================== */

export const parentAddKid = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const caller = req.auth?.uid || null;
  if (!caller) throw new HttpsError("unauthenticated", "Sign in required.");

  const { parentUid, kidId, displayName, dob } = req.data || {};
  if (!parentUid || !displayName) throw new HttpsError("invalid-argument", "parentUid and displayName required.");
  if (caller !== parentUid) await ensureIsAdmin(caller); // only admin can add kids for others

  const id = kidId || db.collection("_").doc().id; // generate ID without creating a doc
  const kidRef = db.doc(`families/${parentUid}/kids/${id}`);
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

  const qs = await db.collection(`families/${parentUid}/kids`).orderBy("displayName").get();
  return qs.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
});

/* ============================== Admin: Users (list/role/disable/update) ============================== */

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

export const adminSetRole = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req.auth?.uid);
  const { uid, role } = req.data || {};
  if (!uid || !role) throw new HttpsError("invalid-argument", "uid and role are required.");
  const safeRole = ensureRole(role);

  await admin.auth().setCustomUserClaims(uid, { role: safeRole });
  await admin.auth().revokeRefreshTokens(uid); // force clients to refresh tokens
  await db.doc(`${USERS_COLLECTION}/${uid}`).set(
    { role: safeRole, updatedAt: admin.firestore.FieldValue.serverTimestamp() },
    { merge: true }
  );

  return await userToDTO(await admin.auth().getUser(uid));
});

export const adminDisableUser = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req.auth?.uid);
  const { uid, disabled } = req.data || {};
  if (!uid || typeof disabled !== "boolean") {
    throw new HttpsError("invalid-argument", "uid and disabled(boolean) are required.");
  }
  await admin.auth().updateUser(uid, { disabled });
  await admin.auth().revokeRefreshTokens(uid); // signs out disabled users eventually

  return await userToDTO(await admin.auth().getUser(uid));
});

export const adminUpdateProfile = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req.auth?.uid);
  const { uid, displayName, phone, dob } = req.data || {};
  if (!uid) throw new HttpsError("invalid-argument", "uid required.");

  if (typeof displayName === "string") {
    const safe = displayName.trim();
    await admin.auth().updateUser(uid, { displayName: safe || undefined });
  }

  const patch: Record<string, unknown> = { updatedAt: admin.firestore.FieldValue.serverTimestamp() };
  if (typeof phone === "string") patch.phone = phone.trim() || null;
  if (typeof dob === "string" || dob === null) patch.dob = dob || null;

  await db.doc(`${USERS_COLLECTION}/${uid}`).set(patch, { merge: true });

  return await userToDTO(await admin.auth().getUser(uid));
});

/* ============================== Optional helpers ============================== */

export const adminCheckUsername = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req.auth?.uid);
  const uname = validateUsername(req.data?.username);
  if (!uname) throw new HttpsError("invalid-argument", "username required.");
  const snap = await db.doc(`${USERNAMES_COLLECTION}/${uname}`).get();
  return { available: !snap.exists };
});

export const adminDeleteUser = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req.auth?.uid);
  const { uid } = req.data || {};
  if (!uid) throw new HttpsError("invalid-argument", "uid required.");

  // find mapping
  const mapping = await db.collection(USERNAMES_COLLECTION).where("uid", "==", uid).limit(1).get();

  await db.runTransaction(async (tx) => {
    if (!mapping.empty) tx.delete(mapping.docs[0].ref);
    tx.delete(db.doc(`${USERS_COLLECTION}/${uid}`));
  });

  await admin.auth().deleteUser(uid);
  return { ok: true };
});
