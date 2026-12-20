import { FieldPath } from "firebase-admin/firestore";

import { identity } from "@/lib/identity";

import { validId } from "@/lib/engineQueue";

const reply = (
  data: unknown,
  status = 200
) =>
  Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store"
    }
  });

async function handle(req: Request) {
  try {
    const user = await identity(req);

    if (
      user?.role !== "admin" ||
      user.uid !== process.env.STOCKAI_OWNER_UID
    ) {
      return reply({}, 403);
    }

    const { db, uid } = user;

    const jobs = db.collection("coreBuildJobs");

    const params = new URL(req.url).searchParams;

    const post = req.method === "POST";

    const body = post
      ? await req.json().catch(() => null)
      : null;

    const id = post
      ? body?.id
      : params.get("id");

    if (!post && id === null) {
      const after = params.get("after");

      if (after && !validId(after)) {
        return reply({}, 400);
      }

      const query = jobs
        .where("engine", "==", "website")
        .where("scope.delivery", "==", "demo")
        .where("status", "==", "failed")
        .orderBy(FieldPath.documentId());

      const page = await (
        after
          ? query.startAfter(after)
          : query
      )
        .limit(26)
        .get();

      return reply({
        rows: page.docs.slice(0, 25).map(d => ({
          id: d.id,

          project: d.get("scope.project"),

          stage: d.get("stage")
        })),

        next:
          page.size > 25
            ? page.docs[24].id
            : null
      });
    }

    if (
      typeof id !== "string" ||
      !validId(id)
    ) {
      return reply({}, 400);
    }

    if (
      post &&
      (
        !["resume", "suspend"].includes(
          body.action
        ) ||

        typeof body.reason !== "string" ||

        !body.reason.trim() ||

        body.reason.length > 500
      )
    ) {
      return reply({}, 400);
    }

    const ref = jobs.doc(id);

    const history = ref.collection(
      "recoveryDecisions"
    );

    const event = history.doc();

    const result = await db.runTransaction(
      async tx => {
        const job = await tx.get(ref);

        if (
          !job.exists ||

          job.get("engine") !== "website" ||

          job.get("scope.delivery") !== "demo"
        ) {
          return null;
        }

        const order = [
          "plan",

          "design",

          "generate",

          ...(
            job.get("finance")
              ? ["finance"]
              : []
          ),

          "assistant",

          "voice",

          "isolation",

          "tests",

          "packageDemo"
        ];

        const index = job.get(
          "workflow.index"
        );

        const stage = Number.isInteger(index)
          ? order[index]
          : undefined;

        const tasks = await tx.getAll(
          ...order.map(k =>
            ref.collection("tasks").doc(k)
          )
        );

        const task = tasks[index];

        const attempts = task?.get("attempts");

        const receipts =
          job.get("workflow.receipts") ?? {};

        const version =
          job.updateTime!
            .toDate()
            .getTime() +
          "-" +
          job.updateTime!.nanoseconds;

        const review =
          job.get("status") === "failed" &&

          !job.get("retryAt") &&

          !job.get("retryStage") &&

          !job.get("active") &&

          !job.get("token");

        const canResume =
          review &&

          (
            stage === "isolation" ||
            stage === "packageDemo"
          ) &&

          job.get("workflow.version") === 1 &&

          job.get("scope.quoteId") === id &&

          job.get("scope.assistant") === true &&

          job.get("scope.voice") === true &&

          task.get("status") === "failed" &&

          !task.get("lease") &&

          task.get("operation") ===
            id + ":" + stage &&

          Number.isInteger(attempts) &&

          attempts > 0 &&

          attempts < 3 &&

          tasks.every((t, i) =>
            i < index
              ? (
                  t.get("status") ===
                    "completed" &&

                  t.get("operation") ===
                    id + ":" + order[i] &&

                  typeof receipts[order[i]] ===
                    "string" &&

                  !!receipts[order[i]] &&

                  t.get("receipt") ===
                    receipts[order[i]]
                )
              : (
                  !receipts[order[i]] &&

                  (
                    i === index ||
                    !t.exists
                  )
                )
          );

        if (post) {
          if (
            !review ||

            version !== body.version ||

            (
              body.action === "resume" &&
              !canResume
            )
          ) {
            return null;
          }

          const at = Math.max(
            Date.now(),

            job.get("updated") + 1
          );

          const entry = {
            at,

            actor: uid,

            target: id,

            action: body.action,

            stage: stage ?? "unknown",

            reason: body.reason.trim(),

            version
          };

          tx.create(event, entry);

          tx.create(
            db.collection("engineAudit")
              .doc(event.id),

            entry
          );

          tx.update(ref, {
            updated: at,

            retryable: false,

            status:
              body.action === "resume"
                ? "queued"
                : "failed",

            stage:
              body.action === "resume"
                ? "Recovery queued"
                : "Suspended by owner"
          });

          if (body.action === "resume") {
            tx.update(task.ref, {
              retryable: true
            });
          }

          return {
            ok: true
          };
        }

        const source = ref
          .collection("artifacts")
          .doc("source-v1");

        const manifest = await tx.get(source);

        const files = await tx.get(
          source.collection("files")
            .select("path", "status")
            .limit(513)
        );

        const events = await tx.get(
          history
            .orderBy("at", "desc")
            .limit(20)
        );

        return {
          id,

          version,

          review,

          canResume,

          stage: stage ?? "unknown",

          project:
            job.get("scope.project"),

          owner:
            job.get("scope.owner"),

          mode:
            job.get("scope.mode"),

          status:
            job.get("status"),

          label:
            job.get("stage"),

          reason:
            task?.get("reason"),

          attempts,

          cost:
            job.get("costCents"),

          profiles:
            manifest.get(
              "specialist.profiles"
            ) ?? [],

          files:
            files.docs.map(
              d => d.data()
            ),

          events:
            events.docs.map(
              d => d.data()
            )
        };
      }
    );

    return result
      ? reply(result)
      : reply({}, 409);
  } catch {
    return reply({}, 503);
  }
}

export {
  handle as GET,
  handle as POST
};
