import schedule from 'node-schedule';
import { sendBulkEmails, buildDailyTipEmail, isEmailConfigured } from './emailService';
import fs from 'fs';
import path from 'path';

interface ScheduledMember {
  id: string;
  name: string;
  email: string;
  subscribedToDaily: boolean;
  joinedAt: string;
}

const DATA_DIR = path.join(process.cwd(), 'data');
const MEMBERS_FILE = path.join(DATA_DIR, 'email_members.json');
const ATHLETES_FILE = path.join(DATA_DIR, 'registered_athletes.json');
const UNSUBSCRIBES_FILE = path.join(DATA_DIR, 'email_unsubscribes.json');
const EMAIL_LOGS_FILE = path.join(DATA_DIR, 'email_dispatches.json');

let morningJob: schedule.Job | null = null;
let eveningJob: schedule.Job | null = null;
let isSchedulerActive = false;
let morningConfig = { hour: 6, minute: 0 };
let eveningConfig = { hour: 18, minute: 0 };

export type DailyTipSession = 'morning' | 'evening';

export interface DailyTipPayload {
  tipTitle: string;
  tipContent: string;
  actionChallenge: string;
  broadcastText: string;
}

export interface EmailDispatchRecord {
  id: string;
  type: 'welcome' | 'daily_tip' | 'admin_broadcast' | 'test';
  session?: DailyTipSession;
  subject: string;
  recipientCount: number;
  recipients: string[];
  successfulCount: number;
  failedCount: number;
  dispatchedAt: string;
  simulated: boolean;
  errors?: string[];
}

/**
 * Ensure data directory exists
 */
function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

/**
 * Load email dispatch logs from file
 */
export function loadEmailDispatches(): EmailDispatchRecord[] {
  ensureDataDir();
  if (fs.existsSync(EMAIL_LOGS_FILE)) {
    try {
      const content = fs.readFileSync(EMAIL_LOGS_FILE, 'utf-8');
      return JSON.parse(content);
    } catch (e) {
      console.error('Error reading email dispatch logs:', e);
    }
  }
  return [];
}

/**
 * Save email dispatch record
 */
export function recordEmailDispatch(record: EmailDispatchRecord): void {
  ensureDataDir();
  try {
    const current = loadEmailDispatches();
    current.unshift(record);
    fs.writeFileSync(EMAIL_LOGS_FILE, JSON.stringify(current.slice(0, 100), null, 2), 'utf-8');
  } catch (err) {
    console.error('Error saving email dispatch log:', err);
  }
}

/**
 * Helper to extract valid email from contact string
 */
export function extractEmail(contact?: string): string | null {
  if (!contact) return null;
  const match = contact.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  return match ? match[0].toLowerCase().trim() : null;
}

function loadUnsubscribedEmails(): Set<string> {
  ensureDataDir();
  if (!fs.existsSync(UNSUBSCRIBES_FILE)) return new Set();

  try {
    const parsed = JSON.parse(fs.readFileSync(UNSUBSCRIBES_FILE, 'utf-8'));
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed
        .filter((email): email is string => typeof email === 'string')
        .map((email) => email.toLowerCase().trim())
        .filter(isStrictEmail)
    );
  } catch (err) {
    console.error('Error reading unsubscribed emails file:', err);
    return new Set();
  }
}

function saveUnsubscribedEmails(emails: Set<string>): void {
  ensureDataDir();
  try {
    fs.writeFileSync(
      UNSUBSCRIBES_FILE,
      JSON.stringify(Array.from(emails).sort(), null, 2),
      'utf-8'
    );
  } catch (err) {
    console.error('Error saving unsubscribed emails:', err);
  }
}

function isStrictEmail(val?: string): boolean {
  if (!val) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.trim());
}

/**
 * Load email members from file AND sync new entries from registered_athletes.json.
 * Only writes to disk when new entries are merged or invalid entries are pruned.
 */
export function loadEmailMembers(): ScheduledMember[] {
  ensureDataDir();
  const membersMap = new Map<string, ScheduledMember>();
  const unsubscribed = loadUnsubscribedEmails();
  let dirty = false;

  // 1. Read existing email_members.json
  if (fs.existsSync(MEMBERS_FILE)) {
    try {
      const content = fs.readFileSync(MEMBERS_FILE, 'utf-8');
      const parsed: ScheduledMember[] = JSON.parse(content);
      if (Array.isArray(parsed)) {
        parsed.forEach((m) => {
          const normalized = (m?.email || '').toLowerCase().trim();
          if (!isStrictEmail(normalized)) {
            dirty = true;
            return;
          }
          if (normalized !== m.email) dirty = true;
          if (unsubscribed.has(normalized)) {
            dirty = true;
            return;
          }
          if (membersMap.has(normalized)) dirty = true;
          membersMap.set(normalized, {
            ...m,
            email: normalized,
            subscribedToDaily: typeof m.subscribedToDaily === 'boolean'
              ? m.subscribedToDaily
              : true,
          });
        });
      }
    } catch (e) {
      console.error('Error reading email members file:', e);
    }
  }

  // 2. Read registered_athletes.json to auto-enroll athletes who supplied an email
  if (fs.existsSync(ATHLETES_FILE)) {
    try {
      const content = fs.readFileSync(ATHLETES_FILE, 'utf-8');
      const athletes = JSON.parse(content);
      if (Array.isArray(athletes)) {
        athletes.forEach((ath: any) => {
          const email = extractEmail(ath.contact);
          if (!email || !isStrictEmail(email) || unsubscribed.has(email)) return;

          if (!membersMap.has(email)) {
            membersMap.set(email, {
              id: ath.id || `ath_${Date.now()}`,
              name: ath.name || 'Simeon Fitness Member',
              email,
              subscribedToDaily: true,
              joinedAt: ath.joinedAt || new Date().toISOString(),
            });
            dirty = true;
          } else {
            const existing = membersMap.get(email)!;
            const synced = {
              ...existing,
              id: existing.id || ath.id || `ath_${Date.now()}`,
              name: ath.name?.trim() || existing.name,
            };
            if (synced.id !== existing.id || synced.name !== existing.name) {
              membersMap.set(email, synced);
              dirty = true;
            }
          }
        });
      }
    } catch (e) {
      console.error('Error reading registered athletes for email sync:', e);
    }
  }

  // 3. Ensure Coach Simeon's verified email addresses are enrolled (strictly validated)
  const coachEmails = [
    process.env.COACH_ADMIN_EMAIL,
    process.env.GMAIL_ADDRESS,
    'aondoaversimeon2@gmail.com',
    'aondoaversimeon.business@gmail.com'
  ].filter(Boolean) as string[];

  coachEmails.forEach((cEmail) => {
    const normalized = cEmail.toLowerCase().trim().replace(/^["']|["']$/g, '');
    if (
      isStrictEmail(normalized)
      && !normalized.includes('YOUR_')
      && !unsubscribed.has(normalized)
      && !membersMap.has(normalized)
    ) {
      membersMap.set(normalized, {
        id: `coach_${normalized.replace(/[^a-z0-9]/g, '_')}`,
        name: 'Coach Simeon',
        email: normalized,
        subscribedToDaily: true,
        joinedAt: new Date().toISOString(),
      });
      dirty = true;
    }
  });

  const result = Array.from(membersMap.values());
  if (dirty) {
    try {
      fs.writeFileSync(MEMBERS_FILE, JSON.stringify(result, null, 2), 'utf-8');
    } catch {}
  }

  return result;
}

/**
 * Save email members to file
 */
export function saveEmailMembers(members: ScheduledMember[]): void {
  ensureDataDir();
  try {
    fs.writeFileSync(MEMBERS_FILE, JSON.stringify(members, null, 2), 'utf-8');
  } catch (err) {
    console.error('Error saving email members:', err);
  }
}

/**
 * Add or update an email member
 */
export function addOrUpdateMember(
  memberId: string,
  name: string,
  email: string,
  subscribedToDaily: boolean = true
): ScheduledMember {
  const normalizedEmail = email.toLowerCase().trim();
  if (!isStrictEmail(normalizedEmail)) {
    throw new Error('A valid email address is required.');
  }
  if (subscribedToDaily) {
    const unsubscribed = loadUnsubscribedEmails();
    if (unsubscribed.delete(normalizedEmail)) {
      saveUnsubscribedEmails(unsubscribed);
    }
  }
  const members = loadEmailMembers();
  const existingIndex = members.findIndex(
    (m) => m.id === memberId || m.email.toLowerCase().trim() === normalizedEmail
  );

  if (existingIndex >= 0) {
    members[existingIndex] = {
      ...members[existingIndex],
      name: name.trim() || members[existingIndex].name,
      email: normalizedEmail,
      subscribedToDaily,
    };
  } else {
    members.push({
      id: memberId,
      name: name.trim() || 'Simeon Fitness Member',
      email: normalizedEmail,
      subscribedToDaily,
      joinedAt: new Date().toISOString(),
    });
  }

  saveEmailMembers(members);
  return members[existingIndex >= 0 ? existingIndex : members.length - 1];
}

/**
 * Remove a member from email list
 */
export function removeMember(email: string): boolean {
  const normalizedEmail = email.toLowerCase().trim();
  let members = loadEmailMembers();
  const originalLength = members.length;
  members = members.filter((m) => m.email.toLowerCase().trim() !== normalizedEmail);
  if (members.length < originalLength) {
    saveEmailMembers(members);
    const unsubscribed = loadUnsubscribedEmails();
    if (!unsubscribed.has(normalizedEmail)) {
      unsubscribed.add(normalizedEmail);
      saveUnsubscribedEmails(unsubscribed);
    }
    return true;
  }
  return false;
}

/**
 * Get all subscribed members
 */
export function getSubscribedMembers(): string[] {
  const members = loadEmailMembers();
  return members.filter((m) => m.subscribedToDaily).map((m) => m.email);
}

function formatTime(hour: number, minute: number): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

async function runScheduledSession(
  session: DailyTipSession,
  emailCallback: (session: DailyTipSession) => Promise<DailyTipPayload>
) {
  const sessionLabel = session === 'morning' ? 'Morning' : 'Evening';
  console.log(`\n📧 Starting scheduled ${sessionLabel.toLowerCase()} fitness tip broadcast...`);

  try {
    const members = loadEmailMembers();
    const subscribed = members
      .filter((m) => m.subscribedToDaily && m.email)
      .map((m) => ({ email: m.email, name: m.name }));

    if (subscribed.length === 0) {
      console.log(`⚠️ No subscribed members with email for the ${sessionLabel.toLowerCase()} broadcast.`);
      return;
    }

    const tipData = await emailCallback(session);
    const subject = `Simeon Fitness App — ${sessionLabel} Tip: ${tipData.tipTitle}`;

    let totalSuccessful = 0;
    let totalFailed = 0;
    const errors: string[] = [];

    for (const member of subscribed) {
      const html = buildDailyTipEmail(
        member.name,
        tipData.tipTitle,
        tipData.tipContent,
        tipData.actionChallenge,
        tipData.broadcastText,
        session
      );

      const result = await sendBulkEmails([member.email], subject, html, 1);
      totalSuccessful += result.successful;
      totalFailed += result.failed;
      if (result.errors?.length) {
        errors.push(...result.errors);
      }
    }

    recordEmailDispatch({
      id: `disp_${session}_${Date.now()}`,
      type: 'daily_tip',
      session,
      subject,
      recipientCount: subscribed.length,
      recipients: subscribed.map((m) => m.email),
      successfulCount: totalSuccessful,
      failedCount: totalFailed,
      dispatchedAt: new Date().toISOString(),
      simulated: !isEmailConfigured(),
      errors: errors.length > 0 ? errors : undefined,
    });

    console.log(`✅ ${sessionLabel} email broadcast complete: ${totalSuccessful} sent, ${totalFailed} failed`);
  } catch (err: any) {
    console.error(`❌ Error during scheduled ${sessionLabel.toLowerCase()} email broadcast:`, err.message);
  }
}

/**
 * Schedule TWICE-DAILY fitness tip emails (morning & evening)
 */
export function scheduleDailyEmails(
  morningHour: number = 6,
  morningMinute: number = 0,
  emailCallback: (session: DailyTipSession) => Promise<DailyTipPayload>,
  eveningHour: number = 18,
  eveningMinute: number = 0
): { morningJob: schedule.Job; eveningJob: schedule.Job } {
  if (morningJob) {
    morningJob.cancel();
    morningJob = null;
  }
  if (eveningJob) {
    eveningJob.cancel();
    eveningJob = null;
  }

  morningConfig = {
    hour: Math.max(0, Math.min(23, Number.isFinite(morningHour) ? morningHour : 6)),
    minute: Math.max(0, Math.min(59, Number.isFinite(morningMinute) ? morningMinute : 0)),
  };
  eveningConfig = {
    hour: Math.max(0, Math.min(23, Number.isFinite(eveningHour) ? eveningHour : 18)),
    minute: Math.max(0, Math.min(59, Number.isFinite(eveningMinute) ? eveningMinute : 0)),
  };

  morningJob = schedule.scheduleJob(
    `${morningConfig.minute} ${morningConfig.hour} * * *`,
    () => {
      void runScheduledSession('morning', emailCallback);
    }
  );

  eveningJob = schedule.scheduleJob(
    `${eveningConfig.minute} ${eveningConfig.hour} * * *`,
    () => {
      void runScheduledSession('evening', emailCallback);
    }
  );

  isSchedulerActive = Boolean(morningJob && eveningJob);
  console.log(
    `✅ Twice-daily fitness tip emails scheduled for ${formatTime(morningConfig.hour, morningConfig.minute)} & ${formatTime(eveningConfig.hour, eveningConfig.minute)} UTC`
  );
  return { morningJob, eveningJob };
}

/**
 * Trigger immediate broadcast to all registered members
 */
export async function broadcastDailyTipNow(
  tipData: DailyTipPayload,
  session: DailyTipSession = 'morning'
): Promise<{
  success: boolean;
  totalSubscribers: number;
  sentCount: number;
  failedCount: number;
  simulated: boolean;
  recipients: string[];
}> {
  const members = loadEmailMembers();
  const targets = members.filter((m) => m.subscribedToDaily && m.email);

  if (targets.length === 0) {
    return {
      success: false,
      totalSubscribers: 0,
      sentCount: 0,
      failedCount: 0,
      simulated: !isEmailConfigured(),
      recipients: [],
    };
  }

  const sessionLabel = session === 'evening' ? 'Evening' : 'Morning';
  const subject = `Simeon Fitness App — ${sessionLabel} Tip: ${tipData.tipTitle}`;

  let sent = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const target of targets) {
    const html = buildDailyTipEmail(
      target.name,
      tipData.tipTitle,
      tipData.tipContent,
      tipData.actionChallenge,
      tipData.broadcastText,
      session
    );

    const result = await sendBulkEmails([target.email], subject, html, 1);
    sent += result.successful;
    failed += result.failed;
    if (result.errors?.length) errors.push(...result.errors);
  }

  const simulated = !isEmailConfigured();

  recordEmailDispatch({
    id: `disp_manual_${session}_${Date.now()}`,
    type: 'daily_tip',
    session,
    subject,
    recipientCount: targets.length,
    recipients: targets.map((t) => t.email),
    successfulCount: sent,
    failedCount: failed,
    dispatchedAt: new Date().toISOString(),
    simulated,
    errors: errors.length > 0 ? errors : undefined,
  });

  return {
    success: sent > 0,
    totalSubscribers: targets.length,
    sentCount: sent,
    failedCount: failed,
    simulated,
    recipients: targets.map((t) => t.email),
  };
}

function getNextIso(job: schedule.Job | null): string | null {
  if (!job || typeof job.nextInvocation !== 'function') return null;
  try {
    const d = job.nextInvocation();
    return d ? d.toISOString() : null;
  } catch {
    return null;
  }
}

/**
 * Get scheduler status for twice-daily email delivery
 */
export function getSchedulerStatus() {
  const nextMorningInvocation = getNextIso(morningJob);
  const nextEveningInvocation = getNextIso(eveningJob);

  const candidates = [nextMorningInvocation, nextEveningInvocation]
    .filter((v): v is string => Boolean(v))
    .sort();
  const nextInvocation = candidates[0] || null;

  const members = loadEmailMembers();
  const subscribed = members.filter((m) => m.subscribedToDaily);

  return {
    isActive: isSchedulerActive && (morningJob !== null || eveningJob !== null),
    frequency: 'Twice daily (morning & evening)',
    nextInvocation,
    nextMorningInvocation,
    nextEveningInvocation,
    morningSchedule: formatTime(morningConfig.hour, morningConfig.minute),
    eveningSchedule: formatTime(eveningConfig.hour, eveningConfig.minute),
    totalSubscribers: subscribed.length,
    subscribersList: subscribed.map((s) => ({ name: s.name, email: s.email, joinedAt: s.joinedAt })),
  };
}

