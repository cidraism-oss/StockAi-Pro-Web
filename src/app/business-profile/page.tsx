"use client";

import {
  extract,
  type Excerpt
} from "@/lib/businessDocuments";

import Link from "next/link";

import {
  useEffect,
  useState
} from "react";

import {
  onAuthStateChanged,
  type User
} from "firebase/auth";

import CoreVoice from "@/components/CoreVoice";

import {
  clientAuth
} from "@/lib/clientAuth";

import {
  fields,
  keys,
  limit,
  type Field,
  type Profile
} from "@/lib/businessProfile";

type Project = {
  job: string;
  title: string;
  test: boolean;
};

const button =
  "rounded-xl bg-cyan-300 px-4 py-2 text-slate-950 disabled:opacity-40";

function Importer({
  profile,
  disabled,
  edit
}: {
  profile: Profile;

  disabled: boolean;

  edit: (
    k: Field,
    text: string
  ) => void;
}) {
  const [rows, list] =
    useState<Excerpt[]>([]);

  const [index, select] =
    useState(0);

  const [field, target] =
    useState<Field>("overview");

  const [text, write] =
    useState("");

  const [reading, lock] =
    useState(false);

  const [notice, say] =
    useState("");

  function pick(
    data: Excerpt[],

    i: number
  ) {
    select(i);

    target(data[i].field);

    write(data[i].text);

    say("");
  }

  async function read(
    file: File
  ) {
    list([]);

    lock(true);

    say("");

    try {
      const data =
        await extract(file);

      list(data);

      pick(data, 0);
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Could not read the document."
      );
    } finally {
      lock(false);
    }
  }

  const current =
    profile.draft[field].trim();

  const approved =
    profile.approved?.[field] ?? "";

  const addition =
    text.trim();

  const combined = [
    current,
    addition
  ]
    .filter(Boolean)
    .join("\n");

  const duplicate = current
    .split("\n")
    .includes(addition);

  return (
    <fieldset
      disabled={disabled || reading}

      className="space-y-3 rounded-xl border border-cyan-900 p-4"
    >
      <legend>
        Import business information
      </legend>

      <p>
        Choose a text PDF up to 8 MB
        and 40 pages or UTF-8 CSV
        or TXT up to 250 KB.
        CSV files need column headings.
        Review the suggested category
        and text before adding it.
      </p>

      <input
        type="file"

        aria-label="Business document"

        accept=".pdf,.csv,.txt"

        onChange={e => {
          const file =
            e.target.files?.[0];

          e.target.value = "";

          if (file) {
            void read(file);
          }
        }}
      />

      {rows.length > 0 && (
        <>
          <label
            className="block"
          >
            Extracted text · {rows.length}
            {" "}unique entries

            <select
              className="block w-full bg-slate-900 p-3"

              value={index}

              onChange={e =>
                pick(
                  rows,

                  Number(
                    e.target.value
                  )
                )
              }
            >
              {rows.map(
                (r, i) => (
                  <option
                    key={i}

                    value={i}
                  >
                    {r.line}

                    {" · "}

                    {r.text.slice(0, 85)}
                  </option>
                )
              )}
            </select>
          </label>

          <label
            className="block"
          >
            Add to

            <select
              className="block w-full bg-slate-900 p-3"

              value={field}

              onChange={e => {
                target(
                  e.target.value as Field
                );

                say("");
              }}
            >
              {keys.map(
                k => (
                  <option
                    key={k}

                    value={k}
                  >
                    {fields[k]}
                  </option>
                )
              )}
            </select>
          </label>

          <label
            className="block"
          >
            Edit excerpt

            <textarea
              rows={4}

              className="block w-full bg-slate-900 p-3"

              value={text}

              onChange={e => {
                write(
                  e.target.value
                );

                say("");
              }}
            />
          </label>

          {approved && (
            <p
              className="whitespace-pre-wrap break-words"
            >
              Approved · {approved}
            </p>
          )}

          {current && (
            <p
              className="whitespace-pre-wrap break-words"
            >
              Current draft · {current}
            </p>
          )}

          {(current || approved) && (
            <p>
              Check for conflicting details.
              Adding text keeps existing
              draft content.
            </p>
          )}

          <p>
            {combined.length}

            {" / "}

            {limit(field)}

            {" "}characters

            {duplicate &&
              " · Already in draft"}
          </p>

          <button
            className={button}

            disabled={
              !addition ||

              duplicate ||

              combined.length >
                limit(field)
            }

            onClick={() => {
              edit(
                field,
                combined
              );

              say(
                "Added to draft. Save below when ready."
              );
            }}
          >
            Add to draft
          </button>

          <button
            className="ml-4"

            onClick={() => {
              list([]);

              write("");

              say("");
            }}
          >
            Clear document
          </button>
        </>
      )}

      <p role="status">
        {reading
          ? "Reading document…"
          : notice}
      </p>
    </fieldset>
  );
}

function Editor({
  user
}: {
  user: User;
}) {
  const [projects, list] =
    useState<Project[]>([]);

  const [next, more] =
    useState("");

  const [job, select] =
    useState("");

  const [profile, set] =
    useState<Profile>();

  const [dirty, change] =
    useState(false);

  const [busy, lock] =
    useState(false);

  const [notice, say] =
    useState("");

  const [field, focus] =
    useState<Field>("overview");

  const [listening, listen] =
    useState(false);

  const disabled =
    busy || listening;

  async function run(
    action:
      | "list"
      | "load"
      | "save"
      | "approve"
      | "withdraw",

    cursor = ""
  ) {
    if (disabled) return;

    if (
      dirty &&

      action !== "save" &&

      !confirm(
        "Discard your unsaved changes?"
      )
    ) {
      return;
    }

    if (
      action === "approve" &&

      (
        dirty ||

        !confirm(
          "Allow the Website assistant to share all saved fields with visitors?"
        )
      )
    ) {
      return;
    }

    if (
      action === "withdraw" &&

      !confirm(
        "Withdraw the approved information?"
      )
    ) {
      return;
    }

    lock(true);

    say("");

    try {
      const read =
        action === "list" ||
        action === "load";

      const url =
        action === "list"
          ? "/api/portal/website-projects?after=" +
            encodeURIComponent(cursor)

          : "/api/portal/business-profile?job=" +
            encodeURIComponent(job);

      const res = await fetch(
        url,

        {
          method:
            read ? "GET" : "POST",

          cache: "no-store",

          headers: {
            Authorization:
              "Bearer " +
              await user.getIdToken(),

            "Content-Type":
              "application/json"
          },

          body: read
            ? undefined

            : JSON.stringify({
                action,

                version:
                  profile?.version,

                confirmed:
                  action === "approve",

                draft:
                  action === "save"
                    ? profile?.draft
                    : undefined
              })
        }
      );

      if (res.status === 409) {
        return say(
          "Another edit was saved. Copy your changes before reloading."
        );
      }

      if (res.status === 422) {
        const result =
          await res.json();

        return say(
          result.reason === "review"
            ? "Approval needs review. Contact support."

            : "Approval blocked by the content restrictions. Review your saved draft."
        );
      }

      if (!res.ok) {
        throw Error();
      }

      const data =
        await res.json();

      if (action === "list") {
        list(data.projects);

        more(data.next);

        select(
          data.projects[0]?.job ??
          ""
        );

        set(undefined);

        if (!data.projects.length) {
          say(
            "No Website projects on this page."
          );
        }
      } else {
        set(data);

        say(
          {
            load:
              "Profile loaded.",

            save:
              "Draft saved. Approval is separate.",

            approve:
              "Saved facts approved.",

            withdraw:
              "Approval withdrawn."
          }[action]
        );
      }

      change(false);
    } catch {
      say(
        "Request unconfirmed. Check your account and reload before retrying."
      );
    } finally {
      lock(false);
    }
  }

  function edit(
    k: Field,

    text: string
  ) {
    if (
      text.length > limit(k)
    ) {
      return say(
        "Shorten this field before adding more."
      );
    }

    set(
      p =>
        p && ({
          ...p,

          draft: {
            ...p.draft,

            [k]: text
          }
        })
    );

    change(true);

    say("Unsaved changes");
  }

  return (
    <section
      className="glass-panel my-6 space-y-5 p-6"
    >
      <p>
        Use public business information
        only. Leave out passwords,
        private records and customer
        details.
      </p>

      <div
        className="flex flex-wrap gap-4"
      >
        <button
          className={button}

          disabled={disabled}

          onClick={() =>
            run("list")
          }
        >
          Load Websites
        </button>

        {next && (
          <button
            disabled={disabled}

            onClick={() =>
              run("list", next)
            }
          >
            Next page
          </button>
        )}
      </div>

      {job && (
        <>
          <select
            aria-label="Website"

            className="w-full bg-slate-900 p-3"

            value={job}

            disabled={disabled}

            onChange={e => {
              if (
                dirty &&

                !confirm(
                  "Discard unsaved changes?"
                )
              ) {
                return;
              }

              select(e.target.value);

              set(undefined);

              change(false);

              say("");
            }}
          >
            {projects.map(
              p => (
                <option
                  key={p.job}

                  value={p.job}
                >
                  {p.title}

                  {" · "}

                  {p.test
                    ? "Test"
                    : "Live"}

                  {" · "}

                  {p.job}
                </option>
              )
            )}
          </select>

          <button
            className={button}

            disabled={disabled}

            onClick={() =>
              run("load")
            }
          >
            {profile
              ? "Reload profile"
              : "Open profile"}
          </button>
        </>
      )}

      {profile && (
        <>
          <Importer
            key={job}

            profile={profile}

            disabled={disabled}

            edit={edit}
          />

          <p>
            Version {profile.version}

            {" · "}

            {profile.approvedAt
              ? "Approved " +

                new Date(
                  profile.approvedAt
                ).toLocaleString(
                  "en-ZA",

                  {
                    timeZone:
                      "Africa/Johannesburg"
                  }
                ) +

                " SAST"

              : "No approved profile"}
          </p>

          {profile.approved && (
            <details>
              <summary>
                Review approved information
              </summary>

              {keys.map(
                k => (
                  <p
                    key={k}

                    className="whitespace-pre-wrap break-words"
                  >
                    <strong>
                      {fields[k]}{" "}
                    </strong>

                    {profile.approved?.[k] ||
                      "—"}
                  </p>
                )
              )}
            </details>
          )}

          <p>
            Saving a draft keeps the
            last approved version in
            place. Approval requires
            a name and overview.
          </p>

          {keys.map(
            k => (
              <label
                key={k}

                className="block"
              >
                {fields[k]}

                <textarea
                  className="block w-full rounded-xl bg-slate-900 p-3"

                  rows={
                    k === "name"
                      ? 1
                      : 3
                  }

                  disabled={disabled}

                  value={
                    profile.draft[k]
                  }

                  maxLength={limit(k)}

                  onFocus={() =>
                    focus(k)
                  }

                  onChange={e =>
                    edit(
                      k,

                      e.target.value
                    )
                  }
                />
              </label>
            )
          )}

          <p>
            Voice input for {fields[field]}.
            Select a text box to change
            the destination.
          </p>

          {!busy && (
            <CoreVoice
              key={job + field}

              draft={
                profile.draft[field]
              }

              listening={listening}

              setListening={listen}

              append={words =>
                edit(
                  field,

                  (
                    profile.draft[field] +
                    " " +
                    words
                  ).trim()
                )
              }
            />
          )}

          <div
            className="flex flex-wrap gap-4"
          >
            <button
              className={button}

              disabled={
                disabled || !dirty
              }

              onClick={() =>
                run("save")
              }
            >
              Save draft
            </button>

            <button
              className={button}

              disabled={
                disabled ||

                dirty ||

                !profile.draft.name.trim() ||

                !profile.draft.overview.trim()
              }

              onClick={() =>
                run("approve")
              }
            >
              Approve saved facts
            </button>

            {profile.approved && (
              <button
                disabled={
                  disabled || dirty
                }

                onClick={() =>
                  run("withdraw")
                }
              >
                Withdraw approval
              </button>
            )}
          </div>
        </>
      )}

      <p role="status">
        {busy
          ? "Working…"
          : notice}
      </p>
    </section>
  );
}

export default function BusinessProfile() {
  const [user, set] =
    useState<User | null>(null);

  useEffect(() => {
    const auth = clientAuth();

    if (auth) {
      return onAuthStateChanged(
        auth,

        set
      );
    }
  }, []);

  return (
    <main
      className="mx-auto max-w-4xl p-6 text-white"
    >
      <Link href="/customer-portal">
        ← Customer portal
      </Link>

      <h1
        className="mt-6 text-3xl font-semibold"
      >
        Business knowledge
      </h1>

      {user ? (
        <Editor
          key={user.uid}

          user={user}
        />
      ) : (
        <Link href="/signin">
          Sign in to continue
        </Link>
      )}
    </main>
  );
}
