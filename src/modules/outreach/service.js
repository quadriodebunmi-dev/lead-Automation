import { z } from 'zod';
import { OutreachDraft, Lead } from '../../models/index.js';
import { OUTREACH_CHANNELS, SERVICE_LABELS } from '../../constants.js';
import { NotFoundError, ValidationError } from '../../utils/errors.js';
import { truncate } from '../../utils/text.js';

const generatedSchema = z.object({
  subject: z.string().max(160).default(''),
  message: z.string().min(20).max(4000),
});

const MAX_ISSUES = 2;

function pickIssues(lead) {
  return [...(lead.detectedIssues ?? [])]
    .sort((a, b) => {
      const rank = { high: 0, medium: 1, low: 2 };
      return (rank[a.severity] ?? 3) - (rank[b.severity] ?? 3);
    })
    .slice(0, MAX_ISSUES);
}

function templateDraft({ lead, user, channel, issues }) {
  const name = lead.businessName;
  const issue = issues[0];
  const service = user.services?.[0] ?? lead.recommendedServices?.[0] ?? 'website_development';
  // A user with only their own services should see those in the draft.
  const serviceLabel =
    (!user.services?.length && user.customServices?.[0]) || (SERVICE_LABELS[service] ?? service);
  const greeting = channel === 'linkedin' ? `Hi ${name} team,` : `Hello ${name} team,`;

  const observation = issue
    ? `I looked at ${lead.website || 'your website'} and noticed: ${truncate(issue.evidence, 220)}`
    : `I looked at ${lead.website || 'your website'} and saw a few points that could be improved.`;

  const message = [
    greeting,
    '',
    observation,
    '',
    `This can matter for ${serviceLabel.toLowerCase()} and for how visitors find and use the site. I help local businesses with ${serviceLabel.toLowerCase()}.`,
    '',
    'Would a short call this week be useful? If not, no problem at all.',
    '',
    'Kind regards,',
    user.displayName || 'The team',
  ].join('\n');

  return {
    subject: channel === 'email' ? `A quick note about ${lead.website || name}` : '',
    message,
  };
}

/**
 * Generate an editable draft. Never sent automatically.
 * The draft may only reference findings that already exist on the lead.
 */
export async function generateDraft({ owner, leadId, channel = 'email', aiProvider = null, user }) {
  if (!OUTREACH_CHANNELS.includes(channel)) throw new ValidationError('Unknown outreach channel');

  const lead = await Lead.findOne({ _id: leadId, owner });
  if (!lead) throw new NotFoundError('Lead not found');

  const issues = pickIssues(lead);
  if (issues.length === 0) {
    throw new ValidationError(
      'This lead has no verified findings yet. Run /audit first so the draft can cite real evidence.',
    );
  }

  let draft = null;
  let generator = 'template';

  if (aiProvider) {
    try {
      const result = await aiProvider.draftMessage({
        channel,
        sender: user?.displayName ?? '',
        business: {
          name: lead.businessName,
          website: lead.website,
          industry: lead.industry,
          location: lead.location,
        },
        services: [
          ...(user?.services ?? []).map((service) => SERVICE_LABELS[service] ?? service),
          ...(user?.customServices ?? []),
        ],
        findings: issues.map((issue) => ({ title: issue.title, evidence: issue.evidence })),
      });
      const parsed = generatedSchema.safeParse(result);
      if (parsed.success) {
        draft = { ...parsed.data, subject: channel === 'email' ? parsed.data.subject : '' };
        generator = 'ai';
      }
    } catch {
      draft = null;
    }
  }

  if (!draft) draft = templateDraft({ lead, user: user ?? { displayName: '', services: [] }, channel, issues });

  const saved = await OutreachDraft.create({
    owner,
    lead: lead._id,
    channel,
    subject: draft.subject,
    message: draft.message,
    referencedIssueIds: issues.map((issue) => issue.issueId ?? issue.code),
    generator,
    status: 'draft',
  });

  return saved;
}

export async function listDrafts(owner, leadId) {
  return OutreachDraft.find({ owner, lead: leadId }).sort({ createdAt: -1 }).limit(10).lean();
}

export async function editDraft({ owner, draftId, message }) {
  if (typeof message !== 'string' || message.length < 10 || message.length > 4000) {
    throw new ValidationError('Draft text must be between 10 and 4000 characters');
  }
  const draft = await OutreachDraft.findOneAndUpdate(
    { _id: draftId, owner },
    { $set: { message, generator: 'template' } },
    { new: true },
  );
  if (!draft) throw new NotFoundError('Draft not found');
  return draft;
}

export { pickIssues };
