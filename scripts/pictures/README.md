# The places' own pictures (#267)

A dive site's page shows a picture of the place, where a free one exists. DESIGN.md §6 has what is stored, §10 why.

- **`pictures.json`** is the list: which file on Wikimedia Commons, of which places (`places`, the catalogue's source
  keys: names repeat, *SMS Dresden* is two ships), what it shows (`kind`), when it was made, whose it is and under
  which licence. It is written by hand, all but `made`.
- **`make.mjs`** makes the files in `website/public/photos` from the originals, and writes `made`.
- **`load.mjs`** gives the catalogue's places their pictures.

## Adding a picture

1. **Look at it.** It shows this very ship, its remains or this very water, and something can be made out on it. A
   model or a replica has its `kind`. The ship's own category on Commons often has a better one than Wikipedia's article.
2. **Read its record on Commons.** `year` only if the picture was made in it: Commons often has the year of a scan.
   `author` as the licence asks for it; left out when nobody knows. The test refuses a licence we may not use.
3. Add the entry, then make the file. `DIR` is a folder outside this repository for the originals.

   ```bash
   node scripts/pictures/make.mjs --originals DIR
   node --test 'scripts/pictures/*.test.mjs'
   ```

   A picture taller than 1 to 1.24 is cut; `focus` says where, 0 its top and 1 its bottom. Look at the file.
4. Merge. The file is at `ponor.app/photos` once the website is out (`.github/workflows/website.yml`).
5. **Then** load it, or phones would look for a file that is not there yet. The connection is the import's
   (`scripts/catalogue/README.md`, *Set-up, once*):

   ```bash
   node --env-file=$HOME/.config/ponor/catalogue.env scripts/pictures/load.mjs            # what it would do
   node --env-file=$HOME/.config/ponor/catalogue.env scripts/pictures/load.mjs --write
   ```

## Taking one down

At its author's request: `set_site_picture` (`supabase/README.md`, *Applying #267*), which no later run undoes. Then its
entry leaves the list and its file `website/public/photos`.
