import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {test} from 'node:test';

const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('wrangler/package.json'))('esbuild');
const code=await build({entryPoints:['worker/role-administration.ts'],bundle:true,format:'esm',platform:'node',write:false});
const {roleCatalogue}=await import('data:text/javascript;base64,'+Buffer.from(code.outputFiles[0].text).toString('base64'));

void test('role catalogue rejects malformed D1 rows before using them',async()=>{
 const role={id:'fictional-role',code:'fictional',name:'Fictional role',description:null,isActive:1,isProtected:0};
 const permission={id:'fictional-permission',code:'example.view',description:'Fictional permission'};
 const mapping={roleId:role.id,permissionId:permission.id,grantedAt:0};
 const memberCount={roleId:role.id,count:2};
 const snapshot={revision:[{revision:3}],roles:[role],permissions:[permission],mappings:[mapping],administrator:[],memberCounts:[memberCount]};
 const db={
  prepare(){return {bind(){return this;},async first(){return null;}};},
  async batch(){return Object.values(snapshot).map(results=>({results}));},
 };
 const catalogue=await roleCatalogue(db,'fictional-user',true);
 assert.deepEqual(catalogue.roles,[{...role,assignedMemberCount:2}]);
 assert.deepEqual(catalogue.permissions,[{...permission,protected:false}]);
 assert.deepEqual(catalogue.mappings,[mapping]);

 for(const [query,row] of [
  ['roles',{...role,isProtected:'0'}],
  ['permissions',{...permission,id:1}],
  ['mappings',{...mapping,grantedAt:null}],
  ['memberCounts',{...memberCount,count:'2'}],
 ]){
  const original=snapshot[query];
  snapshot[query]=[row];
  await assert.rejects(roleCatalogue(db,'fictional-user',true),{message:'Role catalogue returned an invalid row'},query);
  snapshot[query]=original;
 }
});
