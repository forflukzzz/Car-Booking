-- Run after user_directory_auth.sql, cars.sql, borrow_records.sql,
-- push_subscriptions.sql, and vehicle_issue_reports.sql.

alter table public.borrow_records
  add column if not exists reserved_at timestamptz,
  add column if not exists borrowed_at timestamptz,
  add column if not exists returned_at timestamptz,
  add column if not exists returned_by text;

create or replace function public.current_directory_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select directory.role
    from public.user_directory as directory
    where directory.auth_user_id = auth.uid()
    limit 1
  ), '');
$$;

create or replace function public.current_directory_uid()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select lower(btrim(directory.uid))
    from public.user_directory as directory
    where directory.auth_user_id = auth.uid()
    limit 1
  ), '');
$$;

create or replace function public.current_directory_name()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select btrim(directory.name)
    from public.user_directory as directory
    where directory.auth_user_id = auth.uid()
    limit 1
  ), '');
$$;

revoke all on function public.current_directory_role() from public, anon, authenticated;
revoke all on function public.current_directory_uid() from public, anon, authenticated;
revoke all on function public.current_directory_name() from public, anon, authenticated;
grant execute on function public.current_directory_role() to authenticated;
grant execute on function public.current_directory_uid() to authenticated;
grant execute on function public.current_directory_name() to authenticated;

update public.borrow_records as borrow
set requester_uid = lower(btrim(directory.uid))
from public.user_directory as directory
where borrow.requester_uid is null
  and borrow.requester ~* '\(UID:\s*[^)]+\)\s*$'
  and lower(btrim(directory.uid)) = lower(btrim((regexp_match(borrow.requester, '\(UID:\s*([^)]+)\)\s*$'))[1]))
  and lower(btrim(directory.name))
    = lower(btrim(regexp_replace(borrow.requester, '\s*\(UID:\s*[^)]+\)\s*$', '', 'i')));

create table if not exists public.borrow_activity_notifications (
  borrow_record_id bigint not null references public.borrow_records(id) on delete cascade,
  activity_type text not null check (activity_type in ('borrow', 'return', 'issue')),
  created_at timestamptz not null default now(),
  primary key (borrow_record_id, activity_type)
);
alter table public.borrow_activity_notifications enable row level security;
revoke all on public.borrow_activity_notifications from public, anon, authenticated;
grant insert, delete on public.borrow_activity_notifications to service_role;

do $$
declare
  policy_row record;
begin
  for policy_row in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in ('cars', 'car_service_records', 'borrow_records', 'push_subscriptions', 'vehicle_issue_reports')
  loop
    execute format('drop policy if exists %I on %I.%I', policy_row.policyname, policy_row.schemaname, policy_row.tablename);
  end loop;
end;
$$;

alter table public.cars enable row level security;
alter table public.car_service_records enable row level security;
alter table public.borrow_records enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.vehicle_issue_reports enable row level security;

revoke all on public.cars, public.car_service_records, public.borrow_records,
  public.push_subscriptions, public.vehicle_issue_reports from public, anon, authenticated;

grant select on public.cars to anon, authenticated;
grant select, insert, update, delete on public.cars to authenticated;
grant select, insert, update, delete on public.car_service_records to authenticated;
grant select on public.borrow_records to authenticated;
grant insert (
  date, start_time, end_time, plate, model, car_id, vehicle_id, requester,
  requester_uid, purpose, mileage, start_mileage, end_mileage, return_date,
  distance, status
) on public.borrow_records to authenticated;
grant update on public.borrow_records to authenticated;
grant select on public.push_subscriptions to authenticated;
grant insert (user_uid, endpoint, p256dh, auth, enabled) on public.push_subscriptions to authenticated;
grant update (user_uid, endpoint, p256dh, auth, enabled) on public.push_subscriptions to authenticated;
grant select on public.vehicle_issue_reports to authenticated;
grant insert (borrow_record_id, car_id, plate, model, requester, issue_description)
  on public.vehicle_issue_reports to authenticated;
grant usage, select on sequence public.cars_id_seq to authenticated;
grant usage, select on sequence public.car_service_records_id_seq to authenticated;
grant usage, select on sequence public.borrow_records_id_seq to authenticated;
grant usage, select on sequence public.push_subscriptions_id_seq to authenticated;
grant usage, select on sequence public.vehicle_issue_reports_id_seq to authenticated;

create policy "Public can read cars"
on public.cars for select to anon, authenticated
using (true);

create policy "Managers can manage cars"
on public.cars for all to authenticated
using (public.current_directory_role() in ('manager', 'admin'))
with check (public.current_directory_role() in ('manager', 'admin'));

create policy "Authenticated users can read service records"
on public.car_service_records for select to authenticated
using (true);

create policy "Managers can manage service records"
on public.car_service_records for all to authenticated
using (public.current_directory_role() in ('manager', 'admin'))
with check (public.current_directory_role() in ('manager', 'admin'));

create policy "Authenticated users can read borrow records"
on public.borrow_records for select to authenticated
using (true);

create policy "Users can create their own borrow records"
on public.borrow_records for insert to authenticated
with check (
  lower(btrim(requester_uid)) = public.current_directory_uid()
  and status in ('reserved', 'in-use')
  and length(btrim(requester)) between 1 and 200
  and length(btrim(date)) > 0
  and length(btrim(plate)) > 0
  and length(btrim(model)) > 0
  and length(btrim(purpose)) between 1 and 2000
  and coalesce(borrow_records.vehicle_id, borrow_records.car_id) is not null
  and exists (
    select 1
    from public.cars as car
    where car.id = coalesce(borrow_records.vehicle_id, borrow_records.car_id)
      and car.plate = borrow_records.plate
      and car.model = borrow_records.model
  )
);

create or replace function public.guard_borrow_record_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if lower(btrim(new.requester_uid)) <> public.current_directory_uid() then
    raise exception 'Borrow records must belong to the signed-in user';
  end if;
  if lower(btrim(regexp_replace(new.requester, '\s*\(UID:\s*[^)]+\)\s*$', '', 'i')))
    <> lower(public.current_directory_name())
  then
    raise exception 'Borrower name must match the signed-in profile';
  end if;
  new.returned_by := null;
  new.returned_at := null;
  return new;
end;
$$;

revoke all on function public.guard_borrow_record_insert() from public, anon, authenticated;

drop trigger if exists guard_borrow_record_insert on public.borrow_records;
create trigger guard_borrow_record_insert
before insert on public.borrow_records
for each row execute function public.guard_borrow_record_insert();

create policy "Owners and admins can update borrow records"
on public.borrow_records for update to authenticated
using (
  lower(btrim(requester_uid)) = public.current_directory_uid()
  or public.current_directory_role() = 'admin'
)
with check (
  lower(btrim(requester_uid)) = public.current_directory_uid()
  or public.current_directory_role() = 'admin'
);

create policy "Users can read their own push subscriptions"
on public.push_subscriptions for select to authenticated
using (lower(btrim(user_uid)) = public.current_directory_uid());

create policy "Users can register their own push subscriptions"
on public.push_subscriptions for insert to authenticated
with check (lower(btrim(user_uid)) = public.current_directory_uid());

create policy "Users can update their own push subscriptions"
on public.push_subscriptions for update to authenticated
using (lower(btrim(user_uid)) = public.current_directory_uid())
with check (lower(btrim(user_uid)) = public.current_directory_uid());

create policy "Authenticated users can read issue reports"
on public.vehicle_issue_reports for select to authenticated
using (true);

create policy "Owners and admins can submit issue reports"
on public.vehicle_issue_reports for insert to authenticated
with check (
  length(btrim(issue_description)) between 1 and 2000
  and exists (
    select 1
    from public.borrow_records as borrow
    where borrow.id = vehicle_issue_reports.borrow_record_id
      and borrow.status = 'returned'
      and borrow.car_id = vehicle_issue_reports.car_id
      and borrow.plate = vehicle_issue_reports.plate
      and borrow.model = vehicle_issue_reports.model
      and borrow.requester = vehicle_issue_reports.requester
      and (
        lower(btrim(borrow.requester_uid)) = public.current_directory_uid()
        or public.current_directory_role() = 'admin'
      )
  )
);

create or replace function public.guard_borrow_record_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_uid text := public.current_directory_uid();
  current_role text := public.current_directory_role();
  today_text text := to_char(timezone('Asia/Bangkok', now())::date, 'YYYY-MM-DD');
  now_text text := to_char(timezone('Asia/Bangkok', now()), 'HH24:MI');
begin
  if new.id is distinct from old.id
    or new.user_id is distinct from old.user_id
    or new.created_at is distinct from old.created_at
    or new.reserved_at is distinct from old.reserved_at
    or new.borrowed_at is distinct from old.borrowed_at
  then
    raise exception 'Borrow record audit fields cannot be changed';
  end if;

  if new.returned_by is distinct from old.returned_by
    and not (old.status = 'in-use' and new.status = 'returned')
  then
    raise exception 'Returner cannot be changed';
  end if;

  if new.date is distinct from old.date
    or new.start_time is distinct from old.start_time
    or new.end_time is distinct from old.end_time
    or new.plate is distinct from old.plate
    or new.model is distinct from old.model
    or new.car_id is distinct from old.car_id
    or new.vehicle_id is distinct from old.vehicle_id
    or new.requester is distinct from old.requester
    or new.requester_uid is distinct from old.requester_uid
    or new.purpose is distinct from old.purpose
    or new.mileage is distinct from old.mileage
    or new.start_mileage is distinct from old.start_mileage
  then
    raise exception 'Borrow record details cannot be changed';
  end if;

  if old.status = 'reserved'
    and new.status = 'in-use'
    and new.date ~ '^\d{4}-\d{2}-\d{2}$'
    and (
      new.date < today_text
      or (
        new.date = today_text
        and coalesce(nullif(left(new.start_time, 5), ''), '00:00') <= now_text
      )
    )
    and new.return_date is not distinct from old.return_date
    and new.end_mileage is not distinct from old.end_mileage
    and new.distance is not distinct from old.distance
    and new.returned_by is not distinct from old.returned_by
    and new.returned_at is not distinct from old.returned_at
  then
    return new;
  end if;

  if old.status = 'reserved'
    and new.status = 'cancelled'
    and lower(btrim(old.requester_uid)) = current_uid
    and new.return_date is not distinct from old.return_date
    and new.end_mileage is not distinct from old.end_mileage
    and new.distance is not distinct from old.distance
    and new.returned_by is not distinct from old.returned_by
    and new.returned_at is not distinct from old.returned_at
  then
    return new;
  end if;

  if old.status = 'in-use'
    and new.status = 'returned'
    and (
      lower(btrim(old.requester_uid)) = current_uid
      or current_role = 'admin'
    )
  then
    if length(btrim(coalesce(new.end_mileage, ''))) = 0
      or length(btrim(coalesce(new.return_date, ''))) = 0
      or length(btrim(coalesce(new.distance, ''))) = 0
    then
      raise exception 'Return mileage, date, and distance are required';
    end if;
    new.returned_at := now();
    new.returned_by := case
      when current_role = 'admin' then 'Admin'
      else public.current_directory_name()
    end;
    return new;
  end if;

  raise exception 'This borrow record transition is not permitted';
end;
$$;

revoke all on function public.guard_borrow_record_update() from public, anon, authenticated;

drop trigger if exists guard_borrow_record_update on public.borrow_records;
create trigger guard_borrow_record_update
before update on public.borrow_records
for each row execute function public.guard_borrow_record_update();

create or replace function public.recalculate_car_booking_status(target_car_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  has_current_use boolean;
  has_reservation boolean;
begin
  if target_car_id is null then return; end if;
  select
    exists (
      select 1 from public.borrow_records
      where coalesce(vehicle_id, car_id) = target_car_id and status = 'in-use'
    ),
    exists (
      select 1 from public.borrow_records
      where coalesce(vehicle_id, car_id) = target_car_id and status = 'reserved'
    )
  into has_current_use, has_reservation;

  update public.cars
  set status = case
        when has_current_use then 'busy'
        when has_reservation then 'reserved'
        else 'available'
      end,
      request_disabled = has_current_use
  where id = target_car_id;
end;
$$;

create or replace function public.sync_car_state_from_borrow_record()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_car_id bigint := coalesce(new.vehicle_id, new.car_id);
  old_car_id bigint;
begin
  if tg_op = 'UPDATE' then
    old_car_id := coalesce(old.vehicle_id, old.car_id);
    if old_car_id is distinct from new_car_id then
      perform public.recalculate_car_booking_status(old_car_id);
    end if;
    if old.status <> 'returned' and new.status = 'returned' then
      update public.cars
      set mileage = new.end_mileage,
          last_used = split_part(new.return_date, ' ', 1)
      where id = new_car_id
        and nullif(btrim(new.end_mileage), '') is not null;
    end if;
  end if;

  perform public.recalculate_car_booking_status(new_car_id);
  return new;
end;
$$;

revoke all on function public.recalculate_car_booking_status(bigint) from public, anon, authenticated;
revoke all on function public.sync_car_state_from_borrow_record() from public, anon, authenticated;

drop trigger if exists sync_car_state_from_borrow_record on public.borrow_records;
create trigger sync_car_state_from_borrow_record
after insert or update of status, car_id, vehicle_id on public.borrow_records
for each row execute function public.sync_car_state_from_borrow_record();

create or replace function public.activate_due_borrow_reservations()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.borrow_records
  set status = 'in-use'
  where status = 'reserved'
    and date ~ '^\d{4}-\d{2}-\d{2}$'
    and (
      date < to_char(timezone('Asia/Bangkok', now())::date, 'YYYY-MM-DD')
      or (
        date = to_char(timezone('Asia/Bangkok', now())::date, 'YYYY-MM-DD')
        and coalesce(nullif(left(start_time, 5), ''), '00:00') <= to_char(timezone('Asia/Bangkok', now()), 'HH24:MI')
      )
    );
end;
$$;

revoke all on function public.activate_due_borrow_reservations() from public, anon, authenticated;
grant execute on function public.activate_due_borrow_reservations() to authenticated;

do $$
declare
  policy_row record;
begin
  for policy_row in
    select policyname
    from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and (
        policyname in ('Public can view car images', 'Public can upload car images')
        or coalesce(qual, '') ilike '%car-images%'
        or coalesce(with_check, '') ilike '%car-images%'
      )
  loop
    execute format('drop policy if exists %I on storage.objects', policy_row.policyname);
  end loop;
end;
$$;

create policy "Public can view car images"
on storage.objects for select to anon, authenticated
using (bucket_id = 'car-images');

create policy "Managers can upload car images"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'car-images'
  and public.current_directory_role() in ('manager', 'admin')
);

notify pgrst, 'reload schema';
