import { SUPPORT_EMAIL } from '@app/domain/support';

export const SupportMail = () => <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>;
