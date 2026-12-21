import { identity } from "@/lib/identity";

import {
  sectorReport
} from "@/lib/sectorMemory";

import {
  specialistReport
} from "@/lib/specialists";

function send(
  body: unknown,
  status = 200
) {
  return Response.json(
    body,
    {
      status,

      headers: {
        "Cache-Control": "private, no-store"
      }
    }
  );
}

export async function GET(req: Request) {
  try {
    const user = await identity(req);

    if (
      user?.role !== "admin" ||

      !process.env.STOCKAI_OWNER_UID ||

      user.uid !== process.env.STOCKAI_OWNER_UID
    ) {
      return send({}, 403);
    }

    const mode = new URL(
      req.url
    ).searchParams.get("mode");

    if (
      mode !== "test" &&
      mode !== "live"
    ) {
      return send({}, 400);
    }

    const db = user.db;

    const jobs = db
      .collection("coreBuildJobs")
      .where("engine", "==", "website")
      .where("scope.delivery", "==", "demo")
      .where("scope.mode", "==", mode);

    const states = [
      "queued",
      "running",
      "held",
      "failed",
      "completed"
    ];

    const [
      queue,
      sectors,
      teams
    ] = await Promise.all([
      db.runTransaction(
        async tx => {
          const [
            all,
            ...counts
          ] = await Promise.all(
            [
              jobs,

              ...states.map(
                s => jobs.where(
                  "status",
                  "==",
                  s
                )
              )
            ].map(
              async q =>
                (
                  await tx.get(q.count())
                ).data().count
            )
          );

          const other =
            all -

            counts.reduce(
              (a, b) => a + b,
              0
            );

          if (other < 0) {
            throw Error();
          }

          return [
            {
              label: "Total",
              count: all
            },

            ...states.map(
              (label, i) => ({
                label,
                count: counts[i]
              })
            ),

            {
              label: "Other",
              count: other
            }
          ];
        },

        {
          readOnly: true
        }
      ),

      sectorReport(db, mode),

      specialistReport(db, mode)
    ]);

    const packages = sectors.reduce(
      (n, s) => n + s.total,
      0
    );

    const repaired = sectors.reduce(
      (n, s) => n + s.repaired,
      0
    );

    const priorities = teams
      .flatMap(
        t => t.lessons.map(
          l => ({
            team: t.team,

            paused: t.paused,

            checked: t.checked,

            issue: l.issue,

            tip: l.tip,

            count: l.count
          })
        )
      )
      .sort(
        (a, b) =>
          b.count - a.count ||

          a.team.localeCompare(b.team) ||

          a.issue.localeCompare(b.issue)
      )
      .slice(0, 10);

    return send({
      mode,

      at: Date.now(),

      queue,

      packages,

      repaired,

      priorities,

      sectors: sectors.map(
        s => ({
          title: s.title,

          total: s.total,

          repaired: s.repaired,

          coverage: s.coverage
        })
      )
    });

  } catch {
    return send({}, 503);
  }
}
