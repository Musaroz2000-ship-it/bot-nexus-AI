import { loadEnv } from '../config/env.js';

export function tokenLimitPerUser(): number {
  return loadEnv().TOKEN_LIMIT_PER_USER;
}
