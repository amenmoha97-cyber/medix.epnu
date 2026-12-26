-- MEDIX: five-year academic structure, academic year 2026/2027
-- Additive migration. Take a Supabase backup before applying.
-- Existing MEDIX content is retained and assigned to Year 2.
begin;

alter table public.nova_content_files
  add column if not exists academic_year smallint not null default 2,
  add column if not exists academic_term smallint not null default 1;
alter table public.nova_content_blocks
  add column if not exists academic_year smallint not null default 2,
  add column if not exists academic_term smallint not null default 1;
alter table public.nova_site_assets
  add column if not exists academic_year smallint not null default 2,
  add column if not exists academic_term smallint not null default 1;
alter table public.nova_weekly_schedules
  add column if not exists academic_year smallint not null default 2,
  add column if not exists academic_term smallint not null default 1;

-- Current uploaded files belong to the existing Year 2 B2/CVS content.
update public.nova_content_files
set academic_year=2,
    academic_term=case when block_code in ('B3','B4','B5') then 2 else 1 end;
update public.nova_content_blocks
set academic_year=2,
    academic_term=case when block_code in ('B3','B4','B5') then 2 else 1 end;

-- Block codes repeat across years and, in some years, across terms.
alter table public.nova_content_blocks
  drop constraint if exists nova_content_blocks_block_code_key,
  drop constraint if exists nova_content_blocks_block_code_check;
alter table public.nova_content_blocks
  add constraint nova_content_blocks_block_code_check
    check (block_code = any (array['B1','B2','B3','B4','B5','B6','B7','B8']::text[])),
  add constraint nova_content_blocks_year_term_check
    check (academic_year between 1 and 5 and academic_term in (1,2)),
  add constraint nova_content_blocks_year_term_block_key
    unique (academic_year,academic_term,block_code);

alter table public.nova_content_files
  drop constraint if exists nova_content_files_block_code_check;
alter table public.nova_content_files
  add constraint nova_content_files_block_code_check
    check (block_code = any (array['B1','B2','B3','B4','B5','B6','B7','B8']::text[])),
  add constraint nova_content_files_year_term_check
    check (academic_year between 1 and 5 and academic_term in (1,2));

alter table public.nova_site_assets
  drop constraint if exists nova_site_assets_block_code_check;
alter table public.nova_site_assets
  add constraint nova_site_assets_block_code_check
    check (block_code is null or block_code = any (array['B1','B2','B3','B4','B5','B6','B7','B8']::text[])),
  add constraint nova_site_assets_year_term_check
    check (academic_year between 1 and 5 and academic_term in (1,2));

alter table public.nova_weekly_schedules
  drop constraint if exists nova_weekly_schedules_block_code_check;
alter table public.nova_weekly_schedules
  add constraint nova_weekly_schedules_block_code_check
    check (block_code is null or block_code = any (array['B1','B2','B3','B4','B5','B6','B7','B8']::text[])),
  add constraint nova_weekly_schedules_year_term_check
    check (academic_year between 1 and 5 and academic_term in (1,2));

create index if not exists nova_content_files_academic_scope_idx
  on public.nova_content_files(academic_year,academic_term,block_code,subject_name,sort_order);
create index if not exists nova_content_blocks_academic_scope_idx
  on public.nova_content_blocks(academic_year,academic_term,sort_order);
create index if not exists nova_site_assets_academic_scope_idx
  on public.nova_site_assets(academic_year,academic_term,block_code,sort_order);
create index if not exists nova_weekly_schedules_academic_scope_idx
  on public.nova_weekly_schedules(academic_year,academic_term,block_code,week_number);

insert into public.nova_content_blocks
  (academic_year,academic_term,block_code,title,is_visible,is_locked,sort_order)
values
  (1,1,'B1','Introduction to Medicine',true,false,1),(1,1,'B2','Man & Environment',true,false,2),(1,1,'B3','Nutrition & Metabolism',true,false,3),
  (1,2,'B4','Growth & Development',true,false,1),(1,2,'B5','Principles of the Diseases',true,false,2),(1,2,'B6','Urinary System',true,false,3),
  (2,1,'B1','Musculoskeletal System & Integumentary System',true,false,1),
  (2,1,'B2','Cardiovascular System & Blood and Lymphatics',true,false,2),
  (2,2,'B3','Endocrine System & Reproductive System',true,false,1),(2,2,'B4','Respiratory System',true,false,2),(2,2,'B5','Psychology and Behavioral Sciences',true,false,3),
  (3,1,'B1','Nervous System',true,false,1),(3,1,'B2','Special Senses',true,false,2),(3,1,'B3','Digestive System',true,false,3),
  (3,2,'B3','Anesthesiology & Critical Care',true,false,1),(3,2,'B4','Basic Radiology and Clinical Pathology',true,false,2),(3,2,'B5','Otorhinolaryngology',true,false,3),(3,2,'B6','Psychiatry',true,false,4),
  (4,1,'B1','Infectious Diseases & Tropical Medicine',true,false,1),(4,1,'B2','Dermatology & Andrology',true,false,2),(4,1,'B3','Orthopedic Surgery & Traumatology',true,false,3),(4,1,'B4','Emergency Medicine',true,false,4),
  (4,2,'B1','Obstetrics & Gynecology',true,false,1),(4,2,'B2','Ophthalmology',true,false,2),(4,2,'B3','Pediatrics 1',true,false,3),
  (5,1,'B1','Internal Medicine II',true,false,1),(5,1,'B2','General Surgery II',true,false,2),(5,1,'B3','Otorhinolaryngology',true,false,3),
  (5,2,'B1','Internal Medicine III',true,false,1),(5,2,'B2','General Surgery III',true,false,2),(5,2,'B3','Orthopedic Surgery & Traumatology',true,false,3),(5,2,'B4','Emergency Medicine',true,false,4),(5,2,'B5','Anesthesiology & Critical Care',true,false,5)
on conflict (academic_year,academic_term,block_code) do nothing;


-- Backfill the remaining resources and historical editor events.
update public.nova_site_assets set academic_term=case when block_code in ('B3','B4','B5') then 2 else 1 end;
update public.nova_weekly_schedules set academic_term=case when block_code in ('B3','B4','B5') then 2 else 1 end;
alter table public.medix_editor_events
  add column academic_year smallint not null default 2,
  add column academic_term smallint not null default 1;
update public.medix_editor_events set academic_term=case when block_code in ('B3','B4','B5') then 2 else 1 end;

-- Require a catalog block for every block-specific resource.
alter table public.nova_content_files add constraint nova_files_academic_block_fk
  foreign key (academic_year,academic_term,block_code) references public.nova_content_blocks(academic_year,academic_term,block_code);
alter table public.nova_site_assets add constraint nova_assets_academic_block_fk
  foreign key (academic_year,academic_term,block_code) references public.nova_content_blocks(academic_year,academic_term,block_code);
alter table public.nova_weekly_schedules add constraint nova_schedules_academic_block_fk
  foreign key (academic_year,academic_term,block_code) references public.nova_content_blocks(academic_year,academic_term,block_code);

drop index if exists public.nova_one_book_per_subject_block;
create unique index nova_one_book_per_subject_block on public.nova_content_files
  (academic_year,academic_term,block_code,lower(btrim(subject_name))) where category='Book';

-- Exact editor assignments. Preserve existing Year 2 privileges and any existing year grants.
create table public.medix_editor_academic_scopes (
  user_id uuid not null references public.medix_editors(user_id) on delete cascade,
  academic_year smallint not null,
  academic_term smallint not null,
  block_code text not null,
  primary key (user_id,academic_year,academic_term,block_code),
  foreign key (academic_year,academic_term,block_code)
    references public.nova_content_blocks(academic_year,academic_term,block_code)
);
alter table public.medix_editor_academic_scopes enable row level security;
grant select,insert,delete on public.medix_editor_academic_scopes to authenticated;
create policy medix_editor_scopes_owner on public.medix_editor_academic_scopes for all to authenticated
  using (nova_is_super_admin()) with check (nova_is_super_admin());
create policy medix_editor_scopes_self on public.medix_editor_academic_scopes for select to authenticated
  using (user_id=auth.uid() and medix_is_editor());

insert into public.medix_editor_academic_scopes
select e.user_id,b.academic_year,b.academic_term,b.block_code
from public.medix_editors e cross join public.nova_content_blocks b
where (b.academic_year=2 and b.block_code in ('B2','B3','B4','B5'))
  or exists (select 1 from public.medix_year_editor_assignments a
    where a.user_id=e.user_id and a.academic_year=b.academic_year)
on conflict do nothing;

-- Keep the default access for newly created editor accounts.
create or replace function public.medix_seed_editor_scopes()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $
begin
  insert into public.medix_editor_academic_scopes
  select new.user_id,b.academic_year,b.academic_term,b.block_code
  from public.nova_content_blocks b
  where b.academic_year=2 and b.block_code in ('B2','B3','B4','B5')
  on conflict do nothing;
  return new;
end $;
revoke all on function public.medix_seed_editor_scopes() from public;
create trigger medix_seed_editor_scopes after insert on public.medix_editors
for each row execute function public.medix_seed_editor_scopes();

create or replace function public.medix_editor_has_block(p_year integer,p_term integer,p_block text)
returns boolean language sql stable security definer set search_path = pg_catalog,public as $$
  select exists (
    select 1 from public.medix_editors e
    join public.medix_editor_academic_scopes b on b.user_id=e.user_id
      and b.academic_year=p_year and b.academic_term=p_term and b.block_code=p_block
    where e.user_id=auth.uid() and e.is_active
  )
$$;
revoke all on function public.medix_editor_has_block(integer,integer,text) from public;
grant execute on function public.medix_editor_has_block(integer,integer,text) to authenticated;

create or replace function public.medix_my_editor_profile()
returns jsonb language sql stable security definer set search_path=pg_catalog,public as $$
  select jsonb_build_object('user_id',e.user_id,'display_name',e.display_name,'is_active',e.is_active,
    'assigned_scopes',coalesce((select jsonb_agg(jsonb_build_object(
      'academic_year',b.academic_year,'academic_term',b.academic_term,'block_code',b.block_code)
      order by b.academic_year,b.academic_term,b.sort_order) from public.nova_content_blocks b
      where public.medix_editor_has_block(b.academic_year,b.academic_term,b.block_code)),'[]'::jsonb))
  from public.medix_editors e where e.user_id=auth.uid() and e.is_active
$$;

-- Legacy unscoped authorization fails closed.
create or replace function public.medix_editor_has_block(p_block text)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$ select false $$;

create or replace function public.medix_block_is_locked(p_year integer,p_term integer,p_block text)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
  select exists (select 1 from public.nova_content_blocks
    where academic_year=p_year and academic_term=p_term and block_code=p_block and is_locked)
$$;
create or replace function public.medix_block_is_locked(p_block text)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$ select true $$;

-- Storage paths encode scope for new objects. Existing B2–B5 paths map only to Year 2.
create or replace function public.medix_editor_has_storage_path(p_name text)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
  select case
    when p_name ~ '^Y[1-5]/T[12]/B[1-8]/[^/]+$'
      then public.medix_editor_has_block(substr(split_part(p_name,'/',1),2)::integer,
        substr(split_part(p_name,'/',2),2)::integer,split_part(p_name,'/',3))
    when p_name ~ '^B[2-5]/[^/]+$'
      then public.medix_editor_has_block(2,case when split_part(p_name,'/',1)='B2' then 1 else 2 end,split_part(p_name,'/',1))
    else false end
$$;
revoke all on function public.medix_editor_has_storage_path(text) from public;
grant execute on function public.medix_editor_has_storage_path(text) to authenticated;

-- An editor cannot attach an object belonging to another scope or move a row to another scope.
create or replace function public.medix_enforce_content_scope()
returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin
  if tg_op='UPDATE' and (new.academic_year,new.academic_term,new.block_code)
      is distinct from (old.academic_year,old.academic_term,old.block_code) then
    raise exception 'Content scope is immutable';
  end if;
  if tg_op='INSERT' or new.storage_path is distinct from old.storage_path then
    if new.storage_path not like 'url:%' and new.storage_path not like 'gdrive:%'
       and new.storage_path not like ('Y'||new.academic_year||'/T'||new.academic_term||'/'||new.block_code||'/%') then
      raise exception 'Storage path does not match academic scope';
    end if;
  end if;
  if new.related_file_id is not null and not exists (
    select 1 from public.nova_content_files f where f.id=new.related_file_id
      and (f.academic_year,f.academic_term,f.block_code)=(new.academic_year,new.academic_term,new.block_code)
  ) then raise exception 'Related file is outside the academic scope'; end if;
  return new;
end $;
create trigger medix_enforce_content_scope before insert or update on public.nova_content_files
for each row execute function public.medix_enforce_content_scope();

alter policy medix_editor_read_assigned_blocks on public.nova_content_blocks
  using (medix_editor_has_block(academic_year,academic_term,block_code));
alter policy medix_editor_read_assigned_content on public.nova_content_files
  using (medix_editor_has_block(academic_year,academic_term,block_code));
alter policy medix_editor_insert_assigned_content on public.nova_content_files
  with check (medix_editor_has_block(academic_year,academic_term,block_code));
alter policy medix_editor_update_assigned_content on public.nova_content_files
  using (medix_editor_has_block(academic_year,academic_term,block_code))
  with check (medix_editor_has_block(academic_year,academic_term,block_code));
alter policy medix_editor_delete_assigned_content on public.nova_content_files
  using (medix_editor_has_block(academic_year,academic_term,block_code));
alter policy medix_locked_core_read on public.nova_content_files
  using (nova_is_super_admin() or medix_editor_has_block(academic_year,academic_term,block_code)
    or not medix_block_is_locked(academic_year,academic_term,block_code));
alter policy medix_locked_assets_read on public.nova_site_assets
  using (nova_is_super_admin() or not medix_block_is_locked(academic_year,academic_term,block_code));
alter policy medix_scheduled_read on public.nova_content_files
  using (publish_at is null or publish_at <= now() or nova_is_super_admin()
    or medix_editor_has_block(academic_year,academic_term,block_code));

-- Visible student reads must not widen editor workspace access.
create policy medix_editor_scope_read on public.nova_content_files as restrictive for select to authenticated
  using (nova_is_super_admin() or not medix_is_editor() or medix_editor_has_block(academic_year,academic_term,block_code));
create policy medix_editor_scope_read on public.nova_content_blocks as restrictive for select to authenticated
  using (nova_is_super_admin() or not medix_is_editor() or medix_editor_has_block(academic_year,academic_term,block_code));

create policy medix_editor_scope_read on public.nova_site_assets as restrictive for select to authenticated
  using (nova_is_super_admin() or not medix_is_editor()
    or medix_editor_has_block(academic_year,academic_term,block_code)
    or (block_code is null and exists (select 1 from public.medix_editor_academic_scopes a
      where a.user_id=auth.uid() and a.academic_year=nova_site_assets.academic_year
        and a.academic_term=nova_site_assets.academic_term)));
create policy medix_editor_scope_read on public.nova_weekly_schedules as restrictive for select to authenticated
  using (nova_is_super_admin() or not medix_is_editor()
    or medix_editor_has_block(academic_year,academic_term,block_code));
alter policy medix_editor_events_self_read on public.medix_editor_events
  using (editor_id=auth.uid() and medix_editor_has_block(academic_year,academic_term,block_code));

alter policy medix_editor_read_assigned_files on storage.objects
  using (bucket_id='nova-academic-files' and medix_editor_has_storage_path(name));
alter policy medix_editor_upload_assigned_files on storage.objects
  with check (bucket_id='nova-academic-files' and name ~ '^Y[1-5]/T[12]/B[1-8]/[^/]+$' and medix_editor_has_storage_path(name));
alter policy medix_editor_update_assigned_files on storage.objects
  using (bucket_id='nova-academic-files' and medix_editor_has_storage_path(name))
  with check (bucket_id='nova-academic-files' and medix_editor_has_storage_path(name));
alter policy medix_editor_delete_assigned_files on storage.objects
  using (bucket_id='nova-academic-files' and medix_editor_has_storage_path(name));

create or replace function public.medix_can_read_scheduled_object(p_name text)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $
  select not exists (select 1 from public.nova_content_files f
    where f.storage_path=p_name and f.publish_at>now()
      and not (public.nova_is_super_admin() or public.medix_editor_has_block(f.academic_year,f.academic_term,f.block_code)))
$;
create or replace function public.medix_storage_block_locked(p_name text)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
  select exists (select 1 from public.nova_content_files f
    where f.storage_path=p_name and public.medix_block_is_locked(f.academic_year,f.academic_term,f.block_code))
  or exists (select 1 from public.nova_site_assets a
    where a.storage_path=p_name and public.medix_block_is_locked(a.academic_year,a.academic_term,a.block_code))
$$;
alter policy medix_locked_storage_read on storage.objects
  using (bucket_id<>'nova-academic-files' or nova_is_super_admin() or medix_editor_has_storage_path(name)
    or not medix_storage_block_locked(name));
alter policy "NOVA approved users read site asset objects" on storage.objects
  using (bucket_id='nova-academic-files' and name like 'SITE/%' and
    (nova_is_super_admin() or (coalesce(nova_my_access()->>'status','')='approved' and exists (
      select 1 from public.nova_site_assets a left join public.nova_content_blocks b
        on (b.academic_year,b.academic_term,b.block_code)=(a.academic_year,a.academic_term,a.block_code)
      where a.storage_path=objects.name and a.is_visible and (a.block_code is null or b.is_visible)))));
create policy medix_editor_storage_scope_read on storage.objects as restrictive for select to authenticated
  using (bucket_id<>'nova-academic-files' or name like 'SITE/%' or nova_is_super_admin()
    or not medix_is_editor() or medix_editor_has_storage_path(name));

-- Scope the editor's audit log and dashboard.
CREATE OR REPLACE FUNCTION public.medix_track_editor_content()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  current_row public.nova_content_files%rowtype;
  change_type text;
begin
  if tg_op='DELETE' then current_row:=old; change_type:='deleted';
  elsif tg_op='INSERT' then current_row:=new; change_type:='created';
  else
    new.updated_by:=auth.uid();
    current_row:=new; change_type:='updated';
  end if;
  insert into public.medix_editor_events(editor_id,action,resource_id,academic_year,academic_term,block_code,resource_title)
  values(auth.uid(),change_type,current_row.id,current_row.academic_year,current_row.academic_term,current_row.block_code,coalesce(current_row.title,''));
  if tg_op='DELETE' then return old; end if;
  return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.medix_editor_dashboard(p_year integer,p_term integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare profile public.medix_editors%rowtype; result jsonb;
begin
  select * into profile from public.medix_editors where user_id=auth.uid() and is_active;
  if not found then raise exception 'Active editor account required'; end if;
  select jsonb_build_object(
    'display_name',profile.display_name,
    'assigned_scopes',public.medix_my_editor_profile()->'assigned_scopes',
    'files_total',(select count(*) from public.nova_content_files where academic_year=p_year and academic_term=p_term and public.medix_editor_has_block(academic_year,academic_term,block_code)),
    'files_published',(select count(*) from public.nova_content_files where academic_year=p_year and academic_term=p_term and public.medix_editor_has_block(academic_year,academic_term,block_code) and is_visible),
    'files_added',(select count(*) from public.nova_content_files where created_by=auth.uid() and academic_year=p_year and academic_term=p_term and public.medix_editor_has_block(academic_year,academic_term,block_code)),
    'changes_30d',(select count(*) from public.medix_editor_events where editor_id=auth.uid() and academic_year=p_year and academic_term=p_term and public.medix_editor_has_block(academic_year,academic_term,block_code) and created_at>=now()-interval '30 days'),
    'recent',(select coalesce(jsonb_agg(jsonb_build_object('action',e.action,'title',e.resource_title,'block',e.block_code,'at',e.created_at) order by e.created_at desc),'[]'::jsonb)
      from (select * from public.medix_editor_events where editor_id=auth.uid() and academic_year=p_year and academic_term=p_term and public.medix_editor_has_block(academic_year,academic_term,block_code) order by created_at desc limit 12) e)
  ) into result;
  return result;
end $function$
;
revoke all on function public.medix_editor_dashboard(integer,integer) from public;
grant execute on function public.medix_editor_dashboard(integer,integer) to authenticated;
create or replace function public.medix_editor_dashboard() returns jsonb language sql stable security definer set search_path=pg_catalog,public as $$ select public.medix_editor_dashboard(2,1) $$;
CREATE OR REPLACE FUNCTION public.medix_search_record_transcripts(p_query text)
 RETURNS TABLE(file_id uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select f.id from public.nova_content_files f
  where char_length(btrim(coalesce(p_query,''))) between 3 and 150
    and f.is_visible and (f.publish_at is null or f.publish_at <= now())
    and f.category in ('Records','Lecture Records','Prelab Records')
    and f.has_transcript
    and strpos(lower(f.transcript_text), lower(btrim(p_query))) > 0
    and exists (select 1 from public.nova_content_blocks b
      where (b.academic_year,b.academic_term,b.block_code)=(f.academic_year,f.academic_term,f.block_code) and b.is_visible and not b.is_locked)
  limit 200
$function$
;
CREATE OR REPLACE FUNCTION public.medix_append_content_order()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
  if new.sort_order is null or new.sort_order <= 0 then
    perform public.medix_content_order_lock((new.academic_year||'/'||new.academic_term||'/'||new.block_code),new.subject_name,new.category);
    select coalesce(max(sort_order),0)+10 into new.sort_order from public.nova_content_files
      where academic_year=new.academic_year and academic_term=new.academic_term and block_code=new.block_code and lower(btrim(subject_name))=lower(btrim(new.subject_name)) and category=new.category;
  end if;
  return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.medix_reorder_content(p_file_id uuid, p_position integer)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  target public.nova_content_files%rowtype;
  ids uuid[];
  ordered uuid[];
  pos integer;
begin
  select * into target from public.nova_content_files where id=p_file_id;
  if not found then raise exception 'File unavailable'; end if;
  if not (coalesce(public.nova_is_super_admin(),false) or coalesce(public.medix_editor_has_block(target.academic_year,target.academic_term,target.block_code),false)) then
    raise exception 'Access denied';
  end if;
  perform public.medix_content_order_lock((target.academic_year||'/'||target.academic_term||'/'||target.block_code),target.subject_name,target.category);
  select array_agg(id order by sort_order nulls last,created_at nulls last,id) into ids
  from public.nova_content_files
  where academic_year=target.academic_year and academic_term=target.academic_term and block_code=target.block_code and lower(btrim(subject_name))=lower(btrim(target.subject_name))
    and category=target.category and id<>p_file_id;
  ids:=coalesce(ids,'{}'::uuid[]);
  pos:=greatest(1,least(coalesce(p_position,1),cardinality(ids)+1));
  ordered:=coalesce(ids[1:pos-1],'{}'::uuid[])||array[p_file_id]||coalesce(ids[pos:cardinality(ids)],'{}'::uuid[]);
  update public.nova_content_files f set sort_order=(u.n*10)::integer,updated_at=now()
  from unnest(ordered) with ordinality as u(id,n)
  where f.id=u.id and f.sort_order is distinct from (u.n*10)::integer;
end;
$function$
;

-- Avoid accidental writes from clients that omit the selected academic scope.
alter table public.medix_editor_events alter column academic_year drop default, alter column academic_term drop default;
alter table public.nova_content_files alter column academic_year drop default, alter column academic_term drop default;
alter table public.nova_content_blocks alter column academic_year drop default, alter column academic_term drop default;
alter table public.nova_site_assets alter column academic_year drop default, alter column academic_term drop default;
alter table public.nova_weekly_schedules alter column academic_year drop default, alter column academic_term drop default;
commit;
