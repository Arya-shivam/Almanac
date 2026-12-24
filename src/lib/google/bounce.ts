export type BounceCheckInput = {
  fromAddress: string;
  fromName: string;
  subject: string;
  body: string;
};

const BOUNCE_SENDER_RE = /^(?:mailer-daemon|postmaster|mail-daemon|auto-reply-bounce)@/i;
const BOUNCE_NAME_RE = /\b(mail delivery subsystem|mailer-daemon|postmaster|microsoft exchange|delivery subsystem)\b/i;
const BOUNCE_SUBJECT_RE =
  /\b(delivery status notification\s*\(failure\)|undeliverable:|undelivered mail returned to sender|returned mail:|mail delivery failed|delivery failure|failure notice|address not found)\b/i;
const BOUNCE_BODY_RE =
  /\b(address not found|550\s+5\.1\.1|550-5\.1\.1|550\s+user unknown|recipient address rejected|user unknown in virtual mailbox|your message wasn't delivered|message could not be delivered|the email account that you tried to reach does not exist|domain not found|nxdomain|mailbox unavailable)\b/i;

/**
 * Pure classifier detecting SMTP bounce / NDR messages so dead addresses get
 * marked `[BOUNCED]` instead of `REPLIED` and never receive future follow-ups.
 */
export function isBounceNotification(input: BounceCheckInput): boolean {
  const fromAddress = input.fromAddress.trim().toLowerCase();
  const fromName = input.fromName.trim();
  const subject = input.subject.trim();
  const bodySnippet = input.body.slice(0, 1500);

  if (BOUNCE_SENDER_RE.test(fromAddress)) return true;
  if (BOUNCE_NAME_RE.test(fromName) && (BOUNCE_SUBJECT_RE.test(subject) || BOUNCE_BODY_RE.test(bodySnippet))) {
    return true;
  }
  if (BOUNCE_SUBJECT_RE.test(subject)) return true;
  if (BOUNCE_BODY_RE.test(bodySnippet) && /\b(550|554|450|smtp|dsn|delivered to|recipient|failed permanently|does not exist)\b/i.test(bodySnippet)) {
    return true;
  }
  return false;
}
