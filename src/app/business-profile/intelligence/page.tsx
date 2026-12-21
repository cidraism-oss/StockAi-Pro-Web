"use client";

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
  job: string;

  title: string;

  test: boolean;
};

type Report = {
  job: string;

  mode: "test" | "live";

  assistant: boolean;

  at: number;

  total: number;

  quotes: number;

  callbacks: number;

  general: number;

  fresh: number;

  working: number;

  quoted: number;

  closed: number;

  ratings: number;

  helpful: number;

  pending: number;

  incorrect: number;

  unanswered: number;

  enabled: number;

  helpfulRate: number | null;
};

const button =
  "rounded-lg border border-cyan-400 px-4 py-2 text-cyan-100 disabled:opacity-50";

function Metrics({
  values
}: {
  values: Record<
    string,
    number | string
  >;
}) {
  return (
    <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {Object.entries(values).map(
        ([name, value]) => (
          <div
            key={name}
            className="glass-panel p-4"
          >
            <dt className="text-sm text-slate-300">
              {name}
            </dt>

            <dd className="mt-2 text-xl font-semibold text-cyan-200">
              {value}
            </dd>
          </div>
        )
      )}
    </dl>
  );
}

function Dashboard({
  user
}: {
  user: User;
}) {
  const [projects, list] =
    useState<Project[]>([]);

  const [next, cursor] =
    useState("");

  const [job, select] =
    useState("");

  const [report, show] =
    useState<Report | null>(null);

  const [busy, lock] =
    useState(false);

  const [notice, say] =
    useState("");

  async function load(
    action: "projects" | "report",
    after = ""
  ) {
    if (
      busy ||

      (
        action === "report" &&
        !job
      )
    ) {
      return;
    }

    lock(true);

    say("");

    show(null);

    try {
      const url =
        action === "projects"

          ? "/api/portal/website-projects?after=" +
            encodeURIComponent(after)

          : "/api/portal/business-intelligence?job=" +
            encodeURIComponent(job);

      const res = await fetch(
        url,

        {
          cache: "no-store",

          headers: {
            Authorization:
              "Bearer " +
              await user.getIdToken()
          }
        }
      );

      if (res.status === 403) {
        return say(
          "Access unavailable. Check your customer account."
        );
      }

      if (!res.ok) {
        throw Error();
      }

      const data =
        await res.json();

      if (action === "projects") {
        list(data.projects);

        cursor(data.next);

        select(
          data.projects[0]?.job ?? ""
        );

        if (!data.projects.length) {
          say(
            "No eligible Websites on this page."
          );
        }
      } else {
        if (data.job !== job) {
          throw Error();
        }

        show(data);
      }
    } catch {
      say(
        "Unable to load the report. Check your connection and try again."
      );
    } finally {
      lock(false);
    }
  }

  const r = report;

  return (
    <div className="space-y-6">
      <fieldset
        disabled={busy}
        className="flex min-w-0 flex-wrap gap-3"
      >
        <button
          className={button}
          onClick={() =>
            load("projects")
          }
        >
          Load Websites
        </button>

        {next && (
          <button
            className={button}
            onClick={() =>
              load("projects", next)
            }
          >
            Next Websites
          </button>
        )}

        {job && (
          <>
            <select
              className="w-full rounded-lg bg-slate-900 p-3"
              aria-label="Website"
              value={job}
              onChange={e => {
                select(e.target.value);

                show(null);

                say("");
              }}
            >
              {projects.map(p => (
                <option
                  value={p.job}
                  key={p.job}
                >
                  {p.title} ·{" "}

                  {p.test
                    ? "Test"
                    : "Live account"}{" "}

                  · {p.job}
                </option>
              ))}
            </select>

            <button
              className={button}
              onClick={() =>
                load("report")
              }
            >
              Refresh report
            </button>
          </>
        )}
      </fieldset>

      <p
        role="status"
        className="text-cyan-200"
      >
        {busy
          ? "Loading…"
          : notice}
      </p>

      {r && (
        <>
          <p>
            {r.mode === "test"
              ? "Test"
              : "Live account"}

            {" "}· Preview assistant{" "}

            {r.assistant
              ? "enabled"
              : "disabled"}

            {" "}· Updated{" "}

            {new Date(
              r.at
            ).toLocaleString(
              "en-ZA",

              {
                timeZone:
                  "Africa/Johannesburg"
              }
            )}

            {" "}SAST
          </p>

          <h2 className="text-xl">
            Enquiry types
          </h2>

          <Metrics
            values={{
              Total:
                r.total,

              "Quote requests":
                r.quotes,

              Callbacks:
                r.callbacks,

              "General enquiries":
                r.general
            }}
          />

          <h2 className="text-xl">
            Enquiry status
          </h2>

          <Metrics
            values={{
              New:
                r.fresh,

              "In progress":
                r.working,

              Quoted:
                r.quoted,

              Closed:
                r.closed
            }}
          />

          <p>
            Quoted and closed are manually
            assigned statuses. They do not
            confirm a sale.
          </p>

          <Link
            className="inline-block text-cyan-200 underline"
            href="/business-profile/enquiries"
          >
            Open enquiry inbox and permissions
          </Link>

          <h2 className="text-xl">
            Assistant feedback
          </h2>

          <Metrics
            values={{
              Ratings:
                r.ratings,

              Helpful:
                r.helpful,

              "Helpful share":
                r.helpfulRate === null
                  ? "No ratings yet"
                  : r.helpfulRate + "%",

              "Pending review":
                r.pending,

              "Reported incorrect":
                r.incorrect,

              "Reported unanswered":
                r.unanswered,

              "Corrections enabled":
                r.enabled
            }}
          />

          <p>
            Helpful share uses submitted
            ratings only. Pending reviews
            may include any rating.
          </p>

          <Link
            className="inline-block text-cyan-200 underline"
            href="/business-profile/learning"
          >
            Review feedback and corrections
          </Link>
        </>
      )}
    </div>
  );
}

export default function Page() {
  const [user, set] =
    useState<User | null>();

  const [error, fail] =
    useState("");

  useEffect(() => {
    const auth = clientAuth();

    if (!auth) {
      fail(
        "Sign-in is not configured."
      );

      return;
    }

    return onAuthStateChanged(
      auth,

      set,

      () =>
        fail(
          "Unable to verify sign-in."
        )
    );
  }, []);

  return (
    <main className="mx-auto max-w-5xl space-y-5 p-6 text-white">
      <h1 className="text-3xl">
        Business Intelligence Centre
      </h1>

      <p>
        All saved preview records for one
        Website, including older pages.
        Live accounts also show preview
        activity only.
      </p>

      {error || (
        user === undefined
          ? "Checking sign-in…"

          : user
            ? (
              <Dashboard
                key={user.uid}
                user={user}
              />
            )

            : (
              <Link href="/signin">
                Sign in
              </Link>
            )
      )}
    </main>
  );
}
