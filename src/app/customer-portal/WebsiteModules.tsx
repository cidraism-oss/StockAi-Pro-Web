"use client";

import {
  useEffect,
  useState
} from "react";

import type {
  User
} from "firebase/auth";

import {
  usePortalUser,
  useProjects,
  portal,
  input,
  button
} from "@/lib/websitePortal";

type View={
  request:string|null;

  reviewId:string;

  eligible:string[];

  selected:string[];

  expected:string|null;

  prepared:boolean;

  enabled:Record<string,boolean>;

  version:number;
};

type RequestRow={
  id:string;

  owner:string;

  project:string;

  reviewId:string;

  selected:string[];
};

const call=(
  user:User,
  data:object
)=>
  portal(
    user,
    "/website-modules",
    data
  );

const error=(e:unknown)=>
  e instanceof Error
    ?e.message
    :"Refresh and try again.";

function Inbox({
  user
}:{
  user:User
}){
  const [rows,set]=useState<RequestRow[]>([]);

  const [msg,say]=useState("");

  const [busy,lock]=useState(false);

  async function run(
    row?:RequestRow,

    action=""
  ){
    if(
      busy||

      row&&!confirm(
        action+
        " · "+
        row.project+
        " · "+
        row.selected.join(", ")+
        "?"
      )
    )return;

    lock(true);

    try{
      if(row){
        await call(user,{
          action,

          reviewId:row.reviewId,

          expected:row.id,

          confirmed:true
        });
      }

      const data=await call(user,{
        action:"inbox"
      });

      set(data.requests);

      say(
        data.requests.length
          ?"Up to 30 pending selections"
          :"No pending selections."
      );

    }catch(e){
      say(error(e));

    }finally{
      lock(false);
    }
  }

  return (
    <fieldset
      disabled={busy}
      className="space-y-3"
    >
      <button
        className={button}
        onClick={()=>run()}
      >
        Load approval requests
      </button>

      <p role="status">
        {msg}
      </p>

      {rows.map(r=>(
        <article
          key={r.id}
          className="break-all border-t border-white/20 py-3"
        >
          <p>
            {r.owner} · {r.project}
          </p>

          <p>
            Release · {r.reviewId}
          </p>

          <p className="my-2">
            {r.selected.join(", ")}
          </p>

          <button
            className={button}
            onClick={()=>run(r,"approve")}
          >
            Approve
          </button>

          <button
            className="ml-4 underline"
            onClick={()=>run(r,"dismiss")}
          >
            Dismiss
          </button>
        </article>
      ))}
    </fieldset>
  );
}

function Site({
  user,
  project
}:{
  user:User;
  project:string;
}){
  const [view,set]=useState<View>();

  const [chosen,select]=useState<string[]>([]);

  const [msg,say]=useState("");

  const [busy,lock]=useState(false);

  async function run(
    action="status",

    id=""
  ){
    if(busy)return;

    lock(true);

    try{
      const body={
        project,

        reviewId:view?.reviewId,

        selected:chosen
      };

      let note="";

      if(action==="request"){
        const preview=await call(user,{
          ...body,

          action:"preview"
        });

        if(!confirm(
          "Submit or replace the approval request for "+
          chosen.join(", ")+
          "? Approval fixes this selection for the release."
        ))return;

        await call(user,{
          ...body,

          action,

          expected:preview.releaseDigest,

          confirmed:true
        });

        note=
          "Request submitted. Refresh after review.";

      }else if(
        view&&
        action!=="status"
      ){
        const enabled=!view.enabled[id];

        if(!confirm(
          action==="prepare"

            ?"Prepare approved modules with switches off?"

            :(
              enabled
                ?"Enable "
                :"Disable "
            )+
            id+
            "? Stored records will remain."
        ))return;

        await call(user,{
          ...body,

          action,

          id,

          enabled,

          expected:view.expected,

          version:view.version,

          confirmed:true
        });

        note="Saved.";
      }

      const data:View=await call(user,{
        project,

        action:"status"
      });

      set(data);

      select(data.selected);

      say(note);

    }catch(e){
      say(error(e));

    }finally{
      lock(false);
    }
  }

  return (
    <fieldset
      disabled={busy}
      className="space-y-3"
    >

      <button
        className={button}
        onClick={()=>run()}
      >
        Load or refresh modules
      </button>

      <p role="status">
        {msg}
      </p>

      {view&&(
        <>
          {!view.expected&&view.request&&(
            <p>
              Last request · {view.request}
            </p>
          )}

          <p>
            {view.prepared
              ?"Manage approved modules. Base features must also be enabled."

              :view.expected
                ?"Selection approved. Prepare it to access switches."

                :"Choose all modules for this release. Only compatible options are shown."}
          </p>

          <div className="grid gap-2 sm:grid-cols-2">

            {(
              view.expected
                ?view.selected
                :view.eligible
            ).map(id=>(
              <label
                key={id}
                className="flex items-center gap-3 rounded-xl border border-white/20 p-3 capitalize"
              >

                <input
                  type="checkbox"

                  checked={
                    view.prepared
                      ?!!view.enabled[id]
                      :chosen.includes(id)
                  }

                  disabled={
                    !!view.expected&&
                    !view.prepared
                  }

                  onChange={()=>{
                    if(view.prepared){
                      void run("toggle",id);

                    }else{
                      select(old=>
                        old.includes(id)

                          ?old.filter(k=>k!==id)

                          :[...old,id]
                      );
                    }
                  }}
                />

                {id}
              </label>
            ))}

          </div>

          {!view.prepared&&(
            <button
              className={button}

              disabled={!chosen.length}

              onClick={()=>run(
                view.expected
                  ?"prepare"
                  :"request"
              )}
            >
              {view.expected
                ?"Prepare modules"
                :"Request approval"}
            </button>
          )}
        </>
      )}

    </fieldset>
  );
}

function Projects({
  user
}:{
  user:User
}){
  const {
    projects,
    error
  }=useProjects(user);

  const [
    project,
    choose
  ]=useState("");

  return (
    <>
      <select
        className={input}

        aria-label="Live project"

        value={project}

        onChange={e=>choose(e.target.value)}
      >

        <option value="">
          Choose a live website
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

      {error&&(
        <p>{error}</p>
      )}

      {project&&(
        <Site
          key={project}

          user={user}

          project={project}
        />
      )}
    </>
  );
}

function Panel({
  user
}:{
  user:User
}){
  const [admin,set]=useState<boolean>();

  const [msg,say]=useState(
    "Checking access…"
  );

  useEffect(()=>{
    let active=true;

    call(user,{
      action:"role"
    })
      .then(d=>{
        if(active)set(d.admin);
      })
      .catch(e=>{
        if(active)say(error(e));
      });

    return ()=>{
      active=false;
    };

  },[user]);

  return admin===undefined
    ?<p>{msg}</p>

    :admin
      ?<Inbox user={user}/>

      :<Projects user={user}/>;
}

export default function WebsiteModules(){
  const user=usePortalUser();

  const [open,show]=useState(false);

  return user?(
    <details
      className="mx-auto max-w-6xl space-y-4 px-6 py-3 print:hidden"

      onToggle={e=>show(e.currentTarget.open)}
    >

      <summary className="cursor-pointer font-semibold text-cyan-200">
        Advanced website modules
      </summary>

      {open&&(
        <Panel
          key={user.uid}

          user={user}
        />
      )}

    </details>
  ):null;
}
