import { describe, expect, it } from 'vitest';
import { CowApiError, postMayHaveLanded } from '@/utils/cowApi';

describe('postMayHaveLanded', () => {
  it.each([
    ['a timeout', new DOMException('timed out', 'TimeoutError')],
    ['a dropped connection', new TypeError('Failed to fetch')],
    ['a 5xx', new CowApiError('HTTP503', 'Service Unavailable')],
    ['an answer that is not a uid', new CowApiError('MalformedResponse', '')],
  ])('is true after %s: the order may exist', (_, cause) => {
    expect(postMayHaveLanded(cause)).toBe(true);
  });

  it.each([
    ['a typed refusal', new CowApiError('InsufficientBalance', '')],
    ['a 4xx without a type', new CowApiError('HTTP429', 'Too Many Requests')],
  ])('is false after %s: the order book said no', (_, cause) => {
    expect(postMayHaveLanded(cause)).toBe(false);
  });
});
