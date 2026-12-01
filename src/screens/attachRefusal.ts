import { type AttachRefusal } from '../db/attachProfile';
import { unnamedSite } from '../format/display';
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
