# A button that waits says so (#153): implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** every button that keeps a diver waiting shows the ring before its word, from one shared button.

**Architecture:** `ActLabel` (the ring and the word) becomes a file of its own and the one place that draws the pair. `ActionButton` is the admin area's button moved out and used by every full-width button; `OutlinePill` and the picker's pills use `ActLabel` inside their own shape. A source test keeps `styles.action` in `ActionButton`.

**Tech stack:** Expo SDK 58, React Native, TypeScript, Jest + @testing-library/react-native 14.

**Spec:** `docs/superpowers/specs/2026-12-13-pending-buttons-design.md`

**Execution:** native, in this session (the owner approved the design and told the session to plan and build, 2026-12-13), then one fresh reviewer on the whole branch.

## Global constraints

- Ink only, never a colour literal; new values are styles in `src/theme/styles.ts`.
- The ring is 18; 10 before a button's word, 8 before a pill's. It shows at once.
- A control that waits for another act dims to 0.35 (a button) or 0.4 (a pill) and takes no press.
- No ring on a write that only goes to the phone: *Send report*, *Save dive*, certification, gear, profile.
- English and Czech texts stay in step; no new words.
- A comment that this makes false is corrected in the same task.
- Green before each commit: the task's own suites. Green before the PR: `npm run typecheck && npm run lint && npm test -- --ci`.

## Review focus

1. A long word at a large text size beside the ring: it wraps inside the button or pill, it does not run out of it. (Task 1)
2. The act fails or is cancelled: the ring goes, the control can be pressed again, and the reason is said where it is today. (Tasks 3, 4)
3. *Map* pressed again while the phone is still looking: it closes as today, so its pill is not shut by the ring, and the ring is in the inverted pill's own ink. (Task 4)
4. *Save anyway* pressed: the word under the ring is still *Save anyway*, not *Save site*. (Task 3)
5. A second import started after a failed one: the old reason is gone while the ring turns. (Task 3)

---

### Task 1: the shared button and the pill

**Files:** create `src/components/ActLabel.tsx`, `src/components/ActLabel.test.tsx`; move `src/components/admin/AdminButton.tsx` → `src/components/ActionButton.tsx` and its test beside it; modify `src/components/AccountParts.tsx` (loses `ActLabel`), `src/components/OutlinePill.tsx` + test, `src/theme/styles.ts`, every importer of `AdminButton` and `ActLabel`.

**Produces:**

```ts
// ActLabel.tsx
export function ActLabel(p: { styles: Styles; running: boolean; onAction?: boolean; inPill?: boolean; labelStyle: StyleProp<TextStyle>; label: string }): JSX.Element
// ActionButton.tsx
export interface ActionButtonProps {
  kind: 'primary' | 'secondary' | 'text';
  label: string;
  onPress(): void;
  running: boolean;          // required: does this button's own act keep the diver waiting?
  busy?: boolean;            // another act of the screen is on its way: shut, 0.35
  unavailable?: boolean;     // not possible yet: shut, 0.35
  disabled?: boolean;        // shut, drawn as it is
  accessibilityLabel?: string;
  onLayout?: (event: LayoutChangeEvent) => void;
}
// OutlinePill gains
running?: boolean;
```

Styles: `actLabelRow` (row, centred, gap 10, `flexShrink: 1`; today's `busyLabelRow`), `actLabelRowInPill` (the same, gap 8), `actLabelWord` (`flexShrink: 1`). `adminButtonWaiting` and `controlWaiting` become one `controlWaiting` (0.35, the 48 floor), and `newPlaceSaveUnavailable` and `mapPickCardWaiting` go with Task 2.

- [ ] Tests first. `ActLabel`: at rest one `Text` and no ring; running, the ring then the word, the word's style has `flexShrink: 1`, gap 10, in a pill 8. `ActionButton`: the four cases of the admin test, plus `unavailable` (shut, 0.35, not *busy*), `disabled` (shut, no 0.35), running wins over `busy`. `OutlinePill`: running shows the ring inside the pill at full ink, refuses the press, says `{ disabled: true, busy: true }`; disabled without running stays at 0.4 and `busy: false`.
- [ ] See them fail, implement, see them pass with the admin and account suites.
- [ ] Commit: `One shared button and one ring before its word (#153)`.

### Task 2: every full-width button is the shared one

**Files:** `EmptyState`, `MailLinkPage`, `MapPickCard`, `NewPasswordForm` (components); `AccountScreen`, `AddProfileScreen`, `AdminScreen`, `CertificationScreen`, `DiveFormScreen`, `DiveSiteScreen`, `GearItemScreen`, `ReportScreen`, `NewPlaceScreen` (screens); `src/theme/pressableParity.test.ts`; `src/theme/styles.ts`.

**Consumes:** `ActionButton` from Task 1.

| Place | Props beyond `label` and `onPress` |
|---|---|
| `EmptyState`, `MailLinkPage`, `DiveSiteScreen` *Use this site*, `AdminScreen` gate | `running={false}` (`EmptyState` also `onLayout`) |
| `MapPickCard` | `running={false} unavailable={disabled}` |
| `NewPasswordForm` | `running={busy}` |
| `AccountScreen` act | `running={running === 'action'} busy={busy}` |
| `AccountScreen` switch | `kind="secondary" running={false} busy={busy}` |
| `AccountScreen` back to sign in | `kind="secondary" running={false}` |
| `AddProfileScreen`, `CertificationScreen`, `DiveFormScreen`, `GearItemScreen` | `running={false} disabled={saving}` |
| `ReportScreen` | `running={false} unavailable={why !== null} disabled={shut}` |
| `NewPlaceScreen` | Task 3 |

- [ ] Source test first, in `pressableParity.test.ts`: *draws every primary button through ActionButton*. The files whose code names `styles.action` are exactly `src/components/ActionButton.tsx` and `src/components/AppRail.tsx` (its word and its plus are animated). See it list the thirteen.
- [ ] `ReportScreen` and `DiveFormScreen`: a test that an open write shows no ring.
- [ ] Swap them, run each screen's suite, commit: `Every full-width button is the shared one (#153)`.

### Task 3: Settings and New place wait with the ring

**Files:** `src/screens/SettingsScreen.tsx`, `src/screens/NewPlaceScreen.tsx`, their tests, `src/i18n/en.ts`, `src/i18n/cs.ts`, `src/theme/styles.ts`.

- [ ] Settings tests: for each of *Export as CSV*, *Export as JSON*, *Import dives*, *Start over*, *Delete account* with its answer held: exactly one ring, inside that pill; that pill `{ disabled: true, busy: true }` without `outlinePillDisabled`; every other act pill with it. After the answer, and after a rejection: no ring. A cancelled import: no ring and nothing said. A second import after a failure: the old sentence is gone while it runs.
- [ ] Settings: `running={exporting === kind}`, `running={importing}`, `running={destructiveAct === …}`; the words after the pills go; `setImportMessage(null)` at the start of an import. Remove `settings.exportBusy`, `settings.importing`, `settings.destructiveBusy`, `settingsExportBusy`, `settingsDestructiveBusy`.
- [ ] New place tests: the ring in *Save site* while the server is asked, gone when it answers with a match; *Save anyway* keeps its word; *Save changes* and *Send suggestion* the same; Save dims (0.35) and has no ring while the phone finds the position; *Use current position* holds the ring in place of its arrow, says *busy*, keeps *Locating…*, and *Choose on map* does not say *busy*.
- [ ] New place: `saveLabel` loses its first case; `<ActionButton kind="primary" running={saving} busy={locating} unavailable={unavailable} …/>`. `PositionRow` takes `running` beside `busy`: the ring in a box of the glyph's width (`newPlaceGlyphBox`, 20). Remove `newPlace.saving`, `newPlaceSaveUnavailable`.
- [ ] Commit: `Settings and New place wait with the ring (#153)`.

### Task 4: *Near me* and *Map*

**Files:** `src/screens/PlacePickerScreen.tsx` + test.

- [ ] Tests: *Near me* keeps its word and holds the ring while the phone answers, and loses it on a fix and on a refusal (the sentence stays where it is); *Map* the same, its ring in the inverted pill's ink (`onAction`), and a second press still closes it.
- [ ] `<ActLabel styles running={busy} inPill labelStyle=… label={t('picker.nearMe')} />` and the same for *Map* with `onAction={mapOn}`. `picker.locating` stays for the placing page's hint.
- [ ] Commit: `Near me and Map keep their word and gain the ring (#153)`.

### Task 5: the records

- [ ] DESIGN.md §0.6: *Waiting and acting are one pattern* says the pattern is the whole app's, names `ActionButton`, the pill and the position rows; the picker's *Near me* line and the *Position* line say the ring. §10: one entry with the three picks, no delay and why, *Send report* left out, one button and the source test, and Save dimming while the position is found.
- [ ] `grep` for what the branch made false: `AdminButton`, `busyLabelRow`, *Preparing…*, *Saving…*, *Deleting…*, *Importing…*.
- [ ] Commit: `DESIGN.md: the waiting look is the whole app's (#153)`.

### Task 6: seen on the simulator

- [ ] Own Metro (8094) and own simulator, invented data. Dark and light, English and Czech: Settings export (held by the share sheet), import, New place saving (a slow answer), *Use current position*, *Near me*. Then the largest accessibility text size for Settings in Czech and New place's Save, and *Reduce motion* on.
- [ ] CI's three checks, then a fresh reviewer on the whole branch.
