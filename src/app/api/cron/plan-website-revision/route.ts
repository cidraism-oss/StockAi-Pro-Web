import { randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { database } from "@/lib/store";

import {
  revisionProvider,
  planWebsiteRevision
} from "@/lib/websiteRevisionPlan";

import {
  revisionInput,
  validRules,
  readRevisionInput
} from "@/lib/revisionInput";

import { hash } from "@/lib/previewAccess.mjs";
import { inspect } from "@/lib/buildGuard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 90;

function reply(
  state: string,
  status = 200
) {
  return Response.json(
    { state },
    {
      status,
      headers: { "Cache-Control": "no-store" }
    }
  );
}

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;

  if (
    !secret ||
    req.headers.get("authorization") !==
      "Bearer " + secret
  ) {
    return reply("unauthorized", 401);
  }

  const mode = new URL(req.url)
    .searchParams.get("mode");

  if (mode !== "test" && mode !== "live") {
    return reply("invalid_mode", 400);
  }

  try {
    const db = database();

    const queue = db
      .collection("coreWebsiteRevisions")
      .where("mode", "==", mode);

    const token = randomUUID();

    const claim = await db.runTransaction(
      async tx => {
        const [
          flags,
          platform,
          guard
        ] = await tx.getAll(
          db.doc("settings/coreEngines"),
          db.doc("settings/platform"),
          db.doc("settings/buildGuard")
        );

        if (
          flags.get("core") !== true ||
          flags.get("website") !== true ||
          platform.get("maintenance") === true ||
          platform.get("demosPaused") === true
        ) {
          return { state: "paused" };
        }

        const now = Date.now();

        const row = (
          await tx.get(
            queue
              .where("status", "==", "planning")
              .where("leaseUntil", "<=", now)
              .orderBy("leaseUntil")
              .limit(1)
          )
        ).docs[0] ?? (
          await tx.get(
            queue
              .where("status", "==", "verified")
              .where("updated", "<=", now)
              .orderBy("updated")
              .limit(1)
          )
        ).docs[0];

        if (!row) {
          return { state: "idle" };
        }

        const ref = row.ref;

        function hold(reason: string) {
          tx.update(ref, {
            status: "held",
            reason,
            token: null,
            leaseUntil: null,
            updated: now
          });

          return { state: "held" };
        }

        const data = row.data();

        if (data.status === "planning") {
          return hold("planning_outcome_unknown");
        }

        const {
          owner,
          project,
          job,
          sourceReceipt,
          notesHash
        } = data;

        const attempts = data.planAttempts ?? 0;

        if (
          data.mode !== mode ||
          !/^[a-f0-9]{64}$/.test(row.id) ||
          !Number.isSafeInteger(attempts) ||
          attempts < 0 ||
          attempts >= 3
        ) {
          return hold("invalid_planning_request");
        }

        const review = await tx.get(
          db.doc("coreWebsiteReviews/" + row.id)
        );

        const input = await revisionInput(
          db,
          tx,
          review,
          row
        );

        if (!input || !input.allowed) {
          return hold(
            "review_or_allowance_changed"
          );
        }

        const { notes, account } = input;

        const rules = guard.get("rules") ?? [];

        if (!validRules(rules)) {
          return hold("invalid_rules");
        }

        const check = inspect(notes, rules);

        if (check.action !== "allow") {
          tx.create(
            db.collection("coreGuardEvents").doc(),
            {
              ...check,
              uid: owner,
              stage: "revision_planning",
              reviewId: row.id,
              at: now,
              version: guard.get("version") ?? 0
            }
          );

          return hold("policy");
        }

        const leaseUntil = now + 120000;

        tx.update(ref, {
          status: "planning",
          token,
          leaseUntil,
          updated: now,
          planAttempts: attempts + 1,
          reason: null
        });

        return {
          state: "planning",
          ref,
          owner,
          project,
          job,
          sourceReceipt,
          notesHash,
          notes,
          rules,
          attempts: attempts + 1,
          leaseUntil,

          snapshots: [
            review,
            account,
            guard,
            flags,
            platform
          ]
        };
      }
    );

    if (!claim.ref) {
      return reply(claim.state);
    }

    const {
      ref,
      owner,
      project,
      job,
      sourceReceipt,
      notesHash
    } = claim;

    let result:
      | Awaited<ReturnType<typeof planWebsiteRevision>>
      | undefined;

    let failure = "source_read_failed";

    try {
      const files = await readRevisionInput(
        db,
        job,
        { owner, project, mode },
        sourceReceipt
      );

      if (claim.leaseUntil - Date.now() < 60000) {
        throw Error("Insufficient time");
      }

      failure = "planning_outcome_unknown";

      result = await planWebsiteRevision(
        {
          files,
          sourceReceipt,
          notesHash,
          notes: claim.notes,
          rules: claim.rules
        },

        revisionProvider(
          db,
          ref,
          token,
          claim.leaseUntil,
          claim.snapshots,
          "plan"
        )
      );

# StockAI-Pro — Engine Delivery 74.07

**Files 046–050 | Five full replacements**

This delivery covers the automated website revision engine, including customer-requested changes, internal theme switching, revision generation, automated repair and external AI controls.

| Progress | Files |
|---|---:|
| Total planned | 249 |
| Previously delivered | 45 |
| This delivery | 5 |
| Total delivered | 50 |
| Remaining | **199** |
| File delivery progress | **20.08%** |

### Validation completed

- TypeScript passed.
- All 93 existing automated tests passed.
- Internal theme switching passed.
- Duplicate theme change detection passed.
- Custom CSS preservation during internal switching passed.
- Independent-only external repair blocking passed.

No additional hardware or paid storage is required for this delivery.

---

# FILE 046 — FULL REPLACEMENT

**Path**
```text
src/lib/websiteRevisionPlan.ts
