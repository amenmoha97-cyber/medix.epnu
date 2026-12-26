-- Run on an isolated migrated database as the database owner; all fixtures are rolled back.
begin;
-- Requires an active editor fixture in the staging database.
do $$
declare editor uuid;
begin
  select e.user_id into editor from public.medix_editors e join public.nova_access a on a.user_id=e.user_id where e.is_active and a.status='approved' and (a.expires_at is null or a.expires_at>now()) limit 1;
  if editor is null then raise exception 'Seed one active approved editor in the test database'; end if;
  delete from public.medix_editor_academic_scopes where user_id=editor;
  insert into public.medix_editor_academic_scopes values (editor,3,1,'B3');
  perform set_config('request.jwt.claim.sub',editor::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',editor,'role','authenticated')::text,true);
  if not public.medix_editor_has_block(3,1,'B3') then raise exception 'Assigned scope denied'; end if;
  if public.medix_editor_has_block(3,2,'B3') then raise exception 'Term access leaked'; end if;
  if public.medix_editor_has_block(1,1,'B3') then raise exception 'Year access leaked'; end if;
  if public.medix_editor_has_storage_path('Y3/T2/B3/test.pdf') then raise exception 'Storage term leaked'; end if;
  if public.medix_editor_has_storage_path('Y1/T1/B3/test.pdf') then raise exception 'Storage year leaked'; end if;
  if public.medix_editor_has_storage_path('B3/test.pdf') then raise exception 'Legacy path leaked'; end if;
  if not public.medix_editor_has_storage_path('Y3/T1/B3/test.pdf') then raise exception 'Assigned storage denied'; end if;
end $$;

insert into public.nova_content_files (academic_year,academic_term,block_code,subject_name,category,title,storage_path,is_visible)
values (3,1,'B3','Scope regression','Book','Term 1','Y3/T1/B3/scoping-regression.pdf',true),
       (3,2,'B3','Scope regression','Book','Term 2','Y3/T2/B3/scoping-regression.pdf',true),
       (1,1,'B3','Scope regression','Book','Year 1','Y1/T1/B3/scoping-regression.pdf',true);
set local role authenticated;
do $$
declare found_count integer;
begin
  select count(*) into found_count from public.nova_content_files where subject_name='Scope regression';
  if found_count<>1 then raise exception 'Editor select scope isolation failed: %',found_count; end if;
  update public.nova_content_files set title='Authorized' where subject_name='Scope regression' and academic_year=3 and academic_term=1;
  if not found then raise exception 'Editor could not update assigned scope'; end if;
  update public.nova_content_files set title='Unauthorized' where subject_name='Scope regression' and academic_term=2;
  if found then raise exception 'Editor updated another term'; end if;
  delete from public.nova_content_files where subject_name='Scope regression' and academic_year=1;
  if found then raise exception 'Editor deleted another year'; end if;
end $$;
rollback;
