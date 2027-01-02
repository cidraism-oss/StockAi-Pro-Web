"use client";

import {
  useRef,
  useState
} from "react";

import type {
  User
} from "firebase/auth";

import Link from "next/link";

import {
  forms,
  formData
} from "@/lib/advanced/moduleForms";

import type {
  WebsiteModule
} from "@/lib/websiteModules";

import {
  button,
  input,
  portal,
  usePortalUser,
  useProjects
} from "@/lib/websitePortal";

const hints:Record<string,string>={
  lessons:
    "Lesson title | Lesson text",

  dishes:
    "Dish name | Price",

  stages:
    "Step name | role_code",

  closing:
    "Closing time (SAST)",

  price:
    "Price in rand or Namibian dollars"
};

function Field({
  name,
  id
}:{
  name:string;

  id:WebsiteModule;
}){
  const options=
    name==="currency"
      ?["ZAR","NAD"]

      :name==="category"
        ?[
          "property",
          "vehicle",
          "service",
          "product"
        ]
        :null;

  const lines=[
    "lessons",
    "dishes",
    "stages"
  ].includes(name);

  return (
    <label className="block space-y-1">

      <span>
        {hints[name]??name}
        {lines?" · one per line":""}
      </span>

      {options?(
        <select
          className={input}
          name={name}
        >
          {options.map(v=>(
            <option key={v}>
              {v}
            </option>
          ))}
        </select>

      ):lines||name==="description"?(
        <textarea
          required
          className={input}
          name={name}
          rows={4}
        />

      ):(
        <input
          className={input}

          name={name}

          required={
            !(
              name==="price"&&
              id==="listings"
            )
          }

          type={
            name==="closing"
              ?"datetime-local"

              :name==="days"
                ?"number"
                :"text"
          }
        />
      )}

    </label>
  );
}

type Site={
  reviewId:string;

  enabled:Record<string,boolean>;
};

type Row={
  id:string;

  data:Record<string,unknown>;
};

function Records({
  user,
  project,
  site,
  id
}:{
  user:User;

  project:string;

  site:Site;

  id:WebsiteModule;
}){
  const spec=forms[id];

  const pending=useRef<{
    key:string;

    signature:string;
  }|null>(null);

  const [busy,lock]=useState(false);

  const [msg,say]=useState("");

  const [rows,set]=useState<Row[]>([]);

  const [next,page]=useState("");

  async function run(
    after?:string,

    form?:HTMLFormElement
  ){
    if(busy)return;

    lock(true);

    try{
      const body={
        project,

        reviewId:site.reviewId,

        record:spec.record
      };

      let extra:object={
        action:"list",

        after
      };

      if(form){
        const data=new FormData(form);

        const signature=JSON.stringify(
          [...data.entries()]
        );

        if(
          pending.current?.signature!==
          signature
        ){
          pending.current={
            signature,

            key:Array.from(
              crypto.getRandomValues(
                new Uint8Array(32)
              ),

              b=>b.toString(16).padStart(2,"0")
            ).join("")
          };
        }

        const key=pending.current.key;

        extra={
          action:"create",

          requestId:key,

          data:formData(
            id,
            data,
            key
          )
        };
      }

      const res=await fetch(
        "/api/website-modules/"+id,

        {
          method:"POST",

          cache:"no-store",

          redirect:"error",

          headers:{
            "Content-Type":"application/json",

            Authorization:
              "Bearer "+await user.getIdToken()
          },

          body:JSON.stringify({
            ...body,
            ...extra
          })
        }
      );

      const result=await res.json();

      if(!res.ok){
        throw Error(
          result.message||
          "Request failed."
        );
      }

      if(form){
        pending.current=null;

        form.reset();

        set([]);

        page("");

        say(
          "Saved · "+result.id
        );

      }else{
        set(result.rows);

        page(result.next??"");

        say(
          result.rows.length
            ?""
            :"No records."
        );
      }

    }catch(e){
      say(
        e instanceof Error
          ?e.message
          :"Please retry."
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

      {spec.fields.length>0&&(
        <form
          className="space-y-3"

          onSubmit={e=>{
            e.preventDefault();

            void run(
              undefined,
              e.currentTarget
            );
          }}
        >

          {spec.fields.map(name=>(
            <Field
              key={name}

              name={name}

              id={id}
            />
          ))}

          {[
            "memberships",
            "marketplace"
          ].includes(id)&&(
            <p>
              New entries start inactive.
            </p>
          )}

          <button className={button}>
            Save new record
          </button>

        </form>
      )}

      {id==="reservations"&&(
        <Link
          className="underline"
          href="/book/manage"
        >
          Manage bookings
        </Link>
      )}

      <button
        className={button}

        onClick={()=>run()}
      >
        Load records
      </button>

      <p
        role="status"
        className="break-all"
      >
        {msg}
      </p>

      {rows.map(({
        id:key,
        data:d
      })=>(
        <article
          key={key}
          className="break-words border-t border-white/20 py-2"
        >
          <strong>
            {String(
              d.title??
              d.name??
              d.resource??
              d.brief??
              spec.label
            )}
          </strong>

          <p>
            {String(
              d.state??
              d.status??
              (
                typeof d.active==="boolean"
                  ?(
                    d.active
                      ?"Active"
                      :"Inactive"
                  )
                  :""
              )
            )}
          </p>

          <small className="break-all">
            {key}
          </small>
        </article>
      ))}

      {next&&(
        <button
          className={button}

          onClick={()=>run(next)}
        >
          Next page
        </button>
      )}

    </fieldset>
  );
}

function Dashboard({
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
    site,
    set
  ]=useState<Site>();

  const [
    msg,
    say
  ]=useState("");

  const [
    busy,
    lock
  ]=useState(false);

  const [
    id,
    select
  ]=useState<WebsiteModule>();

  async function load(
    value:string
  ){
    choose(value);

    set(undefined);

    select(undefined);

    say("");

    if(!value)return;

    lock(true);

    try{
      const data=await portal(
        user,

        "/website-modules",

        {
          project:value,

          action:"status"
        }
      );

      if(
        data.prepared&&

        Object.values(
          data.enabled
        ).includes(true)
      ){
        set(data);

      }else{
        say(
          "Enable a module in Advanced website modules above."
        );
      }

    }catch(e){
      say(
        e instanceof Error
          ?e.message
          :"Check project access."
      );

    }finally{
      lock(false);
    }
  }

  return (
    <section className="glass-panel mx-auto my-6 max-w-3xl space-y-4 p-6">

      <h1 className="text-2xl font-bold">
        Website records
      </h1>

      <select
        className={input}

        disabled={busy}

        value={project}

        aria-label="Website"

        onChange={e=>load(e.target.value)}
      >

        <option value="">
          Choose a live website
        </option>

        {projects.map(p=>(
          <option
            value={p.id}
            key={p.id}
          >
            {p.title}
          </option>
        ))}

      </select>

      {project&&(
        <button
          disabled={busy}

          onClick={()=>load(project)}

          className="underline"
        >
          Refresh modules
        </button>
      )}

      <p role="status">
        {error||msg}
      </p>

      {site&&(
        <div className="flex flex-wrap gap-2">

          {(
            Object.keys(forms) as WebsiteModule[]
          )
            .filter(k=>site.enabled[k])

            .map(k=>(
              <button
                className={button}

                key={k}

                aria-pressed={id===k}

                onClick={()=>select(k)}
              >
                {forms[k].label}
              </button>
            ))}

        </div>
      )}

      {site&&id&&(
        <Records
          key={project+id}

          user={user}

          project={project}

          site={site}

          id={id}
        />
      )}

    </section>
  );
}

export default function Page(){
  const user=usePortalUser();

  return user?(
    <Dashboard
      key={user.uid}

      user={user}
    />
  ):(
    <p>
      Sign in to manage website records.
    </p>
  );
}
