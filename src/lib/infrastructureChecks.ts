import "server-only";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {
  needs,
  services,
  type Service,
  type State
} from "./infrastructure";

import {
  binding,
  resolveService
} from "./infrastructureSecrets";

const lifetime =
  15 * 60 * 1000;

const path = (
  s: Service
) =>
  "websiteInfrastructureChecks/" + s;

export async function probe<
  S extends Service
>(
  db: Firestore,

  s: S,

  test: (
    values: NonNullable<
      ReturnType<
        typeof resolveService<S>
      >
    >,

    signal: AbortSignal
  ) => Promise<boolean>
) {
  const values =
    resolveService(s);

  const key = binding(s);

  if (!values || !key) {
    return false;
  }

  const ref = db.doc(
    path(s)
  );

  const attempt = db
    .collection(
      "websiteInfrastructureChecks"
    )
    .doc()
    .id;

  await ref.set({
    attempt,

    key,

    passed: false,

    at: Date.now()
  });

  const signal =
    AbortSignal.timeout(8000);

  let passed = false;

  try {
    passed =
      await Promise.race([
        test(values, signal),

        new Promise<false>(
          resolve =>
            signal.addEventListener(
              "abort",

              () => resolve(false),

              {
                once: true
              }
            )
        )
      ]) === true;
  } catch {
    passed = false;
  }

  return db.runTransaction(
    async tx => {
      const row =
        await tx.get(ref);

      if (
        row.get("attempt") !==
          attempt ||

        binding(s) !== key
      ) {
        return false;
      }

      const ok =
        passed &&
        !signal.aborted;

      tx.set(
        ref,
        {
          attempt,

          key,

          passed: ok,

          at: Date.now()
        }
      );

      return ok;
    }
  );
}

export async function readiness(
  db: Firestore,

  tx: Transaction,

  state: State
) {
  const docs =
    await tx.getAll(
      ...services.map(
        s => db.doc(path(s))
      )
    );

  const now = Date.now();

  const rows = services.map(
    (service, i) => {
      const d = docs[i];

      const key =
        binding(service);

      const at =
        d.get("at");

      const matched =
        !!key &&
        d.get("key") === key;

      const checkedAt =
        matched &&
        Number.isSafeInteger(at) &&
        at > 0 &&
        at <= now
          ? at
          : 0;

      const status =
        !key
          ? "unconfigured"

          : !checkedAt
            ? "unchecked"

            : d.get("passed") !== true
              ? "failed"

              : now - checkedAt >= lifetime
                ? "expired"

                : "passed";

      return {
        service,

        enabled:
          state.enabled[service],

        status,

        checkedAt,

        requires:
          needs[service]
      };
    }
  );

  function usable(
    s: Service
  ): boolean {
    const r = rows.find(
      x => x.service === s
    )!;

    return (
      r.status === "passed" &&

      r.requires.every(
        p =>
          state.enabled[p] &&
          usable(p)
      )
    );
  }

  return rows.map(
    r => ({
      ...r,

      ready: usable(r.service)
    })
  );
}
