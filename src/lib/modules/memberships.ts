import "server-only";

import type {
  CollectionReference,
  Transaction
} from "firebase-admin/firestore";

import {
  digest,
  fingerprint
} from "../knowledgePrivacy";

type Plan={
  name:string;

  days:number;

  priceMinor:number;

  currency:"ZAR"|"NAD";

  active:boolean;
};

type Member={
  subject:string;

  planId:string;

  startsAt:number;

  expiresAt:number;

  state:
    |"active"
    |"suspended"
    |"cancelled";

  version:number;
};

type Payment={
  id:string;

  verified:boolean;

  root:string;

  subject:string;

  planId:string;

  amountMinor:number;

  currency:string;
};

export function membershipPlan(
  p:Plan
):Plan{
  if(
    typeof p.name!=="string"||

    !p.name.trim()||

    p.name.length>120||

    !Number.isInteger(p.days)||

    p.days<1||

    p.days>3660||

    !Number.isSafeInteger(p.priceMinor)||

    p.priceMinor<0||

    ![
      "ZAR",
      "NAD"
    ].includes(p.currency)||

    typeof p.active!=="boolean"
  ){
    throw Error(
      "Invalid membership plan"
    );
  }

  return {
    name:p.name.trim(),

    days:p.days,

    priceMinor:p.priceMinor,

    currency:p.currency,

    active:p.active
  };
}

export function hasAccess(
  m:Member,

  subject:string,

  planId:string,

  now=Date.now()
){
  return (
    !!subject&&

    m.subject===subject&&

    m.planId===planId&&

    m.state==="active"&&

    Number.isSafeInteger(m.startsAt)&&

    Number.isSafeInteger(m.expiresAt)&&

    m.startsAt<=now&&

    now<m.expiresAt
  );
}

// The caller loads the plan and verified
// payment in this transaction.

export async function enrolMember(
  tx:Transaction,

  members:CollectionReference,

  subject:string,

  planId:string,

  plan:Plan,

  payment?:Payment
){
  const p=membershipPlan(plan);

  const root=members.parent;

  if(
    !root||

    members.id!=="wm_memberships_memberships"||

    !subject||

    !p.active||

    !fingerprint(planId)
  ){
    throw Error(
      "Membership unavailable"
    );
  }

  const ref=members.doc(
    digest([
      subject,
      planId
    ])
  );

  const now=Date.now();

  const prior=await tx.get(ref);

  const old=
    prior.data() as Member|undefined;

  if(p.priceMinor){
    if(
      !payment||

      payment.verified!==true||

      !fingerprint(payment.id)||

      payment.root!==root.path||

      payment.subject!==subject||

      payment.planId!==planId||

      payment.currency!==p.currency||

      payment.amountMinor!==p.priceMinor
    ){
      throw Error(
        "Verified payment required"
      );
    }

    const receipt=root
      .collection("_membershipReceipts")
      .doc(payment.id);

    const used=await tx.get(receipt);

    if(used.exists){
      if(
        used.get("member")!==ref.id||
        !old
      ){
        throw Error(
          "Payment already used"
        );
      }

      return ref.id;
    }

    tx.create(receipt,{
      member:ref.id,

      at:now
    });

  }else if(
    old&&
    hasAccess(
      old,
      subject,
      planId,
      now
    )
  ){
    return ref.id;
  }

  if(
    old&&

    (
      old.subject!==subject||

      old.planId!==planId||

      old.state!=="active"||

      !Number.isSafeInteger(old.expiresAt)
    )
  ){
    throw Error(
      "Membership requires review"
    );
  }

  const current=old&&hasAccess(
    old,
    subject,
    planId,
    now
  );

  const expiresAt=(
    current
      ?old.expiresAt
      :now
  )+p.days*86400000;

  const version=
    (old?.version??0)+1;

  if(
    !Number.isSafeInteger(expiresAt)||

    !Number.isSafeInteger(version)
  ){
    throw Error(
      "Invalid renewal"
    );
  }

  tx.set(ref,{
    subject,

    planId,

    startsAt:current
      ?old.startsAt
      :now,

    expiresAt,

    state:"active",

    version
  });

  return ref.id;
}

export function changeMembership(
  row:Member,

  version:number,

  state:Member["state"]
):Member{
  if(
    row.version!==version||

    !Number.isSafeInteger(version+1)||

    row.state==="cancelled"||

    row.state===state||

    ![
      "active",
      "suspended",
      "cancelled"
    ].includes(state)
  ){
    throw Error(
      "Invalid membership change"
    );
  }

  return {
    ...row,

    state,

    version:version+1
  };
}
