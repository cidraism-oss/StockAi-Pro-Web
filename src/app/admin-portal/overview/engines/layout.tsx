"use client";

import {useEffect,useState} from "react";
import Link from "next/link";
import {onAuthStateChanged,type User} from "firebase/auth";
import {clientAuth} from "@/lib/clientAuth";

type Provider="firebase"|"s3";

type View={
  version:number;
  next:string;

  providers:{
    provider:Provider;
    enabled:boolean;
    configured:boolean;
    ready:boolean;

    usage:null|{
      bytes:number;
      count:number;
      limit:number|null;
      remaining:number|null;
      status:string;
    };
  }[];

  rows:{
    id:string;
    job:string;
    mode:string;
    provider:Provider;
    status:string;
    attempts:number;
    at:number;
    verifiedAt:number|null;
    bytes:number;
    retry:boolean;
  }[];
};

const names={
  firebase:"Firebase",
  s3:"S3 offsite"
};

const btn=
  "rounded-lg border border-cyan-300/50 px-3 py-2 disabled:opacity-40";

const field=
  "rounded-lg bg-slate-950 p-2";

const bytes=(n:number)=>
  n.toLocaleString("en-ZA")+" bytes";

const date=(at:number)=>
  new Date(at).toLocaleString("en-ZA",{
    timeZone:"Africa/Johannesburg"
  })+" SAST";

async function call(
  user:User,
  after:string,
  body?:object
){
  const res=await fetch(
    "/api/admin/storage?after="+encodeURIComponent(after),
    {
      method:body?"POST":"GET",
      cache:"no-store",

      headers:{
        Authorization:"Bearer "+await user.getIdToken(),
        "Content-Type":"application/json"
      },

      body:body
        ?JSON.stringify({...body,confirmed:true})
        :undefined
    }
  );

  const data=await res.json();

  if(!res.ok)
    throw Error(data.error||"Check verified owner access.");

  return data;
}

function Archives({user}:{user:User}){
  const [view,set]=useState<View>();
  const [cursor,page]=useState("");
  const [busy,lock]=useState(true);

  const [msg,say]=useState("Loading archives…");

  useEffect(()=>{
    let active=true;

    call(user,"")
      .then(d=>{
        if(active){
          set(d);
          say("");
        }
      })
      .catch(e=>{
        if(active)say(e.message);
      })
      .finally(()=>{
        if(active)lock(false);
      });

    return ()=>{
      active=false;
    };
  },[user]);

  async function run(
    after:string,
    body?:object,
    prompt?:string
  ){
    if(busy||(body&&!confirm(prompt)))return;

    lock(true);

    try{
      const result=body
        ?await call(user,"",body)
        :null;

      set(await call(user,after));

      page(after);

      say(
        result
          ?"Archive status · "+result.status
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
    <details className="glass-panel mx-auto my-4 max-w-6xl space-y-4 p-5">

      <summary className="cursor-pointer text-xl font-bold">
        Website package archives
      </summary>

      <p>
        Verified archive usage only. Capacity warnings are estimates.
        Originals remain in Firestore.
      </p>

      <p role="status">{msg}</p>

      <fieldset disabled={busy} className="space-y-4">

        <button
          className={btn}
          onClick={()=>run(cursor)}
        >
          Refresh
        </button>

        {view&&(
          <>
            <div className="grid gap-3 md:grid-cols-2">

              {view.providers.map(p=>(
                <article
                  key={p.provider}
                  className="space-y-2 rounded-xl border border-white/20 p-4"
                >
                  <h2>
                    {names[p.provider]} · {p.enabled?"On":"Off"}
                  </h2>

                  <p>
                    {!p.configured
                      ?"Destination missing"
                      :!p.enabled
                        ?"Disabled"
                        :p.ready
                          ?"Configured"
                          :"Check credentials or archive key"}
                  </p>

                  {p.usage&&(
                    <>
                      <p>
                        {p.usage.count} copies · {bytes(p.usage.bytes)}
                      </p>

                      <p>
                        {p.usage.limit===null
                          ?"No capacity configured"
                          :bytes(p.usage.remaining??0)+
                            " remaining · "+p.usage.status}
                      </p>
                    </>
                  )}

                  {p.provider==="firebase"?(
                    <button
                      className={btn}
                      disabled={!p.enabled&&!p.configured}

                      onClick={()=>run(
                        "",
                        {
                          action:"firebase",
                          enabled:!p.enabled,
                          version:view.version
                        },
                        p.enabled
                          ?"Disable Firebase archive access? Existing copies will remain stored."
                          :"Enable Firebase archive copies? Storage and transfer charges may apply."
                      )}
                    >
                      {p.enabled?"Disable":"Enable"} Firebase archives
                    </button>
                  ):(
                    <Link
                      className="text-cyan-200 underline"
                      href="/admin-portal/infrastructure"
                    >
                      Manage offsite storage
                    </Link>
                  )}

                </article>
              ))}

            </div>

            <form
              className="flex flex-wrap gap-2"

              onSubmit={e=>{
                e.preventDefault();

                const form=new FormData(e.currentTarget);

                const job=String(
                  form.get("job")??""
                ).trim();

                const provider=form.get("provider") as Provider;

                if(!view.providers.some(
                  p=>p.provider===provider&&p.ready
                ))return;

                void run(
                  "",
                  {
                    action:"queue",
                    job,
                    provider
                  },
                  "Copy "+job+" to "+names[provider]+
                    "? Storage charges may apply."
                );
              }}
            >

              <input
                name="job"
                required
                maxLength={100}
                className={field}
                aria-label="Build ID"
                placeholder="Completed website build ID"
              />

              <select
                name="provider"
                className={field}
                aria-label="Archive destination"
                required
              >
                <option value="">
                  Choose destination
                </option>

                {view.providers
                  .filter(p=>p.ready)
                  .map(p=>(
                    <option
                      value={p.provider}
                      key={p.provider}
                    >
                      {names[p.provider]}
                    </option>
                  ))}
              </select>

              <button className={btn}>
                Queue archive copy
              </button>

            </form>

            {!view.rows.length&&(
              <p>No migration jobs on this page.</p>
            )}

            {view.rows.map(r=>(
              <article
                className="space-y-2 break-words border-t border-white/20 pt-3"
                key={r.id}
              >
                <h3>
                  {r.job} · {r.mode} · {names[r.provider]} · {r.status}
                </h3>

                <p>
                  {date(r.at)} · Attempts {r.attempts} · {bytes(r.bytes)}
                </p>

                {r.verifiedAt&&(
                  <p>
                    Last successful recheck · {date(r.verifiedAt)}
                  </p>
                )}

                {r.retry&&(
                  <button
                    className={btn}

                    onClick={()=>run(
                      "",
                      {
                        action:"retry",
                        id:r.id
                      },
                      "Retry "+r.job+"?"
                    )}
                  >
                    Retry
                  </button>
                )}

                {r.status==="verified"&&(
                  <button
                    className={btn}

                    onClick={()=>run(
                      cursor,
                      {
                        action:"verify",
                        id:r.id
                      },
                      "Read and compare "+r.job+
                        " with the original package?"
                    )}
                  >
                    Verify again
                  </button>
                )}

              </article>
            ))}

            {cursor&&(
              <button
                className={btn}
                onClick={()=>run("")}
              >
                Latest
              </button>
            )}

            {view.next&&(
              <button
                className={btn}
                onClick={()=>run(view.next)}
              >
                Next page
              </button>
            )}

          </>
        )}

      </fieldset>

    </details>
  );
}

export default function StorageLayout({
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
        <Archives user={user} key={user.uid}/>
      )}

      {children}
    </>
  );
}
