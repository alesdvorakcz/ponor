# The places' own pictures (#267)

A dive site's page shows a picture of the place, where a free one exists. DESIGN.md §6 has what is stored, §10 why.

- **`pictures.json`** is the list: which file on Wikimedia Commons (`commons`), or
  elsewhere (`page`, where it stands with its licence, and `original`, the file), of which places (`places`, the catalogue's source
  keys: names repeat, *SMS Dresden* is two ships), what it shows (`kind`), when it was made, whose it is and under
  which licence. It is written by hand, all but `made`.
- **`make.mjs`** makes the files in `website/public/photos` from the originals, and writes `made` and `was`. Each picture
  has two: the one on the list, with a blurred top for the bar of a phone's page, and `…-plain.webp` without it.
- **`load.mjs`** gives the catalogue's places their pictures.

## Adding a picture

1. **Look at it.** It shows this very ship, its remains or this very water, and something can be made out on it. A
   model or a replica has its `kind`. The ship's own category on Commons often has a better one than Wikipedia's article.
   A category may be called otherwise (*Elphinstone Reef (Red Sea, Egypt)*), and a web search over commons.wikimedia.org
   finds files that Commons' own search, which soon makes one wait, does not.
2. **Read its record**, on Commons or on the page it stands on, which has to name the licence. `year` only if the picture was made in it: Commons often has the year of a scan.
   `author` as the licence asks for it; left out when nobody knows. The test refuses a licence we may not use.
3. Add the entry, then make the file. `DIR` is a folder outside this repository for the originals.

   ```bash
   node scripts/pictures/make.mjs --originals DIR
   node --test 'scripts/pictures/*.test.mjs'
   ```

   A picture taller than 1 to 1.24 is cut; `focus` says where, 0 its top and 1 its bottom. `edges` takes a scan's rim or
   caption off, in per cent from the top, the right, the bottom and the left. Look at both files.
4. Merge. The file is at `ponor.app/photos` once the website is out (`.github/workflows/website.yml`).
5. **Then** load it, or phones would look for a file that is not there yet. The connection is the import's
   (`scripts/catalogue/README.md`, *Set-up, once*):

   ```bash
   node --env-file=$HOME/.config/ponor/catalogue.env scripts/pictures/load.mjs            # what it would do
   node --env-file=$HOME/.config/ponor/catalogue.env scripts/pictures/load.mjs --write
   ```

## Another picture, or the file made anew

Change `commons`, or `page` and `original`, and what belongs to it, or run `make.mjs --again <slug>`. The new file has a new name, and the phones
know the old one until the loader has run and they have synced. So the old file stays, named in `was`: merge, load, and
take the name out of `was` and its two files out of `website/public/photos` in a later change.

The plain file goes by the name of the other. So a change in `file.mjs` that touches the plain one alone needs another
name for it, since whoever has seen it keeps it for a year.

## Taking one down

1. In the SQL editor, off every place that has it (`supabase/README.md`, *Applying #267*). It is gone from the phones with
   their next sync, and no later run brings it back.
2. Its entry leaves the list, and its two files `website/public/photos`. Until it does, leave its source as it is: a picture
   that is off is known by its page and by its file, and with both new it would be another one.
