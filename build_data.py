#!/usr/bin/env python3
"""Regenerate data.js — the baked App Store snapshot the site falls back to.

The site fetches live data from the iTunes Lookup API at runtime, so this only
needs re-running when you ship a new app or change the FRAMEWORKS notes below.

    python3 build_data.py
"""
import json
import re
import ssl
import time
import urllib.request

ssl._create_default_https_context = ssl._create_unverified_context

UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/126.0 Safari/537.36")

# Rendered screenshot size. Apple's `bb` fits within the box without padding,
# and 370x800 matches the 0.4625 aspect of modern iPhone captures exactly.
SHOT_SPEC = "370x800bb.jpg"

# Any mzstatic image on an App Store page, as the {w}x{h}{c}.{f} template Apple
# emits. Group 1 is the leaf filename, which is how icons/placeholders are told
# apart from real screenshots.
TEMPLATE_RE = re.compile(
    r'https://is\d-ssl\.mzstatic\.com/image/thumb/[A-Za-z0-9]+/v4/'
    r'[0-9a-f/]+/[0-9a-f-]+/([^/"]+)/\{w\}x\{h\}\{c\}\.\{f\}'
)

# Leaf names that are never screenshots: the grey placeholder Apple serves for
# related apps, and app icons.
NOT_A_SHOT = re.compile(r'^(Placeholder\.mill|AppIcon)', re.IGNORECASE)

# Things the App Store API cannot tell us: what each app was actually built with
# and what Darshan's role on it was.
CATALOG = [
    # id,          framework,     role,                        blurb
    ("6748274197", "SwiftUI",     "Built from scratch",        "AI pose and art generation with credit-based IAP."),
    ("6746231943", "SwiftUI",     "Built from scratch",        "AI face-swap video pipeline with async render queue."),
    ("6746318738", "SwiftUI",     "Feature development",       "Pharmacy-side order fulfilment and live inventory."),
    ("6740852563", "SwiftUI",     "Built from scratch",        "Text-to-video generation with RevenueCat paywalls."),
    ("6739249584", "SwiftUI",     "Feature development",       "Custom keyboard extension with AI emoji synthesis."),
    ("6739776952", "UIKit",       "Built from scratch",        "AI dance video creator with template library."),
    ("6738980341", "UIKit",       "Built from scratch",        "On-device photo compositing to ID spec sizes."),
    ("1631978908", "UIKit",       "Feature development",       "Online pharmacy: cart, prescriptions, order tracking."),
    ("647074443",  "Objective-C", "Feature development",       "Sneaker marketplace and release calendar, 200+ ratings."),
    ("6449752259", "UIKit",       "Feature development",       "Dispensary storefront and ordering."),
]

FALLBACK = {
    # Only needed for listings the API no longer returns.
    "6449752259": {
        "name": "The Dispensary",
        "genre": "Shopping",
        "icon": "https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/b6/b4/9d/"
                "b6b49df0-3509-804c-9dd9-ffadae868f1b/"
                "AppIcon-0-0-1x_U007ephone-0-1-0-85-220.png/512x512bb.jpg",
        "url": "https://apps.apple.com/us/app/the-dispensary/id6449752259",
        "delisted": True,
    },
}


def scrape_screenshots(page_url, limit=5):
    """Pull an app's iPhone screenshots off its App Store page.

    The Lookup API returns `screenshotUrls: []` for most recent listings, but the
    web page still embeds them. The page also carries images for *other* apps
    (related apps, "you might also like"), so we can't just take every match:
    those all render as `Placeholder.mill`, while the subject app's own galleries
    appear as contiguous runs of real screenshot files (iPhone first, then iPad).
    Taking the first run gives us the iPhone gallery in Apple's display order.
    """
    if not page_url:
        return []
    try:
        req = urllib.request.Request(page_url, headers={"User-Agent": UA})
        html = urllib.request.urlopen(req, timeout=25).read().decode("utf-8", "replace")
    except Exception as exc:
        print("    ! page fetch failed: %s" % exc)
        return []

    hits = [(m.start(), m.group(0), m.group(1)) for m in TEMPLATE_RE.finditer(html)
            if not NOT_A_SHOT.match(m.group(1))]
    if not hits:
        return []

    # Group by proximity; each gallery's <source> tags sit within a few hundred
    # bytes of each other, while galleries are thousands of bytes apart.
    runs = [[hits[0]]]
    for hit in hits[1:]:
        if hit[0] - runs[-1][-1][0] < 2000:
            runs[-1].append(hit)
        else:
            runs.append([hit])

    # Skip lone stragglers (e.g. a promo image) in favour of a real gallery.
    gallery = next((r for r in runs if len(r) >= 2), runs[0])

    out, seen = [], set()
    for _, template, _leaf in gallery:
        url = template.replace("{w}x{h}{c}.{f}", SHOT_SPEC)
        if url not in seen:
            seen.add(url)
            out.append(url)
    return out[:limit]


def lookup(ids, country):
    url = "https://itunes.apple.com/lookup?id=%s&country=%s" % (",".join(ids), country)
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    payload = json.loads(urllib.request.urlopen(req).read().decode())
    return {str(r["trackId"]): r for r in payload["results"]}


def main():
    ids = [row[0] for row in CATALOG]
    # US first (canonical names), fall back to IN for India-only listings.
    merged = lookup(ids, "in")
    merged.update(lookup(ids, "us"))

    apps = []
    for app_id, framework, role, blurb in CATALOG:
        raw = merged.get(app_id)
        if raw:
            shots = (raw.get("screenshotUrls") or raw.get("ipadScreenshotUrls") or [])[:5]
            if not shots:
                # API had none — fall back to scraping the listing page.
                print("  scraping screenshots for %s (%s)"
                      % (raw.get("trackName", app_id), app_id))
                shots = scrape_screenshots(raw.get("trackViewUrl", ""))
                print("    found %d" % len(shots))
                time.sleep(0.6)
            entry = {
                "id": app_id,
                "name": raw.get("trackName", ""),
                "genre": raw.get("primaryGenreName", ""),
                "icon": raw.get("artworkUrl512") or raw.get("artworkUrl100", ""),
                "url": raw.get("trackViewUrl", ""),
                "seller": raw.get("sellerName", ""),
                "version": raw.get("version", ""),
                "released": (raw.get("releaseDate") or "")[:4],
                "rating": round(raw.get("averageUserRating") or 0, 2),
                "ratings": raw.get("userRatingCount") or 0,
                "shots": shots,
            }
        else:
            fb = FALLBACK.get(app_id, {})
            entry = {
                "id": app_id,
                "name": fb.get("name", app_id),
                "genre": fb.get("genre", ""),
                "icon": fb.get("icon", ""),
                "url": fb.get("url", ""),
                "seller": "",
                "version": "",
                "released": "",
                "rating": 0,
                "ratings": 0,
                "shots": scrape_screenshots(fb.get("url", "")),
                "delisted": fb.get("delisted", False),
            }
        entry.update(framework=framework, role=role, blurb=blurb)
        apps.append(entry)

    body = json.dumps(apps, indent=2, ensure_ascii=False)
    with open("data.js", "w") as fh:
        fh.write(
            "/* Baked App Store snapshot — regenerate with `python3 build_data.py`.\n"
            "   The site refreshes this live from the iTunes API on load; this is the\n"
            "   offline fallback so the showcase never renders empty. */\n"
            "window.APP_SNAPSHOT = %s;\n" % body
        )
    print("\nwrote data.js with %d apps" % len(apps))
    for a in apps:
        print("  %-32s %d shots" % (a["name"][:32], len(a["shots"])))
    print("delisted:", [a["id"] for a in apps if a.get("delisted")])
    missing = [a["id"] for a in apps if not a.get("icon")]
    if missing:
        print("WARNING missing icons:", missing)
    noshots = [a["name"] for a in apps if not a["shots"]]
    if noshots:
        print("WARNING no screenshots:", noshots)


if __name__ == "__main__":
    main()
