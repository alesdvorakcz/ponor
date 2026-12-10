import { isValidElement } from 'react';

import type { AdminSlotContext } from '../../screens/AdminScreen';
import { renderAdminItem, renderAdminList } from './adminPanes';
import { PlaceReview } from './PlaceReview';
import { ReportReview } from './ReportReview';
import { SuggestionReview } from './SuggestionReview';
import { WaitingListView } from './WaitingList';

const ctx = (over: Partial<AdminSlotContext>): AdminSlotContext => ({
  view: 'waiting',
  item: null,
  open: jest.fn(),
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
  it('mounts nothing for a view or an item that has no pane yet', () => {
    expect(renderAdminList(ctx({ view: 'divers' }))).toBeNull();
    expect(renderAdminItem(ctx({}))).toBeNull();
    expect(renderAdminItem(ctx({ view: 'divers', item: { kind: 'diver', id: 'x' } }))).toBeNull();
  });
});
