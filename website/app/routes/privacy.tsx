import { SupportMail } from '../components/SupportMail';
import { TextPage } from '../components/TextPage';
import { headOf } from '../head';
import { textPages } from '../textPages';

export const meta = () => headOf(textPages.privacy.en);

export default function PrivacyPage() {
  return (
    <TextPage page={textPages.privacy.en}>
      <p className="words-quiet">Last changed on 2 January 2027.</p>
      <p><strong>In short</strong></p>
      <ul>
        <li>Without an account, your logbook stays on your device.</li>
        <li>With an account, a copy is kept on a server in the European Union, so that it is backed up and reaches your other devices. Other divers can’t see your logbook.</li>
        <li>There are no ads, no tracking and no cookies, and we sell nothing to anybody.</li>
        <li>You can export your logbook and delete your account yourself, in the app.</li>
      </ul>
      <h2>Who is responsible</h2>
      <p>Aleš Dvořák, Czech Republic, <SupportMail />.</p>
      <h2>What we keep, and why</h2>
      <p><strong>Your account.</strong> Your email address, your password in a form nobody can read back, a username, and your name if you give one. We need them to sign you in and to keep your logbook apart from everybody else’s. No other diver ever sees your email address. The username and the name are meant for other divers, though nothing in Ponor shows them yet.</p>
      <p><strong>Your logbook.</strong> Your dives with everything you write in them, including the names of people you dive with, your certifications and their numbers, your gear, depth profiles from a dive computer with its name and serial number, the places you keep to yourself, and what you changed on shared places just for you. We keep it so that it is backed up and reaches your other devices.</p>
      <p>We keep these two because that is the service you ask for when you make an account (in the words of the law, to perform a contract).</p>
      <p><strong>What you share.</strong> Dive sites and centres you add for everyone, corrections you suggest and problems you report. No page says who added a place. The data behind it does carry the internal number of the account it came from, the same number for every place you add, with no name or address. We may also make a note about an account: that its additions can be trusted, that its sharing is paused and why, or that a username or name needs a look.</p>
      <p><strong>Mail you send us.</strong> Your address and what you wrote, so that we can answer.</p>
      <p><strong>Technical records.</strong> The servers see the IP address a request comes from, as every server does, and keep a record of requests for a short time. For each device you are signed in on, the server also keeps its IP address and what kind of browser or phone it is.</p>
      <p>We keep these three because we need to keep the catalogue right, answer you, and keep the service running and safe (in the words of the law, our legitimate interests).</p>
      <h2>What the app asks the server</h2>
      <p>This is the same with an account and without one. The app downloads the dive sites and centres. When you look for a place, it sends what you typed, and your position if you allowed it, to find places near you. When you add a place, it sends its name and position, to find out whether we have it already. When you open a site’s page, it asks for that site. The server answers and doesn’t save the question. When a site has a picture, the app downloads it from this website the first time you open the site or a dive there, and keeps it.</p>
      <p>This website’s search sends what you typed too, once you start it. It is then also in the address of the page with the results, and Cloudflare keeps that page for ten minutes for whoever looks for the same words. It doesn’t say who did.</p>
      <p>This website uses the app’s sign-in. When you are signed in, your browser asks the server for your dives, to show you where you have dived. They come straight to your browser, and no page kept for other visitors has them in it.</p>
      <p>Without an account nothing from your logbook is sent.</p>
      <h2>Your position</h2>
      <p>Ponor uses it only if you allow it: to show you on the map while a map is open, to find places near you, and to mark a new place where you are. It never follows you in the background. It is saved only when you save it as the position of a dive site or a centre. You can take the permission back in your phone’s or browser’s settings.</p>
      <h2>Who helps us run it</h2>
      <ul>
        <li><strong><a href="https://supabase.com/privacy">Supabase</a></strong> keeps the accounts and the logbooks. The database is in the European Union.</li>
        <li><strong><a href="https://www.cloudflare.com/privacypolicy/">Cloudflare</a></strong> delivers this website, the pictures of dive sites and the app in a browser, and forwards mail sent to support@ponor.app to our mailbox.</li>
        <li><strong><a href="https://resend.com/legal/privacy-policy">Resend</a></strong> sends the mails that confirm your address and let you choose a new password. It keeps your address and the mail for 30 days in the United States.</li>
        <li><strong><a href="https://openfreemap.org/privacy/">OpenFreeMap</a></strong> sends the map to your browser. It sees which part of the map you look at.</li>
        <li><strong><a href="https://www.apple.com/legal/privacy/">Apple</a></strong> draws the map on an iPhone, and tells the app which country a new place is in from its position or address.</li>
      </ul>
      <p>Supabase, Cloudflare and Resend work for us and may handle data outside the European Union. Their terms include the EU’s standard contractual clauses, which bind them to protect it as the law here does. We give your data to nobody else, unless the law makes us.</p>
      <h2>How long we keep it</h2>
      <ul>
        <li><strong>Your account and logbook:</strong> until you delete them.</li>
        <li><strong>What you delete from your logbook:</strong> a dive, a certification or an item of gear disappears from the logbook on all your devices. The server keeps it hidden, with everything in it, so that a device that was offline can learn that it is gone. It is erased when you delete your account. <em>Start over</em> does the same with all of them at once, and with what you changed on shared places just for you.</li>
        <li><strong>When you delete your account:</strong> the account, the logbook and the places nobody else ever saw are erased at once. Places you shared stay in the catalogue, those still in review too, and so do your corrections and reports with what you wrote in them, no longer tied to you.</li>
        <li><strong>Mail you send us:</strong> at most a year after we last wrote to each other.</li>
      </ul>
      <h2>What is on your device</h2>
      <p>The app keeps your logbook and your sign-in on your device, in a browser in that browser’s own storage. What you delete from the logbook stays there too, hidden, until the whole logbook goes. Signing out takes the logbook off the device and leaves it in your account. Deleting the app, or clearing the website’s data in the browser, takes it off too. Without an account that is the only copy, unless your phone’s own backup has another.</p>
      <h2>What you share with everyone</h2>
      <p>Dive sites and centres you add for everyone are published under the <a href="https://opendatacommons.org/licenses/odbl/">Open Database License</a>, the same one OpenStreetMap uses. Anybody may use them if they say where they come from and share what they make of them in the same way. Please don’t write other people’s personal details into them.</p>
      <h2>Your rights</h2>
      <p>You can see, correct and export your logbook, and delete it with your account, in the app. For everything else write to us: you can ask for a copy of all we keep about you, ask us to correct, erase or limit it, or object to it. The address is <SupportMail />, and we’ll answer within a month.</p>
      <p>If you think we handle your data wrongly, you can complain to the Czech <a href="https://uoou.gov.cz/en">Office for Personal Data Protection</a> or to the authority in your country.</p>
      <h2>Changes</h2>
      <p>When something here changes, so does the date at the top.</p>
    </TextPage>
  );
}
