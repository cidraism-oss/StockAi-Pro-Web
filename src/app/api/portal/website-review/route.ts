import { identity } from "@/lib/identity";
import { access, hash } from "@/lib/previewAccess.mjs";
import { Blocked, readJson } from "@/lib/uploadShield";

function reply(body: object, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" }
  });
}

export async function POST(req: Request) {
  try {
    const user = await identity(req);
    if (user?.role !== "customer") return reply({}, 403);

    const { db, uid } = user;
    const { job, action, session, notes = "" } = await readJson(req, 16384);

    if (
      typeof job !== "string" ||
      !/^[A-Za-z0-9-]{1,100}$/.test(job) ||
      !["status", "approve", "request_changes"].includes(action) ||
      typeof notes !== "string" ||
      notes.length > 3000 ||
      (action === "request_changes" ? !notes.trim() : notes !== "") ||
      (action !== "status" &&
        (typeof session !== "string" || !/^[a-f0-9]{40}$/.test(session)))
    ) return reply({ error: "Invalid review details." }, 400);

    const result = await db.runTransaction(async tx => {
      const p = await access(db, tx, job, uid);

      if (!p) throw new Blocked("Preview unavailable.", 404);

      const id = hash(
        JSON.stringify([p.mode, uid, p.project, job, p.receipt])
      );

      const ref = db.doc("coreWebsiteReviews/" + id);

      const [review, purchase] = await tx.getAll(
        ref,
        db.doc("appBuilderPurchases/" + p.project)
      );

      const used = purchase.get("revisionsUsed") ?? 0;
      const limit = purchase.get("revisionLimit") ?? 4;

      if (
        !Number.isSafeInteger(used) ||
        used < 0 ||
        !Number.isSafeInteger(limit) ||
        limit < 0 ||
        limit > 4
      ) {
        throw new Blocked(
          "Revision allowance needs review.",
          409
        );
      }

      const summary = {
        used,
        limit,
        test: p.mode === "test"
      };

      const state =
        action === "approve"
          ? "approved"
          : "changes_requested";

      const message = notes.trim();

      if (review.exists) {
        const saved = review.data()!;

        if (
          saved.owner !== uid ||
          saved.project !== p.project ||
          saved.job !== job ||
          saved.receipt !== p.receipt ||
          saved.mode !== p.mode
        ) {
          throw new Blocked(
            "Review mismatch.",
            409
          );
        }

        if (
          action !== "status" &&
          (
            saved.state !== state ||
            saved.notes !== message ||
            saved.session !== session
          )
        ) {
          throw new Blocked(
            "A decision already exists. Refresh the review.",
            409
          );
        }

        return {
          ...summary,
          state: saved.state,
          notes: saved.notes
        };
      }

      if (action === "status") {
        return {
          ...summary,
          state: "pending"
        };
      }

      const opened = (
        await tx.get(
          db.doc("corePreviewSessions/" + session)
        )
      ).data();

      if (
        !p.ready ||
        !opened ||
        opened.owner !== uid ||
        opened.job !== job ||
        opened.mode !== p.mode ||
        opened.receipt !== p.receipt ||
        opened.lease !== p.lease ||
        opened.expires !== p.expires ||
        opened.expires <= Date.now() ||
        opened.ticketHash !== null ||
        typeof opened.cookieHash !== "string" ||
        !/^[a-f0-9]{64}$/.test(opened.cookieHash)
      ) {
        throw new Blocked(
          "Open the current preview before deciding.",
          409
        );
      }

      if (
        action === "request_changes" &&
        used >= limit
      ) {
        throw new Blocked(
          "No included revisions remain. Contact support.",
          409
        );
      }

      tx.create(ref, {
        owner: uid,
        job,
        project: p.project,
        mode: p.mode,
        receipt: p.receipt,
        session,
        state,
        notes: message,
        createdAt: Date.now()
      });

      return {
        ...summary,
        state,
        notes: message
      };
    });

    return reply(result);
  } catch (error) {
    if (error instanceof Blocked) {
      return reply(
        { error: error.message },
        error.status
      );
    }

    return reply(
      { error: "Review service unavailable." },
      503
    );
  }
}
