import {
  revisionBrief
} from "./revisionContract";

import {
  paidScope
} from "./paidRevisionScope";

export function revisionPolicy(
  input: unknown,

  entries: Parameters<
    typeof paidScope
  >[2]
) {
  const {
    pages,
    note
  } = revisionBrief(input);

  const scope = paidScope(
    pages,
    note,
    entries
  );

  if (
    scope.state !== "scoped"
  ) {
    return scope;
  }

  const normalized = note
    .normalize("NFKC")
    .replace(
      /[-_]+/g,
      " "
    );

  const sensitive =
    /\b(site wide|sitewide|shared|global|all pages|every page|headers?|footers?|navigation|themes?|translations?|languages?|checkout|payments?|login|sign in|auth|permissions?|databases?|apis?|scripts?|secrets?|credentials?)\b/i;

  if (
    sensitive.test(normalized)
  ) {
    return {
      state: "review",

      reason: "shared_change",

      targets: []
    };
  }

  return scope;
}
