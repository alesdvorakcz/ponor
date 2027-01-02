import type {
  Agency,
  Service,
  SiteType,
  SuitableFor,
  Configuration,
  ConditionLevel,
  Entry,
  Salinity,
  GearType,
  Suit,
  TankMaterial,
  TankRole,
  Visibility,
  WaterBody,
  Weather,
  WeightsFeel,
} from '../domain/types';
import type { CentreAspect } from '../cloud/reviews';
import type { Provenance } from '../domain/placePicker';
import type { ListMark } from '../domain/sitePage';
import type { InlineSuggestedField } from '../domain/suggest';
import type { UnitSystem } from '../format/units';

/**
 * **Czech.** `en.ts` is the app; this is the translation of it, and `i18n/index.test.ts`
 * requires the two to hold the same keys — plural suffixes normalised away, because the whole
 * point is that they differ there.
 *
 * **Four plural forms, not two** (§0.5). `one` is 1, `few` is 2–4, `many` is a fraction (1,5
 * ponoru), `other` is 0 and 5 upwards. Czech's `many` is unreachable from the app's own callers
 * — everything counted here is an array's length — but it is written because the rule has four
 * branches and a resource missing one is a resource that falls back to English the day
 * something fractional reaches it.
 *
 * **Case government is why some sentences carry their own count.** *"5 ponorů"* is nominative;
 * *"z posledních 5 ponorů"* needs the genitive the preposition asks for. English never notices,
 * which is exactly why a sentence built by interpolating an English count phrase reads wrong in
 * Czech and passes every test. `stats.rmvWindow` therefore declines the noun itself instead of
 * taking `count.dives`'s phrase; `dives.dayStrip` composes, because a count phrase standing
 * after a middot is nominative and stays it.
 *
 * **Numbers and dates are not words and are handled where words are not.** `figure.
 * decimalSeparator` is a comma here (41,2 m). `date.long` writes the day and month as numerals
 * with full stops — `16. 8. 2026` — because a Czech month name would have to be genitive
 * (*16. srpna*), which is correct and longer, and this app writes dates in dense rows. The
 * choice is the owner's to overturn; both spellings live entirely in this file.
 *
 * **The app's own name declines** (§0), which is what makes *"Ponory před Ponorem"* grammatical
 * rather than a mistake. It is still a strange sentence in an app called Ponor, and it is
 * strange in English too.
 */
export const cs = {
  translation: {
    tabs: {
      dives: 'Ponory',
      map: 'Mapa',
      stats: 'Statistiky',
      settings: 'Nastavení',
    },

    vocabulary: {
      entry: { shore: 'Břeh', boat: 'Loď', other: 'Jiný' } satisfies Record<Entry, string>,
      /** The water, so the adjectives are feminine: *slaná voda*, *sladká voda*. */
      salinity: { salt: 'Slaná', fresh: 'Sladká' } satisfies Record<Salinity, string>,
      waterBody: {
        ocean: 'Oceán',
        lake: 'Jezero',
        river: 'Řeka',
        quarry: 'Lom',
        cave: 'Jeskyně',
        pool: 'Bazén',
      } satisfies Record<WaterBody, string>,
      tankMaterial: { steel: 'Ocel', alu: 'Hliník' } satisfies Record<TankMaterial, string>,
      tankMaterialInline: { steel: 'ocel', alu: 'hliník' } satisfies Record<TankMaterial, string>,
      tankRole: {
        back: 'Hlavní',
        left: 'Levá',
        right: 'Pravá',
        stage: 'Stage',
        deco: 'Deko',
        bailout: 'Bailout',
      } satisfies Record<TankRole, string>,
      /** *Dvojče* and *sidemount* are what Czech divers say; *jedna láhev* is the plain
       * description, since there is no single word for a single. */
      configuration: {
        single: 'Jedna láhev',
        twinset: 'Dvojče',
        sidemount: 'Sidemount',
      } satisfies Record<Configuration, string>,
      /** Adverbs throughout, which is how Czech states weather — *slunečno*, not *slunce*. */
      weather: {
        sunny: 'Slunečno',
        cloudy: 'Oblačno',
        overcast: 'Zataženo',
        rainy: 'Deštivo',
        windy: 'Větrno',
        foggy: 'Mlhavo',
      } satisfies Record<Weather, string>,
      visibility: { high: 'Vysoká', average: 'Průměrná', low: 'Nízká' } satisfies Record<Visibility, string>,
      /** The twelve kinds of gear a diver can own (#58); the drawings are `gear.*` in `conditionIconData.ts`. */
      gearType: {
        regulator: 'Automatika',
        bcd: 'Žaket / křídlo',
        computer: 'Počítač',
        mask: 'Maska',
        fins: 'Ploutve',
        suit: 'Oblek',
        hood: 'Kukla',
        gloves: 'Rukavice',
        boots: 'Boty',
        torch: 'Svítilna',
        camera: 'Fotoaparát',
        other: 'Jiné',
      } satisfies Record<GearType, string>,
      suit: {
        none: 'Žádný',
        shorty: 'Shorty',
        wet: 'Mokrý',
        semidry: 'Polosuchý',
        dry: 'Suchý',
      } satisfies Record<Suit, string>,
      weightsFeel: { under: 'Málo', good: 'Akorát', over: 'Hodně' } satisfies Record<WeightsFeel, string>,
      siteTypes: {
        wreck: 'Vrak',
        reef: 'Útes',
        wall: 'Stěna',
        pinnacle: 'Skalní věž',
        canyon: 'Kaňon',
        swim_through: 'Průplav',
        muck: 'Muck',
        drift: 'Drift',
        blue_water: 'Modrá voda',
      } satisfies Record<SiteType, string>,
      diveFeatures: { night: 'Noc', training: 'Výcvik' },
      /** Read after *Vhodné pro*. */
      suitableFor: {
        open_water: 'Open Water',
        advanced: 'Pokročilé',
        experienced: 'Zkušené',
        technical: 'Technické',
      } satisfies Record<SuitableFor, string>,
      services: {
        air: 'Vzduch',
        nitrox: 'Nitrox',
        trimix: 'Trimix',
        rental: 'Půjčovna',
        courses: 'Kurzy',
        boat: 'Ponory z lodi',
        shore: 'Ponory ze břehu',
        repair: 'Servis',
      } satisfies Record<Service, string>,
      agencies: {
        padi: 'PADI',
        ssi: 'SSI',
        cmas: 'CMAS',
        naui: 'NAUI',
        sdi_tdi: 'SDI/TDI',
        raid: 'RAID',
        gue: 'GUE',
        bsac: 'BSAC',
        iantd: 'IANTD',
        other: 'Jiná',
      } satisfies Record<Agency, string>,
      unitSystem: { metric: 'Metrické', imperial: 'Imperiální' } satisfies Record<UnitSystem, string>,
      /** *Vlny* are feminine plural, *proud* masculine, *vlnobití* neuter — which is why the
       * three tables cannot share one set of adjectives even where English repeats a word. */
      waves: { '0': 'Klid', '1': 'Malé', '2': 'Střední', '3': 'Velké' } satisfies Record<ConditionLevel, string>,
      current: { '0': 'Žádný', '1': 'Slabý', '2': 'Střední', '3': 'Silný' } satisfies Record<ConditionLevel, string>,
      surge: { '0': 'Žádné', '1': 'Mírné', '2': 'Střední', '3': 'Silné' } satisfies Record<ConditionLevel, string>,
    },

    gasMix: {
      air: 'Vzduch',
    },

    cylinder: {
      named: '{{size}} {{material}}',
    },

    count: {
      dives_one: '{{count, figure}} ponor',
      dives_few: '{{count, figure}} ponory',
      dives_many: '{{count, figure}} ponoru',
      dives_other: '{{count, figure}} ponorů',
      sites_one: '{{count, figure}} lokalita',
      sites_few: '{{count, figure}} lokality',
      sites_many: '{{count, figure}} lokality',
      sites_other: '{{count, figure}} lokalit',
      centres_one: '{{count, figure}} centrum',
      centres_few: '{{count, figure}} centra',
      centres_many: '{{count, figure}} centra',
      centres_other: '{{count, figure}} center',
      /** *Vzorek* is the reading a dive computer takes, the word Czech diving software uses
       * for it. Four forms like every count here; the `many` (fractional) one is unreachable
       * from the app, since this counts an array's length, and is written because the rule
       * has four branches. */
      samples_one: '{{count, figure}} vzorek',
      samples_few: '{{count, figure}} vzorky',
      samples_many: '{{count, figure}} vzorku',
      samples_other: '{{count, figure}} vzorků',
      changesWaiting_one: '{{count, figure}} změna čeká na synchronizaci',
      changesWaiting_few: '{{count, figure}} změny čekají na synchronizaci',
      changesWaiting_many: '{{count, figure}} změny čeká na synchronizaci',
      changesWaiting_other: '{{count, figure}} změn čeká na synchronizaci',
    },

    figure: {
      deepest: 'nejhlubší {{depth}}',
      lastOn: 'naposledy {{date}}',
      /**
       * **The noun rides the FIRST number here, where English hangs it on the second.**
       * *7 ponorů z 24*, not *7 z 24 ponorů* — because `z` governs the genitive and
       * `count.dives`' phrase is nominative, so the composed version read `1 z 2 lokality`
       * where Czech wants `ze 2 lokalit`. Moving the noun in front of the preposition leaves
       * `z` governing a bare numeral, which has no case to get wrong.
       *
       * **The four forms differ by one letter and it is not a plural.** `z` vocalises to `ze`
       * before a word beginning with an awkward cluster, and *dvou*, *tří* and *čtyř* are three
       * of them — which is exactly i18next's `few`. It is a phonological rule wearing a plural
       * category's clothes, and it is right for 2–4 and 1 and 5 and most of what follows. It is
       * **wrong** for 6, 7, 16, 17, 60–79 and 100–400, whose numerals also begin with those
       * sounds and which no plural category can pick out; those read `z` and would be spoken
       * `ze`. Fixing them needs a rule about how a numeral is PRONOUNCED, which is a second
       * owner of a language rule written in JavaScript. Reported rather than attempted.
       */
      coverage_one: '{{onMapCount}} z {{count, figure}}',
      coverage_few: '{{onMapCount}} ze {{count, figure}}',
      coverage_many: '{{onMapCount}} z {{count, figure}}',
      coverage_other: '{{onMapCount}} z {{count, figure}}',
      decimalSeparator: ',',
    },

    /** `16. 8. 2026`. The month is a numeral, so `date.month.*` holds `'1'`…`'12'` and the
     * pattern supplies both full stops — see this file's own docblock for why not *srpna*. */
    date: {
      long: '{{day}}. {{month}}. {{year}}',
      month: {
        jan: '1',
        feb: '2',
        mar: '3',
        apr: '4',
        may: '5',
        jun: '6',
        jul: '7',
        aug: '8',
        sep: '9',
        oct: '10',
        nov: '11',
        dec: '12',
      },
    },

    place: {
      edit: 'Upravit',
      suggest: 'Navrhnout opravu',
      unnamedSite: 'Nepojmenovaná lokalita',
      unnamedCenter: 'Nepojmenované centrum',
      siteMark: '{{name}}, potápěčská lokalita',
      centerMark: '{{name}}, potápěčské centrum',
      contact: 'Kontakt',
      services: 'Služby',
      moreActions: 'Další akce',
    },

    review: {
      aDiver: 'Potápěč',
      update: 'Doplnění',
      updateOn: 'Doplněno {{day}}',
      title: 'Recenze',
      titleCount: 'Recenze · {{count, figure}}',
      rating: 'Hodnocení',
      divers_one: '{{count, figure}} potápěč',
      divers_few: '{{count, figure}} potápěči',
      divers_many: '{{count, figure}} potápěče',
      divers_other: '{{count, figure}} potápěčů',
      aspect: { boat: 'Loď a výbava', guides: 'Průvodci', safety: 'Bezpečnost', value: 'Za ty peníze' } satisfies Record<CentreAspect, string>,
      yours: 'Vaše recenze',
      standing: {
        held: 'V kontrole. Ostatní ji uvidí, až projde.',
        heldUpdate: 'V kontrole. Ostatní toto doplnění uvidí, až projde.',
        hidden: 'Ostatním se nezobrazuje: „{{reason}}“',
        hiddenPlain: 'Ostatním se nezobrazuje.',
        hiddenUpdate: 'Toto doplnění se ostatním nezobrazuje: „{{reason}}“',
        hiddenUpdatePlain: 'Toto doplnění se ostatním nezobrazuje.',
      },
      all_one: 'Celá {{count, figure}} recenze',
      all_few: 'Všechny {{count, figure}} recenze',
      all_many: 'Všech {{count, figure}} recenze',
      all_other: 'Všech {{count, figure}} recenzí',
      allWithWords: 'Všech {{count, figure}} se slovy',
      withoutWords: 'Beze slov · {{count, figure}}',
      allWithoutWords: 'Všech {{count, figure}} beze slov',
      withWordsTitle: 'Recenze se slovy',
      withoutWordsTitle: 'Recenze beze slov',
      centreNote: 'U každé je počet ponorů zapsaných s centrem. Že opravdu proběhly, Ponor ověřit nemůže.',
      failed: 'Recenze se nepodařilo načíst.',
      restFailed: 'Zbytek se nepodařilo načíst.',
      none: 'Zatím žádné recenze.',
      openWriter: 'Otevře, co tento potápěč napsal',
      openPlace: 'Otevře stránku místa',
      moreActions: 'Další akce s recenzí od {{who}}',
      sent: 'Hlášení odesláno. Podíváme se na to.',
      diver: {
        reviews_one: '{{count, figure}} recenze se slovy',
        reviews_few: '{{count, figure}} recenze se slovy',
        reviews_many: '{{count, figure}} recenze se slovy',
        reviews_other: '{{count, figure}} recenzí se slovy',
        gone: 'Tady už není co číst.',
        moreActions: 'Další akce s tímto potápěčem',
      },
      act: {
        report: 'Nahlásit recenzi',
        reportMeta: 'Přečte si to jen Ponor',
        block: 'Zablokovat potápěče',
        blockMeta: 'Co tento potápěč napíše, už neuvidíte',
        blockLine: 'Co tento potápěč napíše, už neuvidíte. Nedozví se to.',
        blockGuest: 'K zablokování potápěče potřebujete účet.',
        blockFailed: 'Potápěč není zablokovaný: server se nepodařilo kontaktovat.',
      },
      reportGone: 'Otevřete nahlášení znovu přímo z recenze.',
      reportHint: 'Jen s ní nesouhlasíte? Napište vlastní.',
      blocked: {
        title: 'Zablokovaní potápěči',
        line: 'Co píšou, nevidíte. Nedozvědí se to.',
        unblock: 'Odblokovat',
        unblockWho: 'Odblokovat {{who}}',
        failed: 'Neodblokováno: server se nepodařilo kontaktovat.',
        none: 'Nikoho neblokujete.',
        notLoaded: 'Seznam se nepodařilo načíst.',
        open: 'Otevře potápěče, které blokujete',
      },
      facts: {
        visibility: { high: 'viditelnost vysoká', average: 'viditelnost průměrná', low: 'viditelnost nízká' } satisfies Record<Visibility, string>,
        visibilityDistance: 'viditelnost {{distance}}',
        waves: { '0': 'klidná hladina', '1': 'malé vlny', '2': 'střední vlny', '3': 'velké vlny' } satisfies Record<ConditionLevel, string>,
        current: { '0': 'bez proudu', '1': 'slabý proud', '2': 'střední proud', '3': 'silný proud' } satisfies Record<ConditionLevel, string>,
        surge: { '0': 'bez vlnobití', '1': 'mírné vlnobití', '2': 'střední vlnobití', '3': 'silné vlnobití' } satisfies Record<ConditionLevel, string>,
        weather: {
          sunny: 'slunečno',
          cloudy: 'oblačno',
          overcast: 'zataženo',
          rainy: 'deštivo',
          windy: 'větrno',
          foggy: 'mlhavo',
        } satisfies Record<Weather, string>,
        boat: 'loď a výbava {{rating, figure}}',
        guides: 'průvodci {{rating, figure}}',
        safety: 'bezpečnost {{rating, figure}}',
        value: 'za ty peníze {{rating, figure}}',
        noDivesWith: 'bez zapsaného ponoru s nimi',
        divesWith_one: 'po {{count, figure}} ponoru s nimi',
        divesWith_few: 'po {{count, figure}} ponorech s nimi',
        divesWith_many: 'po {{count, figure}} ponoru s nimi',
        divesWith_other: 'po {{count, figure}} ponorech s nimi',
      },
    },

    report: {
      action: { site: 'Nahlásit lokalitu', center: 'Nahlásit centrum' },
      guestLine: 'Hlásí přihlášení potápěči.',
      head: 'Hlášení čte jen Ponor a podíváme se na každé.',
      whatsWrong: 'Co je špatně',
      reason: { offensive: 'Urážlivé', spam: 'Spam nebo reklama', personal: 'Osobní údaje', other: 'Něco jiného' },
      factsHint: 'Nesedí údaje — špendlík, hloubka? Navrhněte raději opravu.',
      send: 'Odeslat hlášení',
      nothing: 'Vyberte, co je špatně, ať je co odeslat.',
      needsNote: 'Napište do poznámky, o co jde, ať je co odeslat.',
      noteNeeded: 'povinné',
      off: 'Hlášení máte vypnutá. Pokud je tu něco špatně, napište na {{address}}.',
      gone: 'Toto místo už v komunitním katalogu není, takže není co nahlásit.',
    },

    /** The diver's own gear (#58): what an item with neither name nor known type is called. */
    gear: {
      untitled: 'Kus výbavy',
      newHeading: 'Nový kus výbavy',
      editHeading: 'Upravit kus výbavy',
      name: 'Název',
      type: 'Typ',
      add: 'Přidat kus',
      save: 'Uložit kus',
      refusal: 'Vyplňte název nebo typ.',
      usedOn_one: 'Použito na {{count, figure}} ponoru',
      usedOn_few: 'Použito na {{count, figure}} ponorech',
      usedOn_many: 'Použito na {{count, figure}} ponoru',
      usedOn_other: 'Použito na {{count, figure}} ponorech',
      retire: 'Vyřadit kus',
      retireNote_one: 'Zmizí z formuláře ponoru a zůstane u {{count, figure}} ponoru, kde byl s vámi.',
      retireNote_few: 'Zmizí z formuláře ponoru a zůstane u {{count, figure}} ponorů, kde byl s vámi.',
      retireNote_many: 'Zmizí z formuláře ponoru a zůstane u {{count, figure}} ponoru, kde byl s vámi.',
      retireNote_other: 'Zmizí z formuláře ponoru a zůstane u {{count, figure}} ponorů, kde byl s vámi.',
      retiredSince: 'Vyřazeno {{date}}',
      retiredOn_one: 'Vyřazeno {{date}} · na {{count, figure}} ponoru',
      retiredOn_few: 'Vyřazeno {{date}} · na {{count, figure}} ponorech',
      retiredOn_many: 'Vyřazeno {{date}} · na {{count, figure}} ponoru',
      retiredOn_other: 'Vyřazeno {{date}} · na {{count, figure}} ponorech',
      retiredLine: '{{figures}} — formulář ponoru ho už nenabízí.',
      unretire: 'Vrátit do používání',
      delete: 'Smazat kus',
      deleteNote: 'Žádný ponor ho nemá, takže může zmizet úplně.',
      deleteTitle: 'Smazat tento kus výbavy?',
      deleteBody: 'Zmizí z vaší výbavy. Tohle nejde vzít zpět.',
      saveFailed: 'Kus výbavy se nepodařilo uložit. Zkuste to znovu.',
      deleteFailed: 'Kus výbavy se nepodařilo smazat. Zkuste to znovu.',
      notFound: 'Ten kus výbavy se nepodařilo najít — možná byl smazán.',
    },

    certification: {
      untitled: 'Certifikace',
      cardNumber: 'č. {{number}}',
      issued: 'vydáno {{date}}',
      /** *Platí do* / *platnost skončila* rather than a verb agreeing with the card, so the
       * line reads the same whichever noun a diver has in mind. */
      expires: 'platí do {{date}}',
      expired: 'platnost skončila {{date}}',
      noExpiry: 'nevyprší',
      addHeading: 'Přidat certifikaci',
      editHeading: 'Upravit certifikaci',
      /** *Organizace*, not *agentura*: PADI and SSI call themselves agencies in English and
       * Czech divers say *organizace*. */
      agency: 'Organizace',
      course: 'Kurz',
      cardNumberLabel: 'Číslo karty',
      issuedLabel: 'Vydáno',
      expiresLabel: 'Platí do',
      neverExpires: 'Nevyprší',
      empty: 'Vyplňte aspoň jeden údaj — organizaci, kurz, číslo karty nebo datum.',
      save: 'Uložit certifikaci',
      saveFailed: 'Certifikaci se nepodařilo uložit. Zkuste to znovu.',
      deleteLabel: 'Smazat certifikaci',
      deleteTitle: 'Smazat tuto certifikaci?',
      deleteBody: 'Zmizí z vaší peněženky. Tohle nejde vzít zpět.',
      deleteFailed: 'Certifikaci se nepodařilo smazat. Zkuste to znovu.',
      notFound: 'Tu certifikaci se nepodařilo najít — možná byla smazána.',
    },

    /** *Spotřeba* is feminine, hence *klesla* / *stoupla*. Neutral verbs: the figure moved,
     * and the app does not grade a diver's breathing. */
    trend: {
      steady: 'beze změny',
      down: 'klesla z {{before}}',
      up: 'stoupla z {{before}}',
    },

    stats: {
      title: 'Statistiky',
      rmvWindow_one: 'Průměr z posledního {{count, figure}} ponoru se zaznamenaným plynem.',
      rmvWindow_few: 'Průměr z posledních {{count, figure}} ponorů se zaznamenaným plynem.',
      rmvWindow_many: 'Průměr z posledních {{count, figure}} ponoru se zaznamenaným plynem.',
      rmvWindow_other: 'Průměr z posledních {{count, figure}} ponorů se zaznamenaným plynem.',
      groupGas: 'Plyn',
      dives: 'Ponory',
      underwater: 'Pod vodou',
      deepest: 'Nejhlubší',
      sites: 'Lokality',
      countries: 'Země',
      rmv: 'RMV',
      trend: 'Trend',
      allTime: 'Celkově',
      avgDepth: 'Prům. hloubka',
      byBand: 'Ponory podle hloubky',
      byCountry: 'Ponory podle zemí',
      since: 'od {{date}}',
      lastDiveToday: 'poslední ponor dnes',
      lastDiveYesterday: 'poslední ponor včera',
      lastDiveDaysAgo_one: 'poslední ponor před {{count, figure}} dnem',
      lastDiveDaysAgo_few: 'poslední ponor před {{count, figure}} dny',
      lastDiveDaysAgo_many: 'poslední ponor před {{count, figure}} dne',
      lastDiveDaysAgo_other: 'poslední ponor před {{count, figure}} dny',
      countryDives_one: 'ponor',
      countryDives_few: 'ponory',
      countryDives_many: 'ponoru',
      countryDives_other: 'ponorů',
      noMaxDepth_one: '{{count, figure}} ponor nemá zapsanou max. hloubku.',
      noMaxDepth_few: '{{count, figure}} ponory nemají zapsanou max. hloubku.',
      noMaxDepth_many: '{{count, figure}} ponoru nemá zapsanou max. hloubku.',
      noMaxDepth_other: '{{count, figure}} ponorů nemá zapsanou max. hloubku.',
      noCountry_one:
        '{{count, figure}} ponor zatím nemá zemi. Země pocházejí z lokalit ve sdíleném katalogu.',
      noCountry_few:
        '{{count, figure}} ponory zatím nemají zemi. Země pocházejí z lokalit ve sdíleném katalogu.',
      noCountry_many:
        '{{count, figure}} ponoru zatím nemá zemi. Země pocházejí z lokalit ve sdíleném katalogu.',
      noCountry_other:
        '{{count, figure}} ponorů zatím nemá zemi. Země pocházejí z lokalit ve sdíleném katalogu.',
      /** Screen-reader label of one depth-band row: the range, then its dive count. */
      bandRow: '{{range}}: {{dives}}',
      nothingLogged: 'Zatím není co počítat. Zaznamenejte ponor a tohle se vyplní samo.',
      countriesUnknown:
        'Země pocházejí z lokalit ve sdíleném katalogu. Vyberte nebo přidejte lokalitu u ponoru a její země se sem započítá.',
      refresher: 'Od posledního ponoru uplynulo přes půl roku. Před dalším se vyplatí objednat opakovací kurz.',
      rmvSeries: 'Každý ponor, od nejstaršího po nejnovější: {{values}}',
    },

    unreadable: {
      logbook: 'Deník se nepodařilo otevřít. Zkuste aplikaci zavřít a znovu otevřít.',
      catalogue: 'Komunitní katalog se nepodařilo načíst. Zkuste aplikaci zavřít a znovu otevřít.',
      certifications: 'Certifikace se nepodařilo načíst. Zkuste to znovu.',
      gear: 'Výbavu se nepodařilo načíst. Zkuste to znovu.',
      openElsewhere: 'Ponor je otevřený v jiné záložce. Zavřete ji a deník se otevře tady.',
      newerVersion: 'Tento deník už otevřela novější verze Ponoru. Zkuste stránku načíst znovu za pár minut.',
    },

    linkPage: {
      confirmed: 'E-mail je potvrzený',
      passwordChanged: 'Heslo je změněné',
      signedIn: 'Jste přihlášeni a ponory se zálohují do tohoto účtu.',
      logbookElsewhere: 'Deník máte otevřený v jiné záložce. Pokračujte tam, nebo ji zavřete a deník se otevře tady.',
      failed: 'Odkaz nefunguje',
      usedSignedIn: 'Funguje jen jednou a už byl použitý, nebo vypršel. Přihlášeni jste i tak.',
      unreachable: 'Server neodpovídá',
      unreachableSub: 'Odkaz zatím zůstal nepoužitý. Zkontrolujte připojení a zkuste to znovu.',
      again: 'Zkusit znovu',
      turnedAway: 'Přihlášení neprošlo',
      turnedAwaySub:
        'Deník v druhé záložce patří jinému účtu a má v sobě neodeslané změny. Co s ním, rozhodnete v té záložce.',
    },

    rail: {
      fold: 'Sbalit menu',
      unfold: 'Rozbalit menu',
    },

    start: {
      mark: 'Ponor',
      opening: 'Otevírám váš deník…',
    },

    /** Co neúplnému ponoru chybí (#40, `domain/unfinished.ts`): krátká slova na štítku v seznamu
     * ponorů, dlouhá na kartě v detailu. */
    unfinished: {
      missing: 'Chybí: {{list}}',
      cardTitle: 'Doplnit, co chybí',
      /** Stránka *Doplnit* (`DiveFormScreen`, `mode="fill"`): nadpis, dva shluky a řádek, který ji
       * přepne na celý formulář. */
      fillHeading: 'Doplnit ponor #{{number}}',
      clusterMissing: 'Chybí',
      clusterUsual: 'Obvykle vyplňujete',
      fullForm: 'Otevřít celý formulář',
      fullFormNote: 'všechna pole tohoto ponoru',
      short: {
        site: 'lokalita',
        maxDepth: 'hloubka',
        duration: 'doba',
        startPressure: 'počáteční tlak',
        endPressure: 'konečný tlak',
        pressures: 'tlaky',
      },
      long: {
        site: 'lokalita',
        maxDepth: 'max. hloubka',
        duration: 'doba',
        startPressure: 'počáteční tlak',
        endPressure: 'konečný tlak',
        pressures: 'tlaky',
      },
    },

    dives: {
      title: 'Ponory',
      logDive: 'Zaznamenat ponor',
      /** §10 already wrote this one, in the entry about why a rule must never key on a display
       * string: *"the day it becomes `Další v pořadí`"*. */
      diveNumber: 'Ponor {{number}}',
      noMatches: 'Hledání neodpovídá žádný ponor.',
      dismiss: 'Zavřít zprávu',
      reorderFailed: 'Ten den se nepodařilo seřadit. Zkuste to znovu.',
      reorderNotApplied: 'Nelze seřadit — tento den se už řadí podle času vstupu.',
      settingsUnreadable:
        'Nastavení se nepodařilo přečíst — v číslech ponorů může chybět počet před Ponorem.',
      syncFailed:
        'Synchronizace se teď nezdařila. Vaše ponory jsou v bezpečí v telefonu — zkuste to znovu později.',
      dayStrip: '{{date}} · {{dives}}, bez časů',
      reorder: 'Seřadit',
      reorderDay: 'Seřadit {{date}}',
      done: 'Hotovo',
      doneReordering: 'Dokončit řazení {{date}}',
      moveUp: 'Posunout {{row}} nahoru',
      moveDown: 'Posunout {{row}} dolů',
      rowPosition: 'ponor {{index}} z {{total}}',
      rowPositionNamed: '{{site}} ({{position}})',
    },

    empty: {
      label: 'ZATÍM NIC ZAZNAMENÁNO',
      promise:
        'Ponor drží každý ponor v tomto telefonu a funguje i s lodí mimo signál.',
      reasonColour: 'barva je hloubka',
      reasonNothingElse: 'nic jiného v Ponoru barvu nemá',
      reasonLight:
        'červená mizí v {{shallow}}, modrá drží i za {{deep}} — škála sleduje světlo',
      action: 'Zaznamenat první ponor',
    },

    settings: {
      title: 'Nastavení',
      saveFailed: 'Nepodařilo se to uložit. Zkuste to znovu.',
      units: 'Jednotky',
      language: 'Jazyk',
      languageDevice: 'Zařízení',
      /** `Ponory před Ponorem` read as "dives before the dive" — see `locationGrantedNote`
       * for the collision. The label carries the noun and the caption carries the brand, once,
       * where "začali používat Ponor" can only mean the app. */
      divesBefore: 'Dřívější ponory',
      divesBeforeNote: 'Počet ponorů, než jste začali používat Ponor. Čísla ponorů začínají za nimi.',
      divesBeforeUnreadable: 'Uložený počet se nepodařilo přečíst. Napište ho znovu.',
      divesBeforeInvalid: 'Jen celé ponory, 0 a více — nic se neuložilo.',
      locationLabel: 'Přístup k poloze',
      locationUnread: 'Zjišťuji…',
      locationUnreachable: 'Nastavení se odsud nepodařilo otevřít — otevřete je sami a najděte Ponor.',
      locationRow: '{{label}}: {{status}}',
      locationGranted: 'Povoleno',
      /** **`Aplikace`, not `Ponor`** (M3n, owner's call): *ponor* is the common noun for a dive
       * as well as the app's name, so "Ponor může připnout ponor" reads as "the dive can pin a
       * dive". The brand steps aside in the one sentence where it collides with its own
       * subject. And `Nastavení systému` rather than bare `Nastavení`, for the reason the
       * English twin records — this sentence sits on a screen called *Nastavení*. */
      locationGrantedNote:
        'Aplikace může připnout nové místo tam, kde jste, a ukázat místa ve vašem okolí. Změníte to v Nastavení systému.',
      locationDenied: 'Nepovoleno',
      locationDeniedNote:
        'Ponor nesmí používat vaši polohu. iOS se zeptá jednou a nikdy víc, takže Nastavení je jediné místo, kde to jde změnit.',
      locationUndetermined: 'Zatím nedotázáno',
      /** `aplikace`, for `locationGrantedNote`'s reason: the sentence said *připnete ponor* until
       * #39. */
      locationUndeterminedNote:
        'Nikdo se zatím neptal — aplikace se zeptá, až poprvé připnete nové místo nebo klepnete na „Místa ve vašem okolí“ či „Vybrat z mapy“.',
      locationServicesOff: 'Polohové služby vypnuté',
      locationServicesOffNote:
        'Polohové služby jsou vypnuté pro celé zařízení, takže na něm nelze nic lokalizovat. Ten přepínač patří zařízení, ne Ponoru.',
      locationUnknown: 'Neznámo',
      locationUnknownNote: 'Ponor nedokázal zjistit, jak na tom jste. Nastavení to ukáže.',
      certificationsSection: 'Certifikace',
      addCertification: '+ Přidat certifikaci',
      addCertificationSpoken: 'Přidat certifikaci',
      editCertification: 'Upravit certifikaci {{name}}',
      gearSection: 'Moje výbava',
      addGear: '+ Přidat kus výbavy',
      addGearSpoken: 'Přidat kus výbavy',
      gearRetired: 'Vyřazené · {{count, figure}}',
      gearDives_one: '{{type}} · {{count, figure}} ponor',
      gearDives_few: '{{type}} · {{count, figure}} ponory',
      gearDives_many: '{{type}} · {{count, figure}} ponoru',
      gearDives_other: '{{type}} · {{count, figure}} ponorů',
      editGear: 'Upravit {{name}}',
      accountData: 'Účet a data',
      preferences: 'Předvolby',
      about: 'O aplikaci',
      notSignedIn: 'Nepřihlášeno',
      openAccountData: 'Otevřít účet a data',
      openPreferences: 'Otevřít předvolby',
      openCertifications: 'Otevřít certifikace',
      openGear: 'Otevřít moji výbavu',
      openAbout: 'Otevřít informace o aplikaci',
      adminSection: 'Správa',
      openAdmin: 'Otevřít správu',
      exportSection: 'Export dat',
      exportCsv: 'Exportovat jako CSV',
      exportJson: 'Exportovat jako JSON',
      exportContents:
        'Vaše ponory, certifikace, výbava a lokality a centra, která jste přidali.',
      exportFiles:
        'CSV má jeden řádek na ponor, ve vašich jednotkách, pro tabulkový editor. JSON obsahuje všechno přesně tak, jak je to uložené.',
      exportFailed: 'Export se nepodařilo připravit, takže se nic nezapsalo. Zkuste to znovu.',
      exportUnavailable: 'Toto zařízení neumí sdílet soubor, takže není kam ho poslat.',
      exportWaiting:
        'Deník se ještě stahuje z vašeho účtu. Soubor se připraví, až bude celý tady. Stránku můžete mezitím opustit.',
      exportReady: 'Export do {{format}} je připravený.',
      exportShare: 'Sdílet soubor',
      exportPart_one:
        'V tomto telefonu je jen část deníku: {{count, figure}} ponor. Zbytek se teď nepodařilo stáhnout z vašeho účtu, takže se nic nezapsalo. Zkuste to znovu.',
      exportPart_few:
        'V tomto telefonu je jen část deníku: {{count, figure}} ponory. Zbytek se teď nepodařilo stáhnout z vašeho účtu, takže se nic nezapsalo. Zkuste to znovu.',
      exportPart_many:
        'V tomto telefonu je jen část deníku: {{count, figure}} ponoru. Zbytek se teď nepodařilo stáhnout z vašeho účtu, takže se nic nezapsalo. Zkuste to znovu.',
      exportPart_other:
        'V tomto telefonu je jen část deníku: {{count, figure}} ponorů. Zbytek se teď nepodařilo stáhnout z vašeho účtu, takže se nic nezapsalo. Zkuste to znovu.',
      exportPartSignedOut_one:
        'V tomto telefonu je jen část deníku: {{count, figure}} ponor. Zbytek je ve vašem účtu, takže se nic nezapsalo. Stáhne se, když se přihlásíte.',
      exportPartSignedOut_few:
        'V tomto telefonu je jen část deníku: {{count, figure}} ponory. Zbytek je ve vašem účtu, takže se nic nezapsalo. Stáhne se, když se přihlásíte.',
      exportPartSignedOut_many:
        'V tomto telefonu je jen část deníku: {{count, figure}} ponoru. Zbytek je ve vašem účtu, takže se nic nezapsalo. Stáhne se, když se přihlásíte.',
      exportPartSignedOut_other:
        'V tomto telefonu je jen část deníku: {{count, figure}} ponorů. Zbytek je ve vašem účtu, takže se nic nezapsalo. Stáhne se, když se přihlásíte.',
      exportJustThisPart: 'Exportovat jen tuto část',

      importSection: 'Import dat',
      importLabel: 'Importovat ponory',
      /** `Aplikace`, not `Ponor` — `locationGrantedNote`'s reason, applied here because this
       * section's own row label already says *ponory*. */
      importFormats: 'Aplikace umí přečíst: {{formats}}.',
      /** Not "…už v deníku bylo": "bylo" agrees only with 0 or 5+, and a partial re-import (a
       * few dives already logged) is the mainline case, seen constantly with 1 ("byl") or 2–4
       * ("byly") already there. The fix drops the finite verb rather than reaching for
       * `_one`/`_few`/`_many` (`accountDeletedSites`' own machinery, further down in this
       * file) — that machinery earns its keep where a sentence truly needs agreement; this one
       * can simply avoid needing it. */
      importDone: 'Naimportováno {{imported}}, {{alreadyThere}} už ve vašem deníku.',
      importUnrecognised: 'Nepodařilo se rozpoznat: {{files}}. Zkontrolujte, že jste vybrali správné soubory.',
      importFailed: 'Nepodařilo se přečíst: {{files}}.',
      importUnwritable: 'Nepodařilo se uložit: {{files}}. Zkuste to znovu.',
      importUnexpected: 'Import se nepodařilo dokončit, takže se nic nezapsalo. Zkuste to znovu.',
      importUnavailable: 'Na tomto zařízení není k dispozici výběr souborů.',

      contactUs: 'Napište nám',
      helpNote: 'Dotazy, potíže nebo něco v katalogu, co tam nemá být.',
      privacy: 'Soukromí',
      openPrivacy: 'Otevřít Soukromí na webu',
      privacyUrl: 'https://ponor.app/cs/privacy',
      version: 'Verze',

      destructiveSection: 'Mazání',
      destructiveNote:
        'Nejdřív si deník vyexportujte — dvě tlačítka nad tímto vám ho vydají. Ani jedno z toho nejde vzít zpět.',
      startOver: 'Začít znovu',
      startOverTitle: 'Začít znovu?',
      startOverBody:
        'Každý ponor, certifikace i kus výbavy se smažou a s nimi i to, co jste si na sdílených místech změnili jen pro sebe — tady, ve vašem účtu i ve vašich dalších zařízeních. Účet vám zůstane a zůstanou i lokality a centra, která jste přidali. Nejde to vzít zpět.',
      startOverDone: 'Váš deník je prázdný — tady i ve vašem účtu.',
      deleteAccount: 'Smazat účet',
      deleteAccountTitle: 'Smazat váš účet?',
      deleteAccountBody:
        'Váš účet a všechno v něm — ponory, certifikace, výbava i místa, která jste si nechali pro sebe nebo jsme je nepřidali — se nenávratně smaže, ve všech zařízeních. Lokality a centra, která jste sdíleli, zůstanou v komunitním katalogu, i ta, která jsou ještě v kontrole. Nejde to vzít zpět.',
      accountDeleted: 'Váš účet je smazaný a s ním i jeho deník.',
      /** All four forms. *Lokalita* is feminine, so the verb and the relative pronoun move
       * with the count as well as the noun — `account.adopted`'s own rule. */
      accountDeletedSites_one:
        'V komunitním katalogu zůstává {{count, figure}} lokalita, kterou jste přidali.',
      accountDeletedSites_few:
        'V komunitním katalogu zůstávají {{count, figure}} lokality, které jste přidali.',
      accountDeletedSites_many:
        'V komunitním katalogu zůstává {{count, figure}} lokality, které jste přidali.',
      accountDeletedSites_other:
        'V komunitním katalogu zůstává {{count, figure}} lokalit, které jste přidali.',
      /** *Centrum* is neuter, and declines differently again. */
      accountDeletedCentres_one:
        'V komunitním katalogu zůstává {{count, figure}} centrum, které jste přidali.',
      accountDeletedCentres_few:
        'V komunitním katalogu zůstávají {{count, figure}} centra, která jste přidali.',
      accountDeletedCentres_many:
        'V komunitním katalogu zůstává {{count, figure}} centra, která jste přidali.',
      accountDeletedCentres_other:
        'V komunitním katalogu zůstává {{count, figure}} center, která jste přidali.',
    },

    common: {
      cancel: 'Zrušit',
      delete: 'Smazat',
      close: 'Zavřít',
      open: 'Otevřít {{name}}',
      ok: 'OK',
    },

    keys: {
      done: 'Hotovo',
      previous: 'Předchozí pole',
      next: 'Další pole',
    },

    /** **A way out names a destination only when the screen has exactly one way in** (M3k) — see
     * `en.ts` for why three of the five destinations here became one act. Czech gains something
     * English does not from the change: *Zpět na lokality* declines the noun, so each of the three
     * carried a case as well as a claim, and the bare *Zpět* carries neither. */
    back: {
      any: '‹ Zpět',
      anyLabel: 'Zpět',
      cancel: '‹ Zrušit',
      cancelLabel: 'Odejít bez uložení',
    },

    suggest: {
      buddy: 'Vaši buddy',
      guide: 'Vaši průvodci',
      head: {
        site: 'Co změníte, uvidíte hned.',
        center: 'Co změníte, uvidíte hned.',
      },
      headGuest: 'Změny uvidíte jen vy, v tomto telefonu. Navrhnout je všem můžete po přihlášení.',
      whoSees: 'Kdo uvidí vaše změny',
      sharing: {
        suspended: 'Sdílení máte vypnuté, takže co přidáte nebo změníte, vidíte jen vy. Pokud jde podle vás o omyl, napište na {{address}}.',
        site: {
          everyone: 'Ostatní je uvidí, až je přijmeme. Odešle se jen to, co změníte, a vaše poznámka.',
          onlyMe: 'Uvidíte je jen vy. Nic se neodešle a ostatním lokalita zůstane, jak je.',
        },
        center: {
          everyone: 'Ostatní je uvidí, až je přijmeme. Odešle se jen to, co změníte, a vaše poznámka.',
          onlyMe: 'Uvidíte je jen vy. Nic se neodešle a ostatním centrum zůstane, jak je.',
        },
      },
      note: 'Poznámka',
      noteHint: 'čte ji jen Ponor',
      was: 'původně {{value}}',
      send: 'Odeslat návrh',
      saveMine: 'Uložit pro sebe',
      nothing: 'Něco změňte nebo napište poznámku, ať je co odeslat.',
      nothingMine: 'Něco změňte, ať je co uložit.',
      sent: {
        site: 'Návrh odeslán. Děkujeme — změnu vidíte hned, ostatní ji uvidí, až ji přijmeme.',
        center: 'Návrh odeslán. Děkujeme — změnu vidíte hned, ostatní ji uvidí, až ji přijmeme.',
      },
      saved: {
        site: 'Uloženo pro vás. Ostatní lokalitu vidí dál tak, jak byla.',
        center: 'Uloženo pro vás. Ostatní centrum vidí dál tak, jak bylo.',
      },
      reported: {
        site: 'Hlášení odesláno. Děkujeme — podíváme se na to.',
        center: 'Hlášení odesláno. Děkujeme — podíváme se na to.',
      },
      savedNotQueued: 'Uloženo pro vás. Návrh se neodeslal — stiskněte znovu Odeslat návrh.',
    } satisfies Record<InlineSuggestedField, string> & Record<string, unknown>,

    /** Vlastní verze veřejného místa (#55) — viz `en.ts`. */
    ownVersion: {
      yours: 'vaše verze',
      waiting: 'vaše verze · čeká na schválení',
      positionYours: 'vaše poloha',
      positionWaiting: 'vaše poloha · čeká na schválení',
      field: '{{field}} · vaše verze',
      fieldWaiting: '{{field}} · vaše verze · čeká na schválení',
      hidden: '(skryto)',
      hiddenHeard: '{{field}}, skryto',
      public: 'Veřejná verze',
      publicValue: 'veřejně {{value}}',
      publicPosition: 'veřejně {{position}} · {{distance}} odtud',
      usePublic: 'Použít veřejnou verzi',
    },

    /** Vysvětlivky z issue #46 — viz `en.ts`. */
    info: {
      close: 'Zavřít',
      where: 'Kde to najdete',
      ponor: 'Co s tím Ponor udělá',
      thisDive: 'Tento ponor',
      why: 'Proč na tom záleží',
      about: 'Vysvětlení: {{label}}',
      howWorkedOut: 'Ukáže, jak se počítá',
      field: {
        timeIn: {
          lead: 'Kdy jste šli pod vodu.',
          where: 'Log ponoru v počítači, nebo hodinky.',
          ponor: 'Seřadí podle něj ponory jednoho dne a spočítá čas výstupu a povrchový interval od předchozího ponoru.',
        },
        avgDepth: {
          lead: 'Průměr vaší hloubky za celý ponor — ne polovina té maximální.',
          where: 'Log ponoru v počítači. Hloubkoměr ji neukáže.',
          ponor: 'Se spotřebou plynu a dobou ponoru z ní vyjde vaše RMV.',
        },
        pressure: {
          lead: 'Jak plná byla láhev, když jste šli do vody, a když jste vylezli.',
          where: 'Manometr, nebo sonda počítače — v barech.',
          ponor: 'S objemem láhve z něj vyjde spotřeba plynu v litrech, s průměrnou hloubkou a dobou ponoru i RMV.',
        },
        cylinder: {
          lead: 'Objem láhve je, kolik vody by se do ní vešlo: 12 l, 15 l — nebo AL80, běžná hliníková, asi 11 l.',
          where: 'Je vyražený na hrdle láhve. Nebo se zeptejte v centru.',
          ponor: 'Převádí bary na litry. <i>Neuvedeno</i> je v pořádku: Ponor pak neukáže litry ani RMV. Když ho u nového ponoru necháte být, Ponor předpokládá objem, jaký tam centra obvykle půjčují, a označí ho ≈.',
        },
        gas: {
          lead: 'Co jste dýchali. Vzduch má 21 % kyslíku, nitrox víc.',
          where: 'Štítek z analyzátoru, který podepisujete při převzetí láhve.',
          ponor: 'Z podílu kyslíku spočítá MOD směsi — nejhlubší místo, kam ji smíte vzít — a podíl dusíku.',
        },
        visibility: {
          lead: 'Jak daleko jste viděli. Pokud znáte metry, zapište je i do <i>Dohlednosti</i>.',
          steps: {
            high: 'Asi 20 m a víc.',
            average: 'Asi 10 až 20 m.',
            low: 'Pod 10 m — drželi jste se u parťáka.',
          },
        },
        waves: {
          lead: 'Hladina tam, kde jste vstupovali a vystupovali.',
          steps: {
            '0': 'Zrcadlo, nebo jen čeření.',
            '1': 'Asi do půl metru, snadný vstup.',
            '2': 'Půl metru až metr a půl, loď se houpe.',
            '3': 'Přes metr a půl, návrat na loď je těžký.',
          },
        },
        current: {
          lead: 'Voda tekoucí jedním směrem, pod hladinou.',
          steps: {
            '0': 'Stojatá voda.',
            '1': 'Proti němu se dalo snadno plavat.',
            '2': 'Museli jste kopat, abyste zůstali na místě.',
            '3': 'Proti němu se plavat nedalo — nechali jste se unášet, nebo jste se drželi.',
          },
        },
        surge: {
          lead: 'Vlny, které vás na mělčině houpou sem a tam.',
          steps: {
            '0': 'Nic s vámi nehýbalo.',
            '1': 'Trochu vás to kolébalo.',
            '2': 'Posouvalo vás to asi o metr sem a tam.',
            '3': 'Těžko se dalo držet dál od skal nebo útesu.',
          },
        },
        weighting: {
          lead: 'Jak vám seděla zátěž na bezpečnostní zastávce, ke konci ponoru.',
          ponor: 'Zátěž se převezme do dalšího ponoru; tohle vám řekne, jestli ji změnit.',
          steps: {
            under: 'Museli jste se snažit zůstat dole.',
            good: 'Na zastávce jste se vznášeli s trochou vzduchu v žaketu.',
            over: 'Potřebovali jste v žaketu hodně vzduchu.',
          },
        },
      },
      working: {
        timeIn: 'čas vstupu',
        duration: 'doba ponoru',
        surfaced: 'ponor #{{number}} skončil · {{timeIn}} + {{duration}}',
        surfacedOn: 'ponor #{{number}} skončil {{date}} · {{timeIn}} + {{duration}}',
        surfacedPrevious: 'předchozí ponor skončil · {{timeIn}} + {{duration}}',
        surfacedPreviousOn: 'předchozí ponor skončil {{date}} · {{timeIn}} + {{duration}}',
        wentIn: 'tento ponor začal',
        size: 'objem láhve',
        gasUsedOne: 'spotřeba plynu · {{working}}',
        gasUsedAll: 'spotřeba plynu · všechny láhve',
        gasUsedSome: 'spotřeba plynu · započtené láhve: {{counted}}/{{all}}',
        ambient: 'v průměrné hloubce {{depth}} · {{avg}} ÷ 10 + 1',
        oxygenIn: 'kyslík · {{mix}}',
        reaches: 'kde dosáhne {{limit}} · {{limit}} ÷ {{fraction}}',
        oxygen: 'kyslík',
        helium: 'helium',
      },
      computed: {
        timeOut: {
          lead: 'Kdy jste vylezli: čas vstupu plus doba ponoru.',
        },
        surfaceInterval: {
          lead: 'Jak dlouho jste byli na povrchu od předchozího ponoru.',
          why: 'Dusík z předchozího ponoru z vás ještě odchází; čím kratší interval, tím víc ho tento ponor měl na startu.',
          note: 'Potřebuje čas vstupu u obou ponorů.',
        },
        gasUsed: {
          lead: 'Kolik plynu jste vydýchali, v litrech, jak by byl na hladině.',
          twinset: 'Dvojče počítá obě láhve: × 2.',
        },
        rmv: {
          lead: 'Kolik vydýcháte za minutu, přepočteno na hladinu — aby šly porovnat ponory v různých hloubkách a naplánovat plyn na další.',
          ambientNote: '{{pressure}} je tlak ve vaší průměrné hloubce: 1 bar vzduchu a 1 bar na každých 10 m vody.',
        },
        mod: {
          lead: 'Nejhlubší místo, kam tuto směs smíte vzít: hlouběji překročí kyslík 1,4 bar, limit, který učí většina agentur.',
        },
        n2: {
          lead: 'Podíl dusíku ve směsi — na něm závisí, jak dlouho smíte zůstat bez dekompresních zastávek.',
        },
      },
      assumed: 'Objem je předpoklad: {{size}}, {{source}}. Vyberte v Upravit láhev, se kterou jste se potápěli, a číslo bude přesné.',
    },

    /**
     * **A field name interpolated into a sentence stays in the nominative**, and that is a
     * deliberate compromise rather than an oversight. *Vymazat Max. hloubka* wants the
     * accusative *Max. hloubku*, and getting it would need a second, cased form of every one of
     * these forty labels — a table Czech would have to keep in step with the nominative one for
     * the sake of a few screen-reader strings. Czech interfaces do exactly this, and a screen
     * reader announcing the label unchanged is what lets a diver match what they heard to the
     * row they are on.
     */
    field: {
      labelValue: '{{label}}: {{value}}',
      labelValueAbout: '{{label}}: přibližně {{value}}',
      labelCarried: '{{label}}, převzato',
      labelValueCarried: '{{label}}: {{value}}, převzato',
      clear: 'Vymazat {{label}}',
      clearCarried: 'Vymazat převzaté {{label}}',
      fillWith: 'Vyplnit {{label}} hodnotou {{value}}',
      cleared: 'Nevyplněno · vymazáno',
      clearedSpoken: 'vymazáno',
      expand: 'Rozbalit {{title}}',
      collapse: 'Sbalit {{title}}',
      date: 'Datum',
      site: 'Lokalita',
      centre: 'Centrum',
      entry: 'Vstup',
      salinity: 'Slanost',
      waterBody: 'Vodní plocha',
      fromWaterBody: 'podle vodní plochy',
      country: 'Země',
      website: 'Web',
      description: 'Popis',
      address: 'Adresa',
      phone: 'Telefon',
      email: 'E-mail',
      openingHours: 'Otevírací doba',
      services: 'Služby',
      agencies: 'Výcvikové agentury',
      siteTypes: 'Typ lokality',
      onThisDive: 'Na tomto ponoru',
      anyThatApply: 'vše, co platí',
      otherFeatures: '+ Další typy',
      features: '+ Typy lokalit',
      notListedHere: 'Lokalita je neuvádí',
      course: 'Kurz',
      instructor: 'Instruktor',
      nightAfterSunset: 'Noc: po západu slunce, {{time}}',
      nightBeforeSunrise: 'Noc: před východem slunce, {{time}}',
      fromTheSite: 'z lokality',
      siteWaysIn: 'vstupy lokality',
      suitableFor: 'Vhodné pro',
      wreckName: 'Název vraku',
      wreckSunkYear: 'Rok potopení',
      wreck: 'Vrak',
      agenciesShort: 'Agentury',
      altName: 'Jiný název',
      altNames: 'Jiné názvy',
      siteDepth: 'Hloubka lokality',
      altitude: 'Nadmořská výška',
      /** *Čas vstupu* / *Čas výstupu*, agreeing with `field.entry` above — the water is what a
       * diver goes into and comes out of, and *Začátek* / *Konec* would name the clock instead. */
      timeIn: 'Čas vstupu',
      timeOut: 'Čas výstupu',
      surfaceInterval: 'Povrchový interval',
      maxDepth: 'Max. hloubka',
      avgDepth: 'Prům. hloubka',
      duration: 'Doba ponoru',
      cylinder: 'Láhev',
      cylinderNumbered: 'Láhev {{number}}',
      cylinders: 'Láhve',
      gas: 'Plyn',
      pressure: 'Tlak',
      assumed: 'předpoklad',
      notSpecified: 'Neuvedeno',
      material: 'Materiál',
      /** A cylinder's water capacity in litres, which Czech divers call its *objem*. */
      size: 'Objem',
      configuration: 'Konfigurace',
      workingPressure: 'Provozní tlak',
      startPressure: 'Počáteční tlak',
      endPressure: 'Konečný tlak',
      startPressureOf: '{{cylinder}} – počáteční tlak',
      endPressureOf: '{{cylinder}} – konečný tlak',
      /** *Spotřeba* is the bar used; *Spotřeba plynu* the litres. Same noun, two quantities,
       * exactly as English's *Used* and *Gas used* are. */
      used: 'Spotřeba',
      mod: 'MOD',
      gasUsed: 'Spotřeba plynu',
      rmv: 'RMV',
      weather: 'Počasí',
      waterTemp: 'Teplota vody',
      airTemp: 'Teplota vzduchu',
      /** The judged scale is *viditelnost*; the measured distance is *dohlednost*, which is the
       * meteorological term for exactly that and the only word that still means the right thing
       * when the row is read on its own. */
      visibility: 'Viditelnost',
      visibilityDistance: 'Dohlednost',
      waves: 'Vlny',
      current: 'Proud',
      surge: 'Vlnobití',
      suit: 'Oblek',
      suitThickness: 'Tloušťka obleku',
      /** The dive form's *My gear* section (#58). *Přidat* alone on the last tile: the grid's own label
       * already says what is added, and *Přidat kus* would wrap in a third of a row. */
      gear: 'Moje výbava',
      gearNote: 'co jste měli s sebou',
      gearAdd: 'Přidat',
      gearRetired: 'vyřazeno',
      gearEmpty: 'Vaše automatika, počítač, svítilna … Přidejte je jednou a u každého ponoru jen označte, co jste měli s sebou.',
      gearAddFirst: '+ Přidat výbavu',
      /** The lead itself is *zátěž*; how it felt is *vyvážení*, which is what a diver says about
       * being over- or under-weighted. */
      weights: 'Zátěž',
      weighting: 'Vyvážení',
      buddy: 'Buddy',
      guide: 'Průvodce',
      title: 'Název',
      notes: 'Poznámky',
      rating: 'Hodnocení',
      /** *Importováno z* — příčestí, ne podstatné jméno: řádek říká, odkud se ponor do aplikace
       * dostal, ne že by ho počítač vlastnil. *Ponor* se sem záměrně nedostal (§ M3n): věta o
       * ponoru se jménem aplikace uvnitř čte dvojznačně, a tady není potřeba ani jedno. */
      importedFrom: 'Importováno z',
    },

    group: {
      dateTime: 'Datum a čas',
      siteCentre: 'Lokalita a centrum',
      depthDuration: 'Hloubka a doba',
      timesDepth: 'Časy a hloubka',
      gas: 'Plyn a láhve',
      conditions: 'Podmínky',
      waterEntry: 'Voda a vstup',
      equipment: 'Vybavení',
      equipmentPeople: 'Vybavení a lidé',
      people: 'Lidé',
      notes: 'Poznámky',
      onThisDive: 'Na tomto ponoru',
      notesRating: 'Poznámky a hodnocení',
      /** *Hloubkový profil* is what Czech dive computers and their software call this curve,
       * so it is the term a diver already reads it under. Deliberately not *Průběh ponoru*,
       * the natural prose phrase: it is a description rather than a name, and it would put
       * *ponor* — which is also the app's own name — into a label about a dive, the collision
       * M3n went through this file removing. */
      profile: 'Hloubkový profil',
    },

    /**
     * Kdo je potápěč pro ostatní (#147): uživatelské jméno, které má každý účet, a jméno, které si
     * potápěč může dát. Dva řádky v *Účet a data* a dvě stránky za nimi.
     */
    names: {
      name: 'Jméno',
      username: 'Uživatelské jméno',
      saveName: 'Uložit jméno',
      saveUsername: 'Uložit uživatelské jméno',
      nameCaption: 'Ostatní potápěči ho uvidí vedle vašeho uživatelského jména. Nemusí to být vaše skutečné jméno.',
      usernameCaption:
        'Uživatelské jméno vidí ostatní potápěči, vaši e-mailovou adresu nikdy. Písmena a–z, číslice, tečky a podtržítka, 3 až 20 znaků.',
      taken: 'Tohle uživatelské jméno už má jiný potápěč. Zvolte jiné.',
      invalid: 'Jen písmena a–z, číslice, tečky a podtržítka.',
      short: 'Uživatelské jméno potřebuje aspoň 3 znaky.',
      dots: 'Tečka ani podtržítko nesmí být na začátku, na konci ani dvakrát za sebou.',
      nameInvalid: 'Jméno potřebuje písmeno nebo číslici a nesmí v něm být @.',
      saveFailed: 'Nepodařilo se uložit. Zkuste to znovu.',
      openName: 'Změnit jméno',
      openUsername: 'Změnit uživatelské jméno',
    },

    /** M3m. *Zahodit* rather than *Smazat*: nothing is being removed from the logbook — what is
     * half-written was never in it — and the delete dialogs say *Smazat* about rows that really are.
     * The cancel slot says *Pokračovat v úpravách* rather than *Zrušit*, for the reason the English
     * pair records: this dialog is reached by pressing something already called *Zrušit*. */
    discard: {
      title: {
        dive: 'Zahodit tento ponor?',
        site: 'Zahodit tuto lokalitu?',
        center: 'Zahodit toto centrum?',
        gear: 'Zahodit tento kus výbavy?',
        certification: 'Zahodit tuto certifikaci?',
        report: 'Zahodit toto hlášení?',
        name: 'Zahodit toto jméno?',
        username: 'Zahodit toto uživatelské jméno?',
      },
      body: 'Co jste vyplnili, se neuloží.',
      editTitle: 'Zahodit změny?',
      editBody: {
        dive: 'Ponor zůstane tak, jak byl.',
        site: 'Lokalita zůstane tak, jak byla.',
        center: 'Centrum zůstane tak, jak bylo.',
        gear: 'Kus výbavy zůstane tak, jak byl.',
        certification: 'Certifikace zůstane tak, jak byla.',
        report: 'Hlášení zůstane tak, jak bylo.',
        name: 'Jméno zůstane tak, jak bylo.',
        username: 'Uživatelské jméno zůstane tak, jak bylo.',
      },
      confirm: 'Zahodit',
      keep: 'Pokračovat v úpravách',
    },

    /**
     * Popisky nad odečtem z křivky (`DepthProfile`). *Hloubka* je hloubka v jednom okamžiku
     * křivky, ne maximum ani průměr ponoru — ty mají svoje názvy o jmenný prostor vedle.
     * *Spotřeba* je okamžitá spotřeba v okně, kterou aplikace nikde jinde jako řádek neukazuje;
     * *Plyn* by tu bylo o látce, ne o tom, kolik jí jde za minutu. Jednotky sem nepatří, ty umí
     * `format/units.ts`.
     */
    profile: {
      depth: 'Hloubka',
      gas: 'Spotřeba',
    },

    form: {
      headingNewDive: 'Nový ponor',
      headingEditDive: 'Upravit ponor',
      saveDive: 'Uložit ponor',
      /** `{{from}}` is either `#6` or `form.lastDive` below, and both stand in the genitive
       * after *z* — which is why the fallback is written *posledního ponoru* rather than as a
       * nominative phrase this sentence would then govern wrongly. */
      carriedFrom: 'Převzato z {{from}} — cokoli z toho můžete vymazat',
      lastDive: 'posledního ponoru',
      notSet: 'Nevyplněno',
      placeDownloading: 'Stahuje se…',
      /** Dva klíče kvůli rodu: *lokalita* se doplní sama, *centrum* samo. */
      siteFillsIn: 'Doplní se sama.',
      centreFillsIn: 'Doplní se samo.',
      sitesDownloadFailed: 'Lokality se nepodařilo stáhnout. Ponor to za chvíli zkusí znovu.',
      centresDownloadFailed: 'Centra se nepodařilo stáhnout. Ponor to za chvíli zkusí znovu.',
      positionServicesOff:
        'Polohové služby jsou pro toto zařízení vypnuté. Zapněte je, abyste mohli místo připnout.',
      positionDenied:
        'Ponor nesmí používat vaši polohu. Povolte ji v Nastavení zařízení a klepněte znovu.',
      positionTimedOut: 'Trvalo to příliš dlouho. Zkuste to znovu tam, kde je víc oblohy.',
      positionImprecise:
        'Poloha vyšla přesná jen asi na {{metres, figure}} m — na připnutí lokality je to příliš hrubé. Zkuste to znovu tam, kde je víc oblohy.',
      positionFailed: 'Polohu se nepodařilo zjistit. Zkuste to za chvíli znovu.',
      ratingLevel: '{{label}}: {{level}} z {{max}}',
      saveFailed: 'Tento ponor se nepodařilo uložit. Zkuste to znovu.',
      missingDive: 'Ten ponor se nepodařilo najít — možná byl smazán.',
      onThisPhoneOnly: 'jen v tomto telefonu',
      didYouMean: 'Nemysleli jste „{{name}}“?',
      dateInvalid: 'Zadejte skutečné datum (RRRR-MM-DD).',
      unknownOption:
        'Tato hodnota pochází z novější verze Ponoru. Ukládá se tak, jak je — nahradíte ji výběrem některé z možností.',
      outOfScale:
        '{{value, figure}} není žádná z těchto možností. Ukládá se tak, jak je — nahradíte ji klepnutím na některou.',
      gasKind: { air: 'Vzduch', nitrox: 'Nitrox', trimix: 'Trimix' },
      /** *Láhev* is feminine, so the chip that stands for one says *Jiná*. */
      sizeOther: 'Jiná',
      /** The country table holds nominatives only, so the caption is worded to take one:
       * *obvyklá v zemi Chorvatsko* rather than a locative (*v Chorvatsku*) for every country. */
      usualIn: 'obvyklá v zemi {{country}}',
      usualSize: 'obvyklý objem',
      assumedHelp:
        'Předpoklad: láhev, kterou tu půjčuje většina center. Ťukněte na tu, se kterou jste se potápěli — objem je vyražený na hrdle.',
      cylinderRole: 'Účel',
      addCylinder: '+ Přidat láhev',
      recentSetups: 'Nedávné sestavy',
      removeCylinder: 'Odebrat',
    },

    detail: {
      edit: 'Upravit',
      notFound: 'Ponor nenalezen.',
      downloading: 'Stahuji deník…',
      notReached: 'Tento ponor tu není a ve vašem účtu se teď nedá hledat. Aplikace to za chvíli zkusí znovu.',
      signedOut: 'Tento ponor tu není. Přihlaste se a zkusíme ho najít ve vašem účtu.',
      deleteLabel: 'Smazat ponor',
      deleteTitle: 'Smazat tento ponor?',
      deleteBody: 'Zmizí z vašeho deníku. Tohle nejde vzít zpět.',
      deleteFailed: 'Tento ponor se nepodařilo smazat. Zkuste to znovu.',
      moreActions: 'Další akce',
      recordTitle: 'Ponor #{{number}}',
      deleteCost: 'zeptá se · nejde vzít zpět',
      showOnMap: 'Zobrazit na mapě',
      addProfile: 'Přidat profil ze souboru',
      addProfileMeta: 'export z počítače · {{formats}} JSON',
    },

    addProfile: {
      title: 'Přidat profil',
      // *z počítače*, not *ze*: a brand name does not decline, and *ze* fits only some of them.
      sub: 'Ponor #{{number}} · {{date}} · z počítače {{device}}',
      changes: 'Přepíše se',
      fills: 'Doplní se',
      yours: 'vaše: {{value}}',
      becomes: 'Tím se z něj stane ponor #{{number}}.',
      otherDay: 'Soubor je z {{file}}, ponor z {{dive}}. Zkontrolujte, že je to ten správný soubor.',
      stays: 'Lokalita, parťák, poznámky, výstroj a ostatní zůstanou, jak jste je zapsali.',
      already: 'Hodnoty z tohoto souboru už ponor má.',
      gas: 'Plyn a láhve',
      gasN: 'Plyn {{n}}',
      transmitter: 'sonda',
      dontUse: 'Nepoužít',
      addCylinder: 'Přidat jako novou láhev',
      addCylinderMeta: 'láhev, kterou ponor zatím nemá',
      dontUseMeta: 'směs nastavená v počítači, ne láhev, kterou jste nesli',
      goesTo: 'patří k',
      gasHere: 'sem patří plyn {{n}}',
      keepsPressures: '{{cylinder}} si nechá vaše tlaky {{range}}.',
      keepsOneTransmitter: '{{cylinder}} si nechá vaše tlaky {{range}}: soubor má jen jednu sondu.',
      settings: 'Z nastavení počítače',
      settingsNote: 'Vybraná je hodnota z počítače. Svou si necháte ťuknutím na ni.',
      computer: 'počítač',
      yoursWord: 'vaše',
      assumed: 'odhad',
      leaveEmpty: 'Nechat prázdné',
      sidemount: 'Sidemount · {{field}}',
      save: 'Přidat profil',
      saveFailed: 'Nepodařilo se uložit. Zkuste to znovu.',
      alreadyTitle: 'Tento profil už má ponor #{{number}}',
      alreadyBody: '{{date}} · {{site}}. Pokud je ten ponor duplikát, smažte ho a zkuste to znovu.',
      alreadyAdvice: 'Pokud je ten ponor duplikát, smažte ho a zkuste to znovu.',
      showDive: 'Zobrazit ponor #{{number}}',
      notExportTitle: 'Tohle není export z počítače',
      notExportBody: 'Ponor čte JSON, který exportuje aplikace {{formats}}. Zkontrolujte, že jste vybrali správný soubor.',
      unreadableTitle: 'Tento soubor se nepodařilo přečíst',
      unreadableBody: 'Soubor je možná poškozený. Nic se neuložilo.',
      noDiveTitle: 'Tento soubor neobsahuje žádný ponor',
      noDiveBody: 'Nic se neuložilo.',
      severalTitle_one: 'Tento soubor obsahuje {{count, figure}} ponor',
      severalTitle_few: 'Tento soubor obsahuje {{count, figure}} ponory',
      severalTitle_many: 'Tento soubor obsahuje {{count, figure}} ponoru',
      severalTitle_other: 'Tento soubor obsahuje {{count, figure}} ponorů',
      severalBody:
        'Soubor s více ponory se načítá v Nastavení › Účet a data, kde se z každého stane samostatný ponor. Nic se neuložilo.',
      otherFileTitle: 'Tento ponor pochází z jiného souboru',
      otherFileBody: 'Profil k němu může přidat jen soubor, ze kterého byl importován.',
      goneTitle: 'Tento ponor byl smazán',
      goneBody: 'Nic se neuložilo.',
    },

    /**
     * **The three "none of your N …" sentences reach only two Czech forms, not four.** After
     * *z vašich* the noun is genitive plural for 2–4 and for 5-and-up alike — *z vašich 3
     * ponorů*, *z vašich 30 ponorů* — so `few`, `many` and `other` are one sentence. Only `one`
     * differs, and it drops the numeral for *jediný*: *z vašich 1 ponorů* is not Czech, and
     * "your only logged dive" says the same thing better than "your 1 logged dive" does in
     * English.
     *
     * Putting *vašich* between the preposition and the numeral also settles the vocalisation
     * `figure.coverage` above cannot: *z* stands before a word here, never before a digit.
     */
    map: {
      title: 'Mapa',
      layersOpen: 'Vybrat, co mapa ukazuje',
      layersTitle: 'Na mapě',
      kindMine: 'Vaše ponory',
      kindCommunity: 'Komunitní lokality',
      kindCenters: 'Potápěčská centra',
      showMine: 'Zobrazit vaše ponory',
      hideMine: 'Skrýt vaše ponory',
      showCommunity: 'Zobrazit komunitní lokality',
      hideCommunity: 'Skrýt komunitní lokality',
      showCenters: 'Zobrazit potápěčská centra',
      hideCenters: 'Skrýt potápěčská centra',
      sitePage: 'Stránka lokality',
      centrePage: 'Stránka centra',
      /** *Na místě* carries the case, so the name after it stays as it is written (§4.1). */
      logDive: '+ Zaznamenat ponor',
      logDiveAt: 'Zaznamenat ponor na místě {{name}}',
      /** *Trasa*, the plain Czech word for a route to somewhere. The announcement puts
       * the name after a colon rather than after *do*: the preposition would govern the genitive,
       * and a diver's own site name cannot be declined (§4.1's Czech case-government note). */
      directions: 'Trasa',
      directionsTo: 'Trasa: {{name}}',
      closeSheet: 'Zavřít {{name}}',
      downloading: 'Stahuji lokality a centra…',
      stillDownloading: '{{places}}\u00A0· stahuji…',
      downloadFailed: 'Lokality a centra se nepodařilo stáhnout. Ponor to za chvíli zkusí znovu.',
      tryAgain: 'Zkusit znovu',
      downloadFailedAgain: 'Lokality a centra se pořád nepodařilo stáhnout. Zkuste to později, Ponor to zkouší i sám.',
      whenCloser: '{{centres}} · po přiblížení',
      noDives: 'Zatím žádný zaznamenaný ponor. Ponor se na mapě objeví v místě své lokality.',
      noDiveSitePositions_one:
        'Váš jediný zaznamenaný ponor je na lokalitě, která zatím nemá polohu. Nová lokalita dostane polohu, když při vytváření klepnete na „Nastavit polohu“.',
      noDiveSitePositions_few:
        'Žádný z vašich {{count, figure}} zaznamenaných ponorů zatím není na lokalitě s polohou. Nová lokalita dostane polohu, když při vytváření klepnete na „Nastavit polohu“.',
      noDiveSitePositions_many:
        'Žádný z vašich {{count, figure}} zaznamenaných ponorů zatím není na lokalitě s polohou. Nová lokalita dostane polohu, když při vytváření klepnete na „Nastavit polohu“.',
      noDiveSitePositions_other:
        'Žádný z vašich {{count, figure}} zaznamenaných ponorů zatím není na lokalitě s polohou. Nová lokalita dostane polohu, když při vytváření klepnete na „Nastavit polohu“.',
      noSites:
        'Zatím tu nejsou žádné komunitní lokality. Lokality přibývají, jak je potápěči přidávají, a další synchronizace je stáhne.',
      noSitePositions_one:
        'Jediná potápěčská lokalita v tomto telefonu zatím nemá polohu. Při vytváření nové klepněte na „Nastavit polohu“.',
      noSitePositions_few:
        'Žádná z {{count, figure}} potápěčských lokalit v tomto telefonu zatím nemá polohu. Při vytváření nové klepněte na „Nastavit polohu“.',
      noSitePositions_many:
        'Žádná z {{count, figure}} potápěčských lokalit v tomto telefonu zatím nemá polohu. Při vytváření nové klepněte na „Nastavit polohu“.',
      noSitePositions_other:
        'Žádná z {{count, figure}} potápěčských lokalit v tomto telefonu zatím nemá polohu. Při vytváření nové klepněte na „Nastavit polohu“.',
      noCentres:
        'Zatím tu nejsou žádná potápěčská centra. Centra přibývají, jak je potápěči přidávají, a další synchronizace je stáhne.',
      noCentrePositions_one:
        'Vaše jediné centrum zatím nemá polohu.',
      noCentrePositions_few:
        'Žádné z vašich {{count, figure}} center zatím nemá polohu.',
      noCentrePositions_many:
        'Žádné z vašich {{count, figure}} center zatím nemá polohu.',
      noCentrePositions_other:
        'Žádné z vašich {{count, figure}} center zatím nemá polohu.',
      browseCentres: 'Klepnutím na lupu vpravo nahoře je můžete procházet.',
      nothingSelected:
        'Nic není vybráno. Filtrem vpravo nahoře zapněte své ponory, komunitní lokality nebo potápěčská centra a objeví se na mapě.',
      webUnavailable: 'Tento prohlížeč mapu nakreslit neumí. Aplikace Ponor v telefonu ano.',
      /** *Místo* is neuter, so the verb moves with the count: *bylo připnuto* against *byla
       * připnuta* — all four forms are reached here, which is rare. */
      webPlaces_one: 'Připnulo by se sem {{count, figure}} místo.',
      webPlaces_few: 'Připnula by se sem {{count, figure}} místa.',
      webPlaces_many: 'Připnulo by se sem {{count, figure}} místa.',
      webPlaces_other: 'Připnulo by se sem {{count, figure}} míst.',
    },

    picture: {
      publicDomain: 'volné dílo',
      unknownAuthor: 'Autor neznámý',
      kind: {
        painting: 'Obraz',
        drawing: 'Kresba',
        print: 'Tisk',
        model: 'Model lodi',
        replica: 'Replika',
        bell: 'Zvon z vraku',
        lake: 'Celé jezero',
        area: 'Okolí lokality',
      },
      couldntLoad: 'Obrázek se teď nepodařilo načíst.',
      sheet: 'Obrázek',
      shows: 'co je na obrázku',
      author: 'autor',
      licence: 'licence',
      original: 'originál v plné velikosti',
      changed: 'Ponor obrázek nahoře rozmazaně protáhl pod lištu. Kde to bylo potřeba, zmenšil ho a ořízl mu okraje.',
      changedPlain: 'Kde to bylo potřeba, Ponor obrázek zmenšil a ořízl mu okraje.',
      heard: 'Obrázek: {{name}}. {{credit}}',
      hint: 'Otevře autora a licenci',
    },

    site: {
      heading: 'Potápěčské lokality',
      notFound: 'Lokalita nenalezena.',
      facts: 'Lokalita',
      sunk: 'potopen roku {{year}}',
      /** `rows` is one label, two joined by `prefillRows`, or since #6 three — *Slanost, Vodní
       * plocha a Vstup*, the last joined by `prefillRows`.
       *
       * One sentence, not `_one`/`_few`/`_many`/`_other`: *vyplní* is the third person singular
       * and plural alike, so *Slanost se … vyplní* and *Slanost a Vstup se … vyplní* both agree. English
       * moves its verb (`prefillNote_one` / `_other` in en.ts); i18next tries the plural form first
       * and finds this bare key in Czech before it would fall back to English —
       * `figure.coverage`'s case the other way round. */
      prefillNote: '{{rows}} se vyplní, když u ponoru změníte lokalitu na tuto, místo toho, co tam už bylo.',
      prefillRows: '{{first}} a {{second}}',
      searchPlaceholder: 'Hledat lokality',
      close: 'Zavřít lokality',
      none:
        'Zatím žádné potápěčské lokality. U ponoru klepněte na „Lokalita“ a napište název — lokalitu najdete, nebo vytvoříte novou. Další synchronizace stáhne ty komunitní.',
      noMatches: 'Hledání neodpovídá žádná lokalita.',
      useThisSite: 'Použít tuto lokalitu',
      conditions: 'Podmínky',
      expect: 'Co vás čeká',
      hazards: 'Nebezpečí',
      history: 'Historie',
      sources: 'Zdroje',
      sourcesLine: 'Zdroje {{list}}',
      sourceRefs: 'zdroje {{list}}',
      water: 'Voda',
      bestMonths: 'Nejlepší měsíce',
      /** *Proud* is masculine, so the adjectives are too. */
      current: { none: 'Žádný', mild: 'Slabý', moderate: 'Střední', strong: 'Silný', variable: 'Proměnlivý' },
      divers: {
        beside_one: 'potápěči: {{value}} · {{count, figure}} ponor',
        beside_few: 'potápěči: {{value}} · {{count, figure}} ponory',
        beside_many: 'potápěči: {{value}} · {{count, figure}} ponoru',
        beside_other: 'potápěči: {{value}} · {{count, figure}} ponorů',
        from_one: 'od potápěčů · {{count, figure}} ponor',
        from_few: 'od potápěčů · {{count, figure}} ponory',
        from_many: 'od potápěčů · {{count, figure}} ponoru',
        from_other: 'od potápěčů · {{count, figure}} ponorů',
        dives_one: '{{count, figure}} ponor',
        dives_few: '{{count, figure}} ponory',
        dives_many: '{{count, figure}} ponoru',
        dives_other: '{{count, figure}} ponorů',
        visibility: { high: 'většinou vysoká', average: 'většinou průměrná', low: 'většinou nízká' } satisfies Record<Visibility, string>,
        visibilityAlone: { high: 'Většinou vysoká', average: 'Většinou průměrná', low: 'Většinou nízká' } satisfies Record<Visibility, string>,
        current: { '0': 'většinou žádný', '1': 'většinou slabý', '2': 'většinou střední', '3': 'většinou silný' } satisfies Record<ConditionLevel, string>,
        currentAlone: { '0': 'Většinou žádný', '1': 'Většinou slabý', '2': 'Většinou střední', '3': 'Většinou silný' } satisfies Record<ConditionLevel, string>,
        waterByMonth: 'Voda po měsících',
      },
      sourcesGive: 'zdroje uvádějí {{value}}',
      /** Leden, únor, březen, duben, květen, červen, červenec, srpen, září, říjen, listopad, prosinec. */
      monthInitials: 'L Ú B D K Č Č S Z Ř L P',
      /** Nominative, as a list of months is said. */
      monthNames: {
        jan: 'leden',
        feb: 'únor',
        mar: 'březen',
        apr: 'duben',
        may: 'květen',
        jun: 'červen',
        jul: 'červenec',
        aug: 'srpen',
        sep: 'září',
        oct: 'říjen',
        nov: 'listopad',
        dec: 'prosinec',
      },
      regionLineHint: 'Ukáže potápěčské lokality v tomto regionu',
      /** *Všechny* agrees with *lokality*; region names stay English as stored (§10). */
      region: 'Region',
      regionAll: 'Všechny',
      regions: 'Regiony',
      clearRegion: 'Zobrazit všechny regiony',
      noneInRegion: 'V tomto regionu nejsou žádné lokality.',
      /** Neuter, as the card names the place (*Nepotvrzené místo*); lower case, as *komunitní* beside it. */
      metaWord: {
        unclear: 'nepotvrzené',
        prohibited: 'potápění zakázáno',
      } satisfies Record<ListMark, string>,
      mark: {
        prohibited: 'Potápění zakázáno',
        sensitive: 'Hrob nebo pietní místo',
        unclear: 'Nepotvrzené místo',
        unclearText:
          'Nepodařilo se nám ověřit, že se potápí právě tady. Než vyrazíte, ověřte si to u místního centra.',
      },
      credit: {
        researched_one: 'Prozkoumáno {{date}} · {{count, figure}} zdroj. Texty jsou vlastními slovy Ponoru.',
        researched_few: 'Prozkoumáno {{date}} · {{count, figure}} zdroje. Texty jsou vlastními slovy Ponoru.',
        researched_many: 'Prozkoumáno {{date}} · {{count, figure}} zdroje. Texty jsou vlastními slovy Ponoru.',
        researched_other: 'Prozkoumáno {{date}} · {{count, figure}} zdrojů. Texty jsou vlastními slovy Ponoru.',
        centreSites: 'Lokality podle webu centra, nebo potvrzené námi.',
        osm: 'Data o místě © přispěvatelé OpenStreetMap, ODbL.',
        submersion: 'Data o místě © přispěvatelé Submersion, ODbL.',
        wikidata: 'Data o místě z Wikidat, přes katalog Submersion, ODbL.',
        fknms: 'Data o místě z bójí NOAA na Florida Keys, přes katalog Submersion, ODbL.',
        saved: 'Uloženo v telefonu {{date}} · nepodařilo se obnovit',
      },
      quietLine: 'Historii, podmínky a zdroje se teď nepodařilo načíst.',
      sourceRead: 'čteno {{date}}',
      /** The board's own words for the section and its page. */
      yourDivesHere: 'Vaše ponory',
      yourDivesHereCount: 'Vaše ponory · {{count, figure}}',
      allDivesHere_one: '{{count, figure}} ponor tady',
      allDivesHere_few: 'Všechny {{count, figure}} ponory tady',
      allDivesHere_many: 'Všech {{count, figure}} ponorů tady',
      allDivesHere_other: 'Všech {{count, figure}} ponorů tady',
    },

    centre: {
      /** The board's own words (#166): the site page's title, and *s nimi* where it says *tady*. */
      yourDivesWithThemCount: 'Vaše ponory · {{count, figure}}',
      allDivesWithThem_one: '{{count, figure}} ponor s nimi',
      allDivesWithThem_few: 'Všechny {{count, figure}} ponory s nimi',
      allDivesWithThem_many: 'Všech {{count, figure}} ponorů s nimi',
      allDivesWithThem_other: 'Všech {{count, figure}} ponorů s nimi',
      yourDivesWithThem: 'Vaše ponory',
      whereItGoesCount: 'Kam jezdí · {{count, figure}}',
      yourDivesAtSite_one: '{{count, figure}} váš ponor',
      yourDivesAtSite_few: '{{count, figure}} vaše ponory',
      yourDivesAtSite_many: '{{count, figure}} vašich ponorů',
      yourDivesAtSite_other: '{{count, figure}} vašich ponorů',
      heading: 'Potápěčská centra',
      notFound: 'Centrum nenalezeno.',
      showAddress: 'Ukázat {{address}} na mapě',
      call: 'Zavolat na {{phone}}',
      mail: 'Napsat na {{email}}',
      searchPlaceholder: 'Hledat centra',
      close: 'Zavřít centra',
      none:
        'Zatím žádná potápěčská centra. U ponoru klepněte na „Centrum“ a napište název — centrum najdete, nebo vytvoříte nové. Další synchronizace stáhne ta komunitní.',
      noMatches: 'Hledání neodpovídá žádné centrum.',
    },

    search: {
      open: 'Hledat',
      browse: 'Procházet',
      close: 'Zavřít hledání',
      field: 'Ponory, lokality a centra',
      sites: 'Lokality',
      centres: 'Centra',
      noMatches: 'Hledání nic neodpovídá.',
      logbookPartly: 'Váš deník tu ještě není celý.',
      prompt: 'Napište název a najdete ponor, lokalitu nebo centrum. Ponory najdete i podle buddyho, průvodce a poznámek.',
    },

    /** Co potápěč přidal (#150) — viz `en.ts`. */
    added: {
      heading: 'Přidáno vámi',
      close: 'Zavřít přidaná místa',
      searchPlaceholder: 'Hledat v přidaných místech',
      public: 'Veřejné',
      kind: { site: 'lokalita', center: 'centrum' },
      noPosition: 'bez polohy',
      none: 'Zatím jste nepřidali žádnou lokalitu ani centrum.',
      shareAll: 'Sdílet vše',
      shareChecked: 'Ostatní je uvidí po kontrole. Do té doby je vidíte jen vy a můžete na nich cokoli změnit.',
      shareTrusted: 'Ostatní je uvidí hned po synchronizaci.',
      shareStays_one: '{{count, figure}} místo bez polohy zůstane jen vaše.',
      shareStays_few: '{{count, figure}} místa bez polohy zůstanou jen vaše.',
      shareStays_many: '{{count, figure}} místa bez polohy zůstane jen vaše.',
      shareStays_other: '{{count, figure}} míst bez polohy zůstane jen vaše.',
      shareAct_one: 'Sdílet {{count, figure}} místo',
      shareAct_few: 'Sdílet {{count, figure}} místa',
      shareAct_many: 'Sdílet {{count, figure}} místa',
      shareAct_other: 'Sdílet {{count, figure}} míst',
      shareNeedsPositions: 'Ostatní potřebují vědět, kde místa jsou. Doplňte k nim polohu a budete je moct sdílet.',
    },

    /** **Every place name is interpolated in the nominative**, so the two headings that name one
     * hang it off a noun instead of a preposition: *U lokality Vrak Teti*, *3,4 km od lokality
     * Vrak Teti* — *poblíž* would want a genitive no template can give a name. *Přidáno vámi* is
     * passive for the same reason one sentence serves a lokalita and a centrum. */
    picker: {
      mapRow: 'Vybrat z mapy',
      nearAskName: 'Místa ve vašem okolí',
      nearAsk: 'zeptá se na polohu · nic se neukládá',
      nearDenied: 'poloha je pro Ponor vypnutá · zapněte ji v Nastavení',
      nearServicesOff: 'služby určování polohy jsou v zařízení vypnuté',
      nearFailed: 'polohu se nepodařilo zjistit · zkuste znovu',
      showAll: 'Zobrazit všech {{count, figure}}',
      seeItsPage: 'Zobrazit stránku',
      showOnMap: 'Zobrazit na mapě',
      titleSite: 'Vyberte lokalitu',
      titleCenter: 'Vyberte centrum',
      leave: 'Odejít bez výběru',
      selected: 'Vybráno',
      clear: 'Vymazat',
      clearSite: 'Vymazat lokalitu',
      clearCenter: 'Vymazat centrum',
      searchSites: 'Hledat lokality',
      searchCenters: 'Hledat centra',
      clearSearch: 'Vymazat hledání',
      locating: 'Zjišťuji polohu…',
      mapHint: 'klepnutím na značku ji vyberete · klepnutím na vodu přidáte novou',
      useThisCenter: 'Použít toto centrum',
      mapHintFar: 'klepnutím na značku ji vyberete · pro špendlík mapu přibližte',
      newSiteHere: 'Nová lokalita tady',
      newCenterHere: 'Nové centrum tady',
      createSiteHere: 'Vytvořit lokalitu tady',
      createCenterHere: 'Vytvořit centrum tady',
      divedHere: 'Potápěli jste se tu',
      divedWith: 'Potápěli jste se s nimi',
      otherSites: 'Další lokality',
      otherCenters: 'Další centra',
      nearYou: 'Ve vašem okolí · do {{distance}}',
      nearSite: 'U lokality {{name}}',
      create: 'Vytvořit „{{name}}“',
      createSite: 'nová lokalita · podrobnosti v dalším kroku',
      createCenter: 'nové centrum · podrobnosti v dalším kroku',
      createSiteGuest: 'nová lokalita · zůstane v tomto telefonu, dokud se nepřihlásíte',
      createCenterGuest: 'nové centrum · zůstane v tomto telefonu, dokud se nepřihlásíte',
      provenance: {
        community: 'komunitní',
        yours: 'přidáno vámi',
        inReview: 'v kontrole',
        onlyYours: 'jen vaše',
        phoneOnly: 'jen v tomto telefonu · zatím nesdíleno',
      } satisfies Record<Provenance, string>,
      dived: 'navštíveno',
      /** *Jiným názvem*, not *také zvaná*: gender-neutral, so it never has to agree with *lokalita*. */
      alsoCalled: 'jiným názvem {{name}}',
      nothingNear: 'V okruhu {{distance}} nic není.',
      lookingNear: 'Hledám místa v okruhu {{distance}}…',
      /** *Novou* / *nové*: the adjective agrees with the noun it leaves out — lokalita is feminine,
       * centrum neuter — which is why the two are whole sentences rather than one with a noun in it. */
      promptSite: 'Napište název a najděte lokalitu, nebo vytvořte novou.',
      promptCenter: 'Napište název a najděte centrum, nebo vytvořte nové.',
      locationDenied: 'Poloha je pro Ponor vypnutá. Zapněte ji v Nastavení zařízení.',
      locationServicesOff: 'Polohové služby jsou pro toto zařízení vypnuté.',
      locationFailed: 'Nepodařilo se zjistit, kde jste. Zkuste to znovu.',
    },

    placing: {
      titleSite: 'Kde je lokalita?',
      titleCenter: 'Kde je centrum?',
      hintSite: 'posuňte mapu, aby špendlík byl na lokalitě',
      hintCenter: 'posuňte mapu, aby špendlík byl na centru',
      use: 'Použít tuto polohu',
      zoomIn: 'přibližte mapu pro přesné umístění',
      showWhereIAm: 'Ukázat, kde jsem',
      yourPosition: 'vaše poloha',
    },

    newPlace: {
      titleSite: 'Nová potápěčská lokalita',
      titleCenter: 'Nové potápěčské centrum',
      required: 'povinný je název, a ke sdílení i poloha',
      requiredGuest: 'povinný je jen název',
      guestNote: 'Zůstane jen vaše, v tomto telefonu. Sdílet s komunitou můžete po přihlášení, na stránce místa.',
      /** The chips' label, their two words, and the line under them (#54). A centre is *he* in Czech. */
      whoSees: { site: 'Kdo ji uvidí', center: 'Kdo ho uvidí' },
      everyone: 'Všichni',
      onlyMe: 'Jen já',
      sharing: {
        suspended: 'Sdílení máte vypnuté, takže co přidáte nebo změníte, vidíte jen vy. Pokud jde podle vás o omyl, napište na {{address}}.',
        site: {
          everyone: 'Ostatní ji uvidí po kontrole. Do té doby ji vidíte jen vy a můžete na ní cokoli změnit.',
          trusted: 'Ostatní ji uvidí hned po synchronizaci.',
          onlyMe: 'Uvidíte ji jen vy. Sdílet ji můžete později z její stránky.',
          onlyMeShort: 'Uvidíte ji jen vy.',
          inReview: 'V kontrole. Ostatní ji uvidí, až ji schválíme.',
          leaveReview: 'Už nebude v kontrole. Uvidíte ji jen vy.',
        },
        center: {
          everyone: 'Ostatní ho uvidí po kontrole. Do té doby ho vidíte jen vy a můžete na něm cokoli změnit.',
          trusted: 'Ostatní ho uvidí hned po synchronizaci.',
          onlyMe: 'Uvidíte ho jen vy. Sdílet ho můžete později z jeho stránky.',
          onlyMeShort: 'Uvidíte ho jen vy.',
          inReview: 'V kontrole. Ostatní ho uvidí, až ho schválíme.',
          leaveReview: 'Už nebude v kontrole. Uvidíte ho jen vy.',
        },
      },
      edit: { site: 'Upravit lokalitu', center: 'Upravit centrum' },
      saveChanges: 'Uložit změny',
      name: 'Název',
      position: 'Poloha',
      askPosition: {
        site: 'Ostatní lokalitu najdou jen podle polohy. Bez ní zůstane jen vaše a sdílet ji můžete později z její stránky.',
        center: 'Ostatní centrum najdou jen podle polohy. Bez ní zůstane jen vaše a sdílet ho můžete později z jeho stránky.',
      },
      setPosition: 'Nastavit polohu',
      setPositionHint: 'na mapě, kde právě jste, nebo kdekoli',
      saveForMeOnly: 'Uložit jen pro mě',
      useGpsAltitude: 'Použít výšku z GPS · {{value}}',
      fromTheAddress: 'z adresy',
      fromThisDive: 'z tohoto ponoru',
      optional: 'nepovinné',
      saveSite: 'Uložit lokalitu',
      saveCenter: 'Uložit centrum',
      saveAnyway: 'Přesto uložit jako novou lokalitu',
      saveFailed: 'Teď se to nepodařilo uložit. Na ponoru se nic nezměnilo.',
      sameName: 'Lokalita „{{name}}“ už existuje.',
      otherName: '„{{alias}}“ je jiný název pro {{name}}.',
      didYouMeanAlsoCalled: 'Nemysleli jste „{{name}}“ (jiným názvem {{alias}})?',
      away: '{{distance}} odtud',
      everyoneCanRead: 'uvidí ho všichni',
      anyThatApply: 'lze vybrat více',
      addName: '+ Přidat název',
      addNameLabel: 'Přidat další název',
      siteHint: 'voda, vstup, typ, hloubka',
      altNamesHint: 'jak se jí ještě říká',
      contactHint: 'web, telefon, e-mail, hodiny',
      servicesHint: 'služby, agentury',
    },

    /** Stav místa na jeho stránce (#54) — viz `en.ts`. */
    placeState: {
      title: { inReview: 'V kontrole', onlyYours: 'Jen vaše', notAdded: 'Nepřidáno do komunity' },
      text: {
        site: {
          inReview:
            'Dokud ji neschválíme, vidíte ji jen vy. Do té doby na ní můžete přes Upravit cokoli změnit.',
          onlyYours:
            'Tuto lokalitu nikdo jiný nevidí. Když ji nasdílíte, najdou ji i ostatní potápěči a budou si sem moct zapisovat ponory.',
          notAdded:
            'Tuto lokalitu jsme posoudili a rozhodli se ji do komunity nepřidat. Zůstává vaše: vidíte ji jen vy a vaše ponory ji mají dál.',
        },
        center: {
          inReview:
            'Dokud ho neschválíme, vidíte ho jen vy. Do té doby na něm můžete přes Upravit cokoli změnit.',
          onlyYours:
            'Toto centrum nikdo jiný nevidí. Když ho nasdílíte, najdou ho i ostatní potápěči a budou ho moct uvádět u svých ponorů.',
          notAdded:
            'Toto centrum jsme posoudili a rozhodli se ho do komunity nepřidat. Zůstává vaše: vidíte ho jen vy a vaše ponory ho mají dál.',
        },
      },
      share: 'Sdílet s komunitou',
      shareNeedsPosition: {
        site: 'Ostatní potřebují vědět, kde je. Nejdřív jí přes Upravit doplňte polohu.',
        center: 'Ostatní potřebují vědět, kde je. Nejdřív mu přes Upravit doplňte polohu.',
      },
      guestShare: 'Místa sdílejí přihlášení potápěči.',
      ourNote: 'Naše poznámka',
    },

    admin: {
      rail: {
        title: 'Ponor',
        kicker: 'Správa',
        waiting: 'Čeká',
        research: 'Výzkum',
        places: 'Místa',
        divers: 'Potápěči',
        count: '{{count, figure}}',
        back: 'Zpět do deníku',
        spoken: 'Části správy',
      },
      gate: {
        checking: 'Okamžik…',
        signedOut: 'Přihlaste se, abyste mohli otevřít správu.',
        signIn: 'Přihlásit se',
        notAdmin: 'Tahle stránka je pro správce Ponoru.',
        notAdminText: 'Váš deník je tam, kde byl.',
        back: 'Zpět do deníku',
        narrow: 'Správa potřebuje širší okno. Zvětšete toto okno, nebo ji otevřete na notebooku.',
      },
      refusal: {
        notAdmin: 'Tahle stránka je pro správce Ponoru.',
        signedOut: 'Jste odhlášeni.',
        gone: 'Už tu není.',
        changed: 'Mezitím se změnilo, takže se nic neprovedlo.',
        invalid: 'Server tohle nepřijme.',
        unreachable: 'Server se nepodařilo kontaktovat, takže se nic nezměnilo.',
        tryAgain: 'Zkusit znovu',
      },
      dialog: {
        cancel: 'Zrušit',
        count: '{{count, figure}} / {{max, figure}}',
      },
      waiting: {
        title: 'Čeká',
        subtitle_one: '{{count, figure}} čeká · nejdéle {{age}}',
        subtitle_few: '{{count, figure}} čekají · nejdéle {{age}}',
        subtitle_many: '{{count, figure}} čeká · nejdéle {{age}}',
        subtitle_other: '{{count, figure}} čeká · nejdéle {{age}}',
        nothing: 'Nic nečeká',
        empty: 'Nic nečeká.',
        emptyText: 'Ranní e-mail dá vědět, až něco přibude.',
        chipAll: 'Vše',
        chipPlaces: 'Nová místa',
        chipSuggestions: 'Návrhy',
        chipReports: 'Nahlášení',
        chipReviews: 'Recenze',
        chipNames: 'Jména',
        chipSpoken: '{{label}}, {{count, figure}}',
        filter: 'Zúžit seznam',
        rowSpoken: '{{kicker}}, {{name}}',
        reportedBy: 'Nahlášeno od {{who}}',
        osm: 'OpenStreetMap',
        kicker: {
          newSite: 'Nová lokalita',
          newCentre: 'Nové centrum',
          suggestionSite: 'Návrh · lokalita',
          suggestionCentre: 'Návrh · centrum',
          reportSite: 'Nahlášení · lokalita',
          reportCentre: 'Nahlášení · centrum',
          reportReview: 'Nahlášení · recenze',
          reviewWord: 'Recenze · slovo ze seznamu',
          reviewUpdate: 'Recenze · doplnění',
          reviewAgain: 'Recenze · napsaná znovu',
        },
      },
      pill: {
        listed: 'Slovo ze seznamu',
        notAddedBefore: 'Už jednou nepřidáno',
        lateEdit: 'Pozdní úprava',
        import: 'Import OpenStreetMap',
        marked: 'Označeno k prozkoumání',
        offensive: 'Urážlivé',
        spam: 'Spam',
        personal: 'Osobní údaje',
        other: 'Jiné',
        placeHidden: 'Místo skryto',
        reports_one: '{{count, figure}} nahlášení',
        reports_few: '{{count, figure}} nahlášení',
        reports_many: '{{count, figure}} nahlášení',
        reports_other: '{{count, figure}} nahlášení',
        placeMerged: 'Místo sloučeno',
      },
      age: {
        minutes_one: '{{count, figure}} minuta',
        minutes_few: '{{count, figure}} minuty',
        minutes_many: '{{count, figure}} minuty',
        minutes_other: '{{count, figure}} minut',
        hours_one: '{{count, figure}} hodina',
        hours_few: '{{count, figure}} hodiny',
        hours_many: '{{count, figure}} hodiny',
        hours_other: '{{count, figure}} hodin',
        days_one: '{{count, figure}} den',
        days_few: '{{count, figure}} dny',
        days_many: '{{count, figure}} dne',
        days_other: '{{count, figure}} dnů',
      },
      ago: {
        minutes_one: 'před {{count, figure}} minutou',
        minutes_few: 'před {{count, figure}} minutami',
        minutes_many: 'před {{count, figure}} minutami',
        minutes_other: 'před {{count, figure}} minutami',
        hours_one: 'před {{count, figure}} hodinou',
        hours_few: 'před {{count, figure}} hodinami',
        hours_many: 'před {{count, figure}} hodinami',
        hours_other: 'před {{count, figure}} hodinami',
        days_one: 'před {{count, figure}} dnem',
        days_few: 'před {{count, figure}} dny',
        days_many: 'před {{count, figure}} dny',
        days_other: 'před {{count, figure}} dny',
      },
      place: {
        kickerSite: 'Nová lokalita · v kontrole',
        kickerCentre: 'Nové centrum · v kontrole',
        from: 'Od {{who}}',
        fromUnknown: 'Od potápěče',
        recordApproved_one: 'Dříve schváleno {{count, figure}} místo',
        recordApproved_few: 'Dříve schválena {{count, figure}} místa',
        recordApproved_many: 'Dříve schválena {{count, figure}} místa',
        recordApproved_other: 'Dříve schváleno {{count, figure}} míst',
        recordApprovedNone: 'dříve neschváleno žádné místo',
        recordNotAdded_one: '{{count, figure}} nepřidané',
        recordNotAdded_few: '{{count, figure}} nepřidaná',
        recordNotAdded_many: '{{count, figure}} nepřidaná',
        recordNotAdded_other: '{{count, figure}} nepřidaných',
        recordNotAddedNone: 'žádné nepřidané',
        nearby: 'Do 2 km',
        nearbyNone: 'Do 2 km není žádné další místo.',
        thePlace: 'Místo',
        nbPublic: 'veřejné',
        nbReview: 'v kontrole · jiný potápěč',
        noPosition: 'Místo nemá polohu, a tak není co zobrazit na mapě.',
        rejectedBefore: 'Nepřidáno {{date}} Vaše tehdejší poznámka: „{{note}}“',
        rejectedBeforeNoNote: 'Nepřidáno {{date}}',
        listedWord: 'Jeho text obsahuje slovo z vašeho seznamu — které, server neříká. Potápěči se nic neříká.',
        researchMarked:
          'Označeno k prozkoumání {{date}} Zůstává v kontrole, dokud nerozhodnete; co výzkum najde, se tu objeví po importu, který to přinese.',
        approve: 'Schválit',
        mergeInto: 'Sloučit do…',
        rejectDots: 'Zamítnout…',
        researchFirst: 'Nejdřív prozkoumat',
        unmark: 'Zrušit označení',
        notInReview: 'Už není v kontrole.',
        loading: 'Načítám místo…',
        done: {
          approved: 'Schváleno. Je teď veřejné a ze seznamu zmizelo.',
          rejected: 'Zamítnuto. Zůstává potápěči jako jeho vlastní, s označením Nepřidáno, a ze seznamu zmizelo.',
          merged: 'Sloučeno. Jeho ponory teď ukazují na místo, do kterého bylo sloučeno.',
        },
        notDone: {
          approve: 'Neschváleno: {{why}}',
          reject: 'Nezamítnuto: {{why}}',
          research: 'Beze změny: {{why}}',
        },
        why: {
          tookBack: 'autor ho mezitím vzal zpět, a tak ze seznamu zmizelo.',
          public: 'je už veřejné, a tak ze seznamu zmizelo.',
          merged: 'mezitím bylo sloučeno do jiného místa, a tak ze seznamu zmizelo.',
          hidden: 'mezitím bylo skryto, a tak ze seznamu zmizelo.',
          noPosition: 'nemá polohu a místo ji potřebuje, aby mohlo být veřejné.',
          changed: 'mezitím se změnilo. Podívejte se na ně znovu a pak rozhodněte.',
        },
        reject: {
          title: 'Zamítnout {{name}}?',
          text: 'Zůstane potápěči jako jeho vlastní, s označením „Nepřidáno do komunity“. Poznámku čte jen on, tak ji napište v jazyce, ve kterém místo zapsal.',
          label: 'Poznámka pro potápěče · nepovinná',
          confirm: 'Zamítnout',
        },
      },
      editor: {
        movePin: 'Posunout špendlík',
        usePosition: 'Použít tuto polohu',
        placingLine: 'Posouvejte mapou, dokud špendlík nebude na místě.',
        addName: '+ Přidat název',
        countryHint: 'Dvoupísmenný kód, jak je uložen',
      },
      field: {
        name: 'Název',
        country: 'Země',
        salinity: 'Voda',
        water_body: 'Vodní plocha',
        entry: 'Vstup',
        site_types: 'Typ lokality',
        suitable_for: 'Vhodné pro',
        max_depth_m: 'Hloubka lokality',
        altitude_m: 'Nadmořská výška',
        alt_names: 'Jiné názvy',
        description: 'Popis',
        wreck_name: 'Vrak',
        wreck_sunk_year: 'Potopen',
        website: 'Web',
        address: 'Adresa',
        phone: 'Telefon',
        email: 'E-mail',
        opening_hours: 'Otevírací doba',
        services: 'Služby',
        agencies: 'Agentury',
        position: 'Poloha',
      },
      merge: {
        intoButton: 'Sloučit do {{name}}…',
        title: 'Sloučit do',
        sub: 'Jen do veřejného místa, aby sloučení mohli následovat oba potápěči, kteří tohle místo přidali.',
        search: 'Hledat ve všech veřejných místech',
        nearby: 'V okolí',
        results: 'Veřejná místa',
        approveFirst: 'v kontrole — nejdřív ho schvalte, pak do něj jde sloučit',
        noHits: 'Žádné veřejné místo neodpovídá.',
        searching: 'Hledám…',
        confirm: 'Sloučit',
        dialogTitle: 'Sloučit {{name}} do {{into}}?',
        leaves: '{{name}} zmizí každému, kdo ho má, při jeho příští synchronizaci.',
        noDives: 'Není u něj zapsaný žádný ponor.',
        dives_one: '{{count, figure}} ponor, který je u něj zapsaný, bude odteď ukazovat na {{into}} a ponechá si jméno, se kterým byl zapsán.',
        dives_few: '{{count, figure}} ponory, které jsou u něj zapsané, budou odteď ukazovat na {{into}} a ponechají si jména, se kterými byly zapsány.',
        dives_many: '{{count, figure}} ponoru, které jsou u něj zapsané, budou odteď ukazovat na {{into}} a ponechají si jména, se kterými byly zapsány.',
        dives_other: '{{count, figure}} ponorů, které jsou u něj zapsané, bude odteď ukazovat na {{into}} a ponechá si jména, se kterými byly zapsány.',
        earlier_one: '{{count, figure}} místo, které do něj bylo dříve sloučeno, půjde s ním.',
        earlier_few: '{{count, figure}} místa, která do něj byla dříve sloučena, půjdou s ním.',
        earlier_many: '{{count, figure}} místa, která do něj byla dříve sloučena, půjdou s ním.',
        earlier_other: '{{count, figure}} míst, která do něj byla dříve sloučena, půjde s ním.',
        undone: 'Sloučení nejde vrátit.',
        notDone: 'Nesloučeno: {{why}}',
        survivor: 'vybrané místo není (už) veřejné, a tak se nic neprovedlo.',
      },
      suggestion: {
        loading: 'Načítám návrh…',
        kickerSite: {
          diver: 'Návrh opravy · lokalita · od potápěče',
          late: 'Návrh opravy · lokalita · pozdní úprava od autora',
          import: 'Návrh opravy · lokalita · z importu OpenStreetMap',
        },
        kickerCentre: {
          diver: 'Návrh opravy · centrum · od potápěče',
          late: 'Návrh opravy · centrum · pozdní úprava od autora',
          import: 'Návrh opravy · centrum · z importu OpenStreetMap',
        },
        fromImport: 'OpenStreetMap · import {{date}}',
        itsCreator: 'autor',
        record_one: 'Dříve {{count, figure}} návrh · použito: {{applied, figure}}',
        record_few: 'Dříve {{count, figure}} návrhy · použito: {{applied, figure}}',
        record_many: 'Dříve {{count, figure}} návrhu · použito: {{applied, figure}}',
        record_other: 'Dříve {{count, figure}} návrhů · použito: {{applied, figure}}',
        recordNone: 'dříve žádný návrh',
        field: 'Pole',
        now: 'Teď',
        suggested: 'Navrženo',
        yours: 'Vaše',
        none: '—',
        diverNote: 'Poznámka potápěče',
        changeLine: 'Začínáte od hodnot potápěče a použije se to, co tu necháte. Jeho návrh se uzavře jako použitý.',
        lateLine: 'Autor ho změnil až po schválení. Vidí svou vlastní verzi, dokud nerozhodnete.',
        importLine: 'OpenStreetMap tyto údaje od posledního importu změnil, my také, a tak se import ptá, místo aby je přepsal. Nikdo na to nečeká.',
        apply: 'Použít',
        changeApply: 'Upravit a použít',
        applyYours: 'Použít vaše hodnoty',
        reject: 'Zamítnout',
        done: {
          applied: 'Použito. Všichni to dostanou při příští synchronizaci a návrh zmizel ze seznamu.',
          rejected: 'Zamítnuto. Návrh zmizel ze seznamu.',
        },
        notDone: {
          apply: 'Nepoužito: {{why}}',
          reject: 'Nezamítnuto: {{why}}',
        },
        why: {
          decided: 'mezitím se o něm rozhodlo, a tak zmizel ze seznamu.',
          hidden: 'místo bylo mezitím skryto.',
          merged: 'místo bylo mezitím sloučeno do jiného.',
          changed: 'mezitím se změnil. Podívejte se na něj znovu a pak rozhodněte.',
        },
        line: {
          merged: 'Toto místo bylo sloučeno do jiného. Návrh nelze použít, zamítněte ho.',
          mergedInto: 'Toto místo bylo sloučeno do místa {{name}}. Návrh nelze použít, zamítněte ho.',
          hidden: 'Toto místo je skryté. Návrh nelze použít, zamítněte ho.',
          gone: 'Toto místo už neexistuje. Návrh nelze použít, zamítněte ho.',
        },
      },
      review: {
        loading: 'Načítám recenzi…',
        gone: 'Recenze už neexistuje. Autor ji vzal zpět.',
        kicker: {
          plain: 'Recenze',
          word: 'Recenze · slovo z vašeho seznamu',
          update: 'Recenze · doplnění čeká na vás',
          again: 'Recenze · napsaná znovu po skrytí doplnění',
          hidden: 'Recenze · skrytá',
        },
        reportedBy: 'Nahlášeno od {{who}} jako {{reason}}',
        nobodyElse: 'Dokud nerozhodnete, nikdo jiný ji nevidí',
        by: 'Od {{who}}',
        written_one: '{{count, figure}} recenze',
        written_few: '{{count, figure}} recenze',
        written_many: '{{count, figure}} recenze',
        written_other: '{{count, figure}} recenzí',
        hiddenBefore_one: 'dřív {{count, figure}} skrytá',
        hiddenBefore_few: 'dřív {{count, figure}} skryté',
        hiddenBefore_many: 'dřív {{count, figure}} skryté',
        hiddenBefore_other: 'dřív {{count, figure}} skrytých',
        hiddenFor: 'Skryto. Autor čte: „{{reason}}“',
        heldUpdate: 'Dokud nerozhodnete, nikdo jiný doplnění nevidí.',
        writerSuspended: 'Autor je od {{date}} pozastavený, takže ji nikdo nečte.',
        placeNotPublic: 'Místo teď není veřejné, takže tam recenzi nikdo nečte.',
        reportNote: 'Poznámka k nahlášení',
        reportNoteBy: 'Poznámka od {{who}}',
        showIt: 'Zobrazit',
        showAgain: 'Znovu zobrazit',
        showUpdate: 'Zobrazit toto doplnění',
        hideDots: 'Skrýt recenzi…',
        hideUpdate: 'Skrýt toto doplnění…',
        dismiss_one: 'Ponechat beze změny',
        dismiss_few: 'Ponechat beze změny',
        dismiss_many: 'Ponechat beze změny',
        dismiss_other: 'Ponechat beze změny',
        suspendDots: 'Pozastavit potápěče…',
        hide: {
          title: 'Skrýt tuto recenzi?',
          titleUpdate: 'Skrýt toto doplnění?',
          text: 'Nikdo jiný ji neuvidí a její hodnocení se přestane počítat. Můžete ji znovu zobrazit.',
          textUpdate: 'Nikdo jiný ho neuvidí, samotná recenze zůstane. Dokud doplnění znovu nezobrazíte, všechno další od autora počká na vás.',
          closes_one: 'Nahlášení se uzavře jako vyřízené.',
          closes_few: '{{count, figure}} nahlášení se uzavřou jako vyřízená.',
          closes_many: '{{count, figure}} nahlášení se uzavře jako vyřízené.',
          closes_other: '{{count, figure}} nahlášení se uzavře jako vyřízené.',
          reason: 'Váš důvod · {{who}} ho uvidí',
          confirm: 'Skrýt',
        },
        done: {
          shown: 'Zobrazeno. Teď ji čtou všichni.',
          shownUpdate: 'Doplnění je zobrazené. Teď ho čtou všichni.',
          shownOnly: 'Zobrazeno, ale ostatní to zatím číst nemůžou. Důvod je níže.',
          hidden: 'Skryto. {{who}} uvidí váš důvod u své recenze.',
          hiddenUpdate: 'Doplnění je skryté. {{who}} uvidí váš důvod přímo u něj.',
          dismissed_one: 'Ponecháno beze změny. Recenze zůstává a nahlášení se uzavřelo.',
          dismissed_few: 'Ponecháno beze změny. Recenze zůstává a nahlášení se uzavřela.',
          dismissed_many: 'Ponecháno beze změny. Recenze zůstává a nahlášení se uzavřela.',
          dismissed_other: 'Ponecháno beze změny. Recenze zůstává a nahlášení se uzavřela.',
          suspended: 'Pozastaveno. Dokud účet neobnovíte, nikdo jejich recenze nečte.',
        },
        notDone: {
          show: 'Nezobrazeno: {{why}}',
          hide: 'Neskryto: {{why}}',
          dismiss: 'Neuzavřeno: {{why}}',
          suspend: 'Nepozastaveno: {{why}}',
        },
        changedMeanwhile: 'mezitím se změnila. Podívejte se na ni znovu a pak rozhodněte.',
        notRead: 'Server se nepodařilo znovu kontaktovat, takže tohle nemusí být aktuální.',
      },
      report: {
        loading: 'Načítám nahlášení…',
        theirNote: 'Jeho poznámka',
        none: '—',
        clean: 'Vyčistit text',
        hideSite: 'Skrýt lokalitu…',
        hideCentre: 'Skrýt centrum…',
        dismiss: 'Ponechat beze změny',
        closeDone: 'Uzavřít jako vyřízené',
        saveClose: 'Uložit a uzavřít nahlášení',
        cleanLine: 'Upravte, co nemá být veřejné, a uložte. Všichni dostanou nový text při příští synchronizaci a nahlášení se uzavře jako vyřízené.',
        line: {
          hidden: 'Toto místo je skryté. Tady už není co dělat.',
          merged: 'Toto místo bylo sloučeno do jiného. Tady už není co dělat.',
          gone: 'Toto místo už neexistuje. Tady už není co dělat.',
        },
        hide: {
          title: 'Skrýt {{name}}?',
          leaves: 'Zmizí všem z map, seznamů a výběrů při jejich příští synchronizaci.',
          noDives: 'Není u něj zapsaný žádný ponor.',
          dives_one: '{{count, figure}} ponor, který je u něj zapsaný, si jeho jméno ponechá.',
          dives_few: '{{count, figure}} ponory, které jsou u něj zapsané, si jeho jméno ponechají.',
          dives_many: '{{count, figure}} ponoru, které jsou u něj zapsané, si jeho jméno ponechá.',
          dives_other: '{{count, figure}} ponorů, které jsou u něj zapsané, si jeho jméno ponechá.',
          noSuggestions: 'Toto nahlášení se uzavře jako vyřízené.',
          suggestions_one: 'Jeho {{count, figure}} otevřený návrh se zamítne a toto nahlášení se uzavře jako vyřízené.',
          suggestions_few: 'Jeho {{count, figure}} otevřené návrhy se zamítnou a toto nahlášení se uzavře jako vyřízené.',
          suggestions_many: 'Jeho {{count, figure}} otevřeného návrhu se zamítne a toto nahlášení se uzavře jako vyřízené.',
          suggestions_other: 'Jeho {{count, figure}} otevřených návrhů se zamítne a toto nahlášení se uzavře jako vyřízené.',
          erase: 'Skrytí jeho text nesmaže — osobní údaje proto vyčistěte.',
          confirm: 'Skrýt',
        },
        done: {
          cleaned: 'Uloženo. Všichni dostanou nový text při příští synchronizaci a nahlášení je uzavřené.',
          hidden: 'Skryto. Všem zmizí při příští synchronizaci a nahlášení je uzavřené.',
          dismissed: 'Ponecháno beze změny. Nahlášení je uzavřené.',
          closed: 'Uzavřeno. Nahlášení zmizelo ze seznamu.',
        },
        savedNotClosed: 'Uloženo, ale nahlášení zůstává otevřené: {{why}}',
        notDone: {
          clean: 'Neuloženo: {{why}}',
          hide: 'Neskryto: {{why}}',
          dismiss: 'Neuzavřeno: {{why}}',
          close: 'Neuzavřeno: {{why}}',
        },
        why: {
          closed: 'nahlášení se mezitím uzavřelo, a tak zmizelo ze seznamu.',
          hidden: 'místo bylo mezitím skryto.',
          merged: 'místo bylo mezitím sloučeno do jiného.',
          changed: 'mezitím se změnilo. Podívejte se na ně znovu a pak rozhodněte.',
        },
      },

      places: {
        title: 'Místa',
        search: 'Hledat místa',
        filterKind: 'Druh',
        filterStatus: 'Stav',
        kindSites: 'Lokality',
        kindCentres: 'Centra',
        statusPublic: 'Veřejná',
        statusReview: 'V kontrole',
        statusHidden: 'Skrytá',
        statusMerged: 'Sloučená',
        searching: 'Hledám…',
        loadingNewest: 'Načítám nejnovější místa…',
        orderNewest: 'Nejnovější nahoře · posledních 100',
        orderByName: 'Podle názvu',
        empty: 'Žádné místo neodpovídá.',
        emptyText: 'Zkuste jiné slovo, jiný druh nebo stav.',
        capped: 'Zobrazeno je jen prvních {{count, figure}}. Zúžte hledání, abyste viděli zbytek.',
        cappedNewest: 'Tohle je nejnovějších 100. Starší místo najdete podle názvu.',
        rowSpoken: '{{kicker}}, {{name}}',
        rowInto: 'do {{name}}',
        rowDives_one: '{{count, figure}} ponor',
        rowDives_few: '{{count, figure}} ponory',
        rowDives_many: '{{count, figure}} ponoru',
        rowDives_other: '{{count, figure}} ponorů',
        kicker: {
          site: 'Lokalita',
          sitePublic: 'Lokalita · veřejná',
          siteReview: 'Lokalita · v kontrole',
          siteHidden: 'Lokalita · skrytá',
          siteMerged: 'Lokalita · sloučená',
          centre: 'Centrum',
          centrePublic: 'Centrum · veřejné',
          centreReview: 'Centrum · v kontrole',
          centreHidden: 'Centrum · skryté',
          centreMerged: 'Centrum · sloučené',
          siteNotAdded: 'Lokalita · nepřidaná',
          centreNotAdded: 'Centrum · nepřidané',
        },
        loading: 'Načítám místo…',
        aDiver: 'potápěče',
        approvedFrom: 'Schváleno {{date}} · od {{who}}',
        approvedImport: 'Schváleno {{date}} · při importu',
        approvedTrusted: 'Schváleno {{date}} · díky důvěře · od {{who}}',
        approvedExisting: 'Veřejné už před kontrolou · od {{who}}',
        dives_one: 'Ukazuje sem {{count, figure}} ponor',
        dives_few: 'Ukazují sem {{count, figure}} ponory',
        dives_many: 'Ukazuje sem {{count, figure}} ponoru',
        dives_other: 'Ukazuje sem {{count, figure}} ponorů',
        suggestions_one: '{{count, figure}} otevřený návrh',
        suggestions_few: '{{count, figure}} otevřené návrhy',
        suggestions_many: '{{count, figure}} otevřeného návrhu',
        suggestions_other: '{{count, figure}} otevřených návrhů',
        reports_one: '{{count, figure}} otevřené nahlášení',
        reports_few: '{{count, figure}} otevřená nahlášení',
        reports_many: '{{count, figure}} otevřeného nahlášení',
        reports_other: '{{count, figure}} otevřených nahlášení',
        notes_one: '{{count, figure}} poznámka výzkumu',
        notes_few: '{{count, figure}} poznámky výzkumu',
        notes_many: '{{count, figure}} poznámky výzkumu',
        notes_other: '{{count, figure}} poznámek výzkumu',
        edit: 'Upravit',
        mergeInto: 'Sloučit do…',
        hideDots: 'Skrýt…',
        unhide: 'Zobrazit znovu',
        save: 'Uložit',
        saveLine: 'Všichni to dostanou při příští synchronizaci.',
        hiddenLine:
          'Skryto. Všem zmizelo z mapy, seznamů i výběru; ponory, které jsou u něj zapsané, si jeho jméno ponechají. Zobrazením se vrátí, jak bylo; co skrytí uzavřelo, zůstane uzavřené.',
        mergedLine:
          'Sloučeno do {{name}}. Jeho ponory teď ukazují tam, pod jmény, se kterými byly zapsány. Vrátit to nejde.',
        mergedLineUnnamed:
          'Sloučeno do jiného místa. Jeho ponory teď ukazují tam, pod jmény, se kterými byly zapsány. Vrátit to nejde.',
        openSurvivor: 'Otevřít {{name}}',
        done: {
          saved: 'Uloženo. Všichni dostanou nový text při příští synchronizaci.',
          hidden: 'Hotovo. Všem zmizí při příští synchronizaci.',
          unhidden: 'Zobrazeno znovu. Všichni ho uvidí při příští synchronizaci.',
        },
        notDone: {
          edit: 'Neuloženo: {{why}}',
          hide: 'Neskryto: {{why}}',
          unhide: 'Nezobrazeno: {{why}}',
        },
        why: {
          hidden: 'místo bylo mezitím skryto.',
          merged: 'místo bylo mezitím sloučeno do jiného.',
          public: 'místo je už veřejné.',
          review: 'místo je znovu v kontrole.',
          changed: 'mezitím se změnilo. Podívejte se na ně znovu a pak rozhodněte.',
        },
        hide: {
          suggestions_one: 'Jeho {{count, figure}} otevřený návrh se zamítne.',
          suggestions_few: 'Jeho {{count, figure}} otevřené návrhy se zamítnou.',
          suggestions_many: 'Jeho {{count, figure}} otevřeného návrhu se zamítne.',
          suggestions_other: 'Jeho {{count, figure}} otevřených návrhů se zamítne.',
          reports_one: 'Jeho {{count, figure}} otevřené nahlášení se uzavře jako vyřízené.',
          reports_few: 'Jeho {{count, figure}} otevřená nahlášení se uzavřou jako vyřízená.',
          reports_many: 'Jeho {{count, figure}} otevřeného nahlášení se uzavře jako vyřízené.',
          reports_other: 'Jeho {{count, figure}} otevřených nahlášení se uzavře jako vyřízené.',
        },
      },
      names: {
        heldName: 'Ve jméně je slovo z vašeho seznamu — které, to server neříká. Platí tak, jak ho potápěč uložil, a nic mu to neřekne.',
        heldUsername:
          'V uživatelském jméně je slovo z vašeho seznamu — které, to server neříká. Platí tak, jak ho potápěč uložil, a nic mu to neřekne.',
        keepName: 'Ponechat jméno',
        keepUsername: 'Ponechat uživatelské jméno',
        removeNameDots: 'Odebrat jméno…',
        newUsernameDots: 'Nové uživatelské jméno…',
        removeTitle: 'Odebrat jméno {{name}}?',
        removeText: 'Účet pak žádné jméno nemá a potápěč si může zvolit jiné. Proč, to mu Ponor neřekne.',
        remove: 'Odebrat',
        newTitle: 'Dát {{username}} nové uživatelské jméno?',
        newText: 'Dostane vymyšlené, jako nový účet, a může si zvolit jiné. Proč, to mu Ponor neřekne.',
        newConfirm: 'Dát nové',
        kept: 'Ponecháno.',
        removed: 'Jméno je odebrané.',
        replaced: 'Uživatelské jméno je teď {{username}}.',
      },
      divers: {
        title: 'Potápěči',
        search: 'Najít potápěče podle jména, uživatelského jména nebo adresy',
        accounts_one: '{{count, figure}} účet',
        accounts_few: '{{count, figure}} účty',
        accounts_many: '{{count, figure}} účtu',
        accounts_other: '{{count, figure}} účtů',
        trustedCount: 'důvěryhodní: {{count, figure}}',
        suspendedCount: 'pozastavení: {{count, figure}}',
        thresholdBefore: 'Důvěryhodný po',
        thresholdAfter: 'schválených místech',
        thresholdSpoken: 'Důvěryhodný po {{count, figure}} schválených místech',
        thresholdLess: 'O jedno méně',
        thresholdMore: 'O jedno více',
        filter: 'Zúžit seznam',
        chipAll: 'Vše',
        chipContributed: 'Přispěli',
        chipTrusted: 'Důvěryhodní',
        chipSuspended: 'Pozastavení',
        chipSpoken: '{{label}}, {{count, figure}}',
        trusted: 'Důvěryhodný',
        suspended: 'Pozastaven',
        noAddress: 'Bez adresy',
        empty: 'Nikdo tu není.',
        emptyText: 'Tomuto filtru neodpovídá žádný účet.',
        none: 'Zatím bez příspěvků',
        approved: 'schváleno: {{count, figure}}',
        inReview: 'v kontrole: {{count, figure}}',
        notAdded: 'nepřidáno: {{count, figure}}',
        suggestions: 'návrhy: {{count, figure}}',
        applied: 'použito: {{count, figure}}',
        reports: 'nahlášení: {{count, figure}}',
        showMore: 'Zobrazit další',
        loading: 'Načítám potápěče…',
        kicker: 'Potápěč',
        kickerSuspended: 'Potápěč · pozastavený',
        since: 'Účet od {{date}}',
        contributions: 'Příspěvky',
        placesApproved: 'Schválená místa',
        placesApprovedPublic: '{{approved, figure}} · veřejně {{published, figure}}',
        inReviewRow: 'V kontrole',
        notAddedRow: 'Nepřidaná',
        suggestionsRow: 'Návrhy oprav',
        suggestionsValue: '{{total, figure}}',
        suggestionsApplied: 'použité: {{count, figure}}',
        suggestionsOpen: 'otevřené: {{count, figure}}',
        reportsRow: 'Odeslaná nahlášení',
        placesAdded: 'Přidaná místa',
        suggestionsSent: 'Odeslané návrhy oprav',
        reviewsWritten: 'Napsané recenze',
        reviewKicker: {
          site: 'Recenze · lokalita',
          centre: 'Recenze · centrum',
        },
        reviewState: {
          held: 'čeká',
          hidden: 'skrytá',
        },
        showAll_one: 'Zobrazit všechny {{count, figure}}',
        showAll_few: 'Zobrazit všechny {{count, figure}}',
        showAll_many: 'Zobrazit všech {{count, figure}}',
        showAll_other: 'Zobrazit všech {{count, figure}}',
        showNewest: 'Zobrazit nejnovějších {{shown, figure}} z {{count, figure}}',
        suggestionKicker: {
          site: 'Návrh · lokalita',
          centre: 'Návrh · centrum',
        },
        suggestionState: {
          open: 'čeká',
          applied: 'použitý',
          rejected: 'zamítnutý',
        },
        trust: 'Důvěra',
        byCount: 'Podle počtu · {{approved, figure}} / {{threshold, figure}}',
        byCountPlain: 'Podle počtu',
        always: 'Vždy',
        never: 'Nikdy',
        trustLine:
          'Podle počtu: důvěryhodný, jakmile počet jeho míst schválených v kontrole dosáhne {{threshold, figure}}. Vždy a Nikdy mají přednost před počtem.',
        trustSaved: 'Důvěra nastavena.',
        yourNote: 'Vaše poznámka · čtete ji jen vy',
        noteSaved: 'Poznámka uložena.',
        noteNotSaved: 'Poznámku se nepodařilo uložit, váš text tu zůstal.',
        suspendDots: 'Pozastavit…',
        suspend: 'Pozastavit',
        suspendTitle: 'Pozastavit {{who}}?',
        suspendKeep: 'Zůstane jim deník, vlastní místa i jejich verze, ale už nic nezveřejní.',
        suspendReview_one: '{{count, figure}} jejich místo v kontrole přejde do stavu Nepřidáno.',
        suspendReview_few: '{{count, figure}} jejich místa v kontrole přejdou do stavu Nepřidáno.',
        suspendReview_many: '{{count, figure}} jejich místa v kontrole přejde do stavu Nepřidáno.',
        suspendReview_other: '{{count, figure}} jejich míst v kontrole přejde do stavu Nepřidáno.',
        suspendOpen_one: '{{count, figure}} jejich otevřený návrh se zamítne.',
        suspendOpen_few: '{{count, figure}} jejich otevřené návrhy se zamítnou.',
        suspendOpen_many: '{{count, figure}} jejich otevřeného návrhu se zamítne.',
        suspendOpen_other: '{{count, figure}} jejich otevřených návrhů se zamítne.',
        suspendReports: 'Jejich nahlášení se uzavřou.',
        suspendReviews: 'Jejich recenze nikdo neuvidí, dokud účet neobnovíte.',
        suspendPublic: 'Jejich veřejná místa zůstávají.',
        suspendNote: 'Vaše poznámka · nepovinná · čtete ji jen vy',
        suspendedOn: 'Pozastaveno {{date}}. Ponor mu to oznámí i s adresou support@ponor.app.',
        suspendedResult: 'Pozastaveno {{date}}: {{places}}, {{suggestions}}, {{reports}}. Ponor mu to oznámí i s adresou support@ponor.app.',
        resultPlaces: 'nepřidaná místa: {{count, figure}}',
        resultSuggestions: 'zamítnuté návrhy: {{count, figure}}',
        resultReports: 'uzavřená nahlášení: {{count, figure}}',
        reinstate: 'Obnovit',
        reinstateLine: 'Obnovením se nic nevrátí: nepřidané místo jde sdílet znovu a půjde do kontroly.',
        reinstated: 'Obnoveno.',
        alreadySuspended: 'Mezitím byl pozastaven, takže se nic neudělalo.',
        notSuspended: 'Už není pozastaven, takže se nic neudělalo.',
      },
      research: {
        title: 'Výzkum',
        subtitle_one: '{{count, figure}} otevřená poznámka',
        subtitle_few: '{{count, figure}} otevřené poznámky',
        subtitle_many: '{{count, figure}} otevřené poznámky',
        subtitle_other: '{{count, figure}} otevřených poznámek',
        nothing: 'Žádné otevřené poznámky',
        empty: 'Tady nejsou žádné poznámky.',
        emptyText: 'Výzkum napíše nové při příštím importu.',
        chipNames: 'Názvy',
        chipPositions: 'Polohy',
        chipConflicts: 'Rozpory',
        chipUnconfirmed: 'Nepotvrzeno',
        chipSpoken: '{{label}}, {{count, figure}}',
        filter: 'Zúžit seznam',
        allCountries: 'Všechny země',
        countrySpoken: '{{name}}, {{count, figure}}',
        showMore: 'Zobrazit další',
        rowSpoken: '{{kicker}}, {{name}}',
        loading: 'Načítám poznámku…',
        kicker: {
          position: 'Poznámka výzkumu · poloha',
          conflict: 'Poznámka výzkumu · rozpor',
          name: 'Poznámka výzkumu · název',
          unconfirmed: 'Poznámka výzkumu · nepotvrzeno',
          other: 'Poznámka výzkumu',
        },
        site: 'Lokalita',
        status: {
          active: 'veřejná',
          pending: 'v kontrole',
          hidden: 'skrytá',
          merged: 'sloučená',
        },
        imported: 'z importu',
        researched: 'prozkoumáno {{date}}',
        otherNotes: 'Další otevřené poznámky k této lokalitě',
        identity: 'Čím podle výzkumu místo je',
        found: 'Co výzkum našel',
        quoteFound: 'citace nalezena',
        noSource: 'bez zdroje',
        movePin: 'Posunout špendlík',
        edit: 'Upravit',
        hideDots: 'Skrýt…',
        closeNote: 'Uzavřít poznámku',
        realClose: 'Je skutečná · uzavřít poznámku',
        close: 'Uzavřít',
        closeSpoken: 'Uzavřít poznámku: {{kind}}',
        saveClose: 'Uložit a uzavřít poznámku',
        savingCloses: 'Uložením se poznámka uzavře.',
        placingLine: 'Posouvejte mapou, dokud špendlík nebude na lokalitě. Uložením se poznámka uzavře.',
        noteKind: {
          name: 'název',
          position: 'poloha',
          conflict: 'rozpor',
          identity: 'identita',
          region: 'oblast',
          other: 'výzkum',
        },
        fact: {
          min_depth_m: 'Nejmělčí místo',
          visibility_min_m: 'Viditelnost od',
          visibility_max_m: 'Viditelnost do',
          water_temp_min_c: 'Voda od',
          water_temp_max_c: 'Voda do',
          current: 'Proud',
          best_months: 'Nejlepší měsíce',
          is_dive_site: 'Je to lokalita k potápění',
          notice: 'Upozornění',
          history: 'Historie',
          highlight: 'Zajímavost',
          hazard: 'Nebezpečí',
          difficulty_wording: 'Náročnost',
          region: 'Oblast',
          other: 'Jiné',
        },
        hide: {
          title: 'Skrýt {{name}}?',
          leaves: 'Zmizí všem z map, seznamů a výběrů při jejich příští synchronizaci.',
          noDives: 'Není u ní zapsaný žádný ponor.',
          dives_one: '{{count, figure}} ponor, který je u ní zapsaný, si její jméno ponechá.',
          dives_few: '{{count, figure}} ponory, které jsou u ní zapsané, si její jméno ponechají.',
          dives_many: '{{count, figure}} ponoru, které jsou u ní zapsané, si její jméno ponechá.',
          dives_other: '{{count, figure}} ponorů, které jsou u ní zapsané, si její jméno ponechá.',
          closes: 'Tato poznámka se s ní uzavře.',
          confirm: 'Skrýt',
        },
        done: {
          closed: 'Uzavřeno. Poznámka zmizela ze seznamu.',
          real: 'Uzavřeno. Lokalita zůstává, jak je.',
          saved: 'Uloženo. Všichni dostanou změnu při příští synchronizaci a poznámka je uzavřená.',
          moved: 'Posunuto. Všichni dostanou novou polohu při příští synchronizaci a poznámka je uzavřená.',
          hidden: 'Skryto. Všem zmizí při příští synchronizaci a poznámka je uzavřená.',
          closedOther: 'Uzavřeno.',
        },
        notDone: {
          close: 'Neuzavřeno: {{why}}',
          edit: 'Neuloženo: {{why}}',
          move: 'Neposunuto: {{why}}',
          hide: 'Neskryto: {{why}}',
        },
        why: {
          closed: 'poznámka se mezitím uzavřela, a tak zmizela ze seznamu.',
          hidden: 'lokalita byla mezitím skryta.',
          merged: 'lokalita byla mezitím sloučena do jiné.',
          changed: 'mezitím se změnila. Podívejte se na ni znovu a pak rozhodněte.',
        },
      },
    },

    accountOffer: {
      title: 'S účtem je to lepší',
      optional: 'Zcela volitelné — Ponor funguje i bez něj.',
      action: 'Přihlásit se nebo vytvořit účet',
      or: 'nebo',
    },

    accountPerks: {
      backupWord: 'Zálohy',
      devicesWord: 'Všechna zařízení',
      communityWord: 'Komunita',
      backup: 'Ponory zálohované hned při zápisu',
      devices: 'Deník i na vašich dalších zařízeních',
      community: 'Sdílejte nové lokality a centra s ostatními potápěči',
    },

    account: {
      heading: 'Účet',
      signInHeading: 'Přihlášení',
      signUpHeading: 'Nový účet',
      signUpNote: 'Pošleme vám e-mail s odkazem pro potvrzení adresy. Otevřete ho na tomto telefonu a budete přihlášeni.',
      privacyNote: 'Soukromí: co uchováváme a proč',
      noNewAccountsTitle: 'Dnes už nový účet založit nejde',
      noNewAccountsText:
        'K novému účtu posíláme e-mail a dnešní počet už je vyčerpaný. Zkuste to prosím zítra. Deník zatím funguje v telefonu dál.',
      forgotPassword: 'Zapomněli jste heslo?',
      resetSent: 'Pokud k té adrese existuje účet, posíláme na ni odkaz pro nastavení nového hesla. Otevřete ho na tomto telefonu.',
      signingIn: 'Přihlašuji…',
      emailConfirmed: 'E-mail je potvrzený a jste přihlášeni.',
      newPasswordHeading: 'Nové heslo',
      newPassword: 'Nové heslo',
      savePassword: 'Uložit heslo',
      passwordChanged: 'Heslo je změněné.',
      divesComeWithYou: 'Ponory, které už v telefonu máte, půjdou s vámi.',
      signedInSub: 'Vaše ponory se zálohují do tohoto účtu a synchronizují do dalších zařízení.',
      signIn: 'Přihlásit se',
      createAccount: 'Vytvořit účet',
      switchToSignUp: 'Vytvořit si účet',
      switchToSignIn: 'Účet už mám',
      email: 'E-mail',
      password: 'Heslo',
      signedInAs: 'Přihlášen jako',
      /** All four forms, and the participle moves with the count as well as the noun —
       * *byl přidán* · *byly přidány* · *bylo přidáno*. English moves only its verb. */
      adopted_one: 'Z tohoto telefonu byl do vašeho deníku přidán {{count, figure}} ponor.',
      adopted_few: 'Z tohoto telefonu byly do vašeho deníku přidány {{count, figure}} ponory.',
      adopted_many: 'Z tohoto telefonu bylo do vašeho deníku přidáno {{count, figure}} ponoru.',
      adopted_other: 'Z tohoto telefonu bylo do vašeho deníku přidáno {{count, figure}} ponorů.',
      keptLogbook: 'V telefonu je deník účtu {{account}}. Přihlášení k jinému účtu ho tu nahradí — v tom účtu zůstane.',
      /** *změna není odeslaná* · *změny nejsou odeslané* · *změn není odesláno*, and the verb at the
       * end agrees too (*odešle se* · *odešlou se*). */
      keptLogbookUnsent_one:
        'V telefonu je deník účtu {{account}} a {{count, figure}} změna v něm není odeslaná. Přihlaste se jako {{account}} a odešle se.',
      keptLogbookUnsent_few:
        'V telefonu je deník účtu {{account}} a {{count, figure}} změny v něm nejsou odeslané. Přihlaste se jako {{account}} a odešlou se.',
      keptLogbookUnsent_many:
        'V telefonu je deník účtu {{account}} a {{count, figure}} změny v něm není odesláno. Přihlaste se jako {{account}} a odešlou se.',
      keptLogbookUnsent_other:
        'V telefonu je deník účtu {{account}} a {{count, figure}} změn v něm není odesláno. Přihlaste se jako {{account}} a odešlou se.',
      removeKept: 'Odstranit ho z telefonu',
      removeKeptTitle: 'Odstranit tento deník?',
      removeKeptBody_one: '{{count, figure}} změna v něm nebyla nikdy odeslaná a ztratí se.',
      removeKeptBody_few: '{{count, figure}} změny v něm nebyly nikdy odeslané a ztratí se.',
      removeKeptBody_many: '{{count, figure}} změny v něm nebylo nikdy odesláno a ztratí se.',
      removeKeptBody_other: '{{count, figure}} změn v něm nebylo nikdy odesláno a ztratí se.',
      removeKeptRest: 'Zbytek zůstává v účtu {{account}}.',
      removeKeptRestUnnamed: 'Zbytek zůstává v tom účtu.',
      removeKeptConfirm: 'Odstranit',
      removeKeptFailed: 'Ten deník se z telefonu nepodařilo odstranit. Zkuste to znovu.',
      replacedLogbook: 'Deník účtu {{account}} byl z telefonu odstraněn. V tom účtu zůstává.',
      replacedLogbookUnnamed: 'Deník účtu, který byl přihlášený předtím, byl z telefonu odstraněn. V tom účtu zůstává.',
      signOut: 'Odhlásit se',
      signOutTitle: 'Odhlásit se?',
      signOutBody:
        'Váš deník bude z tohoto zařízení odstraněn. Zůstane ve vašem účtu a po opětovném přihlášení se vrátí.',
      checkEmail: 'Zkontrolujte e-mail',
      sentTo: 'Odesláno na',
      openTheLink: 'Otevřete odkaz v tom e-mailu na tomto telefonu a budete přihlášeni.',
      nothingArrives:
        'Nic nepřišlo? Adresa může být špatně, nebo už k ní účet existuje — zkuste se přihlásit.',
      backToSignIn: 'Zpět na přihlášení',
      resetHeading: 'Obnovení hesla',
      resetSub: 'Pošleme vám e-mailem odkaz pro nastavení nového hesla. Otevřete ho na tomto telefonu.',
      sendLink: 'Poslat odkaz',
      noBackendRefused: 'Nastavení Supabase v tomto buildu bylo odmítnuto: {{cause}}',
      noBackendMissing: 'Tento build nemá backend, takže není kam se přihlásit. Chybí: {{missing}}.',
    },

    auth: {
      emailRequired: 'Zadejte svoji e-mailovou adresu.',
      passwordRequired: 'Zadejte svoje heslo.',
      credentialsRejected: 'Tento e-mail a heslo neodpovídají žádnému účtu.',
      emailTaken: 'K tomuto e-mailu už účet existuje — přihlaste se.',
      passwordTooWeak: 'To heslo je příliš slabé — zkuste delší.',
      emailMalformed: 'Tohle nevypadá jako e-mailová adresa.',
      signupDisabled: 'Nové účty jsou teď vypnuté.',
      tooManyTries: 'Příliš mnoho pokusů. Počkejte minutu a zkuste to znovu.',
      confirmationRequired:
        'Tento účet zatím není potvrzený. Otevřete odkaz v e-mailu, který na tu adresu přišel, a pak se přihlaste.',
      serverUnreachable:
        'Server se nepodařilo kontaktovat — buď tu není připojení, nebo server nefunguje. Váš deník je v bezpečí v telefonu; zkuste to později.',
      signInFailed: 'Přihlášení se nezdařilo. Zkuste to znovu.',
      signUpFailed: 'Účet se nepodařilo vytvořit. Zkuste to znovu.',
      resetFailed: 'E-mail pro obnovení hesla se nepodařilo odeslat. Zkuste to znovu.',
      mailsUsedUpSignUp:
        'Dnes už další e-mail poslat nemůžeme. Účet se nevytvořil, zkuste to prosím zítra. Váš deník zůstává v telefonu.',
      mailsUsedUpReset: 'Dnes už další e-mail poslat nemůžeme. Zkuste to prosím zítra.',
      mailFailedSignUp: 'E-mail se teď nepodařilo odeslat. Účet se nevytvořil, zkuste to později.',
      mailFailedReset: 'E-mail se teď nepodařilo odeslat. Zkuste to později.',
      linkExpired: 'Platnost odkazu vypršela. Požádejte o nový.',
      linkNotValid: 'Tento odkaz už neplatí. Zkuste se přihlásit heslem, nebo požádejte o nový.',
      confirmedLate: 'E-mail je potvrzený, ale na přihlášení odkazem už je pozdě. Přihlaste se heslem.',
      linkFailed: 'Tento odkaz na tomto telefonu použít nejde. Přihlaste se e-mailem a heslem.',
      keptLogbookRefused_one:
        'Nepřihlášeno: {{count, figure}} změna v deníku účtu {{account}} není odeslaná. Nejdřív se přihlaste jako {{account}}, aby se odeslala.',
      keptLogbookRefused_few:
        'Nepřihlášeno: {{count, figure}} změny v deníku účtu {{account}} nejsou odeslané. Nejdřív se přihlaste jako {{account}}, aby se odeslaly.',
      keptLogbookRefused_many:
        'Nepřihlášeno: {{count, figure}} změny v deníku účtu {{account}} není odesláno. Nejdřív se přihlaste jako {{account}}, aby se odeslaly.',
      keptLogbookRefused_other:
        'Nepřihlášeno: {{count, figure}} změn v deníku účtu {{account}} není odesláno. Nejdřív se přihlaste jako {{account}}, aby se odeslaly.',
      keptLogbookRefusedUnnamed_one:
        'Nepřihlášeno: {{count, figure}} změna v deníku v tomto telefonu není odeslaná. Nejdřív se přihlaste k účtu, ze kterého je, aby se odeslala.',
      keptLogbookRefusedUnnamed_few:
        'Nepřihlášeno: {{count, figure}} změny v deníku v tomto telefonu nejsou odeslané. Nejdřív se přihlaste k účtu, ze kterého je, aby se odeslaly.',
      keptLogbookRefusedUnnamed_many:
        'Nepřihlášeno: {{count, figure}} změny v deníku v tomto telefonu není odesláno. Nejdřív se přihlaste k účtu, ze kterého je, aby se odeslaly.',
      keptLogbookRefusedUnnamed_other:
        'Nepřihlášeno: {{count, figure}} změn v deníku v tomto telefonu není odesláno. Nejdřív se přihlaste k účtu, ze kterého je, aby se odeslaly.',
      samePassword: 'To je vaše současné heslo. Zvolte jiné.',
      passwordChangeFailed: 'Nové heslo se nepodařilo uložit. Zkuste to znovu.',
      signOutUnavailable: 'Odhlášení zatím neumí toto zařízení vyčistit, takže se nic neodhlásilo.',
      wipeFailed: 'Deník v tomto zařízení se nepodařilo vymazat, takže se nic neodhlásilo.',
      unpushedChanges:
        'Tento telefon má ponory, které váš účet ještě nedostal. Nic se nevymazalo a jste stále přihlášeni — zkuste to znovu později.',
      signOutFailed: 'Deník tohoto zařízení byl vymazán, ale odhlášení se nedokončilo. Zkuste to znovu.',
      startOverUnavailable: 'Tento build neumí vyčistit zařízení, takže se nic nesmazalo.',
      startOverFailed:
        'Váš účet je prázdný, ale deník v tomto zařízení se nepodařilo vymazat. Zkuste to znovu.',
      deleteAccountUnavailable:
        'Tento build neumí vyčistit zařízení, takže se nesmazal ani váš účet.',
      deleteAccountFailed:
        'Váš účet se nepodařilo kontaktovat, takže se nic nesmazalo. Zkuste to znovu později.',
      accountChanged: 'Přihlášený účet se mezitím změnil, takže se nic nesmazalo.',
      accountDeletedDeviceKept:
        'Váš účet je smazaný, ale deník v tomto zařízení se nepodařilo vymazat. Odstraněním aplikace ho smažete.',
    },
  },
};
