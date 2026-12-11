-- ============================================================================
--  AetherForge — shared-world action RPG
--  Tables, RLS, realtime and RPCs used by the Vite client.
--  All objects are namespaced with aeth_ so they can coexist with other apps
--  that live in this Supabase project.
-- ============================================================================

-- ---------------------------------------------------------------- profiles --
create table if not exists public.aeth_profiles (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null unique references auth.users(id) on delete cascade,
  callsign      text not null check (
                  char_length(callsign) between 2 and 16
                  and callsign ~ '^[A-Za-z0-9][A-Za-z0-9 _''-]*$'
                ),
  callsign_lower text generated always as (lower(callsign)) stored unique,
  appearance    jsonb not null default '{}'::jsonb,
  level         int  not null default 1,
  coins_earned  bigint not null default 0,
  monsters_slain bigint not null default 0,
  boss_kills    int  not null default 0,
  duels_won     int  not null default 0,
  title         text not null default 'Wanderer',
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------- presence --
create table if not exists public.aeth_presence (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  profile_id uuid not null references public.aeth_profiles(id) on delete cascade,
  callsign   text not null,
  level      int  not null default 1,
  area       text not null default 'verdant-hollow',
  x          real not null default 0,
  y          real not null default 0,
  facing     real not null default 0,
  hp         int  not null default 100,
  max_hp     int  not null default 100,
  status     text not null default 'wander',   -- wander|helping|downed|duel
  last_seen  timestamptz not null default now()
);

-- ------------------------------------------------------------------- saves --
create table if not exists public.aeth_saves (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  run_id     text not null,
  state      jsonb not null,
  updated_at timestamptz not null default now()
);

-- -------------------------------------------------------------------- chat --
create table if not exists public.aeth_chat (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  callsign   text not null,
  channel    text not null default 'world',     -- world | area | help-<id>
  body       text not null check (char_length(body) between 1 and 240),
  created_at timestamptz not null default now()
);
create index if not exists aeth_chat_channel_time_idx
  on public.aeth_chat (channel, created_at desc);

-- ------------------------------------------------------------ help requests --
create table if not exists public.aeth_help_requests (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users(id) on delete cascade,
  callsign       text not null,
  area           text not null,
  kind           text not null default 'assist' check (kind in ('assist', 'downed')),
  note           text check (char_length(note) <= 160),
  monster        jsonb,
  reward         int not null default 40,
  status         text not null default 'open'
                 check (status in ('open', 'accepted', 'resolved', 'cancelled', 'expired')),
  helper_id      uuid references auth.users(id) on delete set null,
  helper_callsign text,
  created_at     timestamptz not null default now(),
  accepted_at    timestamptz,
  resolved_at    timestamptz,
  expires_at     timestamptz not null default now() + interval '150 seconds'
);
create index if not exists aeth_help_status_idx
  on public.aeth_help_requests (status, created_at desc);

-- ------------------------------------------------------------------- duels --
create table if not exists public.aeth_duels (
  id                  uuid primary key default gen_random_uuid(),
  challenger_id       uuid not null references auth.users(id) on delete cascade,
  challenger_callsign text not null,
  opponent_id         uuid not null references auth.users(id) on delete cascade,
  opponent_callsign   text not null,
  stake               int not null default 0 check (stake between 0 and 1000),
  status              text not null default 'pending'
                      check (status in ('pending', 'accepted', 'resolved', 'declined', 'expired', 'cancelled')),
  challenger_roll     int,
  opponent_roll       int,
  winner_id           uuid,
  created_at          timestamptz not null default now(),
  expires_at          timestamptz not null default now() + interval '60 seconds',
  resolved_at         timestamptz
);
create index if not exists aeth_duels_status_idx
  on public.aeth_duels (status, created_at desc);

-- --------------------------------------------------------------- chronicle --
create table if not exists public.aeth_chronicle (
  id         bigint generated always as identity primary key,
  kind       text not null,          -- boss | duel | help | level | forge
  actor      text not null,
  target     text,
  detail     text not null,
  area       text,
  coins      int,
  created_at timestamptz not null default now()
);
create index if not exists aeth_chronicle_time_idx
  on public.aeth_chronicle (created_at desc);

-- ============================================================================
--  Row level security
-- ============================================================================
alter table public.aeth_profiles      enable row level security;
alter table public.aeth_presence      enable row level security;
alter table public.aeth_saves         enable row level security;
alter table public.aeth_chat          enable row level security;
alter table public.aeth_help_requests enable row level security;
alter table public.aeth_duels         enable row level security;
alter table public.aeth_chronicle     enable row level security;

-- profiles: public read, own write
drop policy if exists aeth_profiles_read on public.aeth_profiles;
create policy aeth_profiles_read on public.aeth_profiles
  for select using (true);
drop policy if exists aeth_profiles_insert on public.aeth_profiles;
create policy aeth_profiles_insert on public.aeth_profiles
  for insert with check (user_id = auth.uid());
drop policy if exists aeth_profiles_update on public.aeth_profiles;
create policy aeth_profiles_update on public.aeth_profiles
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

-- presence: public read (ghost avatars), own write
drop policy if exists aeth_presence_read on public.aeth_presence;
create policy aeth_presence_read on public.aeth_presence
  for select using (true);
drop policy if exists aeth_presence_insert on public.aeth_presence;
create policy aeth_presence_insert on public.aeth_presence
  for insert with check (user_id = auth.uid());
drop policy if exists aeth_presence_update on public.aeth_presence;
create policy aeth_presence_update on public.aeth_presence
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists aeth_presence_delete on public.aeth_presence;
create policy aeth_presence_delete on public.aeth_presence
  for delete using (user_id = auth.uid());

-- saves: private to owner
drop policy if exists aeth_saves_own on public.aeth_saves;
create policy aeth_saves_own on public.aeth_saves
  for select using (user_id = auth.uid());
drop policy if exists aeth_saves_insert on public.aeth_saves;
create policy aeth_saves_insert on public.aeth_saves
  for insert with check (user_id = auth.uid());
drop policy if exists aeth_saves_update on public.aeth_saves;
create policy aeth_saves_update on public.aeth_saves
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

-- chat: public read, own insert
drop policy if exists aeth_chat_read on public.aeth_chat;
create policy aeth_chat_read on public.aeth_chat
  for select using (true);
drop policy if exists aeth_chat_insert on public.aeth_chat;
create policy aeth_chat_insert on public.aeth_chat
  for insert with check (user_id = auth.uid());

-- help requests: public read, own insert, mutations through RPCs only
drop policy if exists aeth_help_read on public.aeth_help_requests;
create policy aeth_help_read on public.aeth_help_requests
  for select using (true);
drop policy if exists aeth_help_insert on public.aeth_help_requests;
create policy aeth_help_insert on public.aeth_help_requests
  for insert with check (user_id = auth.uid());

-- duels: public read, own insert, mutations through RPCs only
drop policy if exists aeth_duels_read on public.aeth_duels;
create policy aeth_duels_read on public.aeth_duels
  for select using (true);
drop policy if exists aeth_duels_insert on public.aeth_duels;
create policy aeth_duels_insert on public.aeth_duels
  for insert with check (
    challenger_id = auth.uid()
    and opponent_id <> auth.uid()
    and status = 'pending'
    and challenger_roll is null
    and opponent_roll is null
    and winner_id is null
  );

-- chronicle: public read, writes through RPCs only
drop policy if exists aeth_chronicle_read on public.aeth_chronicle;
create policy aeth_chronicle_read on public.aeth_chronicle
  for select using (true);

-- ============================================================================
--  Grants (Supabase normally does this by default; be explicit)
-- ============================================================================
grant usage on schema public to anon, authenticated;
grant select on public.aeth_profiles, public.aeth_presence, public.aeth_saves,
  public.aeth_chat, public.aeth_help_requests, public.aeth_duels, public.aeth_chronicle
  to anon, authenticated;
grant insert, update, delete on public.aeth_profiles, public.aeth_presence,
  public.aeth_saves, public.aeth_chat, public.aeth_help_requests, public.aeth_duels
  to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant usage, select on all sequences in schema public to anon;

-- ============================================================================
--  Chat guard: force callsign to the caller's profile + rate limit
-- ============================================================================
create or replace function public.aeth_chat_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_callsign text;
  v_last timestamptz;
begin
  select callsign into v_callsign from aeth_profiles where user_id = new.user_id;
  if v_callsign is null then
    raise exception 'ENROLL_REQUIRED';
  end if;
  new.callsign := v_callsign;
  new.created_at := now();
  select max(created_at) into v_last from aeth_chat where user_id = new.user_id;
  if v_last is not null and v_last > now() - interval '1 second' then
    raise exception 'SLOW_DOWN';
  end if;
  return new;
end $$;

drop trigger if exists aeth_chat_guard_trg on public.aeth_chat;
create trigger aeth_chat_guard_trg
  before insert on public.aeth_chat
  for each row execute function public.aeth_chat_guard();

-- ============================================================================
--  RPC: enroll (create or fetch my profile)
-- ============================================================================
create or replace function public.aeth_enroll(p_callsign text, p_appearance jsonb default '{}'::jsonb)
returns public.aeth_profiles
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_row public.aeth_profiles;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED'; end if;

  select * into v_row from aeth_profiles where user_id = v_uid;
  if found then
    update aeth_profiles
      set appearance = coalesce(p_appearance, appearance),
          last_seen_at = now()
      where user_id = v_uid
      returning * into v_row;
    return v_row;
  end if;

  insert into aeth_profiles (user_id, callsign, appearance)
  values (v_uid, trim(p_callsign), coalesce(p_appearance, '{}'::jsonb))
  returning * into v_row;
  return v_row;
exception
  when unique_violation then
    raise exception 'CALLSIGN_TAKEN';
end $$;

-- ============================================================================
--  RPC: heartbeat — upsert my presence in the shared world
-- ============================================================================
create or replace function public.aeth_heartbeat(
  p_area text, p_x real, p_y real, p_facing real,
  p_hp int, p_max_hp int, p_level int, p_status text default 'wander'
)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.aeth_profiles;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED'; end if;
  select * into v_profile from aeth_profiles where user_id = v_uid;
  if not found then raise exception 'ENROLL_REQUIRED'; end if;

  insert into aeth_presence (user_id, profile_id, callsign, level, area, x, y, facing, hp, max_hp, status, last_seen)
  values (v_uid, v_profile.id, v_profile.callsign,
          greatest(1, coalesce(p_level, 1)), coalesce(p_area, 'verdant-hollow'),
          coalesce(p_x, 0), coalesce(p_y, 0), coalesce(p_facing, 0),
          greatest(0, coalesce(p_hp, 100)), greatest(1, coalesce(p_max_hp, 100)),
          coalesce(p_status, 'wander'), now())
  on conflict (user_id) do update set
    callsign = excluded.callsign,
    level = excluded.level,
    area = excluded.area,
    x = excluded.x,
    y = excluded.y,
    facing = excluded.facing,
    hp = excluded.hp,
    max_hp = excluded.max_hp,
    status = excluded.status,
    last_seen = now();

  update aeth_profiles
    set last_seen_at = now(), level = greatest(level, coalesce(p_level, 1))
    where user_id = v_uid;
end $$;

create or replace function public.aeth_leave()
returns void language sql security definer set search_path = public as $$
  delete from aeth_presence where user_id = auth.uid();
$$;

-- ============================================================================
--  RPC: world list — who is wandering the Aether right now
-- ============================================================================
create or replace function public.aeth_world_list()
returns table (
  user_id uuid, callsign text, level int, area text, x real, y real,
  facing real, hp int, max_hp int, status text, last_seen timestamptz
)
language sql security definer set search_path = public as $$
  select p.user_id, p.callsign, p.level, p.area, p.x, p.y, p.facing,
         p.hp, p.max_hp, p.status, p.last_seen
  from aeth_presence p
  where p.last_seen > now() - interval '25 seconds'
  order by p.last_seen desc
  limit 100;
$$;

-- ============================================================================
--  RPC: sync — cloud save + lifetime stat accumulation
-- ============================================================================
create or replace function public.aeth_sync(
  p_run_id text, p_state jsonb, p_monsters int default 0, p_coins int default 0, p_level int default 1
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.aeth_profiles;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED'; end if;

  insert into aeth_saves (user_id, run_id, state, updated_at)
  values (v_uid, coalesce(p_run_id, ''), coalesce(p_state, '{}'::jsonb), now())
  on conflict (user_id) do update set
    run_id = excluded.run_id,
    state = excluded.state,
    updated_at = now();

  update aeth_profiles set
    monsters_slain = monsters_slain + least(greatest(coalesce(p_monsters, 0), 0), 400),
    coins_earned   = coins_earned   + least(greatest(coalesce(p_coins, 0), 0), 6000),
    level          = greatest(level, coalesce(p_level, 1)),
    last_seen_at   = now()
  where user_id = v_uid
  returning * into v_prof;

  return jsonb_build_object(
    'callsign', v_prof.callsign,
    'level', v_prof.level,
    'coins_earned', v_prof.coins_earned,
    'monsters_slain', v_prof.monsters_slain,
    'boss_kills', v_prof.boss_kills,
    'duels_won', v_prof.duels_won
  );
end $$;

-- ============================================================================
--  RPC: slay a boss — chronicle entry + profile stats + lifetime coins
-- ============================================================================
create or replace function public.aeth_slay_boss(
  p_slug text, p_title text, p_area text, p_reward int
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.aeth_profiles;
  v_reward int;
  v_recent int;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED'; end if;
  select * into v_prof from aeth_profiles where user_id = v_uid;
  if not found then raise exception 'ENROLL_REQUIRED'; end if;

  select count(*) into v_recent from aeth_chronicle
   where kind = 'boss' and actor = v_prof.callsign and created_at > now() - interval '30 seconds';
  v_reward := least(greatest(coalesce(p_reward, 0), 0), 800);
  if v_recent > 0 then v_reward := 0; end if;

  insert into aeth_chronicle (kind, actor, detail, area, coins)
  values ('boss', v_prof.callsign, coalesce(p_title, p_slug, 'a great beast'), p_area, v_reward);

  update aeth_profiles set
    boss_kills = boss_kills + 1,
    coins_earned = coins_earned + v_reward,
    monsters_slain = monsters_slain + 1,
    last_seen_at = now()
  where user_id = v_uid
  returning * into v_prof;

  return jsonb_build_object('reward', v_reward, 'boss_kills', v_prof.boss_kills);
end $$;

-- ============================================================================
--  RPC: chronicle add (level-ups, forges, etc. — actor is always your callsign)
-- ============================================================================
create or replace function public.aeth_chronicle_add(p_kind text, p_detail text, p_area text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_name text;
  v_recent int;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED'; end if;
  select callsign into v_name from aeth_profiles where user_id = v_uid;
  if v_name is null then raise exception 'ENROLL_REQUIRED'; end if;
  select count(*) into v_recent from aeth_chronicle
   where actor = v_name and created_at > now() - interval '4 seconds';
  if v_recent > 2 then return; end if;
  insert into aeth_chronicle (kind, actor, detail, area)
  values (left(coalesce(p_kind, 'note'), 24), v_name, left(coalesce(p_detail, ''), 200), p_area);
end $$;

-- ============================================================================
--  RPC: help claim — atomically accept somebody's distress call
-- ============================================================================
create or replace function public.aeth_help_claim(p_id uuid)
returns public.aeth_help_requests
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.aeth_profiles;
  v_row public.aeth_help_requests;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED'; end if;
  select * into v_prof from aeth_profiles where user_id = v_uid;
  if not found then raise exception 'ENROLL_REQUIRED'; end if;

  update aeth_help_requests set
    status = 'accepted', helper_id = v_uid, helper_callsign = v_prof.callsign, accepted_at = now()
  where id = p_id and status = 'open' and user_id <> v_uid
  returning * into v_row;

  if v_row.id is null then raise exception 'TAKEN'; end if;
  return v_row;
end $$;

-- ============================================================================
--  RPC: help close — requester or helper finishes/cancels the call
-- ============================================================================
create or replace function public.aeth_help_close(p_id uuid, p_outcome text default 'resolved')
returns public.aeth_help_requests
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_row public.aeth_help_requests;
  v_status text;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED'; end if;
  v_status := case when p_outcome in ('resolved', 'cancelled', 'expired') then p_outcome else 'resolved' end;

  update aeth_help_requests set
    status = v_status, resolved_at = now()
  where id = p_id
    and (user_id = v_uid or helper_id = v_uid)
    and status in ('open', 'accepted')
  returning * into v_row;

  if v_row.id is null then raise exception 'NOT_ALLOWED'; end if;

  if v_status = 'resolved' and v_row.helper_callsign is not null then
    insert into aeth_chronicle (kind, actor, target, detail, area, coins)
    values ('help', v_row.helper_callsign, v_row.callsign,
            'answered the call of ' || v_row.callsign || ' in ' || v_row.area, v_row.area, v_row.reward);
  end if;

  return v_row;
end $$;

-- ============================================================================
--  RPC: duel respond / cancel / roll
-- ============================================================================
create or replace function public.aeth_duel_respond(p_id uuid, p_action text)
returns public.aeth_duels
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_row public.aeth_duels;
  v_status text;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED'; end if;
  v_status := case p_action when 'accept' then 'accepted' when 'decline' then 'declined' else null end;
  if v_status is null then raise exception 'BAD_ACTION'; end if;

  update aeth_duels set
    status = v_status,
    expires_at = now() + interval '90 seconds'
  where id = p_id and opponent_id = v_uid and status = 'pending'
  returning * into v_row;

  if v_row.id is null then raise exception 'NOT_ALLOWED'; end if;
  return v_row;
end $$;

create or replace function public.aeth_duel_cancel(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update aeth_duels set status = 'cancelled'
  where id = p_id and challenger_id = auth.uid() and status in ('pending', 'accepted');
end $$;

create or replace function public.aeth_duel_roll(p_id uuid, p_roll int)
returns public.aeth_duels
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_row public.aeth_duels;
  v_roll int;
  v_winner uuid;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED'; end if;
  v_roll := least(greatest(coalesce(p_roll, 0), 0), 100);
  select * into v_row from aeth_duels where id = p_id for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if v_row.status <> 'accepted' then raise exception 'NOT_ACTIVE'; end if;
  if v_uid not in (v_row.challenger_id, v_row.opponent_id) then raise exception 'NOT_ALLOWED'; end if;

  if v_uid = v_row.challenger_id then
    if v_row.challenger_roll is not null then raise exception 'ALREADY_ROLLED'; end if;
    update aeth_duels set challenger_roll = v_roll where id = p_id returning * into v_row;
  else
    if v_row.opponent_roll is not null then raise exception 'ALREADY_ROLLED'; end if;
    update aeth_duels set opponent_roll = v_roll where id = p_id returning * into v_row;
  end if;

  if v_row.challenger_roll is not null and v_row.opponent_roll is not null then
    v_winner := case
      when v_row.challenger_roll > v_row.opponent_roll then v_row.challenger_id
      when v_row.opponent_roll > v_row.challenger_roll then v_row.opponent_id
      else v_row.challenger_id
    end;
    update aeth_duels set status = 'resolved', winner_id = v_winner, resolved_at = now()
    where id = p_id returning * into v_row;

    update aeth_profiles set duels_won = duels_won + 1
    where user_id = v_winner;

    insert into aeth_chronicle (kind, actor, target, detail, coins)
    values ('duel',
            case when v_winner = v_row.challenger_id then v_row.challenger_callsign else v_row.opponent_callsign end,
            case when v_winner = v_row.challenger_id then v_row.opponent_callsign else v_row.challenger_callsign end,
            'won an Aether Duel',
            v_row.stake);
  end if;

  return v_row;
end $$;

-- ============================================================================
--  RPC: cleanup — stale presence, expired calls & duels, old chat
-- ============================================================================
create or replace function public.aeth_cleanup()
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from aeth_presence where last_seen < now() - interval '10 minutes';
  update aeth_help_requests set status = 'expired', resolved_at = now()
    where status = 'open' and expires_at < now();
  update aeth_duels set status = 'expired', resolved_at = now()
    where status = 'pending' and expires_at < now();
  delete from aeth_chat
    where id < (select coalesce(max(id), 0) - 1500 from aeth_chat);
  delete from aeth_chronicle
    where id < (select coalesce(max(id), 0) - 500 from aeth_chronicle);
end $$;

-- ============================================================================
--  Realtime
-- ============================================================================
do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'aeth_chat') then
    alter publication supabase_realtime add table public.aeth_chat;
  end if;
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'aeth_help_requests') then
    alter publication supabase_realtime add table public.aeth_help_requests;
  end if;
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'aeth_duels') then
    alter publication supabase_realtime add table public.aeth_duels;
  end if;
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'aeth_chronicle') then
    alter publication supabase_realtime add table public.aeth_chronicle;
  end if;
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'aeth_presence') then
    alter publication supabase_realtime add table public.aeth_presence;
  end if;
end $$;
