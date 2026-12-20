import "server-only";

import {
  widget,
  widgetPath
} from "./voiceWidget";

import {
  financialModule
} from "./databaseSchema";

import {
  financeTemplate
} from "./financeTemplates";

export function financeRoute(
  id: string
) {
  if (!financialModule(id)) {
    throw Error(
      "Unknown financial module"
    );
  }

  return `import { authorizeFinance } from "../../../../server/access";
import { preview } from "../../../../server/features/${id}";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const headers = {
    "Cache-Control": "private, no-store"
  };

  try {
    if (
      await authorizeFinance(
        req,
        "${id}"
      ) !== true
    ) {
      return new Response(
        null,
        {
          status: 403,
          headers
        }
      );
    }

    return Response.json(
      {
        demo: true,

        data: await preview()
      },
      {
        headers
      }
    );
  } catch {
    return new Response(
      null,
      {
        status: 503,
        headers
      }
    );
  }
}
`;
}

export const brainPath =
  "src/server/assistant.ts";

export const apiPath =
  "src/app/api/assistant/route.ts";

export function demoSource(
  path: string,
  pages: unknown
) {
  // Retrieve reusable financial calculations
  // before requesting external AI generation.

  const template =
    financeTemplate(path);

  if (template !== null) {
    return template;
  }

  // Generate standard private financial routes.

  const key =
    /^src\/app\/api\/features\/([a-z]+)\/route\.ts$/
      .exec(path)?.[1];

  if (
    key &&
    financialModule(key)
  ) {
    return financeRoute(key);
  }

  // Generate the standard CORE widget.

  if (path === widgetPath) {
    return widget;
  }

  if (
    path !== brainPath &&
    path !== apiPath
  ) {
    return null;
  }

  if (
    !Array.isArray(pages) ||

    !pages.length ||

    pages.length > 100
  ) {
    throw Error(
      "Invalid demo pages"
    );
  }

  const publicPages = pages.map(
    page => {
      const title = page?.title;

      const route = page?.path;

      if (
        typeof title !== "string" ||

        !title.trim() ||

        title.length > 240 ||

        typeof route !== "string" ||

        !/^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/.test(
          route
        ) ||

        /^\/(api|_next)(\/|$)/.test(
          route
        ) ||

        route.length > 240
      ) {
        throw Error(
          "Invalid public page"
        );
      }

      return {
        title: title.trim(),

        path: route
      };
    }
  );

  if (path === brainPath) {
    return (
      "const pages = " +

      JSON.stringify(publicPages) +

      ";\n" +

      String.raw`
function words(text: string) {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? [];
}

export function answer(
  message: string
) {
  const tokens =
    new Set(words(message));

  const ranked = pages.map(
    page => {
      const terms =
        words(page.title);

      const hits = terms.filter(
        term => tokens.has(term)
      ).length;

      return {
        page,

        score:
          hits /
          Math.max(1, terms.length)
      };
    }
  ).sort(
    (a, b) => b.score - a.score
  );

  const found = ranked.filter(
    item => item.score > 0
  );

  const links = found.length
    ? found.map(item => item.page)
    : pages;

  return {
    kind: found.length
      ? "matches"
      : "directory",

    reply: links
      .map(item => item.title)
      .join(", "),

    links
  };
}
`
    );
  }

  return `import { answer } from "../../../server/assistant";

export async function POST(
  request: Request
) {
  const error = (
    status: number
  ) => new Response(null, {
    status
  });

  if (
    request.headers
      .get("content-type")
      ?.split(";")[0]
      .trim() !== "application/json"
  ) {
    return error(415);
  }

  const reader =
    request.body?.getReader();

  if (!reader) {
    return error(400);
  }

  try {
    const decoder =
      new TextDecoder(
        "utf-8",
        {
          fatal: true
        }
      );

    let size = 0;

    let raw = "";

    while (true) {
      const part =
        await reader.read();

      if (part.done) {
        break;
      }

      size += part.value.byteLength;

      if (size > 8192) {
        await reader.cancel();

        return error(413);
      }

      raw += decoder.decode(
        part.value,
        {
          stream: true
        }
      );
    }

    const input = JSON.parse(
      raw + decoder.decode()
    );

    const text = input?.message;

    if (
      typeof text !== "string" ||

      !text.trim() ||

      text.length > 1000
    ) {
      return error(400);
    }

    return Response.json(
      answer(text),
      {
        headers: {
          "Cache-Control":
            "no-store"
        }
      }
    );
  } catch {
    return error(400);
  } finally {
    reader.releaseLock();
  }
}
`;
}
