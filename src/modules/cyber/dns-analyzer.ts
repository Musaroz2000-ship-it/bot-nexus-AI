import { promises as dns } from 'node:dns';
import { isIP } from 'node:net';

export interface DnsRecordSummary {
  type: string;
  value: string;
}

export interface DnsAnalysis {
  target: string;
  resolved: boolean;
  addresses: string[];
  records: DnsRecordSummary[];
  mxPresent: boolean;
  spfPresent: boolean;
  dmarcPresent: boolean;
  emailSpoofingRisk: boolean;
  notes: string[];
}

const DNS_TIMEOUT_MS = 8000;

function withTimeout<T>(promise: Promise<T>, fallback: T): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), DNS_TIMEOUT_MS)),
  ]);
}

export async function analyzeDns(target: string): Promise<DnsAnalysis> {
  const analysis: DnsAnalysis = {
    target,
    resolved: false,
    addresses: [],
    records: [],
    mxPresent: false,
    spfPresent: false,
    dmarcPresent: false,
    emailSpoofingRisk: false,
    notes: [],
  };

  if (isIP(target) !== 0) {
    analysis.resolved = true;
    analysis.addresses = [target];
    return analysis;
  }

  const [a, aaaa, mx, txt, ns] = await Promise.all([
    withTimeout(
      dns.resolve4(target).catch(() => [] as string[]),
      [] as string[],
    ),
    withTimeout(
      dns.resolve6(target).catch(() => [] as string[]),
      [] as string[],
    ),
    withTimeout(
      dns.resolveMx(target).catch(() => [] as Array<{ exchange: string; priority: number }>),
      [],
    ),
    withTimeout(
      dns.resolveTxt(target).catch(() => [] as string[][]),
      [] as string[][],
    ),
    withTimeout(
      dns.resolveNs(target).catch(() => [] as string[]),
      [] as string[],
    ),
  ]);

  analysis.addresses = [...a, ...aaaa];
  analysis.resolved = analysis.addresses.length > 0;

  for (const address of a) analysis.records.push({ type: 'A', value: address });
  for (const address of aaaa) analysis.records.push({ type: 'AAAA', value: address });
  for (const record of mx)
    analysis.records.push({ type: 'MX', value: `${record.priority} ${record.exchange}` });
  for (const group of txt) analysis.records.push({ type: 'TXT', value: group.join('') });
  for (const server of ns) analysis.records.push({ type: 'NS', value: server });

  analysis.mxPresent = mx.length > 0;
  const flatTxt = txt.map((group) => group.join(''));
  analysis.spfPresent = flatTxt.some((text) => text.toLowerCase().startsWith('v=spf1'));
  analysis.dmarcPresent = flatTxt.some((text) => text.toLowerCase().includes('v=dmarc1'));

  if (!analysis.resolved) analysis.notes.push('Домен не резолвится — проверьте, существует ли он.');
  if (analysis.mxPresent && !analysis.spfPresent) {
    analysis.emailSpoofingRisk = true;
    analysis.notes.push('Есть MX, но нет SPF: возможна подделка отправителя email.');
  }
  if (analysis.spfPresent && !analysis.dmarcPresent) {
    analysis.emailSpoofingRisk = true;
    analysis.notes.push('SPF есть, но нет DMARC: политики защиты от spoofing неполные.');
  }

  return analysis;
}
