import { describe, expect, it } from 'vitest';
import { parseCookies } from '../../../src/shared/http/cookies.js';

describe('parseCookies', () => {
  it('parses name=value pairs and trims whitespace', () => {
    expect(parseCookies('a=1; es_refresh=abc-DEF_123 ;  b = two')).toEqual({
      a: '1',
      es_refresh: 'abc-DEF_123',
      b: 'two',
    });
  });

  it('decodes URI components and strips quotes', () => {
    expect(parseCookies('x=hello%20world; y="quoted"')).toEqual({ x: 'hello world', y: 'quoted' });
  });

  it('keeps the first occurrence of a duplicated name', () => {
    expect(parseCookies('t=first; t=second')).toEqual({ t: 'first' });
  });

  it('tolerates empty, missing and malformed input', () => {
    expect(parseCookies(undefined)).toEqual({});
    expect(parseCookies('')).toEqual({});
    expect(parseCookies('novalue; =x; bad=%E0%A4%A')).toEqual({ bad: '%E0%A4%A' });
  });
});
