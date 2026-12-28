"use client";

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

/* ==========================================
   STOCKAI CORE
   WEBSITE BRIEF AND PREVIEW INTERFACE
   ========================================== */

type Line = {
  label: string;
  price: number;
};

type Estimate = {
  id: string;
  version: number;
  status: string;
  engine?: string;
  key?: string;
  summary?: string;
  maxPages?: number;
  packageText?: string;
  lines?: Line[];
  price?: number;
  monthly?: number;
};

type Rights = {
  kind: string;
  share: boolean;
  detail: string;
  reason: string;
  fee: number;
};

type Amounts = {
  version: number;
  price: number;
  monthly: number;
  rights?: Rights;
};

type Review = Partial<Amounts> & {
  engine?: string;
  finance?: string[];
  declare?: boolean;
  state?: string;
  reason?: string;
  digest?: string;

  receipt?: Amounts & {
    project: string;
    status: string;
    acceptedAt: number;
  };

  scope?: string;
  mode?: string;
  pages?: number;
  domain?: string;
  websiteTerms?: string;
  lines?: Line[];
  adjustment?: number;
};

/* ==========================================
   PRICING AND INTERFACE SETTINGS
   ========================================== */

const zar = (n: number) =>
  (n / 100).toLocaleString(
    "en-ZA",
    {
      style: "currency",
      currency: "ZAR"
    }
  );

const field =
  "block w-full rounded bg-slate-800 p-3";

const button =
  "rounded bg-cyan-300 px-4 py-2 text-black disabled:opacity-50";

/* ==========================================
   AUTHENTICATED CUSTOMER API
   ========================================== */

async function call(
  user: User,
  path: string,
  body?: object
) {
  const res = await fetch(
    "/api/portal/" + path,
    {
      method: body ? "POST" : "GET",

      cache: "no-store",

      headers: {
        Authorization:
          "Bearer " +
          (await user.getIdToken()),

        "Content-Type":
          "application/json"
      },

      body: body
        ? JSON.stringify(body)
        : undefined
    }
  );

  const data = await res.json();

  if (
    clientAuth()?.currentUser?.uid !== user.uid
  ) {
    throw Error("Sign in again.");
  }

  if (!res.ok) {
    throw Error(
      data.message ||
      data.error ||
      "Refresh the review."
    );
  }

  return data;
}

/* ==========================================
   CUSTOMER OWNERSHIP TERMS
   ========================================== */

function Terms({
  rights
}: {
  rights?: Rights;
}) {
  if (!rights) return null;

  return (
    <div className="space-y-2 rounded bg-slate-950 p-3 break-words">
      <p>
        IP classification · {rights.kind}
      </p>

      <p>
        Shared technical statistics ·{" "}
        {rights.share ? "Allowed" : "Excluded"}
      </p>

      {rights.detail && (
        <p>
          Requested scope · {rights.detail}
        </p>
      )}

      {rights.reason && (
        <p>
          Owner response · {rights.reason}
        </p>
      )}

      <p>
        Once-off rights fee · {zar(rights.fee)}
      </p>
    </div>
  );
}

/* ==========================================
   CUSTOMER PREVIEW STATUS MESSAGES
   ========================================== */

const labels: Record<string, string> = {
  new:
    "Review your scope above. Creating a preview does not take payment.",

  reserved:
    "Your request was saved. Resume it to start generation.",

  queued:
    "Your website is in the build queue.",

  running:
    "Building and testing your website.",

  retrying:
    "The engine has scheduled another attempt.",

  preparing:
    "Build complete. Preparing your private preview.",

  ready:
    "Your website preview is ready.",

  expired:
    "Your viewing session ended. Reopen it while your preview is valid.",

  ended:
    "Your preview period has ended. Contact support for assistance.",

  review:
    "This preview needs attention. Contact support with your brief reference.",

  retry:
    "Please wait five seconds before requesting another link."
};

/* ==========================================
   WEBSITE PREVIEW DASHBOARD
   ========================================== */

function Preview({
  user,
  id,
  version,
  digest
}: {
  user: User;
  id: string;
  version: number;
  digest: string;
}) {
  const [state, show] = useState("checking");

  const [progress, update] = useState(0);

  const [error, warn] = useState("");

  const [cycle, refresh] = useState(0);

  const [busy, lock] = useState(false);

  const [link, prepare] = useState<{
    url: string;
    ticket: string;
    until: number;
  }>();

  /* ========================================
     AUTOMATIC ENGINE STATUS MONITORING
     ======================================== */

  useEffect(() => {
    let stopped = false;

    let timer: ReturnType<typeof setTimeout>;

    async function poll() {
      try {
        const result = await call(
          user,
          "website-preview-status?id=" +
            encodeURIComponent(id)
        );

        if (stopped) return;

        show(result.state);

        update(result.progress);

        if (
          [
            "queued",
            "running",
            "retrying",
            "preparing"
          ].includes(result.state)
        ) {
          timer = setTimeout(
            poll,
            8000
          );
        }
      } catch {
        if (!stopped) {
          warn(
            "Unable to check your preview. Refresh the status or review your quote."
          );
        }
      }
    }

    void poll();

    return () => {
      stopped = true;

      clearTimeout(timer);
    };
  }, [
    user,
    id,
    cycle
  ]);

  /* ========================================
     REMOVE EXPIRED PREVIEW TICKETS
     ======================================== */

  useEffect(() => {
    if (!link) return;

    const timer = setTimeout(
      () => prepare(undefined),
      Math.max(
        0,
        link.until - Date.now()
      )
    );

    return () => clearTimeout(timer);
  }, [link]);

  /* ========================================
     MANUAL STATUS REFRESH
     ======================================== */

  function reload() {
    prepare(undefined);

    warn("");

    show("checking");

    refresh((n) => n + 1);
  }

  const start =
    state === "new" ||
    state === "reserved";

  /* ========================================
     CREATE OR OPEN CUSTOMER PREVIEW
     ======================================== */

  async function request() {
    if (busy) return;

    lock(true);

    warn("");

    try {
      if (start) {
        await call(
          user,
          "website-preview-request",
          {
            id,
            version,
            digest,
            confirm: true
          }
        );

        reload();

        return;
      }

      const at = Date.now();

      const data = await call(
        user,
        "website-preview",
        {
          job: id,
          action: "open"
        }
      );

      if (data.state === "retry") {
        return warn(labels.retry);
      }

      if (data.state !== "ready") {
        return reload();
      }

      /* Verify secure preview address */

      const url = new URL(data.url);

      if (
        url.protocol !== "https:" ||

        url.pathname !== "/_open" ||

        url.username ||

        url.password ||

        url.search ||

        url.hash ||

        url.port ||

        !/^[a-f0-9]{40}\./.test(
          url.hostname
        ) ||

        !/^[a-f0-9]{64}$/.test(
          data.ticket
        ) ||

        !Number.isSafeInteger(
          data.expires
        )
      ) {
        throw Error(
          "Invalid preview link."
        );
      }

      const until = Math.min(
        at + 55000,
        data.expires
      );

      if (until <= Date.now()) {
        return reload();
      }

      prepare({
        url: url.href,
        ticket: data.ticket,
        until
      });
    } catch (e) {
      warn(
        e instanceof Error
          ? e.message
          : "Refresh your preview status."
      );
    } finally {
      lock(false);
    }
  }

  /* ========================================
     CUSTOMER PREVIEW INTERFACE
     ======================================== */

  return (
    <section className="space-y-4 rounded-xl border border-cyan-800 bg-slate-950/90 p-5">
      <h3 className="text-xl font-semibold text-cyan-200">
        Private website preview
      </h3>

      <p role="status">
        {error ||
          (
            busy
              ? "Processing your request…"
              : labels[state] ||
                "Checking preview…"
          )}
      </p>

      {[
        "queued",
        "running",
        "retrying",
        "preparing",
        "ready"
      ].includes(state) && (
        <label className="block">
          Website generation · {progress}%

          <progress
            className="mt-2 block w-full accent-cyan-300"
            value={progress}
            max={100}
          />
        </label>
      )}

      {start && (
        <p>
          Preview access lasts up to 24 hours
          from reservation. Each viewing session
          lasts up to 30 minutes.
        </p>
      )}

      {link ? (
        <form
          method="post"
          action={link.url}
          target="_blank"
          rel="noopener noreferrer"
          onSubmit={(e) => {
            if (
              Date.now() >= link.until ||
              clientAuth()?.currentUser?.uid !==
                user.uid
            ) {
              e.preventDefault();
            }

            setTimeout(
              () => prepare(undefined),
              0
            );
          }}
        >
          <input
            type="hidden"
            name="ticket"
            value={link.ticket}
          />

          <button className={button}>
            Open website preview in a new tab
          </button>
        </form>
      ) : (
        (
          start ||
          state === "ready" ||
          state === "expired"
        ) && (
          <button
            type="button"
            className={button}
            disabled={busy}
            onClick={request}
          >
            {state === "new"
              ? "Create my preview"
              : state === "reserved"
                ? "Resume my request"
                : state === "expired"
                  ? "Reopen preview"
                  : "Prepare secure link"}
          </button>
        )
      )}

      <button
        type="button"
        className="block text-cyan-200 underline"
        disabled={busy}
        onClick={reload}
      >
        Refresh preview status
      </button>

      {state === "review" && (
        <p className="break-all">
          Brief reference · {id}
        </p>
      )}
    </section>
  );
}

/* ==========================================
   QUOTATION AND OWNERSHIP REVIEW
   ========================================== */

function Acceptance({
  user,
  id
}: {
  user: User;
  id: string;
}) {
  const [data, set] = useState<Review>();

  const [kind, choose] = useState("");

  const [checked, check] = useState(false);

  const [busy, lock] = useState(false);

  const [error, say] = useState("");

  async function review(body?: object) {
    if (busy) return;

    lock(true);

    say("");

    check(false);

    try {
      const result = await call(
        user,

        "accept" +
          (body ? "" : "?id=" + id),

        body
          ? {
              ...body,
              id,
              confirm: true
            }
          : undefined
      );

      set(
        result.state === "cleared"
          ? await call(
              user,
              "accept?id=" + id
            )
          : result
      );
    } catch (e) {
      set(undefined);

      say(
        e instanceof Error
          ? e.message
          : "Reload the agreement."
      );
    } finally {
      lock(false);
    }
  }

  const receipt = data?.receipt;

  /* ========================================
     EXISTING AGREEMENT RECEIPT
     ======================================== */

  if (receipt) {
    return (
      <div className="space-y-2 break-words">
        <h3>{receipt.status}</h3>

        <p>
          Project reference · {receipt.project}
        </p>

        <p>
          {new Date(
            receipt.acceptedAt
          ).toLocaleString()}

          {" · "}

          {zar(receipt.price)} once

          {" · "}

          {zar(receipt.monthly)} monthly
        </p>

        <Terms rights={receipt.rights} />

        <p>
          No payment has been collected
          through this form.
        </p>
      </div>
    );
  }

  return (
    <fieldset
      disabled={busy}
      className="space-y-4 border-t border-cyan-900 pt-4"
    >
      <button
        className="text-cyan-200 underline"
        onClick={() => review()}
      >
        Review IP requirements, final quote or receipt
      </button>

      {/* Customer ownership declaration */}

      {data?.declare && (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();

            const form = new FormData(
              e.currentTarget
            );

            void review({
              action: "declare",
              version: data.version,
              kind,
              share: form.has("share"),
              detail: form.get("detail") ?? ""
            });
          }}
        >
          <h3>
            Confidentiality and ownership
            {" · "}
            Brief v{data.version}
          </h3>

          <p>
            Choose carefully. This declaration
            is fixed for this brief version.
            A change requires a new version.
            Do not include secrets or source code.
          </p>

          <select
            className={field}
            required
            aria-label="Rights classification"
            value={kind}
            onChange={(e) =>
              choose(e.target.value)
            }
          >
            <option value="">
              Select a classification
            </option>

            <option value="standard">
              Standard · no special ownership request
            </option>

            <option value="restricted">
              Restricted · confidential processes
            </option>

            <option value="exclusive">
              Exclusive · request exclusive rights
            </option>
          </select>

          {kind === "standard" ? (
            <label className="block">
              <input
                type="checkbox"
                name="share"
              />{" "}

              Allow aggregate technical check and
              repair statistics to improve similar
              builds. Optional. This does not share
              my code or notes.
            </label>
          ) : (
            kind && (
              <>
                <p>
                  Owner review is required.
                  Shared learning is excluded.
                  Approval covers pricing and
                  scope only. Confirm any separate
                  ownership terms before accepting.
                </p>

                <textarea
                  className={field}
                  name="detail"
                  required
                  maxLength={800}
                  placeholder="Which parts require protection or exclusivity?"
                />
              </>
            )
          )}

          <p>
            AI providers may process the brief
            during development. Keep confidential
            material out of the brief until the
            processing terms are settled.
          </p>

          <label className="block">
            <input
              type="checkbox"
              required
              key={kind}
            />{" "}

            I confirm this declaration.
          </label>

          <button className={button}>
            Save declaration
          </button>
        </form>
      )}

      {data?.state === "pending" && (
        <p>
          Waiting for owner review.
          Check again using the review button.
        </p>
      )}

      {data?.state === "rejected" && (
        <p className="break-words">
          Declined · {data.reason} Submit a
          revised brief to change the request.
        </p>
      )}

      {/* Final quotation */}

      {data?.digest &&
        data.price !== undefined &&
        data.monthly !== undefined && (
          <>
            <h3>
              Confirm brief v{data.version}
            </h3>

            <details>
              <summary>
                Read confirmed scope
              </summary>

              <p className="whitespace-pre-wrap break-words">
                {data.scope}
              </p>
            </details>

            {!!data.pages && (
              <p>
                {data.pages} pages
                {" · "}
                {data.domain}
                {" · "}
                {data.websiteTerms}
              </p>
            )}

            {data.lines?.map((l, i) => (
              <p key={i}>
                {l.label}
                {" · "}
                {zar(l.price)}
              </p>
            ))}

            {!!data.adjustment && (
              <p>
                Build adjustment ·{" "}
                {zar(data.adjustment)}
              </p>
            )}

            <Terms rights={data.rights} />

            <strong>
              {zar(data.price)} once
              {" · "}
              {zar(data.monthly)} monthly
            </strong>

            {/* Live website preview workflow */}

            {data.mode === "live" &&
            data.engine === "website" ? (
              data.version &&
              Array.isArray(data.finance) &&
              !data.finance.length ? (
                <Preview
                  key={data.digest}
                  user={user}
                  id={id}
                  version={data.version}
                  digest={data.digest}
                />
              ) : (
                <p>
                  This quote needs review.
                  Finance modules are unavailable
                  in unpaid previews.
                </p>
              )
            ) : (
              <>
                <p>
                  {data.mode === "test"
                    ? "Test only. Confirming queues a demo without payment."
                    : "Acceptance records your agreement. Development waits for verified payment. No payment is taken here."}
                </p>

                <label className="block">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      check(e.target.checked)
                    }
                  />{" "}

                  I accept the scope, declaration
                  and displayed charges.
                </label>

                <button
                  disabled={!checked}
                  className={button}
                  onClick={() =>
                    review({
                      action: "accept",
                      digest: data.digest
                    })
                  }
                >
                  {data.mode === "test"
                    ? "Queue test demo"
                    : "Accept quotation"}
                </button>
              </>
            )}
          </>
        )}

      <p role="status">
        {busy ? "Checking agreement…" : error}
      </p>
    </fieldset>
  );
}

/* ==========================================
   CUSTOMER QUOTATION AND PACKAGE PRICING
   ========================================== */

function Pricing({
  user
}: {
  user: User;
}) {
  const [data, set] = useState<Estimate>();

  const [busy, lock] = useState(false);

  const [error, say] = useState("");

  const [pages, count] = useState("");

  const [domain, select] = useState("");

  const [confirmed, agree] = useState(false);

  const website = data?.engine === "website";

  async function load(standard?: boolean) {
    if (busy) return;

    lock(true);

    say("");

    set(undefined);

    try {
      set(
        await call(
          user,
          "estimate",
          standard === undefined
            ? undefined
            : {
                id: data?.id,
                key: data?.key,
                confirm: true,
                standard,
                pages: Number(pages),
                domain
              }
        )
      );

      count("");

      select("");

      agree(false);
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Refresh pricing."
      );
    } finally {
      lock(false);
    }
  }

  const adjustment =
    (data?.price ?? 0) -
    (data?.lines ?? []).reduce(
      (n, l) => n + l.price,
      0
    );

  return (
    <section className="mx-auto max-w-3xl space-y-4 px-6 pb-10 text-white">
      <h2 className="text-2xl font-semibold">
        Project pricing and rights
      </h2>

      <p>
        Refresh after saving your brief.
        Requesting a quote starts no build
        or payment. Declare any confidential
        or exclusive requirements before accepting.
      </p>

      <button
        disabled={busy}
        className="text-cyan-200 underline"
        onClick={() => load()}
      >
        Check latest version and pricing
      </button>

      <p role="status">
        {busy ? "Checking…" : error}
      </p>

      {data && (
        <fieldset
          disabled={busy}
          className="space-y-4 rounded-xl bg-slate-900 p-5"
        >
          <h3>
            Brief version {data.version}
          </h3>

          {data.status === "new" && (
            <>
              {data.summary && (
                <form
                  className="space-y-4"
                  onSubmit={(e) => {
                    e.preventDefault();

                    if (confirmed) {
                      void load(true);
                    }
                  }}
                >
                  <p className="text-cyan-200">
                    Standard package
                    {" · "}
                    {data.summary}
                  </p>

                  {website && (
                    <>
                      <label className="block">
                        Total pages, including
                        the homepage

                        <input
                          type="number"
                          min={1}
                          max={data.maxPages}
                          required
                          value={pages}
                          className={field}
                          onChange={(e) => {
                            count(e.target.value);
                            agree(false);
                          }}
                        />
                      </label>

                      <select
                        required
                        aria-label="Domain"
                        value={domain}
                        className={field}
                        onChange={(e) => {
                          select(e.target.value);
                          agree(false);
                        }}
                      >
                        <option value="">
                          Choose a domain option
                        </option>

                        <option value="existing">
                          Use my existing domain
                        </option>

                        <option value="subdomain">
                          StockAI-Pro subdomain
                        </option>
                      </select>
                    </>
                  )}

                  <label className="block">
                    <input
                      type="checkbox"
                      required
                      checked={confirmed}
                      onChange={(e) =>
                        agree(e.target.checked)
                      }
                    />{" "}

                    This package covers my
                    feature requirements.
                    I need no additional features
                    or integrations.
                  </label>

                  <button
                    disabled={!confirmed}
                    className={button}
                  >
                    Request standard pricing
                  </button>
                </form>
              )}

              <p>
                For additional requirements or
                uncertain costs, request an
                individual assessment.
              </p>

              <button
                className="text-cyan-200 underline"
                onClick={() => load(false)}
              >
                Request individual assessment
              </button>
            </>
          )}

          {data.status === "checking" && (
            <p>
              Awaiting pricing review.
              Check again above.
            </p>
          )}

          {data.status === "pending" && (
            <p>Awaiting owner approval.</p>
          )}

          {data.status === "rejected" && (
            <p>
              Quote declined.
              Contact support to discuss changes.
            </p>
          )}

          {data.lines &&
            data.price !== undefined &&
            data.monthly !== undefined && (
              <>
                <p>{data.packageText}</p>

                <p>Once-off items</p>

                {data.lines.map((l, i) => (
                  <p key={i}>
                    {l.label}
                    {" · "}
                    {zar(l.price)}
                  </p>
                ))}

                {!!adjustment && (
                  <p>
                    Adjustments including approved
                    rights fees
                    {" · "}
                    {zar(adjustment)}
                  </p>
                )}

                <p>
                  Quote at last refresh
                  {" · "}
                  {zar(data.price)} once
                  {" · "}
                  {zar(data.monthly)} monthly
                </p>

                {website && (
                  <p>
                    Four initial revisions included.
                    Post-launch changes cost{" "}
                    {zar(2500)} per page.
                  </p>
                )}

                <Acceptance
                  key={data.id}
                  user={user}
                  id={data.id}
                />
              </>
            )}

          <p>
            New domain registration is unavailable.
          </p>
        </fieldset>
      )}
    </section>
  );
}

/* ==========================================
   MAIN CUSTOMER BRIEF TEMPLATE
   ========================================== */

export default function BriefTemplate({
  children
}: {
  children: React.ReactNode;
}) {
  const [user, set] = useState<User | null>(
    null
  );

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
    <>
      {children}

      {user && (
        <Pricing
          key={user.uid}
          user={user}
        />
      )}
    </>
  );
}
