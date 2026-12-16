"use client";

import CoreVoice from "@/components/CoreVoice";

import Link from "next/link";

import {
  useEffect,
  useState
} from "react";

import {
  onAuthStateChanged,
  type User
} from "firebase/auth";

import {
  clientAuth
} from "@/lib/clientAuth";

type Project = {
  id: string;
  title: string;
  test: boolean;
};

type Row = {
  seq: number;
  at: number;
  kind: string;
  text: string;
};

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
    throw new Error(
      data.error ||
      "Unable to load your account."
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
  const [
    listening,
    setListening
  ] = useState(false);

  const [rows, setRows] =
    useState<Row[]>([]);

  const [next, setNext] =
    useState(0);

  const [kind, setKind] =
    useState("Message");

  const [text, setText] =
    useState("");

  const [key, setKey] =
    useState("");

  const [busy, setBusy] =
    useState(true);

  const [notice, setNotice] =
    useState("");

  const url =
    "/api/portal/memory?" +
    new URLSearchParams({
      project: project.id,

      mode:
        project.test
          ? "test"
          : "live"
    });

  async function load(
    before = 0,
    save = false
  ) {
    setBusy(true);

    setNotice("");

    let saved = false;

    try {
      if (save) {
        const id =
          key || crypto.randomUUID();

        setKey(id);

        await request(
          user,
          url,
          {
            key: id,
            kind,
            text
          }
        );

        saved = true;

        setText("");

        setKey("");
      }

      const page = await request(
        user,
        url + "&before=" + before
      );

      setRows(old =>
        before
          ? [
              ...old,
              ...page.rows
            ]
          : page.rows
      );

      setNext(page.next);

      if (saved) {
        setNotice(
          "Saved to project history."
        );
      }
    } catch (e) {
      setNotice(
        saved
          ? "Saved. Refresh to see the latest history."
          : e instanceof Error
            ? e.message
            : "Please retry."
      );
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <section className="space-y-4">
      <p>
        Notes stay in this project’s
        history. They do not change an
        approved quote or trigger a build.
        Leave out passwords, keys and
        private financial details.
      </p>

      <form
        className="space-y-3"
        onSubmit={e => {
          e.preventDefault();

          if (
            !busy &&
            !listening &&
            text.trim() &&
            text.length <= 2000
          ) {
            void load(0, true);
          }
        }}
      >
        <select
          aria-label="Category"
          className="rounded bg-slate-900 p-3"
          disabled={
            busy || listening
          }
          value={kind}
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
              rows.find(
                r => r.kind === "CORE"
              )?.text
            }
            listening={listening}
            setListening={setListening}
            append={words => {
              setText(old =>
                old
                  ? old + " " + words
                  : words
              );

              setKey("");
            }}
          />
        )}

        <textarea
          aria-label="Project note"
          disabled={
            busy || listening
          }
          value={text}
          className="block w-full rounded border border-cyan-900 bg-slate-950 p-4"
          rows={4}
          placeholder="What should CORE remember?"
          onChange={e => {
            setText(e.target.value);

            setKey("");
          }}
        />

        <p>
          {text.length}/2000
          {" "}
          {text.length > 2000 &&
            "Shorten the draft to save."}
        </p>

        <button
          className="rounded bg-cyan-300 px-5 py-2 text-black disabled:opacity-50"
          disabled={
            busy ||
            listening ||
            !text.trim() ||
            text.length > 2000
          }
        >
          Save note
        </button>

        <button
          type="button"
          className="ml-5 underline"
          disabled={
            busy || listening
          }
          onClick={() =>
            void load()
          }
        >
          Refresh history
        </button>
      </form>

      <p role="status">
        {busy
          ? "Working…"
          : notice}
      </p>

      {!busy &&
        !notice &&
        !rows.length && (
          <p>
            No entries yet.
          </p>
        )}

      {rows.map(row => (
        <article
          key={row.seq}
          className="rounded-xl bg-slate-900/80 p-4"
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
          disabled={
            busy || listening
          }
          onClick={() =>
            void load(next)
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

    request(
      user,
      "/api/portal"
    )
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
            "Could not load projects. Check your sign-in and reload."
          );
        }
      });

    return () => {
      active = false;
    };
  }, [user]);

  const project = projects.find(
    p => p.id === id
  );

  if (status) {
    return <p>{status}</p>;
  }

  return (
    <>
      <select
        aria-label="Project"
        className="w-full rounded bg-slate-900 p-3"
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
          project={project}
          user={user}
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
