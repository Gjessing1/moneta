import { Capacitor, registerPlugin, SystemBars, SystemBarsStyle } from '@capacitor/core';
import type { UpdaterShell } from './app-updater';

interface NativeFile {
  url: string;
  name: string;
  type: string;
}

export interface NativeCaptureBatch {
  id: string;
  source: 'camera' | 'share';
  files: { name: string; type: string }[];
  errors: string[];
}

interface MonetaNative extends UpdaterShell {
  getInfo(): Promise<{ versionCode: number; versionName: string }>;
  pendingCapture(): Promise<{ batch?: NativeCaptureBatch }>;
  acknowledgeCapture(options: { id: string }): Promise<void>;
  shareFiles(options: { files: NativeFile[] }): Promise<void>;
  openMaily(options: { url: string }): Promise<void>;
  setSystemBarsColor(options: { color: string }): Promise<void>;
}

const native = registerPlugin<MonetaNative>('MonetaNative');

interface PluginHeader {
  name: string;
  methods: { name: string }[];
}

// The registered plugin is a proxy that answers every method name, so only the headers the APK
// injects tell whether it really has a method.
export function hasNativeMethod(method: string): boolean {
  const { PluginHeaders } = Capacitor as { PluginHeaders?: PluginHeader[] };
  const header = PluginHeaders?.find((candidate) => candidate.name === 'MonetaNative');
  return header !== undefined && header.methods.some((candidate) => candidate.name === method);
}

/** The shell's in-app installer, or null in a browser and on APKs that predate it. */
export function nativeInstaller(): MonetaNative | null {
  return hasNativeMethod('getInfo') && hasNativeMethod('installUpdate') ? native : null;
}

export function installedAppInfo(): Promise<{ versionCode: number; versionName: string }> | null {
  return hasNativeMethod('getInfo') ? native.getInfo() : null;
}

export async function pendingNativeCapture(): Promise<NativeCaptureBatch | null> {
  return (await native.pendingCapture()).batch ?? null;
}

export async function acknowledgeNativeCapture(id: string): Promise<void> {
  await native.acknowledgeCapture({ id });
}

export function isAndroidShell(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function shareNativeFiles(files: NativeFile[]): Promise<void> {
  await native.shareFiles({ files });
}

export async function openMailyApp(url: string): Promise<void> {
  await native.openMaily({ url });
}

// Where the WebView can't draw under the system bars (WebView before 140, or a
// page without viewport-fit=cover such as the SSO login), Capacitor insets it
// and the strips around it show the native window. Paint them like the page.
// SystemBars resets that background on every style change, so the colour goes
// second.
export async function paintNativeSystemBars(dark: boolean, color: string): Promise<void> {
  // Capacitor names the bar background, so a dark style gives light icons.
  await SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light });
  await native.setSystemBarsColor({ color });
}
