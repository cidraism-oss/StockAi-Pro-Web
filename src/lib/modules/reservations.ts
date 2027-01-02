import "server-only";

import {
  Timestamp,
  type Transaction,
  type DocumentReference
} from "firebase-admin/firestore";

import {
  validateRecord
} from "../businessRecords";

import {
  Blocked,
  fingerprint
} from "../uploadShield";

export type Slot={
  resource:string;

  startsAt:number;

  endsAt:number;
};

export function slot(
  input:Slot,
  now:number
):Slot{
  const v=validateRecord(
    "reservations",
    input
  );

  if(
    !Number.isSafeInteger(now)||

    typeof v.startsAt!=="number"||

    typeof v.endsAt!=="number"||

    !v.resource||

    v.startsAt<=now
  ){
    throw new Blocked(
      "Choose a future appointment."
    );
  }

  return {
    resource:v.resource,

    startsAt:v.startsAt,

    endsAt:v.endsAt
  };
}

export function availability(
  window:Slot,

  minutes:number,

  busy:readonly Slot[],

  now:number
){
  const w=slot(window,now);

  if(
    !Number.isInteger(minutes)||

    minutes<5||

    minutes>1440||

    w.endsAt-w.startsAt>86400000
  ){
    throw new Blocked(
      "Invalid availability window."
    );
  }

  const intervals=busy
    .map(b=>slot(b,-1))
    .filter(
      b=>b.resource===w.resource
    );

  const result:Slot[]=[];

  const step=minutes*60000;

  for(
    let start=w.startsAt;
    start+step<=w.endsAt;
    start+=step
  ){
    const end=start+step;

    if(
      !intervals.some(
        b=>
          b.startsAt<end&&
          b.endsAt>start
      )
    ){
      result.push({
        resource:w.resource,

        startsAt:start,

        endsAt:end
      });
    }
  }

  return result;
}

// Caller verifies the active release and
// booking permission in this transaction.

export async function reserve(
  tx:Transaction,

  root:DocumentReference,

  reviewId:string,

  actor:string,

  requestId:string,

  input:Slot
){
  if(
    !actor||

    ![
      reviewId,
      requestId
    ].every(v=>
      typeof v==="string"&&
      /^[a-f0-9]{64}$/.test(v)
    )
  ){
    throw new Blocked(
      "Invalid reservation."
    );
  }

  const v=slot(input,-1);

  const id=fingerprint(
    JSON.stringify([
      "advanced",
      reviewId,
      actor,
      requestId
    ])
  );

  const lock=root
    .collection("_bookingLocks")
    .doc(fingerprint(v.resource));

  const records=root.collection(
    "reservations"
  );

  const ref=records.doc(id);

  const detail=root
    .collection("wm_reservations_reservations")
    .doc(id);

  const [
    old,
    info
  ]=await tx.getAll(
    ref,
    detail,
    lock
  );

  if(old.exists||info.exists){
    if(
      old.get("resource")!==v.resource||

      old.get("startsAt")?.toMillis()!==
        v.startsAt||

      old.get("endsAt")?.toMillis()!==
        v.endsAt||

      info.get("actor")!==actor||

      info.get("reviewId")!==reviewId
    ){
      throw new Blocked(
        "Reservation changed.",
        409
      );
    }

    return id;
  }

  slot(v,Date.now());

  const start=Timestamp.fromMillis(
    v.startsAt
  );

  const end=Timestamp.fromMillis(
    v.endsAt
  );

  const booked=await tx.get(
    records
      .where(
        "resource",
        "==",
        v.resource
      )
      .where(
        "startsAt",
        "<",
        end
      )
      .where(
        "endsAt",
        ">",
        start
      )
      .limit(1)
  );

  const published=await tx.get(
    root
      .collection("_releases")
      .doc(reviewId)
      .collection("bookingSlots")

      .where(
        "resource",
        "==",
        v.resource
      )

      .where(
        "openAt",
        "<",
        v.endsAt
      )

      .where(
        "endsAt",
        ">",
        v.startsAt
      )

      .limit(1)
  );

  if(
    !booked.empty||
    !published.empty
  ){
    throw new Blocked(
      "Time unavailable.",
      409
    );
  }

  const createdAt=Timestamp.now();

  tx.create(ref,{
    resource:v.resource,

    startsAt:start,

    endsAt:end,

    createdAt
  });

  tx.create(detail,{
    ...v,

    reviewId,

    actor,

    createdAt
  });

  tx.set(lock,{
    updatedAt:createdAt
  });

  tx.create(
    root.collection("auditEvents").doc(),

    {
      actor,

      action:"advanced_reservation",

      target:id,

      at:createdAt
    }
  );

  return id;
}
