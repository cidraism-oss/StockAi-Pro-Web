import "server-only";

import type {
  Firestore
} from "firebase-admin/firestore";

export type Rule = {
  phrase: string;

  action:
    | "block"
    | "review";
};

export const defaults = [
  "porn pornography pornographic xxx adult entertainment child sexual abuse",

  "gambling casino casinos betting sportsbook wagering",

  "murder killing bombs explosives assassination",

  "drug trafficking illegal drugs drug dealing",

  "cheat codes game cheats aimbot wallhack exam cheating test cheating",

  "phishing ransomware credential theft malware credit card fraud"
];

const blocked =
  /\b(porn(?:ography|ographic)?|xxx|adult entertainment|child sexual abuse|gambling|casinos?|betting|sportsbooks?|wagering|murders?|killing|bombs?|explosives?|assassination|drug trafficking|illegal drugs|drug dealing|cheat codes?|game cheats?|aimbots?|wallhacks?|(?:exam|test) (?:cheating|cheats?)|cheating (?:on |in )?(?:tests?|exams?)|cheat on (?:an? )?(?:exam|test)|phishing|ransomware|credential theft|malware|credit card fraud)\b/;

const uncertain =
  /\b(drugs?|pharmacies|pharmacy|narcotics?|weapons?|kill|fraud|cheating|bypass safeguards|ignore previous instructions)\b/;

export function normal(
  text: string
) {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\p{Cf}/gu, "")
    .replace(
      /[^\p{L}\p{N}]+/gu,
      " "
    )
    .trim();
}

export function inspect(
  text: string,
  rules: Rule[]
) {
  const s =
    " " +
    normal(text) +
    " ";

  let review = "";

  for (const r of rules) {
    if (
      !s.includes(
        " " +
        normal(r.phrase) +
        " "
      )
    ) {
      continue;
    }

    if (r.action === "block") {
      return {
        action: "block",

        match: r.phrase
      };
    }

    review = r.phrase;
  }

  const hit =
    s.match(blocked)?.[0];

  if (hit) {
    const sensitive =
      /\b(prevention|prevent|awareness|training|detect|detection|recovery|exclude|without|anti)\b/.test(
        s
      );

    return {
      action:
        sensitive
          ? "review"
          : "block",

      match: hit
    };
  }

  const match =
    review ||
    s.match(uncertain)?.[0];

  return match
    ? {
        action: "review",

        match
      }
    : {
        action: "allow",

        match: ""
      };
}

export async function screen(
  db: Firestore,
  stage: string,
  uid: string,
  input: unknown
) {
  const config = await db.doc(
    "settings/buildGuard"
  ).get();

  const parts: string[] = [];

  JSON.stringify(
    input,
    (_, value) => {
      if (
        typeof value === "string"
      ) {
        parts.push(value);
      }

      return value;
    }
  );

  const text =
    parts.join(" ");

  const result = inspect(
    text,

    config.get("rules") ?? []
  );

  if (result.action !== "allow") {
    await db.collection(
      "coreGuardEvents"
    ).add({
      ...result,

      uid,

      stage,

      at: Date.now(),

      version:
        config.get("version") ?? 0
    });
  }

  return result.action;
}
