export function revisionBlock(
  kind: string,

  text: string
) {
  if (
    (
      kind !== "heading" &&

      kind !== "paragraph"
    ) ||

    !text.trim() ||

    text.length > 500 ||

    /[\x00-\x1f\u2028\u2029\u202a-\u202e\u2066-\u2069]/.test(
      text
    )
  ) {
    throw Error(
      "Invalid revision block"
    );
  }

  const tag =
    kind === "heading"
      ? "h2"
      : "p";

  const literal =
    JSON.stringify(text)
      .replace(
        /</g,

        "\\u003c"
      )
      .replace(
        />/g,

        "\\u003e"
      );

  return `<${tag}>{${literal}}</${tag}>`;
}
