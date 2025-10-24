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

function normalizeEmail(email) {
  return (email || "").trim().toLowerCase();
}

function validateUsername(username) {
  if (!username) return null;
  const u = String(username).trim().toLowerCase();
  const re = /^(?!.*\.\.)[a-z0-9](?:[a-z0-9._]{1,18})[a-z0-9]$/; // 3–20 total, edges alnum, dots/underscores allowed inside, no ".."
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

/* ---------------- Admin: Create User (safe sequence, no Auth in tx) ---------------- */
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
      username,
    } = req.data || {};

    if (!email || !password) {
      throw new HttpsError("invalid-argument", "email and password are required.");
    }
    if (String(password).length < 6) {
      throw new HttpsError("invalid-argument", "Password must be at least 6 characters.");
    }

    const uname = username ? validateUsername(username) : null;
    const emailLc = normalizeEmail(email);
    const unameRef = uname ? db.doc(`${USERNAMES_COLLECTION}/${uname}`) : null;

    // 1) Reserve username (if any)
    if (unameRef) {
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(unameRef);
        if (snap.exists) throw new HttpsError("already-exists", "Username taken.");
        tx.set(unameRef, {
          status: "reserved",
          email: emailLc,
          reservedAt: FieldValue.serverTimestamp(),
        });
      });
    }

    let record = null;
    try {
      // 2) Create Auth user
      record = await auth.createUser({
        email: emailLc,
        password,
        displayName: displayName || undefined,
        phoneNumber: phone || undefined,
      });

      // 3) Set custom claims + revoke tokens
      await auth.setCustomUserClaims(record.uid, { role });
      await auth.revokeRefreshTokens(record.uid);

      // 4) Write profile + activate username
      const userDocRef = db.doc(`${USERS_COLLECTION}/${record.uid}`);
      const batch = db.batch();
      batch.set(
        userDocRef,
        {
          phone,
          dob,
          role,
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

      // 5) Return DTO
      return await userToDTO(await auth.getUser(record.uid));
    } catch (err) {
      // rollback username reservation if needed
      if (unameRef) {
        try {
          await unameRef.delete();
        } catch {
          /* ignore */
        }
      }

      const code = err?.code || err?.errorInfo?.code || "";
      const msg = err?.message || code || "unknown";

      if (code === "auth/email-already-exists") {
        throw new HttpsError("already-exists", "Email already in use.");
      }
      if (code === "auth/invalid-password") {
        throw new HttpsError("invalid-argument", "Password must be at least 6 characters.");
      }
      if (code === "auth/invalid-email") {
        throw new HttpsError("invalid-argument", "Invalid email format.");
      }
      if (code === "auth/uid-already-exists") {
        throw new HttpsError("already-exists", "User already exists.");
      }
      if (err instanceof HttpsError) throw err;

      throw new HttpsError("internal", `adminCreateUser failed: ${msg}`);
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

    await auth.setCustomUserClaims(uid, { role });
    await auth.revokeRefreshTokens(uid);
    await db
      .doc(`${USERS_COLLECTION}/${uid}`)
      .set({ role, updatedAt: FieldValue.serverTimestamp() }, { merge: true });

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
      await auth.updateUser(uid, { displayName });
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

    const mapping = await db
      .collection(USERNAMES_COLLECTION)
      .where("uid", "==", uid)
      .limit(1)
      .get();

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

/* ---------------- TEMPORARY: grant admin once (REMOVE after first use) ---------------- */
export const grantAdminOnce = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  try {
    if (!req.auth) throw new HttpsError("unauthenticated", "Sign in required.");

    const owner = "thotasuryaprakash93@gmail.com";
    const emailInToken = String(req.auth.token?.email || "").toLowerCase();

    // Fallback if email missing in token
    const email =
      emailInToken ||
      (await (async () => {
        try {
          const u = await auth.getUser(req.auth.uid);
          return String(u.email || "").toLowerCase();
        } catch {
          return "";
        }
      })());

    if (email !== owner.toLowerCase()) {
      throw new HttpsError("permission-denied", "Owner only.");
    }

    await auth.setCustomUserClaims(req.auth.uid, { role: "admin" });
    await auth.revokeRefreshTokens(req.auth.uid);
    return { ok: true };
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    console.error("grantAdminOnce failed:", err);
    throw new HttpsError("internal", err?.message || "Internal error");
  }
});
