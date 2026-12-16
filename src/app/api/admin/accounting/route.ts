import { identity } from "../../../../lib/identity";

import {
  cents,
  draft,
  vat
} from "../../../../lib/accounting";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const send = (
    body: unknown,
    status = 200
  ) =>
    Response.json(body, {
      status,
      headers: {
        "Cache-Control": "private, no-store"
      }
    });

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

    const field = (key: string) =>
      String(form.get(key) ?? "");

    const amount = (key: string) =>
      cents(field(key));

    if (field("mode") === "vat") {
      return send(
        vat(
          amount("sales"),
          amount("purchases")
        )
      );
    }

    const rep = field("rep");

    const month = field("month");

    if (
      !/^[\w-]{1,128}$/.test(rep) ||
      field("mode") !== "employee"
    ) {
      return send(
        {
          error: "Check employee ID"
        },
        400
      );
    }

    const calculate = (commission: number) =>
      draft(
        month,
        amount("salary"),
        commission,
        amount("uif"),
        amount("sdl"),
        field("age")
      );

    if (
      !/^202(6-(0[3-9]|1[012])|7-0[12])$/.test(
        month
      )
    ) {
      return send(
        {
          error: "Check month"
        },
        400
      );
    }

    const rows = await user.db
      .collection("commissionLedger")
      .where("repId", "==", rep)
      .where("month", "==", month)
      .limit(5001)
      .get();

    if (rows.size > 5000) {
      return send(
        {
          error: "Large ledger needs review"
        },
        409
      );
    }

    let earned = 0;

    let refunds = 0;

    let payouts = 0;

    for (const row of rows.docs) {
      const {
        category,
        delta
      } = row.data();

      if (
        !Number.isSafeInteger(delta) ||
        Math.abs(delta) >= 1e10
      ) {
        throw Error();
      }

      if (
        category === "payout" &&
        delta <= 0
      ) {
        payouts -= delta;
      } else if (
        category === "refund" &&
        delta <= 0
      ) {
        refunds -= delta;
      } else if (
        ["first", "renewal"].includes(category) &&
        delta >= 0
      ) {
        earned += delta;
      } else {
        throw Error();
      }
    }

    if (refunds) {
      return send(
        {
          error:
            "Reconcile refunds before payroll"
        },
        409
      );
    }

    return send({
      ...calculate(earned),
      payouts,
      entries: rows.size
    });
  } catch {
    return send(
      {
        error:
          "Check amounts, tax year, ledger and Firebase setup"
      },
      400
    );
  }
}
