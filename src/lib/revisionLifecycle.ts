// Internal progress only.
// Never grants execution or deployment rights.

const steps = {
  scoped: [
    "building",
    "review"
  ],

  building: [
    "preview",
    "failed",
    "review"
  ],

  preview: [
    "approved",
    "changes",
    "review"
  ],

  changes: [
    "review"
  ],

  approved: [
    "publishing",
    "review"
  ],

  publishing: [
    "checking",
    "recovering"
  ],

  checking: [
    "live",
    "recovering"
  ],

  recovering: [
    "restored",
    "failed"
  ],

  live: [],

  restored: [],

  review: [],

  failed: []
} as const;

export type RevisionStage =
  keyof typeof steps;

export function revisionTransition(
  from: RevisionStage,

  to: RevisionStage
) {
  if (
    !Object.prototype.hasOwnProperty.call(
      steps,
      from
    ) ||

    !(
      steps[from] as readonly string[]
    ).includes(to)
  ) {
    throw Error(
      "Invalid revision transition"
    );
  }

  return to;
}
