-- 0147 HR module: candidates, filled forms and letters, attachments, help desk, firm policies, address book, assets.
-- Additive only: creates new tables, changes and deletes nothing.
-- Every table has RLS on and no policies, and the Supabase REST roles are revoked: the app reaches them only through
-- DATABASE_URL (which must own the tables), never through the browser.

create table if not exists hr_candidates (
  id uuid primary key default gen_random_uuid(),
  first_name text not null,
  last_name text not null default '',
  phone text,
  email text,
  position text,
  form_data jsonb not null default '{}'::jsonb,
  form_progress integer not null default 0 check (form_progress between 0 and 100),
  form_status text not null default 'draft' check (form_status in ('draft','complete')),
  stage text not null default 'new' check (stage in ('new','shortlisted','hired','rejected')),
  share_token_hash text unique,
  share_token_expires_at timestamptz,
  evaluation jsonb not null default '{}'::jsonb,
  management jsonb not null default '{}'::jsonb,
  created_by_id uuid references employees(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists hr_records (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  employee_id uuid references employees(id) on delete cascade,
  candidate_id uuid references hr_candidates(id) on delete cascade,
  title text not null default '',
  status text not null default 'draft' check (status in ('draft','submitted')),
  data jsonb not null default '{}'::jsonb,
  created_by_id uuid references employees(id) on delete set null,
  updated_by_id uuid references employees(id) on delete set null,
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hr_records_kind_employee_idx on hr_records (kind, employee_id);
create index if not exists hr_records_candidate_idx on hr_records (candidate_id);
-- One onboarding form and one declaration per employee.
create unique index if not exists hr_records_one_per_employee on hr_records (kind, employee_id) where kind in ('onboarding','declaration','person_file');

create table if not exists hr_files (
  id uuid primary key default gen_random_uuid(),
  owner_kind text not null,
  owner_id uuid not null,
  field text not null,
  storage_path text not null,
  file_name text not null,
  mime_type text not null,
  size_bytes integer not null,
  uploaded_by_id uuid references employees(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists hr_files_owner_idx on hr_files (owner_kind, owner_id);

create table if not exists hr_tickets (
  id uuid primary key default gen_random_uuid(),
  number serial not null,
  subject text not null,
  details text not null default '',
  category text not null,
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  status text not null default 'new' check (status in ('new','with_hr','waiting_employee','resolved')),
  requester_id uuid not null references employees(id) on delete cascade,
  assignee_id uuid references employees(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists hr_tickets_requester_idx on hr_tickets (requester_id);
create index if not exists hr_tickets_status_idx on hr_tickets (status);

create table if not exists hr_ticket_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references hr_tickets(id) on delete cascade,
  author_id uuid references employees(id) on delete set null,
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists hr_ticket_messages_ticket_idx on hr_ticket_messages (ticket_id);

create table if not exists hr_policies (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  body text not null default '',
  category text not null default 'firm',
  status text not null default 'draft' check (status in ('draft','published','archived')),
  version integer not null default 1,
  created_by_id uuid references employees(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists hr_policy_signatures (
  id uuid primary key default gen_random_uuid(),
  policy_id uuid not null references hr_policies(id) on delete cascade,
  employee_id uuid not null references employees(id) on delete cascade,
  version integer not null,
  signed_name text not null,
  signed_at timestamptz not null default now()
);
create unique index if not exists hr_policy_signatures_once on hr_policy_signatures (policy_id, employee_id, version);

create table if not exists hr_contacts (
  id uuid primary key default gen_random_uuid(),
  type text not null default 'resource' check (type in ('resource','vendor','consultant')),
  company_name text not null default '',
  person_name text not null,
  service text not null default 'Other',
  cell_no text not null default '',
  alternate_no text not null default '',
  email text not null default '',
  notes text not null default '',
  is_archived boolean not null default false,
  created_by_id uuid references employees(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists hr_assets (
  id uuid primary key default gen_random_uuid(),
  seq serial not null,
  code text not null unique,
  asset_name text not null,
  make text not null default '',
  model text not null default '',
  serial_no text not null default '',
  location text not null default '',
  description text not null default '',
  specifications text not null default '',
  warranty_till date,
  under_amc boolean not null default false,
  vendor_name text not null default '',
  issued_to_id uuid references employees(id) on delete set null,
  notes text not null default '',
  username text not null default '',
  password_encrypted text,
  created_by_id uuid references employees(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
declare t text; r text;
begin
  foreach t in array array['hr_candidates','hr_records','hr_files','hr_tickets','hr_ticket_messages','hr_policies','hr_policy_signatures','hr_contacts','hr_assets']
  loop
    execute format('alter table public.%I enable row level security', t);
    foreach r in array array['anon','authenticated']
    loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on table public.%I from %I', t, r);
      end if;
    end loop;
  end loop;
  foreach r in array array['anon','authenticated']
  loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on sequence public.hr_tickets_number_seq from %I', r);
      execute format('revoke all on sequence public.hr_assets_seq_seq from %I', r);
    end if;
  end loop;
end
$$;
