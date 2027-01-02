import { useState } from 'react';

import type { AdminDiverDetail } from '../../cloud/admin';
import { t, useT } from '../../i18n';
import { AdminDialog } from './AdminDialog';
import { AdminLine } from './AdminLine';
import { AdminNoteField } from './AdminRows';

/** The most characters a note on a diver takes (the server's limit; `22001` past it). */
export const DIVER_NOTE_MAX = 1000;

/** The sentence a suspension's dialog says: what it does with this diver's own counts. */
function suspendText(diver: AdminDiverDetail): string {
  return [
    t('admin.divers.suspendKeep'),
    ...(diver.inReview > 0 ? [t('admin.divers.suspendReview', { count: diver.inReview })] : []),
    ...(diver.suggestionsOpen > 0 ? [t('admin.divers.suspendOpen', { count: diver.suggestionsOpen })] : []),
    t('admin.divers.suspendReports'),
    ...(diver.reviewsTotal > 0 ? [t('admin.divers.suspendReviews')] : []),
    t('admin.divers.suspendPublic'),
  ].join(' ');
}

/**
 * **What the admin is asked before a diver is suspended** (#56), from the diver's page and, since #43,
 * from a review of theirs. The same words in both places, with this diver's own counts.
 */
export function SuspendDialog({
  diver,
  who,
  line = null,
  busy,
  onSuspend,
  onCancel,
}: {
  diver: AdminDiverDetail;
  who: string;
  /** Why the last press did not go through; the dialog stays, with the note as typed. */
  line?: string | null;
  busy: boolean;
  onSuspend(note: string): void;
  onCancel(): void;
}) {
  useT();
  const [note, setNote] = useState('');
  return (
    <AdminDialog
      title={t('admin.divers.suspendTitle', { who })}
      text={suspendText(diver)}
      confirm={t('admin.divers.suspend')}
      onConfirm={() => onSuspend(note)}
      onCancel={onCancel}
      busy={busy}
    >
      {line !== null && <AdminLine text={line} />}
      <AdminNoteField label={t('admin.divers.suspendNote')} max={DIVER_NOTE_MAX} onChange={setNote} />
    </AdminDialog>
  );
}
