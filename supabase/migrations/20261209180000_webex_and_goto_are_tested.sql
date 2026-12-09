-- Webex and GoTo Meeting are Tested, because the founder tested them.
--
-- On 2026-12-09 the founder held a real meeting on Google Meet, Microsoft Teams, Webex and GoTo
-- Meeting, sent a notetaker to each, and got a note back from every one. That is the only thing
-- that moves a platform from Beta to Tested -- not a passing test, not a careful reading of the
-- vendor's pages, and certainly not the fact that we shipped it.
--
-- WHAT TESTED MEANS, said plainly, because the badge is a promise to somebody about to point this
-- at a client call: a real meeting happened on this platform, a bot joined it, and a note with a
-- transcript came out the other end.
--
-- ZOOM IS DELIBERATELY LEFT AT BETA. It was not among the four. It is also the only platform
-- where recording needs the host to answer a prompt in about sixty seconds, so it is the one with
-- the most left to go wrong, and the one where a wrong badge would cost somebody the most.
--
-- This is data, not code: the same `update` run in the Supabase dashboard would do the same job.
-- It is a migration so that the test project and any future project agree without anybody having
-- to remember.
update public.meeting_platforms
set maturity = 'tested', updated_at = now()
where key in ('webex', 'goto');

-- The GoTo note gains what the first real call taught us, for whoever reads this table next.
update public.meeting_platforms
set notes = notes || ' Tested against a real call on 2026-12-09. That call is also what found '
                  || 'start_recording_on: the bot sat in the meeting and never recorded, because '
                  || 'the service waits to notice a participant and never noticed one on GoTo.',
    updated_at = now()
where key = 'goto';

update public.meeting_platforms
set notes = notes || ' Tested against a real call on 2026-12-09, with no Webex Service app '
                  || 'authorisation needed in the end.',
    updated_at = now()
where key = 'webex';
