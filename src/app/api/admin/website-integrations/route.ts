import {
  FieldPath,
  type DocumentSnapshot
} from "firebase-admin/firestore";

import {
  identity
} from "@/lib/identity";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

/* ==========================================
   STOCKAI-PRO SUPER ADMIN
   WEBSITE INTEGRATION MANAGEMENT
   ========================================== */

const states = [
  "pending",
  "customer",
  "provider",
  "development",
  "testing"
];

const valid = (
  id: unknown
): id is string =>
  typeof id === "string" &&
  /^brief-[a-f0-9]{64}$/.test(id);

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
   IDENTIFY PROJECT INTEGRATIONS
   ========================================== */

function describe(
  job: DocumentSnapshot,

  design: DocumentSnapshot,

  review: DocumentSnapshot
) {
  const b = job.data();

  const a = design.data();

  const scope = b?.scope;

  /* VERIFY WEBSITE PROJECT OWNERSHIP */

  if (
    !valid(job.id) ||

    b?.engine !== "website" ||

    !scope ||

    scope.mode !== "live" ||

    scope.delivery !== "demo" ||

    scope.quoteId !== job.id ||

    !scope.owner ||

    !scope.project ||

    !a ||

    a.owner !== scope.owner ||

    a.project !== scope.project ||

    a.mode !== "live" ||

    a.quoteId !== job.id ||

    a.operation !== job.id + ":design" ||

    !/^[a-f0-9]{64}$/.test(a.digest) ||

    a.design?.engine !== "website" ||

    !Array.isArray(a.design.modules)
  ) {
    return null;
  }

  /* ========================================
     VERIFY EXISTING REVIEW VERSION
     ======================================== */

  const saved = review.data();

  const current =
    saved?.digest === a.digest &&

    saved?.owner === scope.owner &&

    saved?.project === scope.project;

  const services: {
    id: string;

    title: string;

    setup: string;

    state: string;
  }[] = [];

  /* ========================================
     IDENTIFY EXTERNAL WEBSITE SERVICES
     ======================================== */

  for (
    const item of a.design.modules
  ) {
    if (
      item?.kind !== "External service" ||

      typeof item.id !== "string" ||

      !/^[a-z][a-z0-9_]{0,63}$/.test(
        item.id
      ) ||

      services.some(
        s => s.id === item.id
      )
    ) {
      continue;
    }

    const integration =
      Array.isArray(
        a.design.integrations
      )

        ? a.design.integrations.find(
            (i: {
              id: string;
            }) => i?.id === item.id
          )

        : undefined;

    const state = current
      ? saved?.states?.[item.id]
      : undefined;

    services.push({
      id: item.id,

      title: String(
        item.title || item.id
      ).slice(0, 100),

      setup: String(
        integration?.setup ||
        "Confirm provider and project requirements."
      ).slice(0, 300),

      state: states.includes(state)
        ? state
        : "pending"
    });
  }

  if (!services.length) {
    return null;
  }

  return {
    job: job.id,

    project: scope.project,

    digest: a.digest,

    status: b.status || "unknown",

    version: current
      ? saved?.version ?? 0
      : 0,

    services
  };
}

/* ==========================================
   SUPER ADMIN REQUEST HANDLER
   ========================================== */

async function handle(req: Request) {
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

    const jobs = user.db.collection(
      "coreBuildJobs"
    );

    const reviews = user.db.collection(
      "coreWebsiteIntegrationReviews"
    );

    /* ======================================
       RETRIEVE WEBSITE INTEGRATION QUEUE
       ====================================== */

    if (req.method === "GET") {
      const after = new URL(
        req.url
      ).searchParams.get("after");

      if (
        after &&

        (
          after.includes("/") ||

          after.length > 1500 ||

          /^\.{1,2}$/.test(after)
        )
      ) {
        return reply(
          {
            error: "Invalid page."
          },

          400
        );
      }

      let query = jobs
        .where(
          "engine",
          "==",
          "website"
        )
        .orderBy(
          FieldPath.documentId()
        );

      if (after) {
        query = query.startAfter(
          after
        );
      }

      /* LIMIT DATABASE READS PER REQUEST */

      const page = await query
        .select(
          "engine",
          "scope",
          "status"
        )
        .limit(13)
        .get();

      const rows = page.docs
        .slice(0, 12)
        .filter(
          row =>
            valid(row.id) &&

            row.get("scope.mode") ===
              "live" &&

            row.get("scope.delivery") ===
              "demo"
        );

      /* ====================================
         RETRIEVE CUSTOMER ARCHITECTURES
         ==================================== */

      const records = rows.length

        ? await user.db.getAll(
            ...rows.flatMap(
              row => [
                row.ref
                  .collection("artifacts")
                  .doc("architecture-v1"),

                reviews.doc(row.id)
              ]
            )
          )

        : [];

      const items = rows
        .map(
          (row, i) =>
            describe(
              row,

              records[i * 2],

              records[i * 2 + 1]
            )
        )
        .filter(Boolean);

      return reply({
        items,

        next:
          page.size > 12
            ? page.docs[11].id
            : ""
      });
    }

    /* ======================================
       UPDATE INTEGRATION REVIEW STATUS
       ====================================== */

    const {
      job,
      digest,
      service,
      state,
      version
    } = await readJson(
      req,
      2048
    );

    if (
      !valid(job) ||

      typeof service !== "string" ||

      !states.includes(state) ||

      !Number.isSafeInteger(version) ||

      version < 0
    ) {
      throw new Blocked(
        "Invalid review."
      );
    }

    const ref = jobs.doc(job);

    const target = reviews.doc(job);

    const result =
      await user.db.runTransaction(
        async tx => {
          const [
            build,
            design,
            prior
          ] = await tx.getAll(
            ref,

            ref
              .collection("artifacts")
              .doc("architecture-v1"),

            target
          );

          const item = describe(
            build,
            design,
            prior
          );

          /* PREVENT STALE REVIEW UPDATES */

          if (
            !item ||

            item.digest !== digest ||

            item.version !== version
          ) {
            throw new Blocked(
              "The design or review changed. Refresh before saving.",

              409
            );
          }

          /* VERIFY SERVICE BELONGS TO PROJECT */

          const selected =
            item.services.find(
              s => s.id === service
            );

          if (!selected) {
            throw new Blocked(
              "Service is outside this design.",

              400
            );
          }

          selected.state = state;

          item.version++;

          /* ==================================
             SAVE REVIEW INFORMATION

             Existing build, payment and
             publication records remain intact.
             ================================== */

          tx.set(
            target,

            {
              job,

              project: item.project,

              owner:
                build.get("scope.owner"),

              digest,

              version: item.version,

              updatedAt: Date.now(),

              updatedBy: user.uid,

              states: Object.fromEntries(
                item.services.map(
                  s => [
                    s.id,
                    s.state
                  ]
                )
              )
            }
          );

          return item;
        }
      );

    return reply({
      item: result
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
          "Integration reviews unavailable. Please retry."
      },

      503
    );
  }
}

/* ==========================================
   AVAILABLE ADMIN OPERATIONS
   ========================================== */

export const GET = handle;

export const POST = handle;
