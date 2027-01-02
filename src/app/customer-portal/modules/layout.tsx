"use client";

import {
  useState
} from "react";

import type {
  User
} from "firebase/auth";

import {
  button,
  input,
  portal,
  usePortalUser,
  useProjects
} from "@/lib/websitePortal";

type Row={
  id:string;

  service:string;

  topic:string;

  host:string;

  version:number;

  approved:boolean;

  enabled:boolean;
};

function Panel({
  user
}:{
  user:User;
}){
  const {
    projects,
    error
  }=useProjects(user);

  const [
    project,
    choose
  ]=useState("");

  const [
    rows,
    set
  ]=useState<Row[]>([]);

  const [
    busy,
    lock
  ]=useState(false);

  const [
    msg,
    say
  ]=useState("");

  async function run(
    site:string,

    row?:Row
  ){
    if(
      busy||

      row&&!confirm(
        (
          row.enabled
            ?"Stop sending "
            :"Send "
        )+

        row.topic+

        " notifications to "+

        row.host+

        "? Changes invalidate queued events. Provider charges may apply."
      )
    )return;

    choose(site);

    set([]);

    say("");

    if(!site)return;

    lock(true);

    try{
      if(row){
        await portal(
          user,

          "/integrations",

          {
            action:"toggle",

            project:site,

            id:row.id,

            version:row.version,

            enabled:!row.enabled,

            confirmed:true
          }
        );
      }

      const result=await portal(
        user,

        "/integrations",

        {
          action:"status",

          project:site
        }
      );

      set(result.rows);

      say(
        result.rows.length
          ?"Settings refreshed."
          :"No configured connections for this website."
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
    <fieldset
      disabled={busy}

      className="space-y-3"
    >

      <p>
        Notifications include an event ID,
        topic, reference and timestamp.
      </p>

      <select
        value={project}

        className={input}

        aria-label="Website for connections"

        onChange={e=>run(e.target.value)}
      >

        <option value="">
          Choose a website
        </option>

        {projects.map(p=>(
          <option
            key={p.id}

            value={p.id}
          >
            {p.title}
          </option>
        ))}

      </select>

      {project&&(
        <button
          className="underline"

          onClick={()=>run(project)}
        >
          Refresh connections
        </button>
      )}

      <p role="status">
        {error||msg}
      </p>

      {rows.map(r=>(
        <article
          key={r.id}

          className="space-y-2 break-words border-t border-white/20 pt-3"
        >

          <h3>
            {r.service} · {r.host}
          </h3>

          <p>
            {r.topic} · {
              !r.approved
                ?"Awaiting platform approval"

                :r.enabled
                  ?"Enabled"
                  :"Off"
            }
          </p>

          <button
            className={button}

            disabled={
              !r.enabled&&
              !r.approved
            }

            onClick={()=>run(project,r)}
          >
            {r.enabled
              ?"Disable"
              :"Enable"}
          </button>

        </article>
      ))}

    </fieldset>
  );
}

export default function Layout({
  children
}:{
  children:React.ReactNode;
}){
  const user=usePortalUser();

  const [
    open,
    show
  ]=useState(false);

  return (
    <>
      {user&&(
        <details
          className="glass-panel mx-auto my-4 max-w-3xl space-y-3 p-5"

          onToggle={e=>
            show(e.currentTarget.open)
          }
        >

          <summary className="cursor-pointer font-semibold">
            Website connections
          </summary>

          {open&&(
            <Panel
              key={user.uid}

              user={user}
            />
          )}

        </details>
      )}

      {children}
    </>
  );
}
