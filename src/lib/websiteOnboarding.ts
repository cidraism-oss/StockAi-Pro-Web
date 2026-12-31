import {
  FieldValue,
  type Firestore
} from "firebase-admin/firestore";

import {
  available,
  connect,
  contact,
  register
} from "./domainsRegistrar";

import {
  Blocked
} from "./uploadShield";

import {
  checkAccount
} from "./productionAccess";

export async function submitRegistrant(
  db: Firestore,
  job: string,
  uid: string,
  input: unknown,
  host: string,
) {
  if (
    !/^brief-[a-f0-9]{64}$/.test(job)
  )
    throw new Blocked("Invalid brief.");

  let person;

  try {
    person = contact(
      input as Parameters<typeof contact>[0]
    );
  } catch {
    throw new Blocked(
      "Check your contact details, country and international phone format.",
    );
  }

  const ref = db.doc(
    "coreDomainRegistrations/" + job
  );

  const inspect = async (
    commit: boolean,
    version?: string,
  ) =>
    db.runTransaction(async (tx) => {
      await checkAccount(db, tx, uid);

      const [
        row,
        agreement,
        payment,
        settings,
        platform,
        engines
      ] = await tx.getAll(
        ref,

        db.doc(
          "coreAgreements/" + job
        ),

        db.doc(
          "coreWebsitePayments/" + job
        ),

        db.doc(
          "settings/domainRegistrar"
        ),

        db.doc(
          "settings/platform"
        ),

        db.doc(
          "settings/coreEngines"
        ),
      );

      const a = agreement.data(),
        p = payment.data(),
        r = row.data(),
        c = settings.get("config");

      if (
        !r ||
        r.owner !== uid ||
        r.status !== "awaiting_details" ||
        r.job !== job ||
        r.registration.host !== host ||

        !a ||
        a.owner !== uid ||
        a.terms?.registration?.host !== host ||

        a.terms.registration.price !==
          r.registration.price ||

        a.terms.mode !== "live" ||
        a.terms.engine !== "website" ||
        a.paymentStatus !== "verified" ||
        a.paymentReference !== r.reference ||

        !p ||
        p.mode !== "live" ||
        p.state !== "verified" ||
        p.uid !== uid ||
        p.digest !== a.digest ||
        p.reference !== r.reference ||
        p.amount !== a.terms.price ||

        !platform.exists ||

        platform.get("maintenance") === true ||

        engines.get("core") !== true ||

        engines.get("website") !== true
      )
        throw new Blocked(
          "Refresh your paid domain request.",
          409,
        );

      if (
        !c?.enabled ||

        !c.rates.some(
          (x: { suffix: string }) =>
            x.suffix ===
            host.slice(
              host.indexOf(".") + 1
            ),
        ) ||

        (
          commit &&
          c.version !== version
        )
      )
        throw new Blocked(
          "Registrar paused or changed. Contact support.",
          409,
        );

      if (commit) {
        const claim = db
          .collection(
            "coreDomainClaims"
          )
          .doc(host);

        if ((await tx.get(claim)).exists)
          throw new Blocked(
            "Registration already in progress. Contact support.",
            409,
          );

        tx.create(claim, {
          job,
          owner: uid,
          at: Date.now(),
        });

        tx.update(ref, {
          status: "submitting",

          consentAt: Date.now(),

          managed: c.managed === true,

          nameservers: c.managed
            ? []
            : [c.ns1, c.ns2],

          mailDue: FieldValue.delete(),
        });
      }

      return c;
    });

  const before = await inspect(false);

  const token = await connect();

  if (
    !(await available(host, token))
  )
    throw new Blocked(
      "Domain unavailable. Contact support about your paid order.",
      409,
    );

  const config = await inspect(
    true,
    before.version,
  );

  try {
    const result = await register(
      host,
      config,
      person,
      token,
    );

    await ref.update({
      ...result,

      ...(result.status === "pending"
        ? {
            dnsDue: Date.now() + 60000,
          }
        : {}),

      updatedAt: Date.now(),
    });

    return result.status;

  } catch {
    await ref.update({
      status: "review",
      updatedAt: Date.now(),
    });

    return "review";
  }
}

export async function inviteRegistrants(
  db: Firestore,
) {
  const queue = await db
    .collection(
      "coreDomainRegistrations"
    )
    .where(
      "mailDue",
      "<=",
      Date.now(),
    )
    .limit(5)
    .get();

  if (queue.empty) return 0;

  const {
    RESEND_FROM,
    RESEND_API_KEY,
    STOCKAI_PAYMENT_ORIGIN
  } = process.env;

  if (
    !RESEND_FROM ||
    !RESEND_API_KEY ||

    !STOCKAI_PAYMENT_ORIGIN?.startsWith(
      "https://"
    )
  )
    throw Error();

  const link = new URL(
    "/customer-portal#domain-registration",
    STOCKAI_PAYMENT_ORIGIN,
  ).href;

  await Promise.all(
    queue.docs.map(async ({ ref }) => {
      const task = await db.runTransaction(
        async (tx) => {
          const [
            row,
            payment
          ] = await tx.getAll(
            ref,

            db.doc(
              "coreWebsitePayments/" +
              ref.id
            ),
          );

          const r = row.data(),
            p = payment.data();

          if (
            !r ||

            !(r.mailDue <= Date.now()) ||

            r.status !==
              "awaiting_details" ||

            !p ||

            p.state !== "verified" ||

            p.mode !== "live" ||

            p.uid !== r.owner ||

            p.reference !== r.reference
          )
            return;

          if (
            Date.now() -
              r.firstAttempt >
            23 * 3600000
          ) {
            tx.update(ref, {
              mailDue:
                FieldValue.delete(),

              mailStatus: "review",
            });

            return;
          }

          tx.update(ref, {
            firstAttempt:
              r.firstAttempt ??
              Date.now(),

            mailDue:
              Date.now() + 900000,
          });

          return {
            email: p.email,

            host:
              r.registration.host,
          };
        },
      );

      if (!task) return;

      const res = await fetch(
        "https://api.resend.com/emails",
        {
          method: "POST",

          redirect: "error",

          signal:
            AbortSignal.timeout(8000),

          headers: {
            Authorization:
              "Bearer " + RESEND_API_KEY,

            "Content-Type":
              "application/json",

            "Idempotency-Key":
              "registrant/" + ref.id,
          },

          body: JSON.stringify({
            from: RESEND_FROM,

            to: [task.email],

            subject:
              "Complete your domain registration",

            text:
              "Thank you for your purchase. Sign in to complete the registrant details for " +

              task.host +

              ". We will submit your details to Domains.co.za.\n" +

              link +

              "\nPlease do not send credentials by email.",
          }),
        },
      );

      if (
        !res.ok ||
        !(await res.json()).id
      )
        throw Error();

      await ref.update({
        mailDue: FieldValue.delete(),
        mailStatus: "sent",
      });
    }),
  );

  return queue.size;
}

import {
  syncDomain
} from "./domainsRegistrar";

export async function processDomainQueue(
  db: Firestore,
) {
  const queue = await db
    .collection(
      "coreDomainRegistrations"
    )
    .where(
      "dnsDue",
      "<=",
      Date.now(),
    )
    .limit(3)
    .get();

  await Promise.all(
    queue.docs.map(async ({ ref }) => {
      const work = await db.runTransaction(
        async (tx) => {
          const row = (
            await tx.get(ref)
          ).data();

          if (
            !row ||

            !(row.dnsDue <= Date.now()) ||

            !/^brief-[a-f0-9]{64}$/.test(
              ref.id
            )
          )
            return;

          const host =
            row.registration.host;

          const [
            claim,
            a,
            p,
            cfg,
            platform,
            flags
          ] = await tx.getAll(
            db
              .collection(
                "coreDomainClaims"
              )
              .doc(host),

            db.doc(
              "coreAgreements/" +
              ref.id
            ),

            db.doc(
              "coreWebsitePayments/" +
              ref.id
            ),

            db.doc(
              "settings/domainRegistrar"
            ),

            db.doc(
              "settings/platform"
            ),

            db.doc(
              "settings/coreEngines"
            ),
          );

          if (
            !cfg.get("config.enabled") ||

            platform.get(
              "maintenance"
            ) === true ||

            !platform.exists ||

            flags.get("core") !== true ||

            flags.get("website") !== true
          ) {
            tx.update(ref, {
              dnsDue:
                Date.now() + 300000,
            });

            return;
          }

          const pending =
            row.status === "pending";

          const id = a.get(
            "approval.reviewId"
          );

          if (
            !/^[a-f0-9]{64}$/.test(id) ||

            claim.get("job") !== ref.id ||

            claim.get("owner") !==
              row.owner ||

            a.get("owner") !== row.owner ||

            a.get(
              "terms.registration.host"
            ) !== host ||

            a.get("paymentReference") !==
              row.reference ||

            p.get("uid") !== row.owner ||

            p.get("reference") !==
              row.reference ||

            p.get("state") !== "verified" ||

            p.get("mode") !== "live" ||

            !row.receipt ||

            !Number.isFinite(
              row.consentAt
            ) ||

            (
              !pending &&
              (
                row.status !== "registered" ||
                !row.managed ||
                !cfg.get("config.managed")
              )
            ) ||

            (row.dnsRetries ?? 0) >= 40
          ) {
            tx.update(ref, {
              dnsDue:
                FieldValue.delete(),

              dnsStatus: "review",
            });

            return;
          }

          let txt:
            string | undefined;

          if (!pending) {
            const d = await tx.get(
              db.doc(
                "coreWebsiteDomains/" +
                id
              ),
            );

            if (
              d.get("owner") !==
                row.owner ||

              d.get("job") !== ref.id ||

              d.get("host") !== host ||

              !d.get("txt")
            ) {
              tx.update(ref, {
                dnsDue:
                  FieldValue.delete(),

                dnsStatus: "review",
              });

              return;
            }

            txt = d.get("txt");
          }

          const lease =
            Date.now() + 120000;

          tx.update(ref, {
            dnsDue: lease,

            dnsRetries:
              (row.dnsRetries ?? 0) + 1,
          });

          return {
            host,

            txt,

            submitted:
              row.consentAt,

            lease,
          };
        },
      );

      if (!work) return;

      try {
        const result = await syncDomain(
          work.host,

          work.submitted,

          await connect(),

          work.txt,
        );

        await db.runTransaction(
          async (tx) => {
            if (
              (
                await tx.get(ref)
              ).get("dnsDue") !==
              work.lease
            )
              return;

            tx.update(
              ref,

              result === "registered"
                ? {
                    status: "registered",

                    dnsDue:
                      FieldValue.delete(),

                    dnsRetries: 0,
                  }
                : {
                    dnsStatus: result,

                    dnsDue:
                      result === "configured"
                        ? FieldValue.delete()
                        : Date.now() + 60000,
                  },
            );
          },
        );

      } catch {
        /*
         * The next attempt re-reads registrar
         * state before making any changes.
         */
      }
    }),
  );

  return queue.size;
}
