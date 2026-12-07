/**
 * Dependency-free fixed-point decimal arithmetic.
 *
 * All operations quantize to 12 fractional decimal places, using symmetric
 * round-half-away-from-zero. No binary floating-point arithmetic enters the
 * valuation engine. Public results are rounded to eight places for transport.
 */
export const DECIMAL_PLACES = 12;
const SCALE = 1_000_000_000_000n;

function roundedQuotient(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) throw new RangeError('Division by zero.');
  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  const absRemainder = remainder < 0n ? -remainder : remainder;
  const absDenominator = denominator < 0n ? -denominator : denominator;
  if (absRemainder * 2n < absDenominator) return quotient;
  return quotient + ((numerator < 0n) !== (denominator < 0n) ? -1n : 1n);
}

export class Decimal {
  readonly units: bigint;
  private constructor(units: bigint) { this.units = units; }

  static from(value: string): Decimal {
    if (typeof value !== 'string') throw new TypeError('Decimal inputs must be strings.');
    const normalized = value.trim();
    if (!/^-?(?:0|[1-9]\d{0,17})(?:\.\d{1,12})?$/.test(normalized)) {
      throw new TypeError('Use a plain decimal string with at most 18 integer and 12 fractional digits.');
    }
    const negative = normalized.startsWith('-');
    const [whole, fractional = ''] = (negative ? normalized.slice(1) : normalized).split('.');
    const units = BigInt(whole) * SCALE + BigInt(fractional.padEnd(DECIMAL_PLACES, '0'));
    return new Decimal(negative ? -units : units);
  }

  static zero(): Decimal { return new Decimal(0n); }
  static one(): Decimal { return new Decimal(SCALE); }
  add(other: Decimal): Decimal { return new Decimal(this.units + other.units); }
  sub(other: Decimal): Decimal { return new Decimal(this.units - other.units); }
  mul(other: Decimal): Decimal { return new Decimal(roundedQuotient(this.units * other.units, SCALE)); }
  div(other: Decimal): Decimal { return new Decimal(roundedQuotient(this.units * SCALE, other.units)); }
  abs(): Decimal { return new Decimal(this.units < 0n ? -this.units : this.units); }
  neg(): Decimal { return new Decimal(-this.units); }
  gt(other: Decimal): boolean { return this.units > other.units; }
  gte(other: Decimal): boolean { return this.units >= other.units; }
  lt(other: Decimal): boolean { return this.units < other.units; }
  lte(other: Decimal): boolean { return this.units <= other.units; }
  eq(other: Decimal): boolean { return this.units === other.units; }
  max(other: Decimal): Decimal { return this.gte(other) ? this : other; }
  min(other: Decimal): Decimal { return this.lte(other) ? this : other; }
  pow(exponent: number): Decimal {
    if (!Number.isInteger(exponent) || exponent < 0 || exponent > 64) {
      throw new RangeError('Exponent must be an integer between 0 and 64.');
    }
    let result = Decimal.one();
    let base: Decimal = this;
    let power = exponent;
    while (power > 0) {
      if (power % 2 === 1) result = result.mul(base);
      power = Math.floor(power / 2);
      if (power > 0) base = base.mul(base);
    }
    return result;
  }
  toString(places = DECIMAL_PLACES): string {
    if (!Number.isInteger(places) || places < 0 || places > DECIMAL_PLACES) {
      throw new RangeError('Invalid decimal precision.');
    }
    const divisor = 10n ** BigInt(DECIMAL_PLACES - places);
    const quantized = roundedQuotient(this.units, divisor);
    const negative = quantized < 0n;
    const absolute = negative ? -quantized : quantized;
    const outputScale = 10n ** BigInt(places);
    const whole = absolute / outputScale;
    const fractional = places === 0 ? '' : (absolute % outputScale).toString().padStart(places, '0').replace(/0+$/, '');
    return `${negative ? '-' : ''}${whole}${fractional ? `.${fractional}` : ''}`;
  }
}

export const decimal = (value: string): Decimal => Decimal.from(value);
