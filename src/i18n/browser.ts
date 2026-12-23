import type { cs } from './cs';
import type { en } from './en';

/**
 * **The browser's own words** (#140): the sentences that read differently at ponor.app, in a
 * second i18next namespace, `browser`, that `t` reads before `translation` whenever the app is
 * running in a browser (`i18n/index.ts`). A screen keys the same sentence on both platforms and
 * never branches; the branch is here, once.
 *
 * ── What changes, and why it is *in this browser* rather than a neutral *here* ─────────────
 *
 * The phone's sentences say *on this phone* because that is where the logbook is: a SQLite file
 * inside the app. In the browser it lives in the site's storage, kept per browser and per site,
 * so Firefox on the same computer has none of it. *In this browser* is the true sentence;
 * *here* would be vaguer on both platforms (the owner approved the variants, 2026-12-18). The
 * rest follows from the same fact:
 *
 * - **A mail link opens in this browser**, because the session it signs in lands in the
 *   browser that opens it.
 * - **Location belongs to the page.** A browser has no Settings app and no Location Services
 *   switch; it asks for the page, and the answer is changed in the browser's settings for it,
 *   which a page cannot open: Preferences' *Location access* only reports there, so
 *   `settings.locationUnreachable` needs no browser's version.
 *   A browser with no `navigator.geolocation` at all is the only way to reach the
 *   *services off* sentences, so they say the browser can't tell where you are.
 * - **A file is downloaded**, never shared (#141), so `settings.exportUnavailable` needs none either.
 *   It downloads by itself on whatever page the diver is by then (#216), so *Share the file* needs none.
 *   An export that waits says to keep the tab open: *leave this page* would be read as closing it, and
 *   closing it is what ends the export.
 * - **A computer has no sky to look for.** Its position comes from the network, so a fix that took
 *   too long or came back too rough is not mended by *more sky*. The page those sentences are on
 *   is a map, and moving it to the place always works, so that is what they say.
 * - **A page is reloaded**, not closed and reopened, and its data is cleared in the browser, not
 *   by deleting an app.
 *
 * The admin area is the browser's only (`platform/adminArea.web.ts`), so its sentences were
 * reworded in `en.ts` itself rather than here: there is no phone version to keep.
 *
 * ── The rules `i18n/browser.test.ts` holds ───────────────────────────────────────────────
 *
 * Every key here exists in `translation`, with the same plural forms and the same
 * placeholders; English and Czech hold the same keys, since i18next looks a missing Czech key up
 * in English's `browser` before Czech's `translation`; and no string the browser can show says
 * *phone* or *device* where it means the browser.
 */
type Overlay<T> = { [K in keyof T]?: T[K] extends string ? string : Overlay<T[K]> };

export const enBrowser = {
  empty: {
    promise: 'Ponor keeps every dive in this browser and keeps working when the connection drops.',
  },
  dives: {
    syncFailed: 'Couldn’t sync just now. Your dives are safe in this browser — try again later.',
  },
  map: {
    noSitePositions_one:
      'The only dive site in this browser has no position yet. Tap “Set position” as you create a new one.',
    noSitePositions_other:
      'None of the {{count, figure}} dive sites in this browser has a position yet. Tap “Set position” as you create a new one.',
  },
  site: {
    credit: {
      saved: "Saved in this browser {{date}} · couldn't be refreshed",
    },
  },
  suggest: {
    headGuest: 'Only you see your changes, in this browser. Sign in to suggest them to everyone.',
  },
  form: {
    onThisPhoneOnly: 'in this browser only',
    positionDenied:
      'Ponor is not allowed to use your location. Allow it for this page in the browser, then tap again.',
    positionServicesOff: 'This browser can’t tell where you are. Move the map to the place instead.',
    positionTimedOut: 'That took too long. Try again, or move the map to the place.',
    positionImprecise:
      'The browser’s position could be off by more than {{metres, figure}} m — too rough for a pin. Move the map to the place instead.',
  },
  picker: {
    createSiteGuest: 'new site · kept in this browser until you sign in',
    createCenterGuest: 'new centre · kept in this browser until you sign in',
    provenance: {
      phoneOnly: 'in this browser only · not shared yet',
    },
    nearDenied: 'location is blocked for this page · allow it in the browser',
    nearServicesOff: 'this browser can’t tell where you are',
    locationDenied: 'Location is blocked for this page. Allow it in the browser.',
    locationServicesOff: 'This browser can’t tell where you are.',
  },
  newPlace: {
    guestNote:
      'Only yours, in this browser. You can share it with the community from its page once you sign in.',
  },
  account: {
    noNewAccountsText:
      'A new account needs an email from us, and today’s are used up. Try again tomorrow. Until then, your logbook works in this browser as it does now.',
    divesComeWithYou: 'Dives already in this browser come with you.',
    adopted_one: '{{count, figure}} dive from this browser was added to your logbook.',
    adopted_other: '{{count, figure}} dives from this browser were added to your logbook.',
    keptLogbook:
      'This browser holds the logbook of {{account}}. Signing in to another account replaces it here — it stays in that account.',
    keptLogbookUnsent_one:
      'This browser holds the logbook of {{account}}, and {{count, figure}} change in it hasn’t been sent. Sign in as {{account}} to send it.',
    keptLogbookUnsent_other:
      'This browser holds the logbook of {{account}}, and {{count, figure}} changes in it haven’t been sent. Sign in as {{account}} to send them.',
    removeKept: 'Remove it from this browser',
    removeKeptFailed: 'Couldn’t remove that logbook from this browser. Try again.',
    replacedLogbook:
      'The logbook of {{account}} was removed from this browser. It stays in that account.',
    replacedLogbookUnnamed:
      'The logbook of the account signed in before was removed from this browser. It stays in that account.',
    signOutBody:
      'Your logbook will be removed from this browser. It stays in your account, and signing back in brings it back.',
    signUpNote:
      'We’ll email you a link to confirm the address. Open it in this browser and you’re signed in.',
    openTheLink: 'Open the link in that email in this browser and you’re signed in.',
    resetSub: 'We’ll email you a link to choose a new password. Open it in this browser.',
    resetSent:
      'If that address has an account, a link to choose a new password is on its way. Open it in this browser.',
  },
  auth: {
    serverUnreachable:
      'Couldn’t reach the server — no connection here, or the server is down. Your logbook is safe in this browser; try again later.',
    mailsUsedUpSignUp:
      'We can’t send any more emails today. The account wasn’t created; try again tomorrow. Your logbook stays in this browser.',
    keptLogbookRefusedUnnamed_one:
      'Not signed in: {{count, figure}} change in the logbook in this browser hasn’t been sent. Sign in to the account it came from first to send it.',
    keptLogbookRefusedUnnamed_other:
      'Not signed in: {{count, figure}} changes in the logbook in this browser haven’t been sent. Sign in to the account it came from first to send them.',
    wipeFailed: 'Couldn’t clear this browser’s logbook, so nothing was signed out.',
    unpushedChanges:
      'This browser has dives your account hasn’t received yet. Nothing was cleared, and you’re still signed in — try again later.',
    signOutFailed: 'This browser’s logbook was cleared, but signing out didn’t finish. Try again.',
    startOverFailed: 'Your account is empty, but this browser’s logbook couldn’t be cleared. Try again.',
    accountDeletedDeviceKept:
      'Your account is deleted, but this browser’s logbook couldn’t be cleared. Clearing this site’s data in the browser removes it.',
    signOutUnavailable: 'Sign-out can’t clear the logbook in this browser yet, so nothing was signed out.',
    startOverUnavailable: 'This build can’t clear the logbook in this browser, so nothing was deleted.',
    deleteAccountUnavailable:
      'This build can’t clear the logbook in this browser, so your account wasn’t deleted either.',
    linkFailed: 'That link can’t be used in this browser. Sign in with your email and password instead.',
  },
  settings: {
    locationGrantedNote:
      'Ponor can pin a new place where you are, and find places near you. Change that in the browser’s settings for this page.',
    locationDeniedNote: 'Ponor may not use your location. Allow it for this page in the browser’s settings.',
    locationUnknownNote:
      'Ponor couldn’t check where this stands. The browser’s settings for this page will show it.',
    locationServicesOff: 'Not available',
    locationServicesOffNote: 'This browser can’t tell where you are. That’s the browser’s doing, not Ponor’s.',
    languageDevice: 'Browser',
    exportWaiting:
      'Your logbook is still downloading from your account. The file is made once all of it is here. You can use the rest of Ponor meanwhile; just keep this tab open.',
    exportPart_one:
      'Only part of your logbook is in this browser: {{count, figure}} dive. The rest couldn’t be downloaded from your account just now, so nothing was written. Try again.',
    exportPart_other:
      'Only part of your logbook is in this browser: {{count, figure}} dives. The rest couldn’t be downloaded from your account just now, so nothing was written. Try again.',
    exportPartSignedOut_one:
      'Only part of your logbook is in this browser: {{count, figure}} dive. The rest is in your account, so nothing was written. Sign in to download it.',
    exportPartSignedOut_other:
      'Only part of your logbook is in this browser: {{count, figure}} dives. The rest is in your account, so nothing was written. Sign in to download it.',
    importUnavailable: 'No file picker is available in this browser.',
  },
  unreadable: {
    logbook: "Couldn't open your logbook. Try reloading the page.",
    catalogue: "Couldn't read the community catalogue. Try reloading the page.",
  },
} satisfies Overlay<typeof en.translation>;

export const csBrowser = {
  empty: {
    promise: 'Ponor drží každý ponor v tomto prohlížeči a funguje dál, i když vypadne připojení.',
  },
  dives: {
    syncFailed:
      'Synchronizace se teď nezdařila. Vaše ponory jsou v bezpečí v tomto prohlížeči — zkuste to znovu později.',
  },
  map: {
    noSitePositions_one:
      'Jediná potápěčská lokalita v tomto prohlížeči zatím nemá polohu. Při vytváření nové klepněte na „Nastavit polohu“.',
    noSitePositions_few:
      'Žádná z {{count, figure}} potápěčských lokalit v tomto prohlížeči zatím nemá polohu. Při vytváření nové klepněte na „Nastavit polohu“.',
    noSitePositions_many:
      'Žádná z {{count, figure}} potápěčských lokalit v tomto prohlížeči zatím nemá polohu. Při vytváření nové klepněte na „Nastavit polohu“.',
    noSitePositions_other:
      'Žádná z {{count, figure}} potápěčských lokalit v tomto prohlížeči zatím nemá polohu. Při vytváření nové klepněte na „Nastavit polohu“.',
  },
  site: {
    credit: {
      saved: 'Uloženo v prohlížeči {{date}} · nepodařilo se obnovit',
    },
  },
  suggest: {
    headGuest: 'Změny uvidíte jen vy, v tomto prohlížeči. Navrhnout je všem můžete po přihlášení.',
  },
  form: {
    onThisPhoneOnly: 'jen v tomto prohlížeči',
    positionDenied: 'Ponor nesmí používat vaši polohu. Povolte ji pro tuto stránku v prohlížeči a klepněte znovu.',
    positionServicesOff: 'Tento prohlížeč neumí zjistit, kde jste. Místo najděte posunutím mapy.',
    positionTimedOut: 'Trvalo to příliš dlouho. Zkuste to znovu, nebo místo najděte posunutím mapy.',
    positionImprecise:
      'Poloha z prohlížeče může být mimo o víc než {{metres, figure}} m — na připnutí je to příliš hrubé. Místo najděte posunutím mapy.',
  },
  picker: {
    createSiteGuest: 'nová lokalita · zůstane v tomto prohlížeči, dokud se nepřihlásíte',
    createCenterGuest: 'nové centrum · zůstane v tomto prohlížeči, dokud se nepřihlásíte',
    provenance: {
      phoneOnly: 'jen v tomto prohlížeči · zatím nesdíleno',
    },
    nearDenied: 'poloha je pro tuto stránku zablokovaná · povolte ji v prohlížeči',
    nearServicesOff: 'tento prohlížeč neumí zjistit, kde jste',
    locationDenied: 'Poloha je pro tuto stránku zablokovaná. Povolte ji v prohlížeči.',
    locationServicesOff: 'Tento prohlížeč neumí zjistit, kde jste.',
  },
  newPlace: {
    guestNote:
      'Zůstane jen vaše, v tomto prohlížeči. Sdílet s komunitou můžete po přihlášení, na stránce místa.',
  },
  account: {
    noNewAccountsText:
      'K novému účtu posíláme e-mail a dnešní počet už je vyčerpaný. Zkuste to prosím zítra. Deník zatím funguje v prohlížeči dál.',
    divesComeWithYou: 'Ponory, které už v prohlížeči máte, půjdou s vámi.',
    adopted_one: 'Z tohoto prohlížeče byl do vašeho deníku přidán {{count, figure}} ponor.',
    adopted_few: 'Z tohoto prohlížeče byly do vašeho deníku přidány {{count, figure}} ponory.',
    adopted_many: 'Z tohoto prohlížeče bylo do vašeho deníku přidáno {{count, figure}} ponoru.',
    adopted_other: 'Z tohoto prohlížeče bylo do vašeho deníku přidáno {{count, figure}} ponorů.',
    keptLogbook:
      'V prohlížeči je deník účtu {{account}}. Přihlášení k jinému účtu ho tu nahradí — v tom účtu zůstane.',
    keptLogbookUnsent_one:
      'V prohlížeči je deník účtu {{account}} a {{count, figure}} změna v něm není odeslaná. Přihlaste se jako {{account}} a odešle se.',
    keptLogbookUnsent_few:
      'V prohlížeči je deník účtu {{account}} a {{count, figure}} změny v něm nejsou odeslané. Přihlaste se jako {{account}} a odešlou se.',
    keptLogbookUnsent_many:
      'V prohlížeči je deník účtu {{account}} a {{count, figure}} změny v něm není odesláno. Přihlaste se jako {{account}} a odešlou se.',
    keptLogbookUnsent_other:
      'V prohlížeči je deník účtu {{account}} a {{count, figure}} změn v něm není odesláno. Přihlaste se jako {{account}} a odešlou se.',
    removeKept: 'Odstranit ho z prohlížeče',
    removeKeptFailed: 'Ten deník se z prohlížeče nepodařilo odstranit. Zkuste to znovu.',
    replacedLogbook: 'Deník účtu {{account}} byl z prohlížeče odstraněn. V tom účtu zůstává.',
    replacedLogbookUnnamed:
      'Deník účtu, který byl přihlášený předtím, byl z prohlížeče odstraněn. V tom účtu zůstává.',
    signOutBody:
      'Váš deník bude z tohoto prohlížeče odstraněn. Zůstane ve vašem účtu a po opětovném přihlášení se vrátí.',
    signUpNote:
      'Pošleme vám e-mail s odkazem pro potvrzení adresy. Otevřete ho v tomto prohlížeči a budete přihlášeni.',
    openTheLink: 'Otevřete odkaz v tom e-mailu v tomto prohlížeči a budete přihlášeni.',
    resetSub: 'Pošleme vám e-mailem odkaz pro nastavení nového hesla. Otevřete ho v tomto prohlížeči.',
    resetSent:
      'Pokud k té adrese existuje účet, posíláme na ni odkaz pro nastavení nového hesla. Otevřete ho v tomto prohlížeči.',
  },
  auth: {
    serverUnreachable:
      'Server se nepodařilo kontaktovat — buď tu není připojení, nebo server nefunguje. Váš deník je v bezpečí v prohlížeči; zkuste to později.',
    mailsUsedUpSignUp:
      'Dnes už další e-mail poslat nemůžeme. Účet se nevytvořil, zkuste to prosím zítra. Váš deník zůstává v prohlížeči.',
    keptLogbookRefusedUnnamed_one:
      'Nepřihlášeno: {{count, figure}} změna v deníku v tomto prohlížeči není odeslaná. Nejdřív se přihlaste k účtu, ze kterého je, aby se odeslala.',
    keptLogbookRefusedUnnamed_few:
      'Nepřihlášeno: {{count, figure}} změny v deníku v tomto prohlížeči nejsou odeslané. Nejdřív se přihlaste k účtu, ze kterého je, aby se odeslaly.',
    keptLogbookRefusedUnnamed_many:
      'Nepřihlášeno: {{count, figure}} změny v deníku v tomto prohlížeči není odesláno. Nejdřív se přihlaste k účtu, ze kterého je, aby se odeslaly.',
    keptLogbookRefusedUnnamed_other:
      'Nepřihlášeno: {{count, figure}} změn v deníku v tomto prohlížeči není odesláno. Nejdřív se přihlaste k účtu, ze kterého je, aby se odeslaly.',
    wipeFailed: 'Deník v tomto prohlížeči se nepodařilo vymazat, takže se nic neodhlásilo.',
    unpushedChanges:
      'V tomto prohlížeči jsou ponory, které váš účet ještě nedostal. Nic se nevymazalo a jste stále přihlášeni — zkuste to znovu později.',
    signOutFailed: 'Deník v tomto prohlížeči byl vymazán, ale odhlášení se nedokončilo. Zkuste to znovu.',
    startOverFailed: 'Váš účet je prázdný, ale deník v tomto prohlížeči se nepodařilo vymazat. Zkuste to znovu.',
    accountDeletedDeviceKept:
      'Váš účet je smazaný, ale deník v tomto prohlížeči se nepodařilo vymazat. Smažete ho, když v prohlížeči vymažete data tohoto webu.',
    signOutUnavailable: 'Odhlášení zatím neumí vymazat deník v tomto prohlížeči, takže se nic neodhlásilo.',
    startOverUnavailable: 'Tento build neumí vymazat deník v tomto prohlížeči, takže se nic nesmazalo.',
    deleteAccountUnavailable: 'Tento build neumí vymazat deník v tomto prohlížeči, takže se nesmazal ani váš účet.',
    linkFailed: 'Tento odkaz v tomto prohlížeči použít nejde. Přihlaste se e-mailem a heslem.',
  },
  settings: {
    locationGrantedNote:
      'Aplikace může připnout nové místo tam, kde jste, a ukázat místa ve vašem okolí. Změníte to v nastavení prohlížeče pro tuto stránku.',
    locationDeniedNote: 'Ponor nesmí používat vaši polohu. Povolte ji pro tuto stránku v nastavení prohlížeče.',
    locationUnknownNote: 'Ponor nedokázal zjistit, jak na tom jste. Nastavení prohlížeče pro tuto stránku to ukáže.',
    locationServicesOff: 'Nedostupná',
    locationServicesOffNote: 'Tento prohlížeč neumí zjistit, kde jste. To je věc prohlížeče, ne Ponoru.',
    languageDevice: 'Prohlížeč',
    exportWaiting:
      'Deník se ještě stahuje z vašeho účtu. Soubor se připraví, až bude celý tady. Zbytek aplikace můžete mezitím používat, jen nechte tuto kartu otevřenou.',
    exportPart_one:
      'V tomto prohlížeči je jen část deníku: {{count, figure}} ponor. Zbytek se teď nepodařilo stáhnout z vašeho účtu, takže se nic nezapsalo. Zkuste to znovu.',
    exportPart_few:
      'V tomto prohlížeči je jen část deníku: {{count, figure}} ponory. Zbytek se teď nepodařilo stáhnout z vašeho účtu, takže se nic nezapsalo. Zkuste to znovu.',
    exportPart_many:
      'V tomto prohlížeči je jen část deníku: {{count, figure}} ponoru. Zbytek se teď nepodařilo stáhnout z vašeho účtu, takže se nic nezapsalo. Zkuste to znovu.',
    exportPart_other:
      'V tomto prohlížeči je jen část deníku: {{count, figure}} ponorů. Zbytek se teď nepodařilo stáhnout z vašeho účtu, takže se nic nezapsalo. Zkuste to znovu.',
    exportPartSignedOut_one:
      'V tomto prohlížeči je jen část deníku: {{count, figure}} ponor. Zbytek je ve vašem účtu, takže se nic nezapsalo. Stáhne se, když se přihlásíte.',
    exportPartSignedOut_few:
      'V tomto prohlížeči je jen část deníku: {{count, figure}} ponory. Zbytek je ve vašem účtu, takže se nic nezapsalo. Stáhne se, když se přihlásíte.',
    exportPartSignedOut_many:
      'V tomto prohlížeči je jen část deníku: {{count, figure}} ponoru. Zbytek je ve vašem účtu, takže se nic nezapsalo. Stáhne se, když se přihlásíte.',
    exportPartSignedOut_other:
      'V tomto prohlížeči je jen část deníku: {{count, figure}} ponorů. Zbytek je ve vašem účtu, takže se nic nezapsalo. Stáhne se, když se přihlásíte.',
    importUnavailable: 'V tomto prohlížeči není k dispozici výběr souborů.',
  },
  unreadable: {
    logbook: 'Deník se nepodařilo otevřít. Zkuste stránku načíst znovu.',
    catalogue: 'Komunitní katalog se nepodařilo načíst. Zkuste stránku načíst znovu.',
  },
} satisfies Overlay<typeof cs.translation>;
