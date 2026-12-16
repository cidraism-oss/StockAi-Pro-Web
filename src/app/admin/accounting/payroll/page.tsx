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
} from "../../../../lib/clientAuth";

type Profile = Record<
  string,
  string | number
>;

type Slip = {
  profile: Profile;
  rep: string;
  month: string;
  entries: number;
  approvedAt?: number;
  estimate: number | null;
  pay: Record<string, number | null>;
};

const labels: Record<string, string> = {
  salary: "Basic salary",
  commission: "Commission",
  gross: "Gross earnings",
  paye: "PAYE",
  uif: "Employee UIF",
  net: "Net earnings",
  employerUIF: "Employer UIF",
  sdl: "Employer SDL",
  employerCost: "Employer cost"
};

const money = (n: number | null) =>
  n === null
    ? "Pending review"
    : (n / 100).toLocaleString(
        "en-ZA",
        {
          style: "currency",
          currency: "ZAR"
        }
      );

const style =
  "block rounded bg-slate-800 p-2 w-full";

const grid =
  "grid gap-4 sm:grid-cols-2";

export default function Payroll() {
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

  return user ? (
    <Desk
      key={user.uid}
      user={user}
    />
  ) : (
    <p>Sign in as owner.</p>
  );
}

function Desk({
  user
}: {
  user: User;
}) {
  const [profile, setProfile] =
    useState<Profile>();

  const [history, setHistory] =
    useState<string[]>([]);

  const [slip, show] =
    useState<Slip>();

  const [token, setToken] =
    useState("");

  const [message, tell] =
    useState("");

  const [busy, setBusy] =
    useState(false);

  const [dirty, edit] =
    useState(false);

  const [revision, bump] =
    useState(0);

  function clear() {
    setToken("");
    show(undefined);
    tell("");
  }

  async function run(
    form: HTMLFormElement,
    action: string
  ) {
    const body = new FormData(form);

    body.set("action", action);

    body.set(
      "version",
      String(profile?.version ?? 0)
    );

    body.set("token", token);

    if (
      action === "approve" &&
      !confirm(
        "Approve this record permanently? No payment will be sent."
      )
    ) {
      return;
    }

    setBusy(true);

    clear();

    try {
      const res = await fetch(
        "/api/admin/accounting/payroll",
        {
          method: "POST",
          body,
          headers: {
            Authorization:
              "Bearer " +
              await user.getIdToken()
          }
        }
      );

      const data = await res.json();

      if (!res.ok) {
        throw Error(data.error);
      }

      if (
        action === "load" ||
        action === "save"
      ) {
        setProfile(
          data.profile ?? {
            version: 0
          }
        );

        setHistory(
          data.history ?? history
        );

        bump(n => n + 1);

        edit(false);

        tell(
          action === "save"
            ? "Profile saved."
            : data.profile
              ? "Profile loaded."
              : "New profile."
        );
      }

      show(data.slip);

      setToken(data.token ?? "");

      if (action === "approve") {
        tell(
          "Approved. No payment sent."
        );
      }
    } catch (e) {
      tell(
        e instanceof Error
          ? e.message
          : "Reload before retrying"
      );
    } finally {
      setBusy(false);
    }
  }

  function field(
    name: string,
    label: string,
    type = "text"
  ) {
    return (
      <label>
        {label}

        <input
          className={style}
          name={name}
          type={type}
          defaultValue={
            profile?.[name] ?? ""
          }
        />
      </label>
    );
  }

  return (
    <main
      className="
        mx-auto
        max-w-5xl
        p-6
        text-white
        print:text-black
      "
    >
      <form
        className="print:hidden"
        onSubmit={e => {
          e.preventDefault();

          const button = (
            e.nativeEvent as SubmitEvent
          ).submitter as HTMLButtonElement | null;

          if (button) {
            void run(
              e.currentTarget,
              button.value
            );
          }
        }}
      >
        <fieldset
          disabled={busy}
          className="space-y-5"
        >
          <h1 className="text-2xl">
            Staff and payslips
          </h1>

          <div
            className={grid}
            onChange={() => {
              clear();

              setProfile(undefined);

              setHistory([]);
            }}
          >
            {field(
              "rep",
              "Commission ledger rep ID"
            )}

            {field(
              "month",
              "Pay month",
              "month"
            )}
          </div>

          <button value="load">
            Load profile and selected month
          </button>

          {profile && (
            <section
              key={revision}
              className="space-y-4"
            >
              <p>
                Recent approvals ·{" "}
                {history.join(", ") ||
                  "None loaded"}
              </p>

              <div
                className={grid}
                onChange={() => {
                  clear();
                  edit(true);
                }}
              >
                {field(
                  "name",
                  "Full name"
                )}

                {field(
                  "job",
                  "Occupation"
                )}

                {field(
                  "employer",
                  "Employer legal name"
                )}

                {field(
                  "address",
                  "Employer address"
                )}

                {field(
                  "bank4",
                  "Bank account last four digits only"
                )}

                {field(
                  "tax4",
                  "Tax number last four digits only"
                )}

                {field(
                  "salary",
                  "Monthly basic in rand, otherwise 0"
                )}

                <label>
                  Classification

                  <select
                    className={style}
                    name="type"
                    defaultValue={
                      profile.type ?? ""
                    }
                  >
                    <option value="">
                      Choose
                    </option>

                    <option value="salary">
                      Salary with optional commission
                    </option>

                    <option value="commission">
                      Commission-only employee
                    </option>

                    <option value="contractor">
                      Contractor · profile only
                    </option>
                  </select>
                </label>
              </div>

              <button value="save">
                Save profile version
              </button>

              {!!profile.version &&
                !dirty &&
                profile.type !== "contractor" &&
                !slip?.approvedAt && (
                  <>
                    <p>
                      Full months from March 2026
                      through February 2027.
                      Enter verified amounts in rand.
                    </p>

                    <div
                      className={grid}
                      onChange={clear}
                    >
                      {field(
                        "uif",
                        "UIF-liable earnings"
                      )}

                      {field(
                        "sdl",
                        "SDL-liable earnings"
                      )}

                      <label>
                        Age at tax year end

                        <select
                          className={style}
                          name="age"
                        >
                          <option value="">
                            Choose
                          </option>

                          <option value="1">
                            Under 65
                          </option>

                          <option value="2">
                            65–74
                          </option>

                          <option value="3">
                            75+
                          </option>
                        </select>
                      </label>

                      <label>
                        PAYE basis

                        <select
                          className={style}
                          name="basis"
                        >
                          <option value="tables">
                            Tax tables
                          </option>

                          <option value="directive">
                            Reviewed directive
                          </option>
                        </select>
                      </label>

                      {field(
                        "paye",
                        "Verified PAYE · blank for preview"
                      )}

                      {field(
                        "reference",
                        "Payroll review or directive reference"
                      )}
                    </div>

                    <button value="preview">
                      Preview ledger and deductions
                    </button>

                    {token &&
                      slip?.pay.paye != null && (
                        <div>
                          <label>
                            <input
                              type="checkbox"
                              name="checked"
                              value="yes"
                            />

                            {" "}I verified earnings,
                            prior payments, deductions
                            and tax treatment.
                          </label>

                          <button
                            className="
                              block
                              text-cyan-200
                            "
                            value="approve"
                          >
                            Approve completed month
                          </button>
                        </div>
                      )}
                  </>
                )}
            </section>
          )}
        </fieldset>

        <p role="status">
          {busy ? "Working…" : message}
        </p>
      </form>

      {slip && (
        <article
          className="
            mt-6
            space-y-2
            rounded-xl
            border
            p-5
          "
        >
          <h2>
            {slip.approvedAt
              ? "Approved payroll record"
              : "Draft"}
            {" · "}
            {slip.month}
          </h2>

          <p>
            {slip.profile.employer}
            {" · "}
            {slip.profile.address}
          </p>

          <p>
            {slip.profile.name}
            {" · "}
            {slip.profile.job}
            {" · "}
            {slip.rep}
          </p>

          <p>
            {slip.entries} commission entries
            {" · "}
            No payment confirmation
          </p>

          {!slip.approvedAt &&
            slip.estimate !== null && (
              <p>
                Indicative PAYE only
                {" · "}
                {money(slip.estimate)}
              </p>
            )}

          {Object.entries(labels).map(
            ([k, v]) => (
              <div
                key={k}
                className="
                  flex
                  justify-between
                  border-b
                "
              >
                <span>{v}</span>

                <span>
                  {money(slip.pay[k])}
                </span>
              </div>
            )
          )}

          <button
            className="print:hidden"
            onClick={() => window.print()}
          >
            Print record
          </button>
        </article>
      )}
    </main>
  );
}
