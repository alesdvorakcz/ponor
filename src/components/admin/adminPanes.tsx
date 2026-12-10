import type { ReactNode } from 'react';

import type { AdminSlotContext } from '../../screens/AdminScreen';
import { PlaceReview } from './PlaceReview';
import { WaitingListView } from './WaitingList';

/**
 * **Which list and which pane the admin area shows for its address** (#56): the one place the area's
 * views are wired to `AdminScreen`'s two slots (`src/app/admin.web.tsx` hands these over). A view or an
 * item this build has no pane for yet draws nothing. Each later pane is one more case here.
 */
export function renderAdminList(ctx: AdminSlotContext): ReactNode {
  switch (ctx.view) {
    case 'waiting':
      return <WaitingListView ctx={ctx} />;
    default:
      return null;
  }
}

export function renderAdminItem(ctx: AdminSlotContext): ReactNode {
  const { item } = ctx;
  if (ctx.view === 'waiting' && item?.kind === 'place') return <PlaceReview item={item} ctx={ctx} />;
  return null;
}
