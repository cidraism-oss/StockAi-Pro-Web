import "server-only";

import {
  digest,
  fingerprint
} from "../knowledgePrivacy";

type Line={
  description:string;

  quantity:number;

  unitMinor:number;
};

type Request={
  id:string;

  subject:string;

  brief:string;

  createdAt:number;
};

type State=
  |"issued"
  |"accepted"
  |"declined"
  |"withdrawn";

function text(
  v:string,

  max:number
){
  if(
    typeof v!=="string"||

    !v.trim()||

    v.length>max||

    v.includes("\0")
  ){
    throw Error("Invalid text");
  }

  return v.trim();
}

export function quoteRequest(
  subject:string,

  key:string,

  brief:string
):Request{
  if(
    !subject||
    !fingerprint(key)
  ){
    throw Error("Invalid request");
  }

  return {
    id:digest([
      subject,
      key
    ]),

    subject,

    brief:text(brief,4000),

    createdAt:Date.now()
  };
}

export function issueQuote(
  request:Request,

  revision:number,

  currency:string,

  lines:Line[],

  expiresAt:number,

  now=Date.now()
){
  if(
    !fingerprint(request.id)||

    !request.subject||

    !Number.isSafeInteger(revision)||

    revision<1||

    ![
      "ZAR",
      "NAD"
    ].includes(currency)||

    !Number.isSafeInteger(now)||

    now<request.createdAt||

    !Number.isSafeInteger(expiresAt)||

    expiresAt<=now||

    !Array.isArray(lines)||

    !lines.length||

    lines.length>100
  ){
    throw Error("Invalid quotation");
  }

  let totalMinor=0;

  const entries=Array.from(lines,l=>{
    if(
      !Number.isSafeInteger(l.quantity)||

      l.quantity<1||

      !Number.isSafeInteger(l.unitMinor)||

      l.unitMinor<0
    ){
      throw Error("Invalid quote line");
    }

    totalMinor+=
      l.quantity*l.unitMinor;

    if(!Number.isSafeInteger(totalMinor))
      throw Error("Quote overflow");

    return {
      description:text(
        l.description,
        300
      ),

      quantity:l.quantity,

      unitMinor:l.unitMinor
    };
  });

  const terms={
    requestId:request.id,

    subject:request.subject,

    revision,

    currency,

    entries,

    totalMinor,

    expiresAt,

    issuedAt:now
  };

  const id=digest([
    request.id,

    request.subject,

    revision,

    currency,

    entries.map(l=>[
      l.description,
      l.quantity,
      l.unitMinor
    ]),

    totalMinor,

    expiresAt,

    now
  ]);

  return {
    ...terms,

    id,

    state:"issued" as State
  };
}

export function decideQuote(
  q:ReturnType<typeof issueQuote>,

  currentId:string,

  actor:string,

  seller:boolean,

  next:Exclude<State,"issued">,

  now=Date.now()
){
  const original=issueQuote(
    {
      id:q.requestId,

      subject:q.subject,

      brief:"",

      createdAt:q.issuedAt
    },

    q.revision,

    q.currency,

    q.entries,

    q.expiresAt,

    q.issuedAt
  );

  if(
    !actor||

    q.state!=="issued"||

    q.id!==currentId||

    original.id!==q.id||

    original.totalMinor!==q.totalMinor||

    !Number.isSafeInteger(now)||

    now<q.issuedAt||

    now>=q.expiresAt||

    (
      next==="withdrawn"
        ?seller!==true
        :actor!==q.subject||
          ![
            "accepted",
            "declined"
          ].includes(next)
    )
  ){
    throw Error(
      "Quotation unavailable"
    );
  }

  return {
    ...q,

    state:next,

    decidedBy:actor,

    decidedAt:now
  };
}
