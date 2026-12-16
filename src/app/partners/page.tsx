import Link from "next/link";

import {
  Text
} from "../../i18n/Language";

export default function Partners() {
  return (
    <section className="mx-auto max-w-5xl space-y-8 px-6 py-14">
      <h1 className="gradient-text text-5xl font-black">
        <Text id="partners" />
      </h1>

      <p className="max-w-2xl text-xl">
        Help businesses choose StockAI-Pro
        software.

        Apply with your business details
        and tell us which customers you
        serve.
      </p>

      <div className="grid gap-5 md:grid-cols-3">
        <article className="glass-panel p-6">
          <h2 className="text-xl font-bold">
            Retailers
          </h2>

          <p>
            Register your stores and
            manage which outlets
            participate.
          </p>
        </article>

        <article className="glass-panel p-6">
          <h2 className="text-xl font-bold">
            Technology resellers
          </h2>

          <p>
            Introduce software to clients
            who need help choosing and
            setting up business tools.
          </p>
        </article>

        <article className="glass-panel p-6">
          <h2 className="text-xl font-bold">
            Consultants and distributors
          </h2>

          <p>
            Describe your customer network
            and the industries you support.
          </p>
        </article>
      </div>

      <p>
        Sign in with a verified email,
        then return here to apply.

        Approval opens outlet management.

        Licence distribution and
        commercial terms require a
        separate agreement.
      </p>

      <div className="flex flex-wrap gap-4">
        <Link
          className="rounded-xl bg-cyan-200 p-3 font-bold text-slate-950"
          href="/partner-portal"
        >
          Apply or open partner portal →
        </Link>

        <Link
          className="p-3"
          href="/get-started"
        >
          <Text id="getStarted" />
        </Link>

        <Link
          className="p-3"
          href="/signin"
        >
          <Text id="signIn" />
        </Link>
      </div>
    </section>
  );
}
