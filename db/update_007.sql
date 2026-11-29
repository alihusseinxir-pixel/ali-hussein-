-- 10 BUNZ update 007 (2026-11-29): delivery price by area (zones), one-of-each limit for box choices, classic first.
alter table public.bunz_settings add column if not exists zones jsonb not null default '[]'::jsonb;
alter table public.bunz_settings drop constraint if exists bunz_settings_delivery_mode_check;
alter table public.bunz_settings add constraint bunz_settings_delivery_mode_check check (delivery_mode in ('tiers','flat','zones'));
alter table public.bunz_orders add column if not exists zone text;

update public.bunz_settings set zones = '[{"name": "القدس / شارع القدس", "fee": 1000}, {"name": "حي تسعين", "fee": 1500}, {"name": "ساحة الاحتفالات", "fee": 1500}, {"name": "حي البعث", "fee": 1500}, {"name": "الخضراء", "fee": 2000}, {"name": "الواسطي", "fee": 2000}, {"name": "عقبة بن نافع", "fee": 2000}, {"name": "طريق بغداد", "fee": 1500}, {"name": "غرناطة", "fee": 1500}, {"name": "حي عدن", "fee": 2000}, {"name": "حي المعلمين", "fee": 2000}, {"name": "أوف كركوك", "fee": 1500}, {"name": "كراج بغداد", "fee": 1500}, {"name": "حمزلي", "fee": 2000}, {"name": "غرفة التجارة", "fee": 1500}, {"name": "حديدين", "fee": 2000}, {"name": "قورية", "fee": 2000}, {"name": "المعارض", "fee": 2000}, {"name": "ساحة الطيران", "fee": 2000}, {"name": "المطار العسكري", "fee": 2000}, {"name": "المطار المدني", "fee": 2000}, {"name": "عرفة", "fee": 2000}, {"name": "الفيلق", "fee": 2000}, {"name": "العمل الشعبي", "fee": 3000}, {"name": "ألفين دار", "fee": 2500}, {"name": "القادسية", "fee": 2000}, {"name": "القادسية الأولى", "fee": 2000}, {"name": "العسكري", "fee": 2000}, {"name": "بنجة علي", "fee": 3000}, {"name": "منطقة 55", "fee": 2500}, {"name": "مجمعات حولي", "fee": 5000}, {"name": "مرور جيمن", "fee": 4000}, {"name": "السكان", "fee": 2000}, {"name": "آزادي", "fee": 2000}, {"name": "باردخانة", "fee": 2500}, {"name": "فلكة تكريت", "fee": 5000}, {"name": "تركلان", "fee": 5000}, {"name": "كيوان", "fee": 5000}, {"name": "مودرن ستي", "fee": 2000}, {"name": "دوميز", "fee": 2000}, {"name": "رأس دوميز", "fee": 2000}, {"name": "حي النداء", "fee": 2000}, {"name": "كوباني", "fee": 3000}, {"name": "الصيادة", "fee": 3000}, {"name": "شوراو", "fee": 3000}, {"name": "الشورجة", "fee": 2000}, {"name": "الحسابات", "fee": 2000}, {"name": "روناكي", "fee": 2000}, {"name": "شقق صدام", "fee": 2000}, {"name": "حي بدر", "fee": 2000}, {"name": "حي بدر - المزارع", "fee": 2500}, {"name": "الألماس", "fee": 2000}, {"name": "حزيران", "fee": 2000}, {"name": "تبة", "fee": 2000}, {"name": "مدينتي", "fee": 2500}, {"name": "العمليات", "fee": 3000}, {"name": "رأس الجسر", "fee": 2000}, {"name": "مستشفى الشفاء", "fee": 2000}, {"name": "مستشفى حي النصر", "fee": 2000}, {"name": "مستشفى دار الحكمة", "fee": 2000}, {"name": "مستشفى آزادي", "fee": 2000}, {"name": "المستشفى الجمهوري", "fee": 2000}, {"name": "شارع الجمهورية", "fee": 2000}, {"name": "شارع الأطباء", "fee": 2000}, {"name": "المحافظة القديمة", "fee": 1500}, {"name": "المحافظة الجديدة", "fee": 2000}, {"name": "الكرامة", "fee": 2000}, {"name": "دروازة", "fee": 2500}, {"name": "العروبة", "fee": 2000}, {"name": "الحجاج", "fee": 2000}, {"name": "الأسرى والمفقودين", "fee": 2000}, {"name": "المصلى", "fee": 2000}, {"name": "1 آذار", "fee": 2000}, {"name": "حي الوحدة", "fee": 2000}, {"name": "الحرية", "fee": 2000}, {"name": "سكانيان", "fee": 5000}, {"name": "قصب خانة", "fee": 2000}, {"name": "كراج الشمال", "fee": 2000}, {"name": "رحيم آوة", "fee": 2000}, {"name": "شركة طارق", "fee": 2500}, {"name": "ليلان / السيطرة الشمالية", "fee": 5000}]'::jsonb where id = 1;

-- classic first in every smash/classic choice; box burger groups allow each burger only once
update public.bunz_items set options = jsonb_set(options, '{0,choices}', '[{"name":"كلاسيك","price":0},{"name":"سماش","price":0}]'::jsonb)
  where options->0->>'name' = 'اختر نوع اللحم' and options->0->'choices'->0->>'name' = 'سماش';
update public.bunz_items set options = (select jsonb_agg(case when g->>'mode' = 'count' then g || '{"each":1}'::jsonb else g end) from jsonb_array_elements(options) g)
  where id in (28, 29);

create or replace function public.bunz_public_settings()
 returns jsonb language sql stable security definer set search_path to 'public'
as $function$
  select jsonb_build_object(
    'store_name', s.store_name, 'whatsapp', s.whatsapp, 'phone_display', s.phone_display,
    'address', s.address, 'rest_lat', s.rest_lat, 'rest_lng', s.rest_lng,
    'delivery_enabled', s.delivery_enabled, 'pickup_enabled', s.pickup_enabled,
    'delivery_mode', s.delivery_mode, 'flat_fee', s.flat_fee, 'tiers', s.tiers, 'zones', s.zones,
    'max_km', s.max_km, 'free_delivery_above', s.free_delivery_above, 'min_order', s.min_order,
    'open_time', to_char(s.open_time, 'HH24:MI'), 'close_time', to_char(s.close_time, 'HH24:MI'),
    'is_open', public.bunz_is_open(s), 'announcement', s.announcement, 'eta_text', s.eta_text,
    'bestsellers', coalesce((select jsonb_agg(x.id) from (
        select (l->>'id')::int as id, sum((l->>'qty')::int) as q
        from public.bunz_orders o, jsonb_array_elements(o.items) l
        where o.status <> 'cancelled' and o.created_at > now() - interval '30 days'
        group by 1 order by 2 desc limit 6) x), '[]'::jsonb))
  from public.bunz_settings s where s.id = 1
$function$;

create or replace function public.bunz_admin_save_settings(pin text, v jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public', 'extensions'
as $function$
begin
  if not public.bunz_admin_ok(pin) then return jsonb_build_object('error', 'bad_pin'); end if;
  update public.bunz_settings s set
    store_name = coalesce(v->>'store_name', s.store_name),
    whatsapp = coalesce(regexp_replace(v->>'whatsapp', '[^0-9]', '', 'g'), s.whatsapp),
    phone_display = coalesce(v->>'phone_display', s.phone_display),
    address = coalesce(v->>'address', s.address),
    rest_lat = coalesce((v->>'rest_lat')::double precision, s.rest_lat),
    rest_lng = coalesce((v->>'rest_lng')::double precision, s.rest_lng),
    delivery_enabled = coalesce((v->>'delivery_enabled')::boolean, s.delivery_enabled),
    pickup_enabled = coalesce((v->>'pickup_enabled')::boolean, s.pickup_enabled),
    delivery_mode = coalesce(v->>'delivery_mode', s.delivery_mode),
    flat_fee = coalesce((v->>'flat_fee')::int, s.flat_fee),
    tiers = coalesce(v->'tiers', s.tiers),
    zones = coalesce(v->'zones', s.zones),
    max_km = coalesce((v->>'max_km')::numeric, s.max_km),
    free_delivery_above = coalesce((v->>'free_delivery_above')::int, s.free_delivery_above),
    min_order = coalesce((v->>'min_order')::int, s.min_order),
    open_time = coalesce((v->>'open_time')::time, s.open_time),
    close_time = coalesce((v->>'close_time')::time, s.close_time),
    open_override = coalesce(v->>'open_override', s.open_override),
    announcement = coalesce(v->>'announcement', s.announcement),
    admin_pin_hash = case when length(coalesce(v->>'new_pin', '')) >= 6 then crypt(v->>'new_pin', gen_salt('bf')) else s.admin_pin_hash end
  where id = 1;
  return jsonb_build_object('ok', true);
end $function$;

create or replace function public.bunz_get_order(t uuid)
 returns jsonb language sql stable security definer set search_path to 'public'
as $function$
  select jsonb_build_object('order_no', o.order_no, 'created_at', o.created_at, 'customer_name', o.customer_name, 'phone', o.phone,
    'order_type', o.order_type, 'lat', o.lat, 'lng', o.lng, 'distance_m', o.distance_m, 'address_note', o.address_note, 'notes', o.notes,
    'items', o.items, 'subtotal', o.subtotal, 'delivery_fee', o.delivery_fee, 'total', o.total, 'status', o.status, 'location_label', o.location_label,
    'driver_name', o.driver_name, 'status_at', o.status_at, 'zone', o.zone)
  from public.bunz_orders o where o.token = t
$function$;

create or replace function public.bunz_place_order(p jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare
  s public.bunz_settings;
  v_name text := btrim(coalesce(p->>'name', ''));
  v_phone text := regexp_replace(coalesce(p->>'phone', ''), '[^0-9]', '', 'g');
  v_type text := coalesce(p->>'type', 'delivery');
  v_lat double precision; v_lng double precision; v_dist int; v_fee int := 0; v_zone text;
  v_sub int := 0; v_lines jsonb := '[]'::jsonb;
  it jsonb; r_item public.bunz_items; qty int; unit int; grp jsonb; gi int; sel jsonb; pick jsonb;
  cnt int; ch jsonb; labels text[]; glabel text[]; v_order public.bunz_orders; v_src text;
begin
  select * into s from public.bunz_settings where id = 1;
  if not public.bunz_is_open(s) then return jsonb_build_object('error', 'closed'); end if;
  if length(v_name) < 2 or length(v_name) > 60 then return jsonb_build_object('error', 'name'); end if;
  if v_phone like '964%' then v_phone := '0' || substr(v_phone, 4); end if;
  if v_phone !~ '^07[0-9]{9}$' then return jsonb_build_object('error', 'phone'); end if;
  if v_type not in ('delivery', 'pickup') then return jsonb_build_object('error', 'type'); end if;
  if v_type = 'delivery' and not s.delivery_enabled then return jsonb_build_object('error', 'type'); end if;
  if v_type = 'pickup' and not s.pickup_enabled then return jsonb_build_object('error', 'type'); end if;
  if (select count(*) from public.bunz_orders where phone = v_phone and created_at > now() - interval '10 minutes') >= 4 then
    return jsonb_build_object('error', 'too_many');
  end if;
  if jsonb_typeof(p->'items') <> 'array' or jsonb_array_length(p->'items') = 0 or jsonb_array_length(p->'items') > 40 then
    return jsonb_build_object('error', 'items');
  end if;

  for it in select value from jsonb_array_elements(p->'items') loop
    select * into r_item from public.bunz_items where id = (it->>'id')::int and active and not sold_out;
    if not found then return jsonb_build_object('error', 'item_unavailable', 'id', it->>'id'); end if;
    qty := coalesce((it->>'qty')::int, 0);
    if qty < 1 or qty > 20 then return jsonb_build_object('error', 'qty'); end if;
    unit := r_item.price; labels := '{}';
    gi := 0;
    for grp in select value from jsonb_array_elements(r_item.options) loop
      sel := coalesce(it->'sel'->gi, '[]'::jsonb);
      cnt := 0; glabel := '{}';
      for pick in select value from jsonb_array_elements(sel) loop
        ch := grp->'choices'->((pick->>'i')::int);
        if ch is null or coalesce((pick->>'n')::int, 0) < 1 then return jsonb_build_object('error', 'option'); end if;
        if grp ? 'each' and (pick->>'n')::int > (grp->>'each')::int then
          return jsonb_build_object('error', 'option_each', 'item', r_item.name, 'group', grp->>'name');
        end if;
        cnt := cnt + (pick->>'n')::int;
        unit := unit + coalesce((ch->>'price')::int, 0) * (pick->>'n')::int;
        glabel := glabel || (case when (pick->>'n')::int > 1 then (pick->>'n') || '× ' else '' end || (ch->>'name'));
      end loop;
      if cnt < coalesce((grp->>'min')::int, 0) or cnt > coalesce((grp->>'max')::int, 1) then
        return jsonb_build_object('error', 'option', 'item', r_item.name, 'group', grp->>'name');
      end if;
      if array_length(glabel, 1) > 0 then labels := labels || array_to_string(glabel, '، '); end if;
      gi := gi + 1;
    end loop;
    v_sub := v_sub + unit * qty;
    v_lines := v_lines || jsonb_build_object('id', r_item.id, 'name', r_item.name, 'qty', qty, 'unit', unit,
      'options', array_to_string(labels, ' / '), 'line_total', unit * qty,
      'note', left(btrim(regexp_replace(coalesce(it->>'note', ''), '\s+', ' ', 'g')), 120));
  end loop;

  if s.min_order > 0 and v_sub < s.min_order then return jsonb_build_object('error', 'min_order', 'min', s.min_order); end if;

  if v_type = 'delivery' then
    v_lat := (p->>'lat')::double precision; v_lng := (p->>'lng')::double precision;
    if v_lat is null or v_lng is null or v_lat not between -90 and 90 or v_lng not between -180 and 180 then
      return jsonb_build_object('error', 'location');
    end if;
    v_dist := public.bunz_distance_m(s.rest_lat, s.rest_lng, v_lat, v_lng);
    if s.delivery_mode = 'zones' then
      v_zone := btrim(coalesce(p->>'zone', ''));
      select (z->>'fee')::int into v_fee from jsonb_array_elements(s.zones) z where z->>'name' = v_zone limit 1;
      if v_fee is null then return jsonb_build_object('error', 'zone'); end if;
      if s.free_delivery_above > 0 and v_sub >= s.free_delivery_above then v_fee := 0; end if;
    else
      v_fee := public.bunz_fee(s, v_dist, v_sub);
      if v_fee is null then return jsonb_build_object('error', 'out_of_range', 'distance_m', v_dist); end if;
    end if;
  end if;

  v_src := nullif(lower(btrim(coalesce(p->>'source', ''))), '');
  if v_src is not null and not exists (select 1 from public.bunz_sources where code = v_src) then v_src := 'other:' || left(v_src, 40); end if;

  insert into public.bunz_orders (customer_name, phone, order_type, lat, lng, distance_m, location_label, address_note, notes, items, subtotal, delivery_fee, total, source, zone)
  values (v_name, v_phone, v_type, v_lat, v_lng, v_dist, left(coalesce(p->>'location_label', ''), 200), left(coalesce(p->>'address_note', ''), 200), left(coalesce(p->>'notes', ''), 500),
          v_lines, v_sub, v_fee, v_sub + v_fee, v_src, v_zone)
  returning * into v_order;

  return jsonb_build_object('order_no', v_order.order_no, 'token', v_order.token, 'subtotal', v_sub, 'delivery_fee', v_fee, 'total', v_sub + v_fee,
    'distance_m', v_dist, 'lines', v_lines, 'whatsapp', s.whatsapp, 'zone', v_zone);
end $function$;

-- after the new site is live:
update public.bunz_settings set delivery_mode = 'zones' where id = 1;
