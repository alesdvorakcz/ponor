import { text } from '../text';
import { UnavailablePage } from './UnavailablePage';
import { UnknownPage } from './UnknownPage';

export type Other = { kind: 'none' } | { kind: 'unavailable' };

/** The page in place of one that has nothing to show. */
export const OtherPage = ({ kind }: { kind: Other['kind'] }) => (kind === 'none' ? <UnknownPage /> : <UnavailablePage />);

export const otherTitle = (kind: Other['kind'] | undefined) => [{ title: kind === 'none' ? text.unknown.title : text.unavailable.title }];
