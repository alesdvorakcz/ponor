import { SupportMail } from '../components/SupportMail';
import { TextPage } from '../components/TextPage';
import { headOf } from '../head';
import { textPages } from '../textPages';

export const meta = () => headOf(textPages.contact.en);

export default function ContactPage() {
  return (
    <TextPage page={textPages.contact.en}>
      <p>Write to <strong><SupportMail /></strong>, in English or Czech. One person reads the mail, so an answer can take a few days.</p>
      <p>If something doesn’t work, tell us what you were doing, and on which phone or in which browser. The version is in <em>Settings › About</em>.</p>
      <h2>Before you write</h2>
      <p><strong>I forgot my password.</strong> Choose <em>Forgot password?</em> where you sign in, and we’ll send you a link to choose a new one. If it doesn’t come, look in your spam folder.</p>
      <p><strong>I want my data.</strong> <em>Settings › Account & data › Data export</em>.</p>
      <p><strong>I want to delete my account.</strong> <em>Settings › Account & data › Delete account</em>. If you can’t sign in, write to us from the account’s address and we’ll do it for you.</p>
      <p><strong>A dive site is wrong.</strong> Open it in the app and choose <em>Suggest a correction</em> under ⋯. You need an account for that. Without one, write to us and add the address of the page.</p>
      <p><strong>A page has my personal details, or it is my dive centre.</strong> Write to us with the address of the page. We’ll correct it or take it down.</p>
    </TextPage>
  );
}
