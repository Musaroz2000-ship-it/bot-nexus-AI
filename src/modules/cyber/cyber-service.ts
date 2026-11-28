import type { NexusCore } from '../../core/nexus-core.js';
import { analyzeDns } from './dns-analyzer.js';
import { analyzeTls } from './tls-analyzer.js';
import { analyzeHttpHeaders } from './http-analyzer.js';
import { analyzePromptInjection } from '../../security/prompt-injection.js';
import { ValidationError } from '../../utils/errors.js';

export interface CyberScanOptions {
  target: string;
  confirmed: boolean;
  active?: boolean;
  includeDns?: boolean;
  includeTls?: boolean;
  includeHttp?: boolean;
}

export interface CyberReport {
  target: string;
  sections: Array<{ title: string; content: string }>;
  riskLevel: 'info' | 'low' | 'medium' | 'high';
  recommendations: string[];
}

export class CyberService {
  constructor(private readonly core: NexusCore) {}

  public async scanTarget(options: CyberScanOptions): Promise<CyberReport> {
    const injection = analyzePromptInjection(options.target);
    if (injection.risky) {
      throw new ValidationError('Target rejected by security filter');
    }

    const sections: CyberReport['sections'] = [];
    const recommendations: string[] = [];
    let riskLevel: CyberReport['riskLevel'] = 'info';

    if (options.includeDns !== false) {
      const dns = await analyzeDns(options.target);
      sections.push({
        title: 'DNS',
        content: formatDns(dns),
      });
      recommendations.push(...dns.notes);
    }

    if (options.includeTls !== false) {
      const tls = await analyzeTls(options.target);
      sections.push({
        title: 'TLS/SSL',
        content: formatTls(tls),
      });
      if (tls.issues.length > 0) {
        recommendations.push(...tls.issues.map((issue) => `TLS: ${issue}`));
        if (riskLevel === 'info') riskLevel = 'medium';
      }
    }

    if (options.includeHttp === true && options.active) {
      const http = await analyzeHttpHeaders(options.target);
      sections.push({
        title: 'HTTP-заголовки',
        content: formatHttp(http),
      });
      const missing = http.findings.filter((f) => f.status === 'missing');
      if (missing.length > 0) {
        recommendations.push(...missing.map((f) => `${f.header}: ${f.recommendation}`));
        if (missing.length >= 5) {
          riskLevel = 'high';
        } else if (missing.length >= 3) {
          riskLevel = 'medium';
        }
      }
    }

    if (recommendations.length === 0) {
      recommendations.push(
        'Явных проблем не обнаружено. Регулярно обновляйте ПО и проверяйте бэкапы.',
      );
    }

    return { target: options.target, sections, riskLevel, recommendations };
  }
}

function formatDns(dns: Awaited<ReturnType<typeof analyzeDns>>): string {
  if (!dns.resolved) return 'Домен не резолвится.';
  const records = dns.records.slice(0, 12).map((r) => `  ${r.type}: ${r.value}`);
  return [`Адреса: ${dns.addresses.join(', ') || 'нет'}`, ...records].join('\n');
}

function formatTls(tls: Awaited<ReturnType<typeof analyzeTls>>): string {
  if (!tls.connected) return 'TLS не установлен.';
  const lines = [
    `Протокол: ${tls.protocol ?? '?'}, шифр: ${tls.cipher ?? '?'}`,
    `Издатель: ${tls.issuer ?? '?'}`,
    `Субъект: ${tls.subject ?? '?'}`,
    `Действителен до: ${tls.validTo ?? '?'} (${tls.daysRemaining ?? '?'} дн.)`,
  ];
  if (tls.issues.length > 0) lines.push(`Проблемы: ${tls.issues.join('; ')}`);
  return lines.join('\n');
}

function formatHttp(http: Awaited<ReturnType<typeof analyzeHttpHeaders>>): string {
  if (!http.reachable) return 'Сайт недоступен.';
  const lines = [
    `HTTP ${http.statusCode ?? '?'} · Server: ${http.server ?? 'скрыт'} · HTTPS-redirect: ${http.redirectsToHttps ? 'да' : 'нет'}`,
    `Security score: ${http.score}%`,
  ];
  for (const finding of http.findings) {
    const mark = finding.status === 'ok' ? '✓' : finding.status === 'missing' ? '✗' : '⚠';
    lines.push(
      `  ${mark} ${finding.header}${finding.status !== 'ok' ? ` — ${finding.recommendation}` : ''}`,
    );
  }
  return lines.join('\n');
}
