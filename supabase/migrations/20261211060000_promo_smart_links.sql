-- Smart promoter links: nobody has to type a code.
--
--   * Each visit of choremaxx.app/r/<code>[?c=<tag>] gets a click key. The tag says which post
--     or placement the link was in (bio, story, tiktok...).
--   * Repeat visits from the same visitor (hashed by the website, no IP stored) within a day
--     count once, so click numbers stay believable.
--   * The household's promoter can come from: an Apple offer code (automatic), the link opened
--     with the app installed ('link'), the link pasted with one tap ('paste'), a one-tap
--     "who sent you?" choice ('picker'), or a typed code ('code'). The click key, when known,
--     ties the household to the exact link and tag.

alter table public.promo_clicks
  add column if not exists campaign text,
  add column if not exists visitor text,
  add column if not exists click_key uuid not null default gen_random_uuid();
create unique index if not exists promo_clicks_click_key on public.promo_clicks (click_key);
create index if not exists promo_clicks_visitor on public.promo_clicks (promoter_id, visitor, at desc) where visitor is not null;

alter table public.households
  add column if not exists promoter_campaign text,
  add column if not exists promoter_click_id bigint references public.promo_clicks (id) on delete set null;

drop function if exists public.promo_record_click(text, text, text, text);
create or replace function public.promo_record_click(
  p_code text, p_platform text, p_country text, p_referrer text,
  p_campaign text default null, p_visitor text default null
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
begin
  select * into p from public.promoters where code = lower(trim(p_code)) and active;
  if not found then return jsonb_build_object('ok', false); end if;
  if v_campaign is not null and v_campaign !~ '^[a-z0-9][a-z0-9-]{0,31}$' then v_campaign := null; end if;

  if p_visitor is not null then
    select click_key into v_key from public.promo_clicks
     where promoter_id = p.id and visitor = left(p_visitor, 64) and at > now() - interval '24 hours'
       and coalesce(campaign, '') = coalesce(v_campaign, '')
     order by at desc limit 1;
  end if;
  if v_key is null then
    insert into public.promo_clicks (promoter_id, platform, country, referrer, campaign, visitor)
    values (p.id, left(p_platform, 20), left(p_country, 8), left(p_referrer, 200), v_campaign, left(p_visitor, 64))
    returning click_key into v_key;
  end if;
  return jsonb_build_object('ok', true, 'code', p.code, 'name', p.name, 'click', v_key,
    'offer_code', p.apple_offer_code);
end;
$$;
revoke all on function public.promo_record_click(text, text, text, text, text, text) from public;
grant execute on function public.promo_record_click(text, text, text, text, text, text) to anon, authenticated;

drop function if exists public.promo_claim(uuid, text, text);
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
    promoter_source = case when p_source in ('code', 'link', 'paste', 'picker') then p_source else 'code' end,
    promoter_set_at = now(),
    promoter_click_id = c.id,
    promoter_campaign = c.campaign
  where id = p_household;
  return jsonb_build_object('ok', true, 'name', p.name);
end;
$$;
revoke all on function public.promo_claim(uuid, text, text, uuid) from public, anon;
grant execute on function public.promo_claim(uuid, text, text, uuid) to authenticated;

-- What the app needs to ask "who sent you?" once: is this household still open to a promoter,
-- and which promoters are active. Members only; promoter names are public anyway.
create or replace function public.promo_options(p_household uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  h public.households;
begin
  if not exists (
    select 1 from public.household_members m
     where m.household_id = p_household and m.user_id = auth.uid() and m.status = 'active'
  ) then
    return jsonb_build_object('eligible', false);
  end if;
  select * into h from public.households where id = p_household;
  if h.promoter_id is not null then
    return jsonb_build_object('eligible', false,
      'linked', (select name from public.promoters where id = h.promoter_id));
  end if;
  return jsonb_build_object(
    'eligible', h.created_at > now() - interval '30 days',
    'promoters', coalesce((select jsonb_agg(jsonb_build_object('code', code, 'name', name) order by created_at)
                             from public.promoters where active), '[]'::jsonb));
end;
$$;
revoke all on function public.promo_options(uuid) from public, anon;
grant execute on function public.promo_options(uuid) to authenticated;
