create or replace function public.medix_enforce_editor_content_permissions()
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
    if (to_jsonb(new) - array['storage_path','is_visible','publish_at','sort_order','updated_at','updated_by','has_transcript'])
        is distinct from (to_jsonb(old) - array['storage_path','is_visible','publish_at','sort_order','updated_at','updated_by','has_transcript'])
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
