import { useEffect, useState } from 'react';
import type { Charge, ReceiptLink } from '@moneta/core/receipt-links';
import { describeError, fetchReceiptLinks, removeReceiptLink, saveReceiptLink } from '../api';

export function useReceiptLinks(query: string) {
  const [links, setLinks] = useState<ReceiptLink[]>([]);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(
    function load() {
      let active = true;
      fetchReceiptLinks(query).then(
        function loaded(result) {
          if (!active) return;
          setLinks(result);
          setReady(true);
          setSaving(false);
        },
        function failed(reason) {
          if (!active) return;
          setError(describeError(reason));
          setSaving(false);
        },
      );
      return () => {
        active = false;
      };
    },
    [query, revision],
  );

  function reload() {
    setError('');
    setRevision((value) => value + 1);
  }

  async function update(documentId: string, charge: Charge, action: 'link' | 'unlink') {
    setSaving(true);
    setError('');
    try {
      if (action === 'link') {
        await saveReceiptLink(documentId, charge);
      } else {
        await removeReceiptLink(documentId, charge);
      }
      reload();
    } catch (reason) {
      setError(describeError(reason));
      setSaving(false);
    }
  }

  return { links, error, ready, saving, update, reload };
}
