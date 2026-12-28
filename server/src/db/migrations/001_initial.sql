-- Ship It production schema. Apply with Supabase CLI or SQL editor.
create extension if not exists pgcrypto;

create table if not exists public.users (
  id text primary key, email text, name text, avatar_url text,
  auth_provider text not null, provider_user_id text not null, plan_id text not null default 'free',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(auth_provider, provider_user_id)
);
create table if not exists public.connections (
  id text primary key, user_id text not null references public.users(id) on delete cascade,
  type text not null, status text not null, label text, detail text, encrypted_token text,
  config_json jsonb, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(user_id,type)
);
create table if not exists public.projects (
  id text primary key, user_id text not null references public.users(id) on delete cascade,
  name text not null, description text, stack text not null default 'vite-react-supabase',
  repo_owner text, repo_name text, status text not null default 'created',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists idx_projects_user on public.projects(user_id);
create table if not exists public.messages (
  id text primary key, project_id text not null references public.projects(id) on delete cascade,
  role text not null, content text not null, tokens integer not null default 0,
  created_at timestamptz not null default now()
);
create table if not exists public.revisions (
  id text primary key, project_id text not null references public.projects(id) on delete cascade,
  message_id text references public.messages(id) on delete set null, commit_sha text,
  operations_json jsonb, created_at timestamptz not null default now()
);
create table if not exists public.deployments (
  id text primary key, project_id text not null references public.projects(id) on delete cascade,
  provider text not null, external_id text, status text not null, url text, logs_url text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.usage (
  id text primary key, user_id text not null references public.users(id) on delete cascade,
  month text not null, credits_used double precision not null default 0,
  platform_tokens bigint not null default 0, updated_at timestamptz not null default now(),
  unique(user_id,month)
);
create table if not exists public.subscriptions (
  id text primary key, user_id text not null unique references public.users(id) on delete cascade,
  membership_id text, plan_id text not null, status text not null, current_period_end timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.webhook_events (
  id text primary key, provider text not null, event_id text not null, event_type text not null,
  handled boolean not null default false, raw_json jsonb not null,
  created_at timestamptz not null default now(), unique(provider,event_id)
);

-- Platform credentials and runtime metadata. Raw user API keys and Daytona
-- preview tokens are never returned by the dashboard or MCP responses.
create table if not exists public.api_keys (
  id text primary key, user_id text not null references public.users(id) on delete cascade,
  name text not null, prefix text not null, key_hash text not null unique,
  last_used_at timestamptz, created_at timestamptz not null default now(), revoked_at timestamptz
);
create index if not exists idx_api_keys_user on public.api_keys(user_id);
create table if not exists public.project_files (
  project_id text not null references public.projects(id) on delete cascade,
  path text not null, content text not null, updated_at timestamptz not null default now(),
  primary key(project_id,path)
);
create table if not exists public.runtime_instances (
  slot integer primary key, sandbox_id text not null unique, status text not null,
  cpu double precision not null, memory_gb double precision not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  last_active_at timestamptz
);
create table if not exists public.runtime_apps (
  id text primary key, user_id text not null references public.users(id) on delete cascade,
  project_id text not null unique references public.projects(id) on delete cascade,
  slot integer references public.runtime_instances(slot) on delete set null,
  sandbox_id text, process_id text, port integer not null,
  public_token_hash text not null unique, public_token_encrypted text not null,
  preview_base_url text, preview_token_encrypted text, root_path text not null,
  status text not null, last_request_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists idx_runtime_apps_user on public.runtime_apps(user_id);
create index if not exists idx_runtime_apps_slot on public.runtime_apps(slot);
create table if not exists public.build_jobs (
  id text primary key, user_id text not null references public.users(id) on delete cascade,
  project_id text not null references public.projects(id) on delete cascade,
  status text not null, logs text not null default '', exit_code integer,
  billed_seconds integer not null default 0, started_at timestamptz, finished_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists idx_build_jobs_user on public.build_jobs(user_id,created_at desc);
create table if not exists public.build_usage (
  user_id text not null references public.users(id) on delete cascade,
  month text not null, used_seconds integer not null default 0, updated_at timestamptz not null default now(),
  primary key(user_id,month)
);

create or replace function public.shipit_add_usage(p_user_id text,p_month text,p_credits double precision,p_tokens bigint)
returns void language plpgsql security definer set search_path=public as $$
begin
  insert into public.usage(id,user_id,month,credits_used,platform_tokens,updated_at)
  values(gen_random_uuid()::text,p_user_id,p_month,p_credits,p_tokens,now())
  on conflict(user_id,month) do update set
    credits_used=public.usage.credits_used+excluded.credits_used,
    platform_tokens=public.usage.platform_tokens+excluded.platform_tokens,
    updated_at=now();
end; $$;

create or replace function public.shipit_add_build_seconds(p_user_id text,p_month text,p_seconds integer)
returns void language plpgsql security definer set search_path=public as $$
begin
  insert into public.build_usage(user_id,month,used_seconds,updated_at)
  values(p_user_id,p_month,greatest(0,p_seconds),now())
  on conflict(user_id,month) do update set
    used_seconds=public.build_usage.used_seconds+greatest(0,p_seconds),updated_at=now();
end; $$;

-- The service-role key is used only by the trusted backend. RLS stays enabled
-- so the anon/publishable key cannot read platform tables.
do $$ declare t text; begin
  foreach t in array array['users','connections','projects','messages','revisions','deployments','usage','subscriptions','webhook_events','api_keys','project_files','runtime_instances','runtime_apps','build_jobs','build_usage'] loop
    execute format('alter table public.%I enable row level security',t);
  end loop;
end $$;
