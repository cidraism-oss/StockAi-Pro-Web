import {
  createHash,
  randomBytes
} from "node:crypto";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import type * as Production
  from "./productionAccess";

type API = Pick<
  typeof Production,
  "productionAccess" | "verifiedRelease"
>;

const hash = (s: string) =>
  createHash("sha256")
    .update(s)
    .digest("hex");

const valid = (
  s: unknown
): s is string =>
  typeof s === "string" &&
  /^[a-f0-9]{64}$/.test(s);

export async function currentPreview(
  db: Firestore,

  tx: Transaction,

  api: API,

  uid: string,

  key: string
) {
  if (!uid || !valid(key)) {
    throw Error("Invalid identity");
  }

  const ref = db.doc(
    "paidRevisionPreviewPackages/" + key
  );

  const queue = db.doc(
    "revisionPlanningQueue/" + key
  );

  const [
    pkg,

    job,

    candidate,

    audit,

    plan,

    flags
  ] = await tx.getAll(
    ref,

    queue,

    db.doc(
      "paidRevisionCandidates/" + key
    ),

    db.doc(
      "paidRevisionDecisions/" + key
    ),

    db.doc(
      "paidRevisionPlans/" + key
    ),

    db.doc(
      "settings/coreEngines"
    )
  );

  const p = pkg.data();

  const c = candidate.data();

  const t = plan.data();

  if (
    !p ||

    !c ||

    !t ||

    flags.get("paidRevisionPreview") !== true ||

    flags.get("website") !== true ||

    flags.get("core") !== true ||

    !valid(p.digest) ||

    !valid(p.review) ||

    p.state !== "pending_preview" ||

    [p, c, t, job.data()].some(
      x =>
        !x ||

        x.key !== key ||

        x.owner !== uid ||

        x.project !== p.project ||

        x.review !== p.review ||

        x.executionAuthorised !== false
    ) ||

    [p, c, t].some(
      x =>
        x.deploymentAuthorised !== false
    ) ||

    [c, job.data()!].some(
      x =>
        x.state !== "preview_staged" ||

        x.previewDigest !== p.digest ||

        x.planDigest !== p.planDigest ||

        x.draftDigest !== p.draftDigest
    ) ||

    audit.get("previewDigest") !== p.digest ||

    audit.get("key") !== key ||

    t.planDigest !== p.planDigest ||

    t.productionDigest !== p.productionDigest ||

    t.requestId !== hash(
      JSON.stringify([
        uid,

        p.project,

        p.review
      ])
    )
  ) {
    throw Error("Unavailable");
  }

  const reference =
    "stockai-revision-" + key;

  const [
    request,

    payment,

    source
  ] = await tx.getAll(
    db.doc(
      "liveRevisionRequests/" +
      t.requestId
    ),

    db.doc(
      "payments/" + reference
    ),

    db.doc(
      "coreWebsiteProductionSources/" +
      p.review
    )
  );

  const r = request.data();

  const b = payment.data();

  if (
    !r ||

    !b ||

    r.owner !== uid ||

    r.key !== key ||

    r.project !== p.project ||

    r.job !== t.job ||

    r.review !== p.review ||

    r.state !== "paid" ||

    r.paymentStatus !== "verified" ||

    r.reference !== reference ||

    b.customerId !== uid ||

    b.project !== p.project ||

    b.agreementId !== t.job ||

    b.reference !== reference ||

    b.status !== "success" ||

    b.mode !== "live" ||

    b.provider !== "paystack" ||

    b.productType !== "website-revision" ||

    b.currency !== "ZAR" ||

    source.get("digest") !==
      p.productionDigest
  ) {
    throw Error(
      "Payment or source changed"
    );
  }

  const {
    root
  } = await api.productionAccess(
    db,

    tx,

    uid,

    uid,

    p.project,

    "settings",

    ""
  );

  const live =
    await api.verifiedRelease(
      db,

      tx,

      await tx.get(root),

      uid,

      p.project
    );

  if (
    !live ||

    live.get("reviewId") !== p.review ||

    live.get("job") !== t.job ||

    live.get("sourceDigest") !== t.source ||

    live.get("receipt") !== t.receipt
  ) {
    throw Error(
      "Release changed"
    );
  }

  return {
    ref,

    queue,

    p
  };
}

export async function previewDecision(
  db: Firestore,

  api: API,

  uid: string,

  input: Record<string, unknown>
) {
  const {
    key,

    action,

    expected,

    note = ""
  } = input;

  if (
    !uid ||

    !valid(key) ||

    typeof action !== "string" ||

    ![
      "status",

      "open",

      "approve",

      "reject",

      "changes"
    ].includes(action) ||

    typeof note !== "string" ||

    note.length > 600 ||

    (
      action === "changes" &&
      !note.trim()
    ) ||

    (
      action !== "changes" &&
      note !== ""
    ) ||

    (
      action !== "status" &&
      !valid(expected)
    )
  ) {
    throw Error(
      "Invalid decision"
    );
  }

  return db.runTransaction(
    async tx => {
      const history = db.doc(
        "paidRevisionCustomerDecisions/" +
        key
      );

      const prior = (
        await tx.get(history)
      ).data();

      if (prior) {
        if (
          prior.owner !== uid ||

          (
            action !== "status" &&

            (
              prior.action !== action ||

              prior.digest !== expected ||

              prior.note !== note.trim()
            )
          )
        ) {
          throw Error(
            "Already decided"
          );
        }

        return {
          state:
            prior.state,

          digest:
            prior.digest,

          at:
            prior.at
        };
      }

      const {
        ref,

        queue,

        p
      } = await currentPreview(
        db,

        tx,

        api,

        uid,

        key
      );

      if (
        action === "status"
      ) {
        return {
          state:
            p.state,

          digest:
            p.digest
        };
      }

      if (
        expected !== p.digest
      ) {
        throw Error(
          "Refresh preview"
        );
      }

      const at =
        Date.now();

      if (
        action === "open"
      ) {
        const ticket =
          randomBytes(32)
            .toString("hex");

        const expiresAt =
          at + 60000;

        tx.create(
          db.doc(
            "paidPreviewTickets/" +
            hash(ticket)
          ),

          {
            uid,

            key,

            digest:
              p.digest,

            expiresAt,

            used:
              false
          }
        );

        return {
          state:
            p.state,

          ticket,

          expiresAt
        };
      }

      const state =
        action === "approve"

          ? "customer_approved"

          : action === "reject"

            ? "customer_rejected"

            : "changes_requested";

      const record = {
        key,

        owner:
          uid,

        project:
          p.project,

        review:
          p.review,

        digest:
          p.digest,

        productionDigest:
          p.productionDigest,

        action,

        state,

        note:
          note.trim(),

        at
      };

      tx.create(
        history,

        record
      );

      tx.update(
        ref,

        {
          state,

          decidedAt:
            at
        }
      );

      tx.update(
        queue,

        {
          state,

          decidedAt:
            at
        }
      );

      if (
        action === "approve"
      ) {
        tx.create(
          db.doc(
            "paidRevisionReleaseQueue/" +
            key
          ),

          {
            ...record,

            state:
              "pending_validation",

            deploymentAuthorised:
              false
          }
        );
      }

      return {
        state,

        digest:
          p.digest,

        at
      };
    }
  );
}
