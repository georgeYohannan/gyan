-- Zoom is Tested too. Every platform Gyan offers has now joined a real call.
--
-- The founder tested Zoom on 2026-12-09, after the other four. That completes the set: Google
-- Meet, Microsoft Teams, Webex, GoTo Meeting and Zoom have each had a real meeting held on them,
-- with a notetaker sent to it and a note with a transcript coming out the other end.
--
-- ZOOM WAS THE LAST ONE LEFT, and it had been Beta the longest -- `docs/product-spec.md` feature
-- 10 has said "Zoom is untested against a real call" since prompt 14 was written. It is also the
-- only platform where recording needs the host to answer a prompt inside about sixty seconds,
-- which is why it was the one carrying the most risk and the one worth testing last.
--
-- NO PLATFORM IS BETA NOW. That is not the end of the word: the Beta path still has to work, for
-- the next platform somebody adds, so the browser scripts keep a made-up Beta row and check that
-- the grey badge and its sentence still appear. A feature nothing exercises is a feature that
-- quietly stops working.
update public.meeting_platforms
set maturity = 'tested', updated_at = now()
where key = 'zoom';

update public.meeting_platforms
set notes = notes || ' Tested against a real call on 2026-12-09, which is also the day the '
                  || '"In the call" phase was added -- the phase where Zoom asks the host to '
                  || 'allow recording.',
    updated_at = now()
where key = 'zoom';
