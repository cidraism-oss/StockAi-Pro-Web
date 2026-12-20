import {
  identity
} from "@/lib/identity";

const headers = {
  "Cache-Control": "private, no-store"
};

const limits = {
  uploads: 3,

  policy: 3,

  changes: 10,

  assistant: 20
};

type Feed = keyof typeof limits;

export async function GET(
  req: Request
) {
  try {
    const user =
      await identity(req);

    if (
      user?.role !== "admin" ||

      !process.env.STOCKAI_OWNER_UID ||

      user.uid !==
        process.env.STOCKAI_OWNER_UID
    ) {
      return new Response(
        null,

        {
          status: 403,

          headers
        }
      );
    }

    const { db } = user;

    const now = Date.now();

    const feeds = {
      uploads:
        db.collection(
          "shieldUploadEvents"
        ),

      policy:
        db.collection(
          "coreGuardEvents"
        ),

      changes:
        db.collection(
          "engineAudit"
        ),

      assistant:
        db.collectionGroup(
          "assistantRequests"
        )
    };

    const names =
      Object.keys(feeds) as Feed[];

    const results =
      await Promise.allSettled(
        names.map(
          key =>
            feeds[key]
              .where(
                "at",

                ">=",

                now - 600000
              )

              .where(
                "at",

                "<=",

                now
              )

              .orderBy(
                "at",

                "desc"
              )

              .limit(201)

              .get()
        )
      );

    const warnings: string[] = [];

    const alerts: {
      feed: Feed;

      actor: string;

      count: number;

      last: number;

      level: string;
    }[] = [];

    results.forEach(
      (result, i) => {
        const feed = names[i];

        if (
          result.status === "rejected"
        ) {
          warnings.push(
            feed + " unavailable"
          );

          return;
        }

        if (
          result.value.size > 200
        ) {
          warnings.push(
            feed +
            " limited to latest 200 records"
          );
        }

        const groups = new Map<
          string,

          {
            count: number;

            last: number;
          }
        >();

        for (
          const doc of
            result.value.docs.slice(
              0,

              200
            )
        ) {
          if (
            feed === "uploads" &&

            doc.get("decision") !==
              "blocked"
          ) {
            continue;
          }

          if (
            feed === "policy" &&

            doc.get("action") !==
              "block"
          ) {
            continue;
          }

          let actor =
            doc.get("actor");

          if (feed === "policy") {
            actor =
              doc.get("stage") ===
                "provider"

                ? "System worker"

                : doc.get("uid");
          }

          if (feed === "assistant") {
            const match =
              /^coreCreditAccounts\/([^/]+)\/wallets\/live\/assistantRequests\/chat-[a-f0-9]{64}$/
                .exec(
                  doc.ref.path
                );

            if (!match) {
              continue;
            }

            actor = match[1];
          }

          const at = doc.get("at");

          if (
            typeof actor !== "string" ||

            !actor ||

            !Number.isSafeInteger(at)
          ) {
            continue;
          }

          const group =
            groups.get(actor) ?? {
              count: 0,

              last: at
            };

          group.count++;

          group.last = Math.max(
            group.last,

            at
          );

          groups.set(
            actor,

            group
          );
        }

        for (
          const [
            actor,

            value
          ] of groups
        ) {
          if (
            value.count < limits[feed]
          ) {
            continue;
          }

          alerts.push({
            feed,

            actor,

            ...value,

            level:
              value.count >=
                limits[feed] * 2

                ? "High"

                : "Review"
          });
        }
      }
    );

    alerts.sort(
      (a, b) =>
        Number(
          b.level === "High"
        ) -

        Number(
          a.level === "High"
        ) ||

        b.last - a.last
    );

    return Response.json(
      {
        now,

        alerts,

        warnings
      },

      {
        headers
      }
    );
  } catch {
    return new Response(
      null,

      {
        status: 503,

        headers
      }
    );
  }
}
