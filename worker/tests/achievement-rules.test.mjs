import assert from 'node:assert/strict';import{test}from'node:test';import{createRequire}from'node:module';
const require=createRequire(import.meta.url),wr=createRequire(require.resolve('wrangler/package.json')),{build}=wr('esbuild');
const code=(await build({entryPoints:['src/lib/achievements.ts'],bundle:true,write:false,format:'esm',platform:'node'})).outputFiles[0].text;
const{achievementAwards,highestAchievement,effectiveAchievementTitle,effectiveTitleChoice}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const fact=(i,days=['1','2','3'])=>({eventId:String(i),startsAt:i,completedAt:100+i,days,eventDays:['1','2','3']});
const get=(facts,code)=>achievementAwards(facts).find(a=>a.code===code);

void test('explicit unlocked titles override automatic rank; lost Legendary falls back to Gold and no-title stays empty',()=>{
 const ten=Array.from({length:10},(_,i)=>fact(i)),awards=achievementAwards(ten);
 assert.equal(effectiveAchievementTitle(awards,'first-lan').suffix,'the Initiate');assert.equal(effectiveAchievementTitle(awards).suffix,'the Legend');assert.equal(effectiveAchievementTitle(awards,null),null);
 const broken=achievementAwards([...ten,fact(10,[])]);assert.equal(effectiveTitleChoice(broken,'legendary'),'automatic');assert.equal(effectiveAchievementTitle(broken,'legendary').suffix,'the Veteran');assert.equal(effectiveTitleChoice(broken,null),null);assert.equal(effectiveAchievementTitle(achievementAwards([])),null);
});
void test('five thresholds, deduplication, own-day Iron and complete weekend Bronze/Silver/Gold',()=>{assert.equal(highestAchievement(achievementAwards([])),null);assert.equal(highestAchievement(achievementAwards([fact(1,['2'])])).suffix,'the Initiate');assert.equal(highestAchievement(achievementAwards([fact(1)])).suffix,'the LANner');assert.equal(get([fact(1),fact(1)],'silver').progress,1);assert.equal(highestAchievement(achievementAwards(Array.from({length:4},(_,i)=>fact(i)))).suffix,'the Dedicated');assert.equal(get(Array.from({length:9},(_,i)=>fact(i)),'lan-recruit').unlocked,false);});
void test('Legendary is an active chronological streak; missed/partial events break it and Gold is permanent fallback',()=>{const ten=Array.from({length:10},(_,i)=>fact(i));assert.equal(highestAchievement(achievementAwards([...ten].reverse())).suffix,'the Legend');const broken=[...ten,fact(10,[])];assert.equal(get(broken,'legendary').unlocked,false);assert.equal(highestAchievement(achievementAwards(broken)).suffix,'the Veteran');assert.equal(get([...ten,fact(10,['1'])],'legendary').unlocked,false);const restored=[...broken,...Array.from({length:10},(_,i)=>fact(11+i))];assert.equal(get(restored,'legendary').unlocked,true);assert.equal(get(restored,'legendary').earnedAt,120);});
