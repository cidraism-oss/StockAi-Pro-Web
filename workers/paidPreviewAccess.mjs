import {
  digest,

  unpack
} from "./paidCandidate.mjs";

const valid = s =>
  typeof s === "string" &&
  /^[a-f0-9]{64}$/.test(s);

export async function paidPreviewAccess(
  db,

  api,

  image,

  uid,

  key,

  load = false
) {
  if (
    !valid(key) ||

    !valid(image) ||

    typeof uid !== "string" ||

    !uid
  ) {
    throw Error("Preview denied");
  }

  return db.runTransaction(
    async tx => {
      const ref = db.doc(
        "paidRevisionPreviewPackages/" + key
      );

      const [
        pkg,

        queue,

        candidate,

        audit,

        plan,

        flags,

        platform
      ] = await tx.getAll(
        ref,

        db.doc(
          "revisionPlanningQueue/" + key
        ),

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
        ),

        db.doc(
          "settings/platform"
        )
      );

      const p = pkg.data();

      const c = candidate.data();

      const q = queue.data();

      const a = audit.data();

      const t = plan.data();

      if (
        !p ||

        !c ||

        !q ||

        !a ||

        !t ||

        !platform.exists ||

        platform.get("maintenance") ||

        flags.get("core") !== true ||

        flags.get("website") !== true ||

        flags.get("paidRevisionPreview") === false ||

        p.image !== image ||

        p.state !== "pending_preview" ||

        !valid(p.digest) ||

        !valid(p.review) ||

        !valid(p.productionDigest) ||

        !valid(p.planDigest) ||

        !valid(p.draftDigest) ||

        [p, c, q, t].some(
          x =>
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

        [c, q].some(
          x =>
            x.state !== "preview_staged" ||

            x.previewDigest !== p.digest ||

            x.planDigest !== p.planDigest ||

            x.draftDigest !== p.draftDigest
        ) ||

        c.image !== image ||

        c.checkedAt !== p.checkedAt ||

        c.digest !== p.originalDigest ||

        c.checkedDigest !== c.digest ||

        c.productionDigest !== p.productionDigest ||

        t.planDigest !== p.planDigest ||

        t.productionDigest !== p.productionDigest ||

        t.requestId !== digest([
          uid,

          p.project,

          p.review
        ]) ||

        a.key !== key ||

        a.previewDigest !== p.digest ||

        a.at !== p.createdAt ||

        !(
          a.action === "clean"

            ? !c.repair &&
              c.digest === p.digest

            : a.action === "approve" &&
              c.repair?.approved === true &&
              c.repair.passed === true &&
              c.repair.candidate === p.digest
        )
      ) {
        throw Error(
          "Preview unavailable"
        );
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

      const r =
        request.data();

      const b =
        payment.data();

      if (
        !r ||

        !b ||

        r.key !== key ||

        r.owner !== uid ||

        r.project !== p.project ||

        r.review !== p.review ||

        r.job !== t.job ||

        r.state !== "paid" ||

        r.paymentStatus !== "verified" ||

        r.reference !== reference ||

        b.reference !== reference ||

        b.customerId !== uid ||

        b.project !== p.project ||

        b.agreementId !== t.job ||

        b.mode !== "live" ||

        b.status !== "success" ||

        b.provider !== "paystack" ||

        b.productType !== "website-revision" ||

        b.currency !== "ZAR" ||

        source.get("digest") !==
          p.productionDigest ||

        source.get("base") !== p.base
      ) {
        throw Error(
          "Preview no longer current"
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
          "Stale preview"
        );
      }

      const snapshot = {
        base: p.base,

        digest: p.digest
      };

      if (!load) {
        return snapshot;
      }

      if (
        !Number.isInteger(p.count) ||

        p.count < 1 ||

        p.count > 20
      ) {
        throw Error(
          "Invalid chunks"
        );
      }

      const chunks =
        await tx.getAll(
          ...Array.from(
            {
              length: p.count
            },

            (_, i) =>
              ref
                .collection("chunks")
                .doc(String(i))
          )
        );

      return {
        ...snapshot,

        files:
          unpack(
            p,

            chunks.map(
              s => s.get("data")
            )
          )
      };
    }
  );
}
