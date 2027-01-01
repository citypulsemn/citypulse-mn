# Deploy: fix a reported listing (1 Jan 2027)

## What shipped

Reports had two answers: take the listing down, or keep it as it is. There is now
a third, **Fix it**, in three places: the inbox email, the Monday ops email, and
Admin → Reports. All three open the same form, filled in with the listing's
current title, venue, address, city, times, price, ticket link and description.
Saving updates the listing and closes the report together.

A "wrong details" report that checks out now suggests **fix it**. It used to
suggest taking the listing down.

## Why it works this way

- **One form.** Admin links to the page the email uses, so there is one editor to
  keep right. Opening it changes nothing, because mail scanners open every link.
- **It reuses `lib/corrections.ts`**, so a new title, venue or day also updates the
  listing's identity (no duplicate next Sunday), and the weekly research cannot
  put the old title, place, times or description back. Price and ticket link are
  not protected that way: a later research find can still replace them.
- **The pin follows the address.** A new address or city is looked up, and only an
  exact numbered street address counts. Mapbox answers nonsense with the middle of
  Minnesota instead of failing. Without an exact match nothing is saved, so a park
  with no house number cannot have its address changed here.
- **Your typing survives a mistake.** An error re-shows the form as you left it.
- **If the listing changed while the form was open**, nothing is saved and the
  form reloads with the current details.
- A changed title, venue, city or time clears the "checked" stamp, so the next
  verify pass looks again.

## Deploy

Push to `main`. No database change and no new settings. Address changes need
`MAPBOX_GEOCODING_TOKEN` in Vercel.

## Verify

- [ ] Admin → Reports shows **Fix it** on an open report, and it opens the form
- [ ] The next report email has a **Fix it** button
- [ ] Saving says "Listing updated", and the event page shows the change
- [ ] Opening the same link again says "Already decided"

## Rollback

Revert the commit. Listings already corrected stay corrected. Each edit's before
and after values are in `admin_audit` under `report_edit`.
