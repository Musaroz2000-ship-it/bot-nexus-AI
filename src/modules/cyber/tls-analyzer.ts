import tls from 'node:tls';

export interface TlsAnalysis {
  target: string;
  port: number;
  connected: boolean;
  protocol: string | null;
  cipher: string | null;
  issuer: string | null;
  subject: string | null;
  validFrom: string | null;
  validTo: string | null;
  daysRemaining: number | null;
  expired: boolean;
  selfSigned: boolean;
  weakProtocol: boolean;
  issues: string[];
}

const TLS_PORTS = [443, 8443, 993, 465];

export function tlsPortFor(target: string, port?: number): number {
  if (port) return port;
  return TLS_PORTS[0] ?? 443;
}

export async function analyzeTls(target: string, port?: number): Promise<TlsAnalysis> {
  const selectedPort = tlsPortFor(target, port);
  const analysis: TlsAnalysis = {
    target,
    port: selectedPort,
    connected: false,
    protocol: null,
    cipher: null,
    issuer: null,
    subject: null,
    validFrom: null,
    validTo: null,
    daysRemaining: null,
    expired: false,
    selfSigned: false,
    weakProtocol: false,
    issues: [],
  };

  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };

    try {
      const socket = tls.connect(
        {
          host: target,
          port: selectedPort,
          servername: target,
          timeout: 8000,
          rejectUnauthorized: false,
        },
        () => {
          analysis.connected = true;
          const cert = socket.getPeerCertificate();
          const cipherInfo = socket.getCipher();
          analysis.protocol = socket.getProtocol() ?? null;
          analysis.cipher = cipherInfo?.name ?? null;
          if (cert && typeof cert === 'object') {
            analysis.subject = toSingle(cert.subject?.CN);
            analysis.issuer = toSingle(cert.issuer?.O) ?? toSingle(cert.issuer?.CN);
            const validFrom = cert.valid_from;
            const validTo = cert.valid_to;
            analysis.validFrom = validFrom ?? null;
            analysis.validTo = validTo ?? null;
            if (validTo) {
              const expiry = new Date(validTo).getTime();
              const now = Date.now();
              analysis.daysRemaining = Number.isNaN(expiry)
                ? null
                : Math.floor((expiry - now) / 86_400_000);
              analysis.expired = analysis.daysRemaining !== null && analysis.daysRemaining < 0;
            }
            const issuerText = analysis.issuer ?? '';
            analysis.selfSigned =
              Boolean(analysis.subject) &&
              Boolean(analysis.issuer) &&
              analysis.subject === analysis.issuer;
            if (analysis.subject && issuerText.length === 0) analysis.selfSigned = true;
          }
          socket.end();
          finish();
        },
      );
      socket.on('error', () => finish());
      socket.on('timeout', () => {
        socket.destroy();
        finish();
      });
    } catch {
      finish();
    }
  });

  evaluateIssues(analysis);
  return analysis;
}

function toSingle(value: string | string[] | undefined | null): string | null {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && value.length > 0) return value[0] ?? null;
  return null;
}

function evaluateIssues(analysis: TlsAnalysis): void {
  if (!analysis.connected) {
    analysis.issues.push('TLS-соединение не установлено (порт закрыт или нет поддержки TLS).');
    return;
  }
  if (analysis.expired) analysis.issues.push('Сертификат истёк.');
  if (
    analysis.daysRemaining !== null &&
    analysis.daysRemaining >= 0 &&
    analysis.daysRemaining < 14
  ) {
    analysis.issues.push(`Сертификат истекает через ${analysis.daysRemaining} дн.`);
  }
  if (analysis.selfSigned) analysis.issues.push('Самоподписанный сертификат.');
  if (analysis.protocol && ['TLSv1', 'TLSv1.0', 'TLSv1.1'].includes(analysis.protocol)) {
    analysis.weakProtocol = true;
    analysis.issues.push(`Устаревший протокол ${analysis.protocol}.`);
  }
}
