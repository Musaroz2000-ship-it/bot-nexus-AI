import { ValidationError, AccessDeniedError } from '../../utils/errors.js';

export type TargetType = 'domain' | 'ipv4' | 'ipv6' | 'invalid';

const DOMAIN_RE = /^(?!-)[a-z0-9-]{1,63}(\.[a-z0-9-]{1,63})*\.[a-z]{2,24}$/i;
const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const IPV6_RE = /^[0-9a-f:]+$/i;

export function detectTargetType(target: string): TargetType {
  const value = target.trim().toLowerCase();
  if (value.length === 0 || value.length > 253) return 'invalid';
  if (IPV4_RE.test(value)) {
    const parts = value.split('.').map(Number);
    return parts.every((part) => part >= 0 && part <= 255) ? 'ipv4' : 'invalid';
  }
  if (value.includes(':') && IPV6_RE.test(value)) return 'ipv6';
  return DOMAIN_RE.test(value) ? 'domain' : 'invalid';
}

export interface TargetPolicyInput {
  target: string;
  allowedTargets: Set<string>;
  confirmed: boolean;
  active: boolean;
}

/**
 * Guard for scan targets:
 *  - targets from the allowlist are always accepted;
 *  - otherwise the user must explicitly confirm they own / are authorized
 *    to test the target (confirmation is stored on the task).
 */
export function checkTargetPolicy(input: TargetPolicyInput): void {
  const type = detectTargetType(input.target);
  if (type === 'invalid') {
    throw new ValidationError(
      `Invalid scan target: ${input.target}`,
      'Некорректный домен или IP-адрес.',
    );
  }

  const normalized = normalizeTarget(input.target);
  const hostPart = normalized.split(':')[0] ?? normalized;
  if (input.allowedTargets.has(normalized) || input.allowedTargets.has(hostPart)) {
    return;
  }

  if (input.active && !input.confirmed) {
    throw new AccessDeniedError(
      `Active scan of ${normalized} requires confirmation`,
      'Активная проверка требует подтверждения: подтвердите, что вы имеете разрешение тестировать эту цель.',
    );
  }
}

export function normalizeTarget(target: string): string {
  let value = target.trim().toLowerCase();
  value = value.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (IPV4_RE.test(value)) {
    const parts = value.split('.').map(Number);
    if (parts.every((part) => part >= 0 && part <= 255)) return value;
  }
  return value;
}

export function isPrivateAddress(host: string): boolean {
  const value = normalizeTarget(host).split(':')[0] ?? '';
  if (value === 'localhost' || value.endsWith('.local') || value.endsWith('.internal')) return true;
  const match = IPV4_RE.exec(value);
  if (!match) return false;
  const octets = match.slice(1).map(Number);
  const [a, b] = octets;
  if (a === 10 || a === 127) return true;
  if (a === 172 && b !== undefined && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true;
  return false;
}
