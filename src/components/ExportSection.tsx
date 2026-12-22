import { useEffect } from 'react';
import { Text, View } from 'react-native';
import { useIsFocused } from 'expo-router';

import { exportAct, runExport } from '../cloud/logbookExport';
import { exportPageInFront, exportPageOpened, exportSaid, useExportReport, useExportWaits } from '../db/exportNotice';
import { useLogbookAct } from '../db/logbookAct';
import { type ExportKind } from '../domain/dataExport';
import { type UnitSystem } from '../format/units';
import { t, type TranslationKey } from '../i18n';
import { makeStyles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { OutlinePill, PillRow } from './OutlinePill';

/**
 * **What each of §8's two files is called on its pill.** A `Record` keyed by the union, so a third file
 * added to `domain/dataExport.ts` cannot arrive here without a label, because TypeScript requires every
 * member (§4.1's "derive, or tie at compile time"). What goes in them, what the columns are called and
 * which of the two carries the diver's units all belong there.
 */
const EXPORT_LABELS: Record<ExportKind, TranslationKey> = {
  csv: 'settings.exportCsv',
  json: 'settings.exportJson',
};

/**
 * §3's **data export** on *Account & data*, in the place §3 lists it: after account & sync, and before
 * the two destructive acts (M3j). **It landed before account deletion deliberately** — an app must never
 * be able to destroy a diver's data before it can hand them a copy.
 *
 * **A section of two pills and one caption** (#5: an act is a pill, §0.6). Two because §8 names two files
 * with two different jobs and `shareTextFile` hands over one at a time; a single *Export* would have to
 * open two share sheets in a row on a phone, which reads as the first one having failed, and start two
 * downloads in a browser. One caption for the pair rather than one under each, because two captions
 * between two adjacent pills read as two sections.
 *
 * **What the export says stands in that caption, and is not this mount's** (#216, `db/exportNotice.ts`):
 * why the ring turns while an account's first download is what it waits for, and what came of it. A
 * component of its own because it is what tells that module whether the page is open and in front of the
 * diver, and so whether what an export says is said here or on the Dives list. **In front is the
 * navigator's word for it** (`useIsFocused`), since a page can stay open under another. What was left for
 * the list is said here too, all but a file that is ready: the list has the button for that one, and
 * this has the button for a part.
 */
export function ExportSection({
  scheme,
  signedIn,
  units,
}: {
  scheme: ColorScheme;
  signedIn: boolean;
  /** The diver's units, which the page reads and only the CSV is written in. */
  units: UnitSystem;
}) {
  const styles = makeStyles(scheme);
  const running = useLogbookAct();
  const waits = useExportWaits();
  const report = useExportReport()?.report ?? null;
  const focused = useIsFocused();
  useEffect(() => exportPageOpened(), []);
  useEffect(() => (focused ? exportPageInFront() : undefined), [focused]);

  const kinds = Object.keys(EXPORT_LABELS) as ExportKind[];
  const said = report === null || report.kind === 'ready' ? null : exportSaid(report, signedIn);

  return (
    <View>
      <Text style={styles.settingsSectionTitle}>{t('settings.exportSection')}</Text>
      <PillRow scheme={scheme} turning={kinds.some((file) => exportAct(file, false) === running)}>
        {/* Disabled while any act runs: `runExport` refuses a second press, and this is that refusal said
            to the screen reader as well as to the thumb. Only the pill that was pressed turns the ring
            (#153): one on both would claim the app is doing two things. */}
        {kinds.map((file) => (
          <OutlinePill
            key={file}
            label={t(EXPORT_LABELS[file])}
            onPress={() => runExport({ file, from: 'page', signedIn, units })}
            scheme={scheme}
            disabled={running !== null}
            running={exportAct(file, false) === running}
          />
        ))}
      </PillRow>
      <View style={styles.settingsCaption}>
        <Text style={styles.settingsCaptionText}>{t('settings.exportContents')}</Text>
        <Text style={styles.settingsCaptionText}>{t('settings.exportFiles')}</Text>
        {waits && <Text style={styles.settingsCaptionText}>{t('settings.exportWaiting')}</Text>}
        {said !== null && <Text style={styles.settingsCaptionText}>{said}</Text>}
      </View>
      {/* Under the sentence that says it is one, never beside the two above: a part leaves the app only
          for a diver who has just read what it is (the owner's pick 3 A). */}
      {report?.kind === 'part' && (
        <PillRow scheme={scheme} turning={running === 'exportPart'}>
          <OutlinePill
            label={t('settings.exportJustThisPart')}
            onPress={() => runExport({ file: report.file, part: true, from: 'page', signedIn, units })}
            scheme={scheme}
            disabled={running !== null}
            running={running === 'exportPart'}
          />
        </PillRow>
      )}
    </View>
  );
}
