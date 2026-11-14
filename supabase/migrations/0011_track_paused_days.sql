-- current_month counts raw calendar days since start_date and never reads
-- clients.status, so a client paused for a while and then resumed has their
-- month count overstated by however long they were paused. Fix it by
-- tracking paused time (paused_at: when the current pause began, if any;
-- total_paused_days: accumulated from past pauses) and shifting the date
-- current_month/total_months are computed "as of" backward by that amount.
--
-- Extracted into a function instead of inlining the math into the view
-- (as 0007/0008/0009 each did) so the one date-shifting concept is defined
-- once and both current_month's calendar-aware age() math and any future
-- caller can reuse it, rather than re-pasting the whole view again.
alter table clients add column if not exists paused_at timestamptz;
alter table clients add column if not exists total_paused_days numeric not null default 0;

create or replace function coaching_as_of(
  total_paused_days numeric,
  status text,
  paused_at timestamptz,
  as_of date default current_date
) returns date
language sql
stable
as $$
  select (
    as_of::timestamptz
    - (
        total_paused_days
        + case
            when status = 'paused' and paused_at is not null
              then extract(epoch from (now() - paused_at)) / 86400
            else 0
          end
      ) * interval '1 day'
  )::date;
$$;

-- `create or replace view` requires the existing columns to keep their
-- exact name/type/position (0007's note on this still applies) — and this
-- project's migrations 0009/0010 were apparently never run against this
-- database, so the live view is still missing `total_months` entirely.
-- Rather than guess at the live column order, drop and recreate outright.
drop view if exists client_overview;

create view client_overview as
select
  c.id, c.full_name, c.email, c.phone, c.instagram, c.country, c.timezone, c.age, c.avatar_url,
  c.start_date, c.end_date, c.program_type, c.status, c.goals, c.notes,
  c.payment_amount, c.payment_currency, c.payment_frequency, c.next_payment_date,
  c.tags, c.created_by, c.created_at, c.updated_at,
  case
    when c.start_date is not null
      and c.start_date <= coaching_as_of(c.total_paused_days, c.status, c.paused_at) then
      greatest(
        1,
        (
          date_part('year', age(coaching_as_of(c.total_paused_days, c.status, c.paused_at), c.start_date)) * 12
          + date_part('month', age(coaching_as_of(c.total_paused_days, c.status, c.paused_at), c.start_date))
          + 1
        )::int
      )
  end as current_month,
  case
    when c.start_date is not null and c.end_date is not null and c.end_date >= c.start_date then
      greatest(
        1,
        round(
          date_part('year', age(c.end_date, c.start_date)) * 12
            + date_part('month', age(c.end_date, c.start_date))
            + date_part('day', age(c.end_date, c.start_date)) / 30.0
        )::int
      )
  end as total_months,
  (c.next_payment_date is not null and c.next_payment_date < current_date) as payment_overdue,
  (c.next_payment_date is not null
    and c.next_payment_date >= current_date
    and c.next_payment_date <= current_date + interval '7 days') as payment_due_soon,
  (c.end_date is not null
    and c.end_date >= current_date
    and c.end_date <= current_date + interval '14 days') as coaching_ending_soon,
  c.coach_id,
  c.last_milestone_month,
  c.completion_email_sent,
  c.last_reengagement_sent_at,
  c.paused_at,
  c.total_paused_days
from clients c;
