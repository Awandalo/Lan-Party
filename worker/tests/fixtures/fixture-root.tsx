export function requireFixtureRoot() {
  const root = document.getElementById('root');
  if (!root) { throw new Error('Browser fixture is missing its root element'); }
  return root;
}
