-- Preserve current editor grants while exposing individual permissions to the owner.
alter table public.medix_editors
  add column assigned_categories text[] not null default array['Lectures','Prelabs','Book','Records','Summary','Prelab Summary','Mind Maps','Lecture Records','Prelab Records','From Doctor','Past Exams','Question Bank']::text[],
  add column editor_permissions text[] not null default array['create','edit','replace','publish','reorder','delete']::text[],
  add constraint medix_editor_categories_valid check (assigned_categories <@ array['Lectures','Prelabs','Book','Records','Summary','Prelab Summary','Mind Maps','Lecture Records','Prelab Records','From Doctor','Past Exams','Question Bank']::text[]),
  add constraint medix_editor_permissions_valid check (editor_permissions <@ array['create','edit','replace','publish','reorder','delete']::text[]);

create function public.medix_editor_can_content(p_block text, p_subject text, p_category text, p_permission text default 'read')
returns boolean language sql stable set search_path = ''
as $$
  select exists (
    select 1 from public.medix_editors e
    where e.user_id = (select auth.uid()) and e.is_active
      and p_block = any(e.assigned_blocks)
      and p_subject = any(e.assigned_subjects)
      and p_category = any(e.assigned_categories)
      and (p_permission = 'read' or p_permission = any(e.editor_permissions))
  );
$$;

create function public.medix_editor_can_path(p_name text, p_permission text)
returns boolean language sql stable set search_path = ''
as $$
  select exists (
    select 1 from public.medix_editors e
    cross join lateral unnest(e.assigned_subjects) s(subject_name)
    cross join lateral unnest(e.assigned_categories) c(category_name)
    where e.user_id = (select auth.uid()) and e.is_active
      and split_part(p_name,'/',1) = any(e.assigned_blocks)
      and split_part(p_name,'/',2) = trim(both '-' from lower(regexp_replace(s.subject_name,'[^a-zA-Z0-9]+','-','g')))
      and split_part(p_name,'/',3) = trim(both '-' from lower(regexp_replace(c.category_name,'[^a-zA-Z0-9]+','-','g')))
      and split_part(p_name,'/',4) <> ''
      and split_part(p_name,'/',5) = ''
      and (p_permission = 'read' or p_permission = any(e.editor_permissions))
  );
$$;
revoke execute on function public.medix_editor_can_content(text,text,text,text), public.medix_editor_can_path(text,text) from public, anon;
grant execute on function public.medix_editor_can_content(text,text,text,text), public.medix_editor_can_path(text,text) to authenticated;

create or replace function public.medix_my_editor_profile()
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('user_id',e.user_id,'display_name',e.display_name,
    'assigned_blocks',e.assigned_blocks,'assigned_subjects',e.assigned_subjects,
    'assigned_categories',e.assigned_categories,'editor_permissions',e.editor_permissions,'is_active',e.is_active)
  from public.medix_editors e
  where e.user_id=(select auth.uid()) and e.is_active;
$$;

alter policy medix_editor_insert_assigned_content on public.nova_content_files with check (
  public.medix_editor_can_content(block_code,subject_name,category,'create'));
alter policy medix_editor_update_assigned_content on public.nova_content_files using (
  public.medix_editor_can_content(block_code,subject_name,category,'edit')
  or public.medix_editor_can_content(block_code,subject_name,category,'replace')
  or public.medix_editor_can_content(block_code,subject_name,category,'publish')
  or public.medix_editor_can_content(block_code,subject_name,category,'reorder')
) with check (
  public.medix_editor_can_content(block_code,subject_name,category,'edit')
  or public.medix_editor_can_content(block_code,subject_name,category,'replace')
  or public.medix_editor_can_content(block_code,subject_name,category,'publish')
  or public.medix_editor_can_content(block_code,subject_name,category,'reorder')
);
alter policy medix_editor_delete_assigned_content on public.nova_content_files using (
  public.medix_editor_can_content(block_code,subject_name,category,'delete'));
alter policy nova_content_files_read on public.nova_content_files using (
  public.medix_editor_can_content(block_code,subject_name,category,'read')
  or ((select public.nova_has_live_access()) and is_visible and (publish_at is null or publish_at <= now())
      and exists(select 1 from public.nova_content_blocks b where b.block_code=nova_content_files.block_code and b.is_visible and not b.is_locked))
);

-- RLS limits rows; this trigger independently protects each type of update.
create function public.medix_enforce_editor_content_permissions()
returns trigger language plpgsql set search_path = ''
as $$
declare
  required_prefix text;
begin
  if (select public.nova_is_super_admin()) or (select auth.role()) = 'service_role' or (select auth.uid()) is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if not public.medix_editor_can_content(new.block_code,new.subject_name,new.category,'create') then
      raise exception 'Editor cannot create this content' using errcode='42501';
    end if;
    if (new.is_visible or new.publish_at is not null)
        and not public.medix_editor_can_content(new.block_code,new.subject_name,new.category,'publish') then
      raise exception 'Editor cannot publish content' using errcode='42501';
    end if;
  else
    if new.id is distinct from old.id or new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at then
      raise exception 'Editor cannot change content identity' using errcode='42501';
    end if;
    if (to_jsonb(new) - array['storage_path','is_visible','publish_at','sort_order','updated_at','updated_by'])
        is distinct from (to_jsonb(old) - array['storage_path','is_visible','publish_at','sort_order','updated_at','updated_by'])
       and not (public.medix_editor_can_content(old.block_code,old.subject_name,old.category,'edit')
                and public.medix_editor_can_content(new.block_code,new.subject_name,new.category,'edit')) then
      raise exception 'Editor cannot edit content details' using errcode='42501';
    end if;
    if new.storage_path is distinct from old.storage_path
       and not (public.medix_editor_can_content(old.block_code,old.subject_name,old.category,'replace')
                and public.medix_editor_can_content(new.block_code,new.subject_name,new.category,'replace')) then
      raise exception 'Editor cannot replace files' using errcode='42501';
    end if;
    if (new.is_visible is distinct from old.is_visible or new.publish_at is distinct from old.publish_at)
       and not (public.medix_editor_can_content(old.block_code,old.subject_name,old.category,'publish')
                and public.medix_editor_can_content(new.block_code,new.subject_name,new.category,'publish')) then
      raise exception 'Editor cannot change publication status' using errcode='42501';
    end if;
    if new.sort_order is distinct from old.sort_order
       and not (public.medix_editor_can_content(old.block_code,old.subject_name,old.category,'reorder')
                and public.medix_editor_can_content(new.block_code,new.subject_name,new.category,'reorder')) then
      raise exception 'Editor cannot reorder content' using errcode='42501';
    end if;
  end if;
  if tg_op = 'INSERT' or new.storage_path is distinct from old.storage_path then
    required_prefix := new.block_code || '/' ||
      trim(both '-' from lower(regexp_replace(new.subject_name,'[^a-zA-Z0-9]+','-','g'))) || '/' ||
      trim(both '-' from lower(regexp_replace(new.category,'[^a-zA-Z0-9]+','-','g'))) || '/';
    if new.storage_path is null or (
      new.storage_path not like 'url:https://%' and new.storage_path not like 'gdrive:%'
      and (left(new.storage_path,length(required_prefix)) <> required_prefix or not public.medix_editor_can_path(new.storage_path,'read'))
    ) then
      raise exception 'Editor file path is outside assigned content scope' using errcode='42501';
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function public.medix_enforce_editor_content_permissions() from public,anon,authenticated;
create trigger medix_enforce_editor_permissions before insert or update on public.nova_content_files
for each row execute function public.medix_enforce_editor_content_permissions();

-- Orphan cleanup is limited to objects owned by the current editor and not attached
-- to any database record, including records hidden from the editor by RLS.
create function public.medix_editor_owns_unlinked_path(p_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null
    and (public.medix_editor_can_path(p_name,'create') or public.medix_editor_can_path(p_name,'replace') or public.medix_editor_can_path(p_name,'delete'))
    and not exists(select 1 from public.nova_content_files f where f.storage_path = p_name)
    and exists(select 1 from storage.objects o where o.bucket_id='nova-academic-files' and o.name=p_name and o.owner_id=(select auth.uid())::text);
$$;
revoke execute on function public.medix_editor_owns_unlinked_path(text) from public,anon;
grant execute on function public.medix_editor_owns_unlinked_path(text) to authenticated;

-- Existing owner and student storage policies remain in place.
alter policy medix_editor_read_assigned_files on storage.objects using (
  bucket_id='nova-academic-files' and (
    exists(select 1 from public.nova_content_files f where f.storage_path=objects.name
           and public.medix_editor_can_content(f.block_code,f.subject_name,f.category,'read'))
    or public.medix_editor_owns_unlinked_path(name)
  )
);
alter policy medix_editor_upload_assigned_files on storage.objects with check (
  bucket_id='nova-academic-files' and (public.medix_editor_can_path(name,'create') or public.medix_editor_can_path(name,'replace'))
);
-- MEDIX uploads unique new paths; direct overwrites would bypass metadata permissions.
alter policy medix_editor_update_assigned_files on storage.objects using (false) with check (false);
alter policy medix_editor_delete_assigned_files on storage.objects using (
  bucket_id='nova-academic-files' and (
    exists(select 1 from public.nova_content_files f where f.storage_path=objects.name
           and public.medix_editor_can_content(f.block_code,f.subject_name,f.category,'delete'))
    or public.medix_editor_owns_unlinked_path(name)
  )
);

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
  if not (coalesce(public.nova_is_super_admin(),false) or coalesce(public.medix_editor_can_content(target.block_code,target.subject_name,target.category,'reorder'),false)) then
    raise exception 'Access denied';
  end if;
  perform public.medix_content_order_lock(target.block_code,target.subject_name,target.category);
  select array_agg(id order by sort_order nulls last,created_at nulls last,id) into ids
  from public.nova_content_files
  where block_code=target.block_code and lower(btrim(subject_name))=lower(btrim(target.subject_name))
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

CREATE OR REPLACE FUNCTION public.medix_editor_dashboard()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
  profile public.medix_editors%rowtype;
  assigned text[];
  result jsonb;
BEGIN
  SELECT * INTO profile
  FROM public.medix_editors
  WHERE user_id = auth.uid()
    AND is_active IS TRUE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active editor account required' USING ERRCODE = '42501';
  END IF;

  assigned := COALESCE(profile.assigned_blocks, ARRAY[]::text[]);

  SELECT jsonb_build_object(
    'display_name', profile.display_name,
    'assigned_blocks', to_jsonb(assigned),
    'files_total', (
      SELECT count(*) FROM public.nova_content_files
      WHERE public.medix_editor_can_content(block_code,subject_name,category,'read')
    ),
    'files_published', (
      SELECT count(*) FROM public.nova_content_files
      WHERE public.medix_editor_can_content(block_code,subject_name,category,'read') AND is_visible IS TRUE
    ),
    'files_added', (
      SELECT count(*) FROM public.nova_content_files
      WHERE created_by = auth.uid() AND public.medix_editor_can_content(block_code,subject_name,category,'read')
    ),
    'changes_30d', (
      SELECT count(*) FROM public.medix_editor_events
      WHERE editor_id = auth.uid()
        AND created_at >= now() - interval '30 days'
    ),
    'recent', (
      SELECT COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'action', e.action,
            'title', e.resource_title,
            'block', e.block_code,
            'at', e.created_at
          ) ORDER BY e.created_at DESC
        ),
        '[]'::jsonb
      )
      FROM (
        SELECT *
        FROM public.medix_editor_events
        WHERE editor_id = auth.uid()
        ORDER BY created_at DESC
        LIMIT 12
      ) e
    )
  ) INTO result;

  RETURN result;
END;
$function$
;
