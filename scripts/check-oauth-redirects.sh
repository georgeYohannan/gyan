#!/bin/bash
# Does each vendor know our PRODUCTION redirect address?
#
#   bash scripts/check-oauth-redirects.sh supabase/.env.prod
#
# Read-only, and it signs nobody in. It reads the three CLIENT IDs out of an env file
# -- client ids are public, every browser sees them -- and prints a verdict only: no
# client id, no secret, no token.
#
# READ THIS BEFORE TRUSTING IT. Only the GOOGLE answer is worth anything.
#
# An earlier version of this script reported Microsoft and Slack as REGISTERED when
# neither was, and the founder found out from Slack's own error page. The reason is
# worth writing down, because it is not obvious:
#
#   * GOOGLE checks the redirect address BEFORE it asks anybody to sign in. A wrong
#     address comes straight back as `redirect_uri_mismatch`. So a script can ask.
#   * MICROSOFT and SLACK check it AFTER sign-in. Signed out -- which is what curl is --
#     both hand back an ordinary sign-in page whether the address is registered or not.
#     This was MEASURED, not assumed: a deliberately wrong address
#     (https://definitely-not-registered.example.com/nope) produced the same response as
#     the real one from both. Slack's two replies differed by 44 bytes, which was the
#     address being echoed back, and nothing else.
#
# So for those two the script says CANNOT TELL, and that is the honest answer. A test
# that cannot fail is not a test, and a false green costs more than no test at all.
set -u
ENVF="${1:-supabase/.env.prod}"
[ -f "$ENVF" ] || { echo "No such file: $ENVF" >&2; exit 1; }
val() { grep -E "^$1=" "$ENVF" | head -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }

REF=adotbrpocokagswkekur
CAL="https://$REF.supabase.co/functions/v1/calendar-oauth"
CHN="https://$REF.supabase.co/functions/v1/channels-oauth"

echo "=== GOOGLE CALENDAR ==="
echo "    address: $CAL"
g=$(curl -sG -o /dev/null -w '%{redirect_url}' \
  'https://accounts.google.com/o/oauth2/v2/auth' \
  --data-urlencode "client_id=$(val GOOGLE_CALENDAR_CLIENT_ID)" \
  --data-urlencode "redirect_uri=$CAL" \
  --data-urlencode 'response_type=code' \
  --data-urlencode 'access_type=offline' \
  --data-urlencode 'scope=https://www.googleapis.com/auth/calendar.events.readonly https://www.googleapis.com/auth/userinfo.email')
# Google packs the reason into an `authError` parameter as base64. Decode it rather than
# printing the whole address back, which carries the client id.
reason=$(printf '%s' "$g" | sed -n 's/.*authError=\([^&]*\).*/\1/p' \
  | tr '_-' '/+' | base64 -d 2>/dev/null | strings | head -1)
case "$g$reason" in
  *redirect_uri_mismatch*)
    echo "    NOT REGISTERED -- Google says redirect_uri_mismatch."
    echo "    Fix: Cloud console -> APIs & Services -> Credentials -> that OAuth client"
    echo "         -> Authorised redirect URIs -> ADD the address above (keep the old one).";;
  *deleted_client*|*invalid_client*)
    echo "    CLIENT PROBLEM -- Google does not recognise this client id at all.";;
  *accounts.google.com/v3/signin*|*ServiceLogin*)
    echo "    REGISTERED -- Google went straight to its sign-in page.";;
  *signin/oauth/error*)
    echo "    REFUSED, and the reason did not decode. Open the Cloud console and look.";;
  *) echo "    UNCLEAR -- no redirect came back. Check your network.";;
esac

echo
echo "=== OUTLOOK / MICROSOFT ==="
echo "    address: $CAL"
echo "    CANNOT TELL FROM HERE. Microsoft only checks the redirect address after"
echo "    somebody signs in, so a signed-out request looks the same either way."
echo "    Check it by hand: portal.azure.com -> App registrations -> the Gyan app"
echo "    -> Authentication -> Web -> Redirect URIs. The address above must be listed."

echo
echo "=== SLACK ==="
echo "    address: $CHN"
echo "    CANNOT TELL FROM HERE, for the same reason."
echo "    Check it by hand: api.slack.com/apps -> the Gyan app -> OAuth & Permissions"
echo "    -> Redirect URLs. The address above must be listed, then press Save URLs."
echo
echo "The two CANNOT TELLs are not a bug in this script. See the comment at the top."
