/* ==========================================
   STOCKAI-CORE WEBSITE CAPABILITIES
   ========================================== */

const providers = new Set([
  "email",
  "messaging",
  "maps",
  "payments",
  "files"
]);

const native = new Set([
  "shop",
  "booking"
]);

/* ==========================================
   DETERMINE WEBSITE CAPABILITY
   ========================================== */

export function websiteCapability(
  id: string,
  kind: string
) {
  if (
    kind === "External service" &&
    providers.has(id)
  ) {
    return "provider-preview";
  }

  if (
    kind === "Custom development" &&
    native.has(id)
  ) {
    return "native-preview";
  }

  return "review";
}

/* ==========================================
   WEBSITE PAGE RECOGNITION AND VALIDATION
   ========================================== */

export function websitePages(
  product: string,
  count: number
) {
  if (
    typeof product !== "string" ||

    !Number.isSafeInteger(count) ||

    count < 1 ||

    count > 100
  ) {
    return null;
  }

  const lines = product
    .split(/\r\n?|\n/)
    .map(s => s.trim())
    .filter(Boolean);

  const heading =
    /^(?:website\s+)?(?:pages?|page list|site map|sitemap)\s*[:：-]\s*(.*)$/i;

  const headings = lines.filter(
    line => heading.test(line)
  );

  /* SINGLE PAGE WEBSITE */

  if (!headings.length) {
    return (
      count === 1 &&

      !/\b(?:pages?|sitemap|site map)\b/i.test(
        product
      )

        ? ["Home"]

        : null
    );
  }

  /* REJECT CONFLICTING PAGE DEFINITIONS */

  if (headings.length !== 1) {
    return null;
  }

  const start = lines.indexOf(
    headings[0]
  );

  const inline = headings[0]
    .match(heading)![1]
    .trim();

  const names = inline
    ? inline
        .split(/[,;|]/)
        .map(s => s.trim())
    : [];

  /* NUMBERED AND BULLETED PAGE DEFINITIONS */

  for (
    const line of lines.slice(start + 1)
  ) {
    const m = line.match(
      /^(?:[-*•]|(\d+)[.)])\s+(.+)$/
    );

    if (!m) {
      break;
    }

    if (
      inline ||

      (
        m[1] &&
        Number(m[1]) !== names.length + 1
      )
    ) {
      return null;
    }

    names.push(
      m[2].trim()
    );
  }

  /* NORMALISE PAGE NAMES */

  const normal = names.map(
    n =>
      n
        .normalize("NFKC")
        .replace(/\s+/g, " ")
        .toLowerCase()
  );

  /* VERIFY PAGE COUNT AND UNIQUENESS */

  if (
    names.length !== count ||

    new Set(normal).size !== count ||

    names.some(
      n =>
        !n ||
        n.length > 240 ||
        /[\x00-\x1f\x7f]/.test(n)
    )
  ) {
    return null;
  }

  return names;
}
