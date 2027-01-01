import "server-only";

import {
  isDeepStrictEqual
} from "node:util";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  library
} from "./componentLibrary";

import {
  readSources,
  shield
} from "./sourceRecords";

import {
  reviewCode
} from "./sourceRules";

export {
  shield
};

const widget =
  "src/components/Assistant.tsx";

const copy =
  "src/lib/translations.ts";

export function inspectSources(
  files: ReadonlyMap<string, string>
) {
  const findings = new Set<string>();

  let blocked = "";

  function flag(
    path: string,
    reason: string,
    hard = false
  ) {
    if (hard && !blocked) {
      blocked =
        path +
        " — Shield network, environment or integrity review: " +
        reason;
    }

    if (findings.size < 99) {
      findings.add(
        path + " — " + reason
      );
    }
  }

  const report = () =>
    blocked
      ? [blocked, ...findings]
      : [...findings];

  if (
    !files.size ||
    files.size > shield.count
  ) {
    return [
      "source — Shield network, environment or size review"
    ];
  }

  const names = new Set<string>();

  let bytes = 0;

  for (const [path, text] of files) {
    if (
      typeof path !== "string" ||

      path.length > 300 ||

      !/^(package\.json|tsconfig\.json|(?:src|tests)\/(?:[\w-]+\/)*[\w-][\w.-]*\.(?:tsx?|css))$/.test(
        path
      ) ||

      names.has(path.toLowerCase()) ||

      typeof text !== "string" ||

      /[\0\u202a-\u202e\u2066-\u2069]/u.test(
        text
      )
    ) {
      flag(
        "source",
        "Invalid or conflicting path or content",
        true
      );

      return report();
    }

    names.add(
      path.toLowerCase()
    );

    const size = Buffer.byteLength(
      text
    );

    bytes += size;

    if (
      size > shield.fileBytes ||
      bytes > shield.totalBytes
    ) {
      flag(
        path,
        "Source size limit",
        true
      );

      return report();
    }
  }

  for (
    const path of [
      "package.json",
      "tsconfig.json"
    ]
  ) {
    const template = library.find(
      t => t.path === path
    );

    try {
      if (
        !template ||
        !isDeepStrictEqual(
          JSON.parse(
            files.get(path) ?? ""
          ),
          JSON.parse(
            template.source
          )
        )
      ) {
        flag(
          path,
          "Configuration differs from approved template",
          true
        );
      }
    } catch {
      flag(
        path,
        "Invalid configuration",
        true
      );
    }
  }

  for (
    const path of [
      "src/app/page.tsx",
      "src/app/layout.tsx",
      widget,
      copy,
      "src/app/api/assistant/route.ts",
      "tests/website.test.ts"
    ]
  ) {
    if (!files.has(path)) {
      flag(
        path,
        "Missing required file",
        true
      );
    }
  }

  const graph =
    new Map<string, Set<string>>();

  const clients: string[] = [];

  for (const [path, text] of files) {
    const deny = (why: string) =>
      flag(path, why, true);

    if (
      !text.trim() ||
      /\b(TODO|FIXME)\b|not implemented|^\s*\x60{3}/im.test(
        text
      )
    ) {
      flag(
        path,
        "Possible unfinished source"
      );
    }

    if (
      /-----BEGIN [A-Z ]*PRIVATE KEY-----|\bsk[-_][\w-]{16,}|(?:password|secret|apiKey)["']?\s*[:=]\s*["'\x60][^"'\x60]+["'\x60]/i.test(
        text
      )
    ) {
      deny(
        "Possible embedded secret"
      );
    }

    if (
      /https?:\/\/|\b(WebSocket|XMLHttpRequest|sendBeacon|eval|Function)\s*\(|dangerouslySetInnerHTML|process\.env|javascript\s*:/i.test(
        text
      )
    ) {
      deny(
        "External or executable content"
      );
    }

    if (
      path.endsWith(".css") &&
      /@import\b|url\s*\(|image-set\s*\(/i.test(
        text
      )
    ) {
      deny(
        "CSS resource reference"
      );
    }

    if (!/\.tsx?$/.test(path)) {
      continue;
    }

    const links = reviewCode(
      path,
      text,
      files,
      clients,
      (reason, hard) =>
        flag(path, reason, hard)
    );

    graph.set(
      path,
      links
    );

    if (
      path === "src/app/layout.tsx" &&
      !links.has(widget)
    ) {
      flag(
        path,
        "Assistant missing from layout"
      );
    }

    if (
      path === widget &&
      (
        !/SpeechRecognition|getUserMedia|speechSynthesis/.test(
          text
        ) ||
        !text.includes(
          "/api/assistant"
        )
      )
    ) {
      flag(
        path,
        "Review voice and assistant connection"
      );
    }

    if (
      (
        path === widget ||
        path.endsWith("/page.tsx")
      ) &&
      !links.has(copy)
    ) {
      flag(
        path,
        "Missing translation import"
      );
    }

    if (
      path === "src/server/data.ts" &&
      !links.has(
        "src/server/access.ts"
      )
    ) {
      deny(
        "Missing access checks"
      );
    }
  }

  const seen = new Set<string>();

  while (clients.length) {
    const path = clients.pop()!;

    if (seen.has(path)) {
      continue;
    }

    seen.add(path);

    if (
      /^src\/(server|app\/api)\//.test(
        path
      )
    ) {
      flag(
        path,
        "Client imports server code",
        true
      );
    }

    for (
      const target of graph.get(path) ?? []
    ) {
      clients.push(target);
    }
  }

  return report();
}

export async function inspectWebsite(
  db: Firestore,
  id: string
) {
  return db.runTransaction(
    async tx => {
      const {
        files,
        receipt,
        reportRef
      } = await readSources(
        db,
        tx,
        id
      );

      const findings =
        inspectSources(files);

      const report = {
        receipt,

        findings,

        count: files.size,

        policy: shield.version,

        status: findings.length
          ? "review"
          : "ready-for-isolated-checks"
      };

      tx.set(
        reportRef,
        {
          ...report,
          checked: Date.now()
        }
      );

      return {
        ...report,

        files: findings.length
          ? null
          : files
      };
    }
  );
}
