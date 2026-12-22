import "server-only";

import { createHash } from "node:crypto";

import { isDeepStrictEqual } from "node:util";

import { inspect } from "./buildGuard";

const hash = (v: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(v))
    .digest("hex");

export async function catalogueRelease(
  db: FirebaseFirestore.Firestore,
  tx: FirebaseFirestore.Transaction,
  uid: string,
  id: string,
  old: FirebaseFirestore.DocumentData | undefined,
  next: FirebaseFirestore.DocumentData
) {
  const plans = await tx.get(
    db.collection("coreInternalWebsites")
      .where("product", "==", id)
      .limit(2)
  );

  if (plans.empty) {
    return {
      audit: null
    };
  }

  const row = plans.docs[0];

  if (
    plans.size !== 1 ||
    !old ||
    uid !== process.env.STOCKAI_OWNER_UID ||
    row.get("owner") !== uid ||
    row.id !== hash([uid, id]) ||
    row.get("engine") !== "website"
  ) {
    return {
      error:
        "Internal product ownership requires review."
    };
  }

  if (next.demoEnabled !== false) {
    return {
      error:
        "Keep supported demos off until the internal runtime is connected."
    };
  }

  if (!next.published) {
    return {
      audit: {
        internal: true,
        listed: false
      }
    };
  }

  const hidden = {
    ...old,

    visible: false,

    hidden: true,

    published: false
  };

  const stamp = hash(hidden);

  if (
    !next.active ||

    stamp !== row.get("stamp") ||

    !isDeepStrictEqual(
      hidden,

      {
        ...next,

        visible: false,

        hidden: true,

        published: false
      }
    )
  ) {
    return {
      error:
        "Save changes unpublished with Available on. Plan, verify and approve before publishing."
    };
  }

  const n = row.get("revision");

  if (
    !Number.isSafeInteger(n) ||
    n < 1
  ) {
    return {
      error:
        "Invalid Website revision."
    };
  }

  const [
    version,
    source,
    check,
    review,
    guard
  ] = await tx.getAll(
    row.ref.collection("versions")
      .doc(String(n)),

    row.ref.collection("sources")
      .doc(String(n)),

    db.collection("coreInternalChecks")
      .doc(hash([uid, id, n])),

    row.ref.collection("reviews")
      .doc(String(n)),

    db.doc("settings/buildGuard")
  );

  const digest = source.get("digest");

  const image = check.get("image");

  const checked = check.get("checkedDigest");

  const token = hash([
    uid,

    id,

    n,

    stamp,

    digest,

    checked,

    image
  ]);

  const sequence = review.get("sequence");

  if (
    !version.exists ||

    hash(row.data()) !== hash(version.data()) ||

    source.get("owner") !== uid ||

    source.get("revision") !== n ||

    source.get("state") !== "inspected" ||

    check.get("state") !== "verified" ||

    check.get("owner") !== uid ||

    check.get("id") !== id ||

    check.get("revision") !== n ||

    check.get("digest") !== digest ||

    !/^[a-f0-9]{64}$/.test(image) ||

    review.get("owner") !== uid ||

    review.get("product") !== id ||

    review.get("revision") !== n ||

    review.get("approved") !== true ||

    review.get("token") !== token ||

    review.get("checked") !== checked ||

    review.get("digest") !== digest ||

    !Number.isSafeInteger(sequence) ||

    sequence < 1
  ) {
    return {
      error:
        "Verify the current revision and approve it in Website review."
    };
  }

  const event = await tx.get(
    review.ref.collection("events")
      .doc(String(sequence))
  );

  if (
    !event.exists ||

    !isDeepStrictEqual(
      event.data(),

      review.data()
    )
  ) {
    return {
      error:
        "Approval history does not match. Review the revision again."
    };
  }

  const files: [
    string,
    string
  ][] = JSON.parse(
    source.get("source")
  );

  if (
    hash(files) !== digest ||

    hash([
      "source-v1-" + digest,

      files
    ]) !== checked
  ) {
    return {
      error:
        "Source changed. Generate and verify a new revision."
    };
  }

  const match = new Map(files)
    .get("src/lib/translations.ts")
    ?.match(
      /export const site = ([\s\S]+);\s*$/
    );

  if (!match) {
    return {
      error:
        "Missing Website content."
    };
  }

  const site = JSON.parse(match[1]);

  const text = [
    next.name,

    next.industry,

    next.category,

    next.description,

    ...next.features,

    ...site.pages.map(
      (p: { body: string }) => p.body
    )
  ].join("\n");

  if (
    site.name !== next.name ||

    inspect(
      text,

      guard.get("rules") ?? []
    ).action !== "allow"
  ) {
    return {
      error:
        "The current content rules require review."
    };
  }

  return {
    audit: {
      internal: true,

      listed: true,

      revision: n,

      digest,

      checked,

      sequence
    }
  };
}
