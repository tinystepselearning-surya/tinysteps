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
  if (u.customClaims?.role !== "admin") {
    throw new HttpsError("permission-denied", "Admin only.");
  }
}

const ALLOWED_ROLES = new Set(["admin", "parent", "teacher", "rm"]);
function ensureRole(role) {
  if (typeof role !== "string" || !ALLOWED_ROLES.has(role)) {
    throw new HttpsError("invalid-argument", "Invalid role.");
  }
  return role;
}

function normalizeEmail(email) {
  return (email || "").trim().toLowerCase();
}

function validateUsername(username) {
  if (!username) return null;
  const u = String(username).trim().toLowerCase();
  // 3–20 chars; letters, numbers, underscore, dot; first/last alnum; no consecutive dots
  const re = /^(?!.*\.\.)[a-z0-9](?:[a-z0-9._]{1,18})[a-z0-9]$/;
  if (!re.test(u)) {
    throw new HttpsError(
      "invalid-argument",
      "Invalid username. 3–20 chars: a–z, 0–9, dot, underscore; no edge dots, no double dots."
    );
  }
  const reserved = new Set(["admin", "support", "help", "teacher", "parent", "kid", "rm", "system", "api"]);
  if (reserved.has(u)) throw new HttpsError("already-exists", "That username is reserved.");
  return u;
}

async function userToDTO(u) {
  const snap = await db.doc(`${USERS_COLLECTION}/${u.uid}`).get();
  const data = snap.exists ? (snap.data() || {}) : {};
  const claims = u.customClaims || {};
  return {
    uid: u.uid,
    email: u.email || null,
    displayName: u.displayName || null,
    role: claims.role ?? data.role ?? null,
    phone: data.phone ?? u.phoneNumber ?? null,
    dob: data.dob ?? null,
    disabled: !!u.disabled,
    username: data.username ?? null,
  };
}

/* ---------------- Admin: Create User (optional username) ---------------- */
export const adminCreateUser = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  try {
    await ensureIsAdmin(req);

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
    if (String(password).length < 6) {
      throw new HttpsError("invalid-argument", "Password must be at least 6 characters.");
    }

    const safeRole = ensureRole(role);
    const uname = validateUsername(username);
    const emailLc = normalizeEmail(email);
    const safeName = (displayName ?? "").trim() || undefined;
    const unameRef = uname ? db.doc(`${USERNAMES_COLLECTION}/${uname}`) : null;

    // Reserve username (if any), then create user, then commit docs
    if (unameRef) {
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(unameRef);
        if (snap.exists) throw new HttpsError("already-exists", "Username taken.");
        tx.set(unameRef, { status: "reserved", email: emailLc, reservedAt: FieldValue.serverTimestamp() });
      });
    }

    let record;
    try {
      record = await auth.createUser({
        email: emailLc,
        password,
        displayName: safeName,
        phoneNumber: phone || undefined,
      });

      await auth.setCustomUserClaims(record.uid, { role: safeRole });
      await auth.revokeRefreshTokens(record.uid);

      const userDocRef = db.doc(`${USERS_COLLECTION}/${record.uid}`);
      const batch = db.batch();
      batch.set(
        userDocRef,
        {
          phone,
          dob,
          role: safeRole,
          username: uname ?? null,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      if (unameRef) {
        batch.set(
          unameRef,
          {
            status: "active",
            uid: record.uid,
            email: emailLc,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }
      await batch.commit();

      return await userToDTO(await auth.getUser(record.uid));
    } catch (err) {
      if (unameRef) {
        try { await unameRef.delete(); } catch {}
      }
      const code = err?.code || err?.errorInfo?.code || "";
      if (code === "auth/email-already-exists") throw new HttpsError("already-exists", "Email already in use.");
      if (code === "auth/invalid-password") throw new HttpsError("invalid-argument", "Password must be at least 6 characters.");
      if (code === "auth/invalid-email") throw new HttpsError("invalid-argument", "Invalid email format.");
      if (err instanceof HttpsError) throw err;
      throw new HttpsError("internal", `adminCreateUser failed: ${err?.message || "unknown"}`);
    }
  } catch (outer) {
    if (outer instanceof HttpsError) throw outer;
    console.error("adminCreateUser failed:", outer);
    throw new HttpsError("internal", outer?.message || "Internal error");
  }
});

/* ---------------- Admin: List Users ---------------- */
export const adminListUsers = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  try {
    await ensureIsAdmin(req);
    const { pageToken = undefined } = req.data || {};
    const page = await auth.listUsers(1000, pageToken);
    const users = await Promise.all(page.users.map(userToDTO));
    return { users, nextPageToken: page.pageToken ?? null };
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    console.error("adminListUsers failed:", err);
    throw new HttpsError("internal", err?.message || "Internal error");
  }
});

/* ---------------- Admin: Set Role ---------------- */
export const adminSetRole = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  try {
    await ensureIsAdmin(req);
    const { uid, role } = req.data || {};
    if (!uid || !role) throw new HttpsError("invalid-argument", "uid and role are required.");
    const safeRole = ensureRole(role);

    await auth.setCustomUserClaims(uid, { role: safeRole });
    await auth.revokeRefreshTokens(uid);
    await db.doc(`${USERS_COLLECTION}/${uid}`).set(
      { role: safeRole, updatedAt: FieldValue.serverTimestamp() },
      { merge: true }
    );

    return await userToDTO(await auth.getUser(uid));
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    console.error("adminSetRole failed:", err);
    throw new HttpsError("internal", err?.message || "Internal error");
  }
});

/* ---------------- Admin: Disable/Enable ---------------- */
export const adminDisableUser = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  try {
    await ensureIsAdmin(req);
    const { uid, disabled } = req.data || {};
    if (!uid || typeof disabled !== "boolean") {
      throw new HttpsError("invalid-argument", "uid and disabled required.");
    }
    await auth.updateUser(uid, { disabled });
    // revoke so disabled users get signed out eventually
    await auth.revokeRefreshTokens(uid);
    return await userToDTO(await auth.getUser(uid));
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    console.error("adminDisableUser failed:", err);
    throw new HttpsError("internal", err?.message || "Internal error");
  }
});

/* ---------------- Admin: Update Profile ---------------- */
export const adminUpdateProfile = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  try {
    await ensureIsAdmin(req);
    const { uid, displayName = null, phone = null, dob = null } = req.data || {};
    if (!uid) throw new HttpsError("invalid-argument", "uid required.");

    if (displayName !== null) {
      const safe = String(displayName).trim();
      await auth.updateUser(uid, { displayName: safe || undefined });
    }

    const patch = { updatedAt: FieldValue.serverTimestamp() };
    if (typeof phone === "string") patch.phone = phone.trim() || null;
    if (typeof dob === "string" || dob === null) patch.dob = dob || null;

    await db.doc(`${USERS_COLLECTION}/${uid}`).set(patch, { merge: true });
    return await userToDTO(await auth.getUser(uid));
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    console.error("adminUpdateProfile failed:", err);
    throw new HttpsError("internal", err?.message || "Internal error");
  }
});

/* ---------------- Admin: Delete User (+username cleanup) ---------------- */
export const adminDeleteUser = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  try {
    await ensureIsAdmin(req);
    const { uid } = req.data || {};
    if (!uid) throw new HttpsError("invalid-argument", "uid required.");

    const mapping = await db.collection(USERNAMES_COLLECTION).where("uid", "==", uid).limit(1).get();

    await db.runTransaction(async (tx) => {
      if (!mapping.empty) tx.delete(mapping.docs[0].ref);
      tx.delete(db.doc(`${USERS_COLLECTION}/${uid}`));
    });

    await auth.deleteUser(uid);
    return { ok: true };
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    console.error("adminDeleteUser failed:", err);
    throw new HttpsError("internal", err?.message || "Internal error");
  }
});

/* ---------------- Parent ↔ Kids ---------------- */
export const parentAddKid = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  try {
    requireAuth(req);
    const caller = req.auth.uid;
    const { parentUid, kidId, displayName, dob } = req.data || {};
    if (!parentUid || !displayName) throw new HttpsError("invalid-argument", "parentUid and displayName required.");

    if (caller !== parentUid) {
      // only admin may add kids for someone else
      await ensureIsAdmin(req);
    }

    const id = kidId || db.collection("_").doc().id; // generate ID
    const kidRef = db.doc(`families/${parentUid}/kids/${id}`);
    await kidRef.set(
      {
        displayName: String(displayName).trim(),
        dob: dob || null,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    return { kidId: id };
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    console.error("parentAddKid failed:", err);
    throw new HttpsError("internal", err?.message || "Internal error");
  }
});

export const parentListKids = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  try {
    requireAuth(req);
    const caller = req.auth.uid;
    const { parentUid } = req.data || {};
    if (!parentUid) throw new HttpsError("invalid-argument", "parentUid required.");

    if (caller !== parentUid) {
      await ensureIsAdmin(req);
    }

    const qs = await db.collection(`families/${parentUid}/kids`).orderBy("displayName").get();
    return qs.docs.map((d) => ({ id: d.id, ...(d.data() || {}) }));
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    console.error("parentListKids failed:", err);
    throw new HttpsError("internal", err?.message || "Internal error");
  }
});

/* ---------------- Login helper: username → email ---------------- */
export const resolveUsername = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  try {
    const { identifier } = req.data || {};
    if (!identifier) throw new HttpsError("invalid-argument", "identifier required.");

    if (String(identifier).includes("@")) {
      return { email: String(identifier).trim() };
    }

    const uname = validateUsername(identifier);
    const doc = await db.doc(`${USERNAMES_COLLECTION}/${uname}`).get();
    if (!doc.exists) throw new HttpsError("not-found", "No such username.");
    return { email: doc.data()?.email || null };
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    console.error("resolveUsername failed:", err);
    throw new HttpsError("internal", err?.message || "Internal error");
  }
});
