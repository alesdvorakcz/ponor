import { SupportMail } from '../components/SupportMail';
import { TextPage } from '../components/TextPage';
import { headOf } from '../head';
import { textPages } from '../textPages';

export const meta = () => headOf(textPages.privacy.cs);

export default function PrivacyPageInCzech() {
  return (
    <TextPage page={textPages.privacy.cs}>
      <p className="words-quiet">Naposledy změněno 2. ledna 2027.</p>
      <p><strong>Stručně</strong></p>
      <ul>
        <li>Bez účtu zůstává váš deník ve vašem zařízení.</li>
        <li>S účtem je jeho kopie na serveru v Evropské unii, abyste o něj nepřišli a měli ho i v dalších zařízeních. Ostatní potápěči váš deník nevidí.</li>
        <li>Nejsou tu reklamy, sledování ani cookies a nikomu nic neprodáváme.</li>
        <li>Deník si můžete v aplikaci sami vyexportovat a účet sami smazat.</li>
      </ul>
      <h2>Kdo za údaje odpovídá</h2>
      <p>Aleš Dvořák, Česká republika, <SupportMail />.</p>
      <h2>Co uchováváme a proč</h2>
      <p><strong>Váš účet.</strong> E-mailovou adresu, heslo v podobě, ze které ho nikdo nepřečte, uživatelské jméno, a pokud ho vyplníte, i vaše jméno. Potřebujeme je k přihlášení a k tomu, abychom váš deník odlišili od ostatních. Vaši e-mailovou adresu žádný jiný potápěč nikdy neuvidí. Uživatelské jméno a jméno jsou určené i ostatním potápěčům, zatím je ale Ponor nikde neukazuje.</p>
      <p><strong>Váš deník.</strong> Vaše ponory se vším, co si k nim napíšete, tedy i se jmény lidí, se kterými se potápíte, certifikace a jejich čísla, výbavu, profily z potápěčského počítače s jeho názvem a sériovým číslem, místa, která si necháte pro sebe, a to, co jste si na sdílených místech změnili jen pro sebe. Uchováváme ho, abyste o něj nepřišli a měli ho i v dalších zařízeních.</p>
      <p>Tyto dvě skupiny údajů uchováváme, protože o tuto službu si založením účtu říkáte (řečí zákona jde o plnění smlouvy).</p>
      <p><strong>Co sdílíte.</strong> Lokality a centra, která přidáte pro všechny, opravy, které navrhnete, a problémy, které nahlásíte. Na žádné stránce není napsáno, kdo místo přidal. V datech pod ní ale je interní číslo účtu, ze kterého přišlo, stejné u všech míst, která přidáte, bez jména i adresy. K účtu si také můžeme poznamenat, že jeho příspěvkům lze věřit, že má sdílení pozastavené a proč, nebo že se máme podívat na uživatelské jméno či jméno.</p>
      <p><strong>Poštu, kterou nám pošlete.</strong> Vaši adresu a co jste napsali, abychom mohli odpovědět.</p>
      <p><strong>Technické záznamy.</strong> Servery vidí IP adresu, ze které požadavek přišel, jako každý server, a záznamy o požadavcích krátkou dobu uchovávají. U každého zařízení, ve kterém jste přihlášení, si server pamatuje i jeho IP adresu a druh prohlížeče nebo telefonu.</p>
      <p>Tyto tři skupiny uchováváme, protože potřebujeme mít katalog v pořádku, odpovídat vám a udržet službu v chodu a v bezpečí (řečí zákona jde o naše oprávněné zájmy).</p>
      <h2>Na co se aplikace ptá serveru</h2>
      <p>Platí to s účtem i bez něj. Aplikace si stahuje lokality a centra. Když hledáte místo, odešle, co jste napsali, a pokud jste to povolili, i vaši polohu, aby našla místa ve vašem okolí. Když místo přidáváte, odešle jeho název a polohu, aby zjistila, jestli ho už nemáme. Když otevřete stránku lokality, vyžádá si údaje o ní. Server odpoví a dotaz si neukládá. Když má lokalita obrázek, aplikace ho stáhne z tohoto webu, když poprvé otevřete lokalitu nebo ponor na ní, a nechá si ho.</p>
      <p>Také hledání na tomto webu odešle, co jste napsali, jakmile ho spustíte. Je to pak i v adrese stránky s výsledky a Cloudflare tu stránku deset minut uchovává pro každého, kdo hledá totéž. Kdo hledal, v ní není.</p>
      <p>Tento web používá přihlášení z aplikace. Když jste přihlášení, váš prohlížeč si ze serveru vyžádá vaše ponory, aby vám ukázal, kde jste se potápěli. Jdou rovnou do vašeho prohlížeče a v žádné stránce uložené pro ostatní návštěvníky nejsou.</p>
      <p>Bez účtu se z deníku neodesílá nic.</p>
      <h2>Vaše poloha</h2>
      <p>Ponor ji používá, jen když mu to povolíte: aby vás ukázal na otevřené mapě, našel místa ve vašem okolí a označil nové místo tam, kde jste. Na pozadí vás nikdy nesleduje. Poloha se uloží, jen když ji sami uložíte jako polohu lokality nebo centra. Povolení můžete kdykoli zrušit v nastavení telefonu nebo prohlížeče.</p>
      <h2>Kdo nám pomáhá s provozem</h2>
      <ul>
        <li><strong><a href="https://supabase.com/privacy">Supabase</a></strong> uchovává účty a deníky. Databáze je v Evropské unii.</li>
        <li><strong><a href="https://www.cloudflare.com/privacypolicy/">Cloudflare</a></strong> doručuje tento web, obrázky lokalit a aplikaci v prohlížeči a přeposílá poštu ze support@ponor.app do naší schránky.</li>
        <li><strong><a href="https://resend.com/legal/privacy-policy">Resend</a></strong> posílá e-maily, kterými potvrdíte adresu nebo si nastavíte nové heslo. Vaši adresu a e-mail uchovává 30 dní ve Spojených státech.</li>
        <li><strong><a href="https://openfreemap.org/privacy/">OpenFreeMap</a></strong> posílá do prohlížeče mapu. Vidí, na kterou část mapy se díváte.</li>
        <li><strong><a href="https://www.apple.com/legal/privacy/">Apple</a></strong> kreslí mapu na iPhonu a podle polohy nebo adresy nového místa řekne aplikaci, ve které je zemi.</li>
      </ul>
      <p>Supabase, Cloudflare a Resend pracují pro nás a mohou s údaji nakládat i mimo Evropskou unii. Jejich podmínky obsahují standardní smluvní doložky EU, které je zavazují chránit údaje tak, jak to vyžaduje právo u nás. Nikomu dalšímu vaše údaje nedáváme, ledaže by nám to uložil zákon.</p>
      <h2>Jak dlouho je uchováváme</h2>
      <ul>
        <li><strong>Účet a deník:</strong> dokud je nesmažete.</li>
        <li><strong>Co z deníku smažete:</strong> ponor, certifikace i výbava zmizí z deníku ve všech vašich zařízeních. Na serveru zůstanou skryté, se vším, co v nich bylo, aby se o smazání dozvědělo i zařízení, které bylo zrovna offline. Vymažou se, když smažete účet. <em>Začít znovu</em> udělá totéž se všemi najednou a také s tím, co jste si na sdílených místech změnili jen pro sebe.</li>
        <li><strong>Když smažete účet:</strong> účet, deník i místa, která nikdy nikdo jiný neviděl, se hned vymažou. Místa, která jste sdíleli, v katalogu zůstanou, i ta, která jsou ještě v kontrole. Zůstanou i vaše opravy a hlášení s tím, co jste do nich napsali, ale už bez vazby na vás.</li>
        <li><strong>Pošta, kterou nám pošlete:</strong> nejvýš rok od poslední zprávy mezi námi.</li>
      </ul>
      <h2>Co je ve vašem zařízení</h2>
      <p>Aplikace má deník i přihlášení uložené ve vašem zařízení, v prohlížeči v jeho vlastním úložišti. Skryté tam zůstává i to, co z deníku smažete, dokud ze zařízení nezmizí celý deník. Když se odhlásíte, deník ze zařízení zmizí a zůstane ve vašem účtu. Zmizí i tehdy, když aplikaci smažete nebo v prohlížeči vymažete data webu. Bez účtu je to jediná kopie, ledaže by další byla v záloze vašeho telefonu.</p>
      <h2>Co sdílíte se všemi</h2>
      <p>Lokality a centra, která přidáte pro všechny, zveřejňujeme pod licencí <a href="https://opendatacommons.org/licenses/odbl/">Open Database License</a>, stejnou, jakou má OpenStreetMap. Kdokoli je smí použít, když uvede, odkud jsou, a to, co z nich vytvoří, bude sdílet za stejných podmínek. Nepište do nich prosím osobní údaje jiných lidí.</p>
      <h2>Vaše práva</h2>
      <p>Deník si můžete v aplikaci prohlédnout, opravit a vyexportovat a smazat ho i s účtem. Se vším ostatním nám napište: můžete chtít kopii všeho, co o vás uchováváme, opravu, výmaz nebo omezení, nebo proti tomu vznést námitku. Adresa je <SupportMail />, odpovíme do měsíce.</p>
      <p>Pokud si myslíte, že s vašimi údaji zacházíme špatně, můžete si stěžovat u <a href="https://uoou.gov.cz">Úřadu pro ochranu osobních údajů</a> nebo u úřadu ve vaší zemi.</p>
      <h2>Změny</h2>
      <p>Když se tu něco změní, změní se i datum nahoře.</p>
    </TextPage>
  );
}
