-- Promoters: one link per person who advertises Choremaxx, and every level their households
-- reach (joined, trial, subscribed, renewed, credits, refund), so sales can be credited.
--
-- How a household gets its promoter (first one wins, never overwritten):
--   * the promoter's code typed in the app, or their link opened with the app installed
--     (promo_claim)
--   * an Apple offer code tied to the promoter, used to subscribe (appstore-notifications
--     records it by the subscription's original transaction id; the household picks it up
--     the moment that subscription is linked to it)
--
-- Once a household has a promoter, triggers record its levels from the data the app already
-- keeps, whichever path wrote it: our own no-payment trial (trial_used_at), a store trial or a
-- paid subscription (premium_* columns), credit packs (token_grants). Renewals and refunds come
-- from App Store Server Notifications with Apple's real price. Clicks on the link are counted
-- by the website (promo_record_click).
--
-- Nothing here is readable by app users: staff read it through console_* functions.

create table if not exists public.promoters (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z0-9][a-z0-9-]{1,30}$'),
  name text not null,
  contact text,
  -- The custom offer code created for this promoter in App Store Connect (optional).
  apple_offer_code text,
  notes text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists promoters_apple_offer_code_key
  on public.promoters (lower(apple_offer_code)) where apple_offer_code is not null;

create table if not exists public.promo_clicks (
  id bigserial primary key,
  promoter_id uuid not null references public.promoters (id) on delete cascade,
  at timestamptz not null default now(),
  platform text,
  country text,
  referrer text
);
create index if not exists promo_clicks_promoter_at on public.promo_clicks (promoter_id, at desc);

create table if not exists public.promo_events (
  id bigserial primary key,
  promoter_id uuid not null references public.promoters (id) on delete cascade,
  household_id uuid references public.households (id) on delete set null,
  level text not null check (level in ('joined', 'trial', 'subscribed', 'renewed', 'credits', 'refund')),
  product text,
  amount numeric(10, 2),
  currency text,
  environment text,
  -- What made it: one event per ref and level, so retries and every phone agree.
  ref text not null,
  at timestamptz not null default now(),
  unique (level, ref)
);
create index if not exists promo_events_promoter_at on public.promo_events (promoter_id, at desc);

-- Apple offer codes seen on a subscription before (or after) it is linked to a household.
create table if not exists public.promo_offer_claims (
  original_transaction_id text primary key,
  promoter_id uuid not null references public.promoters (id) on delete cascade,
  at timestamptz not null default now()
);

alter table public.households
  add column if not exists promoter_id uuid references public.promoters (id) on delete set null,
  add column if not exists promoter_source text,
  add column if not exists promoter_set_at timestamptz;

alter table public.promoters enable row level security;
alter table public.promo_clicks enable row level security;
alter table public.promo_events enable row level security;
alter table public.promo_offer_claims enable row level security;

-- List prices (USD) used when the store doesn't tell us the amount.
create or replace function public.promo_list_price(p_product text)
returns numeric
language sql
immutable
as $$
  select case
    when p_product ilike '%yearly%' then 49.99
    when p_product ilike '%monthly%' then 6.99
    when p_product = 'small' then 1.99
    when p_product = 'medium' then 4.99
    when p_product = 'large' then 9.99
    else null
  end;
$$;

create or replace function public.promo_add_event(
  p_household uuid, p_level text, p_ref text,
  p_product text default null, p_amount numeric default null, p_currency text default null,
  p_environment text default null, p_at timestamptz default now()
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_promoter uuid;
begin
  select promoter_id into v_promoter from public.households where id = p_household;
  if v_promoter is null then return; end if;
  insert into public.promo_events (promoter_id, household_id, level, ref, product, amount, currency, environment, at)
  values (v_promoter, p_household, p_level, p_ref, p_product, p_amount, coalesce(p_currency, case when p_amount is not null then 'USD' end), p_environment, coalesce(p_at, now()))
  on conflict (level, ref) do nothing;
end;
$$;
revoke all on function public.promo_add_event(uuid, text, text, text, numeric, text, text, timestamptz) from public, anon, authenticated;

-- The levels a household has already reached when it gets its promoter (a code typed after the
-- trial started still credits the trial; a subscription already running counts once).
create or replace function public.promo_backfill(p_household uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  h public.households;
begin
  select * into h from public.households where id = p_household;
  if h.promoter_id is null then return; end if;
  perform public.promo_add_event(h.id, 'joined', 'joined:' || h.id);
  if h.trial_used_at is not null then
    perform public.promo_add_event(h.id, 'trial', 'app-trial:' || h.id, 'app-trial', null, null, null, h.trial_used_at);
  end if;
  if h.premium_product_id is not null and h.premium_in_trial then
    perform public.promo_add_event(h.id, 'trial', 'store-trial:' || coalesce(h.premium_original_transaction_id, h.id::text), h.premium_product_id, null, null, h.premium_environment);
  end if;
  if h.premium_product_id is not null and not coalesce(h.premium_in_trial, false)
     and h.premium_original_transaction_id is not null and h.premium_original_transaction_id not like 'app-trial:%'
     and h.premium_expires_at > now() then
    perform public.promo_add_event(h.id, 'subscribed', 'sub:' || h.premium_original_transaction_id, h.premium_product_id,
      public.promo_list_price(h.premium_product_id), 'USD', h.premium_environment);
  end if;
end;
$$;
revoke all on function public.promo_backfill(uuid) from public, anon, authenticated;

-- Before: a subscription linked to the household that was bought with a promoter's offer code
-- gives the household that promoter (if it has none).
create or replace function public.promo_households_before()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_promoter uuid;
begin
  if new.promoter_id is null and new.premium_original_transaction_id is not null
     and new.premium_original_transaction_id is distinct from old.premium_original_transaction_id then
    select promoter_id into v_promoter from public.promo_offer_claims
     where original_transaction_id = new.premium_original_transaction_id;
    if v_promoter is not null then
      new.promoter_id := v_promoter;
      new.promoter_source := 'apple_offer_code';
      new.promoter_set_at := now();
    end if;
  end if;
  return new;
end;
$$;

-- After: record the level the household just reached.
create or replace function public.promo_households_after()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.promoter_id is null then return new; end if;
  if old.promoter_id is null then
    perform public.promo_backfill(new.id);
    return new;
  end if;
  if new.trial_used_at is not null and old.trial_used_at is null then
    perform public.promo_add_event(new.id, 'trial', 'app-trial:' || new.id, 'app-trial', null, null, null, new.trial_used_at);
  end if;
  if new.premium_product_id is not null and new.premium_original_transaction_id is not null
     and new.premium_original_transaction_id not like 'app-trial:%' then
    if new.premium_in_trial and (old.premium_in_trial is distinct from true
        or old.premium_original_transaction_id is distinct from new.premium_original_transaction_id) then
      perform public.promo_add_event(new.id, 'trial', 'store-trial:' || new.premium_original_transaction_id,
        new.premium_product_id, null, null, new.premium_environment);
    elsif not coalesce(new.premium_in_trial, false) and new.premium_expires_at > now()
        and (coalesce(old.premium_in_trial, false) or old.premium_product_id is null
             or old.premium_expires_at is null or old.premium_expires_at <= now()
             or old.premium_original_transaction_id is distinct from new.premium_original_transaction_id) then
      perform public.promo_add_event(new.id, 'subscribed', 'sub:' || new.premium_original_transaction_id,
        new.premium_product_id, public.promo_list_price(new.premium_product_id), 'USD', new.premium_environment);
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists promo_households_before on public.households;
create trigger promo_households_before before update on public.households
  for each row execute function public.promo_households_before();
drop trigger if exists promo_households_after on public.households;
create trigger promo_households_after after update on public.households
  for each row execute function public.promo_households_after();

-- Credit packs.
create or replace function public.promo_token_grants_after()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.pack is distinct from 'mock' then
    perform public.promo_add_event(new.household_id, 'credits', 'pack:' || coalesce(new.transaction_id, new.id::text),
      new.pack, public.promo_list_price(new.pack), 'USD', null, new.granted_at);
  end if;
  return new;
end;
$$;
drop trigger if exists promo_token_grants_after on public.token_grants;
create trigger promo_token_grants_after after insert on public.token_grants
  for each row execute function public.promo_token_grants_after();

-- The website counts a click on choremaxx.app/r/<code> and learns who the promoter is.
create or replace function public.promo_record_click(p_code text, p_platform text, p_country text, p_referrer text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.promoters;
begin
  select * into p from public.promoters where code = lower(trim(p_code)) and active;
  if not found then return jsonb_build_object('ok', false); end if;
  insert into public.promo_clicks (promoter_id, platform, country, referrer)
  values (p.id, left(p_platform, 20), left(p_country, 8), left(p_referrer, 200));
  return jsonb_build_object('ok', true, 'code', p.code, 'name', p.name);
end;
$$;
revoke all on function public.promo_record_click(text, text, text, text) from public;
grant execute on function public.promo_record_click(text, text, text, text) to anon, authenticated;

-- The app: a household owner or admin enters a promoter's code (or opens their link with the
-- app installed). First promoter wins.
create or replace function public.promo_claim(p_household uuid, p_code text, p_source text default 'code')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.promoters;
  h public.households;
begin
  if not exists (
    select 1 from public.household_members m
     where m.household_id = p_household and m.user_id = auth.uid() and m.status = 'active'
  ) then
    raise exception 'not a member of this household';
  end if;
  select * into p from public.promoters where code = lower(trim(p_code)) and active;
  if not found then return jsonb_build_object('ok', false, 'reason', 'unknown_code'); end if;
  select * into h from public.households where id = p_household for update;
  if h.promoter_id is not null then
    return jsonb_build_object('ok', h.promoter_id = p.id, 'reason', 'already_set',
      'name', (select name from public.promoters where id = h.promoter_id));
  end if;
  update public.households set promoter_id = p.id,
    promoter_source = case when p_source in ('code', 'link') then p_source else 'code' end,
    promoter_set_at = now()
  where id = p_household;
  return jsonb_build_object('ok', true, 'name', p.name);
end;
$$;
revoke all on function public.promo_claim(uuid, text, text) from public, anon;
grant execute on function public.promo_claim(uuid, text, text) to authenticated;

-- App Store Server Notifications (appstore-notifications) for a household it found:
-- an offer code tied to a promoter gives the household that promoter; a paid subscription is
-- credited with Apple's real price; renewals and refunds are recorded as they happen.
create or replace function public.promo_apple_event(
  p_household uuid, p_original text, p_type text, p_transaction text,
  p_product text, p_price numeric, p_currency text, p_environment text, p_trial boolean, p_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_promoter uuid;
begin
  if p_household is null then return; end if;
  if (select promoter_id from public.households where id = p_household) is null then
    select promoter_id into v_promoter from public.promo_offer_claims where original_transaction_id = p_original;
    if v_promoter is null then return; end if;
    update public.households
       set promoter_id = v_promoter, promoter_source = 'apple_offer_code', promoter_set_at = now()
     where id = p_household and promoter_id is null;
  end if;
  if p_type in ('SUBSCRIBED', 'OFFER_REDEEMED') and not p_trial then
    perform public.promo_add_event(p_household, 'subscribed', 'sub:' || p_original, p_product, p_price, p_currency, p_environment, p_at);
  elsif p_type = 'DID_RENEW' then
    -- The first paid period after a free trial is the subscription itself.
    if not exists (select 1 from public.promo_events where level = 'subscribed' and ref = 'sub:' || p_original) then
      perform public.promo_add_event(p_household, 'subscribed', 'sub:' || p_original, p_product, p_price, p_currency, p_environment, p_at);
    else
      perform public.promo_add_event(p_household, 'renewed', 'renew:' || p_transaction, p_product, p_price, p_currency, p_environment, p_at);
    end if;
  elsif p_type in ('REFUND', 'REVOKE') then
    perform public.promo_add_event(p_household, 'refund', 'refund:' || p_transaction, p_product, -abs(coalesce(p_price, public.promo_list_price(p_product))), p_currency, p_environment, p_at);
  end if;
end;
$$;
revoke all on function public.promo_apple_event(uuid, text, text, text, text, numeric, text, text, boolean, timestamptz) from public, anon, authenticated;

insert into public.promoters (code, name, contact, notes)
values ('crazyfamcrew', 'crazyfamcrew', 'Instagram @crazyfamcrew', 'First promoter (paid influencer).')
on conflict (code) do nothing;
