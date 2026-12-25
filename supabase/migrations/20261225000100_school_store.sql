-- School Store foundation for EIS
-- Additive migration: does not alter existing inventory, fee, payment, or user records.
create extension if not exists pgcrypto;

create table if not exists public.store_categories (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id) on delete cascade,
  name varchar(120) not null,
  description text,
  image_url text,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(branch_id, name)
);

create table if not exists public.store_products (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id) on delete cascade,
  category_id uuid not null references public.store_categories(id) on delete restrict,
  name varchar(180) not null,
  description text,
  image_url text,
  sku varchar(80),
  unit_label varchar(40) not null default 'piece',
  stock_on_hand integer not null default 0 check (stock_on_hand >= 0),
  stock_reserved integer not null default 0 check (stock_reserved >= 0 and stock_reserved <= stock_on_hand),
  track_inventory boolean not null default true,
  is_active boolean not null default true,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(branch_id, sku)
);

create table if not exists public.store_product_class_prices (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.store_products(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  price numeric(12,2) not null check (price >= 0),
  is_available boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(product_id, class_id)
);

create table if not exists public.store_orders (
  id uuid primary key default gen_random_uuid(),
  order_number varchar(40) not null unique,
  branch_id uuid not null references public.branches(id) on delete restrict,
  student_id uuid not null references public.students(id) on delete restrict,
  class_id uuid not null references public.classes(id) on delete restrict,
  fee_id uuid references public.fees(id) on delete set null,
  assignment_row_id uuid references public.student_fee_assignments(id) on delete set null,
  status varchar(24) not null default 'awaiting_payment'
    check (status in ('awaiting_payment','partially_paid','paid','partially_collected','collected','cancelled')),
  subtotal numeric(12,2) not null check (subtotal >= 0),
  amount_paid numeric(12,2) not null default 0 check (amount_paid >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by uuid references public.users(id) on delete set null
);

create table if not exists public.store_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.store_orders(id) on delete cascade,
  product_id uuid references public.store_products(id) on delete set null,
  product_name varchar(180) not null,
  product_image_url text,
  quantity integer not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  line_total numeric(12,2) not null check (line_total >= 0),
  quantity_collected integer not null default 0 check (quantity_collected >= 0 and quantity_collected <= quantity),
  created_at timestamptz not null default now()
);

create table if not exists public.store_order_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.store_orders(id) on delete cascade,
  order_item_id uuid references public.store_order_items(id) on delete set null,
  event_type varchar(40) not null,
  quantity integer,
  performed_by uuid references public.users(id) on delete set null,
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists idx_store_products_branch_active on public.store_products(branch_id, is_active);
create index if not exists idx_store_prices_class on public.store_product_class_prices(class_id, product_id);
create index if not exists idx_store_orders_student on public.store_orders(student_id, created_at desc);
create index if not exists idx_store_orders_branch_status on public.store_orders(branch_id, status);
create index if not exists idx_store_order_items_order on public.store_order_items(order_id);

alter table public.store_categories enable row level security;
alter table public.store_products enable row level security;
alter table public.store_product_class_prices enable row level security;
alter table public.store_orders enable row level security;
alter table public.store_order_items enable row level security;
alter table public.store_order_events enable row level security;

grant select, insert, update, delete on public.store_categories to authenticated;
grant select, insert, update, delete on public.store_products to authenticated;
grant select, insert, update, delete on public.store_product_class_prices to authenticated;
grant select on public.store_orders to authenticated;
grant select on public.store_order_items to authenticated;
grant select on public.store_order_events to authenticated;

-- Students can read active store catalogue for their own branch and class.
create policy store_categories_read on public.store_categories
for select to authenticated
using (is_active and branch_id = public.current_user_branch_id());

create policy store_products_read on public.store_products
for select to authenticated
using (
  is_active
  and branch_id = public.current_user_branch_id()
  and exists (
    select 1 from public.store_categories c
    where c.id = category_id and c.is_active
  )
);

create policy store_prices_read on public.store_product_class_prices
for select to authenticated
using (
  is_available
  and exists (
    select 1 from public.store_products p
    join public.students s on s.class_id = store_product_class_prices.class_id
    where p.id = product_id and p.is_active
      and p.branch_id = public.current_user_branch_id()
      and s.user_id = auth.uid()
  )
);

-- Store managers: administrators and record keepers, restricted to their branch except super admins.
create policy store_categories_manage on public.store_categories
for all to authenticated
using (
  public.current_user_has_role(array['admin','super_admin','director','record_keeper'])
  and (public.current_user_has_role(array['super_admin']) or branch_id = public.current_user_branch_id())
)
with check (
  public.current_user_has_role(array['admin','super_admin','director','record_keeper'])
  and (public.current_user_has_role(array['super_admin']) or branch_id = public.current_user_branch_id())
);

create policy store_products_manage on public.store_products
for all to authenticated
using (
  public.current_user_has_role(array['admin','super_admin','director','record_keeper'])
  and (public.current_user_has_role(array['super_admin']) or branch_id = public.current_user_branch_id())
)
with check (
  public.current_user_has_role(array['admin','super_admin','director','record_keeper'])
  and (public.current_user_has_role(array['super_admin']) or branch_id = public.current_user_branch_id())
);

create policy store_prices_manage on public.store_product_class_prices
for all to authenticated
using (
  public.current_user_has_role(array['admin','super_admin','director','record_keeper'])
  and exists (
    select 1 from public.store_products p
    where p.id = product_id
      and (public.current_user_has_role(array['super_admin']) or p.branch_id = public.current_user_branch_id())
  )
)
with check (
  public.current_user_has_role(array['admin','super_admin','director','record_keeper'])
  and exists (
    select 1 from public.store_products p
    where p.id = product_id
      and (public.current_user_has_role(array['super_admin']) or p.branch_id = public.current_user_branch_id())
  )
);

create policy store_orders_read on public.store_orders
for select to authenticated
using (
  student_id in (select s.id from public.students s where s.user_id = auth.uid())
  or (
    public.current_user_has_role(array['admin','super_admin','director','record_keeper'])
    and (public.current_user_has_role(array['super_admin']) or branch_id = public.current_user_branch_id())
  )
);

create policy store_order_items_read on public.store_order_items
for select to authenticated
using (
  exists (
    select 1 from public.store_orders o
    where o.id = order_id
      and (
        o.student_id in (select s.id from public.students s where s.user_id = auth.uid())
        or (
          public.current_user_has_role(array['admin','super_admin','director','record_keeper'])
          and (public.current_user_has_role(array['super_admin']) or o.branch_id = public.current_user_branch_id())
        )
      )
  )
);

create policy store_order_events_read on public.store_order_events
for select to authenticated
using (
  exists (
    select 1 from public.store_orders o
    where o.id = order_id
      and (
        o.student_id in (select s.id from public.students s where s.user_id = auth.uid())
        or (
          public.current_user_has_role(array['admin','super_admin','director','record_keeper'])
          and (public.current_user_has_role(array['super_admin']) or o.branch_id = public.current_user_branch_id())
        )
      )
  )
);

-- Checkout is performed server-side: prices, class, branch, stock and student identity are revalidated.
create or replace function public.create_store_order(p_items jsonb, p_notes text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_student public.students%rowtype;
  v_order_id uuid := gen_random_uuid();
  v_fee_id uuid := gen_random_uuid();
  v_assignment_row_id uuid := gen_random_uuid();
  v_order_number text := 'STR-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
  v_total numeric(12,2) := 0;
  v_item jsonb;
  v_product public.store_products%rowtype;
  v_price numeric(12,2);
  v_qty integer;
  v_assignment_id text := 'ASN-STORE-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
  v_session_id uuid;
  v_session text := 'Current Session';
  v_term text := 'Current Term';
begin
  select * into v_student
  from public.students
  where user_id = auth.uid()
    and branch_id = public.current_user_branch_id()
    and current_status::text not in ('graduated','inactive','transferred')
  limit 1;

  if v_student.id is null then
    raise exception 'No active student profile is linked to this account';
  end if;
  if v_student.class_id is null then
    raise exception 'Your student profile has no current class assigned';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Your cart is empty';
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_qty := greatest(0, (v_item->>'quantity')::integer);
    if v_qty < 1 then raise exception 'Invalid item quantity'; end if;

    select p.* into v_product
    from public.store_products p
    join public.store_product_class_prices cp on cp.product_id = p.id
    where p.id = (v_item->>'product_id')::uuid
      and p.branch_id = v_student.branch_id
      and p.is_active
      and cp.class_id = v_student.class_id
      and cp.is_available
    for update of p;

    if v_product.id is null then
      raise exception 'A selected item is no longer available for your class';
    end if;

    select cp.price into v_price
    from public.store_product_class_prices cp
    where cp.product_id = v_product.id and cp.class_id = v_student.class_id and cp.is_available;

    if v_product.track_inventory and (v_product.stock_on_hand - v_product.stock_reserved) < v_qty then
      raise exception 'Insufficient stock for %', v_product.name;
    end if;

    v_total := v_total + (v_price * v_qty);
  end loop;

  if v_total <= 0 then raise exception 'Order total must be greater than zero'; end if;

  select s.id, s.session_name, s.term_name
  into v_session_id, v_session, v_term
  from public.academic_sessions s
  where s.branch_id = v_student.branch_id and s.is_current = true
  order by s.start_date desc nulls last
  limit 1;

  v_session := coalesce(v_session, 'Current Session');
  v_term := coalesce(v_term, 'Current Term');

  insert into public.store_orders(id, order_number, branch_id, student_id, class_id, fee_id, assignment_row_id, subtotal, notes)
  values(v_order_id, v_order_number, v_student.branch_id, v_student.id, v_student.class_id, v_fee_id, v_assignment_row_id, v_total, p_notes);

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_qty := (v_item->>'quantity')::integer;
    select p.* into v_product
    from public.store_products p
    join public.store_product_class_prices cp on cp.product_id = p.id
    where p.id = (v_item->>'product_id')::uuid
      and p.branch_id = v_student.branch_id and p.is_active
      and cp.class_id = v_student.class_id and cp.is_available
    for update of p;

    select cp.price into v_price
    from public.store_product_class_prices cp
    where cp.product_id = v_product.id and cp.class_id = v_student.class_id and cp.is_available;

    insert into public.store_order_items(order_id, product_id, product_name, product_image_url, quantity, unit_price, line_total)
    values(v_order_id, v_product.id, v_product.name, v_product.image_url, v_qty, v_price, v_price * v_qty);

    if v_product.track_inventory then
      update public.store_products set stock_reserved = stock_reserved + v_qty, updated_at = now()
      where id = v_product.id;
    end if;
  end loop;

  -- Create a student-only STORE fee and assignment. The fee cannot auto-charge other students.
  insert into public.fees(
    id, fee_id, branch_id, class_id, category, name, description, amount,
    is_mandatory, is_optional, status, created_by, term, session,
    payment_frequency, target_type, target_ids, apply_to_future_students, academic_session_id, metadata
  )
  values(
    v_fee_id, v_fee_id, v_student.branch_id, v_student.class_id, 'STORE',
    'School Store Order ' || v_order_number,
    'School store purchase: ' || v_order_number,
    v_total, false, true, 'active', auth.uid(),
    v_term, v_session, 'one_time', 'student', array[v_student.id], false, v_session_id,
    jsonb_build_object('source','school_store','store_order_id',v_order_id,'order_number',v_order_number)
  );

  insert into public.student_fee_assignments(
    id, assignment_id, student_id, fee_id, branch_id, original_amount, discount_amount,
    amount_due, amount_paid, balance, payment_status, assigned_date, is_active,
    created_by, term, session, academic_session_id, assigned_from_fee, payment_frequency, metadata
  )
  values(
    v_assignment_row_id, v_assignment_id, v_student.id, v_fee_id, v_student.branch_id,
    v_total, 0, v_total, 0, v_total, 'unpaid', now(), true,
    auth.uid(), v_term, v_session, v_session_id, true, 'one_time',
    jsonb_build_object('source','school_store','store_order_id',v_order_id)
  );

  insert into public.store_order_events(order_id,event_type,performed_by,notes)
  values(v_order_id,'ORDER_PLACED',auth.uid(),'Store order placed and student charge created');

  return v_order_id;
end;
$$;

revoke all on function public.create_store_order(jsonb,text) from public;
grant execute on function public.create_store_order(jsonb,text) to authenticated;

-- Mark a line item as collected only after its linked student fee assignment is fully paid.
create or replace function public.collect_store_order_item(p_order_item_id uuid, p_quantity integer, p_notes text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.store_orders%rowtype;
  v_item public.store_order_items%rowtype;
  v_paid numeric(12,2);
  v_total_collected integer;
begin
  if not public.current_user_has_role(array['admin','super_admin','director','record_keeper']) then
    raise exception 'Not authorised to release store items';
  end if;

  select i.* into v_item from public.store_order_items i
  where i.id = p_order_item_id for update;
  if v_item.id is null then raise exception 'Order item not found'; end if;

  select o.* into v_order from public.store_orders o
  where o.id = v_item.order_id for update;

  if not public.current_user_has_role(array['super_admin']) and v_order.branch_id <> public.current_user_branch_id() then
    raise exception 'Order belongs to another branch';
  end if;

  select coalesce(a.amount_paid,0) into v_paid
  from public.student_fee_assignments a
  where a.id = v_order.assignment_row_id;

  if coalesce(v_paid,0) < v_order.subtotal then
    raise exception 'This order has not been fully paid';
  end if;
  if p_quantity < 1 or v_item.quantity_collected + p_quantity > v_item.quantity then
    raise exception 'Invalid collection quantity';
  end if;

  update public.store_order_items
  set quantity_collected = quantity_collected + p_quantity
  where id = p_order_item_id;

  if v_item.product_id is not null then
    update public.store_products
    set stock_reserved = greatest(0, stock_reserved - p_quantity),
        stock_on_hand = case when track_inventory then greatest(0, stock_on_hand - p_quantity) else stock_on_hand end,
        updated_at = now()
    where id = v_item.product_id and track_inventory;
    update public.store_products
    set stock_reserved = greatest(0, stock_reserved - p_quantity), updated_at = now()
    where id = v_item.product_id and not track_inventory;
  end if;

  insert into public.store_order_events(order_id,order_item_id,event_type,quantity,performed_by,notes)
  values(v_order.id,p_order_item_id,'ITEM_COLLECTED',p_quantity,auth.uid(),p_notes);

  select coalesce(sum(quantity_collected),0) into v_total_collected
  from public.store_order_items where order_id = v_order.id;

  update public.store_orders
  set status = case
    when v_total_collected = (select sum(quantity) from public.store_order_items where order_id = v_order.id) then 'collected'
    when v_total_collected > 0 then 'partially_collected'
    else 'paid'
  end,
  updated_at = now()
  where id = v_order.id;
end;
$$;

revoke all on function public.collect_store_order_item(uuid,integer,text) from public;
grant execute on function public.collect_store_order_item(uuid,integer,text) to authenticated;


-- Keep the order's payment state synchronized with the existing fee assignment ledger.
create or replace function public.sync_store_order_payment_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order_id uuid;
  v_order public.store_orders%rowtype;
  v_new_status text;
begin
  if coalesce(new.metadata->>'source','') <> 'school_store' then
    return new;
  end if;

  v_order_id := nullif(new.metadata->>'store_order_id','')::uuid;
  if v_order_id is null then return new; end if;

  select * into v_order from public.store_orders where id = v_order_id for update;
  if v_order.id is null or v_order.status in ('cancelled','collected','partially_collected') then
    return new;
  end if;

  v_new_status := case
    when coalesce(new.amount_paid,0) >= coalesce(new.amount_due,0) then 'paid'
    when coalesce(new.amount_paid,0) > 0 then 'partially_paid'
    else 'awaiting_payment'
  end;

  update public.store_orders
  set amount_paid = coalesce(new.amount_paid,0),
      status = v_new_status,
      updated_at = now()
  where id = v_order_id;

  insert into public.store_order_events(order_id,event_type,performed_by,notes)
  values(v_order_id,'PAYMENT_STATUS_UPDATED',auth.uid(),'Payment ledger updated the store order status');

  return new;
end;
$$;

drop trigger if exists trg_sync_store_order_payment_status on public.student_fee_assignments;
create trigger trg_sync_store_order_payment_status
after update of amount_paid, amount_due, payment_status
on public.student_fee_assignments
for each row
when (coalesce(new.metadata->>'source','') = 'school_store')
execute function public.sync_store_order_payment_status();

-- A student may cancel an unpaid order; reservations and the linked assignment are released.
create or replace function public.cancel_store_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.store_orders%rowtype;
  v_item record;
begin
  select * into v_order from public.store_orders
  where id = p_order_id
    and student_id in (select s.id from public.students s where s.user_id = auth.uid())
  for update;

  if v_order.id is null then raise exception 'Order not found'; end if;
  if v_order.status <> 'awaiting_payment' or coalesce(v_order.amount_paid,0) > 0 then
    raise exception 'Only unpaid orders can be cancelled';
  end if;

  for v_item in
    select product_id, quantity from public.store_order_items where order_id = p_order_id
  loop
    if v_item.product_id is not null then
      update public.store_products
      set stock_reserved = greatest(0, stock_reserved - v_item.quantity),
          updated_at = now()
      where id = v_item.product_id and track_inventory;
    end if;
  end loop;

  update public.student_fee_assignments
  set is_active = false, payment_status = 'inactive', balance = 0, updated_at = now()
  where id = v_order.assignment_row_id and coalesce(amount_paid,0) = 0;

  update public.fees set status = 'inactive', target_ids = '{}'::uuid[], updated_at = now()
  where id = v_order.fee_id;

  update public.store_orders
  set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(), updated_at = now()
  where id = p_order_id;

  insert into public.store_order_events(order_id,event_type,performed_by,notes)
  values(p_order_id,'ORDER_CANCELLED',auth.uid(),'Unpaid order cancelled and reserved stock released');
end;
$$;

revoke all on function public.cancel_store_order(uuid) from public;
grant execute on function public.cancel_store_order(uuid) to authenticated;

-- Product images use a dedicated public-read bucket with branch-scoped manager writes.
insert into storage.buckets (id, name, public)
values ('store-products', 'store-products', true)
on conflict (id) do update set public = excluded.public;

create policy store_product_images_public_read
on storage.objects for select
to public
using (bucket_id = 'store-products');

create policy store_product_images_manager_insert
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'store-products'
  and public.current_user_has_role(array['admin','super_admin','director','record_keeper'])
  and (
    public.current_user_has_role(array['super_admin'])
    or (storage.foldername(name))[1] = public.current_user_branch_id()::text
  )
);

create policy store_product_images_manager_update
on storage.objects for update
to authenticated
using (
  bucket_id = 'store-products'
  and public.current_user_has_role(array['admin','super_admin','director','record_keeper'])
  and (
    public.current_user_has_role(array['super_admin'])
    or (storage.foldername(name))[1] = public.current_user_branch_id()::text
  )
)
with check (
  bucket_id = 'store-products'
  and public.current_user_has_role(array['admin','super_admin','director','record_keeper'])
  and (
    public.current_user_has_role(array['super_admin'])
    or (storage.foldername(name))[1] = public.current_user_branch_id()::text
  )
);

create policy store_product_images_manager_delete
on storage.objects for delete
to authenticated
using (
  bucket_id = 'store-products'
  and public.current_user_has_role(array['admin','super_admin','director','record_keeper'])
  and (
    public.current_user_has_role(array['super_admin'])
    or (storage.foldername(name))[1] = public.current_user_branch_id()::text
  )
);


-- Existing student Pay Bill bank transfers are inserted as pending and approved later.
-- On approval, post the payment to the existing assignment ledger exactly once.
create table if not exists public.payment_assignment_sync (
  payment_id uuid primary key references public.payments(id) on delete cascade,
  synced_at timestamptz not null default now()
);
alter table public.payment_assignment_sync enable row level security;
revoke all on table public.payment_assignment_sync from anon, authenticated;

create or replace function public.sync_approved_payment_to_fee_assignment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_paid numeric(12,2);
begin
  if lower(coalesce(new.status,'')) not in ('completed','success','successful','paid','approved')
     or lower(coalesce(old.status,'')) in ('completed','success','successful','paid','approved')
     or new.assignment_id is null then
    return new;
  end if;

  insert into public.payment_assignment_sync(payment_id)
  values(new.id)
  on conflict (payment_id) do nothing;

  if not found then
    return new;
  end if;

  v_paid := coalesce(nullif(new.amount_paid,0), new.amount, 0);

  update public.student_fee_assignments
  set amount_paid = least(coalesce(amount_due,0), coalesce(amount_paid,0) + v_paid),
      balance = greatest(0, coalesce(amount_due,0) - (coalesce(amount_paid,0) + v_paid)),
      payment_status = case
        when greatest(0, coalesce(amount_due,0) - (coalesce(amount_paid,0) + v_paid)) <= 0 then 'paid'
        else 'partial'
      end,
      updated_at = now()
  where id = new.assignment_id
    and student_id = new.student_id
    and is_active = true;

  if not found then
    delete from public.payment_assignment_sync where payment_id = new.id;
  end if;

  return new;
end;
$$;

revoke all on function public.sync_approved_payment_to_fee_assignment() from public;

drop trigger if exists trg_sync_approved_payment_to_fee_assignment on public.payments;
create trigger trg_sync_approved_payment_to_fee_assignment
after update of status on public.payments
for each row
when (
  lower(coalesce(new.status,'')) in ('completed','success','successful','paid','approved')
  and lower(coalesce(old.status,'')) not in ('completed','success','successful','paid','approved')
)
execute function public.sync_approved_payment_to_fee_assignment();
