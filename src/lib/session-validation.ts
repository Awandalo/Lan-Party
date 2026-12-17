import {isMemberNumber} from './member-number';

export interface Session {account: {userId: string; nickname: string; memberNumber: string}; csrfToken: string; emailVerified: boolean; recoveryCodesRemaining?: number}
export type Section = 'users' | 'roles' | 'events' | 'activity' | 'userActivity' | 'feedback' | 'locations' | 'news';
export interface AdministrationAccess {sections: Array<Section>; status: 'loading' | 'ready' | 'error'; revalidating?: boolean; revision?: number; authorization?: string}
export interface ValidationState {session: Session | null; status: 'loading' | 'ready' | 'error'; access: AdministrationAccess}
const empty = (): AdministrationAccess => ({sections: [], status: 'loading'});

// One coordinator owns both reads. A generation fences responses even if a
// transport ignores cancellation. Only navigation hints survive same-user checks.
export class SessionValidation {
  state: ValidationState = {session: null, status: 'loading', access: empty()};
  private generation = 0;
  private pending: Promise<boolean> | null = null;
  private abort: AbortController | null = null;
  constructor(private readonly publish: (state: ValidationState) => void,
    private readonly transport: typeof fetch, private readonly administration: boolean) {}
  private set(state: ValidationState) {this.state = state; this.publish(state);}
  invalidate() {
    this.generation++; this.abort?.abort(); this.pending = null;
    this.set({session: null, status: 'loading', access: empty()});
  }
  signedOut() {
    this.invalidate(); this.set({session: null, status: 'ready', access: {sections: [], status: 'ready'}});
  }
  dispose() {this.generation++; this.abort?.abort(); this.pending = null;}
  refresh(force = false, reason: 'foreground' | 'background' = 'foreground'): Promise<boolean> {
    if (this.pending && !force) {return this.pending;}
    this.abort?.abort();
    const generation = ++this.generation, abort = new AbortController();
    const previous = this.state, background = reason === 'background';
    // Validation generation fences auth responses. View revision separately
    // requests data refreshes; unchanged window focus must not restart all views.
    const revision = background ? previous.access.revision : generation;
    this.abort = abort;
    const current = () => generation === this.generation;
    const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(15_000)]);
    const read = (path: string, proof?: string) => this.transport(path, {credentials: 'same-origin', redirect: 'error', headers: {'X-LAN-Request': '1', ...(proof && {'X-LAN-Session-Proof': proof})}, signal});
    this.set({...this.state, access: {...this.state.access, revalidating: true, revision}});
    const operation = async () => {
      let session: Session | null = null;
      try {
        const response = await read('/api/auth/session');
        if (!current()) {return false;}
        if ([401,403].includes(response.status)) {
          this.set({session: null, status: 'ready', access: {sections: [], status: 'ready'}}); return false;
        }
        if (!response.ok) {throw Error('Session unavailable');}
        const value: Session = await response.json();
        if (!current()) {return false;}
        if (typeof value.account?.userId !== 'string' || typeof value.account?.nickname !== 'string'
          || !isMemberNumber(value.account?.memberNumber) || typeof value.emailVerified !== 'boolean'
          || !/^[0-9a-f]{64}$/.test(value.csrfToken)) {throw Error('Invalid session');}
        if (value.recoveryCodesRemaining !== undefined && (!Number.isInteger(value.recoveryCodesRemaining) || value.recoveryCodesRemaining < 0 || value.recoveryCodesRemaining > 10)) {delete value.recoveryCodesRemaining;}
        session = value;
        const sameContext = previous.session?.account.userId === value.account.userId && previous.session.csrfToken === value.csrfToken;
        this.set({session, status: 'ready', access: sameContext ? {...this.state.access, revalidating: true} : empty()});
        if (!this.administration) {
          this.set({session, status: 'ready', access: {sections: [], status: 'ready'}}); return true;
        }
        const capabilities = await read('/api/manage/capabilities', session.csrfToken);
        if (!current()) {return false;}
        if (capabilities.status === 409) {session = null; throw Error('Session context changed');}
        if (capabilities.status === 401) {
          this.set({session: null, status: 'ready', access: {sections: [], status: 'ready'}}); return false;
        }
        if ([403,404].includes(capabilities.status)) {
          this.set({session, status: 'ready', access: {sections: [], status: 'ready'}}); return true;
        }
        if (!capabilities.ok) {throw Error('Capabilities unavailable');}
        const body: {sections?: Array<Section>; authorization?: string} = await capabilities.json();
        if (!current()) {return false;}
        if (!Array.isArray(body.sections) || !body.sections.every((s: unknown) => typeof s === 'string' && ['users','roles','events','activity','userActivity','feedback','locations','news'].includes(s))) {throw Error('Invalid capabilities');}
        if(body.authorization!==undefined&&(typeof body.authorization!=='string'||!/^[0-9a-f]{64}$/.test(body.authorization))){throw Error('Invalid authorization hint');}
        const sections = [...new Set<Section>(body.sections)];
        const unchanged = sameContext && previous.access.status === 'ready'
          && typeof body.authorization==='string' && body.authorization===previous.access.authorization
          && sections.length === previous.access.sections.length && sections.every(s=>previous.access.sections.includes(s));
        this.set({session, status: 'ready', access: {sections: unchanged ? previous.access.sections : sections, status: 'ready', authorization:body.authorization, revision: background && unchanged ? revision : generation}});
        return true;
      } catch {
        if (current()) {this.set({session, status: session ? 'ready' : 'error', access: {sections: [], status: 'error'}});}
        // A capabilities outage must not turn a verified sign-in/MFA refresh
        // into an authentication failure. Administration remains unavailable.
        return current() && session !== null;
      } finally {if (current()) {this.pending = null;}}
    };
    this.pending = operation();
    return this.pending;
  }
}
