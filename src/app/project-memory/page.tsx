"use client";

import {
  scanNotes,
  type Note
} from "@/lib/memorySearch";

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

type Project = {
  id: string;
  title: string;
  test: boolean;
};

const field =
  "rounded-xl bg-slate-900 p-3 text-white";

const button =
  "rounded-xl bg-cyan-300 px-4 py-2 text-slate-950 disabled:opacity-40";

async function request(
  user: User,
  url: string,
  body?: object
) {
  const res = await fetch(url, {
    method: body ? "POST" : "GET",

    cache: "no-store",

    headers: {
      Authorization:
        "Bearer " +
        await user.getIdToken(),

      "Content-Type":
        "application/json"
    },

    body:
      body
        ? JSON.stringify(body)
        : undefined
  });

  const data = await res.json();

  if (!res.ok) {
    throw Error(
      data.error ||
      "Request unavailable."
    );
  }

  return data;
}

function History({
  user,
  project
}: {
  user: User;
  project: Project;
}) {
  const [rows, setRows] =
    useState<Note[]>([]);

  const [next, setNext] =
    useState(0);

  const [text, setText] =
    useState("");

  const [kind, setKind] =
    useState("Message");

  const [key, setKey] =
    useState("");

  const [busy, setBusy] =
    useState(true);

  const [listening, setListening] =
    useState(false);

  const [notice, setNotice] =
    useState("");

  const [reply, setReply] =
    useState("");

  const [search, setSearch] =
    useState<
      Awaited<
        ReturnType<typeof scanNotes>
      >
    >();

  const [accepted, setAccepted] =
    useState(false);

  const [quote, setQuote] =
    useState<{
      available: boolean;
      version: number;
      maximum: number;
      markup: number;
    }>();

  async function refresh() {
    setAccepted(false);

    setQuote(undefined);

    try {
      setQuote(
        await request(
          user,
          "/api/portal/ai-pricing"
        )
      );
    } catch {
      setNotice(
        "Pricing unavailable. Free search is still available."
      );
    }
  }

  const mode =
    project.test
      ? "test"
      : "live";

  const url =
    "/api/portal/memory?" +
    new URLSearchParams({
      project: project.id,
      mode
    });

  const locked =
    busy || listening;

  const question =
    !locked &&
    !!text.trim() &&
    text.length <= 800;

  function edit(value: string) {
    if (search) {
      setReply("");
    }

    setSearch(undefined);
    setText(value);
    setKey("");
    setAccepted(false);
  }

  async function run(
    action:
      | "load"
      | "save"
      | "search"
      | "ask",

    before = 0
  ) {
    setBusy(true);
    setNotice("");

    let saved = false;

    try {
      if (action === "search") {
        const prior =
          search?.cursor
            ? search
            : undefined;

        const result =
          await scanNotes(
            text,

            prior?.cursor ?? 0,

            cursor =>
              request(
                user,
                url + "&before=" + cursor
              ),

            prior?.best
          );

        setSearch({
          ...result,

          count:
            result.count +
            (prior?.count ?? 0)
        });

        setReply(
          result.best
            .map(h => h.excerpt)
            .join("\n\n")
        );

        setNotice(
          "Search used 0 AI credits."
        );

        return;
      }

      if (action !== "load") {
        const id =
          key ||
          crypto.randomUUID();

        setKey(id);
        setReply("");

        if (action === "save") {
          await request(
            user,

            url,

            {
              key: id,
              kind,
              text
            }
          );

          setNotice("Note saved.");
        } else {
          const data =
            await request(
              user,

              "/api/portal/assistant",

              {
                key: id,
                project: project.id,
                mode,
                action,
                text,

                accept:
                  accepted
                    ? quote?.maximum
                    : 0,

                version:
                  quote?.version
              }
            );

          setReply(data.reply);

          setNotice(
            data.charge +
            " credits charged."
          );
        }

        saved = true;

        setSearch(undefined);
        setText("");
        setKey("");
        setAccepted(false);
      }

      const page =
        await request(
          user,
          url + "&before=" + before
        );

      setRows(
        old =>
          before
            ? [...old, ...page.rows]
            : page.rows
      );

      setNext(page.next);
    } catch (e) {
      setNotice(
        saved
          ? "Saved. Refresh history."
          : e instanceof Error
            ? e.message
            : "Retry without changing the text."
      );
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void run("load");

    if (!project.test) {
      void refresh();
    }
  }, []);

  return (
    <section className="space-y-4">
      <p>
        Search up to 100 entries at a time
        without using AI credits. Leave out
        passwords, keys and private financial
        details. Answers cannot change quotes
        or start builds.
      </p>

      <select
        className={field}

        aria-label="Note category"

        value={kind}

        disabled={locked}

        onChange={e => {
          setKind(e.target.value);
          setKey("");
        }}
      >
        {[
          "Message",
          "Business",
          "Design",
          "Requirement",
          "Integration"
        ].map(k => (
          <option key={k}>
            {k}
          </option>
        ))}
      </select>

      {!busy && (
        <CoreVoice
          draft={text}

          reply={
            reply ||
            rows.find(
              r => r.kind === "CORE"
            )?.text
          }

          listening={listening}

          setListening={setListening}

          append={words =>
            edit(
              text
                ? text + " " + words
                : words
            )
          }
        />
      )}

      <textarea
        className={field + " block w-full"}

        rows={4}

        value={text}

        aria-label="Note or question"

        disabled={locked}

        placeholder="Ask CORE or save a note"

        onChange={e =>
          edit(e.target.value)
        }
      />

      <p>
        {text.length} characters
        {" · "}
        Questions up to 800
        {" · "}
        Notes up to 2,000
      </p>

      <div className="flex flex-wrap gap-3">
        <button
          className={button}

          disabled={
            locked ||
            !text.trim() ||
            text.length > 2000
          }

          onClick={() =>
            run("save")
          }
        >
          Save note
        </button>

        <button
          className={button}

          disabled={!question}

          onClick={() =>
            run("search")
          }
        >
          {search?.cursor
            ? "Search older notes"
            : "Search notes"}
        </button>
      </div>

      {search && (
        <div className="space-y-3">
          <p>
            {search.count} entries checked
            {" · "}

            {search.cursor
              ? "Older entries available"
              : "End of history"}
          </p>

          {!search.best.length && (
            <p>
              No matching keywords so far.
            </p>
          )}

          {search.best.map(
            ({ note, excerpt }) => (
              <article
                key={note.seq}
                className={field}
              >
                <h2 className="text-cyan-200">
                  #{note.seq}

                  {" · "}
                  {note.kind}

                  {" · "}
                  {new Date(
                    note.at
                  ).toLocaleString()}
                </h2>

                <p className="whitespace-pre-wrap break-words">
                  {excerpt}
                </p>

                <button
                  className="underline"

                  disabled={locked}

                  onClick={() => {
                    edit(
                      text +
                      "\nNote #" +
                      note.seq +
                      " — " +
                      excerpt
                    );

                    setReply("");

                    setNotice(
                      "Review the draft and shorten it if necessary before sending."
                    );
                  }}
                >
                  Add excerpt to draft
                </button>
              </article>
            )
          )}
        </div>
      )}

      {!project.test && (
        <div className="space-y-3 rounded-xl border border-cyan-900 p-4">
          <button
            className="underline"

            disabled={locked}

            onClick={refresh}
          >
            Refresh rates
          </button>

          {quote?.available ? (
            <>
              <label className="block">
                <input
                  type="checkbox"

                  disabled={locked}

                  checked={accepted}

                  onChange={e =>
                    setAccepted(
                      e.target.checked
                    )
                  }
                />

                {" "}

                Send my draft, including any
                added notes, and excerpts from
                up to six recent entries to
                OpenAI. Save the exchange in
                project history. I accept up to
                {" "}
                {quote.maximum} credits
                {" (R"}
                {(quote.maximum / 100).toFixed(2)}
                {"), including "}
                {quote.markup}% markup on
                provider usage rounded up
                to cents.
              </label>

              <button
                className={button}

                disabled={
                  !question ||
                  !accepted
                }

                onClick={() =>
                  run("ask")
                }
              >
                Ask CORE
              </button>
            </>
          ) : (
            <p>
              Paid answers unavailable.
              You can still search notes.
            </p>
          )}
        </div>
      )}

      <p role="status">
        {busy
          ? "Working…"
          : notice}
      </p>

      {!search && reply && (
        <p className="whitespace-pre-wrap break-words rounded-xl bg-cyan-950 p-4">
          {reply}
        </p>
      )}

      <button
        disabled={locked}

        className="underline"

        onClick={() =>
          run("load")
        }
      >
        Refresh history
      </button>

      {!busy &&
        !rows.length &&
        !notice && (
          <p>No entries yet.</p>
        )}

      {rows.map(row => (
        <article
          key={row.seq}
          className={field}
        >
          <h2 className="text-cyan-200">
            {row.kind}

            {" · "}

            {new Date(
              row.at
            ).toLocaleString()}
          </h2>

          <p className="whitespace-pre-wrap break-words">
            {row.text}
          </p>
        </article>
      ))}

      {!!next && (
        <button
          disabled={locked}

          className="underline"

          onClick={() =>
            run("load", next)
          }
        >
          Show older entries
        </button>
      )}
    </section>
  );
}

function Projects({
  user
}: {
  user: User;
}) {
  const [projects, setProjects] =
    useState<Project[]>([]);

  const [id, setId] =
    useState("");

  const [status, setStatus] =
    useState("Loading projects…");

  useEffect(() => {
    let active = true;

    request(user, "/api/portal")
      .then(data => {
        if (!active) return;

        setProjects(data.projects);

        setStatus(
          data.projects.length
            ? ""
            : "No projects available yet."
        );
      })
      .catch(() => {
        if (active) {
          setStatus(
            "Check your sign-in and reload."
          );
        }
      });

    return () => {
      active = false;
    };
  }, [user]);

  const project =
    projects.find(
      p => p.id === id
    );

  if (status) {
    return <p>{status}</p>;
  }

  return (
    <>
      <select
        className={field + " w-full"}

        aria-label="Project"

        value={id}

        onChange={e =>
          setId(e.target.value)
        }
      >
        <option value="">
          Select a project
        </option>

        {projects.map(p => (
          <option
            key={p.id}
            value={p.id}
          >
            {p.title}

            {" · "}

            {p.test ? "Test" : "Live"}

            {" · "}

            {p.id}
          </option>
        ))}
      </select>

      {project && (
        <History
          key={id}
          user={user}
          project={project}
        />
      )}
    </>
  );
}

export default function ProjectMemory() {
  const [user, setUser] =
    useState<User | null>();

  useEffect(() => {
    const auth = clientAuth();

    if (auth) {
      return onAuthStateChanged(
        auth,
        setUser
      );
    }

    setUser(null);
  }, []);

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-16 text-white">
      <Link
        href="/customer-portal"
        className="text-cyan-200"
      >
        ← Customer portal
      </Link>

      <h1 className="text-3xl font-semibold">
        CORE project memory
      </h1>

      {user ? (
        <Projects
          key={user.uid}
          user={user}
        />
      ) : (
        <p>
          {user === undefined
            ? "Checking account…"
            : "Sign in through the customer portal."}
        </p>
      )}
    </main>
  );
}
