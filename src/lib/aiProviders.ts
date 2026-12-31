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

/* ==========================================
   STOCKAI-PRO
   STOCKAI-CORE AI PROVIDER MANAGEMENT
   ========================================== */

export type Task =
  | "plan"
  | "review"
  | "repair";

/* ==========================================
   EXTERNAL AI PROVIDER CONFIGURATION
   ========================================== */

export type Route = {
  provider:
    | "openai"
    | "anthropic";

  model: string;

  input: number;

  output: number;
};

/* ==========================================
   STANDARD AI RESPONSE
   ========================================== */

export type AIResult = {
  incoming: number;

  outgoing: number;

  value: unknown;
};

/* ==========================================
   RETRIEVE PROVIDER CREDENTIALS
   ========================================== */

function secret(
  r: Route
) {
  if (
    r.provider === "openai"
  ) {
    return process.env.OPENAI_API_KEY;
  }

  if (
    r.provider === "anthropic"
  ) {
    return process.env.ANTHROPIC_API_KEY;
  }

  throw Error(
    "Unsupported AI provider"
  );
}

/* ==========================================
   AVAILABLE EXTERNAL AI PROVIDERS

   Rates are ZAR cents per million tokens.

   Optional discovery permits independent
   development without an active provider.
   ========================================== */

export function routes(
  task: Task,

  optional = false
): Route[] {
  const config = JSON.parse(
    process.env.CORE_AI_ROUTES || "{}"
  );

  const list =
    config?.[task] ?? [];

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
        !r ||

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

      return !!secret(r)?.trim();
    }
  );

  if (
    !optional &&

    !active.length
  ) {
    throw Error(
      "No configured AI provider"
    );
  }

  return active;
}

/* ==========================================
   DEVELOPMENT POLICY VALIDATION
   ========================================== */

async function approvedInput(
  input: string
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

  return data;
}

/* ==========================================
   INTERNAL WEBSITE COMPONENT REUSE

   Can operate independently of external
   AI provider credentials.
   ========================================== */

export async function reuseWebsiteFile(
  input: string
): Promise<AIResult | null> {
  const data =
    await approvedInput(input);

  return reuse(
    database(),

    data
  );
}

/* ==========================================
   EXISTING AI REQUEST INTERFACE

   Retains compatibility with existing
   application and development workers.
   ========================================== */

export async function requestAI(
  r: Route,

  instructions: string,

  input: string,

  schema: object,

  limit: number
): Promise<AIResult | null> {
  if (
    !instructions.startsWith(
      "Classify the selected month's question."
    )
  ) {
    const data =
      await approvedInput(input);

    /* ======================================
       CHECK APPROVED REUSABLE COMPONENTS
       ====================================== */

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

  return send(
    r,

    instructions,

    input,

    schema,

    limit
  );
}

/* ==========================================
   EXTERNAL DEVELOPMENT FALLBACK

   Called by the automatic development
   workflow after internal processing.
   ========================================== */

export async function externalBuildRequest(
  r: Route,

  instructions: string,

  input: string,

  schema: object,

  limit: number
) {
  await approvedInput(input);

  return send(
    r,

    instructions,

    input,

    schema,

    limit
  );
}

/* ==========================================
   EXTERNAL AI COMMUNICATION
   ========================================== */

async function send(
  r: Route,

  instructions: string,

  input: string,

  schema: object,

  limit: number
): Promise<AIResult | null> {
  const key =
    secret(r)?.trim();

  if (!key) {
    throw Error(
      "Provider unavailable"
    );
  }

  if (
    !Number.isSafeInteger(limit) ||

    limit < 1
  ) {
    throw Error(
      "Invalid token limit"
    );
  }

  const open =
    r.provider === "openai";

  /* ========================================
     PROVIDER REQUEST HEADERS
     ======================================== */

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

  /* ========================================
     PROVIDER REQUEST STRUCTURE
     ======================================== */

  const body = open
    ? {
        model:
          r.model,

        store:
          false,

        input,

        instructions,

        max_output_tokens:
          limit,

        text: {
          format: {
            type:
              "json_schema",

            name:
              "core_output",

            strict:
              true,

            schema
          }
        }
      }
    : {
        model:
          r.model,

        system:
          instructions,

        max_tokens:
          limit,

        messages: [
          {
            role:
              "user",

            content:
              input
          }
        ],

        output_config: {
          format: {
            type:
              "json_schema",

            schema
          }
        }
      };

  /* ========================================
     SUBMIT EXTERNAL REQUEST
     ======================================== */

  const res = await fetch(
    open
      ? "https://api.openai.com/v1/responses"
      : "https://api.anthropic.com/v1/messages",

    {
      method:
        "POST",

      headers,

      redirect:
        "error",

      cache:
        "no-store",

      signal:
        AbortSignal.timeout(
          limit <= 256
            ? 12000
            : 45000
        ),

      body:
        JSON.stringify(body)
    }
  );

  /* ========================================
     HANDLE PROVIDER RATE LIMITS
     ======================================== */

  if (
    res.status === 429
  ) {
    return null;
  }

  if (!res.ok) {
    throw Error(
      "Provider rejected request"
    );
  }

  /* ========================================
     READ PROVIDER RESPONSE
     ======================================== */

  const data =
    await res.json();

  const u =
    data.usage;

  /* ========================================
     VALIDATE TOKEN USAGE
     ======================================== */

  const counts = [
    u?.input_tokens,

    u?.output_tokens,

    open
      ? 0
      : (
          u?.cache_read_input_tokens ?? 0
        ),

    open
      ? 0
      : (
          u?.cache_creation_input_tokens ?? 0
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

  /* ========================================
     VERIFY PROVIDER COMPLETION
     ======================================== */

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

  /* ========================================
     PARSE STRUCTURED RESPONSE
     ======================================== */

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

  /* ========================================
     RETURN STANDARDISED RESPONSE
     ======================================== */

  return {
    incoming:
      counts[0] +
      counts[2] +
      counts[3],

    outgoing:
      counts[1],

    value
  };
}
