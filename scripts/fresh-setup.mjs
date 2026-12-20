// Build one transactional script for a NEW Supabase project.
import {readFileSync,writeFileSync,readdirSync,mkdirSync} from 'node:fs';
const files=readdirSync('migrations').filter(x=>x.endsWith('.sql')).sort();
if (files.length!==6) throw Error("Check the six PackProof migrations first.");
let sql = `-- Only run on a new, dedicated PackProof Supabase project. Run this whole file once.
begin;
do $$
begin
 if to_regclass('public.profiles') is not null or to_regclass('public.artworks') is not null
    or to_regclass('public.products') is not null
    or exists (select 1 from storage.buckets where id='artwork-files')
 then raise exception 'Setup stopped. Existing project or already installed. No changes applied.';
 end if;
end $$;
`;
for(const name of files){
  const body=readFileSync('migrations/'+name,'utf8').replace(/^(?:begin|commit);[ \t]*\r?$/gim,"");
  sql+='\n-- '+name+'\n'+body+'\n';
}
sql+=readFileSync('.local/products.sql','utf8')+`
do $$
begin
 if (select count(*) from public.products) <> 8
    or not exists(select 1 from storage.buckets where id='artwork-files' and not public)
    or to_regprocedure('public.verify_review_history(uuid)') is null
 then raise exception 'Incomplete setup. Transaction cancelled.';
 end if;
end $$;
notify pgrst,'reload schema';
commit;
select 'PACKPROOF READY' as status, count(*) as products from public.products;
`;
mkdirSync('.local',{recursive:true});
writeFileSync('.local/FRESH-PROJECT.sql',sql);
console.log('Created .local/FRESH-PROJECT.sql');
