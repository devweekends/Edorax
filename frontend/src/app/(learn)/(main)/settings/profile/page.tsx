import type { Metadata } from "next";
import { DataCenterLink } from "@/components/data-center/data-center-link";
import type { LearnerProfile } from "@/shared/api/learner";
import type { AiCredentialStatus } from "@/shared/api/ai";
import type { GamificationSummary } from "@/shared/api/gamification";
import type { PublicProfileSettings } from "@/shared/api/public-profile";
import type { NotificationPreferences } from "@/shared/api/notifications";
import type { ReviewDigestSettings } from "@/shared/api/review-digest";
import type { AdminMfaStatus } from "@/shared/api/admin";
import { requireVerifiedUser } from "@/server/auth/guards";
import { serverApiFetch } from "@/lib/api-server";
import { ProfileForm } from "@/components/auth/profile-form";
import { PasswordForm } from "@/components/auth/password-form";
import { InterviewKey } from "@/components/learner/interview-key";
import { AiKeySettings } from "@/components/learner/ai-key-settings";
import { VoiceModelSettings } from "@/components/learner/voice-model-settings";
import { ProfileSettingsHero } from "@/components/auth/profile-settings-hero";
import { GamificationPreferences } from "@/components/auth/gamification-preferences";
import { ProfileSettingsTabs } from "@/components/auth/profile-settings-tabs";
import { NotificationPreferencesForm } from "@/components/notifications/notification-preferences-form";
import { ReviewDigestSettingsCard } from "@/components/notifications/review-digest-settings";
import { MfaSettingsCard } from "@/components/admin/admin-mfa-card";
import { SessionsCard, type AccountSession, type TrustedDeviceInfo } from "@/components/auth/sessions-card";
import { PublicProfileSettingsForm } from "@/components/profile/public-profile-settings";
import { showsGameElements } from "@/lib/gamification";

export const metadata: Metadata = { title: "Profile" };

type Subscription = { active: false } | {
  active: true;
  endsAt: string;
  balance: number;
  grant: number;
  lessonCost: number;
  tutorCost: number;
  interviewCost: number;
  activity?: Array<{ createdAt: string; label: string; amount: number }>;
};

export default async function ProfileSettingsPage() {
  await requireVerifiedUser();
  const [profile, aiStatus, gamification, notifications, reviewDigest, mfa, publicProfile, sessions, devices, subscription] = await Promise.all([
    serverApiFetch<LearnerProfile>("/api/v1/learner/profile"),
    serverApiFetch<AiCredentialStatus>("/api/v1/learner/ai-credential"),
    serverApiFetch<GamificationSummary>("/api/v1/learner/gamification").catch(() => null),
    serverApiFetch<NotificationPreferences>("/api/v1/notifications/preferences"),
    serverApiFetch<ReviewDigestSettings>("/api/v1/learner/review-digest").catch(() => null),
    serverApiFetch<AdminMfaStatus>("/api/v1/auth/mfa"),
    serverApiFetch<PublicProfileSettings>("/api/v1/learner/public-profile").catch(() => null),
    serverApiFetch<AccountSession[]>("/api/v1/auth/sessions"),
    serverApiFetch<TrustedDeviceInfo[]>("/api/v1/auth/devices"),
    serverApiFetch<Subscription>("/api/v1/subscription").catch(() => null),
  ]);
  const gameFeaturesOn = Boolean(gamification && (gamification.features.xp || gamification.features.streakFreezes));

  return (
    <div className="min-h-dvh bg-background">
      <ProfileSettingsHero
        name={profile.name}
        email={profile.email}
        image={profile.image}
        topThree={gamification && showsGameElements(gamification) ? gamification.topThree : null}
      />

      <div className="mx-auto max-w-3xl px-4 pb-12 pt-6 sm:px-6 lg:px-8">
        {subscription?.active && (
          <section aria-labelledby="learning-plan" className="mb-6 rounded-xl border bg-card p-5">
            <h2 id="learning-plan" className="text-lg font-semibold">Learning subscription</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Ends {new Date(subscription.endsAt).toUTCString()}. Includes unlimited published public courses and published audiobooks.
            </p>
            <p className="mt-4 font-medium">{subscription.balance} Build Credits available</p>
            <p className="text-sm">This period added {subscription.grant} credits to your shared balance.</p>
            <ul className="my-3 list-disc pl-5 text-sm">
              <li>Lesson AI · {subscription.lessonCost} credits per request</li>
              <li>Live tutor · {subscription.tutorCost} credits per Learn New session</li>
              {subscription.interviewCost > 0 && (
                <li>Mock interview · {subscription.interviewCost} credits when you choose the credit option</li>
              )}
            </ul>
            <p className="text-sm text-muted-foreground">
              Lesson AI and live tutoring use your saved API key. Live tutoring needs Gemini. Your provider may also charge you.
              Interviews using your own key, paid course access or a Pathment assignment do not spend credits.
            </p>
            {subscription.activity?.length ? (
              <details className="mt-4 border-t pt-3 text-sm">
                <summary className="cursor-pointer font-medium">Recent subscription activity</summary>
                <ul className="mt-2 divide-y">
                  {subscription.activity.map((item, index) => (
                    <li key={item.createdAt + "-" + index} className="flex items-center justify-between gap-3 py-2">
                      <div>
                        <p>{item.label}</p>
                        <time className="text-xs text-muted-foreground" dateTime={item.createdAt}>
                          {new Date(item.createdAt).toUTCString()}
                        </time>
                      </div>
                      <span className="font-semibold tabular-nums">{item.amount > 0 ? "+" : ""}{item.amount}</span>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </section>
        )}
        <ProfileSettingsTabs
          tabs={[
            {
              id: "profile",
              label: "Profile",
              content: (
                <div className="rounded-2xl border bg-card p-6 sm:p-8">
                  <div className="mb-6 border-b border-border pb-5">
                    <h2 className="text-lg font-semibold tracking-tight">Profile details</h2>
                    <p className="mt-1 text-sm leading-6 text-muted-foreground">
                      Update how you appear in the workspace. Your timezone decides when your day ends for
                      streaks and study goals. Skills are optional and used for future recommendations.
                    </p>
                  </div>
                  <ProfileForm
                    email={profile.email}
                    initial={{
                      name: profile.name ?? "",
                      timezone: profile.timezone,
                      skills: profile.skills.join(", "),
                    }}
                    variant="plain"
                  />
                </div>
              ),
            },
            {
              id: "preferences",
              label: "Preferences",
              content: (
                <div className="space-y-4">
                  <AiKeySettings initial={aiStatus} />
                  <InterviewKey />
                  <VoiceModelSettings />
                  {gamification && gameFeaturesOn ? <GamificationPreferences initial={gamification} /> : null}
                </div>
              ),
            },
            {
              id: "public",
              label: "Public",
              content: publicProfile ? (
                <PublicProfileSettingsForm initial={publicProfile} />
              ) : (
                <p className="text-sm text-muted-foreground">Public profiles aren&apos;t available right now.</p>
              ),
            },
            {
              id: "notifications",
              label: "Notifications",
              content: (
                <div className="rounded-2xl border bg-card p-6 sm:p-8">
                  <h2 className="text-lg font-semibold tracking-tight">Notification settings</h2>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">
                    Choose where each kind of update reaches you. Study reminders come at most once a day across
                    all your courses.
                  </p>
                  <NotificationPreferencesForm initial={notifications} showAdmin={false} />
                </div>
              ),
            },
            {
              id: "review-emails",
              label: "Review emails",
              content: reviewDigest ? (
                <ReviewDigestSettingsCard initial={reviewDigest} />
              ) : (
                <p className="text-sm text-muted-foreground">Review email settings aren&apos;t available right now.</p>
              ),
            },
            {
              id: "security",
              label: "Security",
              content: (
                <div className="space-y-4">
                  <MfaSettingsCard
                    mode="account"
                    enabled={mfa.enabled}
                    recoveryCodesRemaining={mfa.recoveryCodesRemaining}
                  />
                  <PasswordForm />
                  <DataCenterLink />
                  <SessionsCard sessions={sessions} devices={devices} mfaEnabled={mfa.enabled} />
                </div>
              ),
            },
          ]}
        />
      </div>
    </div>
  );
}
