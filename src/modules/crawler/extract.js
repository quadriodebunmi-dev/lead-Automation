import * as cheerio from 'cheerio';
import { findEmails, normalizeWhitespace, truncate } from '../../utils/text.js';
import { normalizeDomain, parseHttpUrl, sameDomain } from '../../utils/url.js';

const CONTACT_PATH_RE = /contact|kontakt|contacto|contatt|about|ueber|über|quienes|team|impressum|services|leistungen|servicios/i;
const SOCIAL_HOSTS = [
  'facebook.com',
  'instagram.com',
  'linkedin.com',
  'twitter.com',
  'x.com',
  'youtube.com',
  'tiktok.com',
  'wa.me',
  'whatsapp.com',
];
const GENERIC_EMAIL_RE = /^(info|contact|hello|hi|sales|support|office|admin|mail|enquiries|inquiries|kontakt)@/i;

/**
 * Extract visible business facts from one page. This never invents a value:
 * an email is only recorded when it appears on the page or in a mailto link.
 */
export function extractPage(html, pageUrl, { siteDomain } = {}) {
  const $ = cheerio.load(html ?? '');
  const domain = siteDomain ?? normalizeDomain(pageUrl);

  $('script, style, noscript, template').remove();

  const title = normalizeWhitespace($('title').first().text());
  const metaDescription = normalizeWhitespace($('meta[name="description"]').attr('content') ?? '');
  const canonical = $('link[rel="canonical"]').attr('href') ?? '';
  const lang = $('html').attr('lang') ?? '';
  const viewport = $('meta[name="viewport"]').attr('content') ?? '';
  const headings = $('h1')
    .map((_, el) => normalizeWhitespace($(el).text()))
    .get()
    .filter(Boolean)
    .slice(0, 10);

  const images = $('img');
  const imagesWithoutAlt = images.filter((_, el) => !normalizeWhitespace($(el).attr('alt') ?? '')).length;

  const text = normalizeWhitespace($('body').text()).slice(0, 60_000);

  const emails = new Set();
  for (const email of findEmails(text)) emails.add(email);
  $('a[href^="mailto:"]').each((_, el) => {
    const address = ($(el).attr('href') ?? '').replace(/^mailto:/i, '').split('?')[0].trim();
    const match = address.match(/^[^@\s]+@[^@\s]+\.[A-Za-z]{2,24}$/);
    if (match) emails.add(address.toLowerCase());
  });

  const phones = new Set();
  $('a[href^="tel:"]').each((_, el) => {
    const value = ($(el).attr('href') ?? '').replace(/^tel:/i, '').trim();
    if (/^[+()\d\s.-]{6,25}$/.test(value)) phones.add(value);
  });

  const socialLinks = new Set();
  const internalLinks = new Set();
  let hasContactForm = false;

  $('a[href]').each((_, el) => {
    const href = $(el).attr('href');
    const url = parseHttpUrl(href, pageUrl);
    if (!url) return;
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (SOCIAL_HOSTS.some((social) => host === social || host.endsWith(`.${social}`))) {
      socialLinks.add(url.toString());
    } else if (sameDomain(url.toString(), domain)) {
      internalLinks.add(url.toString());
    }
  });

  if ($('form').length > 0 && $('input[type="email"], textarea, input[name*="email" i]').length > 0) {
    hasContactForm = true;
  }

  return {
    url: pageUrl,
    title,
    metaDescription,
    canonical,
    lang,
    viewport,
    headings,
    h1Count: headings.length,
    images: images.length,
    imagesWithoutAlt,
    text,
    emails: [...emails].slice(0, 25),
    phones: [...phones].slice(0, 10),
    socialLinks: [...socialLinks].slice(0, 5),
    internalLinks: [...internalLinks].slice(0, 100),
    hasContactForm,
    hasStructuredData: $('script[type="application/ld+json"]').length > 0,
    addressText: truncate(
      normalizeWhitespace($('address').first().text()) ||
        normalizeWhitespace($('[itemprop="address"]').first().text()),
      300,
    ),
  };
}

export function pickRelevantPages(homePage, maxPages = 4) {
  const pages = [homePage.url];
  const ranked = homePage.internalLinks
    .filter((link) => CONTACT_PATH_RE.test(new URL(link).pathname))
    .sort((a, b) => {
      const score = (value) => (/contact|kontakt|contacto/i.test(value) ? 0 : /about|team|ueber|über/i.test(value) ? 1 : 2);
      return score(a) - score(b);
    });

  for (const link of ranked) {
    if (pages.length >= maxPages) break;
    if (!pages.includes(link)) pages.push(link);
  }
  return pages;
}

export function guessBusinessName(homePage, fallback) {
  if (homePage.title) {
    const cleaned = homePage.title.split(/\s+[|\-–—]\s+/)[0].trim();
    if (cleaned.length >= 2) return truncate(cleaned, 200);
  }
  return truncate(fallback, 200);
}

export { GENERIC_EMAIL_RE, SOCIAL_HOSTS };
