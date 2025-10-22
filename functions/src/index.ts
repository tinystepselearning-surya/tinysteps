// functions/src/index.ts
import * as admin from "firebase-admin";
import {
  onCall,
  HttpsError
} from "firebase-functions/v2/https";

if (!admin.apps.length) admin.initializeApp();

const REGION = "asia-south1";
const USERS_COLLECTION = "users"; // Firestore doc for profile extras like phone/dob/role

// ---------- helpers ----------
async function ensureIsAdmin(uid?: string | null) {
  if (!uid) throw new HttpsError("unauthenticated", "Sign in required.");
  const u = await admin.auth().getUser(uid);
  const role = (u.customClaims as any)?.role;
  if (role !== "admin") throw new HttpsError("permission-denied", "Admins only.");
}

function slurpProfileDocData(d: FirebaseFirestore.DocumentSnapshot) {
  const data = d.exists ? d.data() || {} : {};
  return {
    phone: data?.phone ?? null,
    dob: data?.dob ?? null,
    role: data?.role ?? null, // we also store role in Firestore for filtering; source of truth is customClaims
  };
}

async function userToDTO(u: admin.auth.UserRecord) {
  const doc = await admin.firestore().doc(`${USERS_COLLECTION}/${u.uid}`).get();
  const extras = slurpProfileDocData(doc);
  const cc = (u.customClaims as any) || {};
  const roleFromClaims = cc.role ?? null;

  return {
    uid: u.uid,
    email: u.email ?? null,
    displayName: u.displayName ?? null,
    phone: extras.phone ?? u.phoneNumber ?? null,
    dob: extras.dob ?? null,
    role: roleFromClaims ?? extras.role ?? null,
    disabled: !!u.disabled
  };
}

// ---------- 1) List users (with pagination) ----------
export const adminListUsers = onCall(
  { region: REGION, enforceAppCheck: true },
  async (req) => {
    await ensureIsAdmin(req.auth?.uid);

    const pageToken = (req.data?.pageToken ?? null) as string | null;

    const { users, pageToken: nextPageToken } = await admin.auth().listUsers(1000, pageToken || undefined);

    // Get Firestore extras in parallel
    const dtos = await Promise.all(users.map(userToDTO));

    return {
      users: dtos,
      nextPageToken: nextPageToken || null
    };
  }
);

// ---------- 2) Create user (displayName, email, password, role, phone, dob) ----------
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
      dob = null
    } = req.data || {};

    if (!email || !password) {
      throw new HttpsError("invalid-argument", "email and password are required.");
    }

    const newUser = await admin.auth().createUser({
      email,
      password,
      displayName: displayName || undefined
    });

    // set role as a custom claim
    await admin.auth().setCustomUserClaims(newUser.uid, { role });

    // store extra fields in Firestore
    await admin.firestore().doc(`${USERS_COLLECTION}/${newUser.uid}`).set(
      { phone, dob, role },
      { merge: true }
    );

    const dto = await userToDTO(await admin.auth().getUser(newUser.uid));
    return dto;
  }
);

// ---------- 3) Set role (custom claim) ----------
export const adminSetRole = onCall(
  { region: REGION, enforceAppCheck: true },
  async (req) => {
    await ensureIsAdmin(req.auth?.uid);

    const { uid, role } = req.data || {};
    if (!uid || !role) throw new HttpsError("invalid-argument", "uid and role are required.");

    // Update custom claims
    await admin.auth().setCustomUserClaims(uid, { role });

    // Mirror in Firestore (optional but handy for filters)
    await admin.firestore().doc(`${USERS_COLLECTION}/${uid}`).set({ role }, { merge: true });

    return { ok: true };
  }
);

// ---------- 4) Disable/Enable user ----------
export const adminDisableUser = onCall(
  { region: REGION, enforceAppCheck: true },
  async (req) => {
    await ensureIsAdmin(req.auth?.uid);

    const { uid, disabled } = req.data || {};
    if (!uid || typeof disabled !== "boolean") {
      throw new HttpsError("invalid-argument", "uid and disabled(boolean) required.");
    }

    await admin.auth().updateUser(uid, { disabled });
    return { ok: true };
  }
);

// ---------- 5) Update profile (displayName, phone, dob) ----------
export const adminUpdateProfile = onCall(
  { region: REGION, enforceAppCheck: true },
  async (req) => {
    await ensureIsAdmin(req.auth?.uid);

    const { uid, displayName, phone, dob } = req.data || {};
    if (!uid) throw new HttpsError("invalid-argument", "uid is required.");

    if (typeof displayName === "string" && displayName.trim()) {
      await admin.auth().updateUser(uid, { displayName: displayName.trim() });
    }

    const patch: Record<string, any> = {};
    if (typeof phone === "string") patch.phone = phone.trim();
    if (typeof dob === "string") patch.dob = dob;

    if (Object.keys(patch).length) {
      await admin.firestore().doc(`${USERS_COLLECTION}/${uid}`).set(patch, { merge: true });
    }

    return { ok: true };
  }
);
