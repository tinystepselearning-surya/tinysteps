import { initializeApp } from "firebase-admin/app";
import {
  getAuth,
  type CreateRequest,
  type UpdateRequest,
  type UserRecord,
} from "firebase-admin/auth";
import {
  FieldValue,
  getFirestore,
  type DocumentReference,
  type FieldValue as FirestoreFieldValue,
  type Transaction,
} from "firebase-admin/firestore";
import {
  HttpsError,
  onCall,
  type CallableRequest,
} from "firebase-functions/v2/https";

type Role = "admin" | "parent" | "teacher" | "rm" | "kid";
type Course =
  | "Early Phonics"
  | "Advanced Phonics"
  | "Phonics Foundations"
  | "Grammar Level 1"
  | "Grammar Level 2"
  | "Public Speaking Level 1"
  | "Public Speaking Level 2";

type CallableRequestWithAuth<T> = CallableRequest<T> & {
  auth: NonNullable<CallableRequest<T>["auth"]>;
};

type UsernameDoc = {
  uid: string;
  email?: string | null;
  createdAt?: FirestoreFieldValue;
  updatedAt?: FirestoreFieldValue;
};

type UserDoc = {
  email?: string | null;
  displayName?: string | null;
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  dob?: string | null;
  role?: Role | null;
  username?: string | null;
  usernameLower?: string | null;
  createdAt?: FirestoreFieldValue;
  updatedAt?: FirestoreFieldValue;
};

type KidDoc = {
  displayName: string;
  dob?: string | null;
  enrolledCourses?: Course[];
  activeCourses?: Course[];
  admissionNumber: string;
  createdAt?: FirestoreFieldValue;
  updatedAt?: FirestoreFieldValue;
};

type AdminCreateUserRequest = {
  displayName?: string | null;
  email?: string;
  password?: string;
  role?: Role;
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  dob?: string | null;
  username?: string | null;
  students?: StudentInput[] | null;
};

type AdminSetRoleRequest = {
  uid?: string;
  role?: Role | string;
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
};

type AdminDisableUserRequest = {
  uid?: string;
  disabled?: boolean;
};

type AdminUpdateProfileRequest = {
  uid?: string;
  displayName?: string | null;
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  dob?: string | null;
};

type ParentAddKidRequest = {
  parentUid?: string;
  kidId?: string;
  displayName?: string;
  dob?: string | null;
  enrolledCourses?: Course[] | null;
  activeCourses?: Course[] | null;
  admissionNumber?: string | null;
};

type ParentListKidsRequest = {
  parentUid?: string;
};

type StudentInput = {
  displayName?: string;
  dob?: string | null;
  enrolledCourses?: Course[] | null;
  activeCourses?: Course[] | null;
};

type SanitizedStudent = {
  displayName: string;
  dob: string | null;
  enrolledCourses: Course[];
  activeCourses: Course[];
};

type ResolveUsernameRequest = {
  identifier?: string;
};

type AdminListUsersRequest = {
  pageSize?: unknown;
  pageToken?: unknown;
};

type AdminListUsersResponse = {
  users: UserDto[];
  nextPageToken?: string;
};

type UserDto = {
  uid: string;
  email: string | null;
  displayName: string | null;
  firstName: string | null;
  middleName: string | null;
  lastName: string | null;
  role: Role | null;
  phone: string | null;
  dob: string | null;
  disabled: boolean;
  username: string | null;
  usernameLower: string | null;
};

initializeApp();
const db = getFirestore();
const auth = getAuth();

const REGION = "asia-south1";
const USERS_COLLECTION = "users";
const USERNAMES_COLLECTION = "usernames";
const ADMISSIONS_COLLECTION = "admissions";
const META_COLLECTION = "meta";
const ADMISSION_COUNTER_DOC = `${META_COLLECTION}/admissionCounter`;
const ADMISSION_COUNTER_FIELD = "next";
const ADMISSION_PREFIX = "TS";
const ADMISSION_PAD = 5;
const COURSE_VALUES: readonly Course[] = [
  "Early Phonics",
  "Advanced Phonics",
  "Phonics Foundations",
  "Grammar Level 1",
  "Grammar Level 2",
  "Public Speaking Level 1",
  "Public Speaking Level 2",
];
const COURSE_SET: ReadonlySet<Course> = new Set(COURSE_VALUES);

const ALLOWED_ROLES: ReadonlySet<Role> = new Set(["admin", "parent", "teacher", "rm", "kid"]);

function requireAuth<T>(req: CallableRequest<T>): asserts req is CallableRequestWithAuth<T> {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign-in required.");
}

async function ensureIsAdmin<T>(req: CallableRequest<T>): Promise<void> {
  requireAuth(req);
  const uid = req.auth.uid;
  const user = await auth.getUser(uid);
  if (user.customClaims?.role !== "admin") {
    throw new HttpsError("permission-denied", "Admin only.");
  }
}

function ensureRole(role: unknown): Role {
  if (typeof role !== "string") {
    throw new HttpsError("invalid-argument", "Invalid role.");
  }
  if (!ALLOWED_ROLES.has(role as Role)) {
    throw new HttpsError("invalid-argument", "Invalid role.");
  }
  return role as Role;
}

function normalizeEmail(email: unknown): string {
  return String(email ?? "").trim().toLowerCase();
}

function normalizeName(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  const trimmed = String(value).trim();
  return trimmed ? trimmed : null;
}

function buildDisplayName(
  firstName: string | null,
  middleName: string | null,
  lastName: string | null
): string | null {
  const parts = [firstName, middleName, lastName].filter((part): part is string => Boolean(part));
  return parts.length ? parts.join(" ") : null;
}

function normalizeDob(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  const trimmed = String(value).trim();
  return trimmed || null;
}

function normalizeCourseList(values: unknown): Course[] {
  if (!Array.isArray(values)) {
    return [];
  }
  const set = new Set<Course>();
  for (const entry of values) {
    if (typeof entry !== "string") continue;
    const trimmed = entry.trim() as Course;
    if (!trimmed) continue;
    if (!COURSE_SET.has(trimmed)) continue;
    set.add(trimmed);
  }
  return Array.from(set);
}

function formatAdmissionNumber(num: number): string {
  const padded = num.toString().padStart(ADMISSION_PAD, "0");
  return `${ADMISSION_PREFIX}${padded}`;
}

function validateUsername(
  username: unknown
): { username: string; usernameLower: string } | null {
  if (username === undefined || username === null) {
    return null;
  }
  const raw = String(username).trim();
  if (!raw) {
    return null;
  }
  const re = /^[a-zA-Z0-9._-]{3,24}$/;
  if (!re.test(raw)) {
    throw new HttpsError(
      "invalid-argument",
      "Username must be 3–24 chars [a-zA-Z0-9._-]."
    );
  }
  return { username: raw, usernameLower: raw.toLowerCase() };
}

async function userToDTO(user: UserRecord): Promise<UserDto> {
  const snap = await db.doc(`${USERS_COLLECTION}/${user.uid}`).get();
  const data = (snap.exists ? (snap.data() as UserDoc) : {}) as UserDoc;
  const claims = (user.customClaims ?? {}) as { role?: Role | null };
  return {
    uid: user.uid,
    email: user.email ?? null,
    displayName: user.displayName ?? null,
    firstName: data.firstName ?? null,
    middleName: data.middleName ?? null,
    lastName: data.lastName ?? null,
    role: claims.role ?? data.role ?? null,
    phone: data.phone ?? user.phoneNumber ?? null,
    dob: data.dob ?? null,
    disabled: Boolean(user.disabled),
    username: data.username ?? null,
    usernameLower: data.usernameLower ?? null,
  };
}

function serverTimestamp(): FirestoreFieldValue {
  return FieldValue.serverTimestamp();
}

function admissionCounterRef() {
  return db.doc(ADMISSION_COUNTER_DOC);
}

function admissionDocRef(admissionNumber: string) {
  return db.doc(`${ADMISSIONS_COLLECTION}/${admissionNumber}`);
}

function sanitizeAdmissionNumber(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  const trimmed = String(value).trim().toUpperCase();
  return trimmed || null;
}

async function allocateAdmissionNumber(
  tx: Transaction
): Promise<{ admissionNumber: string; nextCounter: number }> {
  const counterRef = admissionCounterRef();
  const counterSnap = await tx.get(counterRef);
  const raw = counterSnap.get(ADMISSION_COUNTER_FIELD);
  const start = 1001;
  let next =
    typeof raw === "number" && Number.isFinite(raw) ? Math.trunc(raw) : start;
  if (next < start) {
    next = start;
  }

  let candidate = next;
  while (true) {
    const admissionNumber = formatAdmissionNumber(candidate);
    const ref = admissionDocRef(admissionNumber);
    const existing = await tx.get(ref);
    if (!existing.exists) {
      return { admissionNumber, nextCounter: candidate + 1 };
    }
    candidate += 1;
  }
}

async function claimAdmissionNumber(
  tx: Transaction,
  admissionNumber: string,
  parentUid: string,
  kidId: string
): Promise<void> {
  const ref = admissionDocRef(admissionNumber);
  const snap = await tx.get(ref);
  if (snap.exists) {
    const data = snap.data() as { parentUid?: string; kidId?: string } | undefined;
    if (data?.parentUid !== parentUid || data?.kidId !== kidId) {
      throw new HttpsError("already-exists", "Admission number already assigned.");
    }
  }

  const existing = (snap.data() ?? {}) as { createdAt?: FirestoreFieldValue };
  tx.set(
    ref,
    {
      parentUid,
      kidId,
      createdAt: existing.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

function releaseAdmissionNumber(tx: Transaction, admissionNumber: string): void {
  const ref = admissionDocRef(admissionNumber);
  tx.delete(ref);
}

async function ensureAdmissionNumber(
  tx: Transaction,
  requested: string | null,
  parentUid: string,
  kidId: string,
  previous: string | null
): Promise<string> {
  if (requested) {
    await claimAdmissionNumber(tx, requested, parentUid, kidId);
    if (previous && previous !== requested) {
      releaseAdmissionNumber(tx, previous);
    }
    return requested;
  }

  if (previous) {
    await claimAdmissionNumber(tx, previous, parentUid, kidId);
    return previous;
  }

  const allocation = await allocateAdmissionNumber(tx);
  await claimAdmissionNumber(tx, allocation.admissionNumber, parentUid, kidId);
  const counterRef = admissionCounterRef();
  tx.set(
    counterRef,
    { [ADMISSION_COUNTER_FIELD]: allocation.nextCounter },
    { merge: true }
  );
  return allocation.admissionNumber;
}

function sanitizeStudentInput(input: StudentInput | null | undefined): SanitizedStudent | null {
  if (!input || typeof input !== "object") {
    return null;
  }
  const displayName = normalizeName((input as StudentInput).displayName);
  if (!displayName) {
    return null;
  }
  const dob = normalizeDob(input.dob);
  const enrolledCourses = normalizeCourseList(input.enrolledCourses ?? []);
  const activeCourses = normalizeCourseList(input.activeCourses ?? []);
  for (const course of activeCourses) {
    if (!enrolledCourses.includes(course)) {
      throw new HttpsError("invalid-argument", "Active courses must be a subset of enrolled courses.");
    }
  }
  return {
    displayName,
    dob,
    enrolledCourses,
    activeCourses,
  };
}

async function upsertKidDoc({
  parentUid,
  kidId,
  student,
  requestedAdmissionNumber,
}: {
  parentUid: string;
  kidId?: string;
  student: SanitizedStudent;
  requestedAdmissionNumber?: string | null;
}): Promise<{
  kidId: string;
  displayName: string;
  dob: string | null;
  enrolledCourses: Course[];
  activeCourses: Course[];
  admissionNumber: string;
}> {
  const id = kidId || db.collection("_").doc().id;
  const kidRef = db.doc(`families/${parentUid}/kids/${id}`);
  const requested = sanitizeAdmissionNumber(requestedAdmissionNumber);

  return await db.runTransaction(async (tx) => {
    const snap = await tx.get(kidRef);
    const existing = (snap.exists ? (snap.data() as KidDoc) : undefined) ?? undefined;
    const previousAdmission = existing?.admissionNumber ?? null;
    const admissionNumber = await ensureAdmissionNumber(
      tx,
      requested,
      parentUid,
      id,
      previousAdmission
    );

    const payload: KidDoc = {
      displayName: student.displayName,
      dob: student.dob,
      enrolledCourses: student.enrolledCourses,
      activeCourses: student.activeCourses,
      admissionNumber,
      updatedAt: serverTimestamp(),
    };
    if (!snap.exists) {
      payload.createdAt = serverTimestamp();
    }

    tx.set(kidRef, payload, { merge: true });

    return {
      kidId: id,
      displayName: payload.displayName,
      dob: payload.dob ?? null,
      enrolledCourses: payload.enrolledCourses ?? [],
      activeCourses: payload.activeCourses ?? [],
      admissionNumber,
    };
  });
}

export const adminCreateUser = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  try {
    await ensureIsAdmin(req);

    const {
      displayName,
      email,
      password,
      role = "parent",
      firstName,
      middleName,
      lastName,
      phone = null,
      dob = null,
      username,
      students,
    } = (req.data ?? {}) as AdminCreateUserRequest;

    if (!email || !password || !username || !role) {
      throw new HttpsError(
        "invalid-argument",
        "email, password, username, role are required."
      );
    }
    if (String(password).length < 6) {
      throw new HttpsError("invalid-argument", "Password must be at least 6 characters.");
    }

    const safeRole = ensureRole(role);
    const rawStudents = Array.isArray(students) ? students : [];
    let sanitizedStudents: SanitizedStudent[] = [];
    if (safeRole === "parent" && rawStudents.length) {
      sanitizedStudents = rawStudents
        .map((entry) => sanitizeStudentInput(entry) as SanitizedStudent | null)
        .filter((entry): entry is SanitizedStudent => Boolean(entry));
    }
    const unameInfo = validateUsername(username);
    if (!unameInfo) {
      throw new HttpsError(
        "invalid-argument",
        "Username must be 3–24 chars [a-zA-Z0-9._-]."
      );
    }
    const { username: safeUsername, usernameLower } = unameInfo;
    const emailLc = normalizeEmail(email);
    const safeName = displayName == null ? undefined : String(displayName).trim() || undefined;
    const firstSafe = normalizeName(firstName);
    const middleSafe = normalizeName(middleName);
    const lastSafe = normalizeName(lastName);
    const combinedName = buildDisplayName(firstSafe, middleSafe, lastSafe);
    const finalDisplayName = safeName ?? combinedName ?? undefined;
    const phoneSafe = phone == null ? null : String(phone).trim() || null;
    const dobSafe = dob == null ? null : String(dob).trim() || null;
    const unameRef = db.doc(`${USERNAMES_COLLECTION}/${usernameLower}`) as DocumentReference<UsernameDoc>;
    const unameSnap = await unameRef.get();
    if (unameSnap.exists) {
      throw new HttpsError("already-exists", "That username is taken.");
    }

    const createRequest: CreateRequest = {
      email: emailLc,
      password,
    };
    if (finalDisplayName !== undefined) {
      createRequest.displayName = finalDisplayName;
    }
    let record: UserRecord;
    try {
      record = await auth.createUser(createRequest);
    } catch (err) {
      const error = err as { code?: string; errorInfo?: { code?: string } } & Error;
      const code = error.code || error.errorInfo?.code || "";
      if (code === "auth/email-already-exists") {
        throw new HttpsError("already-exists", "Email already in use.");
      }
      if (code === "auth/invalid-password") {
        throw new HttpsError("invalid-argument", "Password must be at least 6 characters.");
      }
      if (code === "auth/invalid-email") {
        throw new HttpsError("invalid-argument", "Invalid email format.");
      }
      if (err instanceof HttpsError) throw err;
      throw new HttpsError("internal", `adminCreateUser failed: ${error.message || "unknown"}`);
    }

    const userDocRef = db.doc(`${USERS_COLLECTION}/${record.uid}`) as DocumentReference<UserDoc>;
    let profileWritten = false;
    let usernameWritten = false;
    try {
      await auth.setCustomUserClaims(record.uid, { role: safeRole });
      await auth.revokeRefreshTokens(record.uid);

      const profile: UserDoc = {
        email: emailLc,
        displayName: finalDisplayName ?? null,
        firstName: firstSafe,
        middleName: middleSafe,
        lastName: lastSafe,
        phone: phoneSafe,
        dob: dobSafe,
        role: safeRole,
        username: safeUsername,
        usernameLower,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await userDocRef.set(profile, { merge: true });
      profileWritten = true;

      await unameRef.set(
        {
          uid: record.uid,
          email: emailLc,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      usernameWritten = true;

      if (safeRole === "parent" && sanitizedStudents.length) {
        for (const student of sanitizedStudents) {
          await upsertKidDoc({ parentUid: record.uid, student });
        }
      }

      return await userToDTO(await auth.getUser(record.uid));
    } catch (err) {
      if (usernameWritten) {
        await unameRef.delete().catch(() => {});
      }
      if (profileWritten) {
        await userDocRef.delete().catch(() => {});
      }
      await auth.deleteUser(record.uid).catch(() => {});
      if (err instanceof HttpsError) throw err;
      throw new HttpsError("internal", (err as Error)?.message || "adminCreateUser failed");
    }
  } catch (outer) {
    if (outer instanceof HttpsError) throw outer;
    console.error("adminCreateUser failed:", outer);
    throw new HttpsError("internal", (outer as Error)?.message || "Internal error");
  }
});

export const adminListUsers = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  try {
    await ensureIsAdmin(req);
    const data = (req.data ?? {}) as AdminListUsersRequest;

    const rawSize = data.pageSize;
    let pageSize = 50;
    if (typeof rawSize === "number" && Number.isFinite(rawSize)) {
      pageSize = rawSize;
    } else if (typeof rawSize === "string" && rawSize.trim() !== "") {
      const parsed = Number(rawSize);
      if (Number.isFinite(parsed)) {
        pageSize = parsed;
      }
    }
    pageSize = Math.trunc(pageSize);
    if (pageSize < 1) pageSize = 1;
    if (pageSize > 1000) pageSize = 1000;

    const rawToken = data.pageToken;
    const token =
      typeof rawToken === "string" && rawToken.trim() !== ""
        ? rawToken.trim()
        : undefined;

    const page = await auth.listUsers(pageSize, token);
    const users = await Promise.all(page.users.map((u) => userToDTO(u)));
    const nextPageToken =
      typeof page.pageToken === "string" && page.pageToken.trim() !== ""
        ? page.pageToken.trim()
        : undefined;
    const response: AdminListUsersResponse = nextPageToken
      ? { users, nextPageToken }
      : { users };
    return response;
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    console.error("adminListUsers failed:", err);
    throw new HttpsError("internal", (err as Error)?.message || "Internal error");
  }
});

export const adminSetRole = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  try {
    await ensureIsAdmin(req);
    const data = (req.data ?? {}) as AdminSetRoleRequest & Record<string, unknown>;
    const { uid, role } = data;
    if (!uid || !role) {
      throw new HttpsError("invalid-argument", "uid and role are required.");
    }
    const safeRole = ensureRole(role);

    const firstProvided = Object.prototype.hasOwnProperty.call(data, "firstName");
    const middleProvided = Object.prototype.hasOwnProperty.call(data, "middleName");
    const lastProvided = Object.prototype.hasOwnProperty.call(data, "lastName");

    await auth.setCustomUserClaims(uid, { role: safeRole });
    await auth.revokeRefreshTokens(uid);

    const userDocRef = db.doc(`${USERS_COLLECTION}/${uid}`) as DocumentReference<UserDoc>;
    const patch: Record<string, unknown> = { role: safeRole, updatedAt: serverTimestamp() };

    if (firstProvided || middleProvided || lastProvided) {
      const snap = await userDocRef.get();
      const existing = (snap.exists ? (snap.data() as UserDoc) : {}) as UserDoc;
      const firstFinal = firstProvided ? normalizeName(data.firstName) : existing.firstName ?? null;
      const middleFinal = middleProvided ? normalizeName(data.middleName) : existing.middleName ?? null;
      const lastFinal = lastProvided ? normalizeName(data.lastName) : existing.lastName ?? null;
      const displayName = buildDisplayName(firstFinal, middleFinal, lastFinal);

      patch.firstName = firstFinal;
      patch.middleName = middleFinal;
      patch.lastName = lastFinal;
      patch.displayName = displayName ?? null;

      await auth.updateUser(uid, { displayName: displayName ?? null });
    }

    await userDocRef.set(patch, { merge: true });

    return await userToDTO(await auth.getUser(uid));
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    console.error("adminSetRole failed:", err);
    throw new HttpsError("internal", (err as Error)?.message || "Internal error");
  }
});

export const adminDisableUser = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  try {
    await ensureIsAdmin(req);
    const { uid, disabled } = (req.data ?? {}) as AdminDisableUserRequest;
    if (!uid || typeof disabled !== "boolean") {
      throw new HttpsError("invalid-argument", "uid and disabled required.");
    }
    await auth.updateUser(uid, { disabled });
    await auth.revokeRefreshTokens(uid);
    return await userToDTO(await auth.getUser(uid));
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    console.error("adminDisableUser failed:", err);
    throw new HttpsError("internal", (err as Error)?.message || "Internal error");
  }
});

export const adminUpdateProfile = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  try {
    await ensureIsAdmin(req);
    const data = (req.data ?? {}) as AdminUpdateProfileRequest & Record<string, unknown>;
    const { uid } = data;
    if (!uid) {
      throw new HttpsError("invalid-argument", "uid required.");
    }

    const displayProvided = Object.prototype.hasOwnProperty.call(data, "displayName");
    const firstProvided = Object.prototype.hasOwnProperty.call(data, "firstName");
    const middleProvided = Object.prototype.hasOwnProperty.call(data, "middleName");
    const lastProvided = Object.prototype.hasOwnProperty.call(data, "lastName");

    const safeDisplay = displayProvided
      ? data.displayName === null
        ? null
        : (String(data.displayName).trim() || null)
      : undefined;
    const safeFirst = firstProvided ? normalizeName(data.firstName) : undefined;
    const safeMiddle = middleProvided ? normalizeName(data.middleName) : undefined;
    const safeLast = lastProvided ? normalizeName(data.lastName) : undefined;

    const userDocRef = db.doc(`${USERS_COLLECTION}/${uid}`) as DocumentReference<UserDoc>;
    const snap = await userDocRef.get();
    const existing = (snap.exists ? (snap.data() as UserDoc) : {}) as UserDoc;

    const currentFirst = existing.firstName ?? null;
    const currentMiddle = existing.middleName ?? null;
    const currentLast = existing.lastName ?? null;
    const currentDisplay = existing.displayName ?? null;

    let nextFirst = currentFirst;
    if (firstProvided) {
      nextFirst = safeFirst ?? null;
    }
    let nextMiddle = currentMiddle;
    if (middleProvided) {
      nextMiddle = safeMiddle ?? null;
    }
    let nextLast = currentLast;
    if (lastProvided) {
      nextLast = safeLast ?? null;
    }

    let nextDisplay = currentDisplay;
    if (displayProvided) {
      nextDisplay = safeDisplay ?? buildDisplayName(nextFirst, nextMiddle, nextLast);
    } else if (firstProvided || middleProvided || lastProvided) {
      nextDisplay = buildDisplayName(nextFirst, nextMiddle, nextLast);
    }

    const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
    const phone = data.phone;
    const dob = data.dob;
    if (typeof phone === "string") {
      patch.phone = phone.trim() || null;
    }
    if (typeof dob === "string" || dob === null) {
      patch.dob = dob ? String(dob).trim() || null : null;
    }
    if (firstProvided) {
      patch.firstName = nextFirst;
    }
    if (middleProvided) {
      patch.middleName = nextMiddle;
    }
    if (lastProvided) {
      patch.lastName = nextLast;
    }
    if (displayProvided || firstProvided || middleProvided || lastProvided) {
      patch.displayName = nextDisplay ?? null;
    }

    if (displayProvided || firstProvided || middleProvided || lastProvided) {
      const updateRequest: UpdateRequest = { displayName: nextDisplay ?? null };
      await auth.updateUser(uid, updateRequest);
    }

    await userDocRef.set(patch, { merge: true });
    return await userToDTO(await auth.getUser(uid));
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    console.error("adminUpdateProfile failed:", err);
    throw new HttpsError("internal", (err as Error)?.message || "Internal error");
  }
});

export const adminDeleteUser = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  try {
    await ensureIsAdmin(req);
    const { uid } = (req.data ?? {}) as { uid?: string };
    if (!uid) {
      throw new HttpsError("invalid-argument", "uid required.");
    }

    const mapping = await db
      .collection(USERNAMES_COLLECTION)
      .where("uid", "==", uid)
      .limit(1)
      .get();

    await db.runTransaction(async (tx) => {
      const [firstMapping] = mapping.docs;
      if (firstMapping) {
        tx.delete(firstMapping.ref);
      }
      tx.delete(db.doc(`${USERS_COLLECTION}/${uid}`));
    });

    await auth.deleteUser(uid);
    return { ok: true };
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    console.error("adminDeleteUser failed:", err);
    throw new HttpsError("internal", (err as Error)?.message || "Internal error");
  }
});

export const parentAddKid = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  try {
    requireAuth(req);
    const caller = req.auth.uid;
    const { parentUid, kidId, displayName, dob, enrolledCourses, activeCourses, admissionNumber } =
      (req.data ?? {}) as ParentAddKidRequest;
    if (!parentUid) {
      throw new HttpsError("invalid-argument", "parentUid required.");
    }

    if (caller !== parentUid) {
      await ensureIsAdmin(req);
    }

    const studentInput: StudentInput = {};
    if (typeof displayName === "string") {
      studentInput.displayName = displayName;
    }
    if (typeof dob === "string") {
      studentInput.dob = dob;
    }
    if (Array.isArray(enrolledCourses)) {
      studentInput.enrolledCourses = enrolledCourses as Course[];
    }
    if (Array.isArray(activeCourses)) {
      studentInput.activeCourses = activeCourses as Course[];
    }

    const student = sanitizeStudentInput(studentInput);

    if (!student) {
      throw new HttpsError("invalid-argument", "Student name is required.");
    }

    const result = await upsertKidDoc({
      parentUid,
      ...(kidId ? { kidId } : {}),
      student,
      requestedAdmissionNumber: admissionNumber ?? null,
    });

    return {
      id: result.kidId,
      kidId: result.kidId,
      displayName: result.displayName,
      dob: result.dob,
      enrolledCourses: result.enrolledCourses,
      activeCourses: result.activeCourses,
      admissionNumber: result.admissionNumber,
    };
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    console.error("parentAddKid failed:", err);
    throw new HttpsError("internal", (err as Error)?.message || "Internal error");
  }
});

export const parentListKids = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  try {
    requireAuth(req);
    const caller = req.auth.uid;
    const { parentUid } = (req.data ?? {}) as ParentListKidsRequest;
    if (!parentUid) {
      throw new HttpsError("invalid-argument", "parentUid required.");
    }

    if (caller !== parentUid) {
      await ensureIsAdmin(req);
    }

    const qs = await db.collection(`families/${parentUid}/kids`).orderBy("displayName").get();
    return qs.docs.map((d) => {
      const data = (d.data() ?? {}) as KidDoc | Record<string, unknown>;
      const enrolledCourses = normalizeCourseList((data as KidDoc).enrolledCourses ?? []);
      const activeCourses = normalizeCourseList((data as KidDoc).activeCourses ?? []);
      const activeFiltered = activeCourses.filter((course) => enrolledCourses.includes(course));
      return {
        id: d.id,
        kidId: d.id,
        displayName: typeof data.displayName === "string" ? data.displayName : "",
        dob: normalizeDob((data as KidDoc).dob ?? null),
        enrolledCourses,
        activeCourses: activeFiltered,
        admissionNumber:
          typeof (data as KidDoc).admissionNumber === "string"
            ? (data as KidDoc).admissionNumber
            : null,
      };
    });
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    console.error("parentListKids failed:", err);
    throw new HttpsError("internal", (err as Error)?.message || "Internal error");
  }
});

export const resolveUsername = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  try {
    const { identifier } = (req.data ?? {}) as ResolveUsernameRequest;
    if (!identifier) {
      throw new HttpsError("invalid-argument", "identifier required.");
    }

    if (String(identifier).includes("@")) {
      return { email: String(identifier).trim() };
    }

    const unameInfo = validateUsername(identifier);
    if (!unameInfo) {
      throw new HttpsError("invalid-argument", "Invalid username.");
    }
    const doc = await db.doc(`${USERNAMES_COLLECTION}/${unameInfo.usernameLower}`).get();
    if (!doc.exists) {
      throw new HttpsError("not-found", "No such username.");
    }
    const data = doc.data() as UsernameDoc | undefined;
    if (data?.email) {
      return { email: data.email };
    }
    if (data?.uid) {
      const userSnap = await db.doc(`${USERS_COLLECTION}/${data.uid}`).get();
      const user = (userSnap.exists ? (userSnap.data() as UserDoc) : null) ?? null;
      return { email: user?.email ?? null };
    }
    return { email: null };
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    console.error("resolveUsername failed:", err);
    throw new HttpsError("internal", (err as Error)?.message || "Internal error");
  }
});

