alter table public.borrow_records
  add column if not exists returned_by text;

notify pgrst, 'reload schema';
