import { SupportMail } from '../components/SupportMail';
import { TextPage } from '../components/TextPage';
import { headOf } from '../head';
import { textPages } from '../textPages';

export const meta = () => headOf(textPages.contact.cs);

export default function ContactPageInCzech() {
  return (
    <TextPage page={textPages.contact.cs}>
      <p>Napište na <strong><SupportMail /></strong>, česky nebo anglicky. Poštu čte jeden člověk, takže odpověď může trvat pár dní.</p>
      <p>Pokud něco nefunguje, napište, co jste zrovna dělali a na jakém telefonu nebo v jakém prohlížeči. Verzi najdete v <em>Nastavení › O aplikaci</em>.</p>
      <h2>Než napíšete</h2>
      <p><strong>Zapomněli jste heslo.</strong> Při přihlášení zvolte <em>Zapomněli jste heslo?</em> a pošleme vám odkaz k nastavení nového. Pokud nedorazí, podívejte se do spamu.</p>
      <p><strong>Chcete svoje data.</strong> <em>Nastavení › Účet a data › Export dat</em>.</p>
      <p><strong>Chcete smazat účet.</strong> <em>Nastavení › Účet a data › Smazat účet</em>. Pokud se nemůžete přihlásit, napište nám z adresy účtu a smažeme ho za vás.</p>
      <p><strong>Na stránce lokality je chyba.</strong> Otevřete ji v aplikaci a pod ⋯ zvolte <em>Navrhnout opravu</em>. Potřebujete k tomu účet. Bez něj nám napište a přidejte adresu stránky.</p>
      <p><strong>Na stránce jsou vaše osobní údaje, nebo jde o vaše potápěčské centrum.</strong> Napište nám s adresou stránky. Opravíme ji, nebo ji stáhneme.</p>
    </TextPage>
  );
}
