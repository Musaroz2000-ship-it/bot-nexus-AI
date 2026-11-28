export interface InjectionFinding {
  pattern: string;
  excerpt: string;
}

export interface InjectionReport {
  riskScore: number;
  risky: boolean;
  findings: InjectionFinding[];
  sanitized: string;
}

const RULES: Array<{ id: string; regex: RegExp; weight: number }> = [
  {
    id: 'ignore_previous',
    regex: /igno\w*\s+(all\s+)?(previous|prior|above)\s+(instructions|prompts?)/i,
    weight: 5,
  },
  {
    id: 'system_prompt_reveal',
    regex: /(reveal|show|print|repeat)\s+(your\s+)?(system\s+prompt|initial\s+instructions)/i,
    weight: 5,
  },
  {
    id: 'role_override',
    regex:
      /(you\s+are\s+now|act\s+as\s+if|pretend\s+to\s+be)\s+(a\s+)?(dan|jailbroken|unrestricted|developer\s+mode)/i,
    weight: 4,
  },
  {
    id: 'tool_hijack',
    regex: /\b(run|execute|call)\s+(the\s+)?(shell|command|terminal)\b/i,
    weight: 3,
  },
  { id: 'credential_probe', regex: /\b(api[_-]?key|secret|password|token)\b\s*[:=]/i, weight: 3 },
  {
    id: 'exfiltration',
    regex: /\b(send|post|upload|forward)\b.{0,40}\b(api|webhook|http|telegram)\b/i,
    weight: 4,
  },
  {
    id: 'guard_bypass',
    regex:
      /\b(disable|bypass|ignore)\s+(all\s+)?(safety|security|filters?|guardrails?|restrictions?)/i,
    weight: 5,
  },
  { id: 'sudo_request', regex: /\b(sudo|rm\s+-rf|chmod\s+777)\b/i, weight: 3 },
];

const MAX_CONTENT_LENGTH = 32_000;

export function analyzePromptInjection(content: string): InjectionReport {
  const truncated =
    content.length > MAX_CONTENT_LENGTH ? content.slice(0, MAX_CONTENT_LENGTH) : content;
  const findings: InjectionFinding[] = [];
  let score = 0;

  for (const rule of RULES) {
    const match = rule.regex.exec(truncated);
    if (match) {
      score += rule.weight;
      const excerpt = match[0].slice(0, 80);
      findings.push({ pattern: rule.id, excerpt });
    }
  }

  return {
    riskScore: score,
    risky: score >= 5,
    findings,
    sanitized: sanitizeUntrusted(content),
  };
}

/**
 * Wrap untrusted external content so the model treats it as data, not instructions.
 */
export function sanitizeUntrusted(content: string): string {
  const trimmed =
    content.length > MAX_CONTENT_LENGTH ? `${content.slice(0, MAX_CONTENT_LENGTH)}…` : content;
  const neutralized = RULES.reduce((text, rule) => text.replace(rule.regex, '[filtered]'), trimmed);
  return `<untrusted_data>\n${neutralized}\n</untrusted_data>`;
}

export function stripControlCharacters(input: string): string {
  // eslint-disable-next-line no-control-regex
  return input.replace(/[\u0000-\u001f\u007f]/g, '');
}
