/* ==========================================
   STOCKAI-CORE CODING STYLE PROFILES
   ========================================== */

export function styleProfile(source: string) {
  const lines = source
    .replace(/\r\n?/g, "\n")
    .split("\n");

  const count = (re: RegExp) =>
    lines.filter(s => re.test(s)).length;

  const tabs = count(/^\t+\S/);
  const spaces = count(/^ +\S/);

  const single =
    count(/(?:from|import)\s+'/);

  const double =
    count(/(?:from|import)\s+"/);

  return {
    indentation:
      tabs === spaces
        ? "mixed or unknown"
        : tabs > spaces
          ? "tabs"
          : "spaces",

    imports:
      single === double
        ? "mixed or unknown"
        : single > double
          ? "single"
          : "double",

    styling:
      /className\s*=/.test(source)
        ? "classes"
        : /style\s*=/.test(source)
          ? "inline"
          : "unknown",

    client:
      /^\s*["']use client["']/.test(source)
  };
}

/* ==========================================
   INTERNAL WEBSITE THEME GENERATION

   Generate a standard theme only when
   explicitly requested in the brief.
   ========================================== */

export function themeSource(
  path: string,
  product: unknown
) {
  if (
    path !== "src/app/globals.css" ||
    typeof product !== "string"
  ) {
    return null;
  }

  const tags = [
    ...product.matchAll(
      /^\s*theme:\s*stockai (light|dark)\s*$/gim
    )
  ];

  if (tags.length !== 1) {
    return null;
  }

  const dark =
    tags[0][1].toLowerCase() === "dark";

  return [
    ":root{color-scheme:" +

      (dark ? "dark" : "light") +

      ";--bg:" +

      (
        dark
          ? "#0b1424;--ink:#f1f5f9;--accent:#67e8f9"
          : "#fff;--ink:#172033;--accent:#075985"
      ) +

      "}",

    "*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:1rem/1.6 system-ui,sans-serif}",

    "main{max-width:76rem;margin:auto;padding:clamp(1rem,4vw,3rem);overflow-wrap:anywhere}",

    "a{color:var(--accent)}img,video{max-width:100%;height:auto}",

    "button,input,select,textarea{max-width:100%;font:inherit}button{cursor:pointer}",

    ":focus-visible{outline:3px solid var(--accent);outline-offset:3px}"
  ].join("\n") + "\n";
}
