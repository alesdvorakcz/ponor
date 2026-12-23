/**
 * **This page of the app is older than the logbook it was given** (#142): a newer version has changed
 * the tables, and this one would misread them. Only a browser can meet it (`client.web.ts`); it stands
 * in a file of its own so that the root layout, which is the phone's too, can tell it from a failure.
 */
export class OlderThanLogbook extends Error {
  constructor() {
    super('A newer version of the app has changed this logbook.');
    this.name = 'OlderThanLogbook';
  }
}
