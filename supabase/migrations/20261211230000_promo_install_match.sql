-- Credit installs from a promoter link without the user doing anything.
--
--   Android: the Play Store passes the link's click key to the app (Install Referrer), exact.
--   iPhone:  Apple passes nothing, so the first launch is matched to a recent visit of a
--            promoter link from the same network (IP address) on our own site. The IP is only
--            kept as a salted hash, only for 72 hours, and only to make this match.
--
-- Source values on households.promoter_source: 'install_referrer' (Android, exact) and
-- 'ip_match' (iPhone, probable), next to 'link', 'apple_offer_code', 'code'...

alter table public.promo_clicks
  add column if not exists ip_hash text,
  add column if not exists matched_household uuid;
create index if not exists promo_clicks_ip_hash on public.promo_clicks (ip_hash, at desc) where ip_hash is not null;

create or replace function public.promo_ip_hash(p_ip text)
returns text
language sql
immutable
set search_path = public, extensions
as $$
  select case when coalesce(trim(p_ip), '') = '' then null
    else encode(extensions.digest('choremaxx-promo-ip-v1|' || trim(p_ip), 'sha256'), 'hex') end;
$$;
revoke all on function public.promo_ip_hash(text) from public, anon, authenticated;

-- The caller's IP as PostgREST sees it (first address in x-forwarded-for).
create or replace function public.promo_request_ip()
returns text
language plpgsql
stable
set search_path = public
as $$
declare
  h jsonb;
begin
  h := nullif(current_setting('request.headers', true), '')::jsonb;
  return nullif(trim(split_part(coalesce(h->>'x-forwarded-for', h->>'x-real-ip', h->>'cf-connecting-ip', ''), ',', 1)), '');
exception when others then
  return null;
end;
$$;
revoke all on function public.promo_request_ip() from public, anon, authenticated;

drop function if exists public.promo_record_click(text, text, text, text, text, text);
create or replace function public.promo_record_click(
  p_code text, p_platform text, p_country text, p_referrer text,
  p_campaign text default null, p_visitor text default null, p_ip text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.promoters;
  v_campaign text := nullif(lower(trim(coalesce(p_campaign, ''))), '');
  v_key uuid;
  v_hash text := public.promo_ip_hash(p_ip);
begin
  select * into p from public.promoters where code = lower(trim(p_code)) and active;
  if not found then return jsonb_build_object('ok', false); end if;
  if v_campaign is not null and v_campaign !~ '^[a-z0-9][a-z0-9-]{0,31}$' then v_campaign := null; end if;

  -- Hashes are only for matching an install shortly after; drop old ones.
  update public.promo_clicks set ip_hash = null where ip_hash is not null and at < now() - interval '72 hours';

  if p_visitor is not null then
    select click_key into v_key from public.promo_clicks
     where promoter_id = p.id and visitor = left(p_visitor, 64) and at > now() - interval '24 hours'
       and coalesce(campaign, '') = coalesce(v_campaign, '')
     order by at desc limit 1;
    if v_key is not null and v_hash is not null then
      update public.promo_clicks set ip_hash = v_hash, at = now() where click_key = v_key;
    end if;
  end if;
  if v_key is null then
    insert into public.promo_clicks (promoter_id, platform, country, referrer, campaign, visitor, ip_hash)
    values (p.id, left(p_platform, 20), left(p_country, 8), left(p_referrer, 200), v_campaign, left(p_visitor, 64), v_hash)
    returning click_key into v_key;
  end if;
  return jsonb_build_object('ok', true, 'code', p.code, 'name', p.name, 'click', v_key,
    'offer_code', p.apple_offer_code);
end;
$$;
revoke all on function public.promo_record_click(text, text, text, text, text, text, text) from public;
grant execute on function public.promo_record_click(text, text, text, text, text, text, text) to anon, authenticated;

-- Allow the new sources in promo_claim.
create or replace function public.promo_claim(
  p_household uuid, p_code text, p_source text default 'code', p_click uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.promoters;
  h public.households;
  c public.promo_clicks;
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
  if p_click is not null then
    select * into c from public.promo_clicks where click_key = p_click and promoter_id = p.id;
  end if;
  update public.households set promoter_id = p.id,
    promoter_source = case when p_source in ('code', 'link', 'paste', 'picker', 'install_referrer') then p_source else 'code' end,
    promoter_set_at = now(),
    promoter_click_id = c.id,
    promoter_campaign = c.campaign
  where id = p_household;
  if c.id is not null then
    update public.promo_clicks set matched_household = p_household where id = c.id;
  end if;
  return jsonb_build_object('ok', true, 'name', p.name);
end;
$$;
revoke all on function public.promo_claim(uuid, text, text, uuid) from public, anon;
grant execute on function public.promo_claim(uuid, text, text, uuid) to authenticated;

-- iPhone: called once by the app after sign-up. Credits the promoter whose link was opened from
-- the same network in the last 72 hours, if the household is new (3 days) and has no promoter.
create or replace function public.promo_match_install(p_household uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  h public.households;
  v_hash text := public.promo_ip_hash(public.promo_request_ip());
  c public.promo_clicks;
  p public.promoters;
begin
  if not exists (
    select 1 from public.household_members m
     where m.household_id = p_household and m.user_id = auth.uid() and m.status = 'active'
  ) then
    return jsonb_build_object('ok', false, 'reason', 'not_member');
  end if;
  select * into h from public.households where id = p_household for update;
  if h.promoter_id is not null then
    return jsonb_build_object('ok', true, 'already', true);
  end if;
  if h.created_at < now() - interval '3 days' or v_hash is null then
    return jsonb_build_object('ok', false, 'reason', 'no_match');
  end if;
  select * into c from public.promo_clicks
   where ip_hash = v_hash and matched_household is null and at > now() - interval '72 hours'
     and at < now() + interval '1 minute'
   order by at desc limit 1;
  if not found then return jsonb_build_object('ok', false, 'reason', 'no_match'); end if;
  select * into p from public.promoters where id = c.promoter_id and active;
  if not found then return jsonb_build_object('ok', false, 'reason', 'no_match'); end if;

  update public.households set promoter_id = p.id, promoter_source = 'ip_match', promoter_set_at = now(),
    promoter_click_id = c.id, promoter_campaign = c.campaign
  where id = p_household;
  update public.promo_clicks set matched_household = p_household where id = c.id;
  return jsonb_build_object('ok', true, 'name', p.name);
end;
$$;
revoke all on function public.promo_match_install(uuid) from public, anon;
grant execute on function public.promo_match_install(uuid) to authenticated;
