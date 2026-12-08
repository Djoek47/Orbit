-- A natural streak, kept on the server.
--
-- Until now each phone kept its own idea of the streak: one counter on the phone that added a
-- day when the jobs were done, and an in-memory one that added it again at midnight and forgot
-- its misses on every restart. Streaks jumped in the morning, stood still when the jobs were
-- done, reset on one miss, and never ended on three.
--
-- Now the member row holds the state and these functions apply the rules (the same rules as
-- lib/streaks/natural-streak.ts, which mock mode runs and the tests cover):
--   * a day counts once, when every daily job that day is done
--   * a day without daily jobs, or on Recess, neither counts nor breaks
--   * miss a day and the streak is over, unless the month's one Rescue is used by the end of
--     the next day
--   * the best streak ever is kept
-- Every phone can send the same days; days already checked are ignored.

alter table public.household_members
  add column if not exists best_streak integer not null default 0,
  add column if not exists streak_last_day date,
  add column if not exists streak_checked_through date,
  add column if not exists streak_rescue_pending date,
  add column if not exists streak_rescue_month text,
  add column if not exists streak_ended_on date;

update public.household_members set best_streak = greatest(best_streak, streak) where best_streak < streak;

-- Pure: state + finished days (+ today, when today's jobs are all done) → new state.
create or replace function public.streak_apply(p_state jsonb, p_days jsonb, p_today date)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  v_streak int := greatest(0, coalesce((p_state->>'streak')::int, 0));
  v_best int := greatest(coalesce((p_state->>'best')::int, 0), v_streak);
  v_last date := (p_state->>'lastDay')::date;
  v_checked date := (p_state->>'checkedThrough')::date;
  v_pending date := (p_state->>'rescuePending')::date;
  v_month text := p_state->>'rescueMonth';
  v_ended date := (p_state->>'endedOn')::date;
  r record;
begin
  for r in
    select (d->>'day')::date as day, d->>'dayClass' as cls
    from jsonb_array_elements(coalesce(p_days, '[]'::jsonb)) d
    order by (d->>'day')::date
  loop
    continue when v_checked is not null and r.day <= v_checked;
    -- An unused Rescue offer runs out at the end of the day after the miss.
    if v_pending is not null and r.day > v_pending + 1 then
      v_ended := v_pending; v_streak := 0; v_pending := null;
    end if;
    if r.cls = 'complete' then
      if v_last is distinct from r.day then
        v_streak := v_streak + 1; v_best := greatest(v_best, v_streak); v_last := r.day;
      end if;
    elsif r.cls = 'missed' and v_last = r.day then
      -- Counted earlier, then a daily job was undone: take the count back; it's a miss.
      v_streak := greatest(0, v_streak - 1); v_last := null;
    end if;
    if r.cls = 'missed' and v_streak > 0 and v_pending is distinct from r.day then
      if v_pending is null and v_month is distinct from to_char(r.day, 'YYYY-MM') then
        v_pending := r.day;
      else
        v_ended := coalesce(v_pending, r.day); v_streak := 0; v_pending := null;
      end if;
    end if;
    if v_pending is not null and r.day >= v_pending + 1 then
      v_ended := v_pending; v_streak := 0; v_pending := null;
    end if;
    v_checked := r.day;
  end loop;

  if p_today is not null then
    if v_pending is not null and p_today > v_pending + 1 then
      v_ended := v_pending; v_streak := 0; v_pending := null;
    end if;
    if v_last is distinct from p_today then
      v_streak := v_streak + 1; v_best := greatest(v_best, v_streak); v_last := p_today;
    end if;
  end if;

  return jsonb_build_object(
    'streak', v_streak, 'best', v_best, 'lastDay', v_last, 'checkedThrough', v_checked,
    'rescuePending', v_pending, 'rescueMonth', v_month, 'endedOn', v_ended
  );
end;
$$;

-- The member's state as the app reads it.
create or replace function public.streak_state_of(m public.household_members)
returns jsonb
language sql
stable
as $$
  select jsonb_build_object(
    'streak', m.streak, 'best', m.best_streak, 'lastDay', m.streak_last_day,
    'checkedThrough', m.streak_checked_through, 'rescuePending', m.streak_rescue_pending,
    'rescueMonth', m.streak_rescue_month, 'endedOn', m.streak_ended_on
  );
$$;

-- Close finished days and/or count today for one member. Any active member of the same
-- household may call it (a shared tablet or a parent's phone closes days for everyone).
create or replace function public.streak_sync(p_member uuid, p_days jsonb, p_today date)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  m public.household_members;
  s jsonb;
begin
  select * into m from public.household_members where id = p_member for update;
  if not found then raise exception 'member not found'; end if;
  if auth.uid() is not null and not public.is_household_member(m.household_id) then
    raise exception 'not a member of this household';
  end if;
  -- Nothing from the future: a day can only be closed once it's over.
  if p_today is not null and p_today > current_date + 1 then
    raise exception 'today is in the future';
  end if;
  s := public.streak_apply(
    public.streak_state_of(m),
    (select coalesce(jsonb_agg(d), '[]'::jsonb)
       from jsonb_array_elements(coalesce(p_days, '[]'::jsonb)) d
      where (d->>'day')::date <= current_date),
    p_today
  );
  update public.household_members set
    streak = (s->>'streak')::int,
    best_streak = (s->>'best')::int,
    streak_last_day = (s->>'lastDay')::date,
    streak_checked_through = (s->>'checkedThrough')::date,
    streak_rescue_pending = (s->>'rescuePending')::date,
    streak_rescue_month = s->>'rescueMonth',
    streak_ended_on = (s->>'endedOn')::date
  where id = p_member;
  return s;
end;
$$;

-- Use the month's Rescue on the pending missed day. Any active member of the household may
-- call it (the app only offers it to the member themself).
create or replace function public.streak_use_rescue(p_member uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  m public.household_members;
begin
  select * into m from public.household_members where id = p_member for update;
  if not found then raise exception 'member not found'; end if;
  if auth.uid() is not null and not public.is_household_member(m.household_id) then
    raise exception 'not a member of this household';
  end if;
  if m.streak_rescue_pending is null
     or m.streak_rescue_month is not distinct from to_char(m.streak_rescue_pending, 'YYYY-MM') then
    return jsonb_build_object('used', false, 'state', public.streak_state_of(m));
  end if;
  update public.household_members set
    streak_rescue_month = to_char(m.streak_rescue_pending, 'YYYY-MM'),
    streak_rescue_pending = null
  where id = p_member
  returning * into m;
  return jsonb_build_object('used', true, 'state', public.streak_state_of(m));
end;
$$;

revoke all on function public.streak_sync(uuid, jsonb, date) from public, anon;
revoke all on function public.streak_use_rescue(uuid) from public, anon;
grant execute on function public.streak_sync(uuid, jsonb, date) to authenticated;
grant execute on function public.streak_use_rescue(uuid) to authenticated;
grant execute on function public.streak_apply(jsonb, jsonb, date) to authenticated;
