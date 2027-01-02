import { router } from 'expo-router';
import { useEffect, useRef, useState, type ReactElement } from 'react';

import { blockDiver, type Review } from '../../cloud/reviews';
import { reviewsChanged } from '../../cloud/reviewsChanged';
import { cloud } from '../../cloud/supabase';
import { useAuthSession } from '../../cloud/useAuthSession';
import { reviewSignature } from '../../format/reviewFormat';
import { t } from '../../i18n';
import { notify } from '../../platform/notify';
import { type ColorScheme } from '../../theme/tokens';
import { ActionsSheet, useActionsSheet } from '../ActionsSheet';
import { ConfirmSheet } from '../ConfirmSheet';
import { REPORT_GLYPH } from '../place/PlaceTopWord';
import { type PlatformSymbol } from '../symbolName';
import { aboutToReport } from '../../cloud/reviewReports';

/** The *Block this diver* glyph (#43). Exported for `symbolName.test.tsx`'s census. */
export const BLOCK_GLYPH: PlatformSymbol = { ios: 'xmark.circle', android: 'cancel' };

/** What a ⋯ is about: a review, which leads to its writer. */
export type ReviewSubject = Pick<Review, 'id' | 'name' | 'username'>;

/**
 * **⋯ on a review** (#43, strip 8 of board b43): *Report this review* and *Block this diver*, in the sheet every
 * ⋯ opens. One for a whole page, told which review it is about, so a list of twenty does not carry twenty
 * sheets. Blocking asks first and says that the diver is not told. Both need an account: a guest's press opens
 * the sign-in sheet, as a place's *Report* does.
 *
 * Every page with reviews reads again after a block (`reviewsChanged`). A block the server never heard of says
 * so, since a diver who believes it would go on meeting the words.
 */
export function useReviewActions({
  scheme,
  place,
  onBlocked,
}: {
  scheme: ColorScheme;
  /** The place the reviews are about, for the report's page; null on a diver's own, which only blocks. */
  place: string | null;
  onBlocked?: () => void;
}): { open: (review: ReviewSubject) => void; sheets: ReactElement } {
  const sheet = useActionsSheet();
  const { session } = useAuthSession();
  const [about, setAbout] = useState<ReviewSubject | null>(null);
  // The question outlives the sheet: it is still drawn while the sheet fades.
  const [question, setQuestion] = useState<'report' | 'block' | 'confirm'>('report');
  const [asking, setAsking] = useState(false);
  const ask = (next: typeof question) => {
    setQuestion(next);
    setAsking(true);
  };
  // By the review: a second diver can be blocked while the first is on the way.
  const blocking = useRef(new Set<string>());
  // What to do once a diver is blocked, as the page is by then, and nothing once it has gone.
  const afterBlock = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    afterBlock.current = onBlocked;
  });
  useEffect(() => () => void (afterBlock.current = undefined), []);
  const signedIn = session !== null;
  const { who, at } = reviewSignature(about ?? { name: null, username: null });

  const block = async (review: ReviewSubject) => {
    if (blocking.current.has(review.id)) return;
    blocking.current.add(review.id);
    try {
      if (!cloud.configured) throw new Error('no backend in this build');
      await blockDiver(cloud.client, review.id);
      reviewsChanged();
      afterBlock.current?.();
    } catch {
      notify({ title: t('review.act.block'), body: t('review.act.blockFailed'), okLabel: t('common.ok') });
    } finally {
      blocking.current.delete(review.id);
    }
  };

  const sheets = (
    <>
      <ActionsSheet
        scheme={scheme}
        visible={sheet.visible}
        title={who}
        meta={at ?? undefined}
        actions={[
          ...(place === null
            ? []
            : [
                {
                  key: 'report',
                  label: t('review.act.report'),
                  meta: t('review.act.reportMeta'),
                  glyph: REPORT_GLYPH,
                  onPress: () =>
                    sheet.closeThen(() => {
                      if (about === null) return;
                      if (!signedIn) return ask('report');
                      aboutToReport(about, place);
                      router.push(`/review/${about.id}/report`);
                    }),
                },
              ]),
          {
            key: 'block',
            label: t('review.act.block'),
            meta: t('review.act.blockMeta'),
            glyph: BLOCK_GLYPH,
            onPress: () => sheet.closeThen(() => ask(signedIn ? 'confirm' : 'block')),
          },
        ]}
        onClose={sheet.close}
        onDismiss={sheet.dismissed}
      />
      <ConfirmSheet
        scheme={scheme}
        visible={asking}
        line={t(question === 'confirm' ? 'review.act.blockLine' : question === 'block' ? 'review.act.blockGuest' : 'report.guestLine', { who })}
        actions={
          question === 'confirm'
            ? [{ key: 'block', label: t('review.act.block'), onAction: () => about !== null && void block(about) }]
            : [{ key: 'account', label: t('accountOffer.action'), onAction: () => router.push('/account') }]
        }
        onClose={() => setAsking(false)}
      />
    </>
  );

  return {
    open: (review) => {
      setAbout(review);
      sheet.open();
    },
    sheets,
  };
}
