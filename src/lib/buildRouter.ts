/* ==========================================
   STOCKAI-PRO
   STOCKAI-CORE DEVELOPMENT ROUTER

   Automatic development operating modes.

   Server-side only. Each callback is scoped
   to one authorised development task.
   ========================================== */

export type Attempt<T> =
  | {
      kind: "candidate";
      value: T;
    }
  | {
      kind: "miss";
    }
  | {
      kind: "stop";
      reason: string;
    };

/* ==========================================
   DEVELOPMENT OPERATING MODES
   ========================================== */

type Stage =
  | "reuse"
  | "assemble"
  | "repair"
  | "local"
  | "external";

/* ==========================================
   VALIDATION DECISIONS
   ========================================== */

type Decision =
  | "pass"
  | "retry"
  | "stop";

/* ==========================================
   DEVELOPMENT TASK HANDLERS
   ========================================== */

export type BuildSteps<T> = {
  authorise: () => Promise<boolean>;

  reuse: () => Promise<Attempt<T>>;

  assemble: () => Promise<Attempt<T>>;

  repair: (
    candidate: T
  ) => Promise<Attempt<T>>;

  local?: () => Promise<Attempt<T>>;

  validate: (
    candidate: T,
    stage: Stage
  ) => Promise<Decision>;

  // Supply only when enabled.
  // The provider adapter must account for
  // expenditure and deduplicate paid requests
  // by development job and task.

  external?: () => Promise<Attempt<T>>;
};

/* ==========================================
   AUTOMATIC DEVELOPMENT ROUTER
   ========================================== */

export async function routeBuild<T>(
  steps: BuildSteps<T>
) {
  const tried: Stage[] = [];

  /* ========================================
     HOLD DEVELOPMENT FOR REVIEW
     ======================================== */

  const hold = (
    reason: string
  ) =>
    ({
      status: "held",

      reason,

      tried
    } as const);

  let prior:
    | {
        value: T;
      }
    | undefined;

  /* ========================================
     AUTOMATIC OPERATING MODE SELECTION
     ======================================== */

  for (const stage of [
    "reuse",
    "assemble",
    "repair",
    "local",
    "external"
  ] as const) {
    /* ======================================
       SKIP REPAIR WITHOUT A CANDIDATE
       ====================================== */

    if (
      stage === "repair" &&
      !prior
    ) {
      continue;
    }

    /* ======================================
       SKIP UNAVAILABLE LOCAL AI
       ====================================== */

    if (
      stage === "local" &&
      !steps.local
    ) {
      continue;
    }

    /* ======================================
       CHECK EXTERNAL AI AVAILABILITY
       ====================================== */

    if (
      stage === "external" &&
      !steps.external
    ) {
      return hold(
        "internal-limit"
      );
    }

    /* ======================================
       VERIFY DEVELOPMENT AUTHORISATION
       ====================================== */

    if (
      await steps.authorise() !== true
    ) {
      return hold(
        "access"
      );
    }

    tried.push(stage);

    /* ======================================
       EXECUTE SELECTED OPERATING MODE
       ====================================== */

    const result =
      stage === "repair"
        ? await steps.repair(
            prior!.value
          )
        : await steps[stage]!();

    /* ======================================
       RESPECT POLICY AND SECURITY RESTRICTIONS
       ====================================== */

    if (
      result.kind === "stop"
    ) {
      return hold(
        result.reason
      );
    }

    /* ======================================
       CONTINUE TO NEXT AVAILABLE METHOD
       ====================================== */

    if (
      result.kind === "miss"
    ) {
      continue;
    }

    /* ======================================
       REJECT INVALID DEVELOPMENT RESULTS
       ====================================== */

    if (
      result.kind !== "candidate"
    ) {
      return hold(
        "invalid-result"
      );
    }

    /* ======================================
       VALIDATE DEVELOPMENT OUTPUT
       ====================================== */

    const decision =
      await steps.validate(
        result.value,

        stage
      );

    /* ======================================
       ACCEPT SUCCESSFUL DEVELOPMENT
       ====================================== */

    if (
      decision === "pass"
    ) {
      if (
        await steps.authorise() !== true
      ) {
        return hold(
          "access"
        );
      }

      return {
        status: "ready",

        stage,

        value:
          result.value,

        tried
      } as const;
    }

    /* ======================================
       PREVENT UNAUTHORISED ESCALATION
       ====================================== */

    if (
      decision !== "retry"
    ) {
      return hold(
        "validation"
      );
    }

    /* ======================================
       RETAIN CANDIDATE FOR REPAIR
       ====================================== */

    prior = {
      value:
        result.value
    };
  }

  /* ========================================
     ALL AVAILABLE METHODS EXHAUSTED
     ======================================== */

  return hold(
    "review"
  );
}
