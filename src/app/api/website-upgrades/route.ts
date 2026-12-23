import {
  FieldPath,
  FieldValue
} from "firebase-admin/firestore";

import { identity } from "@/lib/identity";

import { safeId } from "@/lib/projectFinance";

import {
  Blocked,
  fingerprint,
  readJson
} from "@/lib/uploadShield";

import {
  AccessDenied,
  productionAccess,
  switches
} from "@/lib/productionAccess";

/* ==========================================
   STOCKAI-PRO WEBSITE FEATURE UPGRADES
   ========================================== */

const features = [
  "shop",
  "booking",
  "tracking"
] as const;

const cents = (n: number) =>
  Number.isSafeInteger(n) &&
  n >= 0 &&
  n <= 999999999;

const reply = (
  data: object,
  status = 200
) =>
  Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store"
    }
  });

export async function POST(req: Request) {
  try {
    const user = await identity(req);

    if (!user) {
      throw new AccessDenied();
    }

    const {
      db,
      uid,
      role
    } = user;

    const admin =
      role === "admin" &&
      uid === process.env.STOCKAI_OWNER_UID;

    if (!admin && role !== "customer") {
      throw new AccessDenied();
    }

    const {
      action,
      owner,
      project,
      feature,
      version,
      setup,
      monthly,
      after
    } = await readJson(req, 4096);

    const queue = db.collection(
      "coreWebsiteUpgrades"
    );

    /* SUPER ADMIN REQUEST QUEUE */

    if (admin && action === "list") {
      if (
        after &&
        (
          typeof after !== "string" ||
          !/^[a-f0-9]{64}$/.test(after)
        )
      ) {
        throw new Blocked("Invalid page.");
      }

      const q = queue.orderBy(
        FieldPath.documentId()
      );

      const { docs } = await (
        after ? q.startAfter(after) : q
      )
        .limit(31)
        .get();

      return reply({
        rows: docs
          .slice(0, 30)
          .map(d => d.data()),

        next:
          docs.length > 30
            ? docs[29].id
            : ""
      });
    }

    const customer = admin ? owner : uid;

    if (
      !safeId(customer) ||
      !safeId(project)
    ) {
      throw new Blocked("Invalid project.");
    }

    const result = await db.runTransaction(
      async tx => {
        const { approved } =
          await productionAccess(
            db,
            tx,
            customer,
            customer,
            project,
            "settings",
            "auth"
          );

        const refs = features.map(k =>
          queue.doc(
            fingerprint(
              JSON.stringify([
                customer,
                project,
                k
              ])
            )
          )
        );

        const docs = await tx.getAll(...refs);

        const rows = features.map((k, i) => ({
          owner: customer,
          project,
          feature: k,
          label: switches[k],
          status: "available",
          version: 0,
          setup: null,
          monthly: null,
          ...docs[i].data()
        }));

        /* CUSTOMER AVAILABLE UPGRADES */

        if (!admin && action === "list") {
          return {
            rows: rows.filter(
              r => !approved.includes(r.feature)
            )
          };
        }

        const i = features.findIndex(
          k => k === feature
        );

        if (
          i < 0 ||
          approved.includes(feature)
        ) {
          throw new Blocked(
            "Feature unavailable.",
            409
          );
        }

        const row = rows[i];

        if (version !== row.version) {
          throw new Blocked(
            "Request changed. Refresh first.",
            409
          );
        }

        const s = row.status;

        let status: string;

        /* ADMIN QUOTATION */

        if (
          admin &&
          s === "requested" &&
          action === "quote"
        ) {
          if (
            !cents(setup) ||
            !cents(monthly)
          ) {
            throw new Blocked(
              "Enter both prices in cents."
            );
          }

          status = "quoted";

        } else if (
          admin &&
          s === "requested" &&
          action === "decline"
        ) {
          status = "declined";

        } else if (
          !admin &&
          action === "request" &&
          [
            "available",
            "declined",
            "cancelled"
          ].includes(s)
        ) {
          status = "requested";

        } else if (
          !admin &&
          action === "accept" &&
          s === "quoted"
        ) {
          status = "accepted_pending_setup";

        } else if (
          !admin &&
          action === "cancel" &&
          [
            "requested",
            "quoted"
          ].includes(s)
        ) {
          status = "cancelled";

        } else {
          throw new AccessDenied();
        }

        /* SAVE REQUEST AND AUDIT HISTORY */

        const update = {
          ...row,

          status,

          version: version + 1,

          actor: uid,

          updatedAt:
            FieldValue.serverTimestamp(),

          setup:
            status === "quoted"
              ? setup
              : status === "requested"
                ? null
                : row.setup,

          monthly:
            status === "quoted"
              ? monthly
              : status === "requested"
                ? null
                : row.monthly
        };

        tx.set(
          refs[i],
          update
        );

        tx.create(
          refs[i].collection("history").doc(),
          update
        );

        return {
          status
        };
      }
    );

    return reply(result);

  } catch (e) {
    if (e instanceof Blocked) {
      return reply(
        {
          message: e.message
        },
        e.status
      );
    }

    if (e instanceof AccessDenied) {
      return reply(
        {
          message:
            "Action unavailable for this account or project."
        },
        403
      );
    }

    return reply(
      {
        message:
          "Request failed. Refresh before retrying."
      },
      503
    );
  }
}
