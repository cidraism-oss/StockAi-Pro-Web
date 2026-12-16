import {
  NextRequest,
  NextResponse
} from "next/server";

import {
  createHmac,
  randomBytes
} from "node:crypto";

import {
  FieldValue
} from "firebase-admin/firestore";

import {
  catalogue,
  database
} from "../../../../lib/store";

export const runtime = "nodejs";

function fail(error: string, status: number) {
  return NextResponse.json(
    { error },
    {
      status,
      headers: {
        "Cache-Control": "no-store"
      }
    }
  );
}

export async function POST(req: NextRequest) {
  const secret = process.env.DEMO_SESSION_SECRET;

  if (
    process.env.STOCKAI_DEMOS_ENABLED !== "true" ||
    process.env.VERCEL !== "1" ||
    !secret ||
    secret.length < 32
  ) {
    return fail("Demos are offline.", 503);
  }

  if (
    req.headers.get("origin") !==
      req.nextUrl.origin ||
    !req.headers
      .get("content-type")
      ?.startsWith("application/json")
  ) {
    return fail("Invalid request.", 403);
  }

  const data = await req.json().catch(() => null);

  const field = (name: string) =>
    typeof data?.[name] === "string"
      ? String(data[name]).trim()
      : "";

  const appId = field("appId").toLowerCase();
  const email = field("email").toLowerCase();
  const fullName = field("fullName");
  const company = field("company");

  const ip = req.headers
    .get("x-vercel-forwarded-for")
    ?.split(",")[0]
    .trim();

  if (!ip) {
    return fail(
      "Unable to verify the network.",
      503
    );
  }

  if (
    !["salesai", "healthai", "stockai"].includes(
      appId
    ) ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    email.length > 254 ||
    !fullName ||
    fullName.length > 100 ||
    company.length > 120 ||
    data.consent !== true
  ) {
    return fail(
      "Check your details and consent.",
      400
    );
  }

  try {
    if (
      !(await catalogue()).some(
        p => p.id === appId && p.demo
      )
    ) {
      return fail("Demo unavailable.", 403);
    }

    const hash = (s: string) =>
      createHmac("sha256", secret)
        .update(appId + "|" + s)
        .digest("hex");

    const db = database();

    const sessions = db.collection(
      "demo_sessions"
    );

    const ref = sessions.doc(
      hash("email:" + email)
    );

    const network = db
      .collection("demo_networks")
      .doc(hash("ip:" + ip));

    const cookie = "__Host-demo-" + appId;

    const device =
      req.cookies.get(cookie)?.value ||
      randomBytes(32).toString("hex");

    const owner = hash("device:" + device);

    const handoffCode =
      randomBytes(24).toString("hex");

    const expiresAt =
      await db.runTransaction(async tx => {
        const [old, lock] = await tx.getAll(
          ref,
          network
        );

        const now = Date.now();

        if (
          lock.exists &&
          lock.get("sessionId") !== ref.id
        ) {
          return 0;
        }

        let end = now + 1800000;

        if (old.exists) {
          if (!lock.exists) return 0;

          end = old.get("expiresAt");

          if (
            old.get("owner") !== owner ||
            !Number.isFinite(end) ||
            end <= now ||
            ![
              "ACTIVE",
              "PREPARING",
              "READY"
            ].includes(old.get("status"))
          ) {
            return 0;
          }
        } else {
          const prior = await tx.get(
            sessions
              .where("appId", "==", appId)
              .where("userEmail", "==", email)
              .limit(1)
          );

          if (!prior.empty || lock.exists) {
            return 0;
          }

          tx.create(network, {
            sessionId: ref.id,
            createdAt:
              FieldValue.serverTimestamp()
          });
        }

        tx.set(
          ref,
          {
            ...(!old.exists
              ? {
                  appId,
                  userEmail: email,
                  fullName,
                  company,
                  owner,
                  status: "PREPARING",
                  createdAt:
                    FieldValue.serverTimestamp(),
                  consentAt:
                    FieldValue.serverTimestamp()
                }
              : {}),

            expiresAt: end,
            handoffCode,

            handoffExpiresAt: Math.min(
              end,
              now + 300000
            ),

            updatedAt:
              FieldValue.serverTimestamp()
          },
          { merge: true }
        );

        return end;
      });

    if (!expiresAt) {
      return fail(
        "Demo already used or reserved. Resume on the original device and network.",
        403
      );
    }

    const url = new URL(
      "https://" +
        appId +
        ".stockai-pro.co.za/demo-claim"
    );

    url.searchParams.set("code", handoffCode);
    url.searchParams.set("sessionId", ref.id);

    const res = NextResponse.json(
      {
        ok: true,
        claimUrl: url.href,
        expiresAt
      },
      {
        headers: {
          "Cache-Control": "no-store"
        }
      }
    );

    res.cookies.set(cookie, device, {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      expires: new Date(expiresAt)
    });

    return res;
  } catch {
    return fail(
      "Unable to confirm demo access. Try again later.",
      503
    );
  }
}
