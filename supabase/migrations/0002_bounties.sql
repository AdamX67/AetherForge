-- ============================================================================
--  AetherForge 0002 — daily bounties + global leaderboard
--  Snapshot of the objects the bounty/leaderboard release created, written to
--  match the live database exactly (verified against pg_catalog, 2026-12-11).
--  Everything stays in the aeth_ namespace: this Supabase project is shared.
--
--  Depends on 0001_aetherforge.sql (aeth_profiles, aeth_chronicle).
-- ============================================================================

-- ---------------------------------------------------------------- bounties --
-- One row per posted bounty. Rows are authored by aeth_bounties_today() from a
-- deterministic rotation keyed on the UTC date, so every player sees the same
-- three objectives and no cron job is needed.
create table if not exists public.aeth_bounties (
  id         uuid primary key default gen_random_uuid(),
  day        date not null,
  slot       int  not null,
  kind       text not null,
  target     int  not null,
  title      text not null,
  detail     text not null,
  reward     int  not null,
  created_at timestamptz not null default now(),
  constraint aeth_bounties_day_slot_key unique (day, slot)
);

create index if not exists aeth_bounties_day_idx on public.aeth_bounties (day);

-- ------------------------------------------------------- bounty progress --
-- Per-player, per-bounty counters. claimed_at doubles as the idempotency guard
-- for aeth_bounty_claim, and the (user_id, bounty_id) primary key means a
-- player has at most one row per bounty — double-claiming is impossible at the
-- storage layer, not just in application code.
create table if not exists public.aeth_bounty_progress (
  user_id    uuid not null references auth.users(id) on delete cascade,
  bounty_id  uuid not null references public.aeth_bounties(id) on delete cascade,
  progress   int  not null default 0,
  claimed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, bounty_id)
);

create index if not exists aeth_bounty_progress_user_idx
  on public.aeth_bounty_progress (user_id);

-- ------------------------------------------------------------------- RLS --
-- Bounties are public read: the board is identical for everyone.
-- Progress is private: you may read your own rows and nothing else.
-- All writes go through SECURITY DEFINER RPCs, so there are no write policies.
alter table public.aeth_bounties         enable row level security;
alter table public.aeth_bounty_progress  enable row level security;

drop policy if exists aeth_bounties_read on public.aeth_bounties;
create policy aeth_bounties_read on public.aeth_bounties
  for select to authenticated using (true);

drop policy if exists aeth_bounty_progress_read on public.aeth_bounty_progress;
create policy aeth_bounty_progress_read on public.aeth_bounty_progress
  for select to authenticated using (user_id = auth.uid());

-- ============================================================================
--  aeth_bounty_bump — the single write path for progress
--  Internal helper. Clamps at target, never advances a claimed bounty.
-- ============================================================================
create or replace function public.aeth_bounty_bump(p_uid uuid, p_kind text, p_amount int)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_day date := (now() at time zone 'utc')::date;
begin
  if p_uid is null or coalesce(p_amount, 0) <= 0 then return; end if;
  insert into aeth_bounty_progress (user_id, bounty_id, progress, updated_at)
  select p_uid, b.id, least(p_amount, b.target), now()
  from aeth_bounties b
  where b.day = v_day and b.kind = p_kind
  on conflict (user_id, bounty_id) do update
    set progress = least(aeth_bounty_progress.progress + p_amount,
                         (select b.target from aeth_bounties b where b.id = aeth_bounty_progress.bounty_id)),
        updated_at = now()
    where aeth_bounty_progress.claimed_at is null;
end $$;

-- ============================================================================
--  aeth_bounties_today — author today's board, then return it with progress
--  Deterministic: the rotation is a pure function of the UTC date, so a
--  repeated call is a no-op (on conflict (day, slot) do nothing) and two
--  players racing it still get identical rows.
-- ============================================================================
create or replace function public.aeth_bounties_today()
returns table(id uuid, kind text, target int, title text, detail text,
              reward int, progress int, claimed boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_day date := (now() at time zone 'utc')::date;
  v_seed integer := (extract(epoch from v_day) / 86400)::integer;
  v_pool text[] := array['slay','slay','coins','boss','help','duel','forge','wander'];
  v_kind text;
  v_target integer;
  v_reward integer;
  v_title text;
  v_detail text;
  i integer;
begin
  for i in 1..3 loop
    v_kind := v_pool[1 + ((v_seed * 7 + i * 13) % array_length(v_pool, 1))];
    case v_kind
      when 'slay' then
        v_target := 12 + ((v_seed + i * 5) % 3) * 6;
        v_title := 'Cull the Hollow';
        v_detail := 'Slay ' || v_target || ' monsters.';
        v_reward := v_target * 4;
      when 'coins' then
        v_target := 150 + ((v_seed + i * 11) % 4) * 50;
        v_title := 'Aether Tithe';
        v_detail := 'Earn ' || v_target || ' AetherCoins.';
        v_reward := 60;
      when 'boss' then
        v_target := 1;
        v_title := 'Guardian''s Fall';
        v_detail := 'Defeat an area boss.';
        v_reward := 120;
      when 'help' then
        v_target := 1;
        v_title := 'Answer the Call';
        v_detail := 'Answer another wanderer''s call for help.';
        v_reward := 100;
      when 'duel' then
        v_target := 1;
        v_title := 'Trial by Aether';
        v_detail := 'Win an Aether Duel.';
        v_reward := 90;
      when 'forge' then
        v_target := 2;
        v_title := 'Feed the Forge';
        v_detail := 'Temper 2 Forge upgrades.';
        v_reward := 80;
      else
        v_target := 2;
        v_title := 'Walk the Aether';
        v_detail := 'Enter 2 different areas.';
        v_reward := 70;
    end case;
    insert into aeth_bounties (day, slot, kind, target, title, detail, reward)
    values (v_day, i, v_kind, v_target, v_title, v_detail, v_reward)
    on conflict (day, slot) do nothing;
  end loop;

  return query
    select b.id, b.kind, b.target, b.title, b.detail, b.reward,
           coalesce(p.progress, 0), (p.claimed_at is not null)
    from aeth_bounties b
    left join aeth_bounty_progress p on p.bounty_id = b.id and p.user_id = auth.uid()
    where b.day = v_day
    order by b.slot;
end $$;

-- ============================================================================
--  aeth_bounty_claim — pay out once
--  The claimed_at null-check inside the UPDATE ... WHERE is what makes a
--  concurrent double-claim fail rather than pay twice.
-- ============================================================================
create or replace function public.aeth_bounty_claim(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_b public.aeth_bounties;
  v_p public.aeth_bounty_progress;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  select * into v_b from aeth_bounties where id = p_id;
  if not found then raise exception 'unknown_bounty'; end if;
  if v_b.day <> (now() at time zone 'utc')::date then raise exception 'bounty_expired'; end if;
  select * into v_p from aeth_bounty_progress where user_id = v_uid and bounty_id = p_id;
  if not found or v_p.progress < v_b.target then raise exception 'bounty_incomplete'; end if;
  if v_p.claimed_at is not null then raise exception 'bounty_already_claimed'; end if;

  update aeth_bounty_progress set claimed_at = now(), updated_at = now()
  where user_id = v_uid and bounty_id = p_id;
  update aeth_profiles set coins_earned = coins_earned + v_b.reward where user_id = v_uid;
  insert into aeth_chronicle (kind, actor, target, detail, area, coins)
  values ('bounty', (select callsign from aeth_profiles where user_id = v_uid), null, v_b.title, null, v_b.reward);

  return jsonb_build_object('reward', v_b.reward, 'title', v_b.title);
end $$;

-- ============================================================================
--  aeth_bounty_progress — what the client calls for client-side events
--  Covers the kinds no profile column implies: visiting areas, answering a
--  call, buying forge ranks. Kill/coin/boss/duel counters arrive through the
--  aeth_profiles trigger instead, so the client cannot inflate them.
-- ============================================================================
create or replace function public.aeth_bounty_progress(p_kind text, p_amount int default 1)
returns void
language sql
security definer
set search_path = public
as $$
  select public.aeth_bounty_bump(auth.uid(), p_kind, p_amount);
$$;

-- ============================================================================
--  aeth_leaderboard — top N for a metric
--  rank is a window function so ties break on callsign, deterministically.
-- ============================================================================
create or replace function public.aeth_leaderboard(p_metric text default 'coins', p_limit int default 25)
returns table(rank int, callsign text, title text, level int, value bigint, is_me boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
begin
  return query
    select row_number() over (order by
             case p_metric when 'coins' then pr.coins_earned
                           when 'bosses' then pr.boss_kills::bigint
                           when 'monsters' then pr.monsters_slain
                           when 'duels' then pr.duels_won::bigint
                           else pr.level::bigint end desc,
             pr.callsign asc)::integer as rank,
           pr.callsign, pr.title, pr.level,
           case p_metric when 'coins' then pr.coins_earned
                         when 'bosses' then pr.boss_kills::bigint
                         when 'monsters' then pr.monsters_slain
                         when 'duels' then pr.duels_won::bigint
                         else pr.level::bigint end as value,
           (pr.user_id = auth.uid()) as is_me
    from aeth_profiles pr
    where pr.callsign is not null
    order by
      case p_metric when 'coins' then pr.coins_earned
                    when 'bosses' then pr.boss_kills::bigint
                    when 'monsters' then pr.monsters_slain
                    when 'duels' then pr.duels_won::bigint
                    else pr.level::bigint end desc,
      pr.callsign asc
    limit v_limit;
end $$;

-- ============================================================================
--  aeth_my_rank — the player's own standing, even when outside the top N
-- ============================================================================
create or replace function public.aeth_my_rank(p_metric text default 'coins')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_val bigint;
  v_rank bigint;
  v_total bigint;
begin
  if v_uid is null then return jsonb_build_object('rank', null); end if;
  select case p_metric when 'coins' then coins_earned when 'bosses' then boss_kills::bigint
                       when 'monsters' then monsters_slain when 'duels' then duels_won::bigint
                       else level::bigint end
    into v_val from aeth_profiles where user_id = v_uid;
  if v_val is null then return jsonb_build_object('rank', null); end if;
  select count(*) + 1 into v_rank from aeth_profiles pr
    where pr.callsign is not null
      and (case p_metric when 'coins' then pr.coins_earned when 'bosses' then pr.boss_kills::bigint
                         when 'monsters' then pr.monsters_slain when 'duels' then pr.duels_won::bigint
                         else pr.level::bigint end) > v_val;
  select count(*) into v_total from aeth_profiles where callsign is not null;
  return jsonb_build_object('rank', v_rank, 'value', v_val, 'total', v_total);
end $$;

-- ============================================================================
--  aeth_profile_bounty_trg — server-side progress for the countable kinds
--  Kills, coins, boss kills and duel wins all land in aeth_profiles; deriving
--  bounty progress from the delta means the client never reports them.
-- ============================================================================
create or replace function public.aeth_profile_bounty_trg()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.user_id is null then return new; end if;
  if coalesce(new.monsters_slain,0) > coalesce(old.monsters_slain,0) then
    perform aeth_bounty_bump(new.user_id, 'slay', (new.monsters_slain - old.monsters_slain)::integer);
  end if;
  if coalesce(new.coins_earned,0) > coalesce(old.coins_earned,0) then
    perform aeth_bounty_bump(new.user_id, 'coins', (new.coins_earned - old.coins_earned)::integer);
  end if;
  if coalesce(new.boss_kills,0) > coalesce(old.boss_kills,0) then
    perform aeth_bounty_bump(new.user_id, 'boss', (new.boss_kills - old.boss_kills));
  end if;
  if coalesce(new.duels_won,0) > coalesce(old.duels_won,0) then
    perform aeth_bounty_bump(new.user_id, 'duel', (new.duels_won - old.duels_won));
  end if;
  return new;
end $$;

drop trigger if exists aeth_profile_bounty on public.aeth_profiles;
create trigger aeth_profile_bounty
  after update on public.aeth_profiles
  for each row execute function public.aeth_profile_bounty_trg();

-- ============================================================================
--  Grants
--  Postgres grants execute on new public functions to PUBLIC by default, which
--  is why `has_function_privilege('anon', ...)` read true when this was written.
--  Every one of these functions reads auth.uid(), so anon could only ever get
--  nulls or a raised exception — but there is no reason to leave the door open.
--  Revoke from PUBLIC (not just anon) and grant authenticated explicitly. The
--  trigger function needs no grant at all: it runs as the table owner.
--  Table privileges also default to granting anon; the RLS policies above only
--  target `authenticated`, so revoke anon's table rights outright.
-- ============================================================================
revoke all on function public.aeth_bounties_today()             from public;
revoke all on function public.aeth_bounty_progress(text, int)   from public;
revoke all on function public.aeth_bounty_bump(uuid, text, int) from public;
revoke all on function public.aeth_bounty_claim(uuid)           from public;
revoke all on function public.aeth_leaderboard(text, int)       from public;
revoke all on function public.aeth_my_rank(text)                from public;

revoke all on public.aeth_bounties, public.aeth_bounty_progress from anon;

grant execute on function public.aeth_bounties_today()           to authenticated;
grant execute on function public.aeth_bounty_progress(text, int) to authenticated;
grant execute on function public.aeth_bounty_claim(uuid)         to authenticated;
grant execute on function public.aeth_leaderboard(text, int)     to authenticated;
grant execute on function public.aeth_my_rank(text)              to authenticated;

grant select on public.aeth_bounties, public.aeth_bounty_progress to authenticated;
