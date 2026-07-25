import { describe, expect, it } from 'vitest';
import { isAllowedExternalUrl, isAllowedRendererNavigation } from '../src/main/navigation.js';

describe('Electron navigation policy', () => {
  it('allows only HTTP(S) URLs to leave the app', () => {
    expect(isAllowedExternalUrl('https://example.com/help')).toBe(true);
    expect(isAllowedExternalUrl('http://localhost:3000/docs')).toBe(true);
    expect(isAllowedExternalUrl('file:///C:/Users/example/private.txt')).toBe(false);
    expect(isAllowedExternalUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedExternalUrl('data:text/html,hello')).toBe(false);
    expect(isAllowedExternalUrl('mailto:person@example.com')).toBe(false);
    expect(isAllowedExternalUrl('not a URL')).toBe(false);
  });

  it('allows only the trusted renderer document plus hash changes', () => {
    const packaged = 'file:///C:/Program%20Files/Shiso/resources/app.asar/out/renderer/index.html';
    expect(isAllowedRendererNavigation(packaged, packaged)).toBe(true);
    expect(isAllowedRendererNavigation(`${packaged}#transactions`, packaged)).toBe(true);
    expect(isAllowedRendererNavigation('file:///C:/Users/example/private.html', packaged)).toBe(false);
    expect(isAllowedRendererNavigation('https://example.com/', packaged)).toBe(false);

    const development = 'http://localhost:5173/';
    expect(isAllowedRendererNavigation('http://localhost:5173/#settings', development)).toBe(true);
    expect(isAllowedRendererNavigation('http://localhost:5173/other', development)).toBe(false);
    expect(isAllowedRendererNavigation('http://127.0.0.1:5173/', development)).toBe(false);
    expect(isAllowedRendererNavigation('https://localhost:5173/', development)).toBe(false);
  });
});
