function finding({ code, category = 'technical', title, severity, evidence, sourceUrl, confidence = 0.9 }) {
  return {
    findingId: `${category}:${code}:${sourceUrl}`,
    category,
    code,
    title,
    severity,
    confidence,
    evidence,
    sourceUrl,
    status: 'failed',
  };
}

const HEADER_LABELS = {
  strictTransportSecurity: ['strict-transport-security', 'Strict-Transport-Security'],
  contentSecurityPolicy: ['content-security-policy', 'Content-Security-Policy'],
  xFrameOptions: ['x-frame-options', 'X-Frame-Options'],
  xContentTypeOptions: ['x-content-type-options', 'X-Content-Type-Options'],
  referrerPolicy: ['referrer-policy', 'Referrer-Policy'],
};

/**
 * Passive technical checks. A missing header is reported as an observation, never as a
 * vulnerability. No active probing, fuzzing or exploitation is performed.
 */
export function evaluateTechnical(crawlResult, { headers } = {}) {
  const home = crawlResult?.pages?.[0];
  const findings = [];
  const issues = [];
  const securityHeaders = {};

  if (!home) {
    return {
      technical: {
        https: null,
        httpStatus: crawlResult?.httpStatus ?? null,
        sitemapFound: crawlResult?.sitemapFound ?? null,
        robotsTxtFound: crawlResult?.robotsTxtFound ?? null,
        securityHeaders: {},
        issues: [],
      },
      findings,
      checksSkipped: ['technical: no page was fetched'],
    };
  }

  const url = home.url;

  if (crawlResult.https === false) {
    findings.push(
      finding({
        code: 'no_https',
        title: 'Website is served over plain HTTP',
        severity: 'high',
        evidence: `The home page loads from ${url} without HTTPS`,
        sourceUrl: url,
      }),
    );
    issues.push('no_https');
  }

  if (typeof crawlResult.httpStatus === 'number' && crawlResult.httpStatus >= 400) {
    findings.push(
      finding({
        code: 'error_status',
        title: 'Home page returned an error status',
        severity: 'high',
        evidence: `Home page returned HTTP ${crawlResult.httpStatus}`,
        sourceUrl: url,
      }),
    );
    issues.push('error_status');
  }

  // Without response headers there is nothing to judge, so report nothing.
  for (const [key, [headerName, label]] of Object.entries(headers ? HEADER_LABELS : {})) {
    const present = Boolean(headers?.get?.(headerName));
    securityHeaders[key] = present;
    if (!present) {
      issues.push(`missing_${key}`);
      findings.push(
        finding({
          code: `missing_${key}`,
          title: `${label} header is not set`,
          severity: 'low',
          confidence: 0.7,
          evidence: `Response headers did not include ${label}. This is a configuration observation, not proof of a vulnerability.`,
          sourceUrl: url,
        }),
      );
    }
  }

  return {
    technical: {
      https: crawlResult.https ?? null,
      httpStatus: crawlResult.httpStatus ?? null,
      sitemapFound: crawlResult.sitemapFound ?? null,
      robotsTxtFound: crawlResult.robotsTxtFound ?? null,
      securityHeaders,
      issues,
    },
    findings,
    checksSkipped: headers ? [] : ['security headers were not observable'],
  };
}

export function evaluateMobile(crawlResult) {
  const home = crawlResult?.pages?.[0];
  if (!home) return { mobileUsability: { viewportConfigured: null, responsiveEvidence: '' }, findings: [] };

  const findings = [];
  const hasViewport = /width\s*=\s*device-width/i.test(home.viewport ?? '');

  if (!hasViewport) {
    findings.push(
      finding({
        code: 'missing_viewport',
        category: 'mobile',
        title: 'No mobile viewport configuration',
        severity: 'high',
        evidence: home.viewport
          ? `Viewport is "${home.viewport}" and does not use width=device-width`
          : 'No <meta name="viewport"> tag was found on the home page',
        sourceUrl: home.url,
      }),
    );
  }

  return {
    mobileUsability: {
      viewportConfigured: hasViewport,
      responsiveEvidence: hasViewport
        ? 'Viewport meta tag uses width=device-width'
        : 'No responsive viewport meta tag observed',
    },
    findings,
  };
}
