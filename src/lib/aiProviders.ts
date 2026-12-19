import "server-only";

import {
  database
} from "./store";

import {
  screen
} from "./buildGuard";

import {
  reuse
} from "./componentLibrary";

export type Route = {
  provider:
    | "openai"
    | "anthropic";

  model: string;

  input: number;

  output: number;
};

export type Task =
  | "plan"
  | "review"
  | "repair";

function secret(
  r: Route
) {
  return r.provider === "openai"
    ? process.env.OPENAI_API_KEY
    : process.env.ANTHROPIC_API_KEY;
}

// Rates are ZAR cents per million tokens.

export function routes(
  task: Task
): Route[] {
  const list = JSON.parse(
    process.env.CORE_AI_ROUTES ?? "{}"
  )[task];

  if (
    !Array.isArray(list) ||
    list.length > 2
  ) {
    throw Error(
      "Check AI routes"
    );
  }

  const active = list.filter(
    (r: Route) => {
      if (
        ![
          "openai",
          "anthropic"
        ].includes(r.provider) ||
        typeof r.model !== "string" ||
        !/^[a-zA-Z0-9._:-]{1,120}$/.test(
          r.model
        ) ||
        ![
          r.input,
          r.output
        ].every(
          n =>
            Number.isSafeInteger(n) &&
            n > 0 &&
            n <= 100000000
        )
      ) {
        throw Error(
          "Check route and rates"
        );
      }

      return !!secret(r);
    }
  );

  if (!active.length) {
    throw Error(
      "No configured AI provider"
    );
  }

  return active;
}

export async function requestAI(
  r: Route,
  instructions: string,
  input: string,
  schema: object,
  limit: number
) {
  if (
    !instructions.startsWith(
      "Classify the selected month's question."
    )
  ) {
    let data: unknown = input;

    try {
      data = JSON.parse(input);
    } catch {}

    if (
      await screen(
        database(),
        "provider",
        "worker",
        data
      ) !== "allow"
    ) {
      throw Error(
        "Build policy check required"
      );
    }

    if (
      instructions.startsWith(
        "Write one complete file for a Next.js App Router TypeScript website demo."
      )
    ) {
      const hit = await reuse(
        database(),
        data
      );

      if (hit) {
        return hit;
      }
    }
  }

  const key =
    secret(r);

  if (!key) {
    throw Error(
      "Provider unavailable"
    );
  }

  const open =
    r.provider === "openai";

  const headers = new Headers({
    "Content-Type":
      "application/json"
  });

  if (open) {
    headers.set(
      "Authorization",
      "Bearer " + key
    );
  } else {
    headers.set(
      "x-api-key",
      key
    );

    headers.set(
      "anthropic-version",
      "2023-06-01"
    );
  }

  const payload = open
    ? {
        model: r.model,

        store: false,

        input,

        instructions,

        max_output_tokens: limit,

        text: {
          format: {
            type: "json_schema",

            name: "core_output",

            strict: true,

            schema
          }
        }
      }
    : {
        model: r.model,

        system: instructions,

        max_tokens: limit,

        messages: [
          {
            role: "user",

            content: input
          }
        ],

        output_config: {
          format: {
            type: "json_schema",

            schema
          }
        }
      };

  const res = await fetch(
    open
      ? "https://api.openai.com/v1/responses"
      : "https://api.anthropic.com/v1/messages",
    {
      method: "POST",

      headers,

      redirect: "error",

      cache: "no-store",

      signal:
        AbortSignal.timeout(
          limit <= 256
            ? 12000
            : 45000
        ),

      body:
        JSON.stringify(payload)
    }
  );

  if (res.status === 429) {
    return null;
  }

  if (!res.ok) {
    throw Error(
      "Provider rejected request"
    );
  }

  const data =
    await res.json();

  const usage =
    data.usage;

  const counts = [
    usage?.input_tokens,

    usage?.output_tokens,

    ...(
      open
        ? []
        : [
            usage?.cache_read_input_tokens ?? 0,

            usage?.cache_creation_input_tokens ?? 0
          ]
    )
  ];

  if (
    !counts.every(
      n =>
        Number.isSafeInteger(n) &&
        n >= 0 &&
        n < 10000000
    )
  ) {
    throw Error(
      "Missing usage"
    );
  }

  const incoming =
    counts[0] +
    (counts[2] ?? 0) +
    (counts[3] ?? 0);

  const outgoing =
    counts[1];

  const complete = open
    ? data.status === "completed"
    : data.stop_reason === "end_turn";

  const parts = open
    ? data.output?.find?.(
        (
          x: {
            type: string;
          }
        ) =>
          x.type === "message"
      )?.content
    : data.content;

  let value: unknown = null;

  if (
    complete &&
    Array.isArray(parts) &&
    parts.length === 1 &&
    parts[0]?.type === (
      open
        ? "output_text"
        : "text"
    )
  ) {
    try {
      value = JSON.parse(
        parts[0].text
      );
    } catch {
      value = null;
    }
  }

  return {
    incoming,

    outgoing,

    value
  };
}
