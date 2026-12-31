import { text } from '../text';
import { Lens } from './Lens';

/** The search field of a page that has one of its own: a form, which works by itself. */
export function SearchForm({ wanted = '' }: { wanted?: string }) {
  return (
    <form className="search-field" action="/search" role="search">
      <Lens />
      {/* Told by `key`, so that another search inside the website puts its own words in. */}
      <input key={wanted} type="search" name="q" defaultValue={wanted} placeholder={text.searchPage.hint} aria-label={text.searchPage.hint} autoComplete="off" maxLength={100} />
      <button type="submit" className="button-primary">
        {text.search}
      </button>
    </form>
  );
}
