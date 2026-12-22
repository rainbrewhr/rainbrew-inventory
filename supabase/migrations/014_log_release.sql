-- Log release: stock handed out without a request. Saves who took it, deducts straight away, can be undone for one hour.
create table if not exists public.staff_names (
  id bigint generated always as identity primary key,
  name text not null check (length(trim(name)) between 1 and 40),
  active boolean not null default true
);
create unique index if not exists staff_names_name_idx on public.staff_names (lower(name));
alter table public.staff_names enable row level security;
create policy sn_read on public.staff_names for select to authenticated using (public.app_role() in ('Admin','Stock Keeper','Procurement Officer'));
create policy sn_ins on public.staff_names for insert to authenticated with check (public.app_role() in ('Admin','Stock Keeper','Procurement Officer'));

create table if not exists public.release_logs (
  id text primary key check (id like 'LOG-%'),  -- undo_release deletes ledger rows by this id, so it can never name a request
  client_key uuid not null unique,          -- made on the phone, so sending the same log twice deducts once
  taken_by text not null,
  lines jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  undone_at timestamptz
);
create index if not exists release_logs_created_idx on public.release_logs (created_at desc);
alter table public.release_logs enable row level security;
create policy rl_read on public.release_logs for select to authenticated using (public.app_role() in ('Admin','Stock Keeper','Procurement Officer'));
create policy rl_ins on public.release_logs for insert to authenticated with check (created_by = auth.uid() and public.app_role() in ('Admin','Stock Keeper','Procurement Officer'));

-- Stock may go below zero here on purpose: the goods are already gone, so the system count is what is wrong.
create or replace function public.log_release(p_key uuid, p_taken_by text, p_lines jsonb) returns text
language plpgsql set search_path = public as $$
declare v_id text; nm text; who text := trim(coalesce(p_taken_by, '')); r record; v_lines jsonb;
begin
  perform public.require_role('Admin','Stock Keeper','Procurement Officer');
  if p_key is null then raise exception 'Missing log key'; end if;
  select id into v_id from public.release_logs where client_key = p_key;
  if found then return v_id; end if;
  if who = '' then raise exception 'Choose who took the items'; end if;
  if length(who) > 40 then raise exception 'That name is too long'; end if;
  if exists (select 1 from jsonb_array_elements(p_lines) l where (l->>'qty')::numeric is null or (l->>'qty')::numeric <= 0) then raise exception 'Every quantity must be more than 0'; end if;
  if exists (select 1 from jsonb_array_elements(p_lines) l where not exists (select 1 from public.items i where i.id = (l->>'item_id')::uuid and i.active)) then raise exception 'One of the items no longer exists. Reload and try again.'; end if;
  select jsonb_agg(jsonb_build_object('item_id', x.iid, 'qty', x.qty)) into v_lines
    from (select (l->>'item_id')::uuid iid, sum((l->>'qty')::numeric) qty from jsonb_array_elements(p_lines) l group by 1) x;
  if v_lines is null then raise exception 'Add at least one item'; end if;
  nm := public.my_name();
  v_id := public.next_id('LOG');
  insert into public.release_logs(id, client_key, taken_by, lines) values (v_id, p_key, who, v_lines);
  for r in select (l->>'item_id')::uuid iid, (l->>'qty')::numeric qty from jsonb_array_elements(v_lines) l order by 1 loop
    perform pg_advisory_xact_lock(hashtext(r.iid::text));
    insert into public.stock_movements(movement_id, type, item_id, signed_qty, reference, user_name, note)
    values (public.next_id('MOV'), 'RELEASE', r.iid, -r.qty, v_id, nm, 'Taken by ' || who);
  end loop;
  insert into public.staff_names(name) values (who) on conflict do nothing;
  insert into public.audit_trail(user_name, action, record, detail) values (nm, 'LOG RELEASE', v_id, jsonb_array_length(v_lines) || ' item(s), taken by ' || who);
  return v_id;
end $$;

-- Takes a mistaken log back out of the ledger. The lines stay in release_logs and the audit trail.
create or replace function public.undo_release(p_id text) returns void
language plpgsql security definer set search_path = public as $$
declare g public.release_logs%rowtype; r record; nm text;
begin
  perform public.require_role('Admin','Stock Keeper','Procurement Officer');
  select * into g from public.release_logs where id = p_id for update;
  if not found then raise exception 'Log % not found', p_id; end if;
  if g.undone_at is not null then return; end if;
  if g.created_by <> auth.uid() and public.app_role() <> 'Admin' then raise exception 'Only the person who logged this, or an Admin, can undo it'; end if;
  if g.created_at < now() - interval '1 hour' then raise exception 'This was logged more than an hour ago. Ask an Admin to adjust the stock.'; end if;
  for r in select distinct item_id from public.stock_movements where reference = p_id order by 1 loop
    perform pg_advisory_xact_lock(hashtext(r.item_id::text));
    if exists (select 1 from public.stock_counts c where c.item_id = r.item_id and c.ts >= g.created_at) then
      raise exception '% was counted after this log, so undo would make the count wrong. Adjust the other items instead.', (select name from public.items where id = r.item_id);
    end if;
  end loop;
  delete from public.stock_movements where reference = p_id and type = 'RELEASE';
  update public.release_logs set undone_at = now() where id = p_id;
  select name into nm from public.profiles where id = auth.uid();
  insert into public.audit_trail(user_name, action, record, detail) values (nm, 'UNDO RELEASE', p_id, 'taken by ' || g.taken_by || ': ' || g.lines::text);
end $$;

-- Everything the Home and Log release screens need, in one call.
create or replace function public.release_home() returns jsonb
language plpgsql stable set search_path = public as $$
declare day0 timestamptz := date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila';
begin
  perform public.require_role('Admin','Stock Keeper','Procurement Officer');
  return jsonb_build_object(
    'names', (select coalesce(jsonb_agg(name order by lower(name)), '[]') from public.staff_names where active),
    'often', (select coalesce(jsonb_agg(item_id order by n desc, item_id), '[]') from (
        select m.item_id, count(*) n from public.stock_movements m join public.items i on i.id = m.item_id and i.active
         where m.type = 'RELEASE' and m.ts > now() - interval '60 days' group by 1 order by 2 desc, 1 limit 10) t),
    'today', (select coalesce(jsonb_agg(jsonb_build_object('item_id', item_id, 'name', name, 'unit', unit, 'qty', qty, 'who', who) order by ts desc, id desc), '[]') from (
        select m.id, m.ts, m.item_id, i.name, i.unit, -m.signed_qty qty, coalesce(g.taken_by, nullif(m.station, 'ALL'), m.reference) who
          from public.stock_movements m join public.items i on i.id = m.item_id left join public.release_logs g on g.id = m.reference
         where m.type = 'RELEASE' and m.ts >= day0 order by m.ts desc, m.id desc limit 10) t),
    'waiting', (select count(*) from public.requests where type = 'Transfer' and status in ('Pending','Partial')),
    'last_count', (select max(ts) from public.stock_counts));
end $$;

-- A log can leave an item below zero; adding stock back must work even if it does not reach zero yet.
create or replace function public.adjust_stock(p_item_ids uuid[], p_delta numeric, p_reason text, p_note text default null) returns text
language plpgsql set search_path = public as $$
declare iid uuid; v_stock numeric; nm text; v_ref text; v_note text;
begin
  perform public.require_role('Admin','Stock Keeper');
  if p_delta is null or p_delta = 0 then raise exception 'Enter a quantity to add or remove'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Choose a reason'; end if;
  if p_item_ids is null or cardinality(p_item_ids) = 0 then raise exception 'Select at least one item'; end if;
  nm := public.my_name();
  v_ref := public.next_id('ADJ');
  v_note := trim(p_reason) || coalesce(' — ' || nullif(trim(p_note), ''), '');
  foreach iid in array p_item_ids loop
    perform pg_advisory_xact_lock(hashtext(iid::text));
    select coalesce(sum(signed_qty), 0) into v_stock from public.stock_movements where item_id = iid;
    if p_delta < 0 and v_stock + p_delta < 0 then
      raise exception 'Not enough stock for % (have %)', (select name from public.items where id = iid), v_stock;
    end if;
    insert into public.stock_movements(movement_id, type, item_id, signed_qty, reference, user_name, note)
    values (public.next_id('MOV'), 'ADJUST', iid, p_delta, v_ref, nm, v_note);
  end loop;
  insert into public.audit_trail(user_name, action, record, detail)
  values (nm, 'ADJUST STOCK', v_ref, cardinality(p_item_ids) || ' item(s), ' || p_delta || ' — ' || trim(p_reason));
  return v_ref;
end $$;

revoke execute on function public.log_release(uuid, text, jsonb), public.undo_release(text), public.release_home() from public, anon;
grant execute on function public.log_release(uuid, text, jsonb), public.undo_release(text), public.release_home() to authenticated;
revoke all on public.staff_names, public.release_logs from anon;
