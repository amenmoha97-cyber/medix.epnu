-- Extend the existing schedule type constraint without changing existing rows.
alter table public.nova_weekly_schedules
  drop constraint if exists nova_schedule_type_check,
  add constraint nova_schedule_type_check
    check (schedule_type in ('weekly', 'exam', 'content_to_date'));
