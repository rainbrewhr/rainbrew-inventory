-- Scan paper: a photo of a release log, delivery receipt or stock request, read by the scan-paper function,
-- checked by a person, then saved here in one step. Admin only for now.
create table if not exists public.paper_scans (
  id uuid primary key,                      -- made on the phone, so saving the same scan twice posts it once
  kind text not null check (kind in ('log','del','req')),
  head jsonb not null default '{}',         -- date, ref, supplier, station as confirmed on screen
  lines jsonb not null,                     -- item_id, name, unit, qty, who, before, after
  refs text[] not null,                     -- the LOG / RCV / REQ records this paper made
  bought jsonb not null default '[]',       -- buy-request lines a delivery filled, so undo can put them back
  photo text, photo_hash text,
  created_by uuid not null, user_name text,
  created_at timestamptz not null default now(),
  undone_at timestamptz
);
create index if not exists paper_scans_created_idx on public.paper_scans (created_at desc);
create table if not exists public.scan_words (word text primary key, item_id uuid not null references public.items(id) on delete cascade);
create table if not exists public.scan_packs (item_id uuid not null references public.items(id) on delete cascade, unit text not null, per numeric not null check (per > 0), primary key (item_id, unit));
alter table public.paper_scans enable row level security;
alter table public.scan_words enable row level security;
alter table public.scan_packs enable row level security;
create policy ps_read on public.paper_scans for select to authenticated using (public.app_role() = 'Admin');
create policy sw_read on public.scan_words for select to authenticated using (public.app_role() = 'Admin');
create policy sp_read on public.scan_packs for select to authenticated using (public.app_role() = 'Admin');
revoke all on public.paper_scans, public.scan_words, public.scan_packs from anon;
revoke insert, update, delete, truncate on public.paper_scans, public.scan_words, public.scan_packs from authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('paper-scans', 'paper-scans', false, 4194304, '{image/jpeg}') on conflict (id) do nothing;
create policy paper_scans_read on storage.objects for select to authenticated using (bucket_id = 'paper-scans' and public.app_role() = 'Admin');
create policy paper_scans_add on storage.objects for insert to authenticated with check (bucket_id = 'paper-scans' and public.app_role() = 'Admin');

-- A saved paper that looks like this one: the same photo, or mostly the same lines with no different receipt number or date.
create or replace function public.scan_twin(p_kind text, p_hash text, p_head jsonb, p_lines jsonb) returns jsonb
language plpgsql stable set search_path = public as $$
declare r jsonb;
begin
  perform public.require_role('Admin');
  with mine as (select distinct l->>'item_id' iid, (l->>'qty')::numeric qty from jsonb_array_elements(coalesce(p_lines, '[]')) l where l->>'item_id' is not null)
  select jsonb_build_object('id', s.id, 'at', s.created_at, 'user', s.user_name) into r
    from public.paper_scans s
   where s.undone_at is null and s.created_at > now() - interval '30 days'
     and ((p_hash is not null and s.photo_hash = p_hash)
       or (s.kind = p_kind and (select count(*) from mine) > 0
         and (coalesce(p_head->>'ref', '') = '' or coalesce(s.head->>'ref', '') = '' or lower(p_head->>'ref') = lower(s.head->>'ref'))
         and (coalesce(p_head->>'date', '') = '' or coalesce(s.head->>'date', '') = '' or p_head->>'date' = s.head->>'date')
         and (select count(*) from mine m where exists (select 1 from jsonb_array_elements(s.lines) x where x->>'item_id' = m.iid and (x->>'qty')::numeric = m.qty))
             >= 0.8 * greatest((select count(*) from mine), (select count(distinct (x->>'item_id', x->>'qty')) from jsonb_array_elements(s.lines) x))))
   order by s.created_at desc limit 1;
  return r;
end $$;

create or replace function public.save_scan(p_id uuid, p_kind text, p_head jsonb, p_lines jsonb, p_photo text default null, p_hash text default null, p_force boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g public.paper_scans%rowtype; twin jsonb; v_refs text[] := '{}'; v_lines jsonb; v_bought jsonb := '[]'; r record; nm text; v_note text;
begin
  perform public.require_role('Admin');
  if p_id is null then raise exception 'Missing scan id'; end if;
  perform pg_advisory_xact_lock(hashtext('save_scan'));
  select * into g from public.paper_scans where id = p_id;
  if found then return to_jsonb(g); end if;
  if p_kind is null or p_kind not in ('log','del','req') then raise exception 'Choose what kind of paper this is'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'Add at least one item'; end if;
  if exists (select 1 from jsonb_array_elements(p_lines) l where coalesce((l->>'qty')::numeric, 0) <= 0) then raise exception 'Every quantity must be more than 0'; end if;
  if exists (select 1 from jsonb_array_elements(p_lines) l where not exists (select 1 from public.items i where i.id = (l->>'item_id')::uuid and i.active)) then raise exception 'One of the items no longer exists. Choose it again.'; end if;
  if p_photo is not null and p_photo !~ '^[0-9a-f-]+\.jpg$' then raise exception 'Bad photo name'; end if;
  if not coalesce(p_force, false) then
    twin := public.scan_twin(p_kind, p_hash, p_head, p_lines);
    if twin is not null then return jsonb_build_object('twin', twin); end if;
  end if;
  nm := public.my_name();
  for r in select distinct (l->>'item_id')::uuid iid from jsonb_array_elements(p_lines) l order by 1 loop perform pg_advisory_xact_lock(hashtext(r.iid::text)); end loop;

  -- what each item had before and has after, for the result screen
  select jsonb_agg(jsonb_build_object('item_id', x.iid, 'name', i.name, 'unit', i.unit, 'qty', x.qty, 'who', x.who, 'before', b.n,
           'after', b.n + case p_kind when 'log' then -x.tot when 'del' then x.tot else 0 end) order by x.n) into v_lines
    from (select iid, qty, who, n, sum(qty) over (partition by iid) tot from (
            select (l->>'item_id')::uuid iid, sum((l->>'qty')::numeric) qty, case when p_kind = 'log' then trim(l->>'who') end who, min(n) n
              from jsonb_array_elements(p_lines) with ordinality t(l, n) group by 1, 3) y) x
    join public.items i on i.id = x.iid
    cross join lateral (select coalesce(sum(signed_qty), 0) n from public.stock_movements m where m.item_id = x.iid) b;

  if p_kind = 'log' then
    for r in select l->>'who' who, jsonb_agg(l) ls from jsonb_array_elements(v_lines) l group by 1 order by 1 loop
      v_refs := v_refs || public.log_release(md5(p_id::text || lower(coalesce(r.who, '')))::uuid, r.who, r.ls);
    end loop;
  elsif p_kind = 'del' then
    create temp table if not exists _bought (id bigint primary key, request_id text, f numeric) on commit drop;
    truncate _bought;
    insert into _bought select ri.id, ri.request_id, ri.fulfilled_qty from public.request_items ri join public.requests q on q.id = ri.request_id
      where q.type = 'Purchase' and q.status in ('Pending','Partial') and ri.status in ('Pending','Partial');
    v_note := concat_ws(' ', 'Receipt', nullif(trim(p_head->>'ref'), ''), nullif(p_head->>'date', ''));
    v_refs := array[public.receive_stock(trim(coalesce(p_head->>'supplier', '')), '', case when v_note = 'Receipt' then 'Scanned receipt' else v_note end, v_lines)];
    select coalesce(jsonb_agg(jsonb_build_object('line', ri.id, 'request', b.request_id, 'qty', ri.fulfilled_qty - b.f)), '[]') into v_bought
      from _bought b join public.request_items ri on ri.id = b.id where ri.fulfilled_qty > b.f;
  else
    v_refs := array[public.create_request('Transfer', p_head->>'station', 'From a scanned paper' || coalesce(' ' || nullif(p_head->>'date', ''), ''), v_lines)];
  end if;

  insert into public.scan_words(word, item_id)
    select distinct on (l->>'word') l->>'word', (l->>'item_id')::uuid from jsonb_array_elements(p_lines) l where length(coalesce(l->>'word', '')) between 2 and 120
    on conflict (word) do update set item_id = excluded.item_id;
  insert into public.scan_packs(item_id, unit, per)
    select distinct on (l->>'item_id', l->>'unit') (l->>'item_id')::uuid, l->>'unit', (l->>'per')::numeric from jsonb_array_elements(p_lines) l
     where (l->>'per')::numeric > 0 and length(coalesce(l->>'unit', '')) between 1 and 30
    on conflict (item_id, unit) do update set per = excluded.per;
  insert into public.paper_scans(id, kind, head, lines, refs, bought, photo, photo_hash, created_by, user_name)
    values (p_id, p_kind, coalesce(p_head, '{}'), v_lines, v_refs, v_bought, p_photo, p_hash, auth.uid(), nm) returning * into g;
  insert into public.audit_trail(user_name, action, record, detail) values (nm, 'SCAN PAPER', array_to_string(v_refs, ', '), jsonb_array_length(v_lines) || ' line(s) from a photo');
  return to_jsonb(g);
end $$;

-- Takes a wrongly saved paper back out, for one hour, unless one of its items was counted since.
create or replace function public.undo_scan(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare g public.paper_scans%rowtype; v_ref text; r record;
begin
  perform public.require_role('Admin');
  select * into g from public.paper_scans where id = p_id for update;
  if not found then raise exception 'That paper was not found'; end if;
  if g.undone_at is not null then return; end if;
  if g.created_at < now() - interval '1 hour' then raise exception 'This was saved more than an hour ago. Fix it with Adjust stock instead.'; end if;
  if g.kind = 'log' then
    foreach v_ref in array g.refs loop perform public.undo_release(v_ref); end loop;
  elsif g.kind = 'req' then
    if exists (select 1 from public.request_items where request_id = g.refs[1] and fulfilled_qty > 0) then raise exception 'Some of this request was already released, so it cannot be undone.'; end if;
    if exists (select 1 from public.requests where id = g.refs[1] and status = 'Pending') then perform public.cancel_request(g.refs[1], 'Scan undone'); end if;
  else
    for r in select distinct (l->>'item_id')::uuid iid, l->>'name' nm from jsonb_array_elements(g.lines) l order by 1 loop
      perform pg_advisory_xact_lock(hashtext(r.iid::text));
      if exists (select 1 from public.stock_counts c where c.item_id = r.iid and c.ts >= g.created_at) then raise exception '% was counted after this delivery, so undo would make the count wrong. Adjust the other items instead.', r.nm; end if;
    end loop;
    delete from public.stock_movements where reference = g.refs[1] and type = 'RECEIVE';
    for r in select (b->>'line')::bigint line, (b->>'qty')::numeric qty from jsonb_array_elements(g.bought) b loop
      update public.request_items set fulfilled_qty = greatest(0, fulfilled_qty - r.qty),
             status = case when status not in ('Received','Partial') then status when fulfilled_qty - r.qty > 0 then 'Partial' else 'Pending' end where id = r.line;
    end loop;
    update public.requests q set updated_at = now(),
           status = case when exists (select 1 from public.request_items i where i.request_id = q.id and i.fulfilled_qty > 0) then 'Partial' else 'Pending' end
     where q.id in (select b->>'request' from jsonb_array_elements(g.bought) b) and q.status in ('Received','Partial');
  end if;
  update public.paper_scans set undone_at = now() where id = p_id;
  insert into public.audit_trail(user_name, action, record, detail) values (public.my_name(), 'UNDO SCAN', array_to_string(g.refs, ', '), g.lines::text);
end $$;

revoke execute on function public.scan_twin(text, text, jsonb, jsonb), public.save_scan(uuid, text, jsonb, jsonb, text, text, boolean), public.undo_scan(uuid) from public, anon;
grant execute on function public.scan_twin(text, text, jsonb, jsonb), public.save_scan(uuid, text, jsonb, jsonb, text, text, boolean), public.undo_scan(uuid) to authenticated;
