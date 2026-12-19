import type {PaymentInfo} from '../../src/lib/payment-info';
import {paymentInfoEmail} from '../payment-info-template';
import { emailAddress } from './accounts';
import { authenticationEmail } from './email-template';

export interface EmailReceipt {id:string}
export class EmailDeliveryError extends Error {constructor(public outcome:'failed'|'unknown'){super('Email delivery unavailable');}}
export interface AccountMail { paymentInfo?:PaymentInfo; to: string; url: string; expiresAt: number; idempotencyKey: string;
  purpose?: 'email-verification' | 'password-reset' | 'password-changed' | 'mfa-enabled' | 'mfa-disabled' | 'mfa-regenerated' | 'mfa-replaced' | 'account-reactivation' | 'event-registration' | 'event-payment' }
export interface EmailTransport { send(mail: AccountMail): Promise<EmailReceipt|void> }
export interface EmailEnvironment {
  AUTH_LIFECYCLE_ADMIN_MODE?: string;
  AUTH_EMAIL_TRANSPORT?: string;
  AUTH_LOCAL_MAIL_SECRET?: string;
  // Hosted environment contract. These fields alone do not enable application routes.
  AUTH_ENVIRONMENT?: string;
  EVENTS_MODE?: string;
  PROD_OWNER_BOOTSTRAP_MODE?: string;
  PROD_OWNER_BOOTSTRAP_EMAIL?: string;
  PROD_OWNER_BOOTSTRAP_TOKEN?: string;
  AUTH_PROD_EMAIL_DAILY_LIMIT?: string;
  AUTH_PROD_EMAIL_MONTHLY_LIMIT?: string;
  AUTH_PUBLIC_ORIGIN?: string;
  RESEND_API_KEY?: string;
  AUTH_DEV_RECIPIENT_ALLOWLIST?: string;
  AUTH_EMAIL_PROVIDER_DAILY_LIMIT?: string;
  AUTH_EMAIL_PROVIDER_MONTHLY_LIMIT?: string;
}

// Disposable, bounded local transport. Never writes tokens/recipients to logs or D1.
// Restarting the local isolate loses mail; explicit resend recovers it.
export class LocalEmailTransport implements EmailTransport {
  private readonly messages = new Map<string, AccountMail>();
  private purge(now: number) {
    for (const [email, mail] of this.messages) {if (mail.expiresAt <= now) {this.messages.delete(email);}}
  }
  async send(mail: AccountMail): Promise<void> {
    const recipient = emailAddress(mail.to).toLowerCase();
    const url = new URL(mail.url);
    if (!recipient.endsWith('.test') || url.protocol !== 'http:'
      || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {throw new Error('Local fictional delivery only');}
    if(mail.purpose==='event-payment'){
      if(!mail.paymentInfo){throw new Error('Payment information is missing');}
      paymentInfoEmail(mail.paymentInfo);
    }
    this.purge(Math.floor(Date.now() / 1000));
    if (!this.messages.has(mail.idempotencyKey) && this.messages.size >= 50) {throw new Error('Local mailbox full');}
    this.messages.set(mail.idempotencyKey, { ...mail, to: recipient });
  }
  take(email: string, now: number, purpose: AccountMail['purpose'] = 'email-verification'): { url: string; expiresAt: number } | null {
    this.purge(now);
    const recipient = emailAddress(email).toLowerCase();
    // Delivery completion can reorder concurrent reissues. Retain the bounded
    // messages separately so the HTTP adapter can skip superseded digests in D1.
    for (const [key, mail] of [...this.messages.entries()].reverse()) {
      if (mail.to !== recipient || (mail.purpose ?? 'email-verification') !== purpose) {continue;}
      this.messages.delete(key);
      return { url: mail.url, expiresAt: mail.expiresAt };
    }
    return null;
  }
}
export const localMailbox = new LocalEmailTransport();
type ResendResult = {outcome:'accepted';receipt?:EmailReceipt} | {outcome:'failed'|'unknown'};

// Provider adapter selected only through the guarded environment transport wrappers.
// RESEND_API_KEY comes from Worker secrets; the wrapper enforces sender, recipient
// and shared sending policy. Tests inject fake fetch; no SDK/dependency is needed.
export class ResendEmailTransport implements EmailTransport {
  constructor(private readonly apiKey: string, private readonly from: string,
    private readonly sendRequest: typeof fetch = fetch) {
    if (!apiKey || /[\r\n]/.test(apiKey)) {throw new Error('Invalid email configuration');}
    emailAddress(from);
  }
  async send(mail: AccountMail): Promise<EmailReceipt|void> {
    emailAddress(mail.to);
    const result=await this.submit(mail);
    if(result.outcome==='accepted'){return result.receipt;}
    if(mail.purpose==='event-payment'){throw new EmailDeliveryError(result.outcome);}
    throw new Error('Email delivery unavailable');
  }
  private async submit(mail:AccountMail):Promise<ResendResult>{
    try {
      const {purpose,paymentInfo}=mail;
      const template=purpose==='event-payment'
        ?paymentInfo&&paymentInfoEmail(paymentInfo)
        :authenticationEmail(mail.url,purpose);
      if(!template){return {outcome:'unknown'};}
      // Native Workers fetch must not receive this transport as its receiver.
      const sendRequest = this.sendRequest;
      const response = await sendRequest('https://api.resend.com/emails', {
        // Workers supports manual redirects; never forward credentials elsewhere.
        method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(mail.purpose==='event-payment'?8000:10_000),
        headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json',
          'Idempotency-Key': mail.idempotencyKey },
        // Keep mailbox validation separate from the fixed, trusted display name.
        body: JSON.stringify({ from: `LAN Party <${this.from}>`, to: [mail.to], ...template }),
      });
      if(!response.ok||purpose!=='event-payment'){
        await response.body?.cancel();
        if(response.ok){return {outcome:'accepted'};}
        return {outcome:[400,401,403,404,413,422,429].includes(response.status)?'failed':'unknown'};
      }
      const value:unknown=await response.json();
      if(!value||typeof value!=='object'||!('id' in value)||typeof value.id!=='string'||! /^[0-9a-f-]{36}$/i.test(value.id)){return {outcome:'unknown'};}
      return {outcome:'accepted',receipt:{id:value.id}};
    }catch(error){
      // Transport failures can contain private provider details. Only emit a delivery outcome.
      return {outcome:error instanceof EmailDeliveryError?error.outcome:'unknown'};
    }
  }
}
