import {
  identity
} from "@/lib/identity";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  hash
} from "@/lib/previewAccess.mjs";

/* ==========================================
   STOCKAI-PRO
   WEBSITE EMAIL DELIVERY VERIFICATION
   ========================================== */

const recipient =
  "delivered@resend.dev";

const subject =
  "StockAI-Pro website email test";

const uuid =
  /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

/* ==========================================
   PRIVATE ADMIN RESPONSE
   ========================================== */

function reply(
  body: object,
  status = 200
) {
  return Response.json(body, {
    status,

    headers: {
      "Cache-Control": "private, no-store"
    }
  });
}

/* ==========================================
   AUTHENTICATED EMAIL TEST REQUEST
   ========================================== */

export async function POST(req: Request) {
  try {
    const user = await identity(req);

    /* OWNER-ONLY ACCESS */

    if (
      user?.role !== "admin" ||

      !process.env.STOCKAI_OWNER_UID ||

      user.uid !==
        process.env.STOCKAI_OWNER_UID
    ) {
      return reply(
        {
          error: "Owner access required."
        },

        403
      );
    }

    const {
      job,

      digest,

      version,

      action,

      confirm
    } = await readJson(
      req,
      2048
    );

    /* ======================================
       VALIDATE PROJECT AND TEST REQUEST
       ====================================== */

    if (
      typeof job !== "string" ||

      !/^brief-[a-f0-9]{64}$/.test(job) ||

      typeof digest !== "string" ||

      !/^[a-f0-9]{64}$/.test(digest) ||

      !Number.isSafeInteger(version) ||

      version < 1 ||

      !(
        action === "status" ||

        (
          action === "send" &&
          confirm === true
        )
      )
    ) {
      throw new Blocked(
        "Invalid email test."
      );
    }

    /* ======================================
       RETRIEVE RESEND CONFIGURATION
       ====================================== */

    const from =
      process.env.RESEND_FROM?.trim() || "";

    const key =
      process.env.RESEND_API_KEY?.trim();

    const address =
      from.match(
        /^[^<>\r\n]*<([^<>]+)>$/
      )?.[1] || from;

    const domain = address
      .match(
        /^[^\s@,;<>]+@([a-z0-9.-]+\.[a-z]{2,})$/i
      )?.[1]
      ?.toLowerCase();

    if (
      !key ||
      !domain ||
      /[\r\n]/.test(from)
    ) {
      throw new Blocked(
        "Check Resend settings.",

        503
      );
    }

    /* ======================================
       PROJECT-SPECIFIC TEST RECORDS
       ====================================== */

    const db = user.db;

    const build = db.doc(
      "coreBuildJobs/" + job
    );

    const review = db.doc(
      "coreWebsiteIntegrationReviews/" +
        job
    );

    const test = review
      .collection("emailTests")
      .doc(
        hash(
          JSON.stringify([
            digest,

            from,

            version
          ])
        )
      );

    type Result = {
      id: string;

      state: string;
    };

    /* ======================================
       VERIFY CURRENT INTEGRATION AUTHORITY
       ====================================== */

    async function record(
      result?: Result
    ) {
      return db.runTransaction(
        async tx => {
          const [
            b,

            a,

            r,

            t
          ] = await tx.getAll(
            build,

            build
              .collection("artifacts")
              .doc("architecture-v1"),

            review,

            test
          );

          const scope =
            b.get("scope");

          const check =
            r.get("senderCheck");

          const modules =
            a.get("design.modules");

          const now = Date.now();

          /* VERIFY WEBSITE ARCHITECTURE */

          if (
            b.get("engine") !== "website" ||

            scope?.mode !== "live" ||

            scope.delivery !== "demo" ||

            scope.quoteId !== job ||

            !scope.owner ||

            !scope.project ||

            a.get("mode") !== "live" ||

            a.get("operation") !==
              job + ":design" ||

            a.get("quoteId") !== job ||

            a.get("design.engine") !==
              "website" ||

            !Array.isArray(modules) ||

            !modules.some(
              m =>
                m?.id === "email" &&

                m.kind ===
                  "External service"
            ) ||

            [a, r].some(
              row =>
                row.get("digest") !==
                  digest ||

                row.get("owner") !==
                  scope.owner ||

                row.get("project") !==
                  scope.project
            ) ||

            r.get("job") !== job ||

            r.get("version") !== version ||

            r.get("states.email") !==
              "testing" ||

            check?.passed !== true ||

            check.domain !== domain ||

            !Number.isSafeInteger(
              check.checkedAt
            ) ||

            check.checkedAt > now ||

            now - check.checkedAt >
              3600000
          ) {
            throw new Blocked(
              "Refresh the review, check the sender and select Testing required.",

              409
            );
          }

          const saved = t.data();

          /* VERIFY PREVIOUS TEST IDENTITY */

          if (
            saved &&

            (
              saved.owner !==
                scope.owner ||

              saved.project !==
                scope.project ||

              saved.digest !== digest ||

              !uuid.test(saved.id)
            )
          ) {
            throw new Blocked(
              "Review the saved test before continuing.",

              409
            );
          }

          /* ==================================
             SAVE PROVIDER TEST RESULT
             ================================== */

          if (result) {
            if (
              saved &&
              saved.id !== result.id
            ) {
              throw new Blocked(
                "Reload the test status.",

                409
              );
            }

            if (
              saved?.state === "delivered" ||

              saved?.state === "failed"
            ) {
              return saved;
            }

            if (
              saved &&
              result.state === "accepted"
            ) {
              return saved;
            }

            tx.set(
              test,

              {
                ...result,

                version,

                owner: scope.owner,

                project: scope.project,

                digest,

                domain,

                createdAt:
                  saved?.createdAt ?? now,

                checkedAt: now,

                checkedBy: user!.uid
              }
            );

            return result;
          }

          return saved;
        }
      );
    }

    /* ======================================
       PREVENT DUPLICATE TEST SUBMISSIONS
       ====================================== */

    const prior = await record();

    if (
      action === "status" &&
      !prior
    ) {
      throw new Blocked(
        "Send the test first.",

        409
      );
    }

    if (
      prior &&

      (
        action === "send" ||

        [
          "delivered",
          "failed"
        ].includes(prior.state)
      )
    ) {
      return reply({
        state: prior.state
      });
    }

    /* ======================================
       RESEND PROVIDER COMMUNICATION
       ====================================== */

    const send =
      action === "send";

    const response = await fetch(
      "https://api.resend.com/emails" +

      (
        send
          ? ""
          : "/" + prior!.id
      ),

      {
        method: send
          ? "POST"
          : "GET",

        redirect: "error",

        cache: "no-store",

        signal:
          AbortSignal.timeout(8000),

        headers: {
          Authorization:
            "Bearer " + key,

          ...(
            send

              ? {
                  "Content-Type":
                    "application/json",

                  "Idempotency-Key":
                    "website-test-" +

                    hash(
                      job +
                      ":" +
                      test.id
                    )
                }

              : {}
          )
        },

        body: send

          ? JSON.stringify({
              from,

              to: [
                recipient
              ],

              subject,

              text:
                "Simulated delivery check for the StockAI-Pro website email service."
            })

          : undefined
      }
    );

    if (!response.ok) {
      throw new Blocked(
        "Resend could not confirm the test. Check permissions.",

        503
      );
    }

    const data =
      await response.json();

    /* VALIDATE PROVIDER MESSAGE ID */

    if (
      typeof data.id !== "string" ||

      !uuid.test(data.id)
    ) {
      throw Error();
    }

    let state = "accepted";

    /* ======================================
       RETRIEVE PROVIDER DELIVERY STATUS
       ====================================== */

    if (!send) {
      if (
        data.id !== prior!.id ||

        data.subject !== subject ||

        !Array.isArray(data.to) ||

        data.to.length !== 1 ||

        data.to[0] !== recipient
      ) {
        throw Error();
      }

      state =
        data.last_event === "delivered"

          ? "delivered"

          : [
              "bounced",
              "failed",
              "complained",
              "suppressed",
              "canceled"
            ].includes(
              data.last_event
            )

              ? "failed"

              : "pending";
    }

    /* ======================================
       COMMIT VERIFIED TEST RESULT
       ====================================== */

    const saved = await record({
      id: data.id,

      state
    });

    return reply({
      state: saved?.state
    });
  } catch (error) {
    if (error instanceof Blocked) {
      return reply(
        {
          error: error.message
        },

        error.status
      );
    }

    return reply(
      {
        error:
          "Email test unconfirmed. Check its status before retrying."
      },

      503
    );
  }
}
