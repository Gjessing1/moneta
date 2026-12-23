import { Capacitor } from '@capacitor/core';
import { afterEach, describe, expect, it } from 'vitest';
import { nativeInstaller } from './native';

// What the APK injects before the page loads; Capacitor keeps the same object for the page's life.
const bridge = Capacitor as { PluginHeaders?: unknown };

function injectShell(methods: string[]) {
  bridge.PluginHeaders = [{ name: 'MonetaNative', methods: methods.map((name) => ({ name })) }];
}

describe('nativeInstaller', () => {
  afterEach(() => {
    delete bridge.PluginHeaders;
  });

  it('is absent in a browser', () => {
    expect(nativeInstaller()).toBeNull();
  });

  it('is absent on an APK that predates the installer', () => {
    injectShell(['shareFiles', 'openMaily', 'setSystemBarsColor']);
    expect(nativeInstaller()).toBeNull();
  });

  it('is offered when the APK has the installer', () => {
    injectShell(['getInfo', 'installUpdate']);
    expect(nativeInstaller()).not.toBeNull();
  });
});
