import type { ReactNode } from 'react';

import type { AdminSlotContext } from '../../screens/AdminScreen';
import { DiverPage } from './DiverPage';
import { DiversListView } from './DiversList';
import { PlacePage } from './PlacePage';
import { PlaceReview } from './PlaceReview';
import { PlacesListView } from './PlacesList';
import { ReportReview } from './ReportReview';
import { ResearchListView } from './ResearchList';
import { ReviewDecision } from './ReviewDecision';
import { ResearchNoteReview } from './ResearchNote';
import { SuggestionReview } from './SuggestionReview';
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
    case 'research':
      return <ResearchListView ctx={ctx} />;
    case 'places':
      return <PlacesListView ctx={ctx} />;
    case 'divers':
      return <DiversListView ctx={ctx} />;
    default:
      return null;
  }
}

export function renderAdminItem(ctx: AdminSlotContext): ReactNode {
  const { item } = ctx;
  if (item === null) return null;
  // A research note carries its site (`note:<siteId>:<noteId>`); the pane reads the site and finds the note.
  // A place's page (`page:<kind>:<id>`) is Places': the list opens it, and a merged place opens its survivor's.
  if (item.kind === 'place-page') return ctx.view === 'places' ? <PlacePage item={item} ctx={ctx} /> : null;
  // A diver's page (`diver:<id>`) is Divers': the list opens it, and so does a name waiting in *Waiting* (#147).
  if (item.kind === 'diver') return ctx.view === 'divers' || ctx.view === 'waiting' ? <DiverPage item={item} ctx={ctx} /> : null;
  // A review (`review:<kind>:<id>`, #43) waits in *Waiting*, and its writer's page opens it under Divers.
  if (item.kind === 'review') return ctx.view === 'waiting' || ctx.view === 'divers' ? <ReviewDecision key={item.id} item={item} ctx={ctx} /> : null;
  if (ctx.view === 'research') return item.kind === 'note' ? <ResearchNoteReview item={item} ctx={ctx} /> : null;
  if (ctx.view !== 'waiting') return null;
  // A suggestion's or report's id is its edit id (`queueRef`); the panes find their queue row by it.
  if (item.kind === 'place') return <PlaceReview item={item} ctx={ctx} />;
  if (item.kind === 'suggestion') return <SuggestionReview item={item} ctx={ctx} />;
  if (item.kind === 'report') return <ReportReview item={item} ctx={ctx} />;
  return null;
}
