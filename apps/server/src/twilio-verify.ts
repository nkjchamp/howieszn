import { RequestError } from './validation.ts';

export interface SmsVerifier {
  send(phone: string): Promise<string>;
  check(sid: string, code: string): Promise<string | undefined>;
}

export const smsUnavailable = () => new RequestError(503, 'SMS_UNAVAILABLE',
  'Text verification is unavailable. Try a password or backup code, or try later.');

// Keep provider responses, addresses, codes and credentials out of transport errors and logs.
export function twilioVerify(env: NodeJS.ProcessEnv, request: typeof fetch = fetch): SmsVerifier {
  const { TWILIO_API_KEY_SID: key, TWILIO_API_KEY_SECRET: secret, TWILIO_VERIFY_SERVICE_SID: service } = env;
  if (!/^SK[0-9a-f]{32}$/i.test(key ?? '') || !secret || !/^VA[0-9a-f]{32}$/i.test(service ?? '')) {
    throw Error('Configure a Twilio API key and Verify service before enabling phone login.');
  }
  const authorization = 'Basic ' + Buffer.from(key + ':' + secret).toString('base64');
  async function post(path: 'Verifications' | 'VerificationCheck', params: Record<string, string>) {
    try {
      const response = await request('https://verify.twilio.com/v2/Services/' + service + '/' + path, {
        method: 'POST', headers: { authorization }, body: new URLSearchParams(params),
        redirect: 'error', signal: AbortSignal.timeout(8000),
      });
      if (path === 'VerificationCheck' && [400, 404, 429].includes(response.status)) return;
      if (!response.ok) throw smsUnavailable();
      const data = await response.json() as Record<string, unknown>;
      if (data.service_sid !== service || data.channel !== 'sms' || typeof data.to !== 'string'
        || typeof data.sid !== 'string' || !/^VE[0-9a-f]{32}$/i.test(data.sid)) throw smsUnavailable();
      return { sid: data.sid, status: data.status, to: data.to };
    } catch { throw smsUnavailable(); }
  }
  return {
    async send(phone) {
      const result = await post('Verifications', { To: phone, Channel: 'sms', Locale: 'en' });
      if (result?.to !== phone || result.status !== 'pending') throw smsUnavailable();
      return result.sid;
    },
    async check(sid, code) {
      const result = await post('VerificationCheck', { VerificationSid: sid, Code: code });
      if (result?.sid === sid && result.status === 'approved') return result.to;
    },
  };
}
