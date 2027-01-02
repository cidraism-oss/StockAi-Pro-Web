"use client";

import {
  useEffect,
  useState
} from "react";

import Link from "next/link";

import {
  onAuthStateChanged,
  type User
} from "firebase/auth";

import {clientAuth} from "@/lib/clientAuth";

type Row={
  id:string;
  job:string;
  action:string;
  status:string;
  at:number;
  source:string|null;
};

type View={
  enabled:boolean;
  replica:boolean;
  next:string;
  rows:Row[];
};

const btn=
  "rounded-lg border border-cyan-300/50 px-3 py-2 disabled:opacity-40";

async function call(
  user:User,
  after:string,
  body?:object
){
  const r=await fetch(
    "/api/admin/backups?after="+
      encodeURIComponent(after),

    {
      method:body?"POST":"GET",

      cache:"no-store",

      headers:{
        "Content-Type":"application/json",

        Authorization:
          "Bearer "+await user.getIdToken()
      },

      body:body
        ?JSON.stringify(body)
        :undefined
    }
  );

  const data=await r.json();

  if(!r.ok)
    throw Error(
      data.error||
      "Verified owner access required."
    );

  return data;
}

function Backups({user}:{user:User}){
  const [view,set]=useState<View>();

  const [busy,lock]=useState(true);

  const [msg,say]=useState("Loading…");

  useEffect(()=>{
    let active=true;

    call(user,"")
      .then(v=>{
        if(active){
          set(v);
          say("");
        }
      })
      .catch(()=>{
        if(active){
          say(
            "Check owner access and queue configuration."
          );
        }
      })
      .finally(()=>{
        if(active)lock(false);
      });

    return ()=>{
      active=false;
    };
  },[user]);

  async function run(
    after="",
    action="",
    job="",
    source=""
  ){
    if(
      busy||
      action&&!confirm(
        action+
        " · "+
        job+
        "? Storage and transfer charges may apply."
      )
    )return;

    lock(true);

    try{
      if(action){
        const id=Array.from(
          crypto.getRandomValues(
            new Uint8Array(32)
          ),

          n=>n.toString(16).padStart(2,"0")
        ).join("");

        await call(user,"",{
          id,
          action,
          job,
          source,
          confirmed:true
        });
      }

      set(await call(user,after));

      say(
        action
          ?"Request accepted. Refresh to check worker progress."
          :"Updated."
      );

    }catch(e){
      say(
        e instanceof Error
          ?e.message
          :"Refresh before retrying."
      );
    }
    finally{
      lock(false);
    }
  }

  return (
    <details className="glass-panel mx-auto my-4 max-w-6xl space-y-3 p-5">

      <summary className="cursor-pointer text-xl font-bold">
        Website build recovery
      </summary>

      <p>
        One completed build per snapshot.
        Restores go to staging only.
        Processing requires recovery workers.
      </p>

      <Link
        className="underline"
        href="/admin-portal/infrastructure"
      >
        Manage infrastructure switches
      </Link>

      <p role="status">
        {msg}
      </p>

      <fieldset
        disabled={busy}
        className="space-y-3"
      >

        <button
          className={btn}
          onClick={()=>run()}
        >
          Refresh latest
        </button>

        {view&&(
          <>
            <p>
              Backups {view.enabled?"on":"off"}
              {" · "}
              Replication {view.replica?"on":"off"}
            </p>

            <form
              className="flex flex-wrap gap-2"

              onSubmit={e=>{
                e.preventDefault();

                void run(
                  "",
                  "backup",

                  String(
                    new FormData(
                      e.currentTarget
                    ).get("job")
                  ).trim()
                );
              }}
            >

              <input
                name="job"
                required
                maxLength={120}
                aria-label="Build ID"
                placeholder="Completed build ID"
                className="rounded-lg bg-slate-950 p-2"
              />

              <button
                disabled={!view.enabled}
                className={btn}
              >
                Queue backup
              </button>

            </form>

            {!view.rows.length&&(
              <p>
                No recovery requests on this page.
              </p>
            )}

            {view.rows.map(r=>(
              <article
                key={r.id}
                className="space-y-2 break-all border-t border-white/20 pt-3"
              >

                <h3>
                  {r.job} · {r.action} · {r.status}
                </h3>

                <p>
                  {new Date(r.at).toLocaleString(
                    "en-ZA",
                    {
                      timeZone:"Africa/Johannesburg"
                    }
                  )}
                  {" SAST · "}
                  {r.id}
                </p>

                {r.source&&(
                  <p>
                    Source · {r.source}
                  </p>
                )}

                {r.action==="backup"&&
                  r.status==="verified"&&(
                    <>
                      <button
                        className={btn}
                        disabled={!view.enabled}

                        onClick={()=>run(
                          "",
                          "restore",
                          r.job,
                          r.id
                        )}
                      >
                        Restore to staging
                      </button>

                      <button
                        className={btn}
                        disabled={!view.replica}

                        onClick={()=>run(
                          "",
                          "replicate",
                          r.job,
                          r.id
                        )}
                      >
                        Copy to replica
                      </button>
                    </>
                  )}

              </article>
            ))}

            {view.next&&(
              <button
                className={btn}
                onClick={()=>run(view.next)}
              >
                Older requests
              </button>
            )}

          </>
        )}

      </fieldset>

    </details>
  );
}

export default function Recovery({
  children
}:{
  children:React.ReactNode
}){
  const [user,set]=useState<User|null>(null);

  useEffect(()=>{
    const auth=clientAuth();

    if(auth)
      return onAuthStateChanged(auth,set);
  },[]);

  return (
    <>
      {user&&(
        <Backups
          user={user}
          key={user.uid}
        />
      )}

      {children}
    </>
  );
}
