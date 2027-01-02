export function revisionOperation(
  note: string
) {
  if (
    typeof note !== "string" ||

    note.length > 600 ||

    /[\r\n]/.test(note)
  ) {
    throw Error(
      "Review instruction"
    );
  }

  const match =
    /^(add|append|replace|remove) (paragraph|heading) "([^"]+)"(?: with "([^"]+)")?[.!]?$/i.exec(
      note.trim()
    );

  if (
    !match
  ) {
    throw Error(
      "Review instruction"
    );
  }

  const action =
    match[1].toLowerCase();

  if (
    (action === "replace") !==
    (match[4] !== undefined)
  ) {
    throw Error(
      "Review instruction"
    );
  }

  return {
    action:
      action === "append"
        ? "add"
        : action,

    kind:
      match[2].toLowerCase(),

    text:
      match[3],

    replacement:
      match[4]
  };
}
