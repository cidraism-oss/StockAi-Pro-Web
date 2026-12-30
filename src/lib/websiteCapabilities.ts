/* ==========================================
   STOCKAI-PRO
   WEBSITE CAPABILITY MANAGEMENT

   Central classification of supported
   website preview functionality.
   ========================================== */

/* ==========================================
   EXTERNAL PROVIDER PREVIEW CAPABILITIES
   ========================================== */

const providers = new Set([
  "email",
  "messaging",
  "maps",
  "payments",
  "files"
]);

/* ==========================================
   NATIVE WEBSITE PREVIEW CAPABILITIES
   ========================================== */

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
   WEBSITE PAGE RECOGNITION

   Supported formats include:

   Pages: Home, About, Services, Contact

   Pages: Home | About | Services | Contact

   Pages:
   - Home
   - About
   - Services
   - Contact

   Pages:
   1. Home
   2. About
   3. Services
   4. Contact
   ========================================== */

export function websitePages(
  product: string,
  count: number
) {
  const lines = product
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);

  const heading =
    /^(?:website\s+)?(?:pages?|page list|site map|sitemap)\s*[:：-]\s*(.*)$/i;

  const headings = lines.filter(
    line => heading.test(line)
  );

  /* ========================================
     SINGLE-PAGE WEBSITE
     ======================================== */

  if (!headings.length) {
    if (
      count === 1 &&
      !/\b(?:pages?|sitemap|site map)\b/i.test(
        product
      )
    ) {
      return ["Home"];
    }

    return null;
  }

  /* PREVENT CONFLICTING PAGE DEFINITIONS */

  if (headings.length !== 1) {
    return null;
  }

  const start = lines.indexOf(
    headings[0]
  );

  const inline = headings[0]
    .match(heading)![1]
    .trim();

  const bullet =
    /^(?:[-*•]|\d+[.)])\s+(.+)$/;

  /* ========================================
     EXTRACT INLINE PAGE DEFINITIONS
     ======================================== */

  const names = inline
    ? inline
        .split(/[,;|]/)
        .map(value => value.trim())
    : [];

  /* ========================================
     EXTRACT NUMBERED AND BULLETED PAGES
     ======================================== */

  for (
    const line of lines.slice(start + 1)
  ) {
    const match = line.match(bullet);

    if (!match) {
      break;
    }

    /* PREVENT AMBIGUOUS MIXED FORMATS */

    if (inline) {
      return null;
    }

    names.push(
      match[1].trim()
    );
  }

  /* ========================================
     VALIDATE APPROVED PAGE COUNT
     ======================================== */

  if (
    names.length !== count ||

    names.some(
      name =>
        !name ||
        name.length > 240 ||
        /[\x00-\x1f\x7f]/.test(name)
    ) ||

    new Set(
      names.map(
        name =>
          name
            .normalize("NFKC")
            .toLowerCase()
      )
    ).size !== count
  ) {
    return null;
  }

  return names;
}
