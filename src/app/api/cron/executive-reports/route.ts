import {
  randomUUID
} from "node:crypto";

import {
  database
} from "@/lib/store";

import {
  collect,
  due,
  type Report
} from "@/lib/executiveReports";

import {
  envelope,
  deliver
} from "@/lib/executiveReportEmail";

export const dynamic =
  "force-dynamic";

export const runtime =
  "nodejs";

export const maxDuration = 60;

/* ==========================================
   STOCKAI-PRO EXECUTIVE REPORT PROCESSOR
   ========================================== */

const reply = (
  state: string,
  status = 200
) =>
  Response.json(
    {
      state
    },

    {
      status,

      headers: {
        "Cache-Control":
          "no-store"
      }
    }
  );

/* ==========================================
   AUTOMATED REPORTING ENDPOINT
   ========================================== */

export async function GET(
  req: Request
) {
  const secret =
    process.env.CRON_SECRET;

  /* Verify scheduler authentication. */

  if (
    !secret ||
    req.headers.get("authorization") !==
      "Bearer " + secret
  ) {
    return reply(
      "denied",
      401
    );
  }

  try {
    const db = database();

    const cfg = db.doc(
      "settings/executiveReports"
    );

    const claim = randomUUID();

    /* ======================================
       RESERVE THE NEXT REPORTING PERIOD
       ====================================== */

    const job = await db.runTransaction(
      async tx => {
        const c = await tx.get(cfg);

        const now = Date.now();

        if (
          !c.exists ||

          !process.env.STOCKAI_OWNER_UID ||

          c.get("owner") !==
            process.env.STOCKAI_OWNER_UID
        ) {
          return null;
        }

        const next = {
          ...c.get("next")
        };

        /* Respect active recovery intervals. */

        for (
          const k of Object.keys(next)
        ) {
          if (
            c.get("wait." + k) > now
          ) {
            delete next[k];
          }
        }

        const p = due(
          next,
          now
        );

        if (!p) {
          return null;
        }

        const ref = db
          .collection("coreExecutiveReports")
          .doc(p.id);

        const row = await tx.get(ref);

        /* ==================================
           PREVENT DUPLICATE REPORTS
           ================================== */

        if (
          [
            "sent",
            "archived",
            "review"
          ].includes(
            row.get("state")
          )
        ) {
          tx.update(
            cfg,
            {
              ["next." + p.kind]:
                p.next
            }
          );

          return null;
        }

        /* Another processor owns this job. */

        if (
          row.get("until") > now
        ) {
          return null;
        }

        /* ==================================
           CREATE A TWO-MINUTE PROCESSING LEASE
           ================================== */

        tx.set(
          ref,

          {
            claim,

            until:
              now + 120000,

            state:
              "working"
          },

          {
            merge: true
          }
        );

        tx.update(
          cfg,

          {
            ["wait." + p.kind]:
              now + 120000
          }
        );

        return {
          ref,

          p,

          prior:
            row.get("report") as
              Report | undefined,

          email:
            c.get("email") === true
        };
      }
    );

    if (!job) {
      return reply("idle");
    }

    const {
      ref,
      p
    } = job;

    /* ======================================
       REUSE PREVIOUSLY PREPARED REPORTS
       ====================================== */

    const report =
      job.prior ??
      await collect(
        db,
        p
      );

    /*
       Store the report before contacting
       the email provider.
    */

    if (!job.prior) {
      await db.runTransaction(
        async tx => {
          if (
            (
              await tx.get(ref)
            ).get("claim") !== claim
          ) {
            throw Error();
          }

          tx.update(
            ref,

            {
              report,

              state:
                "prepared"
            }
          );
        }
      );
    }

    /* ======================================
       PREPARE VERIFIED EMAIL DELIVERY
       ====================================== */

    const mail =
      job.email
        ? await envelope(report)
        : null;

    /* ======================================
       VERIFY CONFIGURATION BEFORE SENDING
       ====================================== */

    const state = await db.runTransaction(
      async tx => {
        const [
          c,
          r
        ] = await tx.getAll(
          cfg,
          ref
        );

        if (
          r.get("claim") !== claim ||

          c.get(
            "next." + p.kind
          ) !== p.end ||

          c.get("owner") !==
            process.env.STOCKAI_OWNER_UID ||

          c.get("email") !== job.email
        ) {
          return "changed";
        }

        const now = Date.now();

        const first =
          r.get("first") ?? now;

        /* ==================================
           UNCERTAIN DELIVERY PROTECTION
           ================================== */

        const review =
          r.get("first") !== undefined &&

          (
            now - first >=
              23 * 3600000 ||

            mail?.hash !==
              r.get("hash")
          );

        const state =
          review
            ? "review"
            : mail
              ? "sending"
              : "archived";

        tx.update(
          ref,

          {
            report,

            state,

            first,

            hash:
              r.get("hash") ??
              mail?.hash ??
              ""
          }
        );

        /*
           Archive-only mode and uncertain
           deliveries advance the schedule.
        */

        if (state !== "sending") {
          tx.update(
            cfg,

            {
              ["next." + p.kind]:
                p.next,

              ["wait." + p.kind]:
                0
            }
          );
        }

        return state;
      }
    );

    if (
      !mail ||
      state !== "sending"
    ) {
      return reply(state);
    }

    /* ======================================
       SEND THE EXECUTIVE REPORT
       ====================================== */

    const providerId = await deliver(
      p.id,
      mail.body
    );

    /* ======================================
       RECORD CONFIRMED DELIVERY
       ====================================== */

    await db.runTransaction(
      async tx => {
        const [
          c,
          r
        ] = await tx.getAll(
          cfg,
          ref
        );

        if (
          r.get("claim") !== claim
        ) {
          throw Error();
        }

        tx.update(
          ref,

          {
            state:
              "sent",

            providerId,

            sentAt:
              Date.now()
          }
        );

        if (
          c.get(
            "next." + p.kind
          ) === p.end
        ) {
          tx.update(
            cfg,

            {
              ["next." + p.kind]:
                p.next,

              ["wait." + p.kind]:
                0
            }
          );
        }
      }
    );

    return reply("sent");
  } catch {
    /*
       Leave interrupted jobs available
       for recovery after the lease expires.
    */

    return reply(
      "unavailable",
      503
    );
  }
}
