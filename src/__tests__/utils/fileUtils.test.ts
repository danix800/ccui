import { describe, it, expect } from 'vitest';

import { isImageFile, formatFileSize } from '@/utils/fileUtils';

describe('isImageFile', () => {
  it('returns true for common image extensions', () => {
    expect(isImageFile('photo.png')).toBe(true);
    expect(isImageFile('photo.jpg')).toBe(true);
    expect(isImageFile('photo.jpeg')).toBe(true);
    expect(isImageFile('photo.gif')).toBe(true);
    expect(isImageFile('icon.svg')).toBe(true);
    expect(isImageFile('photo.webp')).toBe(true);
    expect(isImageFile('favicon.ico')).toBe(true);
    expect(isImageFile('photo.bmp')).toBe(true);
  });

  it('returns false for non-image files', () => {
    expect(isImageFile('doc.pdf')).toBe(false);
    expect(isImageFile('script.ts')).toBe(false);
    expect(isImageFile('styles.css')).toBe(false);
    expect(isImageFile('data.json')).toBe(false);
    expect(isImageFile('readme.md')).toBe(false);
  });

  it('is case-insensitive', () => {
    expect(isImageFile('photo.PNG')).toBe(true);
    expect(isImageFile('photo.JPG')).toBe(true);
    expect(isImageFile('photo.Jpeg')).toBe(true);
  });

  it('returns false for files without extensions', () => {
    expect(isImageFile('Makefile')).toBe(false);
  });

  it('handles paths with dots in directory names', () => {
    expect(isImageFile('my.project/photo.png')).toBe(true);
    expect(isImageFile('v1.2/data.json')).toBe(false);
  });
});

describe('formatFileSize', () => {
  it('formats bytes', () => {
    expect(formatFileSize(0)).toBe('0 B');
    expect(formatFileSize(500)).toBe('500 B');
  });

  it('formats kilobytes', () => {
    expect(formatFileSize(1024)).toBe('1 KB');
    expect(formatFileSize(1536)).toBe('1.5 KB');
  });

  it('formats megabytes', () => {
    expect(formatFileSize(1048576)).toBe('1 MB');
    expect(formatFileSize(2621440)).toBe('2.5 MB');
  });

  it('formats gigabytes', () => {
    expect(formatFileSize(1073741824)).toBe('1 GB');
  });

  it('returns 0 B for falsy values', () => {
    // The function checks `if (!bytes || bytes === 0)`
    expect(formatFileSize(0)).toBe('0 B');
  });
});
