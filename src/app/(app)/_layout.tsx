import AppTabs from '@/components/app-tabs';
import { AdmissionGate } from '@/components/auth/admission-gate';
import { AutoSignOut } from '@/components/auth/auto-sign-out';
import { ConsentGate } from '@/components/auth/consent-gate';
import { TwoFactorGate } from '@/components/auth/two-factor-gate';

/**
 * Everything behind the login, with four things in front of it, in this order:
 *
 *   1. TwoFactorGate  proves who you are, before anything is shown
 *   2. AdmissionGate  asks for an access code, while Gyan is invite-only
 *   3. ConsentGate    the recording notice, on a person's first sign in
 *   4. AutoSignOut    draws nothing; signs you out if you walk away
 *
 * The order matters, and each step earns its place.
 *
 * Asking for the two-factor code comes before asking anybody to agree to anything, because
 * until that code is typed we do not really know who is agreeing.
 *
 * The access code comes next, because it decides whether this account may be used at all, and
 * there is no sense in walking somebody through a recording notice for an app they cannot open.
 * It is also the gate that is usually invisible: it spends the code remembered from the sign up
 * form and draws nothing, so the ordinary person goes straight past it to the consent note.
 */
export default function AppLayout() {
  return (
    <TwoFactorGate>
      <AdmissionGate>
        <ConsentGate>
          <AutoSignOut />
          <AppTabs />
        </ConsentGate>
      </AdmissionGate>
    </TwoFactorGate>
  );
}
