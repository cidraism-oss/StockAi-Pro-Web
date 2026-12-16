export const options = {
  maintenance:
    "Maintenance for customer services",

  onboardingPaused:
    "Pause new customer profiles",

  cataloguePaused:
    "Pause public software catalogue",

  demosPaused:
    "Pause new demo access and resumes",

  ownerOnly:
    "Restrict platform changes to the owner"
};

export type Flags = Record<
  keyof typeof options,
  boolean
>;

export const keys = Object.keys(
  options
) as (keyof Flags)[];

export function flags(
  data: Record<string, unknown> = {}
): Flags {
  return Object.fromEntries(
    keys.map(k => [
      k,
      data[k] === true
    ])
  ) as Flags;
}
