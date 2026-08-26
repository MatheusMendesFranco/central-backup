-- Central CRM — base PostgreSQL/Supabase multiempresa.
-- Execute pelo Supabase CLI ou pelo serviço de migrations, nunca pelo navegador.

create extension if not exists pgcrypto;
create extension if not exists citext;
create schema if not exists private;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email citext not null unique,
  display_name text not null default '',
  avatar_url text not null default '',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug citext not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,62}$'),
  status text not null default 'Ativa' check (status in ('Ativa', 'Suspensa', 'Arquivada')),
  plan text not null default 'Essencial',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.organization_members (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  user_email citext not null,
  display_name text not null default '',
  role text not null default 'Vendedor' check (role in ('Administrador', 'Vendedor', 'Visualizador')),
  permissions jsonb not null default '[]'::jsonb check (jsonb_typeof(permissions) = 'array'),
  status text not null default 'Ativo' check (status in ('Ativo', 'Inativo')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (organization_id, user_email),
  unique nulls not distinct (organization_id, user_id)
);

create index if not exists organization_members_user_id_idx on public.organization_members(user_id) where status = 'Ativo';
create index if not exists organization_members_email_idx on public.organization_members(user_email);

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.platform_admins pa where pa.user_id = auth.uid()
  );
$$;

create or replace function public.is_org_member(target_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_platform_admin() or exists (
    select 1
    from public.organization_members om
    where om.organization_id = target_organization_id
      and om.user_id = auth.uid()
      and om.status = 'Ativo'
  );
$$;

create or replace function public.has_org_permission(target_organization_id uuid, requested_permission text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_platform_admin() or exists (
    select 1
    from public.organization_members om
    where om.organization_id = target_organization_id
      and om.user_id = auth.uid()
      and om.status = 'Ativo'
      and (
        om.role = 'Administrador'
        or om.permissions ? requested_permission
        or om.permissions ? '*'
      )
  );
$$;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name, avatar_url)
  values (
    new.id,
    coalesce(new.email, new.id::text || '@pending.local'),
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(coalesce(new.email, ''), '@', 1)),
    coalesce(new.raw_user_meta_data ->> 'avatar_url', '')
  )
  on conflict (id) do update
    set email = excluded.email,
        display_name = excluded.display_name,
        avatar_url = excluded.avatar_url,
        updated_at = timezone('utc', now());

  update public.organization_members
  set user_id = new.id,
      updated_at = timezone('utc', now())
  where user_email = new.email
    and user_id is null;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert or update of email, raw_user_meta_data on auth.users
for each row execute procedure public.handle_new_auth_user();

create table if not exists public.pipeline_stages (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  position integer not null check (position >= 0),
  color text not null default '#6d5dfc' check (color ~ '^#[0-9a-fA-F]{6}$'),
  probability integer not null default 0 check (probability between 0 and 100),
  outcome text not null default 'open' check (outcome in ('open', 'won', 'lost')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (organization_id, name),
  unique (organization_id, position)
);

create table if not exists public.products (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  category text not null default 'Sem categoria',
  description text not null default '',
  price numeric(14,2) not null default 0,
  minimum_price numeric(14,2) not null default 0,
  cost numeric(14,2) not null default 0,
  status text not null default 'Ativo',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.leads (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  company text not null default '',
  phone text not null default '',
  whatsapp text not null default '',
  email citext,
  instagram text not null default '',
  site text not null default '',
  city text not null default '',
  segment text not null default '',
  source text not null default 'Indicação',
  product_interest text not null default '',
  responsible_user_id uuid references auth.users(id) on delete set null,
  responsible_name text not null default '',
  status text not null default 'Novo',
  pipeline_stage_id bigint references public.pipeline_stages(id) on delete set null,
  probability integer not null default 0 check (probability between 0 and 100),
  potential_value numeric(14,2) not null default 0,
  first_contact date,
  last_contact date,
  next_followup date,
  whatsapp_contacted_at timestamptz,
  whatsapp_last_message_at timestamptz,
  whatsapp_message_count integer not null default 0 check (whatsapp_message_count >= 0),
  lost_reason text not null default '',
  notes text not null default '',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists leads_org_stage_idx on public.leads(organization_id, pipeline_stage_id);
create index if not exists leads_org_followup_idx on public.leads(organization_id, next_followup);
create index if not exists leads_org_whatsapp_idx on public.leads(organization_id, whatsapp) where whatsapp <> '';

create table if not exists public.lead_import_batches (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  file_name text not null default 'Colagem manual',
  source text not null default 'Colagem',
  imported_by uuid references auth.users(id) on delete set null,
  total_rows integer not null default 0,
  imported_rows integer not null default 0,
  duplicate_rows integer not null default 0,
  skipped_rows integer not null default 0,
  error_rows integer not null default 0,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.imported_leads (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  batch_id bigint references public.lead_import_batches(id) on delete set null,
  pipeline_lead_id bigint references public.leads(id) on delete set null,
  name text not null default '',
  company text not null default '',
  niche_name text not null default 'Sem nicho',
  phone text not null default '',
  whatsapp text not null default '',
  email citext,
  city text not null default '',
  source text not null default 'Importação',
  responsible_name text not null default '',
  contact_status text not null default 'Não contatado',
  product_interest text not null default '',
  potential_value numeric(14,2) not null default 0,
  last_contact date,
  next_followup date,
  notes text not null default '',
  custom_fields jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists imported_leads_org_contact_idx on public.imported_leads(organization_id, contact_status);

create table if not exists public.lead_contact_history (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  imported_lead_id bigint not null references public.imported_leads(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  old_status text not null default '',
  new_status text not null,
  note text not null default '',
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.sales (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  lead_id bigint references public.leads(id) on delete set null,
  product_id bigint references public.products(id) on delete set null,
  client text not null,
  product_name text not null,
  seller_user_id uuid references auth.users(id) on delete set null,
  gross_value numeric(14,2) not null default 0,
  discount numeric(14,2) not null default 0,
  final_value numeric(14,2) not null default 0,
  cost numeric(14,2) not null default 0,
  payment_method text not null default 'Pix',
  sale_date date not null default current_date,
  status text not null default 'Pendente',
  notes text not null default '',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.tasks (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  lead_id bigint references public.leads(id) on delete set null,
  title text not null,
  description text not null default '',
  responsible_user_id uuid references auth.users(id) on delete set null,
  due_at timestamptz,
  priority text not null default 'Média',
  status text not null default 'A fazer',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.goals (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  owner_user_id uuid references auth.users(id) on delete set null,
  period_type text not null default 'Mensal',
  revenue_target numeric(14,2) not null default 0,
  sales_target integer not null default 0,
  leads_target integer not null default 0,
  meetings_target integer not null default 0,
  proposals_target integer not null default 0,
  starts_on date,
  ends_on date,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.whatsapp_connections (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  provider text not null check (provider in ('meta_cloud', 'evolution')),
  display_name text not null,
  phone_number_id text not null,
  business_account_id text not null default '',
  api_base_url text not null,
  status text not null default 'Configuração pendente',
  last_checked_at timestamptz,
  last_error text not null default '',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists private.whatsapp_credentials (
  connection_id bigint primary key references public.whatsapp_connections(id) on delete cascade,
  secret_ciphertext bytea not null,
  secret_iv bytea not null,
  key_version integer not null default 1,
  updated_at timestamptz not null default timezone('utc', now())
);

revoke all on schema private from public, anon, authenticated;
revoke all on all tables in schema private from public, anon, authenticated;
grant usage on schema private to service_role;
grant select, insert, update, delete on private.whatsapp_credentials to service_role;

create table if not exists public.whatsapp_messages (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  connection_id bigint not null references public.whatsapp_connections(id) on delete restrict,
  lead_id bigint references public.leads(id) on delete set null,
  imported_lead_id bigint references public.imported_leads(id) on delete set null,
  provider_message_id text not null default '',
  direction text not null check (direction in ('inbound', 'outbound')),
  phone text not null,
  body text not null default '',
  status text not null default 'Pendente',
  sent_by uuid references auth.users(id) on delete set null,
  sent_at timestamptz,
  delivered_at timestamptz,
  read_at timestamptz,
  error text not null default '',
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists whatsapp_messages_org_lead_idx on public.whatsapp_messages(organization_id, lead_id, created_at desc);
create unique index if not exists whatsapp_messages_provider_id_unique on public.whatsapp_messages(connection_id, provider_message_id) where provider_message_id <> '';

create table if not exists public.lead_activities (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  lead_id bigint references public.leads(id) on delete cascade,
  imported_lead_id bigint references public.imported_leads(id) on delete cascade,
  activity_type text not null,
  channel text not null default 'crm',
  actor_user_id uuid references auth.users(id) on delete set null,
  title text not null,
  detail text not null default '',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  check (lead_id is not null or imported_lead_id is not null)
);

create table if not exists public.audit_logs (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity text not null,
  record_id text,
  detail text not null default '',
  created_at timestamptz not null default timezone('utc', now())
);

-- Garante que um estágio ligado a um lead pertença à mesma empresa.
create or replace function public.enforce_lead_stage_tenant()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.pipeline_stage_id is not null and not exists (
    select 1 from public.pipeline_stages ps
    where ps.id = new.pipeline_stage_id
      and ps.organization_id = new.organization_id
  ) then
    raise exception 'pipeline_stage_id pertence a outra organização';
  end if;
  return new;
end;
$$;

drop trigger if exists leads_stage_same_tenant on public.leads;
create trigger leads_stage_same_tenant before insert or update of pipeline_stage_id, organization_id on public.leads
for each row execute procedure public.enforce_lead_stage_tenant();

-- updated_at consistente para tabelas mutáveis.
do $$
declare table_name text;
begin
  foreach table_name in array array[
    'profiles', 'organizations', 'organization_members', 'pipeline_stages', 'products',
    'leads', 'imported_leads', 'sales', 'tasks', 'goals', 'whatsapp_connections'
  ] loop
    execute format('drop trigger if exists set_%I_updated_at on public.%I', table_name, table_name);
    execute format('create trigger set_%I_updated_at before update on public.%I for each row execute procedure public.set_updated_at()', table_name, table_name);
  end loop;
end;
$$;

alter table public.profiles enable row level security;
alter table public.platform_admins enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;

drop policy if exists profiles_read_self on public.profiles;
create policy profiles_read_self on public.profiles for select to authenticated using (id = auth.uid());
drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
drop policy if exists platform_admins_read_self on public.platform_admins;
create policy platform_admins_read_self on public.platform_admins for select to authenticated using (user_id = auth.uid());
drop policy if exists organizations_member_read on public.organizations;
create policy organizations_member_read on public.organizations for select to authenticated using (public.is_org_member(id));
drop policy if exists organizations_platform_write on public.organizations;
create policy organizations_platform_write on public.organizations for all to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
drop policy if exists organization_members_read on public.organization_members;
create policy organization_members_read on public.organization_members for select to authenticated using (user_id = auth.uid() or public.has_org_permission(organization_id, 'users:read'));
drop policy if exists organization_members_insert on public.organization_members;
create policy organization_members_insert on public.organization_members for insert to authenticated with check (public.has_org_permission(organization_id, 'users:write'));
drop policy if exists organization_members_update on public.organization_members;
create policy organization_members_update on public.organization_members for update to authenticated using (public.has_org_permission(organization_id, 'users:write')) with check (public.has_org_permission(organization_id, 'users:write'));
drop policy if exists organization_members_delete on public.organization_members;
create policy organization_members_delete on public.organization_members for delete to authenticated using (public.has_org_permission(organization_id, 'users:write'));

-- RLS uniforme: nenhuma consulta a dados comerciais funciona sem vínculo ativo.
do $$
declare spec record;
begin
  for spec in
    select * from (values
      ('pipeline_stages', 'pipeline:write', 'pipeline:write'),
      ('products', 'commercial:write', 'commercial:delete'),
      ('leads', 'commercial:write', 'commercial:delete'),
      ('lead_import_batches', 'commercial:write', 'commercial:delete'),
      ('imported_leads', 'commercial:write', 'commercial:delete'),
      ('lead_contact_history', 'commercial:write', 'commercial:delete'),
      ('sales', 'commercial:write', 'commercial:delete'),
      ('tasks', 'commercial:write', 'commercial:delete'),
      ('goals', 'commercial:write', 'commercial:delete'),
      ('whatsapp_connections', 'whatsapp:settings', 'whatsapp:settings'),
      ('whatsapp_messages', 'whatsapp:write', 'whatsapp:settings'),
      ('lead_activities', 'commercial:write', 'commercial:delete'),
      ('audit_logs', 'commercial:write', 'commercial:delete')
    ) as rules(table_name, write_permission, delete_permission)
  loop
    execute format('alter table public.%I enable row level security', spec.table_name);
    execute format('drop policy if exists tenant_read on public.%I', spec.table_name);
    execute format('create policy tenant_read on public.%I for select to authenticated using (public.is_org_member(organization_id))', spec.table_name);
    execute format('drop policy if exists tenant_insert on public.%I', spec.table_name);
    execute format('create policy tenant_insert on public.%I for insert to authenticated with check (public.has_org_permission(organization_id, %L))', spec.table_name, spec.write_permission);
    execute format('drop policy if exists tenant_update on public.%I', spec.table_name);
    execute format('create policy tenant_update on public.%I for update to authenticated using (public.has_org_permission(organization_id, %L)) with check (public.has_org_permission(organization_id, %L))', spec.table_name, spec.write_permission, spec.write_permission);
    execute format('drop policy if exists tenant_delete on public.%I', spec.table_name);
    execute format('create policy tenant_delete on public.%I for delete to authenticated using (public.has_org_permission(organization_id, %L))', spec.table_name, spec.delete_permission);
  end loop;
end;
$$;

revoke all on function public.is_platform_admin() from public, anon;
revoke all on function public.is_org_member(uuid) from public, anon;
revoke all on function public.has_org_permission(uuid, text) from public, anon;
grant execute on function public.is_platform_admin() to authenticated, service_role;
grant execute on function public.is_org_member(uuid) to authenticated, service_role;
grant execute on function public.has_org_permission(uuid, text) to authenticated, service_role;

-- O primeiro superadministrador deve ser promovido por migration/SQL usando service_role:
-- insert into public.platform_admins(user_id) values ('UUID_DO_USUARIO');

