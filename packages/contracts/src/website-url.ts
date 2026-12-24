import { z } from 'zod';

/** Allows only http(s) URLs or safe relative paths — blocks javascript:, data:, vbscript:, etc. */
export const SafeUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine(
    (val) => {
      if (val === '') return true;
      if (val.startsWith('/') && !val.startsWith('//')) return true;
      if (val.startsWith('#')) return true;
      try {
        const parsed = new URL(val);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
      } catch {
        return false;
      }
    },
    { message: 'URL must start with https://, http://, /, or #' }
  );

/** A full web address or empty. People click these, so `javascript:` and similar are refused. */
export const WebLinkSchema = z
  .string()
  .trim()
  .max(1000)
  .refine((val) => val === '' || (/^https?:\/\//i.test(val) && URL.canParse(val)), { message: 'Link must start with https:// or http://' });
