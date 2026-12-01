import { router } from 'expo-router';

import { type AttachRefusal } from '../db/attachProfile';
import { type Dive } from '../domain/types';
import { diveSiteLabel, formatDiveDate, unnamedSite } from '../format/display';
import { t } from '../i18n';
import { notify } from '../platform/notify';

/** The live dive that already carries a file's identity, as the alert names it. */
export interface AttachHolder {
  /** Its number in the logbook, or null where the read has not numbered it. */
  number: number | null;
  /** Its date, already formatted (`formatDiveDate`). */
  date: string;
  /** What the logbook calls it (`diveSiteLabel`); null reads as *Unnamed site*. */
  site: string | null;
}

/** The logbook a screen already holds — `useDives()`'s dives and their numbers. */
export interface AttachLogbook {
  dives: readonly Dive[];
  numbers: ReadonlyMap<string, number>;
}

/**
 * **The dive holding the file, as the refusal names it**, read from the logbook the screen
 * already holds rather than fetched again: its number, its date as the logbook writes one, and
 * what the logbook calls it. Null for a dive that read has not caught up with yet, which the alert
 * still refuses and still opens (see `notifyAttachRefusal`).
 */
export function attachHolderIn(logbook: AttachLogbook, diveId: string): AttachHolder | null {
  const held = logbook.dives.find((d) => d.id === diveId);
  if (held === undefined) return null;
  return { number: logbook.numbers.get(held.id) ?? null, date: formatDiveDate(held.date), site: diveSiteLabel(held) };
}

/**
 * **A refusal, raised by a screen that holds the logbook** — the dive detail before the *Add
 * profile* page opens, and the page at its save. The holder comes from that logbook
 * (`attachHolderIn`), so neither screen words the holder its own way. *Show dive #n* pushes that
 * dive's page by default, which suits the detail: the holder goes over a dive the diver can come
 * back to. The *Add profile* page passes its own `onShowDive`, which leaves the page as it opens
 * the holder — a page left mounted underneath would later pop the holder's page instead of
 * itself, or alert from behind it (PR #104's review).
 */
export function notifyAttachRefusalIn(
  refusal: AttachRefusal,
  logbook: AttachLogbook,
  onShowDive: (id: string) => void = (heldId) => router.push(`/dive/${heldId}`),
): void {
  const holder = refusal.kind === 'heldBy' ? attachHolderIn(logbook, refusal.diveId) : null;
  notifyAttachRefusal(refusal, holder, onShowDive);
}

/**
 * **Why a dive-computer file cannot go on this dive, said once** (#25, spec §1 and §5). The dive
 * detail raises these before the *Add profile* page opens, and the page raises them again when
 * its own re-check at the save finds the same thing — one owner, so the two cannot word a refusal
 * differently. Each is an alert that writes nothing.
 *
 * - `heldBy`: the file is already on another live dive. The alert names that dive by number,
 *   date and site and offers *Show dive #n*, which hands the dive's id to `onShowDive`. A holder
 *   the caller's logbook has not read yet (`null`) still refuses, still opens the dive, and says
 *   only what to do, with *#—* for the number (the record sheet's own `Dive #—`).
 * - `otherFile`: the dive came from a different file; only that one may complete it.
 * - `gone`: the dive was deleted meanwhile.
 */
export function notifyAttachRefusal(
  refusal: AttachRefusal,
  holder: AttachHolder | null,
  onShowDive: (id: string) => void,
): void {
  const okLabel = t('common.ok');
  switch (refusal.kind) {
    case 'heldBy': {
      const number = holder?.number ?? '—';
      notify({
        title: t('addProfile.alreadyTitle', { number }),
        body:
          holder === null
            ? t('addProfile.alreadyAdvice')
            : t('addProfile.alreadyBody', { date: holder.date, site: holder.site ?? unnamedSite() }),
        okLabel,
        action: { label: t('addProfile.showDive', { number }), onPress: () => onShowDive(refusal.diveId) },
      });
      return;
    }
    case 'otherFile':
      notify({ title: t('addProfile.otherFileTitle'), body: t('addProfile.otherFileBody'), okLabel });
      return;
    case 'gone':
      notify({ title: t('addProfile.goneTitle'), body: t('addProfile.goneBody'), okLabel });
      return;
  }
}
