import "server-only";

import {
  isDeepStrictEqual
} from "node:util";

import {
  modulePlan,
  type ModulePlan
} from "./databasePlan";

export function migration(
  previous:ModulePlan|null,

  next:ModulePlan
){
  for(const p of [
    previous,
    next
  ]){
    if(!p)continue;

    if(
      p.root!==next.root||

      !isDeepStrictEqual(
        p,

        modulePlan({
          ...p,

          selected:
            p.modules.map(m=>m.id)
        })
      )
    ){
      throw Error(
        "Invalid module history"
      );
    }
  }

  if(
    previous?.reviewId===next.reviewId&&

    previous.digest!==next.digest
  ){
    throw Error(
      "Changed selection requires a new review"
    );
  }

  const before=
    previous?.collections??[];

  const names=new Set(
    next.collections.map(
      c=>c.name
    )
  );

  const old=new Map(
    before.map(
      c=>[c.name,c]
    )
  );

  for(const c of next.collections){
    if(
      old.has(c.name)&&

      !isDeepStrictEqual(
        old.get(c.name),
        c
      )
    ){
      throw Error(
        "Explicit data migration required"
      );
    }
  }

  return {
    from:
      previous?.digest??null,

    to:
      next.digest,

    add:
      next.collections
        .filter(c=>!old.has(c.name))
        .map(c=>c.name),

    retain:
      before
        .filter(c=>!names.has(c.name))
        .map(c=>c.name),

    enabled:
      Object.fromEntries(
        next.modules.map(
          m=>[m.id,false]
        )
      )
  };
}
