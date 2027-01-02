import "server-only";

import {
  digest,
  fingerprint
} from "../knowledgePrivacy";

type Step={
  name:string;

  role:string;
};

type State=
  |"pending"
  |"approved"
  |"rejected"
  |"cancelled";

type Decision=
  |"approve"
  |"reject"
  |"cancel";

export function workflow(
  name:string,

  steps:readonly Step[]
){
  if(
    typeof name!=="string"||

    !name.trim()||

    name.length>120||

    !Array.isArray(steps)||

    !steps.length||

    steps.length>25
  ){
    throw Error("Invalid workflow");
  }

  const stages=Array.from(steps,s=>{
    if(
      typeof s.name!=="string"||

      !s.name.trim()||

      s.name.length>120||

      typeof s.role!=="string"||

      !/^[a-z][a-z0-9_-]{0,47}$/.test(
        s.role
      )
    ){
      throw Error(
        "Invalid workflow stage"
      );
    }

    return {
      name:s.name.trim(),

      role:s.role
    };
  });

  const revision=digest([
    name.trim(),

    stages.map(s=>[
      s.name,
      s.role
    ])
  ]);

  return {
    name:name.trim(),

    steps:stages,

    revision
  };
}

type Definition=
  ReturnType<typeof workflow>;

export function startRun(
  def:Definition,

  requester:string,

  key:string,

  subjectDigest:string
){
  if(
    !requester||

    !fingerprint(key)||

    !fingerprint(subjectDigest)||

    workflow(
      def.name,
      def.steps
    ).revision!==def.revision
  ){
    throw Error("Invalid run");
  }

  const id=digest([
    def.revision,
    requester,
    key
  ]);

  return {
    id,

    requester,

    subjectDigest,

    revision:def.revision,

    index:0,

    state:"pending" as State,

    version:1,

    createdAt:Date.now()
  };
}

// Persist the updated run and create its
// append-only event in one transaction.

export function decideRun(
  def:Definition,

  run:ReturnType<typeof startRun>,

  version:number,

  subjectDigest:string,

  actor:string,

  roles:readonly string[],

  decision:Decision,

  reason:string
){
  const current=workflow(
    def.name,
    def.steps
  );

  const step=current.steps[
    run.index
  ];

  if(
    !step||

    !actor||

    run.state!=="pending"||

    run.version!==version||

    !Number.isSafeInteger(version+1)||

    run.index!==version-1||

    run.subjectDigest!==subjectDigest||

    def.revision!==current.revision||

    run.revision!==current.revision||

    ![
      "approve",
      "reject",
      "cancel"
    ].includes(decision)||

    typeof reason!=="string"||

    reason.length>1000||

    (
      decision!=="approve"&&
      !reason.trim()
    )
  ){
    throw Error("Invalid decision");
  }

  if(
    decision==="cancel"

      ?actor!==run.requester

      :actor===run.requester||

        !Array.isArray(roles)||

        !roles.includes(step.role)
  ){
    throw Error("Decision denied");
  }

  const index=
    run.index+
    (
      decision==="approve"
        ?1
        :0
    );

  const state:State=
    decision==="cancel"
      ?"cancelled"

      :decision==="reject"
        ?"rejected"

        :index===current.steps.length
          ?"approved"
          :"pending";

  const at=Date.now();

  return {
    run:{
      ...run,

      index,

      state,

      version:version+1,

      updatedAt:at
    },

    event:{
      id:digest([
        run.id,
        version
      ]),

      runId:run.id,

      version,

      actor,

      decision,

      at,

      stage:run.index,

      revision:run.revision,

      subjectDigest,

      reason:reason.trim(),

      state
    }
  };
}
