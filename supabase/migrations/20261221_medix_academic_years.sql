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

commit;
