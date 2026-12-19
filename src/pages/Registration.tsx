import { isHtmlInput } from '../lib/dom-elements';
import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router';
import PasswordInput from '../components/PasswordInput';
import '../CSS/Registration_style.css';

export default function Registration() {
  const ownerSetup = typeof window !== 'undefined' && window.location.hash === '#owner-setup';
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [successful, setSuccessful] = useState(false);
  const feedbackRef = useRef<HTMLDivElement>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) {return;}
    const form = event.currentTarget;
    const data = new FormData(form);
    const fields = ['nickname', 'firstName', 'lastName', 'email', 'password'] as const;
    const input = Object.fromEntries(fields.map(name => [name, String(data.get(name) ?? '')]));
    setBusy(true); setSuccessful(false); setFeedback('');
    try {
      const response = await fetch('/api/auth/register', {
        method: 'POST', credentials: 'same-origin', redirect: 'error',
        headers: { 'Content-Type': 'application/json', 'X-LAN-Request': '1',
          ...(ownerSetup && { 'X-LAN-Owner-Bootstrap': String(data.get('ownerSetupCode') ?? '') }) },
        body: JSON.stringify(input), signal: AbortSignal.timeout(15_000),
      });
      if (response.status === 202) {
        setSuccessful(true);
        setFeedback('Request processed. If your details were available, we attempted to send a verification email. Check your inbox and spam. If no email arrives, try signing in or resetting your password; you can also choose another nickname. Repeating signup does not resend verification.');
        form.reset();
      } else if (response.status === 400) {
        setFeedback('Please check all five fields. Follow the nickname rules shown with the form, avoid spaces around names or email, and use a password of 12–128 characters.');
      } else if (response.status === 429) {
        setFeedback('Too many registration attempts. Please wait up to one hour before trying again.');
      } else if (response.status === 403) {
        setFeedback('Your request could not be accepted. Reload this page and try again.');
      } else {
        setFeedback('Registration is unavailable. Please try again later.');
      }
    } catch {
      setFeedback('We could not confirm the result. No automatic retry was made. Your account may have been created; check before submitting again.');
    } finally {
      input.password = '';
      const passwordInput = form.elements.namedItem('password');
      if (isHtmlInput(passwordInput)) {passwordInput.value = '';}
      const setupInput = form.elements.namedItem('ownerSetupCode');
      if (isHtmlInput(setupInput)) {setupInput.value = '';}
      data.delete('ownerSetupCode');
      setBusy(false);
      requestAnimationFrame(() => feedbackRef.current?.focus());
    }
  }

  return (
    <section className="page-section registration-page">
      <div className="panel registration-card">
        <p className="eyebrow">Join the party</p>
        <h1>{successful ? "Registration request processed" : 'Create your account'}</h1>
        {!successful && <>
        <p>Choose a public nickname. Your first name, last name and email stay private.</p>
        <p className="registration-local-notice">{import.meta.env.DEV ? 'Use fictional .test details and a disposable password. ' : import.meta.env.VITE_AUTH_MODE === 'hosted-dev' ? 'DEV testing is limited to approved test addresses. ' : ''}Verify your email before logging in.</p>
        <form onSubmit={event=>void submit(event)} aria-busy={busy}>
          <fieldset disabled={busy}>
            <legend className="registration-legend">All five fields are required</legend>
            <label htmlFor="registration-nickname">Nickname <span>(public)</span></label>
            <input id="registration-nickname" name="nickname" required minLength={3} maxLength={24}
              autoComplete="nickname" aria-describedby="nickname-rules" pattern="[A-Za-z0-9 _\-]{3,24}" />
            <p id="nickname-rules" className="registration-hint">3–24 letters A–Z, numbers, spaces, underscores or hyphens. No spaces at the ends, repeated spaces, or spaces beside underscores/hyphens. Admin, Moderator and System are reserved. Capitalization is preserved; names are unique regardless of case.</p>
            <label htmlFor="registration-first-name">First name <span>(private)</span></label>
            <input id="registration-first-name" name="firstName" required maxLength={100} autoComplete="given-name" />
            <label htmlFor="registration-last-name">Last name <span>(private)</span></label>
            <input id="registration-last-name" name="lastName" required maxLength={100} autoComplete="family-name" />
            <label htmlFor="registration-email">Email address <span>(private)</span></label>
            <input id="registration-email" name="email" type="email" required maxLength={254} autoComplete="email" autoCapitalize="none" />
            <label htmlFor="registration-password">Password</label>
            <PasswordInput id="registration-password" name="password" required autoComplete="new-password" aria-describedby="password-rules" />
            <p id="password-rules" className="registration-hint">12–128 characters. Passphrases and Unicode are supported. Your password is never trimmed.</p>
            {ownerSetup && <><label htmlFor="owner-setup-code">Private owner setup code</label>
              <PasswordInput id="owner-setup-code" name="ownerSetupCode" required autoComplete="off" />
              <p>This one-time setup also requires verification of the configured owner&apos;s email.</p></>}
            <button className="button" type="submit">{busy ? 'Creating account…' : 'Create account'}</button>
          </fieldset>
        </form></>}
        <div ref={feedbackRef} tabIndex={-1} role="status" aria-live="polite"
          className={`registration-feedback${successful ? ' registration-success' : ''}`}>{feedback}</div>
        <p><Link to="/login">Back to login</Link></p>
        {successful && <><p><Link to="/forgot-password">Reset password</Link> · <Link to="/verify-email">Verification help</Link></p><button type="button" className="button button-secondary" onClick={()=>{setSuccessful(false);setFeedback('');requestAnimationFrame(()=>document.getElementById('registration-nickname')?.focus());}}>Try another nickname</button></>}
        {import.meta.env.DEV && <p><Link to="/local-mail">Restricted local mailbox</Link></p>}
      </div>
    </section>
  );
}
