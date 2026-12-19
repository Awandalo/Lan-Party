import { hasAsciiControl } from '../../src/lib/ascii-control';
import {brandedEmailHtml,escapeEmailHtml as escapeHTML} from '../email-layout';
type MailPurpose = 'email-verification' | 'password-reset' | 'password-changed' | 'mfa-enabled' | 'mfa-disabled' | 'mfa-regenerated' | 'mfa-replaced' | 'account-reactivation' | 'event-registration';

export function authenticationEmail(link: string, purpose: MailPurpose = 'email-verification') {
  if(purpose==='event-registration'){
    const url=new URL(link);
    if(!['https://dev.lan-party.club','https://www.lan-party.club'].includes(url.origin)||url.username||url.password||url.search||url.hash||!/^\/events\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(url.pathname)||(/\s/.test(link)||hasAsciiControl(link))){throw Error('Invalid event notification URL');}
    const text='Your LAN Party event registration has changed. This may be a confirmation, edit, cancellation or waitlist promotion. Sign in to review your current status and your guests’ days. If the event was cancelled or is no longer listed, contact the organizer.\n\n'+url.href;
    const subject='Your LAN Party registration update',action='Review your event registration',href=escapeHTML(url.href);
    return {subject,text,html:brandedEmailHtml(subject,'Registration update',
      '<p style="margin:0 0 12px;color:#aeb9c7;font-size:16px;line-height:1.6;">Your LAN Party event registration has changed. This may be a confirmation, edit, cancellation or waitlist promotion.</p>'+
      '<p style="margin:0 0 24px;color:#aeb9c7;font-size:16px;line-height:1.6;">Sign in to review your current status and your guests’ days. If the event was cancelled or is no longer listed, contact the organizer.</p>'+
      '<table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="#8de2bd" style="border-radius:8px;"><a href="'+href+'" style="display:inline-block;padding:16px 24px;color:#101317;font-size:16px;font-weight:bold;text-decoration:none;">'+action+'</a></td></tr></table>'+
      '<p style="margin:24px 0 8px;color:#aeb9c7;font-size:14px;line-height:1.6;">If the button does not work, use this link:</p>'+
      '<p style="margin:0 0 24px;font-size:14px;line-height:1.6;"><a href="'+href+'" style="color:#8de2bd;">'+action+'</a></p>',
      'This is an event-registration notification. LAN Party will never ask you to send your password by email.')};
  }
  if (!['email-verification', 'password-reset', 'password-changed','mfa-enabled','mfa-disabled','mfa-regenerated','mfa-replaced','account-reactivation'].includes(purpose)) {throw new Error('Invalid email purpose');}
  const url = new URL(link);
  const reset = purpose === 'password-reset';
  const reactivation = purpose === 'account-reactivation';
  const mfaCopy={
    'mfa-replaced':['Your LAN Party authenticator was replaced','Authenticator replaced','A new authenticator and ten new recovery codes now protect your LAN Party account. Your previous authenticator and recovery codes no longer work. If this was unexpected, secure your sign-in methods and contact the LAN Party organizers.'],
    'mfa-enabled':['Two-factor authentication was enabled on your LAN Party account','Two-factor authentication enabled','An authenticator and recovery codes now protect your LAN Party sign-in. Keep your recovery codes somewhere private.'],
    'mfa-disabled':['Two-factor authentication was disabled on your LAN Party account','Two-factor authentication disabled','Your LAN Party account no longer requires an authenticator or recovery code. Your existing sign-in methods remain connected.'],
    'mfa-regenerated':['Your LAN Party recovery codes were replaced','Recovery codes replaced','A new set of recovery codes now protects your LAN Party account. The previous recovery codes no longer work.'],
  };
  const mfa=purpose==='mfa-replaced'||purpose==='mfa-enabled'||purpose==='mfa-disabled'||purpose==='mfa-regenerated'?mfaCopy[purpose]:null;
  const notification = !!mfa || purpose === 'password-changed';
  const path = reactivation ? '/reactivate' : notification ? '/account/security' : reset ? '/reset-password' : '/verify-email';
  if (!['https://dev.lan-party.club', 'https://www.lan-party.club'].includes(url.origin) || url.username || url.password
    || url.pathname !== path || url.search || (notification ? !!url.hash : !url.hash) || (/\s/.test(link)||hasAsciiControl(link))) {
    throw new Error('Invalid authentication email URL');
  }
  const subject = reactivation ? 'Reactivate your LAN Party account' : mfa?.[0] ?? (notification ? 'Your LAN Party password was changed' : reset ? 'Reset your LAN Party password' : 'Confirm your email address for LAN Party');
  const heading = reactivation ? 'Account reactivation invitation' : mfa?.[1] ?? (notification ? 'Password changed' : reset ? 'Reset your password' : 'Welcome to LAN Party');
  const explanation = reactivation ? 'A LAN Party administrator invited you to reactivate your account. You must confirm your existing password and two-factor authentication if enabled. Opening this email does not activate your account.' : mfa?.[2] ?? (notification ? 'Your LAN Party account password was changed. If you made this change, no further action is needed.' : reset ? 'Choose a new password using this link.'
    : 'We received a request to create a LAN Party account using this email address. Confirm your email address to finish setting up your account.');
  const expiry = notification ? "If you didn't make this change, secure your account and contact the LAN Party organizers. Visit LAN Party directly and recover your account if possible." : `This link expires in ${reset || reactivation ? '30 minutes' : '24 hours'} and works once.`;
  const action = reactivation ? 'Continue reactivation' : notification ? 'Review account security' : reset ? 'Reset password' : 'Confirm email address';
  const security = notification ? 'This is a security notification, not an email confirmation or password reset.' : reset || reactivation ? 'If you did not request this, ignore this email.' : 'If you didn’t request a LAN Party account, you can ignore this email.';
  const support = 'Need a hand? Contact the LAN Party organizers if this link does not work.';
  const href = escapeHTML(url.href);
  return {
    subject,
    text: `LAN / PARTY\n\n${heading}\n\n${explanation} ${expiry}\n\n${action}:\n${url.href}\n\n${support}\n\n${security}`,
    html: brandedEmailHtml(subject,heading,`<p style="margin:0 0 12px;color:#aeb9c7;font-size:16px;line-height:1.6;">${escapeHTML(explanation)}</p>
<p style="margin:0 0 24px;color:#aeb9c7;font-size:16px;line-height:1.6;">${escapeHTML(expiry)}</p>
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="#8de2bd" style="border-radius:8px;"><a href="${href}" style="display:inline-block;padding:16px 24px;color:#101317;font-size:16px;font-weight:bold;text-decoration:none;">${escapeHTML(action)}</a></td></tr></table>
<p style="margin:24px 0 8px;color:#aeb9c7;font-size:14px;line-height:1.6;">If the button does not work, use this link:</p>
<p style="margin:0 0 24px;font-size:14px;line-height:1.6;"><a href="${href}" style="color:#8de2bd;">${escapeHTML(action)} securely</a></p>
<p style="margin:0 0 24px;color:#aeb9c7;font-size:14px;line-height:1.6;">${escapeHTML(support)}</p>`,`${escapeHTML(security)} ${notification?'':'Never share this link. '}LAN Party will never ask you to send your password by email.`),
  };
}
