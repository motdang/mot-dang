#!/usr/bin/env python3
"""มดแดง Mot Dang → a Hugging Face dataset repo.

The site already hands machines llms-full.txt: every place, one line, nothing
to strip. This does the same job for the other kind of reader — the one that
wants a typed column it can filter on rather than a line it has to split.

Same records, same ant rank, same licence. The helpers come from build.py by
import rather than by reimplementation, so the dataset cannot quietly drift
away from what the pages say.

Writes publish/hf-dataset/ — a complete dataset repo, ready to push. Pushing
is a separate, human step; see the README this leaves behind.

    python3 publish/make_hf_dataset.py
"""

import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

sys.path.insert(0, str(ROOT / "publish"))

import build  # noqa: E402  — the site's own helpers, so the two agree
from hf_push import out_dir, size_category  # noqa: E402
import provenance  # noqa: E402  — per-field receipts, same grammar as the repo

OUT = out_dir(ROOT / "publish" / "hf-dataset")
REPO_ID = "NaNoBotCo/mot-dang-chiang-mai-chiang-rai"

# Channels are published exactly as llms-full.txt publishes them — same kinds,
# same values. A place's e-mail is already one fetch away at motdang.net; a
# second copy here that quietly dropped fields would only make the two
# disagree, and disagreeing with yourself is worse than either choice.
CHANNEL_PARITY_WITH = "llms-full.txt"

# attrs carries hundreds of different keys across the corpus — a wat has a register
# code and a wisung date, a noodle shop has a cuisine and a wifi fee. Forcing
# that into columns would give every row ninety-odd empty ones, so it travels
# as a JSON string and the card says so.
ATTRS_AS_JSON = True


def clean(v):
    """One line, always.

    Two records carry a newline inside a value, straight out of OSM — a hotel
    whose name is split across two lines and a market whose hours are. JSON
    would escape them and survive, but the value is still wrong: the hotel is
    called one thing, not two. Collapsed here rather than in data/canonical/,
    because the fix belongs upstream in the map and this is only a reader.
    """
    if not isinstance(v, str):
        return v
    return " ".join(v.split()) or None


def live_pages():
    """The place pages that are up, as paths, or None when no list was given.

    A place reaches this file the night it joins the catalogue and gets its page
    when the site next publishes. MD_LIVE_PAGES names a file of live paths.
    """
    p = os.environ.get("MD_LIVE_PAGES")
    return set(Path(p).read_text().split()) if p and Path(p).exists() else None


def rows():
    """Every place, in the order the site holds them.

    Through build.load(), not by reading data/canonical/ directly: the loader
    runs enrich() over every record, and skipping it put this export one ant
    behind the site on 89 places. Same door as the pages use, or the two drift.
    """
    up = live_pages()
    # One province in memory at a time, and the page-name table, which reads both
    # files again, before either: 3.5 GB at the peak the other way round.
    build._slug_clash()
    provinces = build.PROVINCES
    for prov in ("cm", "cr"):
        build.PROVINCES = [p for p in provinces if p["key"] == prov]
        for r in build.load()[prov]:
            live, _ = build.channels(r)
            bits = build.ant_bits(r)
            srcs = r.get("sources") or []
            attrs = r.get("attrs") or {}
            prov = r.get("provenance") or {}
            page = f"{r['province']}/p/{build.place_slug(r)}.html"

            yield {
                "id": r["id"],
                "url": build.BASE + page if up is None or page in up else None,
                "province": r["province"],

                # Thai first, because that is how the place is called where it
                # stands. name_en is the label for someone who cannot read it.
                "name": clean(r.get("name")),
                "name_th": clean(r.get("nameTh")),
                "name_en": clean(r.get("nameEn")),

                "categories": list(r.get("cat") or []),
                "subcategories": list(r.get("sub") or []),

                "lat": r.get("lat"),
                "lng": r.get("lng"),
                "geo_precision": r.get("geoPrecision") or None,

                "address": clean(r.get("address")),
                "phone": clean(r.get("phone")),
                "website": clean(r.get("website")),
                "hours": clean(r.get("hours")),
                "channels": [{"kind": c["kind"], "value": clean(c["text"]) or ""}
                             for c in live],

                # The whole scoring system, readable: nine things that make a
                # listing useful to someone standing in the street, and which
                # of them this record has. No weighting, nothing hidden.
                "ant_rank": build.ant_rank(r),
                "ant_max": build.ANT_MAX,
                "ant_bits": [k for k, v in bits.items() if v],

                "featured": bool(r.get("featured")),
                "landmark": bool(r.get("landmark")),
                "blurb_th": clean(r.get("blurb_th")),
                "blurb_en": clean(r.get("blurb_en")),

                "confidence": r.get("confidence") or None,
                "source_types": sorted({s.get("type") for s in srcs if s.get("type")}),
                "sources": [{"type": s.get("type") or "",
                             "ref": s.get("ref") or "",
                             "fetched": s.get("fetched") or ""} for s in srcs],

                # The licence line splits on exactly this: fields that came off
                # the map are ODbL, the compilation around them is CC BY. A
                # column beats a paragraph — anyone reusing this can filter on
                # it instead of guessing which rows carry the obligation.
                "osm_derived": any(s.get("type") == "osm" for s in srcs),

                # WHOSE FACT IS THIS, one field at a time. `sources` says
                # where the RECORD came from; a record with four sources
                # cannot tell you which of them gave the phone number. This
                # can. Absence is absence: a field missing from the table has
                # UNKNOWN provenance and must never be read as ours.
                "provenance": (json.dumps(prov, ensure_ascii=False, sort_keys=True)
                               if prov else None),
                "fields_stated": [f for f, e in prov.items()
                                  if e.get("how") == provenance.STATED],
                "fields_derived": [f for f, e in prov.items()
                                   if e.get("how") != provenance.STATED],

                "attrs": json.dumps(attrs, ensure_ascii=False, sort_keys=True) if attrs else None,
                "updated_at": r.get("updatedAt") or None,
            }
    build.PROVINCES = provinces


def main():
    (OUT / "data").mkdir(parents=True, exist_ok=True)

    # Counted as each row is written: the rows held in a second list were another
    # gigabyte, and the Mac's memory keeper ends the largest process when it is short.
    n = n_osm = n_pinned = n_prov = n_stated = n_derived = n_cm = 0
    cats, ants, attrs = {}, {}, set()
    with (OUT / "data" / "places.jsonl").open("w", encoding="utf-8") as fh:
        for r in rows():
            fh.write(json.dumps(r, ensure_ascii=False) + "\n")
            n += 1
            n_osm += r["osm_derived"]
            n_pinned += r["lat"] is not None
            n_prov += r["provenance"] is not None
            n_stated += len(r["fields_stated"])
            n_derived += len(r["fields_derived"])
            n_cm += r["province"] == "cm"
            for c in r["categories"]:
                cats[c] = cats.get(c, 0) + 1
            ants[r["ant_rank"]] = ants.get(r["ant_rank"], 0) + 1
            if r["attrs"]:
                attrs.update(json.loads(r["attrs"]))
    n_attrs = len(attrs)

    (OUT / "README.md").write_text(
        card(n, n_cm, n_osm, n_pinned, cats, ants, n_prov, n_stated, n_derived, n_attrs, list(r)))
    (OUT / "LICENSE").write_text(licence_text())

    print(f"wrote {OUT}")
    print(f"  data/places.jsonl   {n:,} records "
          f"({n_cm:,} Chiang Mai / {n - n_cm:,} Chiang Rai)")
    print(f"  README.md           dataset card")
    print(f"  LICENSE             CC BY 4.0 compilation + ODbL map-derived")
    print()
    print(f"  {n_osm:,} rows carry osm_derived=true; {n_pinned:,} have coordinates")
    print()
    print(f"  {n_prov:,} rows carry a per-field provenance table "
          f"({n_stated:,} stated fields, {n_derived:,} derived)")
    print()
    print("  not pushed. to push:")
    print(f"    python3 publish/hf_push.py {OUT} {REPO_ID}")


# Each column's type, for the page's YAML. Hugging Face otherwise reads the types off
# the first rows, and blurb_th is empty until row 8,871: it was taken for an empty
# column and the whole table failed to load (found 2026-12-24).
COLUMNS = {
    "string": ("id url province name name_th name_en geo_precision address phone website hours blurb_th blurb_en "
               "confidence provenance attrs updated_at").split(),
    "float64": ["lat", "lng"], "int64": ["ant_rank", "ant_max"], "bool": ["featured", "landmark", "osm_derived"],
    "list": "categories subcategories ant_bits source_types fields_stated fields_derived".split(),
}
RECORDS = {"channels": ("kind", "value"), "sources": ("type", "ref", "fetched")}


def features(columns):
    out = []
    for c in columns:
        if c in RECORDS:
            out += [f"  - name: {c}", "    list:"]
            out += [x for k in RECORDS[c] for x in (f"    - name: {k}", "      dtype: string")]
        elif c in COLUMNS["list"]:
            out += [f"  - name: {c}", "    list: string"]
        else:
            out += [f"  - name: {c}", f"    dtype: {next(t for t, cs in COLUMNS.items() if c in cs)}"]
    return "\n".join(out)


def cat_table(cats):
    return "\n".join(f"| `{k}` | {v:,} |" for k, v in
                     sorted(cats.items(), key=lambda kv: -kv[1]))


def ant_table(ants):
    return "\n".join(f"| {k}/9 | {ants.get(k, 0):,} |" for k in range(9, -1, -1))


def licence_text():
    return f"""มดแดง Mot Dang — Chiang Mai & Chiang Rai city directory
{build.BASE}

THE COMPILATION — the selection, the categories, the ant rank, the Thai and
English blurbs, the field-collected fields, and the arrangement of all of it:

    Creative Commons Attribution 4.0 International (CC BY 4.0)
    https://creativecommons.org/licenses/by/4.0/

MAP-DERIVED FIELDS — anything that came out of OpenStreetMap, which is to say
most coordinates, addresses, and OSM tags. Rows carrying these are flagged
`osm_derived = true`:

    © OpenStreetMap contributors, Open Database License (ODbL) 1.0
    https://opendatacommons.org/licenses/odbl/1-0/

    ODbL is share-alike on the database. If you publish a derived database
    built on these rows, that database carries ODbL too.

PHOTOS are not in this dataset. Where a record references an external photo it
does so by URL only, in `attrs.photoRefExternal`; that photo's own licence is
its own affair and is not granted here.

Attribution to {build.BASE} is all we ask.
"""


def card(n, n_cm, n_osm, n_pinned, cats, ants, n_prov, n_stated, n_derived, n_attrs, columns):
    return f"""---
license: other
license_name: cc-by-4.0-compilation-odbl-1.0-map-fields
license_link: LICENSE
language:
  - th
  - en
pretty_name: "มดแดง Mot Dang — Chiang Mai & Chiang Rai City Directory"
size_categories:
  - {size_category(n)}
task_categories:
  - text-retrieval
  - question-answering
tags:
  - thailand
  - chiang-mai
  - chiang-rai
  - lanna
  - geospatial
  - openstreetmap
  - local-search
  - directory
  - thai
configs:
  - config_name: default
    data_files:
      - split: train
        path: data/places.jsonl
dataset_info:
  features:
{features(columns)}
---

# มดแดง Mot Dang — Chiang Mai & Chiang Rai city directory

{n:,} places in and around Chiang Mai ({n_cm:,}) and Chiang Rai ({n - n_cm:,}),
in Thai and English, with coordinates, categories, opening hours, and the
channels a place actually answers on — phone, LINE, Facebook, a website that
still resolves.

The name is มดแดง, *mot daeng*, the red ant: the thing that knows every soi
because it has walked all of them. That is the ambition. The directory exists
because mainstream mapping is thin here in ways that matter — a clinic with no
hours, a market under a name nobody local uses, a wat with the wrong spelling
and no Thai at all — and thin data is worst for the person who most needs it
to be good.

Live at {build.BASE} · built {build.BUILD_DATE}

## If you want to ask it questions instead of holding it

This snapshot is the whole corpus as typed columns. If what you actually want
is *the clinics open right now within two kilometres*, there is a live public
API over the same records — no key, no sign-up, open to every origin, same
licence:

- {build.BASE}api/ — documentation
- `GET {build.BASE}api/v1/places?cat=medical&near=18.7883,98.9853&radius=2000&open_now=1`
- {build.BASE}api/v1/openapi.json — the spec
- {build.BASE}api/v1/schema.json — the key contract; v1 keys may be added to
- {build.BASE}terms.html — the terms, which are: take it, credit มดแดง Mot Dang

Read `openNow: null` as UNKNOWN and never as closed, exactly as the `hours`
column here is empty rather than false where nobody holds the hours.

## What is in a row

| field | type | what it is |
|---|---|---|
| `id` | string | stable identifier |
| `url` | string | the place's own page on {build.BASE.rstrip('/').replace('https://', '')}; null until the page is up |
| `province` | string | `cm` (Chiang Mai) or `cr` (Chiang Rai) |
| `name` `name_th` `name_en` | string | as called on the ground; Thai is primary |
| `categories` `subcategories` | list[string] | see the table below |
| `lat` `lng` | float | null where the place is known but not yet pinned |
| `geo_precision` | string | `exact`, `block`, `approx`, `needs-pin` |
| `address` `phone` `website` `hours` | string | hours in OSM syntax (`Mo-Sa 09:00-17:30`) |
| `channels` | list[{{kind, value}}] | phone, web, facebook, instagram, email, line, whatsapp |
| `ant_rank` `ant_max` `ant_bits` | int, int, list | completeness — see below |
| `featured` `landmark` | bool | editorial flags |
| `blurb_th` `blurb_en` | string | written where a place needed explaining |
| `confidence` | string | `curated`, `field`, `crawled`, `third-party` |
| `source_types` `sources` | list | where the RECORD came from, with fetch dates |
| `provenance` | string (JSON) | where each FIELD came from — see below |
| `fields_stated` `fields_derived` | list[string] | the same table, split so you can filter on it |
| `osm_derived` | bool | **true = this row carries ODbL.** See Licence |
| `attrs` | string (JSON) | {n_attrs} possible keys; a wat has `watCode`, a shop has `cuisine` |
| `updated_at` | string | ISO date |

`attrs` is a JSON string rather than a column per key, because the key set is
wide and sparse — a temple's register code and a noodle shop's wifi fee do not
belong in the same schema. Parse it if you need it.

## Ant rank

Nine things make a listing useful to someone standing in the street holding a
phone. Each one present earns an ant. The count is the whole scoring system —
no weighting, no secret sauce, nothing an owner cannot read off the page and
go fix themselves:

Thai name · English name · phone · LINE · opening hours · a website that still
answers · a photo · owner-confirmed · recently walked (within 180 days).

`ant_bits` lists which of the nine this record has, so you can filter on the
specific gap rather than the total.

| ant rank | places |
|---|---|
{ant_table(ants)}

A low rank is a to-do, not a judgement. Most of the corpus came off the map
and has never been walked.

## Categories

| category | places |
|---|---|
{cat_table(cats)}

## Where it came from

| confidence | meaning |
|---|---|
| `crawled` | from OpenStreetMap, unwalked |
| `third-party` | from a public directory, credited in `sources` |
| `curated` | written or corrected by hand against a source |
| `field` | someone stood in front of it |

{n_osm:,} of {n:,} rows are OSM-derived. {n_pinned:,} have coordinates; the
rest are known to exist but not yet pinned, and are marked `needs-pin` rather
than dropped — a clinic you cannot yet put on a map is still a clinic.

## Per-field provenance

`sources` says where a record came from. On a record with four sources that
does not tell you which one gave the phone number, so {n_prov:,} of the
{n:,} rows also carry `provenance`: a table keyed by field name.

```json
{{"phone":   {{"source": "directory:overture", "how": "stated",  "at": "2026-09-07"}},
 "address": {{"source": "derived:address-parse", "how": "derived"}},
 "lat":     {{"source": "osm:mot-dang overpass", "how": "stated"}}}}
```

`how` is the part worth filtering on. **stated** — a source asserted this
value ({n_stated:,} fields). **derived** — we computed it from something else,
such as an address parsed into road and tambon, or a pin geocoded from a
written address ({n_derived:,} fields). `fields_stated` and `fields_derived`
carry the same split as plain lists.

**A field absent from the table has unknown provenance.** It does not mean
ours and it does not mean OSM. Most first-hand and curated fields predate the
receipt system and are simply not stamped yet; the table is a floor, not a
census.

## Known limits

- **Coverage is uneven by design.** Food and lodging are dense because that is
  what gets mapped; repair shops, community groups and home services are thin
  because they are not.
- **Most of it is unwalked.** `confidence: crawled` means the map said so and
  nobody has been to check. Opening hours especially go stale.
- **Prices are not in this dataset.** Where the site shows a price it is
  stamped with when it was seen, and that belongs on the page, not in a column
  that would be wrong within a season.
- **Photos are not here** — only external references, by URL, in `attrs`.
- **This is a directory, not a review site.** There are no ratings and no
  ranking by quality, only by completeness of the record.

## Licence

Dual, and the split is mechanical — filter on `osm_derived`:

- **The compilation** — selection, categories, ant rank, blurbs, field-collected
  fields, and the arrangement: **CC BY 4.0**.
- **Map-derived fields**, on rows where `osm_derived = true`: **© OpenStreetMap
  contributors, ODbL 1.0**. ODbL is share-alike on the database — publish a
  derived database from these rows and that database carries ODbL too.

{build.LICENSE_LINE_EN}

Full text in [LICENSE](LICENSE).

## Citation

```bibtex
@misc{{motdang{build.BUILD_DATE[:4]},
  title  = {{{{มดแดง Mot Dang: a Chiang Mai and Chiang Rai city directory}}}},
  author = {{{{Mot Dang}}}},
  year   = {{{build.BUILD_DATE[:4]}}},
  url    = {{{build.BASE}}},
  note   = {{{n:,} places, built {build.BUILD_DATE}}}
}}
```

## Also served directly

- `{build.BASE}llms.txt` — what the site is, for a machine arriving cold
- `{build.BASE}llms-full.txt` — the same {n:,} places as plain lines, one each
- Corrections: every page has a door. If a row here is wrong, the fix goes in
  at the source and lands in the next build.
"""


if __name__ == "__main__":
    main()
