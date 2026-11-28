import { env } from '../../config/env.js';
import type {
  ConferenceProvider,
  ConferenceResult,
  CreateConferenceInput,
} from './ConferenceProvider.js';

/**
 * Architectural placeholder for Phase 2 Self-Hosted LiveKit video rooms.
 * Keeps scheduling services decoupled from Google Meet specifics while
 * preserving Google Meet as the exclusive provider in Phase 1.
 */
export class LiveKitPlaceholderProvider implements ConferenceProvider {
  readonly kind = 'livekit' as const;

  static isConfigured(): boolean {
    return Boolean(env.livekitUrl && env.livekitApiKey && env.livekitApiSecret);
  }

  async createConference(_input: CreateConferenceInput): Promise<ConferenceResult> {
    return {
      provider: 'livekit',
      externalEventId: null,
      conferenceStatus: 'not_configured',
      meetUrl: null,
      errorMessage:
        'Provedor LiveKit Self-Hosted reservado para a Etapa 2. Utilize Google Meet nesta etapa.',
    };
  }

  async updateConference(externalEventId: string): Promise<ConferenceResult> {
    return {
      provider: 'livekit',
      externalEventId,
      conferenceStatus: 'not_configured',
      meetUrl: null,
      errorMessage: 'Provedor LiveKit reservado para a Etapa 2.',
    };
  }

  async refreshConference(externalEventId: string): Promise<ConferenceResult> {
    return this.updateConference(externalEventId);
  }

  async cancelConference(): Promise<void> {
    // No-op until Phase 2
  }
}
