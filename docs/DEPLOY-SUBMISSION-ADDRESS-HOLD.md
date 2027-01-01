# Deploy: hold a submission we can't place (1 Jan 2027)

## What shipped

Publishing a submission needs a map pin. When the address lookup failed, the event
went live at downtown Minneapolis and nobody was told: 19 live events by 1 Jan
2027, the first of them found by a reader.

Now **nothing is published without a pin**. The submission stays pending, and the
page asks for the address. Type it, tap **Publish with this address**, done. It is
the same page from the email buttons and from Admin → Submissions.

## Why it works this way

- **A guess counts as a failure.** Mapbox rarely says "not found". Asked for
  "Target Center" with no address it answered with a spot in the south suburbs. So
  a new venue needs an exact match on a numbered street address. Of the 29
  submissions so far, 26 had one.
- **A venue already on the calendar keeps its pin**, with or without an address,
  so most repeat submissions never ask.
- **The old downtown pin is never copied.** Six events at one venue inherited it
  that way.
- **What you type wins** over the address the check suggested.
- The weekly research is unchanged. It has nobody to ask, and already drops an
  event it can't place.

## Limits

An online event, or a park with no numbered address, cannot be published from a
submission unless the venue is already on the calendar.

## Deploy

Push to `main`. No database change and no new settings.

## Verify

- [ ] Publish a submission with a normal address: one tap, as before
- [ ] One with no address at a new venue shows "Check the address", and the event
      is not on the site until an address is entered

## Rollback

Revert the commit. Nothing stored needs undoing.
