/**
 * Detects automated job-board alert digests, marketing promos, and mass recommendation ads
 * (LinkedIn Job Alerts, Naukri, Indeed, Glassdoor, Wellfound, Instahyre, Hirist, etc.)
 * so they never pollute "Needs you today" or get auto-added as active job applications.
 */

const DIRECT_APPLICATION_SAFE_RE =
  /\b(thank you for applying|thanks for applying|we(?:'ve| have)? received your application|application (?:received|submitted|confirmed|confirmation)|successfully applied|you applied to|continue your application|saved a draft of your job application|complete your application|finish your application|interview invitation|invite you to interview|schedule (?:a |an )?(?:call|interview)|technical interview|offer of employment|job offer|formal offer|offer letter|coding challenge|online assessment|take[- ]?home|hackerrank|codesignal|codility|karat|decided not to move forward|not moving forward with your application)\b/i;

const JOB_ALERT_SENDER_RE =
  /(?:^|<|\b)(?:jobalerts?(?:-noreply)?|job[-_]?alerts?|jobs[-_]?(?:listings|noreply|digest|alert)|alerts?|recommendations?|digest|newsletter|marketing|promo|promotions|noreply-jobs|jobmail|career[-_]?alerts?)@|@(?:jobalert\.indeed\.com|alert\.indeed\.com|alerts\.naukri\.com|e\.linkedin\.com|email\.glassdoor\.com|mail\.glassdoor\.com|notifications\.wellfound\.com|alerts\.foundit\.in|alerts\.shine\.com|alerts\.hirist\.tech|mail\.internshala\.com|mailer\.internshala\.com|alerts\.monster\.com|email\.ziprecruiter\.com|mail\.indeed\.com|info\.naukri\.com)/i;

const JOB_BOARD_DIGEST_HOST_RE =
  /@(?:[\w.-]+\.)?(?:naukri\.com|indeed\.com|glassdoor\.com|foundit\.in|shine\.com|hirist\.(?:com|tech)|ziprecruiter\.com|monster\.com|simplyhired\.com|jooble\.org|adzuna\.com|talent\.com|ambitionbox\.com|internshala\.com|unstop\.com|cutshort\.io|instahyre\.com|wellfound\.com|linkedin\.com)$/i;

const JOB_ALERT_SUBJECT_RE =
  /\b(job alert|jobs? for you|new jobs?\b|jobs? matching|recommended jobs?|top jobs?|similar jobs?|jobs? you might like|jobs? you may be interested|new openings?\b|daily job|weekly job|job digest|apply now to these|\d+\+?\s+(?:new\s+)?(?:jobs?|roles?|openings?|opportunities)\b|companies hiring|people are hiring|actively hiring|be an early applicant|based on your (?:profile|search|activity|preferences)|top picks for you|matching your profile|fresh jobs?|hot jobs?|urgent hiring|walk[- ]?in drive|job recommendations?|career newsletter|hiring digest)\b/i;

const JOB_ALERT_BODY_RE =
  /\b(unsubscribe from (?:these )?job alerts?|manage your job alerts?|edit your job alert|view all \d+ jobs|see all jobs|see more jobs matching|recommended jobs for you|jobs based on your profile|you(?:'re| are) receiving this job alert|turn off job alerts)\b/i;

export function isJobAlertOrPromoEmail(input: {
  fromName?: string | null;
  fromAddress?: string | null;
  subject?: string | null;
  body?: string | null;
  summary?: string | null;
  category?: string | null;
}): boolean {
  if (input.category === "job_alert" || input.category === "newsletter" || input.category === "promo") {
    return true;
  }

  const fromName = input.fromName ?? "";
  const fromAddress = (input.fromAddress ?? "").trim().toLowerCase();
  const subject = input.subject ?? "";
  const bodyHead = (input.body ?? "").slice(0, 1800);
  const summary = input.summary ?? "";
  const combinedText = `${subject}\n${summary}\n${bodyHead}`;

  // Never filter out real direct application confirmations, interviews, offers, or saved drafts
  if (DIRECT_APPLICATION_SAFE_RE.test(combinedText)) {
    return false;
  }

  // Explicit job-alert sender address or display name ("LinkedIn Job Alerts", "Naukri Job Alert", etc.)
  if (JOB_ALERT_SENDER_RE.test(fromAddress) || /\b(job alerts?|jobs? digest|job recommendations?)\b/i.test(fromName)) {
    return true;
  }

  // Subject clearly looks like a job-alert digest / ad blast
  if (JOB_ALERT_SUBJECT_RE.test(`${subject}\n${summary}`)) {
    return true;
  }

  // Body footer explicitly says "job alert" / "see more jobs matching"
  if (JOB_ALERT_BODY_RE.test(bodyHead)) {
    return true;
  }

  // Bulk mail from major job boards that is NOT a direct application confirmation or personal recruiter note
  if (
    JOB_BOARD_DIGEST_HOST_RE.test(fromAddress) &&
    /\b(apply now|view jobs?|new roles?|hiring now|top matches|recommended|explore jobs?|job matches|alert)\b/i.test(
      combinedText,
    )
  ) {
    return true;
  }

  return false;
}
