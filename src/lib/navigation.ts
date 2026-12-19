import type {Section} from './session-validation';
export const publicNavigation=[{href:'/',label:'Home',icon:'home'},{href:'/events',label:'Events',icon:'calendar'},{href:'/news',label:'News',icon:'news'}] as const;
export const administrationNavigation:Array<{href:string;label:string;icon:string;section?:Section}>=[
 {href:'/manage',label:'Overview',icon:'grid'},
 {href:'/manage/news',label:'News',icon:'news',section:'news'},
 {href:'/manage/events',label:'Events',icon:'calendar',section:'events'},
 {href:'/manage/locations',label:'Locations',icon:'pin',section:'locations'},
 {href:'/manage/users',label:'Members',icon:'users',section:'users'},
 {href:'/manage/roles',label:'Roles & Permissions',icon:'shield',section:'roles'},
 {href:'/manage/feedback',label:'Feedback',icon:'bug',section:'feedback'},
 {href:'/manage/logs',label:'Logs',icon:'history',section:'activity'},
];
export const accountNavigation=[{href:'/account',label:'My account',icon:'users'},{href:'/account/profile',label:'Profile',icon:'users'},{href:'/account/profile/display-case',label:'Display case',icon:'shield'},{href:'/account/security',label:'Account Security',icon:'lock'}];
export function mainArea(path:string){return /^\/manage(?:\/|$)/.test(path)?'administration':/^\/account\/feedback(?:\/|$)/.test(path)?null:/^\/account(?:\/|$)/.test(path)?'account':null;}
export const administrationLogs = [
 {route:'activity',section:'activity',api:'/api/manage/role-activity',label:'Role Activity Log',heading:'Role Activity Log'},
 {route:'user-activity',section:'userActivity',api:'/api/manage/user-activity',label:'User Log',heading:'User Log'},
 {route:'location-activity',section:'locations',api:'/api/manage/location-activity',label:'Locations',heading:'Locations Log'},
 {route:'event-activity',section:'events',api:'/api/manage/event-activity',label:'Events',heading:'Events Log'},
] as const satisfies ReadonlyArray<{route:string;section:Section;api:string;label:string;heading:string}>;
export function isLogs(path:string){return path==='/manage/logs'||administrationLogs.some(log=>path==='/manage/'+log.route);}
// Match the Logs landing redirect, including accounts allowed only User Log.
export function logDestination(path:string,sections:Array<Section>){
 const log=administrationLogs.find(log=>sections.includes(log.section)&&(path==='/manage/logs'||path==='/manage/'+log.route));
 return log?{path:'/manage/'+log.route,api:log.api,section:log.section}:null;
}
export interface ContextNavigationItem {href:string;label:string;icon:string;section?:Section;disabled?:boolean}
export function contextualNavigation(path:string,sections:Array<Section>,signedIn:boolean):Array<ContextNavigationItem>{
 if(!signedIn){return [];}
 if(path==='/events'){return [{href:'/events',label:'Event details',icon:'calendar',disabled:true},{href:'/events',label:'Your registration & crew',icon:'users',disabled:true}];}
 const event=/^(\/events\/[^/]+)(?:\/registration)?$/.exec(path);
 if(event){return [{href:event[1],label:'Event details',icon:'calendar'},{href:event[1]+'/registration',label:'Your registration & crew',icon:'users'}];}
 if(mainArea(path)==='account'){return signedIn?accountNavigation:[];}
 if(mainArea(path)!=='administration'||!sections.length){return [];}
 return administrationNavigation.filter(item=>!item.section||(item.href==='/manage/logs'?logDestination(item.href,sections)!==null:sections.includes(item.section)));
}
export function routeLabel(path:string){
 if(/^\/news\/[^/]+$/.test(path)){return 'News article';}
 if(/^\/events\/[^/]+\/registration$/.test(path)){return 'Your registration & crew';}
 if((import.meta.env.DEV||import.meta.env.VITE_AUTH_MODE==='hosted-dev')&&path==='/preview/registration'){return 'Registration preview';}
 if(/^\/events\/[^/]+$/.test(path)){return 'Event details';}
 if(path.startsWith('/account/feedback')){return 'Feedback';}
 if(path==='/account/profile/display-case'){return 'Display case';}
 if(path==='/account/profile'){return 'Profile';}
 if(path.startsWith('/manage/feedback')){return 'Feedback';}
 if(path==='/reactivate'){return 'Reactivate account';}
 if(path.startsWith('/manage/users/')){return 'Member details';}
 const log=administrationLogs.find(log=>path==='/manage/'+log.route);
 if(log){return log.heading;}
 return [...publicNavigation,...administrationNavigation,{href:'/account',label:'My account'},{href:'/account/security',label:'Account security'},{href:'/privacy',label:'Privacy Policy'},{href:'/login',label:'Login'},{href:'/register',label:'Create account'}].find(item=>item.href===path)?.label??'LAN Party';
}
