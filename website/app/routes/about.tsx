import { appLinks } from '../appLinks';
import { TextPage } from '../components/TextPage';
import { headOf } from '../head';
import { text } from '../text';
import { textPages } from '../textPages';

export const meta = () => headOf(textPages.about);

export default function AboutPage() {
  return (
    <TextPage page={textPages.about}>
      <p>Ponor is a free dive log. After the first dive of a trip you only change what was different: the site, the tank, the suit and the buddy carry over from the dive before.</p>
      <p>It runs in your browser.</p>
      <a className="button-primary" href={appLinks.home}>
        {text.band.start}
      </a>
      <h2>The logbook</h2>
      <ul>
        <li><strong>Only the date is required.</strong> Everything else is there if you want it.</li>
        <li><strong>It works without a signal</strong>, on a boat too. The logbook is kept on your own device.</li>
        <li><strong>An account is optional.</strong> It backs your dives up and brings them to your other devices.</li>
        <li><strong>Dives sort themselves into trips</strong> and number themselves, counting the ones you logged before Ponor.</li>
        <li><strong>It reads dives exported from Suunto</strong>, depth profile included.</li>
        <li><strong>You can take everything out</strong> at any time, as a spreadsheet or as a file with all of it.</li>
      </ul>
      <h2>The dive sites</h2>
      <p>The map has thousands of dive sites and dive centres. They come from OpenStreetMap, from <a href="https://github.com/submersion-app/site-catalogue">Submersion’s open catalogue</a>, which also holds places from Wikidata and from the buoys of the Florida Keys National Marine Sanctuary, and from divers who added them.</p>
      <p>We look the sites up one by one and write down what the sources say, and the page lists them. An AI does the reading and the writing. A script then checks that every fact really stands on the page it was taken from. When we can’t confirm that people dive at a place, its page says so.</p>
      <p>A page can still be wrong or out of date. Ask a local dive centre before you go.</p>
      <h2>The colours</h2>
      <p>Water takes red away first and blue last. In Ponor a colour always means depth: red near the surface, indigo below 40 metres. Nothing else is coloured.</p>
      <h2>The name</h2>
      <p>In Czech, <em lang="cs">ponor</em> is a dive, and how deep a thing sinks. In English, a ponor is an opening in limestone where a stream leaves the daylight and goes on underground.</p>
      <h2>Who makes it</h2>
      <p>Aleš Dvořák from the Czech Republic, as a hobby. The logbook is free and stays free, and there are no ads. The code is on <a href="https://github.com/alesdvorakcz/ponor">GitHub</a> for anyone to read.</p>
    </TextPage>
  );
}
