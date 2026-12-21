import "server-only";

import {
  createHash,
  randomUUID
} from "node:crypto";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {
  inspect,
  type Rule
} from "./buildGuard";

export type LearningScope = {
  owner: string;
  project: string;
  job: string;
  mode: "test" | "live";
};

export type FeedbackRating =
  | "helpful"
  | "unhelpful"
  | "unanswered"
  | "incorrect";

export type LearningStatus =
  | "pending"
  | "reviewed"
  | "approved"
  | "rejected";

export type FeedbackInput = {
  question: string;
  answer: string;
  rating: FeedbackRating;
  comment?: string;
};

export type LearningRecord = {
  scope: LearningScope;
  question: string;
  answer: string;
  rating: FeedbackRating;
  comment: string;
  status: LearningStatus;
  correction: string;
  created: number;
  updated: number;
  version: number;
  visibility: "private";
  centralSharing: false;
};

const ratings = new Set([
  "helpful",
  "unhelpful",
  "unanswered",
  "incorrect"
]);

function validSegment(
  value: unknown
): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 200 &&
    value !== "." &&
    value !== ".." &&
    !/[\/\x00-\x1f]/.test(value)
  );
}

export function validLearningScope(
  scope: LearningScope
) {
  return (
    !!scope &&
    validSegment(scope.owner) &&
    validSegment(scope.project) &&
    validSegment(scope.job) &&
    ["test", "live"].includes(
      scope.mode
    )
  );
}

export function learningScopeId(
  scope: LearningScope
) {
  if (!validLearningScope(scope)) {
    throw new Error(
      "Invalid learning scope"
    );
  }

  return createHash("sha256")
    .update(
      JSON.stringify([
        scope.owner,
        scope.project,
        scope.mode,
        scope.job
      ])
    )
    .digest("hex");
}

function cleanText(
  value: unknown,
  max: number,
  required = false
) {
  if (
    typeof value !== "string" ||
    value.length > max ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(
      value
    )
  ) {
    throw new Error(
      "Invalid learning content"
    );
  }

  const text = value.trim();

  if (required && !text) {
    throw new Error(
      "Missing learning content"
    );
  }

  return text;
}

function checkContent(
  text: string,
  rules: Rule[]
) {
  if (
    inspect(
      text,
      rules
    ).action !== "allow"
  ) {
    throw new Error(
      "Learning content requires review"
    );
  }
}

export function normaliseQuestion(
  question: string
) {
  return question
    .normalize("NFKC")
    .toLowerCase()
    .replace(
      /[^\p{L}\p{N}\s]/gu,
      " "
    )
    .replace(/\s+/g, " ")
    .trim();
}

export function questionFingerprint(
  question: string
) {
  return createHash("sha256")
    .update(
      normaliseQuestion(question)
    )
    .digest("hex");
}

export function learningCollection(
  db: Firestore,
  scope: LearningScope
) {
  return db
    .collection(
      "coreAssistantLearning"
    )
    .doc(
      learningScopeId(scope)
    )
    .collection("feedback");
}

export function ownsLearningRecord(
  record: LearningRecord,
  scope: LearningScope
) {
  return (
    !!record?.scope &&
    record.scope.owner === scope.owner &&
    record.scope.project === scope.project &&
    record.scope.job === scope.job &&
    record.scope.mode === scope.mode &&
    record.visibility === "private" &&
    record.centralSharing === false
  );
}

export function prepareFeedback(
  scope: LearningScope,
  input: FeedbackInput,
  rules: Rule[]
): LearningRecord {
  if (
    !validLearningScope(scope) ||
    !ratings.has(input.rating)
  ) {
    throw new Error(
      "Invalid feedback"
    );
  }

  const question = cleanText(
    input.question,
    1000,
    true
  );

  const answer = cleanText(
    input.answer,
    12000
  );

  const comment = cleanText(
    input.comment ?? "",
    1000
  );

  checkContent(
    [
      question,
      answer,
      comment
    ].join("\n"),
    rules
  );

  const now = Date.now();

  return {
    scope: {
      owner: scope.owner,
      project: scope.project,
      job: scope.job,
      mode: scope.mode
    },

    question,
    answer,
    rating: input.rating,
    comment,

    status: "pending",

    correction: "",

    created: now,
    updated: now,

    version: 1,

    visibility: "private",

    centralSharing: false
  };
}

export async function recordFeedback(
  db: Firestore,
  tx: Transaction,
  scope: LearningScope,
  input: FeedbackInput,
  rules: Rule[],
  interactionId: string
) {
  if (
    typeof interactionId !== "string" ||
    !/^[a-f0-9-]{32,64}$/i.test(
      interactionId
    )
  ) {
    throw new Error(
      "Invalid interaction reference"
    );
  }

  const record = prepareFeedback(
    scope,
    input,
    rules
  );

  const id = createHash("sha256")
    .update(
      JSON.stringify([
        learningScopeId(scope),
        interactionId
      ])
    )
    .digest("hex");

  const ref = learningCollection(
    db,
    scope
  ).doc(id);

  const existing = await tx.get(ref);

  if (existing.exists) {
    const previous =
      existing.data() as LearningRecord;

    if (
      !ownsLearningRecord(
        previous,
        scope
      )
    ) {
      throw new Error(
        "Learning ownership mismatch"
      );
    }

    return {
      id,
      duplicate: true
    };
  }

  tx.create(ref, {
    ...record,

    interactionId,

    fingerprint:
      questionFingerprint(
        record.question
      )
  });

  return {
    id,
    duplicate: false
  };
}

export async function reviewFeedback(
  db: Firestore,
  tx: Transaction,
  scope: LearningScope,
  id: string,
  version: number,
  action:
    | "reviewed"
    | "approved"
    | "rejected",
  correction: string,
  reason: string,
  reviewer: string,
  rules: Rule[]
) {
  if (
    !validLearningScope(scope) ||
    !/^[a-f0-9]{64}$/.test(id) ||
    !Number.isSafeInteger(version) ||
    version < 1 ||
    reviewer !== scope.owner ||
    ![
      "reviewed",
      "approved",
      "rejected"
    ].includes(action)
  ) {
    throw new Error(
      "Invalid learning review"
    );
  }

  const ref = learningCollection(
    db,
    scope
  ).doc(id);

  const snapshot = await tx.get(ref);

  if (!snapshot.exists) {
    throw new Error(
      "Feedback not found"
    );
  }

  const record =
    snapshot.data() as LearningRecord;

  if (
    !ownsLearningRecord(
      record,
      scope
    )
  ) {
    throw new Error(
      "Learning ownership mismatch"
    );
  }

  if (record.version !== version) {
    throw new Error(
      "Learning version conflict"
    );
  }

  const text = cleanText(
    correction,
    4000,
    action === "approved"
  );

  const explanation = cleanText(
    reason,
    500,
    true
  );

  checkContent(
    [
      text,
      explanation
    ].join("\n"),
    rules
  );

  const now = Date.now();

  const nextVersion =
    version + 1;

  tx.update(ref, {
    status: action,

    correction:
      action === "approved"
        ? text
        : "",

    reviewedBy: reviewer,

    reviewedAt: now,

    updated: now,

    version: nextVersion,

    visibility: "private",

    centralSharing: false
  });

  tx.create(
    ref.collection("events").doc(
      String(nextVersion)
    ),

    {
      by: reviewer,

      at: now,

      previousStatus:
        record.status,

      status: action,

      reason: explanation,

      correction:
        action === "approved"
          ? text
          : "",

      version: nextVersion
    }
  );

  return {
    id,

    status: action,

    version: nextVersion
  };
}

export function newInteractionId() {
  return randomUUID();
}

export function summariseLearning(
  records: LearningRecord[],
  scope: LearningScope
) {
  const summary = {
    total: 0,

    helpful: 0,

    unhelpful: 0,

    unanswered: 0,

    incorrect: 0,

    pending: 0,

    reviewed: 0,

    approved: 0,

    rejected: 0,

    helpfulPercentage: 0
  };

  const gaps = new Map<
    string,
    {
      question: string;
      occurrences: number;
    }
  >();

  for (const record of records) {
    if (
      !ownsLearningRecord(
        record,
        scope
      ) ||
      !ratings.has(record.rating)
    ) {
      continue;
    }

    summary.total++;

    summary[record.rating]++;

    if (
      [
        "pending",
        "reviewed",
        "approved",
        "rejected"
      ].includes(record.status)
    ) {
      summary[record.status]++;
    }

    if (
      (
        record.rating === "unanswered" ||
        record.rating === "incorrect" ||
        record.rating === "unhelpful"
      ) &&
      (
        record.status === "pending" ||
        record.status === "reviewed"
      )
    ) {
      const fingerprint =
        questionFingerprint(
          record.question
        );

      const existing =
        gaps.get(fingerprint);

      if (existing) {
        existing.occurrences++;
      } else {
        gaps.set(fingerprint, {
          question: record.question,

          occurrences: 1
        });
      }
    }
  }

  summary.helpfulPercentage =
    summary.total > 0
      ? Math.round(
          (
            summary.helpful /
            summary.total
          ) * 100
        )
      : 0;

  return {
    ...summary,

    knowledgeGaps: [
      ...gaps.values()
    ]
      .sort(
        (a, b) =>
          b.occurrences -
          a.occurrences
      )
      .slice(0, 20)
  };
}
