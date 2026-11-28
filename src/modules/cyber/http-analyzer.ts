export interface HeaderFinding {
  header: string;
  status: 'ok' | 'missing' | 'weak';
  recommendation: string;
}

export interface HttpAnalysis {
  url: string;
  reachable: boolean;
  statusCode: number | null;
  server: string | null;
  redirectsToHttps: boolean;
  hsts: boolean;
  csp: boolean;
  xContentTypeOptions: boolean;
  frameOptions: boolean | 'weak';
  referrerPolicy: boolean;
  permissionsPolicy: boolean;
  cookiesInsecure: boolean;
  findings: HeaderFinding[];
  score: number;
  notes: string[];
}

const SECURITY_HEADERS: Array<{
  header: string;
  label: string;
  recommendation: string;
}> = [
  {
    header: 'strict-transport-security',
    label: 'HSTS',
    recommendation: 'Добавьте Strict-Transport-Security: max-age=31536000; includeSubDomains',
  },
  {
    header: 'content-security-policy',
    label: 'CSP',
    recommendation: 'Добавьте Content-Security-Policy, ограничивающий источники скриптов и стилей.',
  },
  {
    header: 'x-content-type-options',
    label: 'X-Content-Type-Options',
    recommendation: 'Добавьте X-Content-Type-Options: nosniff',
  },
  {
    header: 'x-frame-options',
    label: 'X-Frame-Options',
    recommendation: 'Добавьте X-Frame-Options: DENY (или frame-ancestors в CSP).',
  },
  {
    header: 'referrer-policy',
    label: 'Referrer-Policy',
    recommendation: 'Добавьте Referrer-Policy: strict-origin-when-cross-origin',
  },
  {
    header: 'permissions-policy',
    label: 'Permissions-Policy',
    recommendation: 'Ограничьте browser-features через Permissions-Policy.',
  },
];

export async function analyzeHttpHeaders(url: string): Promise<HttpAnalysis> {
  const normalized = /^https?:\/\//i.test(url) ? url : `https://${url}`;
  const analysis: HttpAnalysis = {
    url: normalized,
    reachable: false,
    statusCode: null,
    server: null,
    redirectsToHttps: false,
    hsts: false,
    csp: false,
    xContentTypeOptions: false,
    frameOptions: false,
    referrerPolicy: false,
    permissionsPolicy: false,
    cookiesInsecure: false,
    findings: [],
    score: 0,
    notes: [],
  };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(normalized, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'user-agent': 'NEXUS-AI-SecurityScanner/0.1' },
    });
    analysis.reachable = true;
    analysis.statusCode = response.status;
    analysis.server = response.headers.get('server');

    const finalUrl = response.url;
    analysis.redirectsToHttps =
      finalUrl.startsWith('https://') && !normalized.startsWith('https://');

    const headers = response.headers;
    analysis.hsts = headers.has('strict-transport-security');
    analysis.csp = headers.has('content-security-policy');
    analysis.xContentTypeOptions = headers.has('x-content-type-options');
    const frame = headers.get('x-frame-options');
    analysis.frameOptions =
      frame === null
        ? false
        : frame.toUpperCase().includes('DENY') || frame.toUpperCase().includes('SAMEORIGIN')
          ? true
          : 'weak';
    analysis.referrerPolicy = headers.has('referrer-policy');
    analysis.permissionsPolicy = headers.has('permissions-policy');

    const setCookies = headers.getSetCookie?.() ?? [];
    analysis.cookiesInsecure = setCookies.some(
      (cookie) =>
        cookie.toLowerCase().includes('httponly') === false ||
        cookie.toLowerCase().includes('secure') === false,
    );
  } catch {
    analysis.notes.push('Сайт недоступен из этого окружения (таймаут/DNS/сеть).');
    return analysis;
  } finally {
    clearTimeout(timeout);
  }

  evaluateFindings(analysis);
  return analysis;
}

function evaluateFindings(analysis: HttpAnalysis): void {
  for (const spec of SECURITY_HEADERS) {
    const present = isHeaderPresent(analysis, spec.header);
    analysis.findings.push({
      header: spec.label,
      status: present ? 'ok' : 'missing',
      recommendation: present ? '' : spec.recommendation,
    });
  }

  if (analysis.server) {
    const versionMatch = /\d+\.\d+/.exec(analysis.server);
    if (versionMatch) {
      analysis.findings.push({
        header: 'Server',
        status: 'weak',
        recommendation: 'Сервер отдаёт версию в заголовке Server — скройте её.',
      });
    }
  }

  if (analysis.cookiesInsecure) {
    analysis.findings.push({
      header: 'Set-Cookie',
      status: 'weak',
      recommendation: 'Добавьте флаги Secure; HttpOnly и SameSite к cookie.',
    });
  }
  if (analysis.statusCode === 200 && analysis.url.startsWith('http://')) {
    analysis.findings.push({
      header: 'HTTPS',
      status: 'weak',
      recommendation: 'Сайт доступен по HTTP — включите редирект на HTTPS.',
    });
  }

  const okCount = analysis.findings.filter((f) => f.status === 'ok').length;
  analysis.score = Math.round((okCount / Math.max(1, analysis.findings.length)) * 100);
}

function isHeaderPresent(analysis: HttpAnalysis, header: string): boolean {
  switch (header) {
    case 'strict-transport-security':
      return analysis.hsts;
    case 'content-security-policy':
      return analysis.csp;
    case 'x-content-type-options':
      return analysis.xContentTypeOptions;
    case 'x-frame-options':
      return analysis.frameOptions !== false;
    case 'referrer-policy':
      return analysis.referrerPolicy;
    case 'permissions-policy':
      return analysis.permissionsPolicy;
    default:
      return false;
  }
}
