import { isValidElement } from 'react';

import type { AdminSlotContext } from '../../screens/AdminScreen';
import { renderAdminItem, renderAdminList } from './adminPanes';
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

const ctx = (over: Partial<AdminSlotContext>): AdminSlotContext => ({
  view: 'waiting',
  item: null,
  open: jest.fn(),
  goTo: jest.fn(),
  returned: 0,
  setCount: jest.fn(),
  version: 0,
  changed: jest.fn(),
  ...over,
});

describe('the area’s panes', () => {
  it('mounts Waiting’s list, and a place in review for an opened place', () => {
    const list = renderAdminList(ctx({}));
    expect(isValidElement(list) && list.type).toBe(WaitingListView);
    const pane = renderAdminItem(ctx({ item: { kind: 'place', placeKind: 'site', id: 'x' } }));
    expect(isValidElement(pane) && pane.type).toBe(PlaceReview);
  });
  it('mounts a suggestion and a report by their edit ids', () => {
    const suggestion = renderAdminItem(ctx({ item: { kind: 'suggestion', placeKind: 'site', id: 'x' } }));
    expect(isValidElement(suggestion) && suggestion.type).toBe(SuggestionReview);
    const report = renderAdminItem(ctx({ item: { kind: 'report', placeKind: 'center', id: 'y' } }));
    expect(isValidElement(report) && report.type).toBe(ReportReview);
  });
  it('mounts Research’s list, and a research note for an opened note', () => {
    const list = renderAdminList(ctx({ view: 'research' }));
    expect(isValidElement(list) && list.type).toBe(ResearchListView);
    const pane = renderAdminItem(ctx({ view: 'research', item: { kind: 'note', id: 'n', siteId: 's' } }));
    expect(isValidElement(pane) && pane.type).toBe(ResearchNoteReview);
    expect(renderAdminItem(ctx({ view: 'research' }))).toBeNull();
  });
  it('mounts Places’ list, and a place’s page for an opened page', () => {
    const list = renderAdminList(ctx({ view: 'places' }));
    expect(isValidElement(list) && list.type).toBe(PlacesListView);
    const pane = renderAdminItem(ctx({ view: 'places', item: { kind: 'place-page', placeKind: 'center', id: 'x' } }));
    expect(isValidElement(pane) && pane.type).toBe(PlacePage);
    expect(renderAdminItem(ctx({ view: 'waiting', item: { kind: 'place-page', placeKind: 'site', id: 'x' } }))).toBeNull();
  });
  it('mounts Divers’ list, and a diver’s page under Divers and, for a name waiting (#147), under Waiting', () => {
    const list = renderAdminList(ctx({ view: 'divers' }));
    expect(isValidElement(list) && list.type).toBe(DiversListView);
    const pane = renderAdminItem(ctx({ view: 'divers', item: { kind: 'diver', id: 'x' } }));
    expect(isValidElement(pane) && pane.type).toBe(DiverPage);
    expect(renderAdminItem(ctx({ view: 'divers' }))).toBeNull();
    const waiting = renderAdminItem(ctx({ view: 'waiting', item: { kind: 'diver', id: 'x' } }));
    expect(isValidElement(waiting) && waiting.type).toBe(DiverPage);
    expect(renderAdminItem(ctx({ view: 'places', item: { kind: 'diver', id: 'x' } }))).toBeNull();
  });
  it('mounts a review (#43) where it waits and from its writer’s page, and nowhere else', () => {
    const item = { kind: 'review', placeKind: 'site', id: 'x' } as const;
    for (const view of ['waiting', 'divers'] as const) {
      const pane = renderAdminItem(ctx({ view, item }));
      expect(isValidElement(pane) && pane.type).toBe(ReviewDecision);
    }
    expect(renderAdminItem(ctx({ view: 'places', item }))).toBeNull();
    expect(renderAdminItem(ctx({ view: 'research', item }))).toBeNull();
  });
  it('mounts nothing for an item that has no pane', () => {
    expect(renderAdminItem(ctx({}))).toBeNull();
  });
});
