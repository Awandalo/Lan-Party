import assert from 'node:assert/strict';
import { createRequire, Module } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('wrangler/package.json'))('esbuild');
const devOrigin = 'https://dev.lan-party.club';
const prodOrigin = 'https://www.lan-party.club';
const loopback = 'http://127.0.0.1:5173';
const authRoutes = [
  ['/manage', 'Administration'],
  ['/manage/roles', 'Administration'],
  ['/manage/users/fictional-member', 'Administration'],
  ['/reactivate', 'ReactivateAccount'],
  ['/account/users', 'UsersAdmin'],
  ['/mfa', 'MfaChallenge'],
  ['/register', 'Registration'],
  ['/account', 'Account'],
  ['/account/profile', 'Profile'],
  ['/account/profile/display-case', 'DisplayCase'],
  ['/account/security', 'AccountSecurity'],
  ['/verify-email', 'VerifyEmail'],
  ['/forgot-password', 'ForgotPassword'],
  ['/reset-password', 'ResetPassword'],
];

async function buildApp({ local = false, mode = '', features } = {}) {
  const result = await build({
    stdin: {
      resolveDir: process.cwd(), loader: 'tsx',
      contents: `
        import {renderToStaticMarkup} from 'react-dom/server';
        import {MemoryRouter} from 'react-router';
        import App from './src/App';
        export const render = path => renderToStaticMarkup(<MemoryRouter initialEntries={[path]}><App/></MemoryRouter>);
      `,
    },
    bundle: true, packages: 'external', write: false, platform: 'node',
    format: 'cjs', jsx: 'automatic', loader: { '.css': 'empty' },
    define: { 'import.meta.env.DEV': String(local), 'import.meta.env.VITE_AUTH_MODE': JSON.stringify(mode) },
    plugins: [{
      name: 'app-route-fixture',
      setup(plugin) {
        plugin.onResolve({ filter: /^\.\/pages\// }, args => ({
          path: args.path.split('/').at(-1), namespace: 'route-view',
        }));
        plugin.onResolve({ filter: /^\.\/components\/(Header|Footer|RouteFocus|SiteNavigation)$/ }, args => ({
          path: args.path, namespace: 'shell-view',
        }));
        plugin.onLoad({ filter: /.*/, namespace: 'route-view' }, args => ({
          loader: 'tsx', resolveDir: process.cwd(),
          contents: `export default () => <p data-route="${args.path}">${args.path}</p>;`,
        }));
        plugin.onLoad({ filter: /.*/, namespace: 'shell-view' }, () => ({ contents: 'export default () => null;' }));
        if (features) {
          plugin.onResolve({ filter: /^\.\/lib\/(feedback|public-events)$/ }, args => ({
            path: args.path.split('/').at(-1), namespace: 'feature-gate',
          }));
          plugin.onLoad({ filter: /^feedback$/, namespace: 'feature-gate' }, () => ({
            contents: `export const FEEDBACK_UI_AVAILABLE = ${features.feedback};
              export const FeedbackProvider = ({children}) => children;`,
          }));
          plugin.onLoad({ filter: /^public-events$/, namespace: 'feature-gate' }, () => ({
            contents: `export const PUBLIC_EVENTS_AVAILABLE = ${features.events};`,
          }));
        }
      },
    }],
  });
  return result.outputFiles[0].text;
}

function renderAtOrigin(code, origin, verify) {
  const window = globalThis.window;
  try {
    globalThis.window = { location: { origin } };
    const compiled = new Module(import.meta.filename);
    compiled.paths = Module._nodeModulePaths(process.cwd());
    compiled._compile(code, import.meta.filename);
    verify(compiled.exports.render);
  } finally {
    if (window === undefined) { delete globalThis.window; }
    else { globalThis.window = window; }
  }
}

function expectRoute(render, path, page) {
  const html = render(path);
  if (page) { assert.ok(html.includes(`data-route="${page}"`), path + ' should render ' + page); }
  else { assert.match(html, /<h1>Page not found<\/h1>/, path); }
}

void test('App preserves auth, public, feedback, and preview route availability by build and origin', async () => {
  for (const [options, origins] of [
    [{ local:true }, [[loopback, true]]],
    [{ mode:'hosted-dev' }, [[devOrigin, true], [prodOrigin, false]]],
    [{ mode:'hosted-prod' }, [[prodOrigin, true], [devOrigin, false], ['https://lan-party.club', false]]],
    [{}, [[loopback, false], [prodOrigin, false]]],
  ]) {
    const code = await buildApp(options);
    for (const [origin, enabled] of origins) {
      renderAtOrigin(code, origin, render => {
        for (const [path, page] of authRoutes) { expectRoute(render, path, enabled ? page : null); }
        for (const [path, page] of [['/', 'Home'], ['/login', 'Login'], ['/events', 'Events'], ['/news', 'News'], ['/privacy', 'Privacy']]) {
          expectRoute(render, path, page);
        }
        expectRoute(render, '/events/fictional', enabled ? 'EventDetails' : null);
        expectRoute(render, '/events/fictional/registration', enabled ? 'EventDetails' : null);
        for (const path of ['/account/feedback', '/manage/feedback']) {
          if (enabled) { assert.match(render(path), /Loading feedback…|data-route="Feedback"/); }
          else { expectRoute(render, path, null); }
        }
        expectRoute(render, '/local-mail', options.local ? 'LocalMail' : null);
        const preview = '/preview/registration';
        if (options.local || options.mode === 'hosted-dev') {
          assert.match(render(preview), /Loading registration preview…|data-route="RegistrationPreview"/);
        } else { expectRoute(render, preview, null); }
      });
    }
  }
});

void test('feedback and public event details retain independent route gates', async () => {
  for (const features of [{feedback:false,events:true}, {feedback:true,events:false}]) {
    const code = await buildApp({ local:true, features });
    renderAtOrigin(code, loopback, render => {
      expectRoute(render, '/manage/roles', 'Administration');
      expectRoute(render, '/events/fictional', features.events ? 'EventDetails' : null);
      expectRoute(render, '/events/fictional/registration', features.events ? 'EventDetails' : null);
      if (features.feedback) {
        assert.match(render('/account/feedback'), /Loading feedback…|data-route="Feedback"/);
        assert.match(render('/manage/feedback'), /Loading feedback…|data-route="Feedback"/);
      } else {
        expectRoute(render, '/account/feedback', null);
        expectRoute(render, '/manage/feedback', 'Administration');
        expectRoute(render, '/manage/feedback/fictional', null);
      }
    });
  }
});
