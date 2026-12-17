import {
  createHash
} from "node:crypto";

import {
  identity
} from "@/lib/identity";

import {
  groups,
  review,
  validate
} from "@/lib/interview";

const hash = (
  s: string
) =>
  createHash("sha256")
    .update(s)
    .digest("hex");

const send = (
  data: unknown,
  status = 200
) =>
  Response.json(
    data,

    {
      status,

      headers: {
        "Cache-Control":
          "private, no-store"
      }
    }
  );

async function handle(
  req: Request
) {
  try {
    const u = await identity(req);

    if (
      u?.role !== "customer"
    ) {
      return send(
        {
          error:
            "Customer sign-in required."
        },

        403
      );
    }

    const customer =
      u.db.collection(
        "customers"
      ).doc(u.uid);

    const interviews =
      customer.collection(
        "interviews"
      );

    const head = interviews.doc(
      "scope"
    );

    const versions =
      head.collection(
        "versions"
      );

    const number = new URL(
      req.url
    ).searchParams.get(
      "version"
    );

    const write =
      req.method === "POST";

    const body = write
      ? await req
          .json()
          .catch(() => null)
      : null;

    return await u.db.runTransaction(
      async tx => {
        const [
          profile,
          user,
          current,
          draft
        ] = await tx.getAll(
          customer,

          u.db.collection(
            "users"
          ).doc(u.uid),

          head,

          interviews.doc(
            "draft"
          )
        );

        if (
          !profile.exists ||

          user.get(
            "role"
          ) !== "customer"
        ) {
          return send(
            {
              error:
                "Customer profile required."
            },

            403
          );
        }

        const latest =
          current.get(
            "latest"
          ) ?? 0;

        if (
          !write &&
          number !== null
        ) {
          if (
            !/^[1-9][0-9]{0,8}$/.test(
              number
            ) ||

            Number(number) > latest
          ) {
            return send(
              {
                error:
                  "Unknown version."
              },

              404
            );
          }

          const item =
            await tx.get(
              versions.doc(number)
            );

          return item.exists
            ? send({
                latest,

                record:
                  item.data()
              })

            : send(
                {
                  error:
                    "Version unavailable."
                },

                404
              );
        }

        const answers = validate(
          draft.get(
            "answers"
          ) ?? {}
        );

        const keys =
          groups(answers).flat();

        if (
          keys.some(
            k =>
              !answers[k]?.trim()
          )
        ) {
          return send(
            {
              latest,

              error:
                "Complete and save your interview first."
            },

            write ? 409 : 200
          );
        }

        const brief = review(
          answers
        );

        const id = hash(
          "analyst-v1:" + brief
        );

        const ai = await tx.get(
          customer.collection(
            "interviewAnalyses"
          ).doc(id)
        );

        const output =
          ai.get(
            "status"
          ) === "complete"

            ? ai.get("output")

            : null;

        const replies: string[] =
          output

            ? ai.get(
                "answers"
              ) ?? []

            : [];

        const options = [
          "essential",

          "optional",

          "integrations"
        ].flatMap(
          category =>
            (
              output?.[category] ?? []
            ).map(
              (text: string) => ({
                category,

                text
              })
            )
        );

        const followups =
          (
            output?.questions ?? []
          ).map(
            (
              question: string,
              i: number
            ) => ({
              question,

              answer:
                replies[i]?.trim() ??
                ""
            })
          );

        const source = {
          brief,

          draftVersion:
            draft.get("version"),

          analysis:
            ai.get(
              "status"
            ) ?? "none",

          revision:
            ai.get(
              "revision"
            ) ?? 0,

          options,

          followups,

          conflicts:
            output?.conflicts ?? [],

          feasibility:
            output?.feasibility ?? []
        };

        const key = hash(
          JSON.stringify(source)
        );

        if (!write) {
          return send({
            latest,

            source,

            key
          });
        }

        if (body?.key !== key) {
          return send(
            {
              error:
                "Interview or analysis changed. Reload before confirming."
            },

            409
          );
        }

        const {
          choices,
          note,
          confirmed
        } = body;

        if (
          confirmed !== true ||

          typeof note !== "string" ||

          note.length > 1000 ||

          !Array.isArray(choices) ||

          choices.length !==
            options.length ||

          choices.some(
            c =>
              ![
                "include",

                "exclude",

                "decide later"
              ].includes(c)
          )
        ) {
          return send(
            {
              error:
                "Review each recommendation and confirm your choices."
            },

            400
          );
        }

        const pending: string[] = [];

        const parts = [
          brief,

          "Required platform features: AI assistant and voice interaction."
        ];

        for (
          const {
            question,
            answer
          } of followups
        ) {
          if (answer) {
            parts.push(
              question +
              "\n" +
              answer
            );
          } else {
            pending.push(
              question
            );
          }
        }

        options.forEach(
          (
            {
              category,
              text
            },
            i
          ) => {
            if (
              choices[i] === "include"
            ) {
              parts.push(
                category +
                " — " +
                text
              );
            }

            if (
              choices[i] ===
                "decide later"
            ) {
              pending.push(
                text
              );
            }
          }
        );

        if (note.trim()) {
          pending.push(
            note.trim()
          );
        }

        pending.push(
          ...source.conflicts
        );

        if (
          keys.some(
            k =>
              /\b(unsure|undecided|tbd)\b/i.test(
                answers[k]!
              )
          ) ||

          replies.some(
            s =>
              /\b(unsure|undecided|tbd)\b/i.test(
                s
              )
          )
        ) {
          pending.push(
            "Clarify undecided interview answers."
          );
        }

        const scope = parts.join(
          "\n\n"
        );

        if (scope.length > 12000) {
          pending.push(
            "Scope exceeds the build input limit."
          );
        }

        const fingerprint = hash(
          JSON.stringify([
            key,

            choices,

            note.trim()
          ])
        );

        if (
          current.get(
            "fingerprint"
          ) === fingerprint
        ) {
          return send({
            version: latest
          });
        }

        if (
          body.latest !== latest
        ) {
          return send(
            {
              error:
                "Another version was saved. Reload first."
            },

            409
          );
        }

        const version =
          latest + 1;

        const record = {
          version,

          previous: latest,

          created: Date.now(),

          owner: u.uid,

          source,

          answers:
            Object.fromEntries(
              keys.map(
                k => [
                  k,
                  answers[k]
                ]
              )
            ),

          choices,

          scope,

          pending,

          fingerprint,

          status:
            pending.length

              ? "Needs clarification"

              : "Customer confirmed"
        };

        tx.create(
          versions.doc(
            String(version)
          ),

          record
        );

        tx.set(head, {
          latest: version,

          fingerprint
        });

        return send({
          version
        });
      }
    );
  } catch {
    return send(
      {
        error:
          "Brief unavailable. Reload to check the saved version."
      },

      503
    );
  }
}

export {
  handle as GET,

  handle as POST
};
