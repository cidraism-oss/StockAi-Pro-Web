import {
  setMaxListeners
} from "node:events";

import {
  pathToFileURL
} from "node:url";

import {
  setTimeout as wait
} from "node:timers/promises";

/* ==========================================
   STOCKAI-PRO
   AUTOMATED WEBSITE PROCESSING SCHEDULER

   Coordinates the scheduled API endpoints
   used throughout the website lifecycle.
   ========================================== */

/* ==========================================
   SCHEDULED WEBSITE PROCESSING JOBS

   Each entry contains:
   API route name
   Processing interval in seconds
   Whether the route requires live mode
   ========================================== */

export const jobs = [
  [
    "shop-mail",
    60,
    true
  ],

  [
    "merchant-reconciliation",
    120,
    true
  ],

  [
    "website-onboarding",
    60,
    true
  ],

  [
    "website-demos",
    120
  ],

  [
    "verify-website-demo",
    120,
    true
  ],

  [
    "website-revisions",
    120
  ],

  [
    "plan-website-revision",
    120,
    true
  ],

  [
    "generate-website-revision",
    120,
    true
  ],

  [
    "assemble-website-revision",
    120,
    true
  ],

  [
    "verify-website-revision",
    120,
    true
  ],

  [
    "revision-mail",
    120
  ],

  [
    "prepare-website-release",
    60
  ],

  [
    "website-invoices",
    60
  ],

  [
    "website-invitations",
    60
  ],

  [
    "website-purchase-mail",
    60
  ],

  [
    "website-enquiry-mail",
    120
  ],

  [
    "core-recovery",
    300
  ]
];

/* ==========================================
   GENERATE SCHEDULED API ROUTE
   ========================================== */

export function route([
  name,
  ,
  mode
]) {
  return (
    "/api/cron/" +
    name +
    (mode ? "?mode=live" : "")
  );
}

/* ==========================================
   AUTHENTICATED API INVOCATION
   ========================================== */

export async function invoke(
  job,
  origin,
  secret,
  send = fetch
) {
  const response = await send(
    origin + route(job),
    {
      method: "GET",

      headers: {
        Authorization:
          "Bearer " + secret,

        Accept:
          "application/json"
      },

      redirect:
        "error",

      cache:
        "no-store",

      signal:
        AbortSignal.timeout(110000)
    }
  );

  /* ========================================
     VALIDATE SERVER RESPONSE
     ======================================== */

  if (
    !response.ok ||

    !response.headers
      .get("content-type")
      ?.includes("application/json")
  ) {
    await response.body?.cancel();

    throw Error(
      "Unexpected HTTP response " +
      response.status
    );
  }

  /* ========================================
     VALIDATE PROCESSING RESULT
     ======================================== */

  const data = await response.json();

  if (
    !data ||

    typeof data !== "object" ||

    data.error ||

    data.ok === false
  ) {
    throw Error(
      "Job returned an error"
    );
  }
}

/* ==========================================
   WEBSITE SCHEDULER STARTUP
   ========================================== */

async function main() {
  const args =
    process.argv.slice(2);

  /* ========================================
     SAFE DEFAULT AND DRY RUN

     Display the processing schedule without
     calling any production API endpoints.
     ======================================== */

  if (
    !args.length ||

    (
      args.length === 1 &&
      args[0] === "--dry-run"
    )
  ) {
    for (const job of jobs) {
      console.log(
        job[1] + "s",
        route(job)
      );
    }

    return;
  }

  /* ========================================
     REQUIRE EXPLICIT LIVE STARTUP
     ======================================== */

  if (
    args.length !== 1 ||
    args[0] !== "--live"
  ) {
    throw Error(
      "Use --dry-run or --live"
    );
  }

  /* ========================================
     LOAD EXISTING PLATFORM CONFIGURATION
     ======================================== */

  const secret =
    process.env.CRON_SECRET;

  const url = new URL(
    process.env.STOCKAI_PAYMENT_ORIGIN || ""
  );

  /* ========================================
     VERIFY SCHEDULER CREDENTIALS AND ORIGIN
     ======================================== */

  if (
    !secret?.trim() ||

    secret !== secret.trim() ||

    url.protocol !== "https:" ||

    url.username ||

    url.password ||

    url.href !== url.origin + "/"
  ) {
    throw Error(
      "Check CRON_SECRET and STOCKAI_PAYMENT_ORIGIN"
    );
  }

  /* ========================================
     CONTROLLED SCHEDULER SHUTDOWN
     ======================================== */

  const stop = new AbortController();

  setMaxListeners(
    jobs.length + 2,
    stop.signal
  );

  process.once(
    "SIGTERM",
    () => stop.abort()
  );

  process.once(
    "SIGINT",
    () => stop.abort()
  );

  /* ========================================
     INTERRUPTIBLE PROCESSING DELAY
     ======================================== */

  async function sleep(ms) {
    try {
      await wait(
        ms,
        undefined,
        {
          signal:
            stop.signal
        }
      );
    } catch (error) {
      if (!stop.signal.aborted) {
        throw error;
      }
    }
  }

  /* ========================================
     INDIVIDUAL JOB PROCESSING LOOP

     Each job waits for its previous
     invocation to complete before starting
     its next scheduled invocation.
     ======================================== */

  async function loop(
    job,
    offset
  ) {
    /* STAGGER INITIAL SERVER REQUESTS */

    await sleep(offset);

    let failures = 0;

    while (!stop.signal.aborted) {
      try {
        /* EXECUTE SCHEDULED JOB */

        await invoke(
          job,
          url.origin,
          secret
        );

        /* RESET FAILURE COUNTER */

        failures = 0;

        console.log(
          new Date().toISOString(),
          job[0],
          "responded"
        );
      } catch (error) {
        /* ==================================
           CONTROL REPEATED PROCESSING ERRORS
           ================================== */

        failures = Math.min(
          5,
          failures + 1
        );

        console.error(
          new Date().toISOString(),
          job[0],
          "failed",
          error.name
        );
      }

      /* ====================================
         AUTOMATIC RETRY DELAY

         Increase the delay following repeated
         failures, up to fifteen minutes.
         ==================================== */

      await sleep(
        Math.min(
          900,

          job[1] * 2 ** failures
        ) * 1000
      );
    }
  }

  /* ========================================
     START ALL WEBSITE PROCESSING JOBS

     Independent processing loops prevent a
     slow endpoint from stopping other jobs.
     ======================================== */

  await Promise.all(
    jobs.map(
      (job, i) =>
        loop(
          job,
          i * 3000
        )
    )
  );
}

/* ==========================================
   DIRECT WORKER EXECUTION

   Importing this module does not start
   production processing.
   ========================================== */

if (
  process.argv[1] &&

  import.meta.url ===
    pathToFileURL(
      process.argv[1]
    ).href
) {
  main().catch(() => {
    console.error(
      "Scheduler stopped. Check arguments and server configuration."
    );

    process.exitCode = 1;
  });
}
