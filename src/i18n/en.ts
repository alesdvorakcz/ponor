import type {
  Agency,
  Service,
  SiteType,
  SuitableFor,
  Configuration,
  ConditionLevel,
  Entry,
  GearType,
  Salinity,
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
 * **English, and it is not a translation of Ponor — it is Ponor.**
 *
 * Every string below was lifted verbatim out of the module or screen that used to hold it as a
 * literal; not one English word changed in the move, which is the only thing that makes this
 * diff reviewable against the app that shipped before it. Anything that reads wrong here read
 * wrong before, and the place to fix it is a separate change.
 *
 * This file is also the **shape** of `cs.ts`: `i18n/index.test.ts` walks both and requires the
 * same key set on each side, plural suffixes normalised away, so a key added here without a
 * Czech word fails a gate rather than silently falling back for ever (§1's "never block" is
 * about a *diver*, not about us).
 *
 * **Every closed vocabulary is tied to `domain/types.ts` at compile time** (`satisfies
 * Record<Entry, string>` and its siblings). §4.1's rule is "derive, or tie at compile time",
 * and this is where translation could have quietly broken it: `format/display.ts` used to read
 * these values through one shared `capitalize`, so a new member of `ENTRY_VALUES` capitalised
 * itself and needed nothing here. Words cannot be derived, so the tie takes over — adding a
 * value to a vocabulary is now a type error in this file and in `cs.ts` until somebody names
 * it in both languages.
 *
 * **Plurals are i18next's, and Czech has four forms where English has two** (§0.5). A key that
 * takes a count is written `_one`/`_other` here and `_one`/`_few`/`_many`/`_other` in `cs.ts`;
 * `Intl.PluralRules` picks between them, so nothing in this app compares a count with 1.
 *
 * **A count phrase is not always composable, and Czech is what proves it.** English embeds
 * "5 dives" into a sentence unchanged; Czech governs the noun's case from whatever stands in
 * front of it, so *"posledních 5 ponorů"* needs a different form of the same noun than *"5
 * ponorů"* does. Where a sentence embeds a count it therefore carries its own plural forms
 * (`stats.rmvWindow`) rather than interpolating `format/display.ts`'s standalone phrase. That
 * is not a second owner of the plural rule — i18next owns it, once — it is the same rule
 * applied to a different noun form.
 */
export const en = {
  translation: {
    /**
     * The four tab labels (`navigation/tabs.ts`). Two of the four screens behind them are still
     * English; the bar is one object and half of it in each language would be worse than either.
     */
    tabs: {
      dives: 'Dives',
      map: 'Map',
      stats: 'Stats',
      settings: 'Settings',
    },

    /**
     * Every closed vocabulary a form offers (`domain/types.ts`), as the word a diver reads.
     * `format/display.ts` is still the only module that turns a stored value into one of these;
     * what changed is where it gets the word.
     */
    vocabulary: {
      entry: { shore: 'Shore', boat: 'Boat', other: 'Other' } satisfies Record<Entry, string>,
      salinity: { salt: 'Salt', fresh: 'Fresh' } satisfies Record<Salinity, string>,
      waterBody: {
        ocean: 'Ocean',
        lake: 'Lake',
        river: 'River',
        quarry: 'Quarry',
        cave: 'Cave',
        pool: 'Pool',
      } satisfies Record<WaterBody, string>,
      tankMaterial: { steel: 'Steel', alu: 'Alu' } satisfies Record<TankMaterial, string>,
      /** The material inside a cylinder's name (*12 l steel*), where the chip's capital would shout. */
      tankMaterialInline: { steel: 'steel', alu: 'alu' } satisfies Record<TankMaterial, string>,
      /** What a cylinder is for, as the dive detail's cluster heading and a sidemount side's row. */
      tankRole: {
        back: 'Back gas',
        left: 'Left',
        right: 'Right',
        stage: 'Stage',
        deco: 'Deco',
        bailout: 'Bailout',
      } satisfies Record<TankRole, string>,
      configuration: {
        single: 'Single',
        twinset: 'Twinset',
        sidemount: 'Sidemount',
      } satisfies Record<Configuration, string>,
      weather: {
        sunny: 'Sunny',
        cloudy: 'Cloudy',
        overcast: 'Overcast',
        rainy: 'Rainy',
        windy: 'Windy',
        foggy: 'Foggy',
      } satisfies Record<Weather, string>,
      visibility: { high: 'High', average: 'Average', low: 'Low' } satisfies Record<Visibility, string>,
      /** The twelve kinds of gear a diver can own (#58); the drawings are `gear.*` in `conditionIconData.ts`. */
      gearType: {
        regulator: 'Regulator',
        bcd: 'BCD / wing',
        computer: 'Computer',
        mask: 'Mask',
        fins: 'Fins',
        suit: 'Suit',
        hood: 'Hood',
        gloves: 'Gloves',
        boots: 'Boots',
        torch: 'Torch',
        camera: 'Camera',
        other: 'Other',
      } satisfies Record<GearType, string>,
      suit: {
        none: 'None',
        shorty: 'Shorty',
        wet: 'Wet',
        semidry: 'Semidry',
        dry: 'Dry',
      } satisfies Record<Suit, string>,
      weightsFeel: { under: 'Under', good: 'Good', over: 'Over' } satisfies Record<WeightsFeel, string>,
      /** A dive site's kind, what it suits (read after *Suitable for*), and a centre's services
       * and agencies — the token sets of #31. Agency names are the agencies' own, in both languages. */
      siteTypes: {
        wreck: 'Wreck',
        reef: 'Reef',
        wall: 'Wall',
        pinnacle: 'Pinnacle',
        canyon: 'Canyon',
        swim_through: 'Swim-through',
        muck: 'Muck',
        drift: 'Drift',
        blue_water: 'Blue water',
      } satisfies Record<SiteType, string>,
      /** The two dive features that are not a site type (#63); the site types read as `siteTypes`. */
      diveFeatures: { night: 'Night', training: 'Training' },
      suitableFor: {
        open_water: 'Open Water',
        advanced: 'Advanced',
        experienced: 'Experienced',
        technical: 'Technical',
      } satisfies Record<SuitableFor, string>,
      services: {
        air: 'Air',
        nitrox: 'Nitrox',
        trimix: 'Trimix',
        rental: 'Rental',
        courses: 'Courses',
        boat: 'Boat dives',
        shore: 'Shore dives',
        repair: 'Repair',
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
        other: 'Other',
      } satisfies Record<Agency, string>,
      unitSystem: { metric: 'Metric', imperial: 'Imperial' } satisfies Record<UnitSystem, string>,
      /** The three 0–3 condition scales. Three tables and not one: level 1 is a *Small* wave,
       * a *Light* current and *Some* surge (`format/display.ts`). */
      waves: { '0': 'Flat', '1': 'Small', '2': 'Medium', '3': 'Large' } satisfies Record<ConditionLevel, string>,
      current: { '0': 'None', '1': 'Light', '2': 'Medium', '3': 'Strong' } satisfies Record<ConditionLevel, string>,
      surge: { '0': 'None', '1': 'Some', '2': 'Medium', '3': 'Strong' } satisfies Record<ConditionLevel, string>,
    },

    /** The mix's name where it has one (#44); EAN and Trimix are the same word in both languages. */
    gasMix: {
      air: 'Air',
    },

    /** A cylinder's name where it has none of its own (*12 l steel*). */
    cylinder: {
      named: '{{size}} {{material}}',
    },

    /** The four plurals the app counts things with. All four are `format/display.ts`'s. */
    count: {
      dives_one: '{{count, figure}} dive',
      dives_other: '{{count, figure}} dives',
      sites_one: '{{count, figure}} site',
      sites_other: '{{count, figure}} sites',
      centres_one: '{{count, figure}} centre',
      centres_other: '{{count, figure}} centres',
      /** How many readings the depth profile was drawn from (`formatSampleCount`) — the
       * caption under §0.4's chart, beside the interval the device actually used. */
      samples_one: '{{count, figure}} sample',
      samples_other: '{{count, figure}} samples',
      changesWaiting_one: '{{count, figure}} change waiting to sync',
      changesWaiting_other: '{{count, figure}} changes waiting to sync',
    },

    /** Words that stand beside a figure. The unit symbols themselves (m, ft, bar, psi, °C, min,
     * l, mm) are not here: they are the same marks in both languages, and `format/units.ts`
     * owns them. */
    figure: {
      deepest: 'deepest {{depth}}',
      lastOn: 'last {{date}}',
      /**
       * `formatCoverage` — "7 of 24 dives". `{{total}}` already carries its own noun, which is
       * the half Czech cannot copy: *z* governs the genitive, so a nominative count phrase
       * dropped in after it reads `1 z 2 lokality` where the language wants `ze 2 lokalit`.
       *
       * **So the two languages hang the noun on different numbers**, and that is why this one
       * template takes four values for two figures. English says *7 of 24 dives* — the noun on
       * the total, as it always has. Czech says *7 ponorů z 24* (`{{onMapCount}} z {{count, figure}}`):
       * the noun rides the FIRST number, in the nominative phrase `count.dives` already owns,
       * and the preposition is left governing a bare numeral, which has no case to get wrong.
       *
       * `{{count, figure}}` is the total, and it is here for Czech's sake alone — `z` vocalises to *ze*
       * before 2, 3 and 4, which is exactly i18next's `few`. English holds one form and no
       * suffix; i18next falls back from a missing `_one`/`_other` to the bare key, which is
       * what keeps this sentence byte-identical to the one that shipped.
       */
      coverage: '{{onMap}} of {{total}}',
      /**
       * **The mark between a figure's whole part and its fraction**, and the one piece of this
       * file that is not a word. It is here rather than in `format/units.ts` because it is a
       * fact about a language and this is where the language's facts live — and because a
       * reviewer comparing `en` with `cs` should be able to see `.` become `,` in the same
       * place they see every other difference.
       *
       * §10's depth bands are computed from the stored metre value and never from this text,
       * so a Czech comma cannot move a dive between bands. Nothing in the app parses a
       * formatted figure back into a number; `format/units.ts`'s `displayValueFor` hands the
       * form a `number`, not a string.
       */
      decimalSeparator: '.',
    },

    /**
     * How a calendar date is written. `{{month}}` is filled from `date.month.*` below, which is
     * where the two languages differ most: English writes an abbreviated month **name**,
     * Czech a **numeral**, and the pattern supplies the punctuation each needs.
     *
     * `domain/trips.ts` reads the parts two dates share back out of this string, so a pattern must be
     * the day, the month and the year, in that order, with one space between them.
     */
    date: {
      long: '{{day}} {{month}} {{year}}',
      month: {
        jan: 'Jan',
        feb: 'Feb',
        mar: 'Mar',
        apr: 'Apr',
        may: 'May',
        jun: 'Jun',
        jul: 'Jul',
        aug: 'Aug',
        sep: 'Sep',
        oct: 'Oct',
        nov: 'Nov',
        dec: 'Dec',
      },
    },

    /** What a row is called when the thing behind it has no name of its own, plus what a screen
     * reader is told a map mark is. */
    place: {
      /** The top row's trailing word on a place's page: *Edit* on the diver's own place that is not
       * public, *Suggest a correction* on a public one (#54). */
      edit: 'Edit',
      suggest: 'Suggest a correction',
      unnamedSite: 'Unnamed site',
      unnamedCenter: 'Unnamed centre',
      siteMark: '{{name}}, dive site',
      centerMark: '{{name}}, dive centre',
      /** A centre's two groups of facts (#31): on the create page, and on its own page. */
      contact: 'Contact',
      services: 'Services',
      /** The ⋯ on a public place's top row (#57), the same words as the dive's own. */
      moreActions: 'More actions',
    },

    /**
     * A review (#43), as it is read. A line of facts has no labels beside its values, so each says what it is
     * about; the depth is drawn first, by the card.
     */
    review: {
      aDiver: 'A diver',
      update: 'Update',
      updateOn: 'Update · {{day}}',
      /** The section on a place's page and the page of them all. */
      title: 'Reviews',
      titleCount: 'Reviews · {{count, figure}}',
      rating: 'Rating',
      divers_one: '{{count, figure}} diver',
      divers_other: '{{count, figure}} divers',
      aspect: { boat: 'Boat and gear', guides: 'Guides', safety: 'Safety', value: 'For the money' } satisfies Record<CentreAspect, string>,
      yours: 'Your review',
      standing: {
        held: 'In review. Others see it once it’s checked.',
        heldUpdate: 'In review. Others see this update once it’s checked.',
        hidden: 'Not shown to others: “{{reason}}”',
        hiddenPlain: 'Not shown to others.',
        hiddenUpdate: 'This update isn’t shown to others: “{{reason}}”',
        hiddenUpdatePlain: 'This update isn’t shown to others.',
      },
      all_one: 'All {{count, figure}} review',
      all_other: 'All {{count, figure}} reviews',
      allWithWords: 'All {{count, figure}} with words',
      withoutWords: 'Without words · {{count, figure}}',
      allWithoutWords: 'All {{count, figure}} without words',
      withWordsTitle: 'Reviews with words',
      withoutWordsTitle: 'Reviews without words',
      /** Under a centre's reviews: what the number of dives is, and that nobody checks it. */
      centreNote: 'Each one says how many dives its writer logged with the centre. Ponor can’t check that they took place.',
      failed: 'The reviews couldn’t be loaded.',
      restFailed: 'The rest couldn’t be loaded.',
      none: 'No reviews yet.',
      openWriter: 'Opens what they have written',
      openPlace: 'Opens its page',
      moreActions: 'More about the review by {{who}}',
      sent: 'Report sent. We’ll look at it.',
      /** The page of a diver. */
      diver: {
        reviews_one: '{{count, figure}} review with words',
        reviews_other: '{{count, figure}} reviews with words',
        gone: 'There is nothing to read here any more.',
        moreActions: 'More about this diver',
      },
      /** ⋯ on a review. */
      act: {
        report: 'Report this review',
        reportMeta: 'Only Ponor reads it',
        block: 'Block this diver',
        blockMeta: 'You won’t see what they write any more',
        blockLine: 'You won’t see what {{who}} writes any more. They aren’t told.',
        blockGuest: 'Blocking a diver needs an account.',
        blockFailed: 'The diver isn’t blocked: the server couldn’t be reached.',
      },
      /** The report's page after a reload: it knows a review only from the one it was opened from. */
      reportGone: 'Open the report again from the review itself.',
      reportHint: 'You only disagree with it? Write your own.',
      blocked: {
        title: 'Blocked divers',
        line: 'You don’t see what they write. They aren’t told.',
        unblock: 'Unblock',
        unblockWho: 'Unblock {{who}}',
        failed: 'Not unblocked: the server couldn’t be reached.',
        none: 'You block nobody.',
        notLoaded: 'The list couldn’t be loaded.',
        open: 'Opens the divers you block',
      },
      facts: {
        visibility: { high: 'visibility high', average: 'visibility average', low: 'visibility low' } satisfies Record<Visibility, string>,
        visibilityDistance: 'visibility {{distance}}',
        waves: { '0': 'flat sea', '1': 'small waves', '2': 'medium waves', '3': 'large waves' } satisfies Record<ConditionLevel, string>,
        current: { '0': 'no current', '1': 'light current', '2': 'medium current', '3': 'strong current' } satisfies Record<ConditionLevel, string>,
        surge: { '0': 'no surge', '1': 'some surge', '2': 'medium surge', '3': 'strong surge' } satisfies Record<ConditionLevel, string>,
        weather: {
          sunny: 'sunny',
          cloudy: 'cloudy',
          overcast: 'overcast',
          rainy: 'rainy',
          windy: 'windy',
          foggy: 'foggy',
        } satisfies Record<Weather, string>,
        boat: 'boat and gear {{rating, figure}}',
        guides: 'guides {{rating, figure}}',
        safety: 'safety {{rating, figure}}',
        value: 'for the money {{rating, figure}}',
        noDivesWith: 'no dive logged with them',
        divesWith_one: 'after {{count, figure}} dive with them',
        divesWith_other: 'after {{count, figure}} dives with them',
      },
    },

    /** Reporting a public place (#57). */
    report: {
      action: { site: 'Report this site', center: 'Report this centre' },
      /** What a guest's *Report* says, in the sign-in sheet. */
      guestLine: 'Reports come from signed-in divers.',
      head: 'Only Ponor reads your report, and we look at every one.',
      whatsWrong: 'What’s wrong',
      reason: { offensive: 'Offensive', spam: 'Spam or ads', personal: 'Personal details', other: 'Something else' },
      factsHint: 'The facts are wrong — the pin, the depth? Suggest a correction instead.',
      send: 'Send report',
      /** The reasons the quiet *Send report* gives, above it. */
      nothing: 'Choose what’s wrong to send it.',
      needsNote: 'Say what it is in the note to send it.',
      /** The note's placeholder with *Something else*, where the note is what we act on: never empty (#57). */
      noteNeeded: 'required',
      off: 'Reports are off for your account. If something here is wrong, write to {{address}}.',
      /** The page for a place that is not (or no longer) public. */
      gone: 'This place is no longer in the community catalogue, so there is nothing to report.',
    },

    /** The diver's own gear (#58): what an item with neither name nor known type is called. */
    gear: {
      untitled: 'Item',
      newHeading: 'New item',
      editHeading: 'Edit item',
      name: 'Name',
      type: 'Type',
      add: 'Add item',
      save: 'Save item',
      refusal: 'Give it a name or a type.',
      usedOn_one: 'Used on {{count, figure}} dive',
      usedOn_other: 'Used on {{count, figure}} dives',
      retire: 'Retire item',
      retireNote_one: 'It leaves the dive form, and stays on the {{count, figure}} dive it went on.',
      retireNote_other: 'It leaves the dive form, and stays on the {{count, figure}} dives it went on.',
      /** The retired line when the dives could not be counted: the date alone, never a made-up zero. */
      retiredSince: 'Retired {{date}}',
      retiredOn_one: 'Retired {{date}} · on {{count, figure}} dive',
      retiredOn_other: 'Retired {{date}} · on {{count, figure}} dives',
      /** The retired line: its figures (`retiredOn`), then why it is gone. */
      retiredLine: '{{figures}} — the dive form no longer offers it.',
      unretire: 'Put back in use',
      delete: 'Delete item',
      deleteNote: 'No dive has it, so it can go entirely.',
      deleteTitle: 'Delete this item?',
      deleteBody: "It will be removed from your gear. This can't be undone.",
      saveFailed: "Couldn't save that item. Try again.",
      deleteFailed: "Couldn't delete that item. Try again.",
      notFound: "Couldn't find that item — it may have been deleted.",
    },

    /** §3's certification wallet — the card's own summary line, and the editor that writes it. */
    certification: {
      untitled: 'Certification',
      cardNumber: '#{{number}}',
      issued: 'issued {{date}}',
      expires: 'expires {{date}}',
      expired: 'expired {{date}}',
      // #144: a card that does not expire, on its row on *Certifications* (#163), where a date would go.
      noExpiry: 'doesn’t expire',
      addHeading: 'Add certification',
      editHeading: 'Edit certification',
      agency: 'Agency',
      course: 'Course',
      cardNumberLabel: 'Card number',
      issuedLabel: 'Issued',
      expiresLabel: 'Expires',
      neverExpires: 'Doesn’t expire',
      empty: 'Add at least one detail — the agency, the course, a card number or a date.',
      save: 'Save certification',
      saveFailed: "Couldn't save that certification. Try again.",
      deleteLabel: 'Delete certification',
      deleteTitle: 'Delete this certification?',
      deleteBody: "It will be removed from your wallet. This can't be undone.",
      deleteFailed: "Couldn't delete that certification. Try again.",
      notFound: "Couldn't find that certification — it may have been deleted.",
    },

    /** §3's RMV trend, said as a direction. Neutral on purpose: a lower figure is not "better". */
    trend: {
      steady: 'steady',
      down: 'down from {{before}}',
      up: 'up from {{before}}',
    },

    /**
     * §3's Stats tab. `rmvWindow` carries its own plural, because Czech declines the noun after
     * "the last …" and a count phrase interpolated there would be nominative.
     *
     * **The counter labels are this screen's, not `field.*`'s**, and §4.1's rule for a
     * deliberate near-duplicate is to say which question each answers. `field.rmv` names *this
     * dive's* gas figure on the dive detail; `stats.rmv` names the mean over a window of recent
     * dives. They are the same three letters about two different subjects, and a shared key
     * would tie a logbook's aggregate to a dive's row.
     */
    stats: {
      title: 'Stats',
      rmvWindow_one: 'Averaged over the last {{count, figure}} dive with gas recorded.',
      rmvWindow_other: 'Averaged over the last {{count, figure}} dives with gas recorded.',
      groupGas: 'Gas',
      dives: 'Dives',
      underwater: 'Underwater',
      deepest: 'Deepest',
      sites: 'Sites',
      countries: 'Countries',
      rmv: 'RMV',
      trend: 'Trend',
      allTime: 'All time',
      avgDepth: 'Avg depth',
      byBand: 'Dives by depth band',
      byCountry: 'Dives by country',
      since: 'since {{date}}',
      lastDiveToday: 'last dive today',
      lastDiveYesterday: 'last dive yesterday',
      lastDiveDaysAgo_one: 'last dive {{count, figure}} day ago',
      lastDiveDaysAgo_other: 'last dive {{count, figure}} days ago',
      countryDives_one: 'dive',
      countryDives_other: 'dives',
      noMaxDepth_one: '{{count, figure}} dive records no max depth.',
      noMaxDepth_other: '{{count, figure}} dives record no max depth.',
      noCountry_one:
        '{{count, figure}} dive has no country yet. Countries come from sites in the shared catalogue.',
      noCountry_other:
        '{{count, figure}} dives have no country yet. Countries come from sites in the shared catalogue.',
      /** Screen-reader label of one depth-band row: the range, then its dive count. */
      bandRow: '{{range}}: {{dives}}',
      nothingLogged: 'Nothing to count yet. Log a dive and this fills itself in.',
      /**
       * **What would fill the country list, said as an instruction rather than as a diagnosis**
       * (M3n; in place of the list since #4). It read "None of your dives names one that knows its country yet", which is
       * accurate and tells a diver nothing they can act on — and it fires for every diver who
       * has not signed in, which is the app's default state (§5), with dives pinned in three
       * countries on the map one tab over.
       *
       * A country belongs to a catalogue site (`countryRows`, domain/logbookStats.ts), and
       * a site gets one from its pin when it is published — so picking or adding a site is the
       * act, and this says so. Deriving a country from the DIVE's own pin instead would need a
       * reverse-geocode per dive (`platform/geocode.ts` is a network call), which a stats screen
       * cannot do on read and a boat cannot do at all; it is on §9's shelf.
       */
      countriesUnknown:
        'Countries come from sites in the shared catalogue. Pick or add a site on a dive and its country counts here.',
      refresher: 'Over six months since your last dive. A refresher is worth booking before the next one.',
      /** What a screen reader hears instead of the RMV bars (`RmvSparkline`). */
      rmvSeries: 'Each dive, oldest to newest: {{values}}',
    },

    /** What the app says when it cannot read something whole (`domain/logbook.ts`,
     * `screens/CertificationScreen.tsx`). */
    unreadable: {
      logbook: "Couldn't open your logbook. Try closing and reopening the app.",
      catalogue: "Couldn't read the community catalogue. Try closing and reopening the app.",
      certifications: "Couldn't load your certifications. Try again.",
      gear: "Couldn't load your gear. Try again.",
      /** A second browser tab, while the first holds the logbook (`db/client.web.ts`, #26). */
      openElsewhere: 'Ponor is open in another tab. Close it, and your logbook opens here.',
      /** An older page of the app over a logbook a newer one has had, when reloading by itself did not
       * bring the newer one (`db/client.web.ts`, #142). */
      newerVersion: 'A newer version of Ponor has already opened this logbook. Try reloading the page in a few minutes.',
    },

    /** What a browser tab opened by a mail's link says while another tab holds the logbook (#173):
     * the link's result as the page's heading, a line under it, and where the logbook is. */
    linkPage: {
      confirmed: 'Email confirmed',
      passwordChanged: 'Password changed',
      signedIn: 'You’re signed in, and your dives back up to this account.',
      logbookElsewhere: 'Your logbook is open in another tab. Carry on there, or close it and it opens here.',
      failed: 'That link doesn’t work',
      /** Pressed again in the mail, or too late, by a diver who is signed in. */
      usedSignedIn: 'It works once, and it has been used or has run out. You’re signed in all the same.',
      unreachable: 'No answer from the server',
      unreachableSub: 'The link hasn’t been used yet. Check your connection and try again.',
      again: 'Try again',
      /** #115: the tab with the logbook ended the sign-in, and says there what can be done. */
      turnedAway: 'Not signed in',
      turnedAwaySub:
        'The logbook in the other tab belongs to another account, and changes in it were never sent. Go to that tab to decide what happens to it.',
    },

    /** The rail (`AppRail`, #143): spoken only, the control is a glyph. Its rows are
     * `tabs.*` and its button the form's own title. */
    rail: {
      fold: 'Collapse the menu',
      unfold: 'Expand the menu',
    },

    /** The web app's start, while the logbook opens (`components/StartPage.tsx`, #151). The mark's
     * word is the name, in every language. */
    start: {
      mark: 'Ponor',
      opening: 'Opening your logbook…',
    },

    /** What an unfinished dive is missing (#40, `domain/unfinished.ts`): the short words on the
     * Dives list's tag, the long ones on the dive page's card. */
    unfinished: {
      missing: 'Missing: {{list}}',
      cardTitle: 'Fill in what’s missing',
      /** The *Fill in* page (`DiveFormScreen`, `mode="fill"`): its heading, its two clusters, and
       * the row that switches it to the full form. */
      fillHeading: 'Fill in dive #{{number}}',
      clusterMissing: 'Missing',
      clusterUsual: 'You usually add',
      fullForm: 'Open the full form',
      fullFormNote: 'every field of this dive',
      short: {
        site: 'site',
        maxDepth: 'depth',
        duration: 'duration',
        startPressure: 'start pressure',
        endPressure: 'end pressure',
        pressures: 'pressures',
      },
      long: {
        site: 'site',
        maxDepth: 'max depth',
        duration: 'duration',
        startPressure: 'start pressure',
        endPressure: 'end pressure',
        pressures: 'pressures',
      },
    },

    /** §3's Dives screen — the app's front door. */
    dives: {
      title: 'Dives',
      logDive: 'Log a dive',
      diveNumber: 'Dive {{number}}',
      noMatches: 'No dives match your search.',
      dismiss: 'Dismiss message',
      reorderFailed: "Couldn't reorder that day. Try again.",
      reorderNotApplied: "Couldn't reorder — this day already sorts by entry time.",
      settingsUnreadable:
        "Couldn't read your settings — dive numbers may be missing your pre-Ponor count.",
      syncFailed:
        'Couldn’t sync just now. Your dives are safe on this phone — try again later.',
      /** The day strip's sentence (§0.6). `{{dives}}` is `formatDiveCount`'s own phrase, which
       * stays nominative in Czech here and so composes. */
      dayStrip: '{{date}} · {{dives}}, no times',
      reorder: 'Reorder',
      reorderDay: 'Reorder {{date}}',
      done: 'Done',
      doneReordering: 'Done reordering {{date}}',
      moveUp: 'Move {{row}} up',
      moveDown: 'Move {{row}} down',
      rowPosition: 'dive {{index}} of {{total}}',
      rowPositionNamed: '{{site}} ({{position}})',
    },

    /** §0.6's first-run screen — the one place the depth scale is taught. */
    empty: {
      label: 'NOTHING LOGGED YET',
      promise:
        'Ponor keeps every dive on this phone and works with the boat out of signal.',
      reasonColour: 'colour is depth',
      reasonNothingElse: 'nothing else in Ponor is coloured',
      reasonLight:
        'red fades out by {{shallow}}, blue carries past {{deep}} — the scale follows the light',
      action: 'Log your first dive',
    },

    /** §3's Settings screen. */
    settings: {
      title: 'Settings',
      saveFailed: "Couldn't save that. Try again.",
      units: 'Units',
      language: 'Language',
      /** The option that follows whatever the phone is set to. The two real languages are
       * named in themselves — a diver who lands in the wrong one has to be able to read
       * their way out — so only this one is translated. */
      languageDevice: 'Device',
      divesBefore: 'Dives before Ponor',
      divesBeforeNote: 'Dives you logged before Ponor. Your dive numbers start after it.',
      divesBeforeUnreadable: "Your saved count couldn't be read. Type it again to replace it.",
      divesBeforeInvalid: 'Whole dives only, 0 or more — nothing was saved.',
      locationLabel: 'Location access',
      locationUnread: 'Checking…',
      locationUnreachable: 'Couldn’t open Settings from here — open it yourself and find Ponor.',
      locationRow: '{{label}}: {{status}}',
      locationGranted: 'Allowed',
      /** **"the device's Settings", never bare "Settings"** (M3n): this sentence sits on a
       * screen whose own title is Settings, so the bare word names the wrong place. `field.
       * positionDenied` already said "the device's Settings" for the same act — one of the two
       * was wrong and it was this one. */
      locationGrantedNote:
        'Ponor can pin a new place where you are, and find places near you. Open the device’s Settings to change that.',
      locationDenied: 'Not allowed',
      locationDeniedNote:
        'Ponor may not use your location. iOS asks once and never again, so Settings is the only place this can change.',
      locationUndetermined: 'Not asked yet',
      /** Four controls ask: the map page's *Show where I am* (#162), the picker's *Places near you*,
       * and the picker's *Choose on the map* and the map page the create page's *Set position* opens,
       * when there is nothing to frame. The picker's two were its *Near me* and *Map* pills until #161.
       * The create page's own *Use current position* asked from issue #19 until #162, and the dive
       * form's GPS row until #39 took the position off the dive. */
      locationUndeterminedNote:
        'Nobody has been asked yet — Ponor asks the first time you pin a new place, or tap Places near you or Choose on the map.',
      locationServicesOff: 'Location Services off',
      locationServicesOffNote:
        'Location Services are off for the whole device, so nothing on it can be located. That switch is the device’s, not Ponor’s.',
      locationUnknown: 'Unknown',
      locationUnknownNote: 'Ponor couldn’t check where this stands. Settings will show it.',
      certificationsSection: 'Certifications',
      addCertification: '+ Add a certification',
      addCertificationSpoken: 'Add a certification',
      editCertification: 'Edit certification {{name}}',
      gearSection: 'My gear',
      addGear: '+ Add an item',
      addGearSpoken: 'Add an item',
      gearRetired: 'Retired · {{count, figure}}',
      /** An item's second line: its type, then how many logged dives it has been on. */
      gearDives_one: '{{type}} · {{count, figure}} dive',
      gearDives_other: '{{type}} · {{count, figure}} dives',
      editGear: 'Edit {{name}}',
      accountData: 'Account & data',
      preferences: 'Preferences',
      about: 'About',
      notSignedIn: 'Not signed in',
      openAccountData: 'Open account & data',
      openPreferences: 'Open preferences',
      openCertifications: 'Open certifications',
      openGear: 'Open my gear',
      openAbout: 'Open about',
      adminSection: 'Admin',
      openAdmin: 'Open the admin area',
      /**
       * §3's **data export**, which §8 lists under compliance: "full data export any time —
       * CSV for spreadsheets, JSON for portability (GDPR Art. 20)".
       *
       * The two sentences under the pair are one each of the two questions a diver has here:
       * *what is in it* (the section is not called "export my dives" because it is more than
       * the dives), and *which of the two do I want*. Neither row gets its own caption — two
       * captions under two adjacent rows read as two sections.
       */
      exportSection: 'Data export',
      exportCsv: 'Export as CSV',
      exportJson: 'Export as JSON',
      exportContents:
        'Your dives, certifications, gear, and the sites and centres you added.',
      exportFiles:
        'CSV is one row per dive for a spreadsheet, in your units. JSON is everything, exactly as stored.',
      exportFailed: 'Couldn’t prepare that export, so nothing was written. Try again.',
      exportUnavailable: 'This device can’t share a file, so there’s nowhere to send it.',
      /**
       * #216. `exportWaiting` stands under the pills only while an account's first download is what the
       * export waits for. `exportReady` is the Dives list's, once the page has been left.
       *
       * The two parts differ in what brings the rest: another try, or signing in. Both say how many
       * dives are here first, because *Export just this part* under them takes exactly those.
       */
      exportWaiting:
        'Your logbook is still downloading from your account. The file is made once all of it is here. You can leave this page meanwhile.',
      exportReady: 'Your {{format}} export is ready.',
      exportShare: 'Share the file',
      exportPart_one:
        'Only part of your logbook is on this phone: {{count, figure}} dive. The rest couldn’t be downloaded from your account just now, so nothing was written. Try again.',
      exportPart_other:
        'Only part of your logbook is on this phone: {{count, figure}} dives. The rest couldn’t be downloaded from your account just now, so nothing was written. Try again.',
      exportPartSignedOut_one:
        'Only part of your logbook is on this phone: {{count, figure}} dive. The rest is in your account, so nothing was written. Sign in to download it.',
      exportPartSignedOut_other:
        'Only part of your logbook is on this phone: {{count, figure}} dives. The rest is in your account, so nothing was written. Sign in to download it.',
      exportJustThisPart: 'Export just this part',

      /**
       * §9's import (M3o — Task 7), in the place §3 lists it: after data export, so the section
       * name leaves room for UDDF and the rest without renaming anything.
       *
       * **The formats line is generated, not typed out** — `importFormats` is filled from
       * `importerLabels()` (`domain/import/registry.ts`), so a format added there without a
       * label cannot leave this sentence quietly out of date, the exact failure mode a literal
       * list here would invite.
       *
       * **Three failure sentences, not one.** `db/importDives.ts`'s own `ImportOutcome` gives a
       * failed *file* one of three reasons, and they are three different things for a diver, not
       * one failure with a footnote:
       *
       * - `importUnrecognised` — nothing in the registry claimed the file. A fixable mistake:
       *   the diver picked the wrong thing, and the sentence says so rather than "failed".
       * - `importFailed` — an importer claimed the file and still could not read it. Not
       *   fixable from here; the file itself is damaged, so the sentence stops at naming it
       *   rather than offering an action that would not help.
       * - `importUnwritable` — the file was read in full and its dives were fine; *saving* one
       *   to this device failed. Kept out of `importFailed` deliberately: that sentence would
       *   send a diver to re-export a file that was never the problem.
       *
       * **A fourth sentence, `importUnexpected`, is not one of those three.** It is `runImport`'s
       * own `catch` (`SettingsScreen.tsx`) — `pickImportFiles` can reject rather than resolve
       * when a chosen file's bytes fail to read (`platform/pickImportFiles.ts`'s own docblock),
       * which is a failure of the *attempt*, before any file ever reached `importFiles` to be
       * sorted into one of the three above. `exportFailed`'s own shape, one section up.
       */
      importSection: 'Data import',
      importLabel: 'Import dives',
      importFormats: 'Ponor can read: {{formats}}.',
      importDone: '{{imported}} imported, {{alreadyThere}} already in your logbook.',
      importUnrecognised: "Couldn't recognise: {{files}}. Check you picked the right files.",
      importFailed: "Couldn't read: {{files}}.",
      importUnwritable: "Couldn't save: {{files}}. Try again.",
      importUnexpected: 'Couldn’t complete the import, so nothing was written. Try again.',
      importUnavailable: 'No file picker is available on this device.',

      /**
       * Help (#57, §6.7), on the About page: one row, the address as its value (the address itself
       * is `SUPPORT_EMAIL`, never spelled in the words), and one caption naming what it is for.
       */
      contactUs: 'Contact us',
      helpNote: 'Questions, problems, or something in the catalogue that shouldn’t be there.',
      /** The privacy policy (#15), a page of the website in each of the app's languages. Its address is
       * here because it goes with the language; `website/test/textPages.test.ts` holds it to a page
       * that is there and is called this. */
      privacy: 'Privacy',
      /** What a screen reader says of the row, whose ↗ it does not read. */
      openPrivacy: 'Open Privacy on the web',
      privacyUrl: 'https://ponor.app/privacy',
      version: 'Version',

      /**
       * §7.4's other two destructive acts (M3j), in the place §3 lists the second of them:
       * straight after data export, which is §8 pairing Art. 20 with Art. 17 in one sentence.
       *
       * **Each dialog body says what goes, what stays, and that there is no way back — in that
       * order.** `account.signOutBody`'s rule is loss first and reassurance second, "because a
       * diver who reads only the first sentence must not be reassured out of noticing it", and
       * these two have less reassurance to offer: the account survives a start over and nothing
       * survives a deletion.
       *
       * **The deletion body states §5's permanence rather than implying it** — "those sites
       * become editable by nobody through the app, including the same person signing up again".
       * It is surprising, it cannot be undone by anybody, and after the fact there is nobody
       * left to tell.
       */
      destructiveSection: 'Delete',
      destructiveNote:
        'Export your logbook first — the two buttons above hand you a copy. Neither of these can be undone.',
      startOver: 'Start over',
      startOverTitle: 'Start over?',
      startOverBody:
        'Every dive, certification and item of gear is deleted, and so is what you changed on shared places just for you — here, in your account, and on your other devices. Your account stays, and so do the dive sites and centres you added. This can’t be undone.',
      startOverDone: 'Your logbook is empty, here and in your account.',
      deleteAccount: 'Delete account',
      deleteAccountTitle: 'Delete your account?',
      deleteAccountBody:
        'Your account and everything in it — dives, certifications, gear, and the places you kept to yourself or we didn’t add — is deleted for good, on every device. The dive sites and centres you shared stay in the community catalogue, those still in review too. This can’t be undone.',
      /** Said afterwards, to someone who no longer has an account — §7.4's adoption sentence's
       * own shape: a statement about what already happened, with nothing to dismiss. */
      accountDeleted: 'Your account is deleted, and its logbook with it.',
      accountDeletedSites_one:
        '{{count, figure}} dive site you added stays in the community catalogue.',
      accountDeletedSites_other:
        '{{count, figure}} dive sites you added stay in the community catalogue.',
      accountDeletedCentres_one:
        '{{count, figure}} dive centre you added stays in the community catalogue.',
      accountDeletedCentres_other:
        '{{count, figure}} dive centres you added stay in the community catalogue.',
    },

    /** Words the whole app shares because they name one act, not one screen's version of it —
     * the two buttons on every confirmation dialog, and the announcement every row that opens
     * something makes. */
    common: {
      cancel: 'Cancel',
      delete: 'Delete',
      close: 'Close',
      open: 'Open {{name}}',
      /** The one button of a notice that only tells (platform/notify.ts, #25). */
      ok: 'OK',
    },

    /** The bar over the iPhone's keys (#154, `KeyboardBar`): *Done* is drawn, the arrows are spoken. */
    keys: {
      done: 'Done',
      previous: 'Previous field',
      next: 'Next field',
    },

    /**
     * §0.6's one treatment for leaving, as words: a visible chevroned label and the fuller thing
     * a screen reader is told — *"says what leaving does, which is the half a diver cannot see
     * from the chevron"*.
     *
     * **A way out names a destination only when the screen has exactly one way in** (M3k, the
     * owner: a site's page said *‹ Sites* and returned to the dive he came from). There were five
     * destinations here and three of them were on pages reached from several places at once — a
     * page from its directory, from a mark on the Map, and from a dive's own row — where
     * `leaveTo` (navigation/leaveScreen.ts) pops the stack and lands wherever the diver actually
     * came from. The route was always right; the word was the claim that was wrong, and it was
     * wrong on the two entrances out of three that were not the fallback.
     *
     * So the three that could not keep their promise are one pair — `any`, which names the act
     * instead, exactly as `cancel` already does for the two editors (the dive form and the
     * certification editor). The account screen said *‹ Settings* while Settings was
     * its only way in, and joined `any` when issue #24 gave it a second.
     */
    back: {
      any: '‹ Back',
      anyLabel: 'Go back',
      cancel: '‹ Cancel',
      cancelLabel: 'Leave without saving',
    },

    /**
     * The group header over a field's own history in its suggestion list (2026-11-14, the
     * design canvas's "YOUR BUDDIES · 2"), one per field still suggested under its own row —
     * keyed by the field's name so `formatSuggestionsTitle` reads it straight off
     * `InlineSuggestedField`. Site and centre are chosen on a page whose groups are `picker.*`.
     */
    suggest: {
      buddy: 'Your buddies',
      guide: 'Your guides',
      /**
       * *Suggest a correction* (#54, strip 5; #55, strips 1, 2 and 6): the note comes first, a changed
       * field says what it was. What the diver changes is theirs at once, whoever else sees it — the
       * same sentence for both kinds, since it names no place. A guest's head says the changes stay
       * on the phone (strip 6: a guest gets the form without a choice).
       */
      head: {
        site: 'What you change shows for you at once.',
        center: 'What you change shows for you at once.',
      },
      headGuest: 'Only you see your changes, on this phone. Sign in to suggest them to everyone.',
      /** The chips at the foot (strip 1 A), the create page's look, under their own label. */
      whoSees: 'Who sees your changes',
      /** The line under the chips (`suggestLine`). *Only me* names the place, so a centre says centre. */
      sharing: {
        suspended: 'Sharing is off for your account, so only you see what you add or change. If you think it’s a mistake, write to {{address}}.',
        site: {
          everyone: 'Others see them once we accept them. Only what you change is sent, with your note.',
          onlyMe: 'Only you see them. Nothing is sent, and the site stays as it is for everyone else.',
        },
        center: {
          everyone: 'Others see them once we accept them. Only what you change is sent, with your note.',
          onlyMe: 'Only you see them. Nothing is sent, and the centre stays as it is for everyone else.',
        },
      },
      note: 'Note',
      noteHint: 'only Ponor reads it',
      was: 'was {{value}}',
      send: 'Send suggestion',
      /** *Only me*'s button, and a guest's (strip 2). */
      saveMine: 'Save for me',
      nothing: 'Change something or write a note to send it.',
      /** Why *Save for me* is quiet: a note is not a change of the diver's own. */
      nothingMine: 'Change something to save it.',
      /** The one-time line at the top of the place's page after a suggestion went (strip 5). */
      sent: {
        site: 'Suggestion sent. Thank you — you see your change now, everyone else once we accept it.',
        center: 'Suggestion sent. Thank you — you see your change now, everyone else once we accept it.',
      },
      /** …and after a save that sent nothing: *Only me*, a guest, or *Everyone* only setting fields back. */
      saved: {
        site: 'Saved for you. Everyone else still sees the site as it was.',
        center: 'Saved for you. Everyone else still sees the centre as it was.',
      },
      /** …and after a report (#57). */
      reported: {
        site: 'Report sent. Thank you — we’ll look at it.',
        center: 'Report sent. Thank you — we’ll look at it.',
      },
      /** *Everyone*, when the diver's version was saved and the suggestion could not be kept to send: the
       * page stays, and pressing again queues it (the version is already saved). */
      savedNotQueued: "Saved for you. The suggestion wasn't sent — press Send suggestion again.",
    } satisfies Record<InlineSuggestedField, string> & Record<string, unknown>,

    /**
     * **The diver's own version of a public place** (#55): the muted line under a field that is theirs
     * — on the Suggest page under a field they left as it was, in the place of *was …* — saying whose
     * value it is and whether a suggestion of it waits for approval. The position is one value, and
     * says so in its own words.
     */
    ownVersion: {
      yours: 'yours',
      waiting: 'yours · waiting for approval',
      positionYours: 'your position',
      positionWaiting: 'your position · waiting for approval',
      /** On the place's page where the line stands apart from its field — under the tiles (a tile field
       * the diver emptied included) and under the region line: the line names it. */
      field: '{{field}} · yours',
      fieldWaiting: '{{field}} · yours · waiting for approval',
      /** A field the diver emptied for themselves keeps its row (the owner's call, 2026-12-09): this, muted,
       * in the value's place — the description's in the paragraph's — with the line under it as ever. A
       * screen reader hears `hiddenHeard`, the field's name with the word and no brackets. */
      hidden: '(hidden)',
      hiddenHeard: '{{field}}, hidden',
      /** The disclosure at the line's end, and what it opens: the public value as the page draws it
       * (`—` when the public place has none), for the position with how far the public pin is. */
      public: 'Public version',
      publicValue: 'public {{value}}',
      publicPosition: 'public {{position}} · {{distance}} away',
      /** Opened, for a field that is the diver's and not waiting: drops their value at once. */
      usePublic: 'Use the public version',
    },

    /**
     * Issue #46's explanations: the sheet a field's ⓘ opens, and the working a computed figure on
     * the dive detail shows with the dive's own numbers. The figures are built in
     * `format/working.ts`; only the words around them live here.
     */
    info: {
      close: 'Close',
      where: 'Where to find it',
      ponor: 'What Ponor does with it',
      thisDive: 'This dive',
      why: 'Why it matters',
      about: 'About {{label}}',
      howWorkedOut: 'Shows how it is worked out',
      field: {
        timeIn: {
          lead: 'When you went under.',
          where: 'Your computer’s log of the dive, or your watch.',
          ponor: 'Orders the day’s dives, and gives the time out and the surface interval since your previous dive.',
        },
        avgDepth: {
          lead: 'Your depth averaged over the whole dive — not half the maximum.',
          where: 'Your computer’s log of the dive. A depth gauge can’t tell you.',
          ponor: 'With the gas you used and the duration, it gives your RMV.',
        },
        pressure: {
          lead: 'How full the cylinder was when you went in, and when you came out.',
          where: 'Your pressure gauge, or your computer’s transmitter — in bar.',
          ponor: 'With the cylinder’s size it gives the gas you used in litres; with the average depth and the duration, your RMV.',
        },
        cylinder: {
          lead: 'Its size is how much water it would hold: 12 l, 15 l — or AL80, the usual aluminium one, about 11 l.',
          where: 'Stamped on the neck of the cylinder. Or ask the centre.',
          ponor: 'Turns bar into litres. <i>Not specified</i> is a fine answer: Ponor then shows no litres and no RMV. Left alone on a new dive, Ponor assumes the size centres there usually hand out, and marks it ≈.',
        },
        gas: {
          lead: 'What you breathed. Air is 21 % oxygen; nitrox has more.',
          where: 'The label from the analyser, which you sign when you take the cylinder.',
          ponor: 'From the oxygen it works out the mix’s MOD — the deepest you should take it — and its nitrogen.',
        },
        visibility: {
          lead: 'How far you could see. If you know the metres, put them in <i>Visibility distance</i> too.',
          steps: {
            high: 'About 20 m or more.',
            average: 'About 10 to 20 m.',
            low: 'Under 10 m — you kept close to your buddy.',
          },
        },
        waves: {
          lead: 'The surface, where you went in and came out.',
          steps: {
            '0': 'A mirror, or ripples.',
            '1': 'Up to about half a metre; an easy entry.',
            '2': 'Half a metre to a metre and a half; the boat rocks.',
            '3': 'Over a metre and a half; getting back aboard is hard.',
          },
        },
        current: {
          lead: 'Water moving one way, under the surface.',
          steps: {
            '0': 'Still water.',
            '1': 'You could swim against it easily.',
            '2': 'You had to kick to hold your place.',
            '3': 'You couldn’t swim against it — you drifted, or held on.',
          },
        },
        surge: {
          lead: 'Waves swinging you back and forth, in the shallows.',
          steps: {
            '0': 'Nothing moved you.',
            '1': 'You swayed a little.',
            '2': 'It moved you a metre or so each way.',
            '3': 'Hard to keep off the rocks or the reef.',
          },
        },
        weighting: {
          lead: 'How your weights felt at the safety stop, near the end.',
          ponor: 'Your weights carry over to the next dive; this tells you whether to change them.',
          steps: {
            under: 'You had to work to stay down.',
            good: 'Level at the stop, little air in the BCD.',
            over: 'You needed a lot of air in the BCD.',
          },
        },
      },
      working: {
        timeIn: 'time in',
        duration: 'duration',
        surfaced: 'dive #{{number}} surfaced · {{timeIn}} + {{duration}}',
        surfacedOn: 'dive #{{number}} surfaced {{date}} · {{timeIn}} + {{duration}}',
        surfacedPrevious: 'the previous dive surfaced · {{timeIn}} + {{duration}}',
        surfacedPreviousOn: 'the previous dive surfaced {{date}} · {{timeIn}} + {{duration}}',
        wentIn: 'this dive went in',
        size: 'the cylinder’s size',
        gasUsedOne: 'gas used · {{working}}',
        gasUsedAll: 'gas used · all cylinders',
        gasUsedSome: 'gas used · {{counted}} of {{all}} cylinders',
        ambient: 'at {{depth}} · {{avg}} ÷ 10 + 1',
        oxygenIn: 'oxygen · {{mix}}',
        reaches: 'where it reaches {{limit}} · {{limit}} ÷ {{fraction}}',
        oxygen: 'oxygen',
        helium: 'helium',
      },
      computed: {
        timeOut: {
          lead: 'When you surfaced: the time in plus the duration.',
        },
        surfaceInterval: {
          lead: 'How long you were on the surface since your previous dive.',
          why: 'Nitrogen from the previous dive is still leaving your body; the shorter the interval, the more of it this dive started with.',
          note: 'It needs the time in of both dives.',
        },
        gasUsed: {
          lead: 'How much gas you breathed, in litres as it would be at the surface.',
          twinset: 'A twinset counts both cylinders: × 2.',
        },
        rmv: {
          lead: 'How much you breathe in a minute, brought to the surface — so dives at different depths compare, and you can plan the gas for the next one.',
          ambientNote: '{{pressure}} is the pressure at your average depth: 1 bar of air, and 1 bar for every 10 m of water.',
        },
        mod: {
          lead: 'The deepest you should take this mix: deeper, its oxygen passes 1.4 bar, the limit most agencies teach.',
        },
        n2: {
          lead: 'The nitrogen in the mix — what your no-stop time depends on.',
        },
      },
      assumed: 'The size is assumed: {{size}}, {{source}}. Pick the cylinder you dived in Edit and the figure is exact.',
    },

    /**
     * **§4.1's one deliberate exception, discharged.** That table has said since M1e that
     * *"roughly twenty-five field labels are duplicated as literals across the form and the dive
     * detail… they are not unified yet on purpose: translation has to key every one of them, and
     * that pass is where the set belongs"*. This is that pass, and this is where the set landed.
     *
     * Three screens read these keys — the dive form, the dive detail and a
     * site's page — and each of the three used to carry its own literal. A word here is what the
     * FIELD is called; what a field's *value* reads as is still `format/display.ts`'s and
     * nothing on a screen may look one up.
     *
     * The shapes at the top are not field names: they are the sentences a screen reader
     * hears about a field, and they were retyped at eleven call sites for the same reason the
     * labels were.
     */
    field: {
      labelValue: '{{label}}: {{value}}',
      /** A figure worked out from an assumed size (#44's `≈`), as a screen reader hears it (#46). */
      labelValueAbout: '{{label}}: about {{value}}',
      /** What a screen reader hears on a row whose value came from the last dive (#156): the drawn
       * return mark, in a word, on a typed row's input and on a row that opens. */
      labelCarried: '{{label}}, carried',
      labelValueCarried: '{{label}}: {{value}}, carried',
      clear: 'Clear {{label}}',
      clearCarried: 'Clear carried {{label}}',
      fillWith: 'Fill {{label}} with {{value}}',
      /** `CarriedMark`'s pair (components/CarriedMark.tsx): what a row that was carried and
       * then cleared shows — the form's empty word, then the tag (#5) — and the same state
       * without the typography for a screen reader, which hears only the tag. */
      cleared: 'Not set · cleared',
      clearedSpoken: 'cleared',
      expand: 'Expand {{title}}',
      collapse: 'Collapse {{title}}',
      date: 'Date',
      site: 'Site',
      centre: 'Centre',
      entry: 'Entry',
      salinity: 'Salinity',
      waterBody: 'Water body',
      /** At the Salinity row's end when the water body chose it (#53): fresh for any water but the ocean. */
      fromWaterBody: 'from the water body',
      country: 'Country',
      website: 'Website',
      /** Issue #31's facts about a place — the create page's rows, and the place pages'. A
       * description is public, so its row says *everyone can read it* (`newPlace`). */
      description: 'Description',
      address: 'Address',
      phone: 'Phone',
      email: 'Email',
      openingHours: 'Opening hours',
      services: 'Services',
      agencies: 'Training agencies',
      siteTypes: 'Site type',
      onThisDive: 'On this dive',
      anyThatApply: 'any that apply',
      otherFeatures: '+ Other features',
      features: '+ Features',
      notListedHere: 'Not listed for this site',
      course: 'Course',
      instructor: 'Instructor',
      nightAfterSunset: 'Night: after sunset, {{time}}',
      nightBeforeSunrise: 'Night: before sunrise, {{time}}',
      fromTheSite: 'from the site',
      siteWaysIn: 'the site’s ways in',
      suitableFor: 'Suitable for',
      wreckName: 'Wreck name',
      wreckSunkYear: 'Year sunk',
      /** A site's wreck on its page, and a centre's agencies on its own — the short labels. */
      wreck: 'Wreck',
      agenciesShort: 'Agencies',
      /** One row of a site's other names, and the group that holds them. */
      altName: 'Other name',
      altNames: 'Other names',
      /** **"Site depth", never "Depth"** — §6's own parenthesis, and a site's page shows the
       * rock's depth beside the diver's deepest dive there. */
      siteDepth: 'Site depth',
      /** A site's height above sea level (#31) — not a depth, and so named apart from one. */
      altitude: 'Altitude',
      timeIn: 'Time in',
      timeOut: 'Time out',
      surfaceInterval: 'Surface interval',
      maxDepth: 'Max depth',
      avgDepth: 'Avg depth',
      duration: 'Duration',
      cylinder: 'Cylinder',
      cylinderNumbered: 'Cylinder {{number}}',
      cylinders: 'Cylinders',
      gas: 'Gas',
      pressure: 'Pressure',
      /** The caption under a cylinder whose size the app assumed (#44). */
      assumed: 'assumed',
      notSpecified: 'Not specified',
      material: 'Material',
      size: 'Size',
      configuration: 'Configuration',
      workingPressure: 'Working pressure',
      startPressure: 'Start pressure',
      endPressure: 'End pressure',
      /** One slot of a named cylinder's pressure pair, as a screen reader hears it (#44):
       * *Left start pressure*. The back gas alone says plain *Start pressure*. */
      startPressureOf: '{{cylinder}} start pressure',
      endPressureOf: '{{cylinder}} end pressure',
      used: 'Used',
      mod: 'MOD',
      gasUsed: 'Gas used',
      rmv: 'RMV',
      weather: 'Weather',
      waterTemp: 'Water temp',
      airTemp: 'Air temp',
      visibility: 'Visibility',
      visibilityDistance: 'Visibility distance',
      waves: 'Waves',
      current: 'Current',
      surge: 'Surge',
      suit: 'Suit',
      suitThickness: 'Suit thickness',
      /** The dive form's *My gear* section (#58): its label and the note beside it, the last tile, the
       * caption on a retired item the dive already holds, and what a diver with no items is told. */
      gear: 'My gear',
      gearNote: 'what you dived with',
      gearAdd: 'Add item',
      gearRetired: 'retired',
      gearEmpty: 'Your own regulator, computer, torch … Add them once, then tick what went on each dive.',
      gearAddFirst: '+ Add your gear',
      weights: 'Weights',
      weighting: 'Weighting',
      buddy: 'Buddy',
      guide: 'Guide',
      title: 'Title',
      notes: 'Notes',
      rating: 'Rating',
      /**
       * §7's provenance row on the dive detail — the dive computer the dive was read off, or
       * the importer's own name where the export never said which model wrote it.
       *
       * In `field.*` for the reason `group.profile` below is in `group.*`: it is a row label of
       * exactly the shape every label in this namespace has, on one of the screens where a
       * diver reads a dive back, and a second namespace for the rows a diver reads but cannot
       * type would be a distinction without a difference. What it is not is `detail.*` — that
       * holds the screen's own chrome (its way out, its two actions, its one refusal), not the
       * facts about a dive it lists.
       */
      importedFrom: 'Imported from',
    },

    /**
     * What a GROUP of dive fields is called — the dive form's collapsible groups (§2.2) and the
     * dive detail's clusters (§0.6), which are the same fields typed into and read back.
     *
     * **One namespace because two of them are one word**: *Conditions* and *Gas & cylinders* are
     * on both screens and were two literals. The rest are genuinely per-screen — a form groups
     * *Times & depth* where a detail clusters *Depth & duration* — and each is named for the
     * screen that has it rather than forced into a shared shape.
     *
     * `notes` here is the *group* name; `field.notes` is the row inside it (a free-text note).
     * Same word, two objects.
     */
    group: {
      dateTime: 'Date & time',
      siteCentre: 'Site & centre',
      depthDuration: 'Depth & duration',
      timesDepth: 'Times & depth',
      gas: 'Gas & cylinders',
      conditions: 'Conditions',
      waterEntry: 'Water & entry',
      equipment: 'Equipment',
      equipmentPeople: 'Equipment & people',
      people: 'People',
      notes: 'Notes',
      onThisDive: 'On this dive',
      notesRating: 'Notes & rating',
      /** §0.4's chart on the dive detail (`DepthProfile`). A cluster label like the rest of
       * this namespace, even though nothing on the form types it in: it names a block on the
       * detail exactly as *Conditions* does, and a second namespace for the one cluster the
       * diver reads but cannot enter would be a distinction without a difference. */
      profile: 'Depth profile',
    },

    /**
     * **§0.4's chart, in words** — the two labels over the scrub readout (`DepthProfile`,
     * components/DepthProfile.tsx), which name the two SERIES the plot draws.
     *
     * Not `field.*`, and the distinction is that namespace's own: a word there is what a dive
     * *field* is called, on the four screens where a diver enters one or reads it back. Neither
     * of these is a field. *Depth* here is the depth at one instant on the curve — not the
     * dive's `maxDepth` or `avgDepth`, which are different figures already named one namespace
     * over, and which is exactly the ambiguity `field.siteDepth`'s docblock refuses to allow
     * into a bare *Depth*. *Gas* is a windowed rate that has no row anywhere in the app.
     *
     * The card's TITLE is in `group.*` for the mirror-image reason: it really is a cluster
     * label like *Conditions*, and its own docblock above says so.
     *
     * **No unit words here**, on this file's standing rule: the readout formats both figures
     * through `format/display.ts`, so `m`/`ft` and `l/min`/`cu ft/min` follow the diver's own
     * setting from the one owner that already has them.
     */
    profile: {
      depth: 'Depth',
      gas: 'Gas',
    },

    /**
     * Who a diver is to others (#147): the username every account has and the name a diver may give,
     * on *Account & data*'s two rows and the two pages behind them. The rules the errors name are
     * `domain/username.ts` and `domain/displayName.ts`; `taken` is the server's alone.
     */
    names: {
      name: 'Name',
      username: 'Username',
      saveName: 'Save name',
      saveUsername: 'Save username',
      nameCaption: 'Other divers will see it beside your username. It doesn’t have to be your real name.',
      usernameCaption:
        'Other divers can see your username, never your email address. Letters a–z, numbers, dots and underscores, 3 to 20 of them.',
      taken: 'Another diver has this username. Choose a different one.',
      invalid: 'Only letters a–z, numbers, dots and underscores.',
      short: 'A username needs at least 3 characters.',
      dots: 'A dot or underscore can’t come first, last or twice in a row.',
      nameInvalid: 'A name needs a letter or a number, and can’t contain @.',
      saveFailed: "Couldn't save. Try again.",
      openName: 'Change your name',
      openUsername: 'Change your username',
    },

    /**
     * Leaving something half-written (`useDiscardGuard`: M3m on the dive form, every form since #143),
     * in the shape every other destructive dialog in this app uses (`detail.deleteTitle`/`deleteBody`,
     * `certification.*`): the question in the title, what is about to happen underneath.
     *
     * **Two pairs, because the true sentence is not the same one.** Leaving a new thing loses
     * something that has never existed anywhere; leaving an edit loses the changes and the thing stays
     * as it was. One pair covering both would have to be vague enough to be true of each, and a diver
     * deciding whether to lose work is exactly who cannot afford a vague sentence.
     *
     * *Keep editing* rather than *Cancel* for the cancel slot: this dialog is itself reached by
     * pressing something called Cancel, and two Cancels in one gesture is a question a diver has to
     * re-read to answer.
     */
    discard: {
      title: {
        dive: 'Discard this dive?',
        site: 'Discard this site?',
        center: 'Discard this centre?',
        gear: 'Discard this item?',
        certification: 'Discard this certification?',
        report: 'Discard this report?',
        name: 'Discard this name?',
        username: 'Discard this username?',
      },
      body: "What you've filled in won't be saved.",
      editTitle: 'Discard your changes?',
      editBody: {
        dive: 'This dive will stay as it was.',
        site: 'This site will stay as it was.',
        center: 'This centre will stay as it was.',
        gear: 'This item will stay as it was.',
        certification: 'This certification will stay as it was.',
        /** Never drawn: a report is sent or it is not, and none is ever edited. */
        report: 'Your report will stay as it was.',
        name: 'Your name will stay as it was.',
        username: 'Your username will stay as it was.',
      },
      confirm: 'Discard',
      keep: 'Keep editing',
    },

    /** §2.2's dive form — its own chrome, its refusals, and what its Site and Centre rows read.
     * Every field label it draws is `field.*` above, shared with the detail it will be read back
     * on. */
    form: {
      headingNewDive: 'New dive',
      headingEditDive: 'Edit dive',
      saveDive: 'Save dive',
      carriedFrom: 'Carried from {{from}} — clear any of them',
      lastDive: 'your last dive',
      notSet: 'Not set',
      /** #181: the place a link named, while the first download has not brought it yet. The note stands under it. */
      placeDownloading: 'Downloading…',
      siteFillsIn: 'It fills in by itself.',
      centreFillsIn: 'It fills in by itself.',
      sitesDownloadFailed: 'Couldn’t download the dive sites just now. Ponor will try again on its own.',
      centresDownloadFailed: 'Couldn’t download the dive centres just now. Ponor will try again on its own.',
      positionServicesOff: 'Location Services are off for this device. Turn them on to pin a place.',
      positionDenied:
        'Ponor is not allowed to use your location. Allow it in the device’s Settings, then tap again.',
      positionTimedOut: 'That took too long. Try again where there is more sky.',
      positionImprecise:
        'That fix was only good to about {{metres, figure}} m — too rough to pin a dive site. Try again where there is more sky.',
      positionFailed: 'Could not get a location fix. Try again in a moment.',
      ratingLevel: '{{label}}: {{level}} of {{max}}',
      saveFailed: "Couldn't save this dive. Try again.",
      missingDive: "Couldn't find that dive — it may have been deleted.",
      /** The caption under a guest's own place, which joins the community when they sign in. */
      onThisPhoneOnly: 'on this phone only',
      /** §2.3's near-match question, asked on the *New dive site* page. */
      didYouMean: 'Did you mean “{{name}}”?',
      dateInvalid: 'Enter a real date (YYYY-MM-DD).',
      unknownOption:
        'This value came from a newer version of Ponor. It is saved as it is — pick one of the options to replace it.',
      outOfScale:
        '{{value, figure}} is not one of these options. It is saved as it is — tap an option to replace it.',
      /** The gas chips over a cylinder (#44). */
      gasKind: { air: 'Air', nitrox: 'Nitrox', trimix: 'Trimix' },
      /** The size chip that opens a cylinder's own figures (#44). */
      sizeOther: 'Other',
      /** The caption under an assumed cylinder: the paired site's country, or none (#44). */
      usualIn: 'usual in {{country}}',
      usualSize: 'the usual size',
      /** The line under the size chips while the size is assumed (#44). */
      assumedHelp:
        'Assumed: the cylinder most centres here hand out. Tap the one you dived — its size is stamped on the neck.',
      /** What an extra cylinder (stage, deco, bailout) is for: its chips' label (#44). */
      cylinderRole: 'Role',
      /** The foot of the group: adds a stage, deco or bailout cylinder (#44). */
      addCylinder: '+ Add cylinder',
      /** The chip row at the top of the group: setups from your own dives (#44). */
      recentSetups: 'Recent setups',
      /** An opened extra cylinder's own action; the dive's Save is the commit (#44). */
      removeCylinder: 'Remove',
    },

    /** §3's dive detail — the screen's own chrome. Its rows are `field.*` and its clusters
     * `group.*`. */
    detail: {
      edit: 'Edit',
      notFound: 'Dive not found.',
      /** #181: the website can name a dive this device has not got. Said instead of *not found* until the account was asked. */
      downloading: 'Downloading your logbook…',
      notReached: 'This dive isn’t here, and your account couldn’t be reached just now. Ponor will try again on its own.',
      signedOut: 'This dive isn’t here. Sign in to look for it in your account.',
      deleteLabel: 'Delete dive',
      deleteTitle: 'Delete this dive?',
      deleteBody: "It will be removed from your logbook. This can't be undone.",
      deleteFailed: "Couldn't delete this dive. Try again.",
      moreActions: 'More actions',
      recordTitle: 'Dive #{{number}}',
      deleteCost: 'asks to confirm · cannot be undone',
      showOnMap: 'Show on map',
      /** The record sheet's way to a computer's profile for a dive logged by hand (#25); the meta
       * names the formats from the import registry, so a second format names itself. */
      addProfile: 'Add profile from a file',
      addProfileMeta: 'a dive computer’s export · {{formats}} JSON',
    },

    /**
     * A computer's profile for a dive logged by hand (#25) — the refusals, each an alert that
     * writes nothing (spec §1, §5). `alreadyAdvice` is `alreadyBody` without the dive's date and
     * site, for a holder the page's logbook has not read yet.
     *
     * Then the *Add profile* page (spec §2): its head, its two groups of measured values with the
     * diver's own value under a changed one, the line naming the dive's new number when the file
     * moves it, the other-day notice, and the lines that close the page. `profile.*` is the
     * profile card's own readout, so none of this lives there.
     */
    addProfile: {
      title: 'Add profile',
      sub: 'Dive #{{number}} · {{date}} · from {{device}}',
      changes: 'Will change',
      fills: 'Will be filled in',
      yours: 'yours: {{value}}',
      becomes: 'This makes it dive #{{number}}.',
      otherDay: 'This file is from {{file}}, the dive from {{dive}}. Check it is the right file.',
      stays: 'Site, buddy, notes, gear and the rest stay as you wrote them.',
      already: "This file's values are already on this dive.",
      /** *Gas & cylinders* (spec §4, board strip 4): one row per gas the file names, the cylinder
       * it goes to, and the sheet that changes it. */
      gas: 'Gas & cylinders',
      gasN: 'Gas {{n}}',
      transmitter: 'transmitter',
      dontUse: "Don't use",
      addCylinder: 'Add as a new cylinder',
      addCylinderMeta: 'a cylinder this dive did not list yet',
      dontUseMeta: 'a mix set on the computer, not a cylinder you carried',
      goesTo: 'goes to',
      gasHere: 'gas {{n}} goes here',
      /** The other side of a sidemount pair no transmitter went to; the reason is given only
       * when the file has exactly one transmitter. */
      keepsPressures: '{{cylinder}} keeps your pressures, {{range}}.',
      keepsOneTransmitter: '{{cylinder}} keeps your pressures, {{range}}: the file has one transmitter.',
      /** *From the computer's settings* (spec §3, strip 3): two pills per setting, each naming
       * where its value comes from in a small word beside it. `field` in `sidemount` is the
       * setting's own label, lower-cased by the page. */
      settings: 'From the computer’s settings',
      settingsNote: 'The computer’s value is chosen. Tap yours to keep it.',
      computer: 'computer',
      yoursWord: 'yours',
      assumed: 'assumed',
      leaveEmpty: 'Leave empty',
      sidemount: 'Sidemount · {{field}}',
      save: 'Add profile',
      saveFailed: "Couldn't save. Try again.",
      alreadyTitle: 'This profile is already on dive #{{number}}',
      alreadyBody: '{{date}} · {{site}}. If that dive is a duplicate, delete it and try again.',
      alreadyAdvice: 'If that dive is a duplicate, delete it and try again.',
      showDive: 'Show dive #{{number}}',
      notExportTitle: 'Not a dive computer export',
      notExportBody: 'Ponor reads the JSON a {{formats}} app exports. Check you picked the right file.',
      unreadableTitle: "Couldn't read this file",
      unreadableBody: 'The file may be damaged. Nothing was saved.',
      /** A well-formed file holding no dive, or several: not damaged, just not one dive's profile. */
      noDiveTitle: 'This file holds no dive',
      noDiveBody: 'Nothing was saved.',
      severalTitle_one: 'This file holds {{count, figure}} dive',
      severalTitle_other: 'This file holds {{count, figure}} dives',
      severalBody:
        'A file with several dives goes in through Settings › Account & data, where each becomes a dive of its own. Nothing was saved.',
      otherFileTitle: 'This dive came from another file',
      otherFileBody: 'Only the file this dive was imported from can add its profile.',
      goneTitle: 'This dive was deleted',
      goneBody: 'Nothing was saved.',
    },

    /**
     * §3's Map tab. The six switch labels say **what pressing the glyph will do**, so each kind
     * has two of them and the one on offer is the one the press carries out.
     *
     * The three "none of your N have a position" sentences each interpolate a count, and Czech
     * needs its own forms for all three — see `cs.ts`, where the genitive collapses four plural
     * categories into two.
     */
    map: {
      title: 'Map',
      /** The sheet of what the map shows (issue #113): its button, its title and a row per kind. */
      layersOpen: 'Choose what the map shows',
      layersTitle: 'On the map',
      kindMine: 'Your dives',
      kindCommunity: 'Community sites',
      kindCenters: 'Dive centres',
      showMine: 'Show your dives',
      hideMine: 'Hide your dives',
      showCommunity: 'Show community sites',
      hideCommunity: 'Hide community sites',
      showCenters: 'Show dive centres',
      hideCenters: 'Hide dive centres',
      sitePage: 'Site page',
      centrePage: 'Centre page',
      /** Beside the page's pill on a place's sheet (#157): a new dive at that place. The announcement
       * names it, as the page's does. */
      logDive: '+ Log a dive',
      logDiveAt: 'Log a dive at {{name}}',
      /** A focused map's way to the device's maps app (issue #21) — what *Show on map* did before it
       * opened Ponor's own map, kept one tap away. The label is the iOS Maps word for the act;
       * the announcement names the place, because "Directions" alone does not say to where. */
      directions: 'Directions',
      directionsTo: 'Directions to {{name}}',
      closeSheet: 'Close {{name}}',
      /** Under the title while a device's first download runs (#158), and nothing has landed. */
      downloading: 'Downloading dive sites and centres…',
      /** The same once some have: what the map holds so far, then this. */
      stillDownloading: '{{places}}\u00A0· downloading…',
      downloadFailed: 'Couldn’t download the dive sites and centres just now. Ponor will try again on its own.',
      /** The pill under it, and what stands in its place once a try the diver asked for has failed too (#106).
       * All of these are the lists' and the pickers' words as well: it is one download. */
      tryAgain: 'Try again',
      downloadFailedAgain:
        'Still couldn’t download the dive sites and centres. Try again later. Ponor keeps trying on its own, too.',
      /** The centres' row in the layers sheet while they wait for a closer zoom (#158). */
      whenCloser: '{{centres}} · when you zoom in',
      noDives: 'No dives logged yet. A dive joins the map at its site’s position.',
      /**
       * **A dive is on the map at its site's position** (#39), so a logbook whose sites have none
       * has nothing to draw — and the way to a position is the create page's own button. Until #39
       * this was `noDivePins`, sending the diver to the dive form's GPS row.
       *
       * The singular is not the plural with a number swapped (M3i, the owner's call): *your only
       * logged dive* says the same thing without counting a set of one. Czech carries all four
       * forms.
       */
      noDiveSitePositions_one:
        'Your only logged dive is at a site with no position yet. A new site gets one when you tap “Set position” as you create it.',
      noDiveSitePositions_other:
        'None of your {{count, figure}} logged dives is at a site with a position yet. A new site gets one when you tap “Set position” as you create it.',
      noSites:
        'No community sites here yet. Sites appear as divers add them and your next sync brings them down.',
      /** The same shape as `noDiveSitePositions` above (M3i). *On this phone* rather than
       * *community* since issue #19: a guest's own sites are in this layer too, and are not the
       * community's until they sign in. One way to give a new site a position since #162 — the create
       * page's *Set position*, which opens the map page; until then two rows, *Use current position*
       * and (since #30) *Choose on map*, and it took the dive's pin as well until #39. */
      noSitePositions_one:
        'The only dive site on this phone has no position yet. Tap “Set position” as you create a new one.',
      noSitePositions_other:
        'None of the {{count, figure}} dive sites on this phone has a position yet. Tap “Set position” as you create a new one.',
      noCentres:
        'No dive centres here yet. Centres appear as divers add them and your next sync brings them down.',
      /** This one DOES decline in English, because it was built from `formatCenterCount` rather
       * than from a bare number — so both forms are kept, and both are byte-identical to what
       * that composition produced. */
      noCentrePositions_one:
        'None of your {{count, figure}} centre has a position yet.',
      noCentrePositions_other:
        'None of your {{count, figure}} centres has a position yet.',
      /** After the sentence above, on the Map tab alone: a map opened from a place has no magnifier (#160). */
      browseCentres: 'Tap the magnifier at the top right to browse them.',
      nothingSelected:
        'Nothing selected. Use the filter at the top right to put your dives, community sites or dive centres on the map.',
      /** A browser that cannot draw the map — no WebGL (`DiveMap.web.tsx`, #26). */
      webUnavailable: 'This browser can’t draw the map. The Ponor app on a phone can.',
      webPlaces_one: '{{count, figure}} place would be pinned here.',
      webPlaces_other: '{{count, figure}} places would be pinned here.',
    },

    /** A dive site's own page (§3, M3f) and the directory that lists them. */
    /** A place's own picture, and the large figures under its name (#267). `kind` is said only when the picture is not a
     * photo of the ship or the place; the other words of a credit are names, and the same in every language. */
    picture: {
      publicDomain: 'public domain',
      unknownAuthor: 'Unknown author',
      kind: {
        painting: 'Painting',
        drawing: 'Drawing',
        print: 'Print',
        model: 'Model of the ship',
        replica: 'Replica',
        bell: 'Bell from the wreck',
        lake: 'The whole lake',
        area: 'Around the site',
      },
      couldntLoad: 'The picture couldn’t be loaded right now.',
      sheet: 'The picture',
      shows: 'what it shows',
      author: 'author',
      licence: 'licence',
      original: 'the original, in full size',
      changed: 'Ponor ran the picture’s top edge on under the bar. Where needed, it also made the picture smaller and trimmed its edges.',
      changedPlain: 'Where needed, Ponor made the picture smaller and trimmed its edges.',
      heard: 'Picture of {{name}}. {{credit}}',
      hint: 'Opens its author and licence',
    },

    site: {
      heading: 'Dive sites',
      notFound: 'Site not found.',
      /** One name for the cluster on a site's page and the group on the create page (#31), as the
       * canvas has it. */
      facts: 'The site',
      /** A wreck's year on its row — the year as typed, never grouped. */
      sunk: 'sunk {{year}}',
      /** The note under *The site* naming what moving a dive here fills in (the owner's pick C,
       * 2026-11-17; since #6 a row and tiles; worded for #53's rule, where the site's values replace
       * whatever the rows held, typed ones included, and only a change of site counts — the
       * owner's wording, 2026-11-27): `rows` is their own labels — one; two joined by
       * `prefillRows`; or three, *Salinity, Water body and Entry*, the last joined by
       * `prefillRows` — and `count` how many, for the verb. */
      prefillNote_one: '{{rows}} fills in when you change a dive’s site to this one, over anything already there.',
      prefillNote_other: '{{rows}} fill in when you change a dive’s site to this one, over anything already there.',
      prefillRows: '{{first}} and {{second}}',
      searchPlaceholder: 'Search sites',
      close: 'Close sites',
      /** Names the way a site is made since issue #19 — the dive form's *Site* row, then the
       * picker's *Create* — and promises a sync, to a guest as to a signed-in diver: a guest's phone
       * downloads the community's sites too since #28. Said only once a first download is done (#106):
       * before that the directory has the Map's words. A guest's own new site staying on the phone
       * until sign-in is said where it is created (`picker.createSiteGuest`, `newPlace.guestNote`). */
      none:
        'No dive sites yet. On a dive, tap “Site” and type a name to find or create one; your next sync brings the community’s.',
      noMatches: 'No sites match your search.',
      /** The button on a site's page opened from a near-match on *New dive site*: picks this site
       * for the dive instead, as tapping the match once did (owner's call, PR #35). */
      useThisSite: 'Use this site',
      /** The site page's researched sections (#93), headed in the cluster label's voice. */
      conditions: 'Conditions',
      expect: 'What to expect',
      hazards: 'Hazards',
      history: 'History',
      sources: 'Sources',
      /** The one line closing a section of rows: the numbers of the sources behind what it shows. */
      sourcesLine: 'Sources {{list}}',
      /** What a screen reader says for a text's raised source numbers. */
      sourceRefs: 'sources {{list}}',
      /** The *Conditions* rows that have no dive-form label of their own. */
      water: 'Water',
      bestMonths: 'Best months',
      /** A place's current as research words it; a word this build does not know is shown as itself. */
      current: { none: 'None', mild: 'Mild', moderate: 'Moderate', strong: 'Strong', variable: 'Variable' },
      /** What the divers' own dives come to (#43), under the sources' figure or in its place. */
      divers: {
        beside_one: 'divers: {{value}} · {{count, figure}} dive',
        beside_other: 'divers: {{value}} · {{count, figure}} dives',
        from_one: 'from divers · {{count, figure}} dive',
        from_other: 'from divers · {{count, figure}} dives',
        dives_one: '{{count, figure}} dive',
        dives_other: '{{count, figure}} dives',
        visibility: { high: 'mostly high', average: 'mostly average', low: 'mostly low' } satisfies Record<Visibility, string>,
        visibilityAlone: { high: 'Mostly high', average: 'Mostly average', low: 'Mostly low' } satisfies Record<Visibility, string>,
        current: { '0': 'mostly none', '1': 'mostly light', '2': 'mostly medium', '3': 'mostly strong' } satisfies Record<ConditionLevel, string>,
        currentAlone: { '0': 'Mostly none', '1': 'Mostly light', '2': 'Mostly medium', '3': 'Mostly strong' } satisfies Record<ConditionLevel, string>,
        waterByMonth: 'Water by month',
      },
      /** The muted line under a disputed row: every figure the sources give, lowest to highest. */
      sourcesGive: 'sources give {{value}}',
      /** The *Best months* strip's twelve initials, January first, split on the spaces. */
      monthInitials: 'J F M A M J J A S O N D',
      /** The strip's chosen months as a screen reader says them — names of their own, because a
       * date writes its month as `date.month.*` (a numeral in Czech). */
      monthNames: {
        jan: 'January',
        feb: 'February',
        mar: 'March',
        apr: 'April',
        may: 'May',
        jun: 'June',
        jul: 'July',
        aug: 'August',
        sep: 'September',
        oct: 'October',
        nov: 'November',
        dec: 'December',
      },
      /** What pressing the line under a site's name does (it is read as a button). */
      regionLineHint: 'Shows the dive sites in this region',
      /** The Sites directory's region filter (#93, strip 8): the pill's label over its value, *All*
       * while it filters nothing, the page that lists the regions, and the pill's × as a screen
       * reader says it. Region names themselves are shown as stored, in English (§10). */
      region: 'Region',
      regionAll: 'All',
      regions: 'Regions',
      clearRegion: 'Show every region',
      /** The directory filtered to a region that holds none of this phone's places, with nothing
       * typed — not a search, so not `noMatches`. */
      noneInRegion: 'No sites in this region.',
      /** Research's one word on a list row — the picker, the Sites directory, the Map's sheet of a
       * dived place (#93, strip 5) — lower case, as *community* beside it. A grave has none. */
      metaWord: {
        unclear: 'unconfirmed',
        prohibited: 'diving prohibited',
      } satisfies Record<ListMark, string>,
      /** The mark cards under a place's name. *Unclear*'s sentence is ours, true of a place research
       * could not confirm and of one the import marked from a directory alike (the owner's call). */
      mark: {
        prohibited: 'Diving prohibited',
        sensitive: 'Grave or memorial',
        unclear: 'Unconfirmed place',
        unclearText: "We couldn't confirm that divers dive at this exact spot. Check with a local centre before you go.",
      },
      /** The credit at a page's foot: research's, that of the source the place came from (OpenStreetMap's
       * and Submersion's licence asks for it; the buoys and Wikidata came through Submersion, #236), and the
       * phone's own copy when the page could not ask for a fresh one — which names no cause, since a
       * failed fetch cannot tell a phone offline from a paused server (§10, #8). */
      credit: {
        researched_one: "Researched {{date}} from {{count, figure}} source. The texts are Ponor's own words.",
        researched_other: "Researched {{date}} from {{count, figure}} sources. The texts are Ponor's own words.",
        /** Where a centre's list of sites is from (#196), in the website's words. */
        centreSites: 'Dive sites from the centre’s own website, or confirmed by us.',
        osm: 'Place data © OpenStreetMap contributors, ODbL.',
        submersion: 'Place data © Submersion contributors, ODbL.',
        wikidata: 'Place data from Wikidata, through the Submersion catalogue, ODbL.',
        fknms: 'Place data from NOAA’s Florida Keys buoys, through the Submersion catalogue, ODbL.',
        saved: "Saved on this phone {{date}} · couldn't be refreshed",
      },
      /** Where *Conditions* would begin, on a place known to have detail that this phone has never
       * held and could not fetch. It names no cause, for `credit.saved`'s reason (§10, #8). */
      quietLine: "History, conditions and sources couldn't be loaded right now.",
      /** A source's meta line: the day it was read. */
      sourceRead: 'read {{date}}',
      /** The diver's own dives here — the page's section, and the page of all of them (#93). */
      yourDivesHere: 'Your dives here',
      yourDivesHereCount: 'Your dives here · {{count, figure}}',
      /** The row under the two latest dives, from the third dive on. */
      allDivesHere_one: '{{count, figure}} dive here',
      allDivesHere_other: 'All {{count, figure}} dives here',
    },

    /** A dive centre's own page (§3, M3c) and the directory that lists them. */
    centre: {
      /** The diver's own dives with this centre, as a site's page has its own (#166): the section, the
       * row under its two latest dives, and the page of them all. */
      yourDivesWithThemCount: 'Your dives with them · {{count, figure}}',
      allDivesWithThem_one: '{{count, figure}} dive with them',
      allDivesWithThem_other: 'All {{count, figure}} dives with them',
      yourDivesWithThem: 'Your dives with them',
      /** The sites the centre goes to (#196), called what the website calls them, and the diver's own
       * dives at one of them — *your*, because beside a centre *3 dives* could be what it offers. */
      whereItGoesCount: 'Where it goes · {{count, figure}}',
      yourDivesAtSite_one: '{{count, figure}} of your dives',
      yourDivesAtSite_other: '{{count, figure}} of your dives',
      heading: 'Dive centres',
      notFound: 'Centre not found.',
      /** What a press on a centre's address, number or email says it will do (#31). */
      showAddress: 'Show {{address}} on a map',
      call: 'Call {{phone}}',
      mail: 'Write to {{email}}',
      searchPlaceholder: 'Search centres',
      close: 'Close centres',
      none:
        'No dive centres yet. On a dive, tap “Centre” and type a name to find or create one; your next sync brings the community’s.',
      noMatches: 'No centres match your search.',
    },

    /** §3's search screen: one search over sites, dives and centres (#165). `dives.noMatches` is what
     * it says of the dives alone, while the places are still on their way. */
    search: {
      /** The magnifier on Dives and on the Map, which open this page (#160). */
      open: 'Search',
      /** Over the two lists, *Dive sites* and *Dive centres*, while nothing is typed (#160). */
      browse: 'Browse',
      close: 'Close search',
      /** The field's own words: what it searches. */
      field: 'Dives, sites and centres',
      /** A group's heading, before its count (`formatSearchGroupTitle`); the dives' is `dives.title`. */
      sites: 'Sites',
      centres: 'Centres',
      noMatches: 'Nothing matches your search.',
      /** Under what was found, for an account whose logbook has not all come down yet; while it is on its way
       * the words are `detail.downloading`. */
      logbookPartly: 'Your logbook isn’t all here yet.',
      prompt: 'Type a name to find a dive, a site or a centre. Your dives are found by buddy, guide and notes too.',
    },

    /** The sites and centres the diver added, on one page by where each stands (#150). Three of its four
     * headings are the titles of a place's own state card (`placeState.title`). */
    added: {
      /** The page's title and its row on the search page: the picker's own words for such a place. */
      heading: 'Added by you',
      close: 'Close the places you added',
      searchPlaceholder: 'Search what you added',
      public: 'Public',
      /** A row's first word, since the two kinds stand together. */
      kind: { site: 'site', center: 'centre' },
      noPosition: 'no position',
      none: 'You haven’t added any sites or centres yet.',
      /** *Share all* (#126): the button beside *Only yours*, and its confirmation in the words one place's own
       * has (`newPlace.sharing`), for several. */
      shareAll: 'Share all',
      shareChecked: 'Others see them once they’re checked. Until then only you do, and you can change anything.',
      shareTrusted: 'Others see them as soon as they sync.',
      shareStays_one: '{{count, figure}} place without a position stays only yours.',
      shareStays_other: '{{count, figure}} places without a position stay only yours.',
      shareAct_one: 'Share {{count, figure}} place',
      shareAct_other: 'Share {{count, figure}} places',
      shareNeedsPositions: 'Others need to know where they are. Add a position to a place, and you can share it.',
    },

    /**
     * The *Choose a site* / *Choose a centre* page the dive form's two place rows open (issue
     * #19). The row meta lines are composed by `format/display.ts` (`formatPickerMeta` and its
     * siblings), which is also what reads `provenance` — the three words for where a row came
     * from, tied to `domain/placePicker.ts`'s list at compile time like every vocabulary above.
     */
    picker: {
      /** The list's row that turns it into a map page (#161), and that page's heading. */
      mapRow: 'Choose on the map',
      /** The row that asks for the position before *Near you* can show anything (#161). */
      nearAskName: 'Places near you',
      nearAsk: 'asks where you are · nothing is kept',
      nearDenied: 'location is off for Ponor · turn it on in Settings',
      nearServicesOff: 'Location Services are off for this device',
      nearFailed: 'couldn’t find where you are · try again',
      /** Opens the rest of *Near you*; only from six places on, so no plural forms. */
      showAll: 'Show all {{count, figure}}',
      /** The picker card's two rows: the place's page, and the place on the picker's map (#161). */
      seeItsPage: 'See its page',
      showOnMap: 'Show on map',
      titleSite: 'Choose a site',
      titleCenter: 'Choose a centre',
      /** What a screen reader is told `‹ Cancel` does here — nothing is saved on this page, so
       * the form's *Leave without saving* would name the wrong loss. */
      leave: 'Leave without choosing',
      /** On the picker's *Selected* card: the place the field holds, *Selected · HR* under its name,
       * and the way to empty the field (#156). A screen reader hears which one it clears. */
      selected: 'Selected',
      clear: 'Clear',
      clearSite: 'Clear the site',
      clearCenter: 'Clear the centre',
      searchSites: 'Search sites',
      searchCenters: 'Search centres',
      clearSearch: 'Clear search',
      /** The placing page's and the picker's map page's word over the empty map while the phone
       * answers (#161 for the map page). */
      locating: 'Locating…',
      /** The hint over the picker's map while nothing is chosen on it (#30). */
      mapHint: 'tap a mark to pick it · tap the water for a new one',
      /** A chosen centre's card on the picker's map (#30); a site's says `site.useThisSite`. */
      useThisCenter: 'Use this centre',
      /** The hint while the map is too far out to drop a pin: a tap there flies in (#30). */
      mapHintFar: 'tap a mark to pick it · zoom in to drop a pin',
      /** A dropped pin's card on the picker's map (#30). */
      newSiteHere: 'A new site here',
      newCenterHere: 'A new centre here',
      createSiteHere: 'Create a site here',
      createCenterHere: 'Create a centre here',
      divedHere: 'Dived here',
      divedWith: 'Dived with',
      otherSites: 'Other sites',
      otherCenters: 'Other centres',
      nearYou: 'Near you · within {{distance}}',
      nearSite: 'Near {{name}}',
      create: 'Create “{{name}}”',
      createSite: 'new site · details next',
      createCenter: 'new centre · details next',
      createSiteGuest: 'new site · kept on this phone until you sign in',
      createCenterGuest: 'new centre · kept on this phone until you sign in',
      provenance: {
        community: 'community',
        yours: 'added by you',
        inReview: 'in review',
        onlyYours: 'only yours',
        phoneOnly: 'on this phone only · not shared yet',
      } satisfies Record<Provenance, string>,
      dived: 'dived',
      /** The front of a row's meta line when the query found it by another name it goes by (#31):
       * *also called Stone Gate · community · HR*. `format/display.ts`' `withAlsoCalled` places it,
       * in the picker and the Sites directory alike. */
      alsoCalled: 'also called {{name}}',
      nothingNear: 'Nothing within {{distance}}.',
      /** In place of *Nothing within…* while the server is still being asked about the fix: nothing
       * on this phone is in range, and the community's rows may yet arrive. */
      lookingNear: 'Looking for places within {{distance}}…',
      /** Where rows would be on a page with none — a diver with no dives, nothing typed, and no
       * *Near you* (#161) — which otherwise opened on a title and a search with nothing saying that
       * typing is the way in. `search.prompt`'s job, on this page. */
      promptSite: 'Type a name to find a site or create one.',
      promptCenter: 'Type a name to find a centre or create one.',
      /** A refused rough fix (`roughPositionRefusalSentence`), worded for a list rather than for a
       * pin that is stored — nothing here is being pinned, so *"too rough to pin a dive site"* would
       * be a reason that is not one. `timedOut` and `failed` share a sentence: the diver's next move
       * is the same. *Near me* said them under its pill until #161; now the maps whose opening asks
       * say them (the picker's map page, the placing map), and the row that asks has its own lines
       * (`nearDenied` …). */
      locationDenied: 'Location is off for Ponor. Turn it on in the device’s Settings.',
      locationServicesOff: 'Location Services are off for this device.',
      locationFailed: 'Couldn’t find where you are. Try again.',
    },

    /** **Placing a new place on the map** (#30): the map page the create pages' *Set position* card
     * and *Position* row open (*Choose on map* until #162). */
    placing: {
      titleSite: 'Where is the site?',
      titleCenter: 'Where is the centre?',
      /** The hint over the map: the pin stays in the middle and the map moves under it. */
      hintSite: 'move the map to put the pin on the site',
      hintCenter: 'move the map to put the pin on the centre',
      use: 'Use this position',
      /** The card's line while the map is too far out to keep the point (`preciseEnough`). */
      zoomIn: 'zoom in to place it precisely',
      /** The capsule's one glyph (#162): finds the phone and brings the map there. */
      showWhereIAm: 'Show where I am',
      /** Ends the card's line while the pin is on the phone's own position (`onYourPosition`, #162). */
      yourPosition: 'your position',
    },

    /**
     * The *New dive site / New dive centre* pages (issue #19), pushed from the picker's *Create
     * “…”* row. Only the page's own words: its rows that are fields elsewhere too — *Country*,
     * *Website*, the chips' *Salinity*, *Water body* and *Entry* — are `field.*`, the same words a
     * site's and a centre's own pages read back; a refused fix says `form.position*` (the dive
     * form's GPS row's words until #39 took it off),
     * and §2.3's question is `form.didYouMean`.
     */
    newPlace: {
      titleSite: 'New dive site',
      titleCenter: 'New dive centre',
      required: 'the name is required, and the position to share it',
      requiredGuest: 'the name is the only thing required',
      guestNote: 'Only yours, on this phone. You can share it with the community from its page once you sign in.',
      /** The chips' label, their two words, and the line under them (#54). A centre is *he* in Czech. */
      whoSees: { site: 'Who sees it', center: 'Who sees it' },
      everyone: 'Everyone',
      onlyMe: 'Only me',
      sharing: {
        suspended: 'Sharing is off for your account, so only you see what you add or change. If you think it’s a mistake, write to {{address}}.',
        site: {
          everyone: 'Others see it once it’s checked. Until then only you do, and you can change anything.',
          trusted: 'Others see it as soon as it syncs.',
          onlyMe: 'Only you see it. You can share it later from its page.',
          onlyMeShort: 'Only you see it.',
          inReview: 'In review. Others see it once we approve it.',
          leaveReview: 'It comes out of review. Only you see it.',
        },
        center: {
          everyone: 'Others see it once it’s checked. Until then only you do, and you can change anything.',
          trusted: 'Others see it as soon as it syncs.',
          onlyMe: 'Only you see it. You can share it later from its page.',
          onlyMeShort: 'Only you see it.',
          inReview: 'In review. Others see it once we approve it.',
          leaveReview: 'It comes out of review. Only you see it.',
        },
      },
      edit: { site: 'Edit dive site', center: 'Edit centre' },
      saveChanges: 'Save changes',
      name: 'Name',
      position: 'Position',
      /** Save's question when the chips say *Everyone* and the page holds no position (#162): the line
       * on why, per kind (a centre is *he* in Czech), then the two acts over the sheet's *Cancel*. It
       * replaced #54's quiet Save and its ink line under the chips (the owner's call). */
      askPosition: {
        site: 'Others can find a site only by its position. Without one it stays yours alone, and you can share it later from its page.',
        center: 'Others can find a centre only by its position. Without one it stays yours alone, and you can share it later from its page.',
      },
      /** The one way to a position while the page holds none (#162): the card that opens the map page,
       * which Save's question's act of the same words opens too, and under it where it is set. */
      setPosition: 'Set position',
      setPositionHint: 'on the map, where you are or anywhere',
      saveForMeOnly: 'Save for me only',
      /** Under *Altitude* once the map page handed back the phone's height with the point (#31, #162):
       * the offer, which fills the row only when tapped — a diver often logs a dive somewhere else
       * than the site. `value` is the figure with its unit, `12 m`. */
      useGpsAltitude: 'Use GPS altitude · {{value}}',
      fromTheAddress: 'from the address',
      fromThisDive: 'from this dive',
      /** The report note's hint while a note is optional (#57); the create page reads *Not set* since #5. */
      optional: 'optional',
      saveSite: 'Save site',
      saveCenter: 'Save centre',
      saveAnyway: 'Save as a new site anyway',
      /** A failed write. The dive never received the name, so the form's *"the dive keeps the
       * name"* would be false here; what is true is that nothing on it changed. */
      saveFailed: "Couldn't save that just now. Nothing on the dive has changed.",
      /** §2.3's exact device match, which is not a question: the name typed IS a site's. */
      sameName: '“{{name}}” is already a site.',
      /** #31's third finding, not a question either: one name is a name the other place goes by —
       * the name typed is a site's other name, or an other name typed is a site's name. */
      otherName: '“{{alias}}” is another name for {{name}}.',
      /** `form.didYouMean` for a fuzzy server match that came through one of the site's other names
       * (the owner's call, 2026-11-17): *Kamena vrat* typed finds *Stone Gate* by *Kamena vrata*, and
       * the sentence says so. */
      didYouMeanAlsoCalled: 'Did you mean “{{name}}” (also called {{alias}})?',
      /** How far a near-match is from the position on the page, after its country: `HR · 120 m away`. */
      away: '{{distance}} away',
      /** Beside *Description* (#31): it is published with the place, so nobody writes a private
       * note there. */
      everyoneCanRead: 'everyone can read it',
      /** Beside *Site type*, a set: more than one may be chosen. */
      anyThatApply: 'any that apply',
      addName: '+ Add a name',
      /** What a screen reader says for it: the act, without the glyph, which VoiceOver reads as "plus"
       * (the precedent is `back.anyLabel`). */
      addNameLabel: 'Add another name',
      /** What each closed group holds, between its title and its chevron. */
      siteHint: 'water, entry, type, depth',
      altNamesHint: 'names it also goes by',
      contactHint: 'website, phone, email, hours',
      servicesHint: 'services, agencies',
    },

    /** Issue #24's offer — the card on the empty logbook and at the top of Settings while nobody
     * is signed in. Its title promises no backup: where it first appears there is nothing to back
     * up yet. */
    /**
     * A place's own page says where it stands (#54): the card's title and sentence per state, the
     * *Share* button and what it waits for, a guest's sheet, and the admin's note on a declined place.
     */
    placeState: {
      title: { inReview: 'In review', onlyYours: 'Only yours', notAdded: 'Not added to the community' },
      text: {
        site: {
          inReview: 'Only you see this site until we approve it. Until then you can change anything under Edit.',
          onlyYours:
            'Nobody else sees this site. Share it, and other divers can find it and log their dives here.',
          notAdded:
            'We looked at this site and decided not to add it to the community. It stays yours: only you see it, and your dives keep it.',
        },
        center: {
          inReview: 'Only you see this centre until we approve it. Until then you can change anything under Edit.',
          onlyYours:
            'Nobody else sees this centre. Share it, and other divers can find it and name it on their dives.',
          notAdded:
            'We looked at this centre and decided not to add it to the community. It stays yours: only you see it, and your dives keep it.',
        },
      },
      share: 'Share with the community',
      shareNeedsPosition: {
        site: 'Others need to know where it is. Add its position under Edit first.',
        center: 'Others need to know where it is. Add its position under Edit first.',
      },
      guestShare: 'Places are shared by signed-in divers.',
      ourNote: 'Our note',
    },

    /** The admin area in the web app (#56): who may open it, and its rail. The words are the
     * design board's; the gate's two new sentences are in the same voice. */
    admin: {
      rail: {
        title: 'Ponor',
        kicker: 'Admin',
        waiting: 'Waiting',
        research: 'Research',
        places: 'Places',
        divers: 'Divers',
        count: '{{count, figure}}',
        back: 'Back to your logbook',
        spoken: 'Admin sections',
      },
      gate: {
        checking: 'One moment…',
        signedOut: 'Sign in to open the admin area.',
        signIn: 'Sign in',
        notAdmin: 'This page is for Ponor’s admin.',
        notAdminText: 'Your logbook is where it was.',
        back: 'Back to your logbook',
        narrow: 'The admin area needs a wider window. Widen this one, or open it on a laptop.',
      },
      refusal: {
        notAdmin: 'This page is for Ponor’s admin.',
        signedOut: 'You’re signed out.',
        gone: 'It is no longer there.',
        changed: 'It changed meanwhile, so nothing was done.',
        invalid: 'The server doesn’t take that.',
        unreachable: 'Couldn’t reach the server, so nothing changed.',
        tryAgain: 'Try again',
      },
      dialog: {
        cancel: 'Cancel',
        count: '{{count, figure}} / {{max, figure}}',
      },
      waiting: {
        title: 'Waiting',
        subtitle_one: '{{count, figure}} waiting · the oldest for {{age}}',
        subtitle_other: '{{count, figure}} waiting · the oldest for {{age}}',
        nothing: 'Nothing waiting',
        empty: 'Nothing waits.',
        emptyText: 'The morning mail says when something arrives.',
        chipAll: 'All',
        chipPlaces: 'New places',
        chipSuggestions: 'Suggestions',
        chipReports: 'Reports',
        chipReviews: 'Reviews',
        chipNames: 'Names',
        chipSpoken: '{{label}}, {{count, figure}}',
        filter: 'Narrow the list',
        rowSpoken: '{{kicker}}, {{name}}',
        /** Under a reported review (#43): the diver named is who reported it, not who wrote it. */
        reportedBy: 'Reported by {{who}}',
        osm: 'OpenStreetMap',
        kicker: {
          newSite: 'New site',
          newCentre: 'New centre',
          suggestionSite: 'Suggestion · site',
          suggestionCentre: 'Suggestion · centre',
          reportSite: 'Report · site',
          reportCentre: 'Report · centre',
          reportReview: 'Report · review',
          reviewWord: 'Review · a listed word',
          reviewUpdate: 'Review · an update',
          reviewAgain: 'Review · written again',
        },
      },
      pill: {
        listed: 'Listed word',
        notAddedBefore: 'Not added before',
        lateEdit: 'Late edit',
        import: 'OpenStreetMap import',
        marked: 'Marked for research',
        offensive: 'Offensive',
        spam: 'Spam',
        personal: 'Personal details',
        other: 'Other',
        placeHidden: 'Place hidden',
        reports_one: '{{count, figure}} report',
        reports_other: '{{count, figure}} reports',
        placeMerged: 'Place merged',
      },
      /** How long a thing has waited, as a bare duration (a row's kicker, the list's subtitle). */
      age: {
        minutes_one: '{{count, figure}} minute',
        minutes_other: '{{count, figure}} minutes',
        hours_one: '{{count, figure}} hour',
        hours_other: '{{count, figure}} hours',
        days_one: '{{count, figure}} day',
        days_other: '{{count, figure}} days',
      },
      ago: {
        minutes_one: '{{count, figure}} minute ago',
        minutes_other: '{{count, figure}} minutes ago',
        hours_one: '{{count, figure}} hour ago',
        hours_other: '{{count, figure}} hours ago',
        days_one: '{{count, figure}} day ago',
        days_other: '{{count, figure}} days ago',
      },
      place: {
        kickerSite: 'New site · in review',
        kickerCentre: 'New centre · in review',
        from: 'From {{who}}',
        fromUnknown: 'From a diver',
        recordApproved_one: '{{count, figure}} place approved before',
        recordApproved_other: '{{count, figure}} places approved before',
        recordApprovedNone: 'no place approved before',
        recordNotAdded_one: '{{count, figure}} not added',
        recordNotAdded_other: '{{count, figure}} not added',
        recordNotAddedNone: 'none not added',
        nearby: 'Within 2 km',
        nearbyNone: 'No other place within 2 km.',
        thePlace: 'The place',
        nbPublic: 'public',
        nbReview: 'in review · another diver',
        noPosition: 'This place has no position, so there is no map.',
        rejectedBefore: 'Not added on {{date}}. Your note then: “{{note}}”',
        rejectedBeforeNoNote: 'Not added on {{date}}.',
        listedWord: 'Its text holds a word from your list — which word, the server does not say. Nothing tells the diver.',
        researchMarked:
          'Marked for research on {{date}}. It stays in review until you decide; what research finds appears here after the import that brings it.',
        approve: 'Approve',
        mergeInto: 'Merge into…',
        rejectDots: 'Reject…',
        researchFirst: 'Research first',
        unmark: 'Unmark',
        notInReview: 'It is not in review any more.',
        loading: 'Loading the place…',
        done: {
          approved: 'Approved. It is public now and has left the list.',
          rejected: 'Rejected. It stays the diver’s own, marked Not added, and has left the list.',
          merged: 'Merged. Its dives point at the place it went into now.',
        },
        notDone: {
          approve: 'Not approved: {{why}}',
          reject: 'Not rejected: {{why}}',
          research: 'Not changed: {{why}}',
        },
        why: {
          tookBack: 'its creator took it back before you did, so it has left the list.',
          public: 'it is public already, so it has left the list.',
          merged: 'it was merged into another place meanwhile, so it has left the list.',
          hidden: 'it was hidden meanwhile, so it has left the list.',
          noPosition: 'it has no position, and a place needs one to be public.',
          changed: 'it changed meanwhile. Look at it again, then decide.',
        },
        reject: {
          title: 'Reject {{name}}?',
          text: 'It stays the diver’s own, marked “Not added to the community”. Only they read your note, so write it in the language they wrote the place in.',
          label: 'Note for the diver · optional',
          confirm: 'Reject',
        },
      },
      editor: {
        movePin: 'Move the pin',
        usePosition: 'Use this position',
        placingLine: 'Drag the map until the pin sits on the place.',
        addName: '+ Add a name',
        countryHint: 'Two-letter code, as stored',
      },
      field: {
        name: 'Name',
        country: 'Country',
        salinity: 'Water',
        water_body: 'Water body',
        entry: 'Entry',
        site_types: 'Site type',
        suitable_for: 'Suitable for',
        max_depth_m: 'Site depth',
        altitude_m: 'Altitude',
        alt_names: 'Other names',
        description: 'Description',
        wreck_name: 'Wreck',
        wreck_sunk_year: 'Sunk',
        website: 'Website',
        address: 'Address',
        phone: 'Phone',
        email: 'Email',
        opening_hours: 'Opening hours',
        services: 'Services',
        agencies: 'Agencies',
        position: 'Position',
      },
      merge: {
        intoButton: 'Merge into {{name}}…',
        title: 'Merge into',
        sub: 'Into a public place only, so both divers who added this one can follow the merge.',
        search: 'Search every public place',
        nearby: 'Nearby',
        results: 'Public places',
        approveFirst: 'in review — approve it first to merge into it',
        noHits: 'No public place matches.',
        searching: 'Searching…',
        confirm: 'Merge',
        dialogTitle: 'Merge {{name}} into {{into}}?',
        leaves: '{{name}} disappears for everyone who has it, on their next sync.',
        noDives: 'No dive is logged there.',
        dives_one: 'The {{count, figure}} dive logged there points at {{into}} from now on, and keeps the name it was logged with.',
        dives_other: 'The {{count, figure}} dives logged there point at {{into}} from now on, and keep the names they were logged with.',
        earlier_one: '{{count, figure}} place merged into it before goes with it.',
        earlier_other: '{{count, figure}} places merged into it before go with it.',
        undone: 'A merge cannot be undone.',
        notDone: 'Not merged: {{why}}',
        survivor: 'the place you picked is not public (any more), so nothing was done.',
      },
      suggestion: {
        loading: 'Loading the suggestion…',
        kickerSite: {
          diver: 'Suggestion · site · from a diver',
          late: 'Suggestion · site · late edit by its creator',
          import: 'Suggestion · site · from the OpenStreetMap import',
        },
        kickerCentre: {
          diver: 'Suggestion · centre · from a diver',
          late: 'Suggestion · centre · late edit by its creator',
          import: 'Suggestion · centre · from the OpenStreetMap import',
        },
        fromImport: 'OpenStreetMap · import {{date}}',
        itsCreator: 'its creator',
        record_one: '{{count, figure}} suggestion before · applied: {{applied, figure}}',
        record_other: '{{count, figure}} suggestions before · applied: {{applied, figure}}',
        recordNone: 'no suggestion before',
        field: 'Field',
        now: 'Now',
        suggested: 'Suggested',
        yours: 'Yours',
        none: '—',
        diverNote: 'Diver’s note',
        changeLine: 'You start from the diver’s values, and what you leave here is applied. Their suggestion closes as applied.',
        lateLine: 'Its creator changed it after you approved it. They see their own version until you decide.',
        importLine: 'OpenStreetMap changed these since the last import, and so had we, so the import asks rather than overwrites. Nobody waits on it.',
        apply: 'Apply',
        changeApply: 'Change, then apply',
        applyYours: 'Apply your values',
        reject: 'Reject',
        done: {
          applied: 'Applied. Everyone gets it on their next sync, and the suggestion has left the list.',
          rejected: 'Rejected. The suggestion has left the list.',
        },
        notDone: {
          apply: 'Not applied: {{why}}',
          reject: 'Not rejected: {{why}}',
        },
        why: {
          decided: 'it was decided meanwhile, so it has left the list.',
          hidden: 'the place was hidden meanwhile.',
          merged: 'the place was merged into another meanwhile.',
          changed: 'it changed meanwhile. Look at it again, then decide.',
        },
        line: {
          merged: 'This place was merged into another. The suggestion cannot be applied; reject it.',
          mergedInto: 'This place was merged into {{name}}. The suggestion cannot be applied; reject it.',
          hidden: 'This place is hidden. The suggestion cannot be applied; reject it.',
          gone: 'This place is gone. The suggestion cannot be applied; reject it.',
        },
      },
      /** A review the admin decides on (#43). The reason is for its writer, and every sentence about it says so. */
      review: {
        loading: 'Loading the review…',
        gone: 'This review is gone. Its writer took it back.',
        kicker: {
          plain: 'Review',
          word: 'Review · a word from your list',
          update: 'Review · an update waits for you',
          again: 'Review · written again after you hid an update',
          hidden: 'Review · hidden',
        },
        reportedBy: 'Reported by {{who}} as {{reason}}',
        nobodyElse: 'Nobody else sees it until you decide',
        by: 'By {{who}}',
        written_one: '{{count, figure}} review',
        written_other: '{{count, figure}} reviews',
        hiddenBefore_one: '{{count, figure}} hidden before',
        hiddenBefore_other: '{{count, figure}} hidden before',
        hiddenFor: 'Hidden. They read: “{{reason}}”',
        heldUpdate: 'Nobody else sees this update until you decide.',
        writerSuspended: 'Its writer was suspended on {{date}}, so nobody reads it.',
        placeNotPublic: 'The place is not public now, so nobody reads the review there.',
        reportNote: 'The report’s note',
        reportNoteBy: 'The note of {{who}}',
        showIt: 'Show it',
        showAgain: 'Show it again',
        showUpdate: 'Show this update',
        hideDots: 'Hide review…',
        hideUpdate: 'Hide this update…',
        dismiss_one: 'Dismiss report',
        dismiss_other: 'Dismiss {{count, figure}} reports',
        suspendDots: 'Suspend diver…',
        hide: {
          title: 'Hide this review?',
          titleUpdate: 'Hide this update?',
          text: 'Nobody else reads it, and its rating stops counting. You can show it again.',
          textUpdate: 'Nobody else reads it, and the review itself stays. Until you show the update again, whatever they add waits for you.',
          closes_one: 'The report closes as done.',
          closes_other: 'The {{count, figure}} reports close as done.',
          reason: 'Your reason · {{who}} reads it',
          confirm: 'Hide',
        },
        done: {
          shown: 'Shown. Everybody reads it now.',
          shownUpdate: 'The update is shown. Everybody reads it now.',
          /** Shown while something else still keeps it from others; the page says what, right under this. */
          shownOnly: 'Shown, but others can’t read it yet. The reason is below.',
          hidden: 'Hidden. {{who}} reads your reason at their review.',
          hiddenUpdate: 'The update is hidden. {{who}} reads your reason at it.',
          dismissed_one: 'Dismissed. The review stays and the report has closed.',
          dismissed_other: 'Dismissed. The review stays and the reports have closed.',
          suspended: 'Suspended. Nobody reads their reviews until you reinstate them.',
        },
        notDone: {
          show: 'Not shown: {{why}}',
          hide: 'Not hidden: {{why}}',
          dismiss: 'Not dismissed: {{why}}',
          suspend: 'Not suspended: {{why}}',
        },
        changedMeanwhile: 'it changed meanwhile. Look at it again, then decide.',
        notRead: 'The server could not be reached again, so this may be out of date.',
      },
      report: {
        loading: 'Loading the report…',
        theirNote: 'Their note',
        none: '—',
        clean: 'Clean the text',
        hideSite: 'Hide the site…',
        hideCentre: 'Hide the centre…',
        dismiss: 'Dismiss',
        closeDone: 'Close as done',
        saveClose: 'Save and close the report',
        cleanLine: 'Change what should not be public, then save. Everyone gets the new text on their next sync, and the report closes as done.',
        line: {
          hidden: 'This place is hidden. Nothing more to do here.',
          merged: 'This place was merged into another. Nothing more to do here.',
          gone: 'This place is gone. Nothing more to do here.',
        },
        hide: {
          title: 'Hide {{name}}?',
          leaves: 'It leaves everyone’s map, lists and picker on their next sync.',
          noDives: 'No dive is logged there.',
          dives_one: 'The {{count, figure}} dive logged there keeps its name.',
          dives_other: 'The {{count, figure}} dives logged there keep its name.',
          noSuggestions: 'This report closes as done.',
          suggestions_one: 'Its {{count, figure}} open suggestion is rejected and this report closes as done.',
          suggestions_other: 'Its {{count, figure}} open suggestions are rejected and this report closes as done.',
          erase: 'Hiding does not erase its text — clean personal details instead.',
          confirm: 'Hide',
        },
        done: {
          cleaned: 'Saved. Everyone gets the new text on their next sync, and the report has closed.',
          hidden: 'Hidden. It disappears for everyone on their next sync, and the report has closed.',
          dismissed: 'Dismissed. The report has closed with nothing done.',
          closed: 'Closed. The report has left the list.',
        },
        savedNotClosed: 'Saved, but the report is still open: {{why}}',
        notDone: {
          clean: 'Not saved: {{why}}',
          hide: 'Not hidden: {{why}}',
          dismiss: 'Not dismissed: {{why}}',
          close: 'Not closed: {{why}}',
        },
        why: {
          closed: 'the report was closed meanwhile, so it has left the list.',
          hidden: 'the place was hidden meanwhile.',
          merged: 'the place was merged into another meanwhile.',
          changed: 'it changed meanwhile. Look at it again, then decide.',
        },
      },

      places: {
        title: 'Places',
        search: 'Search places',
        filterKind: 'Kind',
        filterStatus: 'Status',
        kindSites: 'Sites',
        kindCentres: 'Centres',
        statusPublic: 'Public',
        statusReview: 'In review',
        statusHidden: 'Hidden',
        statusMerged: 'Merged',
        searching: 'Searching…',
        loadingNewest: 'Loading the newest places…',
        orderNewest: 'Newest first · the latest 100',
        orderByName: 'By name',
        empty: 'No place matches.',
        emptyText: 'Try another word, or another kind or status.',
        capped: 'Only the first {{count, figure}} are shown. Narrow the search to see the rest.',
        cappedNewest: 'These are the newest 100. Type a name to find an older one.',
        rowSpoken: '{{kicker}}, {{name}}',
        rowInto: 'into {{name}}',
        rowDives_one: '{{count, figure}} dive',
        rowDives_other: '{{count, figure}} dives',
        kicker: {
          site: 'Site',
          sitePublic: 'Site · public',
          siteReview: 'Site · in review',
          siteHidden: 'Site · hidden',
          siteMerged: 'Site · merged',
          centre: 'Centre',
          centrePublic: 'Centre · public',
          centreReview: 'Centre · in review',
          centreHidden: 'Centre · hidden',
          centreMerged: 'Centre · merged',
          siteNotAdded: 'Site · not added',
          centreNotAdded: 'Centre · not added',
        },
        loading: 'Loading the place…',
        aDiver: 'a diver',
        approvedFrom: 'Approved {{date}} · from {{who}}',
        approvedImport: 'Approved {{date}} · by the import',
        approvedTrusted: 'Approved {{date}} · through trust · from {{who}}',
        approvedExisting: 'Public before review existed · from {{who}}',
        dives_one: '{{count, figure}} dive points here',
        dives_other: '{{count, figure}} dives point here',
        suggestions_one: '{{count, figure}} open suggestion',
        suggestions_other: '{{count, figure}} open suggestions',
        reports_one: '{{count, figure}} open report',
        reports_other: '{{count, figure}} open reports',
        notes_one: '{{count, figure}} research note',
        notes_other: '{{count, figure}} research notes',
        edit: 'Edit',
        mergeInto: 'Merge into…',
        hideDots: 'Hide…',
        unhide: 'Unhide',
        save: 'Save',
        saveLine: 'Everyone gets it on their next sync.',
        hiddenLine:
          'Hidden. It has left everyone’s map, lists and picker; the dives logged there keep its name. Unhiding brings it back as it was; what the hide closed stays closed.',
        mergedLine:
          'Merged into {{name}}. Its dives point there now, under the names they were logged with. There is no undo.',
        mergedLineUnnamed:
          'Merged into another place. Its dives point there now, under the names they were logged with. There is no undo.',
        openSurvivor: 'Open {{name}}',
        done: {
          saved: 'Saved. Everyone gets the new text on their next sync.',
          hidden: 'Done. It disappears for everyone on their next sync.',
          unhidden: 'Unhidden. Everyone sees it again on their next sync.',
        },
        notDone: {
          edit: 'Not saved: {{why}}',
          hide: 'Not hidden: {{why}}',
          unhide: 'Not unhidden: {{why}}',
        },
        why: {
          hidden: 'the place was hidden meanwhile.',
          merged: 'the place was merged into another meanwhile.',
          public: 'the place is public already.',
          review: 'the place is in review again.',
          changed: 'it changed meanwhile. Look at it again, then decide.',
        },
        hide: {
          suggestions_one: 'Its {{count, figure}} open suggestion is rejected.',
          suggestions_other: 'Its {{count, figure}} open suggestions are rejected.',
          reports_one: 'Its {{count, figure}} open report closes as done.',
          reports_other: 'Its {{count, figure}} open reports close as done.',
        },
      },
      /**
       * A name or a username with a word from the list (#147): an item in *Waiting* that opens the
       * diver's page, where the admin keeps the words or replaces them. Nothing tells the diver.
       */
      names: {
        heldName: 'Their name holds a word from your list — which word, the server does not say. It stands as they saved it, and nothing tells them.',
        heldUsername:
          'Their username holds a word from your list — which word, the server does not say. It stands as they saved it, and nothing tells them.',
        keepName: 'Keep name',
        keepUsername: 'Keep username',
        removeNameDots: 'Remove name…',
        newUsernameDots: 'New username…',
        removeTitle: 'Remove the name {{name}}?',
        removeText: 'Their account has no name then, and they can choose another. Ponor doesn’t tell them why.',
        remove: 'Remove',
        newTitle: 'Give {{username}} a new username?',
        newText: 'They get a made-up one, as a new account does, and can choose another. Ponor doesn’t tell them why.',
        newConfirm: 'Give a new one',
        kept: 'Kept.',
        removed: 'The name is removed.',
        replaced: 'Their username is now {{username}}.',
      },
      divers: {
        title: 'Divers',
        search: 'Find a diver by name, username or address',
        accounts_one: '{{count, figure}} account',
        accounts_other: '{{count, figure}} accounts',
        trustedCount: '{{count, figure}} trusted',
        suspendedCount: '{{count, figure}} suspended',
        thresholdBefore: 'Trusted after',
        thresholdAfter: 'approved places',
        thresholdSpoken: 'Trusted after {{count, figure}} approved places',
        thresholdLess: 'One fewer',
        thresholdMore: 'One more',
        filter: 'Narrow the list',
        chipAll: 'All',
        chipContributed: 'Contributed',
        chipTrusted: 'Trusted',
        chipSuspended: 'Suspended',
        chipSpoken: '{{label}}, {{count, figure}}',
        trusted: 'Trusted',
        suspended: 'Suspended',
        noAddress: 'No address',
        empty: 'Nobody here.',
        emptyText: 'No account matches this chip.',
        none: 'No contributions yet',
        approved: '{{count, figure}} approved',
        inReview: '{{count, figure}} in review',
        notAdded: '{{count, figure}} not added',
        suggestions_one: '{{count, figure}} suggestion',
        suggestions_other: '{{count, figure}} suggestions',
        applied: '{{count, figure}} applied',
        reports_one: '{{count, figure}} report',
        reports_other: '{{count, figure}} reports',
        showMore: 'Show more',
        loading: 'Loading the diver…',
        kicker: 'Diver',
        kickerSuspended: 'Diver · suspended',
        since: 'Account since {{date}}',
        contributions: 'Contributions',
        placesApproved: 'Places approved',
        placesApprovedPublic: '{{approved, figure}} · {{published, figure}} public',
        inReviewRow: 'In review',
        notAddedRow: 'Not added',
        suggestionsRow: 'Suggestions',
        suggestionsValue: '{{total, figure}}',
        suggestionsApplied: 'applied {{count, figure}}',
        suggestionsOpen: 'open {{count, figure}}',
        reportsRow: 'Reports sent',
        placesAdded: 'Places they added',
        suggestionsSent: 'Suggestions they sent',
        reviewsWritten: 'Reviews they wrote',
        reviewKicker: {
          site: 'Review · site',
          centre: 'Review · centre',
        },
        reviewState: {
          held: 'waiting',
          hidden: 'hidden',
        },
        showAll_one: 'Show all {{count, figure}}',
        showAll_other: 'Show all {{count, figure}}',
        showNewest: 'Show the newest {{shown, figure}} of {{count, figure}}',
        suggestionKicker: {
          site: 'Suggestion · site',
          centre: 'Suggestion · centre',
        },
        suggestionState: {
          open: 'waiting',
          applied: 'applied',
          rejected: 'rejected',
        },
        trust: 'Trust',
        byCount: 'By count · {{approved, figure}} of {{threshold, figure}}',
        byCountPlain: 'By count',
        always: 'Always',
        never: 'Never',
        trustLine:
          'By count: trusted once their places approved in review reach {{threshold, figure}}. Always and Never are your word over the count.',
        trustSaved: 'Trust set.',
        yourNote: 'Your note · only you read it',
        noteSaved: 'Note saved.',
        noteNotSaved: 'The note was not saved, and your text is still here.',
        suspendDots: 'Suspend…',
        suspend: 'Suspend',
        suspendTitle: 'Suspend {{who}}?',
        suspendKeep: 'They keep their logbook, their own places and their versions, and publish nothing more.',
        suspendReview_one: 'Their {{count, figure}} place in review becomes Not added.',
        suspendReview_other: 'Their {{count, figure}} places in review become Not added.',
        suspendOpen_one: 'Their {{count, figure}} open suggestion is rejected.',
        suspendOpen_other: 'Their {{count, figure}} open suggestions are rejected.',
        suspendReports: 'Their reports close.',
        suspendReviews: 'Nobody reads their reviews until you reinstate them.',
        suspendPublic: 'Their public places stay.',
        suspendNote: 'Your note · optional · only you read it',
        suspendedOn: 'Suspended on {{date}}. Ponor tells them so, with support@ponor.app.',
        suspendedResult: 'Suspended on {{date}}: {{places}}, {{suggestions}}, {{reports}}. Ponor tells them so, with support@ponor.app.',
        resultPlaces_one: '{{count, figure}} place became Not added',
        resultPlaces_other: '{{count, figure}} places became Not added',
        resultSuggestions_one: '{{count, figure}} suggestion was rejected',
        resultSuggestions_other: '{{count, figure}} suggestions were rejected',
        resultReports_one: '{{count, figure}} report was closed',
        resultReports_other: '{{count, figure}} reports were closed',
        reinstate: 'Reinstate',
        reinstateLine: 'Reinstating brings nothing back: a Not added place can be shared again and goes to review.',
        reinstated: 'Reinstated.',
        alreadySuspended: 'They were suspended meanwhile, so nothing was done.',
        notSuspended: 'They are not suspended any more, so nothing was done.',
      },
      research: {
        title: 'Research',
        subtitle_one: '{{count, figure}} open note',
        subtitle_other: '{{count, figure}} open notes',
        nothing: 'No open notes',
        empty: 'No notes here.',
        emptyText: 'Research writes new ones with its next import.',
        chipNames: 'Names',
        chipPositions: 'Positions',
        chipConflicts: 'Conflicts',
        chipUnconfirmed: 'Unconfirmed',
        chipSpoken: '{{label}}, {{count, figure}}',
        filter: 'Narrow the list',
        allCountries: 'All countries',
        countrySpoken: '{{name}}, {{count, figure}}',
        showMore: 'Show more',
        rowSpoken: '{{kicker}}, {{name}}',
        loading: 'Loading the note…',
        kicker: {
          position: 'Research note · position',
          conflict: 'Research note · conflict',
          name: 'Research note · name',
          unconfirmed: 'Research note · unconfirmed',
          other: 'Research note',
        },
        site: 'Site',
        status: {
          active: 'public',
          pending: 'in review',
          hidden: 'hidden',
          merged: 'merged',
        },
        imported: 'imported',
        researched: 'researched {{date}}',
        otherNotes: 'Other open notes on this site',
        identity: 'What research says this is',
        found: 'What research found',
        quoteFound: 'quote found',
        noSource: 'no source',
        movePin: 'Move the pin',
        edit: 'Edit',
        hideDots: 'Hide…',
        closeNote: 'Close the note',
        realClose: 'It is real · close the note',
        close: 'Close',
        closeSpoken: 'Close the {{kind}} note',
        saveClose: 'Save and close the note',
        savingCloses: 'Saving closes the note.',
        placingLine: 'Drag the map until the pin sits on the site. Saving closes the note.',
        noteKind: {
          name: 'name',
          position: 'position',
          conflict: 'conflict',
          identity: 'identity',
          region: 'region',
          other: 'research',
        },
        fact: {
          min_depth_m: 'Shallowest',
          visibility_min_m: 'Visibility from',
          visibility_max_m: 'Visibility to',
          water_temp_min_c: 'Water from',
          water_temp_max_c: 'Water to',
          current: 'Current',
          best_months: 'Best months',
          is_dive_site: 'A dive site',
          notice: 'Notice',
          history: 'History',
          highlight: 'Highlight',
          hazard: 'Hazard',
          difficulty_wording: 'Difficulty',
          region: 'Region',
          other: 'Other',
        },
        hide: {
          title: 'Hide {{name}}?',
          leaves: 'It leaves everyone’s map, lists and picker on their next sync.',
          noDives: 'No dive is logged there.',
          dives_one: 'The {{count, figure}} dive logged there keeps its name.',
          dives_other: 'The {{count, figure}} dives logged there keep its name.',
          closes: 'This note closes with it.',
          confirm: 'Hide',
        },
        done: {
          closed: 'Closed. The note has left the list.',
          real: 'Closed. The site stays as it is.',
          saved: 'Saved. Everyone gets the change on their next sync, and the note has closed.',
          moved: 'Moved. Everyone gets the new position on their next sync, and the note has closed.',
          hidden: 'Hidden. It disappears for everyone on their next sync, and the note has closed.',
          closedOther: 'Closed.',
        },
        notDone: {
          close: 'Not closed: {{why}}',
          edit: 'Not saved: {{why}}',
          move: 'Not moved: {{why}}',
          hide: 'Not hidden: {{why}}',
        },
        why: {
          closed: 'the note was closed meanwhile, so it has left the list.',
          hidden: 'the site was hidden meanwhile.',
          merged: 'the site was merged into another meanwhile.',
          changed: 'it changed meanwhile. Look at it again, then decide.',
        },
      },
    },

    accountOffer: {
      title: 'Better with an account',
      optional: 'Totally optional — Ponor works fully without one.',
      action: 'Sign in or create an account',
      /** The rule between *Log your first dive* and the card. */
      or: 'or',
    },

    /** What an account adds, in one order everywhere: as words on the offer card, as sentences on
     * the account screen. Each pair says the same thing at two lengths. */
    accountPerks: {
      backupWord: 'Backups',
      devicesWord: 'Every device',
      communityWord: 'Community',
      backup: 'Your dives backed up as you log them',
      devices: 'Your logbook on your other devices',
      community: 'Share new sites and centres with other divers',
    },

    /** §5's auth screen and §7.4's sign-out. */
    account: {
      heading: 'Account',
      signInHeading: 'Sign in',
      signUpHeading: 'New account',
      signUpNote: 'We’ll email you a link to confirm the address. Open it on this phone and you’re signed in.',
      /** #15: a line under it that opens `settings.privacyUrl`. */
      privacyNote: 'Privacy: what we keep, and why',
      /** #14: in place of the New account form on a day whose mails are used up. */
      noNewAccountsTitle: 'No new accounts today',
      noNewAccountsText:
        'A new account needs an email from us, and today’s are used up. Try again tomorrow. Until then, your logbook works on this phone as it does now.',
      forgotPassword: 'Forgot password?',
      resetSent: 'If that address has an account, a link to choose a new password is on its way. Open it on this phone.',
      signingIn: 'Signing you in…',
      emailConfirmed: 'Your email is confirmed and you’re signed in.',
      newPasswordHeading: 'New password',
      newPassword: 'New password',
      savePassword: 'Save password',
      passwordChanged: 'Your password is changed.',
      /** Under the heading on sign-in and new account (issue #24): §7.4's adoption, said before
       * anything is typed. That the account is optional is said by the offer that leads here. */
      divesComeWithYou: 'Dives already on this phone come with you.',
      /** Under the heading once signed in — what the account does, not a claim about its state. */
      signedInSub: 'Your dives back up to this account and sync to your other devices.',
      signIn: 'Sign in',
      createAccount: 'Create account',
      switchToSignUp: 'Create an account',
      switchToSignIn: 'I already have an account',
      email: 'Email',
      password: 'Password',
      signedInAs: 'Signed in as',
      /** §7.4's adoption sentence. English moves its verb as well as its noun; Czech moves the
       * participle too, which is why it reaches all four forms. */
      adopted_one: '{{count, figure}} dive from this phone was added to your logbook.',
      adopted_other: '{{count, figure}} dives from this phone were added to your logbook.',
      /** #115: the line under the heading on a phone that keeps an account's logbook while nobody
       * is signed in — everything in it sent, or some of it not. */
      keptLogbook: 'This phone holds the logbook of {{account}}. Signing in to another account replaces it here — it stays in that account.',
      keptLogbookUnsent_one:
        'This phone holds the logbook of {{account}}, and {{count, figure}} change in it hasn’t been sent. Sign in as {{account}} to send it.',
      keptLogbookUnsent_other:
        'This phone holds the logbook of {{account}}, and {{count, figure}} changes in it haven’t been sent. Sign in as {{account}} to send them.',
      /** #115: the way out of a refused sign-in, and the platform dialog in front of it. */
      removeKept: 'Remove it from this phone',
      removeKeptTitle: 'Remove this logbook?',
      removeKeptBody_one: '{{count, figure}} change in it was never sent and will be lost.',
      removeKeptBody_other: '{{count, figure}} changes in it were never sent and will be lost.',
      removeKeptRest: 'The rest stays in the account of {{account}}.',
      removeKeptRestUnnamed: 'The rest stays in that account.',
      removeKeptConfirm: 'Remove',
      removeKeptFailed: 'Couldn’t remove that logbook from this phone. Try again.',
      /** #115: said once signed in, where the adoption count stands, when another account's logbook
       * — all of it sent — was erased to make room. */
      replacedLogbook: 'The logbook of {{account}} was removed from this phone. It stays in that account.',
      replacedLogbookUnnamed:
        'The logbook of the account signed in before was removed from this phone. It stays in that account.',
      signOut: 'Sign out',
      signOutTitle: 'Sign out?',
      signOutBody:
        'Your logbook will be removed from this device. It stays in your account, and signing back in brings it back.',
      checkEmail: 'Check your email',
      sentTo: 'Sent to',
      openTheLink: 'Open the link in that email on this phone and you’re signed in.',
      nothingArrives:
        'Nothing arrives? The address may be wrong, or it may already have an account — try signing in.',
      backToSignIn: 'Back to sign in',
      /** #152: the page *Forgot password?* opens, which says where the mail goes before it is sent. */
      resetHeading: 'Reset password',
      resetSub: 'We’ll email you a link to choose a new password. Open it on this phone.',
      sendLink: 'Send link',
      noBackendRefused: 'This build’s Supabase settings were refused: {{cause}}',
      noBackendMissing:
        'This build has no backend, so there is nothing to sign in to. Missing: {{missing}}.',
    },

    /** What `cloud/auth.ts` says about a sign-in, a sign-up or a sign-out — one sentence per
     * distinct refusal, and never the server's own wording. */
    auth: {
      emailRequired: 'Enter your email address.',
      passwordRequired: 'Enter your password.',
      credentialsRejected: 'That email and password don’t match an account.',
      emailTaken: 'That email already has an account — sign in instead.',
      passwordTooWeak: 'That password is too weak — try a longer one.',
      emailMalformed: 'That doesn’t look like an email address.',
      signupDisabled: 'New accounts are switched off right now.',
      tooManyTries: 'Too many tries. Wait a minute and try again.',
      confirmationRequired:
        'This account isn’t confirmed yet. Open the link in the email sent to that address, then sign in.',
      serverUnreachable:
        'Couldn’t reach the server — no connection here, or the server is down. Your logbook is safe on this phone; try again later.',
      signInFailed: 'Couldn’t sign in. Try again.',
      signUpFailed: 'Couldn’t create the account. Try again.',
      resetFailed: 'Couldn’t send the reset email. Try again.',
      /** #14: the provider's daily limit, and a mail the server could not send. */
      mailsUsedUpSignUp:
        'We can’t send any more emails today. The account wasn’t created; try again tomorrow. Your logbook stays on this phone.',
      mailsUsedUpReset: 'We can’t send any more emails today. Try again tomorrow.',
      mailFailedSignUp: 'Couldn’t send the email just now. The account wasn’t created; try again later.',
      mailFailedReset: 'Couldn’t send the email just now. Try again later.',
      linkExpired: 'That link has expired. Ask for a new one.',
      /** #176: past its hour, or used already, which the server does not tell apart. */
      linkNotValid: 'That link no longer works. Try signing in with your password, or ask for a new one.',
      /** #176: a confirmation link confirms the address even when it is too late to sign in with. */
      confirmedLate: 'Your email is confirmed, but the link came too late to sign you in. Sign in with your password.',
      linkFailed: 'That link can’t be used on this phone. Sign in with your email and password instead.',
      /** #115: the phone keeps another account's logbook with rows it has not sent. */
      keptLogbookRefused_one:
        'Not signed in: {{count, figure}} change in the logbook of {{account}} hasn’t been sent. Sign in as {{account}} first to send it.',
      keptLogbookRefused_other:
        'Not signed in: {{count, figure}} changes in the logbook of {{account}} haven’t been sent. Sign in as {{account}} first to send them.',
      keptLogbookRefusedUnnamed_one:
        'Not signed in: {{count, figure}} change in the logbook on this phone hasn’t been sent. Sign in to the account it came from first to send it.',
      keptLogbookRefusedUnnamed_other:
        'Not signed in: {{count, figure}} changes in the logbook on this phone haven’t been sent. Sign in to the account it came from first to send them.',
      samePassword: 'That’s your current password. Choose a different one.',
      passwordChangeFailed: 'Couldn’t save the new password. Try again.',
      signOutUnavailable: 'Sign-out can’t clear this device yet, so nothing was signed out.',
      wipeFailed: 'Couldn’t clear this device’s logbook, so nothing was signed out.',
      unpushedChanges:
        'This phone has dives your account hasn’t received yet. Nothing was cleared, and you’re still signed in — try again later.',
      signOutFailed: 'This device’s logbook was cleared, but signing out didn’t finish. Try again.',
      /* §7.4's other two destructive acts (M3j). Each names a state sign-out cannot be in —
       * see the functions in `cloud/auth.ts` for why none of them reuses a sentence above. */
      startOverUnavailable: 'This build can’t clear the device, so nothing was deleted.',
      startOverFailed:
        'Your account is empty, but this device’s logbook couldn’t be cleared. Try again.',
      deleteAccountUnavailable:
        'This build can’t clear the device, so your account wasn’t deleted either.',
      deleteAccountFailed:
        'Couldn’t reach your account, so nothing was deleted. Try again later.',
      accountChanged: 'The signed-in account has changed, so nothing was deleted.',
      accountDeletedDeviceKept:
        'Your account is deleted, but this device’s logbook couldn’t be cleared. Deleting the app removes it.',
    },
  },
};
