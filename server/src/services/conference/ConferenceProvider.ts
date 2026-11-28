export type ConferenceProviderKind = 'google_meet' | 'manual' | 'livekit';

export type ConferenceStatus =
  | 'not_configured'
  | 'pending'
  | 'success'
  | 'failure'
  | 'manual';

export interface CreateConferenceInput {
  summary: string;
  description?: string;
  startsAtIso: string;
  endsAtIso: string;
  attendeeEmails?: string[];
  requestId: string;
}

export interface ConferenceResult {
  provider: ConferenceProviderKind;
  externalEventId: string | null;
  conferenceStatus: ConferenceStatus;
  meetUrl: string | null;
  errorMessage: string | null;
}

/**
 * Abstraction layer for live video mentorship rooms.
 * Phase 1 uses GoogleCalendarMeetProvider exclusively.
 * Phase 2 can enable LiveKitPlaceholderProvider (Self-Hosted) without altering scheduling flows.
 */
export interface ConferenceProvider {
  readonly kind: ConferenceProviderKind;
  createConference(input: CreateConferenceInput): Promise<ConferenceResult>;
  updateConference(
    externalEventId: string,
    input: Partial<CreateConferenceInput>,
  ): Promise<ConferenceResult>;
  refreshConference(externalEventId: string): Promise<ConferenceResult>;
  cancelConference(externalEventId: string): Promise<void>;
}
