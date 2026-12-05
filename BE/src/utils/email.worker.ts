import { OAuth2Client } from 'google-auth-library';

// Hardened worker: validates env, emits structured errors and never throws unformatted text

interface Payload {
  to: string; subject: string; html: string; fromName?: string;
}

function fail(message: string, details?: any) {
  const body = JSON.stringify({ ok: false, error: message, details }, null, 2);
  process.stderr.write(body + '\n');
  process.exit(1);
}

const {
  EMAIL_PROVIDER,
  EMAIL_FROM,
  RESEND_API_KEY,
  EMAIL_USER,
  GMAIL_CLIENT_ID,
  GMAIL_CLIENT_SECRET,
  GMAIL_REFRESH_TOKEN,
} = process.env;

function buildHtmlMessage({ to, subject, html, from }: {to:string;subject:string;html:string;from:string;}): string {
  const mime =
    `Content-Type: text/html; charset="UTF-8"\r\n` +
    `MIME-Version: 1.0\r\n` +
    `Content-Transfer-Encoding: base64\r\n` +
    `to: ${to}\r\n` +
    `from: ${from}\r\n` +
    `subject: ${subject}\r\n\r\n` +
    `${Buffer.from(html,'utf8').toString('base64')}`;
  return Buffer.from(mime).toString('base64url');
}

async function sendEmail(payloadInput?: Payload) {
  try {
    const provider=(EMAIL_PROVIDER || 'gmail').trim().toLowerCase();
    if(!['gmail','resend'].includes(provider)) return fail('Unsupported email provider');
    let payload: Payload;
    try {
      payload = payloadInput || JSON.parse(process.argv[2] || '{}');
    } catch (e) {
      return fail('Invalid JSON payload');
    }
    if (!payload.to || !payload.subject || !payload.html) {
      return fail('Invalid payload fields', { required: ['to', 'subject', 'html'] });
    }

    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.to)||/[\r\n]/.test(payload.subject)) return fail('Invalid message headers');
    if(provider==='resend') {
      if(!RESEND_API_KEY || !EMAIL_FROM || /[\r\n]/.test(EMAIL_FROM)) return fail('Resend requires an API key and verified sender');
      const senderDomain=EMAIL_FROM.match(/@([^>\s]+)/)?.[1]?.toLowerCase();
      if(!senderDomain || senderDomain==='yourdomain.com') return fail('Configure a real Resend verified sender');
      const result=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${RESEND_API_KEY}`,'Content-Type':'application/json'},body:JSON.stringify({from:EMAIL_FROM,to:[payload.to],subject:payload.subject,html:payload.html}),signal:AbortSignal.timeout(8000)});
      const receipt=await result.json() as {id?:string;name?:string};
      if(!result.ok || !receipt.id) return fail('Resend send rejected',{status:result.status,reason:receipt.name});
      process.stdout.write(JSON.stringify({ok:true,id:receipt.id})+'\n');return process.exit(0);
    }
    const missing=['EMAIL_USER','GMAIL_CLIENT_ID','GMAIL_CLIENT_SECRET','GMAIL_REFRESH_TOKEN'].filter(key=>!process.env[key]);
    if(missing.length) return fail('Missing required Gmail configuration',{missing});
    const from = `"${payload.fromName || 'Your App'}" <${EMAIL_USER}>`;

    const oauth2Client = new OAuth2Client(
      {clientId:GMAIL_CLIENT_ID, clientSecret:GMAIL_CLIENT_SECRET, redirectUri:'https://developers.google.com/oauthplayground',transporterOptions:{timeout:8000,retry:false}}
    );
    oauth2Client.setCredentials({ refresh_token: GMAIL_REFRESH_TOKEN });

    let accessToken: string | undefined;
    try {
      const tokenResp = await oauth2Client.getAccessToken();
      accessToken = tokenResp?.token || undefined;
      if (!accessToken) return fail('Failed to obtain access token');
    } catch (e: any) {
      return fail('OAuth2 access token error', { message: e?.message });
    }

    const raw = buildHtmlMessage({ to: payload.to, subject: payload.subject, html: payload.html, from });
    const res=await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{method:'POST',headers:{Authorization:`Bearer ${accessToken}`,'Content-Type':'application/json'},body:JSON.stringify({raw}),signal:AbortSignal.timeout(8000)});
    const receipt=await res.json() as {id?:string;error?:{status?:string}};
    if(!res.ok || !receipt.id) return fail('Gmail send rejected',{status:res.status,reason:receipt.error?.status});
    process.stdout.write(JSON.stringify({ ok:true,id:receipt.id })+'\n');
    return process.exit(0);
  } catch (e: any) {
    fail('Unhandled worker exception', { message: e?.message, stack: e?.stack });
  }
}
if(process.send) process.once('message', payload=>{void sendEmail(payload as Payload);});
else void sendEmail();

process.on('unhandledRejection', (r: any) => {
  fail('Unhandled promise rejection', { reason: r });
});
process.on('uncaughtException', (err: any) => {
  fail('Uncaught exception', { message: err?.message, stack: err?.stack });
});
