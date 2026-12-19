import assert from 'node:assert/strict';
import { createRequire, Module } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('wrangler/package.json'))('esbuild');
const result = await build({
  stdin: {
    resolveDir: process.cwd(), loader: 'tsx',
    contents: `
      import {renderToStaticMarkup} from 'react-dom/server';
      import {MemoryRouter, Route, Routes} from 'react-router';
      import Administration from './src/pages/Administration';
      import {AdministrationProvider} from './src/lib/administration';
      import {configure} from 'fixture-auth';
      export {logDestination, routeLabel, isLogs} from './src/lib/navigation';
      export const render = (path, sections, status = 'ready', accessStatus = status) => {
        configure({status, session: {}, administration: {status: accessStatus, sections}});
        return renderToStaticMarkup(<MemoryRouter initialEntries={[path]}><AdministrationProvider><Routes>
          <Route path="/manage" element={<Administration/>}/>
          <Route path="/manage/users/:userId" element={<Administration/>}/>
          <Route path="/manage/:section" element={<Administration/>}/>
        </Routes></AdministrationProvider></MemoryRouter>);
      };
    `,
  },
  bundle: true, packages: 'external', write: false, platform: 'node',
  define: {'import.meta.env': '{}'},
  format: 'cjs', jsx: 'automatic', loader: {'.css': 'empty'},
  plugins: [{
    name: 'fictional-administration',
    setup(plugin) {
      plugin.onResolve({filter: /^(fixture-auth|\.\.\/lib\/auth|\.\/auth)$/}, () => ({path: 'auth', namespace: 'fictional'}));
      plugin.onResolve({filter: /\/use-navigation-prefetch$/}, () => ({path: 'prefetch', namespace: 'fictional'}));
      plugin.onResolve({filter: /^(\.\/(NewsManagement|EventManagement|Members|Locations|Roles)|\.\.\/components\/(EventActivityLog|LocationActivityLog|UserActivityLog))$/},
        args => ({path: args.path.split('/').at(-1), namespace: 'view'}));
      plugin.onLoad({filter: /^auth$/, namespace: 'fictional'}, () => ({
        contents: 'let state; export const configure = value => { state = value; }; export const useAuth = () => state;',
      }));
      plugin.onLoad({filter: /^prefetch$/, namespace: 'fictional'}, () => ({
        contents: 'export const useNavigationPrefetch = () => () => {};',
      }));
      plugin.onLoad({filter: /.*/, namespace: 'view'}, args => ({
        contents: `export default () => '${args.path} view';
          export const RoleActivity = () => 'RoleActivity view';
          export const RolesLoading = () => 'Roles loading view';`,
      }));
    },
  }],
});
const compiled = new Module(import.meta.filename);
compiled.paths = Module._nodeModulePaths(process.cwd());
compiled._compile(result.outputFiles[0].text, import.meta.filename);
const {render,logDestination,routeLabel,isLogs} = compiled.exports;

void test('direct section links render their view, including member details and log aliases', () => {
  for (const [path,permission,heading,view] of [
    ['news','news','News','NewsManagement'],
    ['users','users','Members','Members'],
    ['users/fictional-member','users','Members','Members'],
    ['roles','roles','Roles &amp; Permissions','Roles'],
    ['events','events','Events','EventManagement'],
    ['locations','locations','Locations','Locations'],
    ['activity','activity','Role Activity Log','RoleActivity'],
    ['user-activity','userActivity','User Log','UserActivityLog'],
    ['userActivity','userActivity','User Log','UserActivityLog'],
    ['location-activity','locations','Locations Log','LocationActivityLog'],
    ['event-activity','events','Events Log','EventActivityLog'],
  ]) {
    const html = render('/manage/'+path,[permission]);
    assert.ok(html.includes('<h1>'+heading+'</h1>'), path);
    assert.ok(html.includes(view+' view'), path);
  }
});

void test('permission checks restrict direct routes and show only allowed navigation', () => {
  const html = render('/manage',['news','userActivity']);
  assert.match(html,/href="\/manage\/news"/);
  assert.match(html,/href="\/manage\/logs"/);
  assert.doesNotMatch(html,/href="\/manage\/(?:roles|user-activity|userActivity)"/);
  for (const path of ['roles','users/fictional-member','location-activity','event-activity','activity']) {
    assert.match(render('/manage/'+path,['userActivity']),/<h1>Access restricted<\/h1>/,path);
  }
  assert.match(render('/manage/logs',['news']),/<h1>Access restricted<\/h1>/);
  assert.match(render('/manage/constructor',['news']),/<h1>Page not found<\/h1>/);
  const logs = render('/manage/user-activity',['userActivity']);
  assert.match(logs,/aria-label="Logs"/);
  assert.match(logs,/href="\/manage\/user-activity"/);
  assert.doesNotMatch(logs,/href="\/manage\/(?:activity|location-activity|event-activity)"/);
});

void test('loading and error views keep their headings and render before section content', () => {
  for (const [path,heading] of [
    ['logs','Logs'],['user-activity','User Log'],['users/fictional-member','Members'],
    ['event-activity','Events'],['location-activity','Administration'],['news','Administration'],
  ]) {
    const html = render('/manage/'+path,[],'ready','loading');
    assert.match(html,/aria-busy="true"/,path);
    assert.ok(html.includes('<h1>'+heading+'</h1>'),path);
    assert.match(html,/Checking access…/,path);
  }
  assert.match(render('/manage/roles',[],'loading'),/Roles loading view/);
  assert.match(render('/manage/roles',[],'error'),/<h1>Administration unavailable<\/h1>/);
});

void test('the Logs landing and prefetch share permission-aware destinations and headings', () => {
  const logs = [
    ['activity','activity','role-activity','Role Activity Log'],
    ['userActivity','user-activity','user-activity','User Log'],
    ['locations','location-activity','location-activity','Locations Log'],
    ['events','event-activity','event-activity','Events Log'],
  ];
  for (let index = 0; index < logs.length; index++) {
    const [section,route,api,heading] = logs[index];
    const path = '/manage/'+route;
    const granted = logs.slice(index).map(([section])=>section).reverse();
    const destination = {section,path,api:'/api/manage/'+api};
    assert.deepEqual(logDestination('/manage/logs',granted),destination);
    assert.deepEqual(logDestination(path,[section]),destination);
    assert.equal(logDestination(path,['news']),null);
    assert.equal(routeLabel(path),heading);
    assert.equal(isLogs(path),true);
  }
  assert.equal(logDestination('/manage/logs',[]),null);
});
