// functions/src/index.ts
import * as admin from "firebase-admin";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { onRequest } from "firebase-functions/v2/https";
import corsLib from "cors";

if (!admin.apps.length) admin.initializeApp();

// ====== Common helpers ======
async function listUsersSlim() {
  const auth = admin.auth();
  const result = await auth.listUsers(1000);
  return result.users.map((u) => ({
    uid: u.uid,
    email: u.email || null,
    disabled: u.disabled,
    displayName: u.displayName || null,
    phoneNumber: u.phoneNumber || null
  }));
}

async function ensureIsAdmin(uid?: string | null) {
  if (!uid) throw new HttpsError("unauthenticated", "User not signed in.");
  const user = await admin.auth().getUser(uid);
  const isAdmin = Boolean((user.customClaims as any)?.isAdmin);
  if (!isAdmin) throw new HttpsError("permission-denied", "Admins only.");
}

// ====== 1) Callable version (RECOMMENDED) ======
// App Check + Auth are verified by the platform.
// Set enforceAppCheck: true. Region: asia-south1.
export const adminListUsers = onCall(
  {
    region: "asia-south1",
    enforceAppCheck: true,
    // invoker: "public" // optional; leave public so Firebase handles auth; you can also restrict via IAM
  },
  async (req) => {
    // Verify signed-in and admin
    await ensureIsAdmin(req.auth?.uid);
    const users = await listUsersSlim();
    return { users };
  }
);

// ====== 2) HTTP version with CORS (OPTIONAL) ======
// Only needed if you insist on manual fetch() from your site.
// We still verify App Check token & Auth token manually if you decide to.
const ALLOWED_ORIGIN = "https://tinystepslearning.com";
const cors = corsLib({
  origin: ALLOWED_ORIGIN,
  credentials: true,
  allowedHeaders: ["Authorization", "Content-Type", "X-Firebase-AppCheck"],
  methods: ["POST", "OPTIONS"]
});

export const adminListUsersHttp = onRequest(
  { region: "asia-south1" },
  async (req, res) => {
    // Handle CORS preflight and headers
    cors(req, res, async () => {
      if (req.method === "OPTIONS") {
        return res.status(204).send("");
      }

      try {
        // (Optional) Verify Firebase ID token if you send Authorization: Bearer <idToken>
        // const authHeader = req.headers.authorization || "";
        // const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
        // if (!idToken) return res.status(401).json({ error: "unauthenticated" });
        // const decoded = await admin.auth().verifyIdToken(idToken);
        // await ensureIsAdmin(decoded.uid);

        // (Optional) Verify App Check if you want strict checks on HTTP:
        // const appCheckToken = req.header("X-Firebase-AppCheck");
        // if (!appCheckToken) return res.status(401).json({ error: "missing-appcheck" });
        // await admin.appCheck().verifyToken(appCheckToken);

        // For parity with callable example, still require admin:
        // Remove the two blocks above only if you truly don't want to verify here.
        return res.status(403).json({ error: "forbidden", message: "Use Callable or implement token verification." });

        // If you enable verification above and want to return users, use:
        // const users = await listUsersSlim();
        // return res.status(200).json({ users });
      } catch (e: any) {
        return res.status(500).json({ error: "internal", message: e?.message || String(e) });
      }
    });
  }
);
