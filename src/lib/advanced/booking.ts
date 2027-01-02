import "server-only";

import {
  Timestamp,
  type Transaction,
  type DocumentReference
} from "firebase-admin/firestore";

import {
  availability,
  reserve,
  slot,
  type Slot
} from "../modules/reservations";

import {
  Blocked
} from "../uploadShield";

export async function booking(
  tx:Transaction,

  root:DocumentReference,

  review:string,

  uid:string,

  b:{
    action:string;

    slot:Slot;

    minutes:number;

    requestId:string;
  }
){
  if(b.action==="reserve"){
    return {
      id:await reserve(
        tx,
        root,
        review,
        uid,
        b.requestId,
        b.slot
      )
    };
  }

  if(b.action!=="available"){
    throw new Blocked(
      "Unknown booking action."
    );
  }

  const now=Date.now();

  const w=slot(
    b.slot,
    now
  );

  availability(
    w,
    b.minutes,
    [],
    now
  );

  const [
    records,
    published
  ]=await Promise.all([
    tx.get(
      root
        .collection("reservations")

        .where(
          "resource",
          "==",
          w.resource
        )

        .where(
          "startsAt",
          "<",
          Timestamp.fromMillis(w.endsAt)
        )

        .where(
          "endsAt",
          ">",
          Timestamp.fromMillis(w.startsAt)
        )

        .limit(301)
    ),

    tx.get(
      root
        .collection("_releases")
        .doc(review)
        .collection("bookingSlots")

        .where(
          "resource",
          "==",
          w.resource
        )

        .where(
          "openAt",
          "<",
          w.endsAt
        )

        .where(
          "endsAt",
          ">",
          w.startsAt
        )

        .limit(301)
    )
  ]);

  if(
    records.size>300||
    published.size>300
  ){
    throw new Blocked(
      "Choose a shorter window.",
      409
    );
  }

  const busy=records.docs.map(d=>({
    resource:w.resource,

    startsAt:
      d.get("startsAt").toMillis(),

    endsAt:
      d.get("endsAt").toMillis()
  }));

  for(const d of published.docs){
    busy.push({
      resource:w.resource,

      startsAt:d.get("openAt"),

      endsAt:d.get("endsAt")
    });
  }

  return {
    slots:availability(
      w,
      b.minutes,
      busy,
      now
    )
  };
}
