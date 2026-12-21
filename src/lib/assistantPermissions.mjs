export const defaults = Object.freeze({
  assistant: true,
  workspace: true,
  Quote: true,
  Callback: true,
  Enquiry: true,
  drafts: false
});

export function validFlags(flags) {
  const keys = Object.keys(defaults);

  return (
    !!flags &&
    typeof flags === "object" &&
    !Array.isArray(flags) &&
    Object.keys(flags).length === keys.length &&
    keys.every(
      k =>
        Object.hasOwn(flags, k) &&
        typeof flags[k] === "boolean"
    )
  );
}

export async function policy(
  db,
  tx,
  job,
  owner,
  project,
  mode
) {
  const ref = db.doc(
    "coreBuildJobs/" + job + "/settings/assistant"
  );

  const doc = await tx.get(ref);

  if (!doc.exists) {
    return {
      ref,
      flags: defaults,
      revision: 0
    };
  }

  const flags = doc.get("flags");
  const revision = doc.get("revision");

  if (
    doc.get("owner") !== owner ||
    doc.get("project") !== project ||
    doc.get("mode") !== mode ||
    doc.get("job") !== job ||
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    !validFlags(flags)
  ) {
    return null;
  }

  return {
    ref,
    flags,
    revision
  };
}
