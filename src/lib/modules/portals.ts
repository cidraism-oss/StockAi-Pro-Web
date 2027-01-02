import "server-only";

import {
  digest,
  fingerprint
} from "../knowledgePrivacy";

type Member={
  uid:string;

  active:boolean;

  role:"customer"|"staff";
};

type State=
  |"open"
  |"in_progress"
  |"resolved"
  |"closed";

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

// Resolve membership and staff permissions
// server-side for the current project.

export function portalAccess(
  member:Member,

  uid:string,

  subject:string,

  staffAllowed:boolean
){
  if(
    !uid||

    !subject||

    member.uid!==uid||

    member.active!==true||

    !(
      (
        member.role==="customer"&&
        uid===subject
      )||

      (
        member.role==="staff"&&
        staffAllowed===true
      )
    )
  ){
    throw Error(
      "Portal access denied"
    );
  }

  return member.role;
}

export function portalRequest(
  member:Member,

  uid:string,

  key:string,

  title:string,

  body:string
){
  if(
    portalAccess(
      member,
      uid,
      uid,
      false
    )!=="customer"||

    !fingerprint(key)
  ){
    throw Error("Invalid request");
  }

  return {
    id:digest([
      uid,
      key
    ]),

    subject:uid,

    title:text(title,160),

    body:text(body,4000),

    state:"open" as State,

    version:1,

    createdAt:Date.now()
  };
}

type Thread=
  ReturnType<typeof portalRequest>;

export function message(
  row:Thread,

  member:Member,

  uid:string,

  staffAllowed:boolean,

  key:string,

  body:string
){
  const role=portalAccess(
    member,

    uid,

    row.subject,

    staffAllowed
  );

  if(
    row.state==="closed"||

    !fingerprint(key)
  ){
    throw Error("Message unavailable");
  }

  return {
    id:digest([
      row.id,
      uid,
      key
    ]),

    requestId:row.id,

    subject:row.subject,

    author:uid,

    role,

    body:text(body,4000),

    createdAt:Date.now()
  };
}

export function updateRequest(
  row:Thread,

  member:Member,

  uid:string,

  staffAllowed:boolean,

  version:number,

  next:State
){
  const role=portalAccess(
    member,

    uid,

    row.subject,

    staffAllowed
  );

  const staff:Record<State,State[]>={
    open:[
      "in_progress"
    ],

    in_progress:[
      "resolved"
    ],

    resolved:[
      "in_progress"
    ],

    closed:[]
  };

  const permitted=
    role==="staff"

      ?staff[row.state].includes(next)

      :row.state==="resolved"&&

        (
          next==="open"||
          next==="closed"
        );

  if(
    !permitted||

    version!==row.version||

    !Number.isSafeInteger(version+1)
  ){
    throw Error(
      "Invalid request change"
    );
  }

  return {
    ...row,

    state:next,

    version:version+1,

    updatedAt:Date.now(),

    updatedBy:uid
  };
}
