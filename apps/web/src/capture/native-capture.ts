import { useEffect, useState } from 'react';
import {
  acknowledgeNativeCapture,
  hasNativeMethod,
  pendingNativeCapture,
  type NativeCaptureBatch,
} from '../native';
import { navigate } from '../router';

const READY_EVENT = 'moneta:capture-ready';

export function useNativeCapture(): NativeCaptureBatch | null {
  const [batch, setBatch] = useState<NativeCaptureBatch | null>(null);

  useEffect(function watchInbox() {
    if (!hasNativeMethod('pendingCapture')) return;
    let active = true;
    let request = 0;

    async function check() {
      const attempt = ++request;
      try {
        const next = await pendingNativeCapture();
        if (!active || request !== attempt) return;
        setBatch(function update(current) {
          return current?.id === next?.id ? current : next;
        });
      } catch {
        // A suspended WebView can read the inbox again when it resumes.
      }
    }

    void check();
    window.addEventListener(READY_EVENT, check);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return function stop() {
      active = false;
      window.removeEventListener(READY_EVENT, check);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);

  useEffect(
    function openCapture() {
      if (batch !== null && window.location.pathname !== '/capture') {
        navigate({ name: 'capture' });
      }
    },
    [batch],
  );

  return batch;
}

export async function readNativeCapture(
  batch: NativeCaptureBatch,
  signal: AbortSignal,
): Promise<{ files: File[]; errors: string[] }> {
  const files: File[] = [];
  const errors = [...batch.errors];
  for (const [index, file] of batch.files.entries()) {
    const response = await fetch(`/_moneta_capture/${batch.id}/${index}`, { signal });
    if (!response.ok || response.headers.get('Content-Type') !== 'application/octet-stream') {
      errors.push(`${file.name}: could not open the file from Android`);
      continue;
    }
    // A generic provider MIME type gives us no more information than a missing one.
    const type = file.type === 'application/octet-stream' ? '' : file.type;
    files.push(new File([await response.blob()], file.name, { type }));
  }
  return { files, errors };
}

export async function finishNativeCapture(id: string): Promise<void> {
  await acknowledgeNativeCapture(id);
  window.dispatchEvent(new Event(READY_EVENT));
}
