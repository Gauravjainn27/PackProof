import {it,expect} from 'vitest';
import {mkdtempSync,rmSync,readFileSync,existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

it("provisions six sandbox roles, resumes a partial run and refuses unrelated users",()=>{
  const dir=mkdtempSync(path.join(os.tmpdir(),"packproof-"));
  try {
    const src=pathToFileURL(path.resolve("scripts/team.mjs")).href;
    const code=`import {createTeam} from `+JSON.stringify(src)+`;
      import assert from 'node:assert/strict';
      const profiles=[],users=[],cfg={url:'https://test.invalid',pub:'test',secret:'test'};
      let stopOnce=true;
      const client=()=>({
        from(table){
          return {select(){return table==='products'?{order(){return {data:Array.from({length:8},(_,i)=>({product_code:'P'+(i+1)}))}}}:{data:profiles.slice()}},
          insert(row){if(stopOnce && profiles.length===2){stopOnce=false;return {error:{}}}
            profiles.push(row);return {}}};
        },
        storage:{getBucket(){return {data:{public:false}}}},
        auth:{
          admin:{listUsers(){return {data:{users}}},createUser(u){assert(u.email_confirm);users.push({...u,id:users.length+1});return {}}},
          signInWithPassword(u){return {data:{user:users.find(x=>x.email===u.email && x.password===u.password)}}},
          signOut(){return {}}
        }
      });
      await assert.rejects(createTeam(cfg,client),/Profile insert failed/);
      await createTeam(cfg,client); await createTeam(cfg,client);
      assert.equal(profiles.length,6);assert.equal(users.length,6);
      users.push({email:'unrelated@example.com'});
      await assert.rejects(createTeam(cfg,client),/Unrelated users/);
      await assert.rejects(createTeam({...cfg,url:'https://other.invalid'},client),/different setup/);`;
    const r=spawnSync(process.execPath,["--input-type=module","-e",code],{cwd:dir,encoding:"utf8"});
    expect(r.status,r.stderr).toBe(0);
    expect(existsSync(path.join(dir,'.local','REVIEWER-ACCESS.txt'))).toBe(true);
    const team=JSON.parse(readFileSync(path.join(dir,'.local','team.json'),'utf8')).team;
    expect(new Set(team.map((u:{password:string})=>u.password)).size).toBe(6);
  } finally {
    rmSync(dir,{recursive:true,force:true});
  }
});
