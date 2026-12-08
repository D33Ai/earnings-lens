import { AppError } from './errors.ts';

export function requireString(value: unknown, field: string, maxLength: number, minimum = 1): string {
  if (typeof value !== 'string' || value.trim().length < minimum || value.length > maxLength) {
    throw new AppError(400, 'INVALID_INPUT', `${field} must be text between ${minimum} and ${maxLength} characters.`);
  }
  return value;
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`).join(',')}}`;
  }
  throw new AppError(400, 'INVALID_CANONICAL_DATA', 'Research records must contain finite JSON data.');
}

