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
  const role = (u.customClaims as Record<string, unknown> | null)?.role;
  if (role !== "admin") throw new HttpsError("permission-denied", "Admins only.");
}

const ALLOWED_ROLES = new Set(["admin", "parent", "teacher", "rm"] as const);
type AllowedRole = "admin" | "parent" | "teacher" | "rm";

function ensureRole(role: unknown): AllowedRole {
  if (typeof role !== "string" || !ALLOWED_ROLES.has(role as AllowedRole)) {
    throw new HttpsError("invalid-argument", "Invalid role.");
  }
  return role as AllowedRole;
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
  const claims = (u.customClaims as Record<string, unknown>) || {};
  return {
    uid: u.uid,
    email: u.email ?? null,
    displayName: u.displayName ?? null,
    role: (claims.role as AllowedRole | null) ?? (data as any).role ?? null,
    phone: (data as any).phone ?? u.phoneNumber ?? null,
    dob: (data as any).dob ?? null,
    disabled: !!u.disabled,
    username: (data as any).username ?? null,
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
  } = (req.data ?? {}) as {
    displayName?: string;
    email?: string;
    password?: string;
    role?: string;
    phone?: string | null;
    dob?: string | null;
    username?: string | null;
  };

  if (!email || !password) {
    throw new HttpsError("invalid-argument", "email and password are required.");
  }

  const safeRole = ensureRole(role);
  const normalizedUsername = validateUsername(username);
  const emailLc = normalizeEmail(email);

  // If username provided, do atomic reservation + create in a transaction.
  const newUser = await (async () => {
    if (!normalizedUsername) {
      try {
        // Build CreateRequest without undefined fields (exactOptionalPropertyTypes)
        const createReq: admin.auth.CreateRequest = { email, password };
        if (typeof displayName !== "undefined") {
          const trimmed = typeof displayName === "string" ? displayName.trim() : "";
          createReq.displayName = trimmed ? trimmed : null; // string|null
        }
        return await admin.auth().createUser(createReq);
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
        const createReq: admin.auth.CreateRequest = { email, password };
        if (typeof displayName !== "undefined") {
          const trimmed = typeof displayName === "string" ? displayName.trim() : "";
          createReq.displayName = trimmed ? trimmed : null; // string|null
        }
        created = await admin.auth().createUser(createReq);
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
  const { identifier } = (req.data ?? {}) as { identifier?: string };
  if (!identifier) throw new HttpsError("invalid-argument", "identifier required.");

  const looksLikeEmail = String(identifier).includes("@");
  if (looksLikeEmail) return { email: String(identifier).trim() };

  const uname = validateUsername(identifier);
  if (!uname) throw new HttpsError("invalid-argument", "username required.");
  const doc = await db.doc(`${USERNAMES_COLLECTION}/${uname}`).get();
  if (!doc.exists) throw new HttpsError("not-found", "No such username.");
  const data = doc.data() || {};
  return { email: (data as any).email || null };
});

/* ============================== Parent ↔ Kids ============================== */

export const parentAddKid = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const caller = req.auth?.uid || null;
  if (!caller) throw new HttpsError("unauthenticated", "Sign in required.");

  const { parentUid, kidId, displayName, dob } = (req.data ?? {}) as {
    parentUid?: string;
    kidId?: string | null;
    displayName?: string;
    dob?: string | null;
  };

  if (!parentUid || !displayName) {
    throw new HttpsError("invalid-argument", "parentUid and displayName required.");
  }
  if (caller !== parentUid) await ensureIsAdmin(caller); // only admin can add kids for others

  const id = kidId || db.collection("_").doc().id; // generate ID without creating a doc
  const kidRef = db.doc(`families/${parentUid}/kids/${id}`);
  await kidRef.set(
    {
      displayName: String(displayName).trim(),
      dob: dob ?? null,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
  return { kidId: id };
});

export const parentListKids = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const caller = req.auth?.uid || null;
  if (!caller) throw new HttpsError("unauthenticated", "Sign in required.");

  const { parentUid } = (req.data ?? {}) as { parentUid?: string };
  if (!parentUid) throw new HttpsError("invalid-argument", "parentUid required.");
  if (caller !== parentUid) await ensureIsAdmin(caller);

  const qs = await db.collection(`families/${parentUid}/kids`).orderBy("displayName").get();
  return qs.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }));
});

/* ============================== Admin: Users (list/role/disable/update) ============================== */

export const adminListUsers = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req.auth?.uid);
  const { pageToken } = (req.data ?? {}) as { pageToken?: string };

  const page = await admin.auth().listUsers(1000, pageToken);
  const users = await Promise.all(page.users.map(userToDTO));

  return {
    users,
    nextPageToken: page.pageToken ?? null,
  };
});

export const adminSetRole = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req.auth?.uid);
  const { uid, role } = (req.data ?? {}) as { uid?: string; role?: string };
  if (!uid || !role) throw new HttpsError("invalid-argument", "uid and role are required.");
  const uidReq = uid as string;
  const safeRole = ensureRole(role);

  await admin.auth().setCustomUserClaims(uidReq, { role: safeRole });
  await admin.auth().revokeRefreshTokens(uidReq); // force clients to refresh tokens
  await db.doc(`${USERS_COLLECTION}/${uidReq}`).set(
    { role: safeRole, updatedAt: admin.firestore.FieldValue.serverTimestamp() },
    { merge: true }
  );

  return await userToDTO(await admin.auth().getUser(uidReq));
});

export const adminDisableUser = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req.auth?.uid);
  const { uid, disabled } = (req.data ?? {}) as { uid?: string; disabled?: boolean };
  if (!uid || typeof disabled !== "boolean") {
    throw new HttpsError("invalid-argument", "uid and disabled(boolean) are required.");
  }
  const uidReq = uid as string;

  await admin.auth().updateUser(uidReq, { disabled });
  await admin.auth().revokeRefreshTokens(uidReq); // signs out disabled users eventually

  return await userToDTO(await admin.auth().getUser(uidReq));
});

export const adminUpdateProfile = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req.auth?.uid);
  const { uid, displayName, phone, dob } = (req.data ?? {}) as {
    uid?: string;
    displayName?: string | null;
    phone?: string | null;
    dob?: string | null;
  };
  if (!uid) throw new HttpsError("invalid-argument", "uid required.");
  const uidReq = uid as string;

  // Build UpdateRequest safely (no undefined for string|null fields when present)
  const update: admin.auth.UpdateRequest = {};
  if (typeof displayName !== "undefined") {
    const trimmed = typeof displayName === "string" ? displayName.trim() : "";
    update.displayName = trimmed ? trimmed : null; // string | null
  }
  // If you decide to add photoURL/phoneNumber later, follow the same pattern:
  // if (typeof photoURL !== "undefined") update.photoURL = photoURL?.trim() || null;

  if (Object.keys(update).length > 0) {
    await admin.auth().updateUser(uidReq, update);
  }

  const patch: Record<string, unknown> = {
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  };
  if (typeof phone !== "undefined") patch.phone = (phone ?? "").trim() || null;
  if (typeof dob !== "undefined") patch.dob = dob ?? null;

  await db.doc(`${USERS_COLLECTION}/${uidReq}`).set(patch, { merge: true });

  return await userToDTO(await admin.auth().getUser(uidReq));
});

/* ============================== Optional helpers ============================== */

export const adminCheckUsername = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req.auth?.uid);
  const uname = validateUsername((req.data ?? {}).username);
  if (!uname) throw new HttpsError("invalid-argument", "username required.");
  const snap = await db.doc(`${USERNAMES_COLLECTION}/${uname}`).get();
  return { available: !snap.exists };
});

export const adminDeleteUser = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req.auth?.uid);
  const { uid } = (req.data ?? {}) as { uid?: string };
  if (!uid) throw new HttpsError("invalid-argument", "uid required.");
  const uidReq = uid as string;

 // find mapping
const mapping = await db.collection(USERNAMES_COLLECTION)
  .where("uid", "==", uidReq)
  .limit(1)
  .get();

await db.runTransaction(async (tx) => {
  // Safely access the first doc
  const first = mapping.docs.length > 0 ? mapping.docs[0] : null;
  if (first) {
    tx.delete(first.ref);
  }
  tx.delete(db.doc(`${USERS_COLLECTION}/${uidReq}`));
});
