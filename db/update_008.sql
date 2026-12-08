-- 10 BUNZ update 008: sales report for the admin panel (📊 المبيعات)
-- Returns compact order rows for a business-day range; the page aggregates them.
-- Business day = Baghdad local time minus 5 hours (open 10:00 → 03:00, so 00:00-04:59 belongs to the previous day).
create or replace function public.bunz_admin_sales(pin text, d_from date default null, d_to date default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare v_first date;
begin
  if not public.bunz_admin_ok(pin) then return jsonb_build_object('error', 'bad_pin'); end if;
  select ((min(created_at) at time zone 'Asia/Baghdad') - interval '5 hours')::date into v_first from public.bunz_orders;
  return jsonb_build_object(
    'first_day', v_first,
    'today', ((now() at time zone 'Asia/Baghdad') - interval '5 hours')::date,
    'orders', coalesce((select jsonb_agg(jsonb_build_array(
        to_char(o.created_at at time zone 'Asia/Baghdad', 'YYYY-MM-DD"T"HH24:MI'),
        o.total, coalesce(o.delivery_fee, 0), o.order_type, o.zone, o.source, o.status, o.phone,
        (select jsonb_agg(jsonb_build_array(l->>'name', (l->>'qty')::int, coalesce((l->>'line_total')::int, 0))) from jsonb_array_elements(o.items) l)
      ) order by o.created_at)
      from public.bunz_orders o
      where (d_from is null or ((o.created_at at time zone 'Asia/Baghdad') - interval '5 hours')::date >= d_from)
        and (d_to is null or ((o.created_at at time zone 'Asia/Baghdad') - interval '5 hours')::date <= d_to)), '[]'::jsonb));
end $$;
grant execute on function public.bunz_admin_sales(text, date, date) to anon, authenticated;
