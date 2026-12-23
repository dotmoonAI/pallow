-- How often each person has talked to Pallow this week. Only the server can change it.
create table public.pallow_usage (
  user_id uuid not null references auth.users on delete cascade,
  week date not null,
  used integer not null default 0 check (used >= 0),
  last_take uuid,
  tries integer not null default 0,
  primary key (user_id, week)
);
alter table public.pallow_usage enable row level security;
revoke all on public.pallow_usage from anon, authenticated;
grant select on public.pallow_usage to authenticated, service_role;
create policy "People can see their own Pallow usage" on public.pallow_usage
  for select to authenticated using ((select auth.uid()) = user_id);

-- Counts one take, in one step, so two at once can't slip past the limit. Trying the same take again is free, three times.
-- Returns how many were used, or null if that would go over.
create function public.pallow_spend(person uuid, take uuid, ceiling integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare total integer;
begin
  insert into public.pallow_usage as u (user_id, week, used, last_take)
  values (person, date_trunc('week', now() at time zone 'utc')::date, 1, take)
  on conflict (user_id, week) do update set
    used = case when u.last_take = excluded.last_take and u.tries < 3 then u.used else u.used + 1 end,
    tries = case when u.last_take = excluded.last_take and u.tries < 3 then u.tries + 1 else 0 end,
    last_take = excluded.last_take
    where (u.last_take = excluded.last_take and u.tries < 3) or u.used < ceiling
  returning u.used into total;
  return total;
end $$;
revoke all on function public.pallow_spend from public, anon, authenticated;
grant execute on function public.pallow_spend to service_role;

-- Gives a take back when the door never opened.
create function public.pallow_refund(person uuid, take uuid) returns void
language sql security definer set search_path = '' as $$
  update public.pallow_usage set used = greatest(used - 1, 0), last_take = null, tries = 0
  where user_id = person and week = date_trunc('week', now() at time zone 'utc')::date and last_take = take;
$$;
revoke all on function public.pallow_refund from public, anon, authenticated;
grant execute on function public.pallow_refund to service_role;
