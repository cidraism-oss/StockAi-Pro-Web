import {
  createHash
} from "node:crypto";

export const hash = value =>
  createHash("sha256")
    .update(value)
    .digest("hex");

export function previewDomain() {
  const domain =
    process.env.STOCKAI_PREVIEW_DOMAIN ??
    "";

  if (
    domain.length > 200 ||

    !/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/.test(
      domain
    ) ||

    /(^|\.)stockai-pro\.co\.za$/.test(
      domain
    )
  ) {
    throw Error(
      "Separate preview domain required"
    );
  }

  return domain;
}

export async function access(
  db,
  tx,
  job,
  owner
) {
  if (
    !/^[A-Za-z0-9-]{1,100}$/.test(
      job
    ) ||

    !/^[\w-]{1,128}$/.test(
      owner
    )
  ) {
    return null;
  }

  const build = await tx.get(
    db.doc(
      "coreBuildJobs/" + job
    )
  );

  const s = build.get(
    "scope"
  );

  const receipt = build.get(
    "workflow.receipts.packageDemo"
  );

  if (
    build.get("status") !==
      "completed" ||

    build.get("engine") !==
      "website" ||

    s?.owner !== owner ||

    s.quoteId !== job ||

    s.delivery !== "demo" ||

    !["live", "test"].includes(
      s.mode
    ) ||

    typeof s.project !==
      "string" ||

    !/^[\w-]{1,128}$/.test(
      s.project
    ) ||

    typeof receipt !==
      "string" ||

    !/^package-v1-[a-f0-9]{64}$/.test(
      receipt
    )
  ) {
    return null;
  }

  const [
    row,
    link,
    purchase,
    agreement,
    flags,
    platform,
    hold
  ] = await tx.getAll(
    db.doc(
      "coreDemoDeployments/" +
        receipt
    ),

    db.doc(
      "coreProductLinks/" +
        hash(
          "website-demo-v1:" + job
        )
    ),

    db.doc(
      "appBuilderPurchases/" +
        s.project
    ),

    db.doc(
      "coreAgreements/" + job
    ),

    db.doc(
      "settings/coreEngines"
    ),

    db.doc(
      "settings/platform"
    ),

    db.doc(
      "shieldRestrictions/" +
        owner
    )
  );

  const test =
    purchase.get("mode") ===
      "test" ||

    purchase.get("status") ===
      "test_purchase";

  if (
    flags.get("core") !== true ||

    flags.get("website") !== true ||

    platform.get(
      "maintenance"
    ) === true ||

    platform.get(
      "demosPaused"
    ) === true ||

    (
      hold.exists &&

      (
        hold.get("actor") !==
          owner ||

        !Number.isSafeInteger(
          hold.get("until")
        ) ||

        hold.get("until") >
          Date.now()
      )
    ) ||

    link.get("paused") !==
      false ||

    purchase.get("ownerUid") !==
      owner ||

    purchase.get("quoteId") !==
      job ||

    (
      test
        ? "test"
        : purchase.get("mode")
    ) !== s.mode ||

    agreement.get("owner") !==
      owner ||

    agreement.get(
      "receipt.project"
    ) !== s.project ||

    agreement.get(
      "terms.id"
    ) !== job ||

    agreement.get(
      "terms.mode"
    ) !== s.mode ||

    agreement.get(
      "terms.engine"
    ) !== "website" ||

    agreement.get(
      "paymentStatus"
    ) !== (
      test
        ? "test_only"
        : "verified"
    ) ||

    row.get("receipt") !==
      receipt ||

    [row, link].some(
      d =>
        d.get("owner") !==
          owner ||

        d.get("job") !==
          job ||

        d.get("mode") !==
          s.mode ||

        d.get("project") !==
          s.project
    )
  ) {
    return null;
  }

  const {
    lease,
    expires,
    leaseUntil,
    status
  } = row.data();

  const ready =
    status === "hosting" &&

    typeof lease ===
      "string" &&

    !!lease &&

    Number.isSafeInteger(
      expires
    ) &&

    expires > Date.now() &&

    Number.isSafeInteger(
      leaseUntil
    ) &&

    leaseUntil > Date.now();

  return {
    row,

    receipt,

    lease,

    expires,

    status,

    ready,

    mode: s.mode,

    project: s.project
  };
}
