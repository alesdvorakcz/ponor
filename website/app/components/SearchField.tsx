import { type KeyboardEvent, useId, useState } from 'react';
import { Form, Link, useNavigate } from 'react-router';

import { useDiver } from '../diver/useDiver';
import type { PlacesFile } from '../placesFile';
import { askable } from '../matching';
import { loadPlaces } from '../placesInBrowser';
import { suggest } from '../suggest';
import { text } from '../text';
import { DiveCount } from './DiveCount';
import { Lens } from './Lens';

const words = text.searchPage;

/**
 * **The search field** (#181, board b181 strips 4 and 6b): in the header, or large on a page that has one
 * of its own. It is a form, and searches by itself. The script adds what it offers while somebody types:
 * a combobox with a list, as ARIA describes it, whose every line is a link.
 */
export function SearchField({ large = false, wanted = '' }: { large?: boolean; wanted?: string }) {
  const id = useId();
  const go = useNavigate();
  const { diver } = useDiver();
  const [file, setFile] = useState<PlacesFile | null>(null);
  const [typed, setTyped] = useState(wanted);
  // Another search puts its own words in, and the field stays the one that has the focus.
  const [from, setFrom] = useState(wanted);
  if (from !== wanted) {
    setFrom(wanted);
    setTyped(wanted);
  }
  const [open, setOpen] = useState(false);
  /** Which line the arrows are at; −1 for the field itself. */
  const [at, setAt] = useState(-1);

  const { areas, sites } = file === null || !open ? { areas: [], sites: [] } : suggest(file, typed);
  const asked = askable(typed);
  const everything = `/search?q=${encodeURIComponent(asked)}`;
  // Without the file it is the form it was. Whoever was in the field before the script came is heard at the first letter.
  const fetchPlaces = () => {
    if (file === null) loadPlaces().then(setFile, () => {});
  };
  const lines = areas.length + sites.length === 0 ? [] : [...areas, ...sites, null];
  const close = () => {
    setOpen(false);
    setAt(-1);
  };

  const onKey = (event: KeyboardEvent) => {
    if (lines.length === 0) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      // From the field down to the first line, up to the last, and round through the field again.
      const steps = lines.length + 1;
      setAt(((at + 1 + (event.key === 'ArrowDown' ? 1 : steps - 1)) % steps) - 1);
    } else if (event.key === 'Enter' && at >= 0) {
      const line = lines[at];
      close();
      void go(line?.path ?? everything);
    } else if (event.key === 'Escape') {
      close();
    } else {
      return;
    }
    event.preventDefault();
  };

  return (
    <div className={large ? 'search search-large' : 'search'} onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && close()}>
      <Form
        className={large ? 'search-field' : 'header-search'}
        action="/search"
        role="search"
        onSubmit={(event) => {
          close();
          // A phone's keyboard would stay over what is found.
          if (window.matchMedia('(pointer: coarse)').matches) event.currentTarget.querySelector('input')?.blur();
        }}
      >
        <Lens />
        <input
          type="search"
          name="q"
          value={typed}
          placeholder={large ? words.hint : text.find}
          aria-label={large ? words.hint : text.find}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          maxLength={100}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={lines.length > 0}
          aria-controls={`${id}lines`}
          aria-activedescendant={at < 0 ? undefined : `${id}${at}`}
          onFocus={fetchPlaces}
          onChange={(event) => {
            fetchPlaces();
            setTyped(event.target.value);
            setOpen(true);
            setAt(-1);
          }}
          onKeyDown={onKey}
        />
        {large && (
          <button type="submit" className="button-primary">
            {text.search}
          </button>
        )}
      </Form>
      <div className={lines.length === 0 ? undefined : 'offers'} id={`${id}lines`} role="listbox" aria-label={words.offers}>
        {lines.map((line, index) => (
          <Link
            key={index}
            id={`${id}${index}`}
            className={line === null ? 'offer offer-everything' : index === areas.length ? 'offer offer-first-site' : 'offer'}
            to={line?.path ?? everything}
            role="option"
            aria-selected={index === at}
            tabIndex={-1}
            onClick={close}
          >
            {line === null ? (
              words.everything(asked)
            ) : (
              <>
                <span className="place-name">
                  <strong>
                    {line.name}
                    <DiveCount times={diver?.at(line) ?? 0} />
                  </strong>
                  {line.about !== null && <span>{line.about}</span>}
                </span>
                {line.depth !== null && <span className="place-depth">{line.depth}</span>}
              </>
            )}
          </Link>
        ))}
      </div>
      <span className="unseen" role="status">
        {lines.length > 0 && words.offered(lines.length - 1)}
      </span>
    </div>
  );
}
