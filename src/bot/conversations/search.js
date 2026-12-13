import { escapeHtml } from '../../utils/text.js';
import { SERVICES, SERVICE_LABELS, SAFE_LIMITS, CONTACT_PREFERENCES, PLATFORMS } from '../../constants.js';
import { inlineKeyboard } from '../keyboards/index.js';

export const STEPS = Object.freeze([
  'country',
  'region',
  'city',
  'niche',
  'keywords',
  'services',
  'website',
  'platform',
  'since',
  'limit',
  'score',
  'contacts',
  'language',
  'summary',
]);

const COMMON_COUNTRIES = ['Global', 'United States', 'United Kingdom', 'Germany', 'France', 'Spain', 'Italy', 'Netherlands'];
const COMMON_NICHES = ['restaurants', 'clinics', 'law firms', 'real estate', 'ecommerce', 'hotels', 'local services', 'professional services'];

export function createSearchSession(user = {}, now = new Date()) {
  const prefs = user.preferences ?? {};
  const first = (prefs.defaultLocations ?? [])[0];
  return {
    version: 1,
    step: first?.country ? 'region' : 'country',
    startedAt: now.toISOString(),
    updatedAt: now.toISOString(),
    values: {
      locations: [
        {
          raw: first?.raw ?? '',
          country: first?.country ?? '',
          region: first?.region ?? '',
          city: first?.city ?? '',
        },
      ],
      industries: [...(prefs.defaultNiches ?? [])].slice(0, 1),
      keywords: [],
      services: [...(user.services ?? [])],
      websiteRequirement: 'either',
      platform: 'any',
      openedAfter: '',
      requestedLimit: prefs.defaultLeadLimit ?? 25,
      minimumScore: 0,
      contactPreferences:
        prefs.contactPreferences?.length > 0 ? [...prefs.contactPreferences] : ['email'],
      language: prefs.defaultLanguage ?? '',
    },
  };
}

function location(session) {
  return session.values.locations[0];
}

function refreshRaw(session) {
  const loc = location(session);
  loc.raw = [loc.city, loc.region, loc.country].filter(Boolean).join(', ') || loc.raw;
}

function summaryText(session) {
  const values = session.values;
  const loc = location(session);
  return [
    '<b>Search summary</b>',
    `Location: ${escapeHtml(loc.raw || 'Global')}`,
    `Niche: ${escapeHtml(values.industries.join(', ') || 'any')}`,
    `Keywords: ${escapeHtml(values.keywords.join(', ') || 'none')}`,
    `Services: ${escapeHtml(values.services.map((s) => SERVICE_LABELS[s] ?? s).join(', ') || 'none selected')}`,
    `Website: ${escapeHtml(values.websiteRequirement.replace('_', ' '))}`,
    `Platform: ${escapeHtml(values.platform)}`,
    `Website registered since: ${escapeHtml(values.openedAfter || 'any time')}`,
    `Lead limit: ${values.requestedLimit}`,
    `Minimum score: ${values.minimumScore}`,
    `Contacts: ${escapeHtml(values.contactPreferences.join(', ') || 'any')}`,
    `Language: ${escapeHtml(values.language || 'any')}`,
    '',
    'Start the search?',
  ].join('\n');
}

function view(text, rows) {
  return { text, keyboard: rows ? inlineKeyboard(rows) : undefined };
}

export function currentView(session) {
  switch (session.step) {
    case 'country':
      return view(
        '<b>Step 1/12 · Location</b>\nWhich country or region? Pick one or type it.',
        [
          ...chunk(COMMON_COUNTRIES, 2).map((row) => row.map((name) => ({ text: name, data: `q:country:${name}` }))),
        ],
      );
    case 'region':
      return view(
        `<b>Step 2/12 · State or province</b>\nLocation so far: ${escapeHtml(location(session).country || 'Global')}.\nType a state/province, or skip.`,
        [[{ text: 'Skip', data: 'q:skip' }]],
      );
    case 'city':
      return view(
        '<b>Step 3/12 · City</b>\nType a city, or skip.',
        [[{ text: 'Skip', data: 'q:skip' }]],
      );
    case 'niche':
      return view(
        '<b>Step 4/12 · Niche</b>\nWhich industry or niche? Pick one or type it.',
        [
          ...chunk(COMMON_NICHES, 2).map((row) => row.map((name) => ({ text: name, data: `q:niche:${name}` }))),
        ],
      );
    case 'keywords':
      return view(
        '<b>Step 5/12 · Keywords</b>\nOptional search terms, separated by commas. Example: family, downtown.',
        [[{ text: 'Skip', data: 'q:skip' }]],
      );
    case 'services':
      return view(
        '<b>Step 6/12 · Services</b>\nWhich services should the search prioritise?',
        [
          ...SERVICES.map((service) => [
            {
              text: `${session.values.services.includes(service) ? '✅ ' : '☐ '}${SERVICE_LABELS[service]}`,
              data: `q:svc:${service}`,
            },
          ]),
          [{ text: 'Done', data: 'q:svc_done' }],
        ],
      );
    case 'website':
      return view(
        '<b>Step 7/12 · Website</b>\nMust the business have a website?',
        [
          [
            { text: 'Must have a website', data: 'q:web:required' },
            { text: 'No website', data: 'q:web:not_required' },
          ],
          [{ text: 'Either', data: 'q:web:either' }],
        ],
      );
    case 'platform':
      return view('<b>Step 8/12 · Website platform</b>\nWhich platform should the website use?', [
        PLATFORMS.map((name) => ({ text: name === 'any' ? 'Any' : name, data: `q:platform:${name}` })),
      ]);
    case 'since':
      return view(
        '<b>Step 9/12 · New businesses</b>\nOnly show websites registered since a date? Pick a period or type a date as YYYY-MM-DD.',
        [
          [{ text: 'Last 30 days', data: 'q:since:30' }, { text: 'Last 3 months', data: 'q:since:90' }],
          [{ text: 'Last 6 months', data: 'q:since:180' }, { text: 'Last year', data: 'q:since:365' }],
          [{ text: 'Any time', data: 'q:since:0' }],
        ],
      );
    case 'limit':
      return view(
        `<b>Step 10/12 · Lead quantity</b>\nHow many leads? Type a number up to ${SAFE_LIMITS.maxRequestedLeads}.`,
        [
          [10, 25, 50].map((value) => ({ text: String(value), data: `q:limit:${value}` })),
        ],
      );
    case 'score':
      return view(
        '<b>Step 11/12 · Minimum score</b>\nLeads at or above this opportunity score are counted as qualified.',
        [[0, 60, 80].map((value) => ({ text: value === 0 ? 'Any score' : `${value}+`, data: `q:score:${value}` }))],
      );
    case 'contacts':
      return view(
        '<b>Step 12/12 · Contact channels</b>\nWhich public contact channels matter?',
        [
          ...chunk([...CONTACT_PREFERENCES], 2).map((row) =>
            row.map((channel) => ({
              text: `${session.values.contactPreferences.includes(channel) ? '✅ ' : '☐ '}${channel}`,
              data: `q:contact:${channel}`,
            })),
          ),
          [{ text: 'Done', data: 'q:contact_done' }],
        ],
      );
    case 'language':
      return view(
        '<b>Language</b>\nPreferred website language code (for example en, de, fr), or skip.',
        [[{ text: 'Skip', data: 'q:skip' }]],
      );
    case 'summary':
      return view(summaryText(session), [
        [
          { text: 'Start', data: 'q:start' },
          { text: 'Edit', data: 'q:edit' },
          { text: 'Cancel', data: 'q:cancel' },
        ],
      ]);
    default:
      return view('Session expired. Use /search to start again.');
  }
}

function chunk(items, size) {
  const rows = [];
  for (let index = 0; index < items.length; index += size) rows.push(items.slice(index, index + size));
  return rows;
}

/** Returns the date when it is a real, past YYYY-MM-DD date, otherwise ''. */
export function parseSinceDate(value) {
  const text = String(value).trim();
  const date = new Date(`${text}T00:00:00Z`);
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
  return valid && date <= new Date() ? text : '';
}

function setSince(session, date) {
  session.values.openedAfter = date;
  if (date) session.values.websiteRequirement = 'required';
}

function nextStep(session) {
  const index = STEPS.indexOf(session.step);
  session.step = STEPS[Math.min(STEPS.length - 1, index + 1)];
  session.updatedAt = new Date().toISOString();
  return session;
}

function skipOrValue(session, text) {
  const value = String(text ?? '').trim().slice(0, 80);
  const loc = location(session);
  switch (session.step) {
    case 'region':
      loc.region = value;
      break;
    case 'city':
      loc.city = value;
      break;
    case 'keywords':
      session.values.keywords = value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
        .slice(0, SAFE_LIMITS.maxKeywords);
      break;
    case 'language':
      session.values.language = value.slice(0, 20);
      break;
    default:
      break;
  }
  refreshRaw(session);
  return nextStep(session);
}

/**
 * Apply a typed message to the session. Returns { session, view, error }.
 * `error` is a safe message for the user; the session does not advance on invalid input.
 */
export function applyText(session, text) {
  const value = String(text ?? '').trim();
  if (!value) return { session, ...currentView(session), error: 'Please send a value.' };

  switch (session.step) {
    case 'country': {
      if (value.length > 80) return { session, ...currentView(session), error: 'Country name is too long.' };
      const loc = location(session);
      loc.country = value;
      loc.raw = value;
      return { session: nextStep(session), ...currentView(session) };
    }
    case 'niche': {
      if (value.length > 80) return { session, ...currentView(session), error: 'Niche is too long.' };
      session.values.industries = [value];
      return { session: nextStep(session), ...currentView(session) };
    }
    case 'region':
    case 'city':
    case 'keywords':
    case 'language':
      return { session: skipOrValue(session, value), ...currentView(session) };
    case 'since': {
      const date = parseSinceDate(value);
      if (!date) return { session, ...currentView(session), error: 'Send a past date as YYYY-MM-DD.' };
      setSince(session, date);
      return { session: nextStep(session), ...currentView(session) };
    }
    case 'limit': {
      const limit = Number(value);
      if (!Number.isInteger(limit) || limit < 1 || limit > SAFE_LIMITS.maxRequestedLeads) {
        return {
          session,
          ...currentView(session),
          error: `Send a whole number between 1 and ${SAFE_LIMITS.maxRequestedLeads}.`,
        };
      }
      session.values.requestedLimit = limit;
      return { session: nextStep(session), ...currentView(session) };
    }
    case 'score': {
      const score = Number(value);
      if (!Number.isInteger(score) || score < 0 || score > 100) {
        return { session, ...currentView(session), error: 'Send a score between 0 and 100.' };
      }
      session.values.minimumScore = score;
      return { session: nextStep(session), ...currentView(session) };
    }
    case 'summary':
      return { session, ...currentView(session), error: 'Use the Start, Edit or Cancel buttons.' };
    default:
      // Button-driven steps accept typed custom values where it makes sense.
      if (session.step === 'services') {
        return { session, ...currentView(session), error: 'Tap services, then Done.' };
      }
      return { session, ...currentView(session) };
  }
}

export function applyCallback(session, data) {
  const parts = String(data).split(':');
  if (parts[0] !== 'q') return { session, ...currentView(session) };
  const action = parts[1];

  switch (action) {
    case 'country': {
      const country = parts.slice(2).join(':');
      const loc = location(session);
      loc.country = country === 'Global' ? '' : country;
      loc.raw = country;
      return { session: nextStep(session), ...currentView(session) };
    }
    case 'niche': {
      session.values.industries = [parts.slice(2).join(':')].filter(Boolean);
      return { session: nextStep(session), ...currentView(session) };
    }
    case 'skip':
      return { session: skipOrValue(session, ''), ...currentView(session) };
    case 'svc': {
      const service = parts[2];
      if (SERVICES.includes(service)) {
        const list = session.values.services;
        session.values.services = list.includes(service)
          ? list.filter((item) => item !== service)
          : [...list, service];
      }
      return { session, ...currentView(session) };
    }
    case 'svc_done':
      session.step = 'website';
      return { session, ...currentView(session) };
    case 'web': {
      const requirement = parts[2];
      session.values.websiteRequirement = ['required', 'not_required', 'either'].includes(requirement)
        ? requirement
        : 'either';
      return { session: nextStep(session), ...currentView(session) };
    }
    case 'platform': {
      session.values.platform = PLATFORMS.includes(parts[2]) ? parts[2] : 'any';
      // A platform can only be checked on a business that has a website.
      if (session.values.platform !== 'any') session.values.websiteRequirement = 'required';
      return { session: nextStep(session), ...currentView(session) };
    }
    case 'since': {
      const days = Number(parts[2]) || 0;
      setSince(session, days ? new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10) : '');
      return { session: nextStep(session), ...currentView(session) };
    }
    case 'limit': {
      const limit = Number(parts[2]);
      session.values.requestedLimit = Number.isInteger(limit) && limit > 0
        ? Math.min(limit, SAFE_LIMITS.maxRequestedLeads)
        : session.values.requestedLimit;
      return { session: nextStep(session), ...currentView(session) };
    }
    case 'score': {
      const score = Number(parts[2]);
      session.values.minimumScore = Number.isInteger(score) && score >= 0 && score <= 100 ? score : 0;
      return { session: nextStep(session), ...currentView(session) };
    }
    case 'contact': {
      const channel = parts[2];
      if (CONTACT_PREFERENCES.includes(channel)) {
        const list = session.values.contactPreferences;
        session.values.contactPreferences = list.includes(channel)
          ? list.filter((item) => item !== channel)
          : [...list, channel];
      }
      return { session, ...currentView(session) };
    }
    case 'contact_done':
      session.step = 'language';
      return { session, ...currentView(session) };
    case 'edit':
      session.step = 'country';
      return { session, ...currentView(session) };
    case 'start':
      if (session.values.industries.length === 0) {
        session.step = 'niche';
        return { session, ...currentView(session), error: 'Choose a niche before starting.' };
      }
      return { session, ...currentView(session), action: 'confirm' };
    case 'cancel':
      return { session: null, ...view('Search cancelled.'), action: 'cancel' };
    default:
      return { session, ...currentView(session) };
  }
}

export function toFilters(session) {
  return {
    locations: session.values.locations,
    industries: session.values.industries,
    keywords: session.values.keywords,
    services: session.values.services,
    websiteRequirement: session.values.websiteRequirement,
    requestedLimit: session.values.requestedLimit,
    platform: session.values.platform,
    openedAfter: session.values.openedAfter,
    minimumScore: session.values.minimumScore,
    contactPreferences: session.values.contactPreferences,
    language: session.values.language,
  };
}

export { summaryText };
