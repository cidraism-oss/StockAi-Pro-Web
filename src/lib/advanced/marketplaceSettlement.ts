import "server-only";

import type {
  Firestore,
  Transaction,
  DocumentReference
} from "firebase-admin/firestore";

import {
  isDeepStrictEqual
} from "node:util";

import {
  allocate,
  offer
} from "../modules/marketplace";

import {
  fingerprint
} from "../knowledgePrivacy";

import {
  permittedCollection
} from "./modulePermissions";

type Terms={
  vendor:Parameters<typeof offer>[0];

  offer:Parameters<typeof offer>[1];
};

type Item=
  Parameters<typeof allocate>[1][number];

// Supply server-loaded terms during order
// creation, before committing checkout.

export function captureTerms(
  tx:Transaction,

  order:DocumentReference,

  reviewId:string,

  terms:Terms[]
){
  if(
    !fingerprint(reviewId)||

    !fingerprint(order.id)||

    !terms.length||

    terms.length>25
  ){
    throw Error(
      "Invalid checkout"
    );
  }

  const rows=terms.map(t=>({
    vendor:{
      id:t.vendor.id,

      name:t.vendor.name,

      active:t.vendor.active
    },

    offer:offer(
      t.vendor,
      t.offer
    )
  }));

  if(
    new Set(
      rows.map(
        t=>t.offer.productId
      )
    ).size!==rows.length
  ){
    throw Error(
      "Duplicate offer"
    );
  }

  tx.create(
    order
      .collection("_private")
      .doc("marketplace"),

    {
      reviewId,

      rows
    }
  );
}

export async function settleMarketplace(
  db:Firestore,

  owner:string,

  project:string,

  id:string
){
  if(!fingerprint(id))
    throw Error("Invalid order");

  return db.runTransaction(async tx=>{
    const {
      collection,
      reviewId
    }=await permittedCollection(
      db,

      tx,

      owner,

      owner,

      project,

      {
        module:"marketplace",

        record:"allocations",

        action:"create"
      }
    );

    const root=collection.parent!;

    const order=root
      .collection("orders")
      .doc(id);

    const [
      header,
      checkout,
      snapshot
    ]=await tx.getAll(
      order,

      order
        .collection("_private")
        .doc("checkout"),

      order
        .collection("_private")
        .doc("marketplace")
    );

    const reference=checkout.get(
      "paymentReference"
    );

    const terms:Terms[]=snapshot.get(
      "rows"
    );

    if(
      typeof reference!=="string"||

      !/^shop-[a-f0-9]{32}$/.test(
        reference
      )||

      checkout.get("release")!==reviewId||

      snapshot.get("reviewId")!==reviewId||

      !header.createTime||

      !snapshot.createTime?.isEqual(
        header.createTime
      )||

      !snapshot.updateTime?.isEqual(
        header.createTime
      )||

      !Array.isArray(terms)||

      !terms.length||

      terms.length>25||

      checkout.get("paymentReview")!==false||

      checkout.get("status")==="cancelled"||

      checkout.get("paymentStatus")!=="paid"
    ){
      throw Error(
        "Checkout requires review"
      );
    }

    const payment=await tx.get(
      db.doc(
        "shopPaymentReferences/"+
        reference
      )
    );

    const totalMinor=header.get(
      "totalMinor"
    );

    const currency=header.get(
      "currency"
    );

    if(
      payment.get("verified")!==true||

      payment.get("manualReview")!==false||

      payment.get("mode")!=="live"||

      payment.get("owner")!==owner||

      payment.get("project")!==project||

      payment.get("id")!==id||

      payment.get("total")!==totalMinor||

      payment.get("currency")!==currency
    ){
      throw Error(
        "Payment mismatch"
      );
    }

    const lines=await tx.get(
      root
        .collection("orderItems")

        .where(
          "orderId",
          "==",
          id
        )

        .limit(26)
    );

    const map=new Map(
      terms.map(t=>[
        t.offer.productId,
        t
      ])
    );

    if(
      lines.size!==terms.length||

      map.size!==terms.length||

      lines.docs.some(
        d=>!d.updateTime.isEqual(
          header.createTime!
        )
      )
    ){
      throw Error(
        "Order changed"
      );
    }

    const rows=allocate(
      {
        id,

        totalMinor,

        currency,

        paymentStatus:"paid",

        cancelled:false,

        deliveryMinor:header.get(
          "deliveryMinor"
        )
      },

      lines.docs.map(
        d=>d.data() as Item
      ),

      map
    );

    const refs=rows.map(
      r=>collection.doc(r.id)
    );

    const old=await tx.getAll(
      ...refs
    );

    const records=rows.map(row=>({
      ...row,

      reference,

      reviewId
    }));

    if(old.some(d=>d.exists)){
      if(
        !old.every(
          (d,i)=>isDeepStrictEqual(
            d.data(),
            records[i]
          )
        )
      ){
        throw Error(
          "Allocation mismatch"
        );
      }

      return records;
    }

    records.forEach(
      (r,i)=>tx.create(
        refs[i],
        r
      )
    );

    tx.create(
      root.collection("auditEvents").doc(),

      {
        actor:owner,

        action:"marketplace_allocated",

        target:"orders/"+id,

        createdAt:new Date()
      }
    );

    return records;
  });
}
