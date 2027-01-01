import {
  verify,
  paystack
} from "@/lib/merchantReconciliation";

import { checkout } from "@/lib/paymentStock";
import { merchant, lookup } from "@/lib/merchantProvider";
import { safeId } from "@/lib/projectFinance";

import {
  Blocked,
  fingerprint,
  readBody,
  readJson
} from "@/lib/uploadShield";

import {
  createHmac,
  randomUUID,
  timingSafeEqual
} from "node:crypto";

import { FieldValue } from "firebase-admin/firestore";
import { identity } from "@/lib/identity";
import { database } from "@/lib/store";

import {
  AccessDenied,
  productionAccess
} from "@/lib/productionAccess";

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

async function settings(
  db: FirebaseFirestore.Firestore,
  uid: string,
  project: string,
  code: string,
  action: string,
  expected: unknown
) {
  const ref = db.doc(
    "shopMerchantConnections/" + code
  );

  const variable =
    "SHOP_PAYSTACK_" + code;

  const key = await lookup(code);

  const origin =
    process.env.STOCKAI_PAYMENT_ORIGIN || "";

  const webhook =
    /^https:\/\/[a-z0-9.-]+\/?$/i.test(origin)
      ? origin.replace(/\/$/, "") +
        "/api/shop/payment?merchant=" +
        code
      : "";

  const mode =
    key?.startsWith("sk_live_")
      ? "live"
      : key?.startsWith("sk_test_")
        ? "test"
        : "missing";

  const read = async (
    tx: FirebaseFirestore.Transaction
  ) => {
    const { root } =
      await productionAccess(
        db,
        tx,
        uid,
        uid,
        project,

        action === "status"
          ? "read"
          : "write",

        "shop"
      );

    const row = await tx.get(ref);

    const version =
      row.get("version") ?? "";

    const active =
      !!key &&
      row.get("enabled") === true &&
      row.get("keyId") === fingerprint(key);

    return {
      root,
      version,
      active
    };
  };

  const state = await db.runTransaction(read);

  if (action === "status") {
    return reply({
      variable,

      webhook,

      mode,

      active: state.active,

      version: state.version,

      onboarding:
        !process.env[variable] &&
        (
          await db.doc(
            "settings/shopOnboarding"
          ).get()
        ).get("enabled") === true
    });
  }

  if (expected !== state.version) {
    throw new Blocked(
      "Refresh the connection first.",
      409
    );
  }

  const enabled = action === "activate";

  if (enabled) {
    if (!webhook) {
      throw new Blocked(
        "Configure the HTTPS payment origin first.",
        503
      );
    }

    const secret = await merchant(code);

    if (
      secret !== key ||
      secret === process.env.PAYSTACK_SECRET_KEY
    ) {
      throw new AccessDenied();
    }

    const res = await fetch(
      "https://api.paystack.co/transaction?perPage=1",
      {
        headers: {
          Authorization: "Bearer " + secret
        },

        cache: "no-store",
        redirect: "error",

        signal: AbortSignal.timeout(8000)
      }
    );

    const result = res.ok
      ? await res.json()
      : null;

    if (
      result?.status !== true ||
      !Array.isArray(result.data)
    ) {
      throw new Blocked(
        "Paystack access check failed.",
        409
      );
    }
  }

  const version = randomUUID();

  await db.runTransaction(async tx => {
    const current = await read(tx);

    if (
      current.version !== expected ||
      (
        enabled &&
        await lookup(code, tx) !== key
      )
    ) {
      throw new Blocked(
        "Connection changed. Refresh first.",
        409
      );
    }

    const now =
      FieldValue.serverTimestamp();

    tx.set(ref, {
      owner: uid,
      project,
      enabled,
      version,
      mode,

      keyId:
        enabled
          ? fingerprint(key!)
          : "",

      updatedAt: now
    });

    tx.create(
      current.root
        .collection("auditEvents")
        .doc(),

      {
        actor: uid,

        action:
          enabled
            ? "shop_payments_activated"
            : "shop_payments_paused",

        target: ref.path,

        mode,

        createdAt: now
      }
    );
  });

  return reply({
    variable,
    webhook,
    mode,
    active: enabled,
    version
  });
}

export async function POST(req: Request) {
  try {
    const hook = new URL(
      req.url
    ).searchParams.get("merchant");

    if (hook !== null) {
      const key = await merchant(hook);

      const raw = await readBody(
        req,
        "application/json",
        524288
      );

      const signature =
        req.headers.get(
          "x-paystack-signature"
        ) || "";

      const expected = createHmac(
        "sha512",
        key
      )
        .update(raw)
        .digest();

      if (
        !/^[a-f0-9]{128}$/i.test(signature) ||
        !timingSafeEqual(
          expected,
          Buffer.from(signature, "hex")
        )
      ) {
        throw new AccessDenied();
      }

      const event = JSON.parse(
        raw.toString("utf8")
      );

      if (
        event.event !== "charge.success" ||
        !/^shop-[a-f0-9]{32}$/.test(
          event.data?.reference
        )
      ) {
        return reply({
          received: true
        });
      }

      return await verify(
        hook,
        key,
        event.data.reference
      );
    }

    const user = await identity(req);

    if (user?.role !== "customer") {
      throw new AccessDenied();
    }

    const { uid, db } = user;

    const {
      project,
      id,
      action,
      version
    } = await readJson(req, 4096);

    if (!safeId(project)) {
      throw new Blocked("Invalid website.");
    }

    const code = fingerprint(
      JSON.stringify([uid, project])
    );

    if (
      ["status", "activate", "pause"].includes(action)
    ) {
      return await settings(
        db,
        uid,
        project,
        code,
        action,
        version
      );
    }

    if (
      !safeId(id) ||
      !["link", "verify"].includes(action)
    ) {
      throw new Blocked("Invalid order.");
    }

    if (action === "link") {
      return reply(
        await checkout(
          db,
          {
            owner: uid,
            project,
            id
          },
          paystack
        )
      );
    }

    const reference =
      await db.runTransaction(async tx => {
        const { root } =
          await productionAccess(
            db,
            tx,
            uid,
            uid,
            project,
            "write",
            "shop"
          );

        const order = root
          .collection("orders")
          .doc(id);

        const [header, detail] =
          await tx.getAll(
            order,

            order
              .collection("_private")
              .doc("checkout")
          );

        if (
          !header.exists ||
          !detail.get("email") ||
          !detail.get("release")
        ) {
          throw new AccessDenied();
        }

        const ref =
          detail.get("paymentReference");

        if (!ref) {
          throw new Blocked(
            "No payment link created yet."
          );
        }

        return ref;
      });

    return await verify(
      code,
      await merchant(code),
      reference
    );
  } catch (e) {
    if (e instanceof Blocked) {
      return reply(
        { message: e.message },
        e.status
      );
    }

    if (e instanceof AccessDenied) {
      return reply(
        { message: "Payment access denied." },
        403
      );
    }

    return reply(
      {
        message:
          "Payment result uncertain. Check Paystack and verify the original order."
      },
      503
    );
  }
}
