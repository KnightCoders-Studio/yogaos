import { describe, expect, it } from 'vitest';
import {
  createDefaultStudioWebsiteConfig,
  PublicWebsiteInquirySchema,
  SafeHexColorSchema,
  SafeUrlSchema,
  StudioWebsiteConfigSchema,
  WEBSITE_SECTION_TYPES,
} from '@yogaos/contracts';

describe('Phase 6 Part 1 — Public Website Builder contracts & security', () => {
  it('generates a valid default studio website config with system pages and safe URLs', () => {
    const config = createDefaultStudioWebsiteConfig('Lotus Yoga Studio', 'lotus-yoga');
    const parsed = StudioWebsiteConfigSchema.parse(config);
    expect(parsed.branding.studioName).toBe('Lotus Yoga Studio');
    expect(parsed.pages.map((p) => p.slug)).toEqual(
      expect.arrayContaining(['home', 'about', 'classes', 'teachers', 'contact'])
    );
    expect(parsed.navigation.length).toBeGreaterThanOrEqual(5);
  });

  it('supports all 10 structured section types', () => {
    expect(WEBSITE_SECTION_TYPES).toEqual([
      'HERO',
      'ABOUT',
      'CLASSES',
      'TEACHERS',
      'BENEFITS',
      'GALLERY',
      'TESTIMONIALS',
      'FAQ',
      'CONTACT',
      'CTA',
    ]);
  });

  it('rejects unsafe URL schemes and malformed hex colors', () => {
    expect(SafeUrlSchema.safeParse('javascript:alert(1)').success).toBe(false);
    expect(SafeUrlSchema.safeParse('data:text/html,<script>x</script>').success).toBe(false);
    expect(SafeUrlSchema.safeParse('//evil.example.com').success).toBe(false);
    expect(SafeUrlSchema.safeParse('https://example.com/logo.png').success).toBe(true);
    expect(SafeUrlSchema.safeParse('/site/lotus/classes').success).toBe(true);
    expect(SafeUrlSchema.safeParse('').success).toBe(true);

    expect(SafeHexColorSchema.safeParse('#047857').success).toBe(true);
    expect(SafeHexColorSchema.safeParse('red; background:url(x)').success).toBe(false);
  });

  it('validates public website inquiry payloads', () => {
    const ok = PublicWebsiteInquirySchema.safeParse({
      fullName: 'Aarav Sharma',
      phone: '+91 9876543210',
      email: 'aarav@example.com',
      interestedProgram: 'Morning Hatha',
      notes: 'Looking for beginner evening slot',
    });
    expect(ok.success).toBe(true);

    const bad = PublicWebsiteInquirySchema.safeParse({
      fullName: 'A',
      phone: '123',
      email: 'not-an-email',
    });
    expect(bad.success).toBe(false);
  });
});
