export const fields = {
  name:
    "Business name",

  overview:
    "What the business does",

  offerings:
    "Products and services",

  areas:
    "Service areas and delivery",

  hours:
    "Opening hours and time zone",

  prices:
    "Prices, currency and tax details",

  policies:
    "Returns, warranties and other policies",

  contact:
    "Public contact details",

  handover:
    "When and how visitors should contact a person"
};

export type Field =
  keyof typeof fields;

export type Facts =
  Record<Field, string>;

export const keys =
  Object.keys(fields) as Field[];

export const limit = (
  key: Field
) =>
  key === "name"
    ? 120
    : 1500;

export function clean(
  value: unknown
): Facts | null {
  if (
    !value ||

    typeof value !== "object" ||

    Array.isArray(value)
  ) {
    return null;
  }

  const data =
    value as Record<string, unknown>;

  if (
    Object.keys(data).length !==
    keys.length
  ) {
    return null;
  }

  const result = {} as Facts;

  for (const key of keys) {
    const text = data[key];

    if (
      typeof text !== "string" ||

      text.length > limit(key) ||

      /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(
        text
      )
    ) {
      return null;
    }

    result[key] = text.trim();
  }

  return result;
}

export type Profile = {
  version: number;

  draft: Facts;

  approved: Facts | null;

  approvedAt: number | null;
};
