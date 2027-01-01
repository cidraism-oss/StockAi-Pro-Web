import {NextResponse} from "next/server";

import {
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual
} from "node:crypto";

import {isIP} from "node:net";

import {
  cookieToken,
  firebasePrincipal,
  sessionCookie,
  validPortalSession
} from "@/lib/identity";

import {
  Blocked,
  fingerprint,
  readJson
} from "@/lib/uploadShield";

import {
  reserveMail
} from "@/lib/verificationDelivery";

import {
  database
} from "@/lib/store";

export const runtime = "nodejs";

const challengeCookie =
  "__Host-stockai-code";

const reply = (
  data: object,
  status = 200
) =>
  NextResponse.json(data, {
    status,

    headers: {
      "Cache-Control": "private, no-store"
    }
  });

function cookie(
  res: NextResponse,
  name: string,
  value: string,
  maxAge: number
) {
  res.cookies.set(
    name,
    value,

    {
      secure: true,

      httpOnly: true,

      sameSite: "strict",

      path: "/",

      maxAge
    }
  );

  return res;
}

function signature(
  id: string,
  binding: string,
  code: string
) {
  const key =
    process.env.VERIFICATION_SECRET;

  if (
    !key ||
    key.length < 32
  ) {
    throw new Blocked(
      "Verification unavailable.",
      503
    );
  }

  return createHmac(
    "sha256",
    key
  )
    .update(
      JSON.stringify([
        "portal-code-v1",
        id,
        binding,
        code
      ])
    )
    .digest();
}

export async function POST(
  req: Request
) {
  try {
    const site =
      req.headers.get("sec-fetch-site");

    if (
      site &&
      site !== "same-origin"
    ) {
      return reply(
        {
          message:
            "Use the original website."
        },
        403
      );
    }

    const {
      action,
      code
    } = await readJson(req, 1024);

    /* Session logout */

    if (action === "logout") {
      const session = cookieToken(
        req,
        sessionCookie
      );

      const challenge = cookieToken(
        req,
        challengeCookie
      );

      if (session || challenge) {
        const db = database();

        const batch = db.batch();

        if (session) {
          batch.delete(
            db
              .collection("corePortalSessions")
              .doc(fingerprint(session))
          );
        }

        if (challenge) {
          batch.delete(
            db
              .collection("corePortalCodes")
              .doc(fingerprint(challenge))
          );
        }

        await batch.commit();
      }

      return cookie(
        cookie(
          reply({ok: true}),
          sessionCookie,
          "",
          0
        ),

        challengeCookie,
        "",
        0
      );
    }

    /* Firebase identity validation */

    const p =
      await firebasePrincipal(req);

    if (!p) {
      return reply(
        {
          message:
            "Verify your email and sign in again."
        },
        401
      );
    }

    const {
      db,
      binding,
      email
    } = p;

    /* Existing verification status */

    if (action === "status") {
      return reply({
        verified:
          await validPortalSession(
            req,
            p
          )
      });
    }

    if (
      !["send", "confirm"].includes(action)
    ) {
      throw new Blocked(
        "Invalid verification request."
      );
    }

    const age =
      Date.now() -
      p.authTime * 1000;

    if (
      age < -60000 ||
      age > 30 * 60000
    ) {
      throw new Blocked(
        "Sign out and sign in again to request a code.",
        401
      );
    }

    const codes = db.collection(
      "corePortalCodes"
    );

    const prior = cookieToken(
      req,
      challengeCookie
    );

    /* Generate and deliver verification code */

    if (action === "send") {
      const ip = req.headers
        .get("x-vercel-forwarded-for")
        ?.split(",")[0]
        .trim();

      if (
        process.env.NODE_ENV === "production" &&
        (
          !ip ||
          !isIP(ip)
        )
      ) {
        throw new Blocked(
          "Verification unavailable.",
          503
        );
      }

      const value =
        randomBytes(32).toString("hex");

      const id = fingerprint(value);

      const otp = String(
        randomInt(1000000)
      ).padStart(6, "0");

      const digest = signature(
        id,
        binding,
        otp
      ).toString("hex");

      const now = Date.now();

      await db.runTransaction(
        async tx => {
          await reserveMail(
            db,
            tx,
            email,
            ip || "local",
            now
          );

          if (prior) {
            tx.delete(
              codes.doc(
                fingerprint(prior)
              )
            );
          }

          tx.create(
            codes.doc(id),

            {
              binding,

              digest,

              attempts: 0,

              expires:
                now + 600000,

              deleteAt:
                new Date(
                  now + 86400000
                )
            }
          );
        }
      );

      const sent = await fetch(
        "https://api.resend.com/emails",

        {
          method: "POST",

          redirect: "error",

          signal:
            AbortSignal.timeout(8000),

          headers: {
            Authorization:
              "Bearer " +
              process.env.RESEND_API_KEY,

            "Content-Type":
              "application/json",

            "Idempotency-Key":
              "portal/" + id
          },

          body: JSON.stringify({
            from:
              process.env.RESEND_FROM,

            to: [email],

            subject:
              "StockAI-Pro sign-in verification",

            text:
              "Your StockAI-Pro sign-in code is " +
              otp +
              ". It expires in 10 minutes. " +
              "Never share this code. " +
              "If you did not sign in, review your account security."
          })
        }
      );

      if (
        !sent.ok ||
        !(await sent.json()).id
      ) {
        throw new Blocked(
          "Email delivery unavailable. Retry later.",
          503
        );
      }

      return cookie(
        reply({sent: true}),
        challengeCookie,
        value,
        600
      );
    }

    /* Validate submitted verification code */

    if (
      !prior ||
      typeof code !== "string" ||
      !/^\d{6}$/.test(code)
    ) {
      throw new Blocked(
        "Enter the latest code in the same browser.",
        422
      );
    }

    const id = fingerprint(prior);

    const ref = codes.doc(id);

    const token =
      randomBytes(32).toString("hex");

    const sessions = db.collection(
      "corePortalSessions"
    );

    const old = cookieToken(
      req,
      sessionCookie
    );

    const seconds =
      p.role === "admin"
        ? 3600
        : 8 * 3600;

    const ok =
      await db.runTransaction(
        async tx => {
          const d = (
            await tx.get(ref)
          ).data();

          const now = Date.now();

          if (
            !d ||

            d.binding !== binding ||

            !Number.isSafeInteger(
              d.expires
            ) ||

            d.expires <= now ||

            !Number.isSafeInteger(
              d.attempts
            ) ||

            d.attempts < 0 ||

            d.attempts >= 5 ||

            typeof d.digest !== "string" ||

            !/^[a-f0-9]{64}$/.test(
              d.digest
            )
          ) {
            return false;
          }

          if (
            !timingSafeEqual(
              signature(
                id,
                binding,
                code
              ),

              Buffer.from(
                d.digest,
                "hex"
              )
            )
          ) {
            if (d.attempts === 4) {
              tx.delete(ref);
            } else {
              tx.update(ref, {
                attempts:
                  d.attempts + 1
              });
            }

            return false;
          }

          tx.delete(ref);

          if (old) {
            tx.delete(
              sessions.doc(
                fingerprint(old)
              )
            );
          }

          const expires =
            now + seconds * 1000;

          tx.create(
            sessions.doc(
              fingerprint(token)
            ),

            {
              binding,

              expires,

              deleteAt:
                new Date(expires)
            }
          );

          return true;
        }
      );

    if (!ok) {
      return reply(
        {
          message:
            "Incorrect or expired code. Request a new code after five attempts."
        },
        422
      );
    }

    return cookie(
      cookie(
        reply({
          verified: true
        }),

        challengeCookie,
        "",
        0
      ),

      sessionCookie,
      token,
      seconds
    );
  } catch (e) {
    if (e instanceof Blocked) {
      return reply(
        {
          message: e.message
        },
        e.status
      );
    }

    return reply(
      {
        message:
          "Verification unavailable. Please retry."
      },
      503
    );
  }
}
