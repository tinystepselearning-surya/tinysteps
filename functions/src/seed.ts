// Path: functions/src/seed.ts
import * as functions from "firebase-functions";
import * as admin from "firebase-admin";

if (!admin.apps.length) admin.initializeApp();

type Role = "rm" | "teacher" | "parent";

const DEFAULT_PASSWORD = "suryaa"; // <-- per your request

function emailFor(kind: Role | "kid", i: number) {
  const pad = (n: number, z = 2) => String(n).padStart(z, "0");
  if (kind === "rm") return `rm${i}@tinystepslearning.com`;
  if (kind === "teacher") return `teacher${pad(i)}@tinystepslearning.com`;
  if (kind === "parent") return `parent${pad(i)}@example.test`;
  return `kid${pad(i)}@example.test`;
}

const FIRST = ["Aarav","Diya","Vivaan","Anaya","Ishaan","Mira","Advika","Kabir","Aanya","Reyansh","Riya","Arjun","Sara","Vihaan","Aadhya","Ayesha","Ayan","Kyra","Rudra","Tara","Nikhil","Myra","Dev","Ira","Aarohi","Naira","Ishan","Esha","Reva","Neil","Rohan","Zara","Samar","Kiara","Ansh","Sia","Dhruv","Anika","Anvit","Pari"];
const LAST  = ["Sharma","Verma","Iyer","Nair","Menon","Kulkarni","Patel","Mehta","Kapoor","Reddy","Rao","Saxena","Chatterjee","Gupta","Bose","Mukherjee","Das","Pillai","Khan","Singh","Kaur","Bhat","Shetty","Naidu","Gowda","Banerjee","Roy","Ghosh","Agarwal","Srivastava"];

function pickName(seed: number) {
  const f = FIRST[seed % FIRST.length];
  const l = LAST[Math.floor(seed / 3) % LAST.length];
  return `${f} ${l}`;
}

async function ensureUser(email: string, displayName: string, role: Role, password = DEFAULT_PASSWORD) {
  let user: admin.auth.UserRecord | null = null;
  try {
    user = await admin.auth().getUserByEmail(email);
  } catch {
    user = await admin.auth().createUser({ email, password, displayName, emailVerified: true });
  }
  const existing = (await admin.auth().getUser(user.uid)).customClaims || {};
  if (existing["role"] !== role) {
    await admin.auth().setCustomUserClaims(user.uid, { ...existing, role });
  }
  await admin.firestore().doc(`users/${user.uid}`).set({
    uid: user.uid,
    email,
    displayName,
    role,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: true });
  return user.uid;
}

export const seedDemoData = functions
  .region("asia-south1")
  .https.onCall(async (data, context) => {
    if (!context.auth) throw new functions.https.HttpsError("unauthenticated", "Sign in required.");
    const token = context.auth.token as any;
    if (token.role !== "admin") throw new functions.https.HttpsError("permission-denied", "Admins only.");

    const rmCount = 4;
    const teacherCount = 10;
    const parentCount = 50;
    const kidCount = 70;

    // RMs
    const rmUids: string[] = [];
    for (let i = 1; i <= rmCount; i++) {
      rmUids.push(await ensureUser(
        emailFor("rm", i),
        `RM ${pickName(i)}`,
        "rm"
      ));
    }

    // Teachers
    const teacherUids: string[] = [];
    for (let i = 1; i <= teacherCount; i++) {
      teacherUids.push(await ensureUser(
        emailFor("teacher", i),
        `Teacher ${pickName(100 + i)}`,
        "teacher"
      ));
    }

    // Parents
    const parentUids: string[] = [];
    for (let i = 1; i <= parentCount; i++) {
      parentUids.push(await ensureUser(
        emailFor("parent", i),
        `Parent ${pickName(200 + i)}`,
        "parent"
      ));
    }

    // Distribute 70 kids to parents: 1–4 kids per parent (round-robin)
    const assignedCount: Record<string, number> = {};
    parentUids.forEach(p => assignedCount[p] = 0);

    const batch = admin.firestore().batch();
    let pIndex = 0;

    const pickParent = () => {
      // parent 0 gets 1 kid, parent 1 gets 2 kids, parent 2 gets 3 kids, parent 3 gets 4 kids, repeat…
      for (let loops = 0; loops < parentUids.length * 2; loops++) {
        const p = parentUids[pIndex % parentUids.length];
        const cap = (pIndex % 4) + 1; // 1..4
        if (assignedCount[p] < cap) return p;
        pIndex++;
      }
      return parentUids[0]; // fallback
    };

    for (let k = 1; k <= kidCount; k++) {
      const kidId = `kid${String(k).padStart(2, "0")}`;
      const kidName = `Kid ${pickName(400 + k)}`;

      const parentUid = pickParent();
      assignedCount[parentUid] += 1;
      pIndex++;

      const teacherUid = teacherUids[(k - 1) % teacherUids.length];
      const rmUid = rmUids[(k - 1) % rmUids.length];

      // students/{kid}
      const studentRef = admin.firestore().doc(`students/${kidId}`);
      batch.set(studentRef, {
        name: kidName,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });

      // assignment
      const assignmentRef = admin.firestore().doc(`students/${kidId}/links/assignment`);
      batch.set(assignmentRef, {
        parentUid,
        teacherId: teacherUid,
        rmId: rmUid,
        status: "active",
        assignedAt: admin.firestore.FieldValue.serverTimestamp(),
        assignedBy: context.auth.uid,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedBy: context.auth.uid,
      }, { merge: true });

      // mirrors
      batch.set(admin.firestore().doc(`parents/${parentUid}/children/${kidId}`), {
        linked: true, teacherId: teacherUid, rmId: rmUid, status: "active",
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });

      batch.set(admin.firestore().doc(`teachers/${teacherUid}/students/${kidId}`), {
        linked: true, parentUid, rmId: rmUid, status: "active",
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });

      // summary (seed small random %)
      batch.set(admin.firestore().doc(`students/${kidId}/summary`), {
        phonics:  { masteryPct: Math.floor(Math.random() * 40) },
        grammar:  { masteryPct: Math.floor(Math.random() * 40) },
        speaking: { masteryPct: Math.floor(Math.random() * 40) },
        lastUpdated: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
    }

    await batch.commit();

    return {
      created: {
        rms: rmCount,
        teachers: teacherCount,
        parents: parentCount,
        kids: kidCount
      },
      loginSamples: {
        rm: emailFor("rm", 1),
        teacher: emailFor("teacher", 1),
        parent: emailFor("parent", 1),
        password: DEFAULT_PASSWORD
      }
    };
  });
