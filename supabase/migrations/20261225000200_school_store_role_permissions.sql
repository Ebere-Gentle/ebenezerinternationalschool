-- School Store permissions: only branch_admin and record_keeper may manage their own branch.
-- Catalogue visibility is available to every authenticated role in their assigned branch.

drop policy if exists store_categories_manage on public.store_categories;
create policy store_categories_manage on public.store_categories
for all to authenticated
using (
  public.current_user_has_role(array['branch_admin','record_keeper'])
  and branch_id = public.current_user_branch_id()
)
with check (
  public.current_user_has_role(array['branch_admin','record_keeper'])
  and branch_id = public.current_user_branch_id()
);

drop policy if exists store_products_manage on public.store_products;
create policy store_products_manage on public.store_products
for all to authenticated
using (
  public.current_user_has_role(array['branch_admin','record_keeper'])
  and branch_id = public.current_user_branch_id()
)
with check (
  public.current_user_has_role(array['branch_admin','record_keeper'])
  and branch_id = public.current_user_branch_id()
);

drop policy if exists store_prices_manage on public.store_product_class_prices;
create policy store_prices_manage on public.store_product_class_prices
for all to authenticated
using (
  public.current_user_has_role(array['branch_admin','record_keeper'])
  and exists (
    select 1 from public.store_products p
    where p.id = product_id
      and p.branch_id = public.current_user_branch_id()
  )
)
with check (
  public.current_user_has_role(array['branch_admin','record_keeper'])
  and exists (
    select 1 from public.store_products p
    where p.id = product_id
      and p.branch_id = public.current_user_branch_id()
  )
);

-- Any authenticated user can see the published class prices for their own branch.
drop policy if exists store_prices_read on public.store_product_class_prices;
create policy store_prices_read on public.store_product_class_prices
for select to authenticated
using (
  is_available
  and exists (
    select 1 from public.store_products p
    where p.id = product_id
      and p.is_active
      and p.branch_id = public.current_user_branch_id()
  )
);

drop policy if exists store_orders_read on public.store_orders;
create policy store_orders_read on public.store_orders
for select to authenticated
using (
  student_id in (select s.id from public.students s where s.user_id = auth.uid())
  or (
    public.current_user_has_role(array['branch_admin','record_keeper'])
    and branch_id = public.current_user_branch_id()
  )
);

drop policy if exists store_order_items_read on public.store_order_items;
create policy store_order_items_read on public.store_order_items
for select to authenticated
using (
  exists (
    select 1 from public.store_orders o
    where o.id = order_id
      and (
        o.student_id in (select s.id from public.students s where s.user_id = auth.uid())
        or (
          public.current_user_has_role(array['branch_admin','record_keeper'])
          and o.branch_id = public.current_user_branch_id()
        )
      )
  )
);

drop policy if exists store_order_events_read on public.store_order_events;
create policy store_order_events_read on public.store_order_events
for select to authenticated
using (
  exists (
    select 1 from public.store_orders o
    where o.id = order_id
      and (
        o.student_id in (select s.id from public.students s where s.user_id = auth.uid())
        or (
          public.current_user_has_role(array['branch_admin','record_keeper'])
          and o.branch_id = public.current_user_branch_id()
        )
      )
  )
);

-- Rebuild the collection RPC with the same strict branch-scoped manager rule.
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
  if not public.current_user_has_role(array['branch_admin','record_keeper']) then
    raise exception 'Not authorised to release store items';
  end if;

  select i.* into v_item from public.store_order_items i
  where i.id = p_order_item_id for update;
  if v_item.id is null then raise exception 'Order item not found'; end if;

  select o.* into v_order from public.store_orders o
  where o.id = v_item.order_id for update;

  if v_order.id is null or v_order.branch_id <> public.current_user_branch_id() then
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

-- Store product images: branch_admin and record_keeper only, restricted to their branch folder.
drop policy if exists store_product_images_manager_insert on storage.objects;
create policy store_product_images_manager_insert
on storage.objects for insert to authenticated
with check (
  bucket_id = 'store-products'
  and public.current_user_has_role(array['branch_admin','record_keeper'])
  and (storage.foldername(name))[1] = public.current_user_branch_id()::text
);

drop policy if exists store_product_images_manager_update on storage.objects;
create policy store_product_images_manager_update
on storage.objects for update to authenticated
using (
  bucket_id = 'store-products'
  and public.current_user_has_role(array['branch_admin','record_keeper'])
  and (storage.foldername(name))[1] = public.current_user_branch_id()::text
)
with check (
  bucket_id = 'store-products'
  and public.current_user_has_role(array['branch_admin','record_keeper'])
  and (storage.foldername(name))[1] = public.current_user_branch_id()::text
);

drop policy if exists store_product_images_manager_delete on storage.objects;
create policy store_product_images_manager_delete
on storage.objects for delete to authenticated
using (
  bucket_id = 'store-products'
  and public.current_user_has_role(array['branch_admin','record_keeper'])
  and (storage.foldername(name))[1] = public.current_user_branch_id()::text
);
