"use client";

import {
  useState
} from "react";

import type {
  User
} from "firebase/auth";

import {
  usePortalUser,
  button,
  input
} from "@/lib/websitePortal";

type Row={
  id:string;

  owner:string;

  project:string;

  service:string;

  topic:string;

  host:string;

  version:number;

  admin:boolean;

  customer:boolean;

  changed:boolean;
};

function Connections({
  user
}:{
  user:User;
}){
  const [rows,set]=useState<Row[]>([]);

  const [busy,lock]=useState(false);

  const [msg,say]=useState("");

  const [reason,choose]=useState("");

  async function run(
    row?:Row
  ){
    if(
      busy||

      row&&(
        !reason||

        !confirm(
          (
            row.admin
              ?"Disable "
              :"Authorise "
          )+
          row.host+
          " for "+
          row.project+
          "? Customer activation will reset."
        )
      )
    )return;

    lock(true);

    const request=async(
      body?:object
    )=>{
      const res=await fetch(
        "/api/admin/website-integrations/connections",

        {
          method:body?"POST":"GET",

          cache:"no-store",

          redirect:"error",

          headers:{
            Authorization:
              "Bearer "+await user.getIdToken(),

            "Content-Type":
              "application/json"
          },

          body:body
            ?JSON.stringify(body)
            :undefined
        }
      );

      const data=await res.json();

      if(!res.ok){
        throw Error(
          data.error||
          "Check verified owner access."
        );
      }

      return data;
    };

    try{
      if(row){
        await request({
          id:row.id,

          enabled:!row.admin,

          version:row.version,

          reason,

          confirmed:true
        });
      }

      const data=await request();

      set(data.rows);

      choose("");

      say(
        data.rows.length
          ?"Settings refreshed."
          :"No configured destinations."
      );

    }catch(e){
      say(
        e instanceof Error
          ?e.message
          :"Refresh before retrying."
      );

    }finally{
      lock(false);
    }
  }

  return (
    <details className="glass-panel mx-auto my-4 max-w-6xl space-y-3 p-5">

      <summary className="cursor-pointer font-semibold">
        External event connections
      </summary>

      <p>
        Both platform and customer approval are required.
        Disable and reauthorise changed connections.
      </p>

      <fieldset
        disabled={busy}
        className="space-y-3"
      >

        <button
          className={button}

          onClick={()=>run()}
        >
          Refresh connections
        </button>

        <p role="status">
          {msg}
        </p>

        <select
          className={input}

          aria-label="Reason"

          value={reason}

          onChange={e=>choose(e.target.value)}
        >

          <option value="">
            Select a reason for the change
          </option>

          {[
            "commissioning",
            "maintenance",
            "capacity",
            "cost",
            "incident",
            "rollback"
          ].map(r=>(
            <option key={r}>
              {r}
            </option>
          ))}

        </select>

        {rows.map(r=>(
          <article
            key={r.id}

            className="space-y-2 break-all border-t border-white/20 pt-3"
          >

            <h3>
              {r.service} · {r.host}
            </h3>

            <p>
              {r.owner} · {r.project}
            </p>

            <p>
              {r.topic} · {
                r.changed
                  ?"Configuration changed"

                  :!r.admin
                    ?"Disabled"

                    :r.customer
                      ?"Both approved"
                      :"Awaiting customer"
              }
            </p>

            <p>
              Receipt endpoint · /api/webhooks/integrations/{r.id}
            </p>

            <button
              className={button}

              disabled={!reason}

              onClick={()=>run(r)}
            >
              {r.admin
                ?"Disable"
                :"Authorise"}
            </button>

          </article>
        ))}

      </fieldset>

    </details>
  );
}

export default function Layout({
  children
}:{
  children:React.ReactNode;
}){
  const user=usePortalUser();

  return (
    <>
      {user&&(
        <Connections
          key={user.uid}

          user={user}
        />
      )}

      {children}
    </>
  );
}
