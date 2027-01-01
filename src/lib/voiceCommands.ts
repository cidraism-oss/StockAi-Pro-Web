import { voiceText } from "./voiceTranslations";

import type {
  Language
} from "../i18n/translations";

export type Destination =
  keyof ReturnType<typeof voiceText>["labels"];

export const destinations = Object.keys(
  voiceText("en").labels
) as Destination[];

export function normalVoice(text: string) {
  return text
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/[.!?。！？]+$/u, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function voiceCommand(
  input: unknown,
  lang: Language = "en"
): Destination | "cancel" | null {
  if (
    typeof input !== "string" ||
    input.length > 120 ||
    /[\x00-\x1f\x7f]/.test(input)
  ) {
    return null;
  }

  const text = normalVoice(input)
    .replace(/^core /, "");

  if (!text) return null;

  for (
    const code of new Set([
      lang,
      "en" as const
    ])
  ) {
    const t = voiceText(code);

    if (
      [t.cancel, t.stop].some(
        x => normalVoice(x) === text
      )
    ) {
      return "cancel";
    }

    for (const id of destinations) {
      const label = normalVoice(
        t.labels[id]
      );

      if (!label) continue;

      if (
        [
          label,
          normalVoice(t.open + " " + label),
          "go to " + label
        ].includes(text)
      ) {
        return id;
      }

      if (
        (
          code === "zh" ||
          code === "ja"
        ) &&
        text === normalVoice(
          t.open + label
        )
      ) {
        return id;
      }
    }
  }

  return null;
}

export const spokenActions = {
  "catalogue status": "catalogue.status",
  "cart status": "cart.status",
  "booking status": "booking.status",
  "enable cart": "cart.enable",
  "disable cart": "cart.disable"
} as const satisfies Record<
  string,
  import("./aiCapabilities").Capability
>;

export function voiceCapability(
  input: unknown
) {
  if (
    typeof input !== "string" ||
    input.length > 120 ||
    /[\x00-\x1f\x7f]/.test(input)
  ) {
    return null;
  }

  const key = normalVoice(input)
    .replace(/^core /, "");

  return Object.hasOwn(spokenActions, key)
    ? spokenActions[
        key as keyof typeof spokenActions
      ]
    : null;
}
