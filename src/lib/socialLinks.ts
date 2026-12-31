export const networks = {
  facebook: [
    "Facebook",
    "facebook.com"
  ],

  instagram: [
    "Instagram",
    "instagram.com"
  ],

  linkedin: [
    "LinkedIn",
    "linkedin.com"
  ],

  youtube: [
    "YouTube",
    "youtube.com"
  ],

  tiktok: [
    "TikTok",
    "tiktok.com"
  ],

  x: [
    "X",
    "x.com"
  ],

  whatsapp: [
    "WhatsApp",
    "wa.me"
  ]
} as const;

export type Network =
  keyof typeof networks;

export const keys =
  Object.keys(networks) as Network[];

export type Links = Record<
  Network,
  {
    url: string;
    enabled: boolean;
  }
>;

export function cleanLinks(
  raw: unknown
): Links {
  if (
    !raw ||

    typeof raw !== "object" ||

    Array.isArray(raw) ||

    Object.keys(raw).length !== keys.length
  ) {
    throw Error("Invalid networks");
  }

  const result = {} as Links;

  for (const key of keys) {
    const entry = (raw as Links)[key];

    if (
      !entry ||

      typeof entry.enabled !== "boolean" ||

      typeof entry.url !== "string"
    ) {
      throw Error("Invalid link");
    }

    const value = entry.url.trim();

    if (!value && !entry.enabled) {
      result[key] = {
        url: "",
        enabled: false
      };

      continue;
    }

    const url = new URL(value);

    const host = networks[key][1];

    const path =
      url.pathname.replace(/\/$/, "");

    const pattern =
      key === "whatsapp"
        ? /^\/[1-9]\d{7,14}$/
        : key === "linkedin"
          ? /^\/(company|in|school)\/[a-zA-Z0-9_-]+$/
          : key === "youtube"
            ? /^\/(?:@|channel\/|user\/|c\/)[a-zA-Z0-9_.-]+$/
            : key === "tiktok"
              ? /^\/@[a-zA-Z0-9_.-]+$/
              : /^\/[a-zA-Z0-9_.-]+$/;

    if (
      value.length > 240 ||

      url.protocol !== "https:" ||

      url.username ||

      url.password ||

      url.port ||

      url.search ||

      url.hash ||

      ![
        host,
        "www." + host
      ].includes(url.hostname) ||

      !pattern.test(path)
    ) {
      throw Error(
        "Use a direct HTTPS profile URL"
      );
    }

    result[key] = {
      enabled: entry.enabled,

      url:
        "https://" + host + path
    };
  }

  return result;
}

export function publicLinks(
  raw: unknown
) {
  if (!raw) return [];

  const links = cleanLinks(raw);

  return keys
    .filter(
      (k) => links[k].enabled
    )
    .map(
      (k) => ({
        label:
          networks[k][0],

        url:
          links[k].url
      })
    );
}
