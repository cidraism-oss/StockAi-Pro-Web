import {
  createHash
} from "node:crypto";

import {
  identity
} from "../../../../../lib/identity";

import {
  cents,
  draft
} from "../../../../../lib/accounting";

export const runtime = "nodejs";

function send(
  data: unknown,
  status = 200
) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store"
    }
  });
}

export async function POST(req: Request) {
  try {
    const user = await identity(req);

    if (
      user?.role !== "admin" ||
      user.uid !== process.env.STOCKAI_OWNER_UID
    ) {
      return send(
        {
          error: "Owner access required"
        },
        403
      );
    }

    const form = await req.formData();

    const get = (k: string) =>
      String(form.get(k) ?? "").trim();

    const rep = get("rep");

    const month = get("month");

    const action = get("action");

    if (
      !/^[A-Za-z0-9_-]{1,128}$/.test(rep) ||
      /^__.*__$/.test(rep) ||
      !/^20\d\d-(0[1-9]|1[012])$/.test(month)
    ) {
      return send(
        {
          error: "Check rep ID and month"
        },
        400
      );
    }

    const staff = user.db
      .collection("payrollStaff")
      .doc(rep);

    const runs = staff.collection("runs");

    const run = runs.doc(month);

    if (action === "load") {
      const [p, r, h] = await Promise.all([
        staff.get(),
        run.get(),
        runs
          .orderBy("month", "desc")
          .limit(24)
          .get()
      ]);

      return send({
        profile: p.data() ?? null,
        slip: r.data() ?? null,
        history: h.docs.map(d => d.id)
      });
    }

    const result =
      await user.db.runTransaction(
        async tx => {
          const saved = await tx.get(staff);

          const version =
            saved.get("version") ?? 0;

          if (
            String(version) !== get("version")
          ) {
            return {
              error: "Reload the profile"
            };
          }

          if (action === "save") {
            const fields = [
              "name",
              "job",
              "employer",
              "address",
              "type",
              "bank4",
              "tax4",
              "salary"
            ];

            const profile = Object.fromEntries(
              fields.map(k => [k, get(k)])
            );

            if (
              fields.some(
                k =>
                  !profile[k] ||
                  profile[k].length > 160
              ) ||
              !/^\d{4}$/.test(profile.bank4) ||
              !/^\d{4}$/.test(profile.tax4) ||
              ![
                "salary",
                "commission",
                "contractor"
              ].includes(profile.type) ||
              (profile.type === "salary") !==
                (cents(profile.salary) > 0)
            ) {
              return {
                error:
                  "Check profile. Only salaried staff have a positive basic salary."
              };
            }

            const record = {
              ...profile,
              version: version + 1,
              updated: Date.now(),
              by: user.uid
            };

            tx.create(
              staff
                .collection("versions")
                .doc(String(version + 1)),
              record
            );

            tx.set(staff, record);

            return {
              profile: record
            };
          }

          const p = saved.data();

          if (
            !p ||
            p.type === "contractor"
          ) {
            return {
              error: "Employee profile required"
            };
          }

          if (
            ![
              "preview",
              "approve"
            ].includes(action)
          ) {
            return {
              error: "Unknown action"
            };
          }

          if ((await tx.get(run)).exists) {
            return {
              error:
                "Already approved. Load the record."
            };
          }

          const rows = await tx.get(
            user.db
              .collection("commissionLedger")
              .where("repId", "==", rep)
              .where("month", "==", month)
              .limit(5001)
          );

          if (rows.size > 5000) {
            return {
              error:
                "Ledger requires manual reconciliation"
            };
          }

          let commission = 0;

          const events = [];

          for (const doc of rows.docs) {
            const {
              category,
              delta
            } = doc.data();

            if (
              ![
                "first",
                "renewal"
              ].includes(category) ||
              !Number.isSafeInteger(delta) ||
              delta < 0 ||
              delta >= 1e10
            ) {
              return {
                error:
                  "Review refunds, payouts or invalid ledger entries first"
              };
            }

            commission += delta;

            events.push([
              doc.id,
              category,
              delta
            ]);
          }

          const uif = cents(get("uif"));

          const sdl = cents(get("sdl"));

          const age = get("age");

          const calc = draft(
            month,
            cents(p.salary),
            commission,
            uif,
            sdl,
            age
          );

          const basis = get("basis");

          const reference = get("reference");

          const paye = get("paye")
            ? cents(get("paye"))
            : null;

          if (
            !calc.gross ||
            ![
              "tables",
              "directive"
            ].includes(basis) ||
            reference.length > 80 ||
            (
              paye !== null &&
              paye + calc.uif > calc.gross
            )
          ) {
            return {
              error:
                "Check earnings, PAYE and review details"
            };
          }

          const slip = {
            rep,
            month,
            profile: p,
            age,
            uifBase: uif,
            sdlBase: sdl,
            basis,
            reference,
            entries: rows.size,

            estimate:
              basis === "tables"
                ? calc.paye
                : null,

            pay: {
              ...calc,
              paye,

              net:
                paye === null
                  ? null
                  : calc.gross -
                    paye -
                    calc.uif
            }
          };

          const token = createHash("sha256")
            .update(
              JSON.stringify([
                rep,
                month,
                version,
                events,
                age,
                uif,
                sdl,
                basis,
                reference,
                slip.pay
              ])
            )
            .digest("hex");

          if (action === "preview") {
            return {
              slip,
              token
            };
          }

          if (
            get("token") !== token ||
            paye === null ||
            !reference ||
            get("checked") !== "yes" ||
            month >=
              new Date(
                Date.now() + 7200000
              )
                .toISOString()
                .slice(0, 7)
          ) {
            return {
              error:
                "Preview again, verify deductions and use a completed month"
            };
          }

          const approved = {
            ...slip,
            token,
            approvedAt: Date.now(),
            approvedBy: user.uid
          };

          tx.create(run, approved);

          return {
            slip: approved
          };
        }
      );

    return send(
      result,
      "error" in result ? 409 : 200
    );
  } catch {
    return send(
      {
        error:
          "Check amounts, tax year and Firebase. Reload before retrying."
      },
      400
    );
  }
}
