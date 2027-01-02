import "server-only";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {
  AccessDenied,
  checkAccount,
  validGrants
} from "../productionAccess";

import {
  safeId
} from "../projectFinance";

import {
  moduleAccess
} from "./productionAccess";

type Action=
  |"read"
  |"create"
  |"update";

type Grant={
  module:string;

  record:string;

  action:Action;
};

export function permits(
  grants:unknown,

  g:Grant
){
  return (
    Array.isArray(grants)&&

    grants.length<=100&&

    grants.every(
      x=>typeof x==="string"
    )&&

    grants.includes(
      [
        g.module,
        g.record,
        g.action
      ].join(":")
    )
  );
}

export async function permittedCollection(
  db:Firestore,

  tx:Transaction,

  uid:string,

  owner:string,

  project:string,

  g:Grant
){
  if(
    !safeId(uid)||

    !safeId(g.record)||

    ![
      "read",
      "create",
      "update"
    ].includes(g.action)
  ){
    throw new AccessDenied();
  }

  const access=await moduleAccess(
    db,

    tx,

    owner,

    owner,

    project,

    g.module,

    g.record,

    g.action
  );

  if(uid===owner)
    return access;

  if(
    g.module==="marketplace"||

    g.record==="members"
  ){
    throw new AccessDenied();
  }

  await checkAccount(
    db,
    tx,
    uid
  );

  const root=access.collection.parent!;

  const [
    staff,
    rights,
    schema
  ]=await tx.getAll(
    root
      .collection("members")
      .doc(uid),

    root
      .collection("_moduleGrants")
      .doc(uid),

    root
      .collection("_system")
      .doc("schema-v1")
  );

  const approved=schema.get(
    "modules"
  );

  const base=staff.get(
    "grants"
  );

  const dependency=
    g.module==="reservations"
      ?"booking"

      :g.module==="restaurant"
        ?"shop"
        :null;

  if(
    !Array.isArray(approved)||

    !approved.includes("auth")||

    !validGrants(
      base,
      approved
    )||

    staff.get("role")!=="staff"||

    staff.get("active")!==true||

    staff.get("disabled")===true||

    staff.get("suspended")===true||

    [
      "disabled",
      "suspended",
      "blocked",
      "closed"
    ].includes(
      staff.get("status")
    )||

    [
      staff,
      rights
    ].some(d=>
      d.get("owner")!==owner||

      d.get("project")!==project||

      d.get("subject")!==uid
    )||

    rights.get("reviewId")!==
      access.reviewId||

    rights.get("active")!==true||

    rights.get("staffVersion")!==
      staff.updateTime?.toMillis()||

    !staff.updateTime||

    !permits(
      rights.get("grants"),
      g
    )||

    (
      dependency&&

      !base.includes(
        dependency+
        ":"+
        (
          g.action==="read"
            ?"read"
            :"write"
        )
      )
    )
  ){
    throw new AccessDenied();
  }

  return access;
}
