import { SearchJob } from '../../models/index.js';
import { jobsListMessage, jobMessage } from '../formatters/index.js';
import { inlineKeyboard, menuRow, jobKeyboard } from '../keyboards/index.js';
import { stopJob, ACTIVE_STATUSES } from '../../modules/jobs/service.js';

const isJobId = (value) => /^[a-f0-9]{24}$/i.test(value ?? '');
const findJob = (ctx, id) => SearchJob.findOne({ _id: id, owner: ctx.owner._id }).lean();
const view = (job) => ({
  parse_mode: 'HTML',
  reply_markup: jobKeyboard(String(job._id), { active: ACTIVE_STATUSES.includes(job.status) }),
});

export async function showJobs(ctx) {
  const jobs = await SearchJob.find({ owner: ctx.owner._id }).sort({ createdAt: -1 }).limit(8).lean();
  const stopRows = jobs
    .filter((job) => ACTIVE_STATUSES.includes(job.status))
    .map((job) => [{ text: `⏹ Stop: ${String(job.name).slice(0, 30)}`, data: `job:stop:${job._id}` }]);
  await ctx.reply(jobsListMessage(jobs), { parse_mode: 'HTML', reply_markup: inlineKeyboard([...stopRows, menuRow()]) });
}

/** Text shown after a stop request, whether it came from a button or a command. */
export async function stopByUser(ctx, id) {
  if (!isJobId(id)) return 'Send a valid job id: /stop JOB_ID';
  if (await stopJob({ jobId: id, owner: ctx.owner._id })) return '⏹ Job stopped. Finished results stay in your leads.';
  const job = await findJob(ctx, id);
  return job ? `Job is already ${job.status}.` : 'Job not found.';
}

export function registerJobCommands(bot) {
  bot.command('jobs', showJobs);

  bot.command('job', async (ctx) => {
    const id = ctx.match?.trim();
    if (!isJobId(id)) {
      await ctx.reply('Usage: /job JOB_ID');
      return;
    }
    const job = await findJob(ctx, id);
    if (!job) {
      await ctx.reply('Job not found.');
      return;
    }
    await ctx.reply(jobMessage(job), view(job));
  });

  bot.command('stop', async (ctx) => {
    await ctx.reply(await stopByUser(ctx, ctx.match?.trim()));
  });

  bot.callbackQuery(/^job:(stop|view):/, async (ctx) => {
    const [, action, id] = ctx.callbackQuery.data.split(':');
    if (action === 'stop') {
      await ctx.answerCallbackQuery();
      await ctx.reply(await stopByUser(ctx, id));
      return;
    }
    const job = isJobId(id) ? await findJob(ctx, id) : null;
    await ctx.answerCallbackQuery(job ? undefined : { text: 'Job not found' });
    if (job) await ctx.editMessageText(jobMessage(job), view(job)).catch(() => {});
  });
}
