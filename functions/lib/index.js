// functions/src/index.ts
import * as admin from "firebase-admin";
import { onCall, HttpsError } from "firebase-functions/v2/https";
if (!admin.apps.length)
    admin.initializeApp();
const REGION = "asia-south1";
const USERS_COLLECTION = "users";
const USERNAMES_COLLECTION = "usernames";
const db = admin.firestore();
/* ============================== Helpers ============================== */
async function ensureIsAdmin(uid) {
    if (!uid)
        throw new HttpsError("unauthenticated", "Sign in required.");
    const u = await admin.auth().getUser(uid);
    const role = u.customClaims?.role;
    if (role !== "admin")
        throw new HttpsError("permission-denied", "Admins only.");
}
const ALLOWED_ROLES = new Set(["admin", "parent", "teacher", "rm"]);
function ensureRole(role) {
    if (typeof role !== "string" || !ALLOWED_ROLES.has(role)) {
        throw new HttpsError("invalid-argument", "Invalid role.");
    }
    return role;
}
function normalizeEmail(email) {
    if (!email)
        return null;
    return String(email).trim().toLowerCase();
}
const USERNAME_SUFFIX_CANONICAL = "@tinysteps";
const USERNAME_SUFFIX_DISPLAY = "@Tinysteps";
const USERNAME_BASE_RE = /^(?!.*\.\.)[a-z0-9](?:[a-z0-9._]{1,18})[a-z0-9]$/;
const RESERVED_USERNAMES = new Set([
    "admin",
    "support",
    "help",
    "teacher",
    "parent",
    "kid",
    "rm",
    "system",
    "api",
]);
function normalizeUsername(username) {
    if (!username)
        return null;
    const trimmed = String(username).trim();
    if (!trimmed)
        return null;
    const lower = trimmed.toLowerCase();
    const atIndex = lower.indexOf("@");
    let base = lower;
    if (atIndex >= 0) {
        base = lower.slice(0, atIndex);
    }
    if (base.endsWith(USERNAME_SUFFIX_CANONICAL)) {
        base = base.slice(0, -USERNAME_SUFFIX_CANONICAL.length);
    }
    if (!USERNAME_BASE_RE.test(base)) {
        throw new HttpsError("invalid-argument", `Invalid username. Use 3–20 characters (letters, numbers, dot, underscore) before "${USERNAME_SUFFIX_DISPLAY}". No leading/trailing dots and no double dots.`);
    }
    if (RESERVED_USERNAMES.has(base)) {
        throw new HttpsError("already-exists", "That username is reserved.");
    }
    return `${base}${USERNAME_SUFFIX_CANONICAL}`;
}
function toDisplayUsername(canonical) {
    if (!canonical)
        return null;
    const value = String(canonical).trim();
    if (!value)
        return null;
    const lower = value.toLowerCase();
    if (!lower.endsWith(USERNAME_SUFFIX_CANONICAL)) {
        return `${lower}${USERNAME_SUFFIX_DISPLAY}`;
    }
    const base = lower.slice(0, -USERNAME_SUFFIX_CANONICAL.length);
    return `${base}${USERNAME_SUFFIX_DISPLAY}`;
}
function ensureDisplayUsername(value) {
    if (!value)
        return null;
    try {
        const canonical = normalizeUsername(value);
        return toDisplayUsername(canonical);
    }
    catch {
        return toDisplayUsername(String(value));
    }
}
async function userToDTO(u) {
    const snap = await db.doc(`${USERS_COLLECTION}/${u.uid}`).get();
    const data = snap.exists ? (snap.data() || {}) : {};
    const claims = u.customClaims || {};
    return {
        uid: u.uid,
        email: u.email ?? null,
        displayName: u.displayName ?? null,
        role: claims.role ?? data.role ?? null,
        phone: data.phone ?? u.phoneNumber ?? null,
        dob: data.dob ?? null,
        disabled: !!u.disabled,
        username: ensureDisplayUsername(data.username ?? null),
    };
}
/* ============================== Admin: Create User (optional username) ============================== */
export const adminCreateUser = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
    await ensureIsAdmin(req.auth?.uid);
    const { displayName, email, password, role = "parent", phone = null, dob = null, username, // optional
     } = (req.data ?? {});
    if (!email || !password) {
        throw new HttpsError("invalid-argument", "email and password are required.");
    }
    const safeRole = ensureRole(role);
    const canonicalUsername = normalizeUsername(username);
    const emailLc = normalizeEmail(email);
    const trimmedDisplayName = typeof displayName === "string" && displayName.trim() ? displayName.trim() : undefined;
    const normalizedPhone = typeof phone === "string" ? phone.trim() || null : phone ?? null;
    const normalizedDob = typeof dob === "string" ? dob.trim() || null : dob ?? null;
    const usernameRef = canonicalUsername
        ? db.doc(`${USERNAMES_COLLECTION}/${canonicalUsername}`)
        : null;
    if (canonicalUsername && usernameRef) {
        try {
            await db.runTransaction(async (tx) => {
                const snap = await tx.get(usernameRef);
                if (snap.exists) {
                    throw new HttpsError("already-exists", "Username is taken.");
                }
                tx.set(usernameRef, {
                    status: "reserved",
                    email: emailLc,
                    reservedAt: admin.firestore.FieldValue.serverTimestamp(),
                });
            });
        }
        catch (err) {
            if (err instanceof HttpsError)
                throw err;
            throw new HttpsError("internal", err?.message || "Failed to reserve username.");
        }
    }
    let newUser;
    try {
        const createReq = { email, password };
        if (trimmedDisplayName)
            createReq.displayName = trimmedDisplayName;
        newUser = await admin.auth().createUser(createReq);
    }
    catch (e) {
        if (canonicalUsername && usernameRef) {
            await usernameRef.delete().catch(() => undefined);
        }
        if (e?.code === "auth/email-already-exists") {
            throw new HttpsError("already-exists", "Email already in use.");
        }
        throw new HttpsError("internal", e?.message || "Failed to create user.");
    }
    // Set role and force token refresh so clients see claims immediately
    await admin.auth().setCustomUserClaims(newUser.uid, { role: safeRole });
    await admin.auth().revokeRefreshTokens(newUser.uid);
    const profileRef = db.doc(`${USERS_COLLECTION}/${newUser.uid}`);
    try {
        if (!canonicalUsername || !usernameRef) {
            const payload = {
                phone: normalizedPhone,
                dob: normalizedDob,
                role: safeRole,
                username: null,
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            };
            const snap = await profileRef.get();
            if (!snap.exists) {
                payload.createdAt = admin.firestore.FieldValue.serverTimestamp();
            }
            await profileRef.set(payload, { merge: true });
        }
        else {
            await db.runTransaction(async (tx) => {
                const usernameSnap = await tx.get(usernameRef);
                if (usernameSnap.exists) {
                    const data = usernameSnap.data();
                    const currentUid = data?.uid ?? null;
                    if (currentUid && currentUid !== newUser.uid) {
                        throw new HttpsError("already-exists", "Username is taken.");
                    }
                }
                const profileSnap = await tx.get(profileRef);
                const profilePayload = {
                    phone: normalizedPhone,
                    dob: normalizedDob,
                    role: safeRole,
                    username: toDisplayUsername(canonicalUsername),
                    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                };
                if (!profileSnap.exists) {
                    profilePayload.createdAt = admin.firestore.FieldValue.serverTimestamp();
                }
                const usernamePayload = {
                    uid: newUser.uid,
                    email: emailLc,
                    status: "active",
                    display: toDisplayUsername(canonicalUsername),
                    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                };
                if (!usernameSnap.exists) {
                    usernamePayload.createdAt = admin.firestore.FieldValue.serverTimestamp();
                }
                tx.set(profileRef, profilePayload, { merge: true });
                tx.set(usernameRef, usernamePayload, { merge: true });
            });
        }
    }
    catch (err) {
        await admin.auth().deleteUser(newUser.uid).catch(() => undefined);
        if (canonicalUsername && usernameRef) {
            await usernameRef.delete().catch(() => undefined);
        }
        if (err instanceof HttpsError)
            throw err;
        throw new HttpsError("internal", err?.message || "Failed to store user profile.");
    }
    return await userToDTO(await admin.auth().getUser(newUser.uid));
});
/* ============================== Login helper: username → email ============================== */
export const resolveUsername = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
    const { identifier } = (req.data ?? {});
    if (!identifier)
        throw new HttpsError("invalid-argument", "identifier required.");
    const looksLikeEmail = String(identifier).includes("@");
    if (looksLikeEmail)
        return { email: String(identifier).trim() };
    const uname = normalizeUsername(identifier);
    if (!uname)
        throw new HttpsError("invalid-argument", "username required.");
    const doc = await db.doc(`${USERNAMES_COLLECTION}/${uname}`).get();
    if (!doc.exists)
        throw new HttpsError("not-found", "No such username.");
    const data = doc.data() || {};
    return { email: data.email || null };
});
/* ============================== Parent ↔ Kids ============================== */
export const parentAddKid = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
    const caller = req.auth?.uid || null;
    if (!caller)
        throw new HttpsError("unauthenticated", "Sign in required.");
    const { parentUid, kidId, displayName, dob } = (req.data ?? {});
    if (!parentUid || !displayName) {
        throw new HttpsError("invalid-argument", "parentUid and displayName required.");
    }
    if (caller !== parentUid)
        await ensureIsAdmin(caller); // only admin can add kids for others
    const id = kidId || db.collection("_").doc().id; // generate ID without creating a doc
    const kidRef = db.doc(`families/${parentUid}/kids/${id}`);
    await kidRef.set({
        displayName: String(displayName).trim(),
        dob: dob ?? null,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
    return { kidId: id };
});
export const parentListKids = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
    const caller = req.auth?.uid || null;
    if (!caller)
        throw new HttpsError("unauthenticated", "Sign in required.");
    const { parentUid } = (req.data ?? {});
    if (!parentUid)
        throw new HttpsError("invalid-argument", "parentUid required.");
    if (caller !== parentUid)
        await ensureIsAdmin(caller);
    const qs = await db.collection(`families/${parentUid}/kids`).orderBy("displayName").get();
    return qs.docs.map((d) => ({ id: d.id, ...d.data() }));
});
/* ============================== Admin: Users (list/role/disable/update) ============================== */
export const adminListUsers = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
    await ensureIsAdmin(req.auth?.uid);
    const { pageToken } = (req.data ?? {});
    const page = await admin.auth().listUsers(1000, pageToken);
    const users = await Promise.all(page.users.map(userToDTO));
    return {
        users,
        nextPageToken: page.pageToken ?? null,
    };
});
export const adminSetRole = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
    await ensureIsAdmin(req.auth?.uid);
    const { uid, role } = (req.data ?? {});
    if (!uid || !role)
        throw new HttpsError("invalid-argument", "uid and role are required.");
    const uidReq = uid;
    const safeRole = ensureRole(role);
    await admin.auth().setCustomUserClaims(uidReq, { role: safeRole });
    await admin.auth().revokeRefreshTokens(uidReq); // force clients to refresh tokens
    await db.doc(`${USERS_COLLECTION}/${uidReq}`).set({ role: safeRole, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
    return await userToDTO(await admin.auth().getUser(uidReq));
});
export const adminDisableUser = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
    await ensureIsAdmin(req.auth?.uid);
    const { uid, disabled } = (req.data ?? {});
    if (!uid || typeof disabled !== "boolean") {
        throw new HttpsError("invalid-argument", "uid and disabled(boolean) are required.");
    }
    const uidReq = uid;
    await admin.auth().updateUser(uidReq, { disabled });
    await admin.auth().revokeRefreshTokens(uidReq); // signs out disabled users eventually
    return await userToDTO(await admin.auth().getUser(uidReq));
});
export const adminUpdateProfile = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
    await ensureIsAdmin(req.auth?.uid);
    const { uid, displayName, phone, dob } = (req.data ?? {});
    if (!uid)
        throw new HttpsError("invalid-argument", "uid required.");
    const uidReq = uid;
    // Build UpdateRequest safely
    const update = {};
    if (typeof displayName !== "undefined") {
        const trimmed = typeof displayName === "string" ? displayName.trim() : "";
        // For updateUser, null clears displayName; this is allowed by Admin SDK types.
        update.displayName = trimmed ? trimmed : null;
    }
    if (Object.keys(update).length > 0) {
        await admin.auth().updateUser(uidReq, update);
    }
    const patch = {
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    if (typeof phone !== "undefined")
        patch.phone = (phone ?? "").trim() || null;
    if (typeof dob !== "undefined")
        patch.dob = dob ?? null;
    await db.doc(`${USERS_COLLECTION}/${uidReq}`).set(patch, { merge: true });
    return await userToDTO(await admin.auth().getUser(uidReq));
});
/* ============================== Optional helpers ============================== */
export const adminCheckUsername = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
    await ensureIsAdmin(req.auth?.uid);
    const uname = normalizeUsername((req.data ?? {}).username);
    if (!uname)
        throw new HttpsError("invalid-argument", "username required.");
    const snap = await db.doc(`${USERNAMES_COLLECTION}/${uname}`).get();
    return { available: !snap.exists };
});
export const adminDeleteUser = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
    await ensureIsAdmin(req.auth?.uid);
    const { uid } = (req.data ?? {});
    if (!uid)
        throw new HttpsError("invalid-argument", "uid required.");
    const uidReq = uid;
    // find mapping
    const mapping = await db
        .collection(USERNAMES_COLLECTION)
        .where("uid", "==", uidReq)
        .limit(1)
        .get();
    // delete username mapping + user profile in a transaction
    await db.runTransaction(async (tx) => {
        const first = mapping.docs.length > 0 ? mapping.docs[0] : null;
        if (first) {
            tx.delete(first.ref);
        }
        tx.delete(db.doc(`${USERS_COLLECTION}/${uidReq}`));
    });
    // delete auth user (after profile clean-up)
    await admin.auth().deleteUser(uidReq);
    return { ok: true, uid: uidReq };
});
/* ============================== Seeder ============================== */
const SEED_DEFAULT_PASSWORD = "suryaa";
const SEED_DEFAULT_PHONE = "+919666095553";
const SEED_TAG = "demo-accounts-2024-10";
function randomDateISO(startYear, endYear) {
    const start = Date.UTC(startYear, 0, 1);
    const end = Date.UTC(endYear, 11, 31);
    const ts = start + Math.floor(Math.random() * (end - start + 1));
    const date = new Date(ts);
    const month = String(date.getUTCMonth() + 1).padStart(2, "0");
    const day = String(date.getUTCDate()).padStart(2, "0");
    return `${date.getUTCFullYear()}-${month}-${day}`;
}
async function ensureSeedUser(spec) {
    const { email, displayName, role, usernameBase, dob } = spec;
    const safeRole = ensureRole(role);
    const emailLc = normalizeEmail(email);
    if (!emailLc)
        throw new HttpsError("invalid-argument", "Email required for seed user.");
    const canonicalUsername = normalizeUsername(`${usernameBase}${USERNAME_SUFFIX_DISPLAY}`);
    const displayUsername = toDisplayUsername(canonicalUsername);
    let record = null;
    let created = false;
    try {
        record = await admin.auth().getUserByEmail(emailLc);
    }
    catch (err) {
        if (err?.code === "auth/user-not-found") {
            record = await admin.auth().createUser({
                email: emailLc,
                password: SEED_DEFAULT_PASSWORD,
                displayName,
            });
            created = true;
        }
        else {
            throw new HttpsError("internal", err?.message || "Failed to fetch seed user.");
        }
    }
    if (!record)
        throw new HttpsError("internal", "Unable to resolve user record.");
    const updateReq = { password: SEED_DEFAULT_PASSWORD };
    if (displayName?.trim()) {
        updateReq.displayName = displayName.trim();
    }
    await admin.auth().updateUser(record.uid, updateReq);
    await admin.auth().setCustomUserClaims(record.uid, { role: safeRole });
    await admin.auth().revokeRefreshTokens(record.uid);
    const usernameRef = db.doc(`${USERNAMES_COLLECTION}/${canonicalUsername}`);
    const profileRef = db.doc(`${USERS_COLLECTION}/${record.uid}`);
    await db.runTransaction(async (tx) => {
        const usernameSnap = await tx.get(usernameRef);
        if (usernameSnap.exists) {
            const data = usernameSnap.data();
            if (data?.uid && data.uid !== record?.uid) {
                throw new HttpsError("already-exists", `Username ${displayUsername} already in use.`);
            }
            tx.set(usernameRef, {
                uid: record?.uid,
                email: emailLc,
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            }, { merge: true });
        }
        else {
            tx.set(usernameRef, {
                uid: record?.uid,
                email: emailLc,
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
            });
        }
        const profileSnap = await tx.get(profileRef);
        const payload = {
            phone: SEED_DEFAULT_PHONE,
            dob,
            role: safeRole,
            username: displayUsername,
            seedTag: SEED_TAG,
            displayName,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        };
        if (!profileSnap.exists) {
            payload.createdAt = admin.firestore.FieldValue.serverTimestamp();
        }
        tx.set(profileRef, payload, { merge: true });
    });
    return {
        uid: record.uid,
        email: emailLc,
        displayName,
        username: displayUsername,
        role: safeRole,
        created,
    };
}
export const seedDemoData = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
    await ensureIsAdmin(req.auth?.uid);
    const teacherNames = [
        "Anita Rao",
        "Bhavya Iyer",
        "Chitra Kulkarni",
        "Deepak Nair",
        "Farah Qureshi",
        "Girish Patil",
        "Harini Desai",
        "Ishaan Malik",
        "Jaya Bansal",
        "Karthik Shetty",
    ];
    const rmNames = ["Radhika Shah", "Suresh Pillai"];
    const parentNames = [
        "Aarav Mehta",
        "Bhavna Singh",
        "Chandan Reddy",
        "Divya Rao",
        "Eshan Kapoor",
        "Fatima Hussain",
        "Gaurav Patel",
        "Hema Narayan",
        "Iqbal Ahmed",
        "Jahnavi Kulkarni",
        "Kiran Sharma",
        "Lakshmi Iyer",
        "Manish Batra",
        "Nidhi Chawla",
        "Omkar Deshpande",
        "Pooja Shah",
        "Ravi Kumar",
        "Sneha Pillai",
        "Tanvi Joshi",
        "Varun Menon",
    ];
    const teachers = [];
    for (let i = 0; i < teacherNames.length; i++) {
        const index = String(i + 1).padStart(2, "0");
        const displayName = teacherNames[i] ?? `Teacher ${index}`;
        teachers.push(await ensureSeedUser({
            email: `teacher${index}@demo.tinysteps.in`,
            displayName,
            role: "teacher",
            usernameBase: `teacher${index}`,
            dob: randomDateISO(1983, 1995),
        }));
    }
    const rms = [];
    for (let i = 0; i < rmNames.length; i++) {
        const index = String(i + 1).padStart(2, "0");
        const displayName = rmNames[i] ?? `RM ${index}`;
        rms.push(await ensureSeedUser({
            email: `rm${index}@demo.tinysteps.in`,
            displayName,
            role: "rm",
            usernameBase: `rm${index}`,
            dob: randomDateISO(1985, 1992),
        }));
    }
    const parents = [];
    for (let i = 0; i < parentNames.length; i++) {
        const index = String(i + 1).padStart(2, "0");
        const displayName = parentNames[i] ?? `Parent ${index}`;
        parents.push(await ensureSeedUser({
            email: `parent${index}@demo.tinysteps.in`,
            displayName,
            role: "parent",
            usernameBase: `parent${index}`,
            dob: randomDateISO(1980, 1993),
        }));
    }
    const kidNames = [
        "Aarohi",
        "Bhuvan",
        "Chhavi",
        "Daksh",
        "Eva",
        "Farhan",
        "Gargi",
        "Hridaan",
        "Ira",
        "Jatin",
        "Kavya",
        "Laksh",
        "Mira",
        "Naman",
        "Oviya",
        "Parth",
        "Raina",
        "Samar",
        "Tara",
        "Utkarsh",
        "Vihaan",
        "Wafa",
        "Xena",
        "Yash",
        "Zara",
        "Anaya",
        "Bhavesh",
        "Charvi",
        "Dev",
        "Ishita",
    ];
    const kidSummaries = [];
    let kidCursor = 0;
    for (let i = 0; i < parents.length; i++) {
        const parent = parents[i];
        if (!parent)
            continue;
        const kidCount = i < 10 ? 2 : 1;
        for (let j = 0; j < kidCount; j++) {
            const kidName = kidNames[kidCursor] ?? `Kid ${kidCursor + 1}`;
            const kidDob = randomDateISO(2015, 2021);
            const kidId = `kid-${String(i + 1).padStart(2, "0")}-${j + 1}`;
            const kidRef = db.doc(`families/${parent.uid}/kids/${kidId}`);
            const snap = await kidRef.get();
            const existed = snap.exists;
            const payload = {
                displayName: kidName,
                dob: kidDob,
                seedTag: SEED_TAG,
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            };
            if (!existed) {
                payload.createdAt = admin.firestore.FieldValue.serverTimestamp();
            }
            await kidRef.set(payload, { merge: true });
            kidSummaries.push({
                id: kidId,
                parentUid: parent.uid,
                parentEmail: parent.email,
                displayName: kidName,
                dob: kidDob,
                created: !existed,
            });
            kidCursor += 1;
        }
    }
    const summarizeUsers = (list) => ({
        total: list.length,
        created: list.filter((u) => u.created).length,
        existing: list.filter((u) => !u.created).length,
    });
    const kidSummary = {
        total: kidSummaries.length,
        created: kidSummaries.filter((k) => k.created).length,
        existing: kidSummaries.filter((k) => !k.created).length,
    };
    return {
        summary: {
            phone: SEED_DEFAULT_PHONE,
            defaultPassword: SEED_DEFAULT_PASSWORD,
            teachers: summarizeUsers(teachers),
            rms: summarizeUsers(rms),
            parents: summarizeUsers(parents),
            kids: kidSummary,
        },
        users: {
            teachers,
            rms,
            parents: parents.map((parent) => ({
                ...parent,
                kids: kidSummaries
                    .filter((k) => k.parentUid === parent.uid)
                    .map((k) => ({ id: k.id, displayName: k.displayName, dob: k.dob, created: k.created })),
            })),
        },
    };
});
//# sourceMappingURL=index.js.map