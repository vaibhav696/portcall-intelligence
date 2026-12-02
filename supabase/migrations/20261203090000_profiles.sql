-- PortCall Intelligence: user profiles for Supabase Auth.
--
-- Run once in the Supabase project: SQL Editor → New query → paste this file → Run.
-- (Or `supabase db push` with the Supabase CLI.) Safe to run again.
--
-- A profile row is created automatically when someone signs up, from the name,
-- organisation and role they entered on the sign-up form. Users can read and edit
-- only their own profile. They choose their own role: anyone can become Port Authority.
-- To move to approved roles later, remove `role` from the column grant below and let
-- an admin set it.

create table if not exists public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  email        text not null,
  full_name    text not null check (char_length(full_name) between 1 and 120),
  organisation text not null check (char_length(organisation) between 1 and 160),
  role         text not null default 'shipping_agent'
               check (role in ('port_authority', 'shipping_agent', 'terminal_operator', 'marine')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

comment on table public.profiles is 'PortCall Intelligence user profile and role, one row per auth user.';

alter table public.profiles enable row level security;

drop policy if exists "Users read their own profile" on public.profiles;
create policy "Users read their own profile" on public.profiles
  for select to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "Users update their own profile" on public.profiles;
create policy "Users update their own profile" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- No insert or delete from the app: rows come from the sign-up trigger and go with the user.
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (full_name, organisation, role) on public.profiles to authenticated;

-- Create the profile when a user signs up.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  insert into public.profiles (id, email, full_name, organisation, role)
  values (
    new.id,
    coalesce(new.email, ''),
    left(coalesce(nullif(trim(meta ->> 'full_name'), ''), split_part(coalesce(new.email, 'user'), '@', 1)), 120),
    left(coalesce(nullif(trim(meta ->> 'organisation'), ''), 'Not given'), 160),
    case when meta ->> 'role' in ('port_authority', 'shipping_agent', 'terminal_operator', 'marine')
         then meta ->> 'role' else 'shipping_agent' end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Keep updated_at current.
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists profiles_touch_updated_at on public.profiles;
create trigger profiles_touch_updated_at
  before update on public.profiles
  for each row execute function public.touch_updated_at();
