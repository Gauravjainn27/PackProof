-- Run in the SQL editor after creating six test users. Replace placeholders with
-- Auth user IDs in your private copy. No passwords or email addresses go here.
insert into public.profiles (id,display_name,role) values
  ('<designer-uuid>','Designer','DESIGNER'),
  ('<lead-uuid>','Design lead','DESIGN_LEAD'),
  ('<brand-uuid>','Brand manager','BRAND_MANAGER'),
  ('<regulatory-uuid>','Regulatory','REGULATORY'),
  ('<quality-uuid>','Quality','QUALITY'),
  ('<vendor-uuid>','Print vendor','PRINT_VENDOR');

select role, count(*) from public.profiles group by role;
select count(*) as expected_eight from public.products;
select id,public,file_size_limit,allowed_mime_types from storage.buckets where id='artwork-files';
